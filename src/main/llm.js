'use strict';
/** Talks to the local model server: LM Studio, Ollama, or anything OpenAI-compatible. */

const LMSTUDIO = 'http://127.0.0.1:1234';
const OLLAMA = 'http://127.0.0.1:11434';

const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '').replace(/\/v1$/, '');

async function getJson(url, timeout = 1500) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const isChatModel = (id, type) => !/embed|rerank|whisper/i.test(id) && !/embed/i.test(type || '');

/** LM Studio's own list knows what is loaded; the OpenAI list is the fallback. */
async function listOpenAi(base) {
  const own = await getJson(`${base}/api/v0/models`).catch(() => null);
  if (Array.isArray(own?.data) && own.data.some((m) => m.state)) {
    return own.data.filter((m) => isChatModel(m.id, m.type)).map((m) => ({ id: m.id, loaded: m.state === 'loaded' }));
  }
  const std = await getJson(`${base}/v1/models`);
  if (!Array.isArray(std?.data)) throw new Error('not a model server');
  return std.data.filter((m) => isChatModel(m.id)).map((m) => ({ id: m.id, loaded: false }));
}

async function listOllama(base) {
  const tags = await getJson(`${base}/api/tags`);
  if (!Array.isArray(tags?.models)) throw new Error('not Ollama');
  const running = await getJson(`${base}/api/ps`).catch(() => ({ models: [] }));
  const live = new Set((running.models || []).map((m) => m.name));
  return tags.models.filter((m) => isChatModel(m.name)).map((m) => ({ id: m.name, loaded: live.has(m.name), size: m.size }));
}

/** Smaller is better on a laptop: read the "4b" out of the name when there is one. */
function paramsInBillions(id) {
  const m = /(?:^|[^a-z0-9.])e?(\d+(?:\.\d+)?)b(?![a-z])/i.exec(id);
  return m ? Number(m[1]) : null;
}

function pickModel(models, wanted) {
  if (!models.length) return null;
  const exact = models.find((m) => m.id === wanted);
  if (exact) return exact.id;
  const loaded = models.find((m) => m.loaded);
  if (loaded) return loaded.id;
  // Closest to 4B first; unknown sizes go last.
  const score = (m) => { const b = paramsInBillions(m.id); return b === null ? 50 : b > 10 ? 100 + b : Math.abs(b - 4); };
  return [...models].sort((a, b) => score(a) - score(b))[0].id;
}

/** Finds a running server. Returns {ok, kind, base, models, model} or {ok:false, reason}. */
async function connect(settings) {
  const tries = [];
  const add = (kind, base) => tries.push({ kind, base });
  if (settings.provider === 'custom') {
    const base = trimUrl(settings.customUrl);
    if (!/^https?:\/\/[^\s]+$/i.test(base)) return { ok: false, reason: 'bad-url' };
    add('openai', base);
  }
  if (settings.provider === 'lmstudio' || settings.provider === 'auto') add('lmstudio', trimUrl(process.env.MOMO_LMSTUDIO_URL) || LMSTUDIO);
  if (settings.provider === 'ollama' || settings.provider === 'auto') add('ollama', trimUrl(process.env.MOMO_OLLAMA_URL) || OLLAMA);

  const results = await Promise.all(tries.map(async (t) => {
    try { return { ...t, models: await (t.kind === 'ollama' ? listOllama : listOpenAi)(t.base) }; } catch { return null; }
  }));
  const up = results.filter(Boolean);
  if (!up.length) return { ok: false, reason: 'offline' };
  const best = up.find((r) => r.models.some((m) => m.id === settings.model)) || up.find((r) => r.models.length) || up[0];
  if (!best.models.length) return { ok: false, reason: 'no-models', kind: best.kind, base: best.base, models: [] };
  return { ok: true, ...best, model: pickModel(best.models, settings.model) };
}

/**
 * Splits hidden reasoning from the visible answer while text is streaming in.
 * Handles <think> tags that arrive cut across chunks.
 */
class ThinkFilter {
  constructor() { this.inside = false; this.buf = ''; this.started = false; }
  push(text) {
    this.buf += text; let out = '';
    for (;;) {
      const tag = this.inside ? '</think>' : '<think>';
      const at = this.buf.indexOf(tag);
      if (at >= 0) {
        if (!this.inside) out += this.buf.slice(0, at);
        this.buf = this.buf.slice(at + tag.length); this.inside = !this.inside; continue;
      }
      let keep = 0; // hold back a possible start of the tag
      for (let n = Math.min(tag.length - 1, this.buf.length); n > 0; n--) if (tag.startsWith(this.buf.slice(-n))) { keep = n; break; }
      if (!this.inside) out += this.buf.slice(0, this.buf.length - keep);
      this.buf = keep ? this.buf.slice(-keep) : '';
      break;
    }
    return this.lead(out);
  }
  end() { const rest = this.inside ? '' : this.buf; this.buf = ''; return this.lead(rest); }
  lead(out) { if (!this.started) { out = out.replace(/^\s+/, ''); if (out) this.started = true; } return out; }
}

