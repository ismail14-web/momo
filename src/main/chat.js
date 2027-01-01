'use strict';
const { randomUUID } = require('crypto');
const llm = require('./llm.js');
const { parseIntent } = require('./intents.js');
const { systemPrompt, moodOf } = require('./personality.js');

const MAX_CHATS = 40;
const CONNECT_TTL = 15_000;

/** Conversations, and the trip from a typed message to a finished answer. */
class ChatEngine {
  /** @param o {{data, getSettings, emit(type, payload), pet(order), act(intent): Promise<{reply, mood}>, startServer()}} */
  constructor(o) { Object.assign(this, o); this.busy = null; this.conn = null; this.connAt = 0; this.warmed = null; }

  get chats() { return this.data.data.chats; }
  get current() {
    let c = this.chats.find((x) => x.id === this.data.data.currentChat);
    if (!c) { c = this.blank(); this.chats.unshift(c); this.data.data.currentChat = c.id; }
    return c;
  }
  blank() { return { id: randomUUID(), at: Date.now(), messages: [], start: 0 }; }

  /** What the panel needs to draw itself. */
  state() {
    const c = this.current;
    return {
      id: c.id, busy: !!this.busy, messages: c.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, file: m.file?.name, error: m.error, cut: m.cut, local: m.local, stopped: m.stopped })),
      history: this.chats.filter((x) => x.messages.length).map((x) => ({ id: x.id, at: x.at, title: (x.messages[0].text || x.messages[0].file?.name || 'Chat').slice(0, 70), current: x.id === c.id })),
    };
  }
  push() { this.data.save(); this.emit('state', this.state()); }

  newChat() { this.stop(); if (this.current.messages.length) { const c = this.blank(); this.chats.unshift(c); this.data.data.currentChat = c.id; this.chats.splice(MAX_CHATS); } this.push(); }
  open(id) { if (this.chats.some((c) => c.id === id)) { this.stop(); this.data.data.currentChat = id; this.push(); } }
  remove(id) { if (this.current.id === id) this.stop(); this.data.data.chats = this.chats.filter((c) => c.id !== id); this.push(); }
  stop() { this.busy?.abort(); }

  forgetConnection() { this.conn = null; }
  async connect(force = false) {
    if (!force && this.conn?.ok && Date.now() - this.connAt < CONNECT_TTL) return this.conn;
    const settings = this.getSettings();
    let conn = await llm.connect(settings);
    if (!conn.ok && conn.reason === 'offline' && settings.autoStartServer && settings.provider !== 'ollama' && settings.provider !== 'custom' && !this.triedStart) {
      this.triedStart = true; setTimeout(() => { this.triedStart = false; }, 60_000);
      if ((await this.startServer()).ok) conn = await llm.connect(settings);
    }
    this.conn = conn; this.connAt = Date.now(); this.emit('server', this.serverInfo());
    return conn;
  }
  serverInfo() { const c = this.conn; return c ? { ok: c.ok, reason: c.reason, kind: c.kind, model: c.model, models: (c.models || []).map((m) => m.id) } : { ok: null }; }

  /** Loads the model and the fixed prompt ahead of time, so the first answer starts sooner. */
  async warmUp() {
    const conn = await this.connect(); if (!conn.ok || this.busy) return;
    const key = `${conn.base}|${conn.model}`; if (this.warmed?.key === key && Date.now() - this.warmed.at < 5 * 60_000) return;
    this.warmed = { key, at: Date.now() };
    llm.chat(conn, { messages: [{ role: 'system', content: this.prompt() }, { role: 'user', content: 'Hi' }], settings: this.getSettings(), maxTokens: 1, signal: AbortSignal.timeout(120_000) }).catch(() => {});
  }
  prompt() { return systemPrompt(this.getSettings(), this.data.data.memories.map((m) => m.text)); }

  /** Messages as the model sees them: no local commands, no errors, and only what fits. */
  context(chat) {
    const s = this.getSettings(); const sys = this.prompt();
    const budget = Math.max(400, s.contextTokens - s.maxTokens - llm.estimateTokens(sys) - 64);
    const turns = [];
    for (const m of chat.messages) {
      if (m.local || m.error || (!m.text && !m.file)) continue;
      let content = m.text || '';
      if (m.file) {
        // Shrink a big file until it leaves room for the conversation around it.
        let body = m.file.text; const room = Math.floor(budget * 0.7);
        while (llm.estimateTokens(body) > room) body = body.slice(0, Math.floor(body.length * Math.min(0.95, room / llm.estimateTokens(body))));
        content = `${content}\n\n[File "${m.file.name}"${body.length < m.file.text.length ? ', beginning only' : ''}]\n${body}`.trim();
      }
      // A question whose answer failed would leave two user turns in a row, which some models reject.
      if (turns.at(-1)?.role === m.role) turns.at(-1).content += `\n\n${content}`; else turns.push({ role: m.role, content });
    }
    chat.start = llm.contextStart(turns, chat.start, budget);
    const sent = turns.slice(chat.start); while (sent.length && sent[0].role !== 'user') sent.shift();
    return [{ role: 'system', content: sys }, ...sent];
  }

  async ask(text, file = null) {
    text = String(text || '').trim().slice(0, 20_000); if ((!text && !file) || this.busy) return;
    const chat = this.current; const user = { id: randomUUID(), role: 'user', text };
    if (file) user.file = { name: String(file.name).slice(0, 120), text: String(file.text).slice(0, 200_000) };
    const intent = file ? null : parseIntent(text, { name: this.getSettings().name });
    chat.messages.push(user); chat.at = Date.now(); this.raise(chat);
    if (intent) {
      user.local = true; const r = await this.act(intent);
      chat.messages.push({ id: randomUUID(), role: 'assistant', text: r.reply, local: true }); this.push();
      if (r.mood) this.pet({ type: 'mood', mood: r.mood, seconds: 3 });
      return;
    }
    await this.answer(chat);
  }
  raise(chat) { const i = this.chats.indexOf(chat); if (i > 0) { this.chats.splice(i, 1); this.chats.unshift(chat); } }

  async retry() {
    const chat = this.current; if (this.busy) return;
    while (chat.messages.at(-1)?.role === 'assistant') chat.messages.pop();
    if (chat.messages.at(-1) && !chat.messages.at(-1).local) await this.answer(chat); else this.push();
  }

  async answer(chat) {
    const abort = new AbortController(); this.busy = abort;
    const msg = { id: randomUUID(), role: 'assistant', text: '' };
    this.push(); this.pet({ type: 'base', mood: 'thinking' });
    let talking = false; let waiting = ''; let timer = null;
    const flush = () => { timer = null; if (waiting) { this.emit('delta', { id: msg.id, text: waiting }); this.pet({ type: 'talk', n: waiting.length }); waiting = ''; } };
    try {
      const conn = await this.connect();
      if (abort.signal.aborted) throw new Error('aborted');
      if (!conn.ok) throw new llm.LlmError(conn.reason, '');
      const run = (maxTokens) => llm.chat(conn, {
        messages: this.context(chat), settings: this.getSettings(), signal: abort.signal, maxTokens,
        onText: (t) => { msg.text += t; waiting += t; timer ||= setTimeout(flush, 45); if (!talking) { talking = true; this.pet({ type: 'base', mood: 'talking' }); } },
        onThinking: () => this.emit('thinking', { id: msg.id }),
      });
      let result;
      try { result = await run(); } catch (err) {
        // A reasoning model that ignored the "don't" needs room to finish its thought.
        if (err.code !== 'only-thinking') throw err;
        result = await run(Math.min(this.getSettings().maxTokens * 4, Math.floor(this.getSettings().contextTokens / 2)));
      }
      msg.text = result.text; msg.cut = result.cut || undefined;
      if (!msg.text) throw new llm.LlmError('empty', '');
      this.pet({ type: 'base', mood: 'calm' }); this.pet({ type: 'mood', mood: moodOf(msg.text), seconds: 3.5, sound: 'done' });
    } catch (err) {
      if (abort.signal.aborted) msg.stopped = true;
      else { msg.error = { code: err.code || 'server', detail: err.message }; this.forgetConnection(); }
      this.pet({ type: 'base', mood: 'calm' }); if (msg.error) this.pet({ type: 'mood', mood: 'sad', seconds: 3 });
    } finally {
      clearTimeout(timer); this.busy = null; msg.text = msg.text.trim();
      if (msg.text || msg.error) chat.messages.push(msg);
      this.push();
    }
  }
}
module.exports = { ChatEngine };
