'use strict';
/**
 * Drives the real app. Run one group: node e2e/run.js <chat|errors|voice|body|settings>
 * Needs Playwright; on Linux without a display, prefix with xvfb-run.
 * The voice group needs MOMO_VOICE=<16 kHz wav of someone saying "Hey Momo" with pauses>.
 */
const { _electron } = require('playwright'); const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert/strict'); const { mockServer } = require('./mock-server.js');
const ROOT = path.join(__dirname, '..'); const SHOTS = process.env.MOMO_SHOTS; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

async function launch({ wav, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'momo-')), settings, url, args = [] }) {
  if (settings) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  const exe = process.env.MOMO_EXE || require('electron');
  const app = await _electron.launch({ executablePath: exe, args: ['--no-sandbox', '--use-fake-device-for-media-stream', ...(wav ? [`--use-file-for-fake-audio-capture=${wav}`] : []), ...(process.env.MOMO_EXE ? [] : [ROOT]), ...args], env: { ...process.env, MOMO_TEST: '1', MOMO_DATA_DIR: dir, MOMO_LMSTUDIO_URL: url, MOMO_OLLAMA_URL: 'http://127.0.0.1:9' } });
  const hook = (w) => { w.on('pageerror', (e) => errors.push(String(e))); w.on('console', (c) => { if (c.type() === 'error') errors.push(c.text()); }); }; app.windows().forEach(hook); app.on('window', hook);
  const until = async (fn, what, ms = 9000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(60); } throw new Error(`timed out: ${what} (last: ${JSON.stringify(last)})`); };
  const win = (name) => until(() => app.windows().find((w) => !w.isClosed() && w.url().includes(name)), `window ${name}`);
  const main = () => app.evaluate(() => globalThis.__momoMain.state);
  const summon = () => app.evaluate(() => globalThis.__momoMain.summon({ by: 'key' }));
  await until(async () => (await win('pet')).evaluate(() => !!window.__momo), 'pet ready');
  return { app, until, win, main, summon, dir, shot: async (w, n) => { if (SHOTS) await w.screenshot({ path: path.join(SHOTS, `${n}.png`), omitBackground: true }); }, close: () => app.close() };
}
const USED = { firstRun: false, wakeEnabled: false };
const say = async (p, t) => { await p.fill('#input', t); await p.press('#input', 'Enter'); };
const idle = (a, p) => a.until(() => p.evaluate(() => document.getElementById('send').getAttribute('aria-label') === 'Send' && !document.querySelector('.wait')), 'answer finished', 15000);

