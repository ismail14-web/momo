'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { parseIntent } = require('../src/main/intents.js'); const llm = require('../src/main/llm.js'); const { JsonFile, cleanSettings, DEFAULT_SETTINGS } = require('../src/main/store.js');
const wake = require('../src/shared/wakewords.js'); const { mockServer } = require('../e2e/mock-server.js'); const { ChatEngine } = require('../src/main/chat.js'); const { Reminders, when } = require('../src/main/reminders.js');

const now = new Date(2027, 0, 4, 14, 0, 0); const P = (t) => parseIntent(t, { name: 'Momo', now }); const mins = (i) => (i.at - now) / 60000;

test('reminders and timers', () => {
  const cases = [['remind me in 10 minutes to stretch', 10, 'stretch'], ['Hey Momo, remind me to call mum in half an hour', 30, 'call mum'], ['remind me in 1 hour and 15 minutes to leave', 75, 'leave'], ['in 5 min remind me to check the oven', 5, 'check the oven'],
    ['remind me at 6pm to call Sara', 240, 'call Sara'], ['remind me at 5 to go', 180, 'go'], ['remind me at 9:30 to pray', 450, 'pray'], ['remind me tomorrow at 9am to study', 19 * 60, 'study'], ['remind me to study tomorrow at 9am', 19 * 60, 'study'], ['could you remind me in an hour about the meeting please', 60, 'the meeting']];
  for (const [t, m, text] of cases) { const i = P(t); assert.equal(i?.type, 'remind', t); assert.equal(mins(i), m, t); assert.equal(i.text, text, t); }
  assert.equal(mins(P('set a timer for 5 minutes')), 5); assert.equal(mins(P('timer 90 seconds')), 1.5); assert.equal(mins(P('set a 20 minute timer')), 20);
  assert.equal(P('remind me to buy milk').type, 'remind-help'); assert.equal(P('cancel my reminders').type, 'remind-clear'); assert.equal(P('what are my reminders').type, 'remind-list');
});
test('other commands', () => {
  assert.deepEqual(P('remember that I like mint tea.'), { type: 'remember', text: 'I like mint tea' });
  assert.equal(P('open youtube').url, 'https://www.youtube.com'); assert.equal(P('open example.com').url, 'https://example.com'); assert.equal(P('open calculator').app, 'calculator');
  assert.match(P('search youtube for lofi beats').url, /youtube.*lofi%20beats/); assert.equal(P('dance!').trick, 'dance'); assert.equal(P('bye').type, 'leave'); assert.equal(P('turn green').palette, 'mint');
  assert.equal(P('my name is Ismail').name, 'Ismail'); assert.equal(P('your name is Pixel').name, 'Pixel'); assert.equal(P('what time is it?').type, 'time');
});
test('real questions go to the model', () => {
  for (const t of ['what is the capital of Morocco?', 'do you remember my name?', 'why do we dance', 'how do I open a jar', 'open constructor', 'what time is it in Tokyo?', 'remember when we talked about cats?', 'explain timers in javascript', 'my name is hard to pronounce, any tips for introductions?', 'start a story about a dragon', 'write me a poem about sleep', 'call me a taxi driver joke teller please now', 'search'])
    assert.equal(P(t), null, t);
});
test('model choice suits a laptop', () => {
  const ids = (...a) => a.map((id) => ({ id })); assert.equal(llm.paramsInBillions('qwen/qwen3.5-4b'), 4); assert.equal(llm.paramsInBillions('gemma4:e2b'), 2); assert.equal(llm.paramsInBillions('Qwen4-35B-A3B'), 35);
  assert.equal(llm.pickModel(ids('qwen4-35b', 'qwen3.5-9b', 'qwen3.5-4b', 'mystery'), ''), 'qwen3.5-4b'); assert.equal(llm.pickModel([{ id: 'a-4b' }, { id: 'b-9b', loaded: true }], ''), 'b-9b'); assert.equal(llm.pickModel(ids('a', 'b'), 'b'), 'b');
});
test('hidden reasoning is removed however it is cut', () => {
  const src = '<think>secret < </think>\n\nHello <b> and a < b'; for (let n = 1; n < 12; n++) { const f = new llm.ThinkFilter(); let o = ''; for (let i = 0; i < src.length; i += n) o += f.push(src.slice(i, i + n)); o += f.end(); assert.equal(o, 'Hello <b> and a < b', `chunk ${n}`); }
});
test('context keeps a stable start, then drops to half', () => {
  const ms = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(360) })); assert.equal(llm.contextStart(ms.slice(0, 5), 0, 1000), 0);
  const s = llm.contextStart(ms, 0, 1000); assert.ok(s > 30); assert.equal(ms[s].role, 'user'); assert.equal(llm.contextStart(ms, s, 1000), s);
});
test('settings reject junk', () => {
  assert.deepEqual(cleanSettings({ size: 'huge', volume: 9, name: 5, evil: 1, palette: 'mint', wakeLearned: ['a', 3], breakMinutes: 'x', __proto__: { a: 1 } }), { volume: 1, palette: 'mint', wakeLearned: ['a'] });
});
test('a damaged file is kept aside, not lost', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'momo-')), 's.json'); fs.writeFileSync(f, '{oops'); const j = new JsonFile(f, { a: 1 }); assert.equal(j.data.a, 1); assert.ok(fs.existsSync(`${f}.broken`)); j.data.a = 2; j.flush(); assert.equal(new JsonFile(f, {}).data.a, 2);
});
test('wake words are valid for the model', () => {
  const vocab = wake.parseVocab(fs.readFileSync(path.join(__dirname, '../assets/wake/tokens.txt'), 'utf8'));
  for (const n of ['Momo', 'Pixel', 'Zizou', "L'ami", 'Big Bear', 'Émile']) for (const k of [wake.buildKeywords(n, vocab), wake.buildTeachKeywords(n, vocab)]) { assert.ok(k, n); for (const l of k.split('\n')) for (const p of l.split(' ').filter((x) => !/^[:#@]/.test(x))) assert.ok(vocab.has(p), `${n}: ${p}`); }
  assert.ok(wake.wakeNameProblem('\u0645\u0648\u0645\u0648')); assert.ok(wake.wakeNameProblem('Bo')); assert.equal(wake.wakeNameProblem('Momo'), null);
});
test('ollama protocol', async () => {
  const http = require('http'); const seen = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (q.url === '/api/tags') return r.end(JSON.stringify({ models: [{ name: 'qwen3.5:4b' }, { name: 'nomic-embed-text' }] })); if (q.url === '/api/ps') return r.end('{"models":[]}'); seen.push(JSON.parse(b)); r.write('{"message":{"content":"Sal"},"done":false}\n{"message":{"con'); setTimeout(() => r.end('tent":"am"},"done":false}\n{"message":{"content":""},"done":true,"done_reason":"stop"}\n'), 20); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); process.env.MOMO_OLLAMA_URL = `http://127.0.0.1:${srv.address().port}`; const s = { ...DEFAULT_SETTINGS, provider: 'ollama' };
  const c = await llm.connect(s); assert.equal(c.model, 'qwen3.5:4b'); const r = await llm.chat(c, { messages: [], settings: s }); assert.equal(r.text, 'Salam'); assert.equal(seen[0].think, false); assert.equal(seen[0].options.num_ctx, 4096); srv.close();
});
test('chat engine: big file fits, failed turns never leave two user messages in a row', async () => {
  const m = await mockServer(); process.env.MOMO_LMSTUDIO_URL = m.url; const s = { ...DEFAULT_SETTINGS, provider: 'lmstudio' }; const data = { data: { chats: [], currentChat: '', memories: [{ id: '1', text: 'I like tea' }] }, save() {} };
  const e = new ChatEngine({ data, getSettings: () => s, emit() {}, pet() {}, act: async () => ({ reply: 'ok' }), startServer: async () => ({ ok: false }) });
  m.state.mode = 'oom'; await e.ask('first'); assert.equal(e.current.messages.at(-1).error.code, 'server'); m.state.mode = 'normal'; await e.ask('summarise', { name: 'big.txt', text: 'word '.repeat(40000) });
  const q = m.state.requests.at(-1).messages; assert.deepEqual(q.map((x) => x.role), ['system', 'user']); assert.match(q[0].content, /I like tea/); assert.ok(llm.estimateTokens(q.map((x) => x.content).join('')) + s.maxTokens < s.contextTokens); assert.match(q[1].content, /beginning only/);
  await e.ask('dance'); await e.ask('next'); assert.ok(!JSON.stringify(m.state.requests.at(-1).messages).includes('"dance"')); m.server.close(); m.server.closeAllConnections();
});
test('reminders fire, late ones are marked', async () => {
  const data = { data: { reminders: [{ id: 'x', at: Date.now() - 600000, text: 'old', kind: 'reminder' }] }, save() {} }; const got = []; const r = new Reminders(data, (x, late) => got.push([x.text, late])); r.check(); r.add({ at: Date.now() + 40, text: 'soon', kind: 'timer' }); await new Promise((d) => setTimeout(d, 90)); assert.deepEqual(got, [['old', true], ['soon', false]]); assert.equal(data.data.reminders.length, 0);
  assert.equal(when(Date.now() + 600_000), 'in 10 minutes');
});