async function* lines(body) {
  const decoder = new TextDecoder(); let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    let at;
    while ((at = buf.indexOf('\n')) >= 0) { yield buf.slice(0, at).trim(); buf = buf.slice(at + 1); }
  }
  if (buf.trim()) yield buf.trim();
}

class LlmError extends Error { constructor(code, message) { super(message); this.code = code; } }

/**
 * Streams one answer.
 * @param conn result of connect()
 * @param {{messages, signal, onText, onThinking, settings}} o
 * @returns {Promise<{text:string, cut:boolean}>}
 */
async function chat(conn, { messages, signal, onText = () => {}, onThinking = () => {}, settings, maxTokens }) {
  const limit = maxTokens ?? settings.maxTokens;
  const ollama = conn.kind === 'ollama';
  const url = ollama ? `${conn.base}/api/chat` : `${conn.base}/v1/chat/completions`;
  const plain = ollama
    ? { model: conn.model, messages, stream: true, keep_alive: '10m', options: { temperature: settings.temperature, num_predict: limit, num_ctx: settings.contextTokens } }
    : { model: conn.model, messages, stream: true, temperature: settings.temperature, max_tokens: limit };
  // Small models answer far quicker without a reasoning phase. Servers differ in
  // how that is switched off, and some reject the option, so retry without it.
  const fast = ollama ? { ...plain, think: false } : { ...plain, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false } };

  const send = (body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  let res;
  try {
    res = await send(fast);
    if (res.status === 400 || res.status === 422) { await res.body?.cancel(); res = await send(plain); }
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new LlmError('offline', 'The model server stopped answering.');
  }
  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw;
    try { const j = JSON.parse(raw); detail = j.error?.message || j.error || raw; } catch { /* plain text */ }
    throw new LlmError('server', String(detail || `HTTP ${res.status}`).slice(0, 300));
  }

  const filter = new ThinkFilter(); let text = ''; let cut = false; let thought = false;
  const say = (t) => { if (t) { text += t; onText(t); } };
  try {
    for await (const line of lines(res.body)) {
      let data = line;
      if (!ollama) { if (!line.startsWith('data:')) continue; data = line.slice(5).trim(); if (data === '[DONE]') break; }
      if (!data) continue;
      let j; try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new LlmError('server', String(j.error.message || j.error).slice(0, 300));
      const delta = ollama ? j.message : j.choices?.[0]?.delta;
      const reason = ollama ? j.done_reason : j.choices?.[0]?.finish_reason;
      if (delta?.reasoning_content || delta?.reasoning || delta?.thinking) { thought = true; onThinking(); }
      if (delta?.content) { say(filter.push(delta.content)); if (filter.inside) { thought = true; onThinking(); } }
      if (reason === 'length') cut = true;
      if (ollama && j.done) break;
    }
  } catch (err) {
    if (signal?.aborted || err instanceof LlmError) throw err;
    throw new LlmError('offline', 'The connection to the model dropped.');
  }
  say(filter.end());
  if (!text.trim() && thought) throw new LlmError('only-thinking', 'The model spent its whole answer thinking.');
  return { text: text.trim(), cut };
}

/** Rough token count; Arabic and similar scripts cost more per letter. */
function estimateTokens(text) {
  const wide = (text.match(/[^\u0000-\u024f]/g) || []).length;
  return Math.ceil((text.length - wide) / 3.6 + wide / 1.6) + 4;
}

/**
 * Chooses which past messages still fit. The start only moves when the budget
 * is exceeded, and then drops to half: an unchanged beginning lets the server
 * reuse its cache, which matters a lot without a big graphics card.
 * @returns {number} index of the first message to send
 */
function contextStart(messages, start, budget) {
  const cost = (from) => messages.slice(from).reduce((n, m) => n + estimateTokens(m.content), 0);
  let i = Math.min(Math.max(0, start || 0), Math.max(0, messages.length - 1));
  if (cost(i) <= budget) return i;
  while (i < messages.length - 1 && cost(i) > budget / 2) i++;
  while (i < messages.length - 1 && messages[i].role !== 'user') i++;
  return i;
}

module.exports = { connect, chat, pickModel, paramsInBillions, ThinkFilter, LlmError, estimateTokens, contextStart };