const groups = {
  async chat(m) {
    const a = await launch({ settings: USED, url: m.url }); await a.summon(); const p = await a.win('panel'); await a.until(async () => (await a.main()).panelOpen, 'panel opens'); await a.shot(p, 'empty');
    await say(p, 'Why is the sky blue?'); await a.until(() => p.locator('.momo .body').count(), 'streaming'); await a.shot(p, 'streaming'); await idle(a, p); await a.shot(p, 'answer');
    assert.equal(await p.locator('.momo li').count(), 2); assert.equal(await p.locator('.momo .code pre').textContent(), 'const sky = "blue";');
    const q = m.state.requests.filter((r) => r.max_tokens !== 1).at(-1); assert.equal(q.model, 'qwen/qwen3.5-4b'); assert.equal(q.messages.at(-1).content, 'Why is the sky blue?');
    await say(p, 'remind me in 1 second to smile'); const pet = await a.win('pet'); await a.until(() => pet.evaluate(() => !document.getElementById('bubble').hidden && document.getElementById('bubble').textContent === 'smile'), 'reminder bubble'); await a.shot(pet, 'reminder');
    await say(p, 'remember that I study design'); await a.until(() => p.getByText("I'll remember that").count(), 'memory'); await say(p, 'And now?'); await idle(a, p); assert.match(m.state.requests.at(-1).messages[0].content, /I study design/);
    await p.keyboard.press('Control+n'); await a.until(() => p.locator('.hello').count(), 'new chat'); await p.click('nav [data-go=history]'); await a.until(async () => (await p.locator('.past').count()) === 1, 'history'); await p.click('.past > button'); await a.until(() => p.locator('.me').first().isVisible(), 'reopened');
    await p.evaluate(() => { const { port1 } = new MessageChannel(); port1.close(); }); await p.keyboard.press('Escape'); await a.until(async () => !(await a.main()).panelOpen, 'closes'); await a.close();
    const b = await launch({ dir: a.dir, url: m.url }); await b.summon(); const p2 = await b.win('panel'); await b.until(async () => (await p2.locator('.me').count()) === 4, 'chat survives a restart'); await b.close();
  },
  async errors(m) {
    const a = await launch({ settings: USED, url: m.url }); await a.summon(); const p = await a.win('panel'); await a.until(async () => (await a.main()).panelOpen, 'open');
    m.state.mode = 'strict'; await say(p, 'strict'); await idle(a, p); assert.equal(await p.locator('.trouble').count(), 0); assert.equal(await p.locator('.momo .body').count(), 1);
    m.state.mode = 'think'; await say(p, 'think'); await idle(a, p); assert.equal((await p.locator('.momo .body').last().textContent()).trim(), 'The answer is 42.');
    m.state.mode = 'slow'; await say(p, 'slow'); await a.until(async () => (await p.locator('.momo .body').count()) === 3, 'slow text'); await p.click('#send'); await a.until(() => p.getByText('Stopped.').count(), 'stop works');
    m.state.mode = 'oom'; await say(p, 'oom'); await a.until(() => p.getByText('not enough memory').count(), 'server error shown');
    m.state.mode = 'down'; await p.getByRole('button', { name: 'Try again' }).last().click(); await a.until(() => p.getByText("I can't reach my brain").count(), 'offline help'); await a.shot(p, 'offline');
    m.state.mode = 'empty'; await p.getByRole('button', { name: 'Try again' }).last().click(); await a.until(() => p.getByText('No model found yet').count(), 'no models help');
    m.state.mode = 'normal'; await p.getByRole('button', { name: 'Try again' }).last().click(); await a.until(async () => (await p.locator('.trouble').count()) === 0 && (await p.locator('.momo .body').count()) === 4, 'recovers'); await a.close();
  },
  async voice(m) {
    assert.ok(process.env.MOMO_VOICE, 'set MOMO_VOICE'); const a = await launch({ settings: { firstRun: false, presence: 'visit' }, wav: process.env.MOMO_VOICE, url: m.url, args: ['--hidden'] });
    await a.until(async () => (await a.main()).workerReady && (await a.main()).micState === 'on', 'listening', 15000); assert.equal((await a.main()).present, false);
    await a.until(async () => (await a.main()).panelOpen, 'comes when called', 20000); const s = await a.main(); assert.equal(s.present, true); console.log('  heard his name while hidden and opened the chat');
    const p = await a.win('panel'); await p.click('nav [data-go=settings]'); await a.until(() => p.locator('#settings-body section').count(), 'settings'); await p.getByRole('button', { name: 'Teach me your voice' }).click();
    await a.until(() => p.getByText('Now I know how you say Momo').count(), 'voice teaching', 45000); await sleep(400); const saved = JSON.parse(fs.readFileSync(path.join(a.dir, 'settings.json'))); assert.ok(saved.wakeLearned.length && saved.wakeLearnedFor === 'Momo'); console.log('  learned spellings:', saved.wakeLearned.join(' | '));
    await p.click('#close'); await a.until(async () => !(await a.main()).panelOpen, 'closed'); await a.until(async () => (await a.main()).panelOpen, 'still hears after teaching', 20000); await a.close();
  },
  async body(m) {
    const a = await launch({ settings: { ...USED, presence: 'stay', energy: 'playful' }, url: m.url }); const pet = await a.win('pet'); await a.until(() => pet.evaluate(() => window.__momo.brain.state === 'free'), 'settles down');
    const pos = await a.main(); const b = await pet.evaluate(() => { const { brain } = window.__momo; return { x: brain.x, y: brain.y }; }); assert.ok(Math.abs(pos.petPos.x + 160 - b.x) < 25, 'window follows him');
    // Two simulated hours of living on his own, with petting, throws and naps mixed in.
    const sim = await pet.evaluate(async () => {
      const { Brain } = await import('momo://app/brain.js'); const { Character } = await import('momo://app/character.js'); const seen = {}; let said = 0; let bad = null; const ch = new Character(); const br = new Brain(ch, { say: () => { said++; }, sound() {}, gone() {} }); br.world = { x: 0, y: 0, width: 1536, height: 816 }; br.energy = { gap: [3, 8], fly: 1.35 };
      const moods = new Set(); br.arrive(null, () => br.free());
      for (let i = 0; i < 2 * 3600 * 60 && !bad; i++) {
        if (i % 1800 === 0) br.onCursor({ x: Math.random() * 1536, y: Math.random() * 816 });
        if (i % 20011 === 0 && br.state === 'free') { br.grab(); br.dragTo(br.x, br.y, 0); br.dragTo(br.x + 150, br.y - 100, 60); br.drop(); }
        if (i % 30011 === 0) br.nap(); if (i % 30011 === 9000) br.wake(); if (i % 41011 === 0) br.perch({ x: 1200, y: 260 }); if (i % 41011 === 3000) br.unperch();
        br.update(1 / 60); moods.add(ch.mood); seen[br.state] = (seen[br.state] || 0) + 1; const B = br.bounds(); if (!Number.isFinite(br.x + br.y + ch.s.squish.v)) bad = 'NaN'; else if (i > 200 && (br.x < B.l - 130 || br.x > B.r + 130 || br.y < B.t - 260 || br.y > B.b + 130)) bad = `out of bounds ${br.state} ${Math.round(br.x)},${Math.round(br.y)}`;
        for (const k in ch.s) if (Math.abs(ch.s[k].v) > 12) bad = `spring ${k} exploded`;
      } return { bad, seen, said, moods: [...moods] };
    }); console.log('  two simulated hours:', JSON.stringify(sim.seen), 'moods:', sim.moods.length, 'remarks:', sim.said); assert.equal(sim.bad, null); assert.ok(sim.moods.length >= 9);
    const box = await pet.evaluate(() => { const { brain } = window.__momo; brain.nextAct = 999; brain.anchor = { x: brain.x, y: brain.y }; return 1; }); assert.ok(box);
    await pet.mouse.move(160, 176); await pet.mouse.down(); await pet.mouse.up(); await a.until(async () => (await a.main()).panelOpen, 'click opens the chat'); await a.until(() => pet.evaluate(() => window.__momo.brain.state === 'perch'), 'sits on the panel'); await sleep(900);
    const where = await a.app.evaluate(({ BrowserWindow }) => globalThis.__momoMain.panel.getBounds()); const at = await pet.evaluate(() => ({ x: window.__momo.brain.x, y: window.__momo.brain.y })); assert.ok(Math.abs(at.x - where.x - 74) < 14 && Math.abs(at.y - where.y - 14) < 14, 'perched in the right spot');
    const p = await a.win('panel'); await say(p, 'bye'); await a.until(async () => !(await a.main()).present, 'flies away', 9000); assert.equal((await a.main()).panelOpen, false); await a.summon(); await a.until(async () => (await a.main()).panelOpen, 'comes back');
    await p.locator('#input').waitFor(); await pet.evaluate(async () => { const d = new DataTransfer(); d.items.add(new File(['milk, eggs, bread'], 'list.txt')); window.dispatchEvent(new DragEvent('drop', { dataTransfer: d })); }); await a.until(() => p.getByText('list.txt').isVisible(), 'eats a text file'); await p.press('#input', 'Enter'); await idle(a, p); assert.match(m.state.requests.at(-1).messages.at(-1).content, /milk, eggs, bread/); await a.close();
  },
  async settings(m) {
    const a = await launch({ url: m.url, settings: { wakeEnabled: false } }); const p = await a.win('panel'); await a.until(() => p.getByText("Hi, I'm Momo!").isVisible(), 'welcome'); await p.fill('#welcome input', 'Sara'); await p.getByRole('button', { name: 'Start chatting' }).click(); await a.until(() => p.getByText("What's up, Sara?").count(), 'knows the name');
    await p.click('nav [data-go=settings]'); await a.until(() => p.locator('#settings-body section').count(), 'settings'); await a.shot(p, 'settings'); await p.getByRole('button', { name: 'Mint' }).click(); await p.getByLabel('Size', { exact: false }).first().selectOption('large'); const pet = await a.win('pet'); await a.until(() => pet.evaluate(() => window.__momo.brain.R === 58 && window.__momo.ch.palette.name === 'Mint'), 'applies live');
    await p.locator('#settings-body').evaluate((n) => { n.scrollTop = 560; }); await a.shot(p, 'settings2'); await p.emulateMedia({ colorScheme: 'dark' }); await p.locator('#settings-body').evaluate((n) => { n.scrollTop = 0; }); await a.shot(p, 'settings-dark');
    await p.click('#settings .bar button'); await say(p, 'your name is Pixel'); await a.until(async () => (await p.locator('#title').textContent()) === 'Pixel', 'renamed'); await say(p, 'Why is the sky blue?'); await idle(a, p); await a.shot(p, 'answer-dark');
    await p.click('#close'); await sleep(400); await a.close(); const s = JSON.parse(fs.readFileSync(path.join(a.dir, 'settings.json'))); assert.deepEqual([s.name, s.userName, s.palette, s.size, s.firstRun], ['Pixel', 'Sara', 'mint', 'large', false]);
  },
};
(async () => {
  const name = process.argv[2]; const m = await mockServer(); await groups[name](m); m.server.close(); m.server.closeAllConnections(); assert.deepEqual(errors, [], 'no errors in the windows'); console.log(`PASS ${name}`); process.exit(0);
})().catch((e) => { console.log(`FAIL ${process.argv[2]}:`, e.message.slice(0, 900), errors.slice(0, 5)); process.exit(1); });
