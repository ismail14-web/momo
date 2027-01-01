import { render } from './markdown.js';
import { PALETTES } from './character.js';

const api = window.momo;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null && k !== undefined)); return n; };
const icon = (id) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', `#${id}`); s.append(u); return s; };
const button = (text, onclick, cls = 'btn') => el('button', { type: 'button', className: cls, textContent: text, onclick });

let state = { messages: [], history: [], busy: false }; let server = { ok: null }; let info = null; let view = 'chat';
let live = null; let attached = null;

// ---- views -----------------------------------------------------------------
function show(name) {
  if (view === 'welcome' && name !== 'welcome' && info?.settings.firstRun) set({ firstRun: false });
  view = name; for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== name;
  api.invoke('wake:test', name === 'welcome'); api.send('panel:view', name);
  if (name === 'settings') drawSettings(); if (name === 'welcome') drawWelcome(); if (name === 'history') drawHistory();
  if (name === 'chat') { drawChat(); $('input').focus(); }
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]'); if (go) show(view === go.dataset.go ? 'chat' : go.dataset.go);
  const link = e.target.closest('a[data-url]'); if (link) { e.preventDefault(); api.invoke('open:link', link.dataset.url); }
  const copy = e.target.closest('[data-copy]'); if (copy) { api.invoke('copy', copy.dataset.copy); const was = copy.textContent; copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = was; }, 1200); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (view !== 'chat' && view !== 'welcome') show('chat'); else api.send('panel:close'); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'n') { e.preventDefault(); api.invoke('chat:new'); show('chat'); }
});
$('close').onclick = () => { if (view === 'welcome') show('chat'); api.send('panel:close'); };
$('new').onclick = () => { api.invoke('chat:new'); show('chat'); };

// ---- chat ------------------------------------------------------------------
const log = $('log');
const atEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 60;
const toEnd = () => { log.scrollTop = log.scrollHeight; };

const IDEAS = [
  ['Explain what I copied', 'Uses the text in your clipboard', async () => withClipboard('Explain this simply:')],
  ['Fix my writing', 'Corrects the text in your clipboard', async () => withClipboard('Correct the spelling and grammar of this text. Give only the corrected text:')],
  ['Remind me in 10 minutes to stretch', 'Timers and reminders work without the model', () => send('Remind me in 10 minutes to stretch')],
  ['Tell me something surprising', null, () => send('Tell me one surprising fact, in two sentences.')],
];
async function withClipboard(lead) {
  const text = (await api.invoke('chat:clipboard')).trim();
  if (!text) { input.placeholder = 'Copy some text first, then try again'; input.focus(); return; }
  send(`${lead}\n\n${text}`);
}

function drawChat() {
  const stick = atEnd(); log.textContent = '';
  if (!state.messages.length && !state.busy) {
    const s = info?.settings; log.append(el('div', { className: 'hello' }, el('h3', { textContent: s?.userName ? `What's up, ${s.userName}?` : 'What can I do for you?' }), el('p', { textContent: 'Ask me anything. It all stays on this laptop.' }),
      el('div', { className: 'ideas' }, ...IDEAS.map(([t, d, fn]) => el('button', { type: 'button', onclick: fn }, t, d ? el('small', { textContent: d }) : null)))));
  }
  state.messages.forEach((m, i) => log.append(drawMessage(m, i === state.messages.length - 1)));
  live = null; if (state.busy) { live = { text: '', node: el('div', { className: 'momo' }, waiting('Thinking')) }; log.append(live.node); }
  if (stick || state.busy) toEnd(); syncComposer();
}
const waiting = (text) => el('span', { className: 'wait' }, el('b', {}, el('i'), el('i'), el('i')), el('span', { textContent: text }));

function drawMessage(m, lastOne) {
  if (m.role === 'user') return el('div', { className: 'me', dir: 'auto' }, m.file ? el('span', { className: 'filetag', textContent: m.file }) : null, m.text);
  const box = el('div', { className: 'momo' });
  if (m.text) box.append(el('div', { className: 'body' }, render(m.text)));
  if (m.cut) box.append(el('div', { className: 'note', textContent: 'I ran out of room here. Ask me to continue, or raise the answer length in settings.' }));
  if (m.stopped) box.append(el('div', { className: 'note', textContent: 'Stopped.' }));
  if (m.error) box.append(trouble(m.error, lastOne));
  else if (m.text && !m.local) { const c = button('Copy', null, ''); c.dataset.copy = m.text; box.append(el('div', { className: 'tools' }, c, lastOne ? button('Try again', () => api.invoke('chat:retry'), '') : null)); }
  return box;
}

const isStudio = () => !['ollama', 'custom'].includes(info?.settings.provider);
function trouble(error, lastOne) {
  const again = lastOne ? button('Try again', () => api.invoke('chat:retry'), 'btn main') : null; const box = (title, ...kids) => el('div', { className: 'trouble' }, el('h3', { textContent: title }), ...kids);
  if (error.code === 'offline') return box("I can't reach my brain", brainSteps(), el('div', { className: 'acts' }, again, startButton()));
  if (error.code === 'no-models') return box('No model found yet', el('p', { textContent: 'The server is running, but it has no chat model. In LM Studio, download one such as Qwen3.5 4B, then try again.' }), el('div', { className: 'acts' }, again));
  if (error.code === 'bad-url') return box("That server address doesn't look right", el('p', { textContent: 'It should look like http://127.0.0.1:1234' }), el('div', { className: 'acts' }, button('Open settings', () => show('settings'), 'btn main')));
  if (error.code === 'only-thinking' || error.code === 'empty') return box('I thought about it but said nothing', el('p', { textContent: 'This model used its whole answer on hidden reasoning. Turn off thinking for it in LM Studio, or raise the answer length in settings.' }), el('div', { className: 'acts' }, again));
  return box('The model ran into a problem', el('p', { textContent: error.detail || 'Unknown error' }), el('p', { className: 'hint', textContent: 'If it mentions memory, close some apps or choose a smaller model.' }), el('div', { className: 'acts' }, again));
}
function brainSteps() {
  if (!isStudio()) return el('p', { textContent: info.settings.provider === 'ollama' ? 'Start Ollama on this laptop, then try again.' : `Nothing answered at ${info.settings.customUrl || 'the custom address'}.` });
  return el('ol', {}, el('li', { textContent: 'Open LM Studio.' }), el('li', { textContent: 'Go to the Developer tab and switch the server on.' }), el('li', { textContent: 'Load a small model, such as Qwen3.5 4B.' }));
}
function startButton() {
  if (!isStudio()) return null;
  const b = button('Start it for me', async () => {
    b.disabled = true; b.textContent = 'Starting...'; const r = await api.invoke('server:start'); server = r.server; drawStatus(); b.disabled = false;
    b.textContent = r.server.ok ? 'It works!' : r.ok ? 'Started, load a model' : r.reason === 'not-found' ? "Couldn't find LM Studio" : "Didn't start";
  }); return b;
}

const input = $('input');
function send(text) {
  text = (text ?? input.value).trim(); if ((!text && !attached) || state.busy) return;
  api.invoke('chat:ask', { text, file: attached }); input.value = ''; attached = null; grow(); syncComposer(); toEnd();
}
function grow() { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; }
function syncComposer() {
  const b = $('send'); const busy = state.busy; b.disabled = !busy && !input.value.trim() && !attached; b.setAttribute('aria-label', busy ? 'Stop' : 'Send');
  b.firstElementChild.firstElementChild.setAttribute('href', busy ? '#i-stop' : '#i-send');
  $('attached').hidden = !attached; if (attached) $('attached').firstElementChild.textContent = attached.name;
  input.placeholder = attached ? 'What should I do with it?' : `Message ${info?.settings.name || 'Momo'}`;
}
let typingAt = 0;
input.addEventListener('input', () => { grow(); syncComposer(); if (Date.now() - typingAt > 900) { typingAt = Date.now(); api.send('panel:typing'); } });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$('composer').addEventListener('submit', (e) => { e.preventDefault(); if (state.busy) api.invoke('chat:stop'); else send(); });
$('attach').onclick = () => $('file').click();
$('attached').querySelector('button').onclick = () => { attached = null; syncComposer(); input.focus(); };
$('file').onchange = async () => { const f = $('file').files[0]; $('file').value = ''; if (f) takeFile(f); };
async function takeFile(f) {
  const text = f.size <= 2_000_000 ? await f.text() : null;
  if (text === null || text.slice(0, 4000).includes('\u0000')) { input.placeholder = 'I can only read text files for now'; return; }
  attached = { name: f.name, text: text.slice(0, 200_000) }; syncComposer(); input.focus();
}
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { show('chat'); takeFile(f); } });

// ---- history ---------------------------------------------------------------
function drawHistory() {
  const list = $('history-list'); list.textContent = '';
  if (!state.history.length) list.append(el('p', { className: 'hint', textContent: 'Your chats will show up here. They are saved only on this laptop.' }));
  for (const c of state.history) {
    const del = el('button', { type: 'button', className: 'icon', title: 'Delete chat', onclick: () => api.invoke('chat:delete', c.id) }, icon('i-x')); del.setAttribute('aria-label', 'Delete chat');
    list.append(el('div', { className: `past${c.current ? ' now' : ''}` }, el('button', { type: 'button', onclick: () => { api.invoke('chat:open', c.id); show('chat'); } }, el('b', { textContent: c.title, dir: 'auto' }), el('small', { textContent: new Date(c.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) })), del));
  }
}

// ---- settings --------------------------------------------------------------
const set = (patch) => api.invoke('settings:set', patch);
const S = () => info.settings;
const field = (label, hint, control, stack) => el('label', { className: `field${stack ? ' stack' : ''}` }, el('span', {}, label, hint ? el('small', { textContent: hint }) : null), control);
const toggle = (key, label, hint) => { const c = el('input', { type: 'checkbox', className: 'switch', checked: S()[key], onchange: () => set({ [key]: c.checked }) }); return field(label, hint, c); };
const choose = (key, label, options, hint) => { const c = el('select', { onchange: () => set({ [key]: c.value }) }, ...options.map(([v, t]) => el('option', { value: v, textContent: t, selected: S()[key] === v }))); return field(label, hint, c); };
const numeric = (key, label, hint, min, max, step = 1) => { const c = el('input', { type: 'number', min, max, step, value: S()[key], onchange: () => set({ [key]: c.value }) }); return field(label, hint, c); };
const slide = (key, label, hint) => { const c = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: S()[key], onchange: () => set({ [key]: Number(c.value) }) }); return field(label, hint, c); };
const typed = (key, label, hint, placeholder = '') => { const c = el('input', { type: 'text', value: S()[key], placeholder, maxLength: 200, onchange: () => set({ [key]: c.value }) }); return field(label, hint, c); };

function nameField() {
  const bad = el('p', { className: 'oops', hidden: true });
  const c = el('input', { type: 'text', value: S().name, maxLength: 20, onchange: async () => { const r = await set({ name: c.value }); bad.hidden = !r.error; bad.textContent = r.error || ''; } });
  return [field('Name', 'What you call to make me appear', c), bad];
}
function swatches() {
  const row = el('div', { className: 'swatches' }, ...Object.entries(PALETTES).map(([id, p]) => {
    const b = el('button', { type: 'button', title: p.name, onclick: () => { set({ palette: id }); row.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); } }); b.style.background = `radial-gradient(${p.core}, ${p.rim})`; b.setAttribute('aria-label', p.name); b.setAttribute('aria-pressed', S().palette === id); return b;
  })); return el('div', { className: 'field' }, el('span', { textContent: 'Color' }), row);
}

const MIC_TEXT = {
  on: () => [`Listening for "Hey ${S().name}"`, 'good'], off: () => ['Voice calling is off', ''], lost: () => ['The microphone was unplugged, looking for another one', 'oops'],
  denied: () => ['Windows is blocking the microphone. Open Settings > Privacy & security > Microphone and allow desktop apps.', 'oops'], missing: () => ['No microphone found', 'oops'], error: () => ["The microphone didn't start. Another app may be using it.", 'oops'],
};
function micLine() {
  const line = el('p', { className: 'hint' }); line.dataset.live = 'mic'; fillMic(line); return line;
}
function fillMic(line) { const m = info.mic; const [t, c] = (m.blocked && m.state !== 'on' ? MIC_TEXT.denied : MIC_TEXT[m.state] || MIC_TEXT.off)(); const wait = m.state === 'on' && !m.ready; line.textContent = wait ? 'Warming up my ears...' : t; line.className = `hint ${wait ? '' : c}`; }
const meter = () => { const i = el('i'); i.dataset.live = 'level'; return el('div', { className: 'meter' }, i); };

function teachBlock() {
  const text = el('p', { className: 'hint', textContent: S().wakeLearnedFor === S().name && S().wakeLearned.length ? `I know how you say ${S().name}.` : `If I often miss you, say my name three times so I learn your accent.` }); text.dataset.live = 'teach';
  const b = button('Teach me your voice', async () => { const r = await api.invoke('wake:teach'); text.textContent = r.error || `Say "Hey ${S().name}" three times, with a short pause between.`; }); b.dataset.live = 'teach-button';
  return el('div', {}, text, el('div', { className: 'acts' }, b));
}
async function micChoice() {
  const list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  return choose('micId', 'Microphone', [['', 'Windows default'], ...list.map((d, i) => [d.deviceId, d.label || `Microphone ${i + 1}`])]);
}
function modelField() {
  const names = server.models || []; const cur = S().model; const opts = [['', server.model && !cur ? `Pick for me (${server.model})` : 'Pick for me'], ...names.map((n) => [n, n])]; if (cur && !names.includes(cur)) opts.push([cur, `${cur} (not found)`]);
  const c = el('select', { onchange: () => set({ model: c.value }) }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: cur === v }))); return field('Model', null, c, true);
}
function prettyKeys(a) { return a.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + '); }
function shortcutField() {
  const c = el('input', { type: 'text', readOnly: true, value: S().shortcut ? prettyKeys(S().shortcut) : 'None' });
  c.onfocus = () => { c.value = 'Press keys...'; }; c.onblur = () => { c.value = S().shortcut ? prettyKeys(S().shortcut) : 'None'; };
  c.onkeydown = (e) => {
    if (e.key === 'Tab') return; e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { c.blur(); return; } if (e.key === 'Backspace') { set({ shortcut: '' }).then(() => c.blur()); return; }
    const key = e.code === 'Space' ? 'Space' : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : null; if (!key || !(e.ctrlKey || e.altKey || e.metaKey)) return;
    set({ shortcut: [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', key].filter(Boolean).join('+') }).then(() => c.blur());
  };
  return field('Keyboard shortcut', info.shortcutOk ? 'Shows or hides the chat' : 'Another app already uses this one', c);
}
const removable = (items, text, channel, empty) => (items.length ? el('ul', { className: 'list' }, ...items.map((m) => { const b = el('button', { type: 'button', className: 'icon', onclick: () => api.invoke(channel, m.id) }, icon('i-x')); b.setAttribute('aria-label', 'Remove'); return el('li', {}, el('span', { textContent: text(m), dir: 'auto' }), b); })) : el('p', { className: 'hint', textContent: empty }));
const section = (title, ...kids) => el('section', {}, el('h3', { textContent: title }), ...kids.flat().filter(Boolean));

let drawing = 0;
async function drawSettings() {
  if (!info) return; const run = ++drawing; const mics = await micChoice(); if (run !== drawing) return;
  const body = $('settings-body'); const top = body.scrollTop; body.textContent = '';
  const memories = el('div'); memories.dataset.live = 'memories'; const rem = el('div'); rem.dataset.live = 'reminders';
  body.append(
    section('Me', nameField(), swatches(), choose('size', 'Size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]), choose('energy', 'Energy', [['calm', 'Calm'], ['normal', 'Normal'], ['playful', 'Playful']], 'How often I fly around'),
      choose('presence', 'When not chatting', [['visit', 'Fly away later'], ['stay', 'Stay on my desktop']]), S().presence === 'visit' ? numeric('visitMinutes', 'Minutes before I leave', null, 1, 240) : null),
    section('Calling me', toggle('wakeEnabled', 'Come when I hear my name', 'Works offline. Nothing is recorded.'), micLine(), meter(), mics, slide('wakeSensitivity', 'Sensitivity', 'Higher hears you better, but may trigger by mistake'), toggle('wakeBareName', `Also react to just "${S().name}"`, `Less reliable than "Hey ${S().name}"`), teachBlock(), shortcutField()),
    section('My brain', brainLine(), choose('provider', 'App', [['auto', 'Find it for me'], ['lmstudio', 'LM Studio'], ['ollama', 'Ollama'], ['custom', 'Other address']]), S().provider === 'custom' ? typed('customUrl', 'Address', null, 'http://127.0.0.1:1234') : null, modelField(),
      isStudio() ? toggle('autoStartServer', 'Start LM Studio when I need it') : null, choose('style', 'How I talk', [['friendly', 'Friendly'], ['short', 'Very short'], ['teacher', 'Like a teacher'], ['cheeky', 'Cheeky']]),
      numeric('maxTokens', 'Longest answer', 'In tokens, about 0.75 words each', 64, 8192, 50), numeric('contextTokens', 'Context size', 'Match the number in LM Studio', 1024, 131072, 512)),
    section('Habits', toggle('sounds', 'Sounds'), slide('volume', 'Volume'), numeric('breakMinutes', 'Break reminder', 'After this many busy minutes, 0 for never', 0, 240, 5), toggle('launchAtLogin', 'Start with Windows')),
    section('Reminders', rem), section('What I remember about you', typed('userName', 'Your name', null), memories),
    el('p', { className: 'hint', textContent: `${S().name} ${info.version}. Chats, reminders and memories are saved only on this laptop.` }),
  );
  fillLists(); body.scrollTop = top;
}
function fillLists() {
  document.querySelector('[data-live=memories]')?.replaceChildren(removable(info.memories, (m) => m.text, 'memory:remove', 'Nothing yet. Write "remember that..." in the chat.'));
  document.querySelector('[data-live=reminders]')?.replaceChildren(removable(info.reminders, (r) => `${r.text} (${r.when})`, 'reminder:remove', 'None. Write "remind me in 20 minutes to..." in the chat.'));
}
function brainText() {
  if (server.ok === null) return ['Looking for a model server...', '']; if (server.ok) return [`Connected to ${{ lmstudio: 'LM Studio', ollama: 'Ollama' }[server.kind] || 'your server'}, using ${server.model}`, 'good'];
  return [{ 'no-models': 'The server is on, but has no chat model yet', 'bad-url': "That address doesn't look right" }[server.reason] || 'Not connected yet', 'oops'];
}
function brainLine() {
  const p = el('p'); p.dataset.live = 'brain'; fillBrain(p); const b = button('Check again', async () => { b.disabled = true; server = await api.invoke('server:check'); b.disabled = false; drawStatus(); });
  return el('div', {}, p, el('div', { className: 'acts' }, b, server.ok ? null : startButton()));
}
function fillBrain(p) { const [t, c] = brainText(); p.textContent = t; p.className = `hint ${c}`; }

// ---- welcome ---------------------------------------------------------------
function drawWelcome() {
  if (!info) return; const body = $('welcome-body'); body.textContent = ''; const heard = el('p', { className: 'hint' }); heard.dataset.live = 'heard';
  const steps = brainSteps(); steps.className = 'how';
  body.append(el('h2', { textContent: `Hi, I'm ${S().name}!` }), el('p', { className: 'lead', textContent: 'I live on your screen. Call me and I fly over to help.' }),
    section('What should I call you?', el('div', { className: 'field stack' }, el('input', { type: 'text', value: S().userName, placeholder: 'Your name', maxLength: 40, onchange: (e) => set({ userName: e.target.value }) }))),
    section(`Try it: say "Hey ${S().name}"`, micLine(), meter(), heard, el('p', { className: 'hint', textContent: `Or press ${prettyKeys(S().shortcut || 'the tray icon')} any time.` })),
    section('Connect my brain', brainLine(), server.ok ? null : steps),
    button('Start chatting', () => show('chat'), 'btn main go'));
}

// ---- events ----------------------------------------------------------------
function drawStatus() {
  const s = $('status'); s.className = server.ok ? 'ok' : server.ok === false ? 'bad' : '';
  s.lastElementChild.textContent = server.ok ? server.model.split('/').pop() : server.ok === false ? (server.reason === 'no-models' ? 'No model yet' : 'Brain not connected') : 'Looking for my brain'; s.title = brainText()[0];
  document.querySelectorAll('[data-live=brain]').forEach(fillBrain);
}
const events = {
  view: (p) => show(p.view === 'chat' && info?.settings.firstRun ? 'welcome' : p.view),
  state: (p) => { const moved = p.id !== state.id; state = p; if (view === 'chat') drawChat(); if (moved) toEnd(); if (view === 'history') drawHistory(); },
  delta: (p) => {
    if (!live) return; const stick = atEnd(); live.text += p.text;
    if (!live.raf) live.raf = requestAnimationFrame(() => { if (!live) return; live.raf = 0; live.node.replaceChildren(el('div', { className: 'body' }, render(live.text))); if (stick) toEnd(); });
  },
  thinking: () => { if (live && !live.text) { const t = live.node.querySelector('.wait > span'); if (t) t.textContent = 'Thinking it through'; } },
  server: (p) => { const was = JSON.stringify(server); server = p; drawStatus(); if (was !== JSON.stringify(p) && !document.querySelector('.scroll :focus')) { if (view === 'settings') drawSettings(); if (view === 'welcome') drawWelcome(); } },
  data: (p) => {
    const first = !info; const before = info?.settings; info = p; document.documentElement.style.setProperty('--accent', (PALETTES[p.settings.palette] || PALETTES.sky).accent); $('title').textContent = p.settings.name;
    document.querySelectorAll('[data-live=mic]').forEach(fillMic); syncComposer();
    if (!first && view === 'chat' && !state.messages.length && !state.busy) drawChat();
    if (first) show(p.settings.firstRun ? 'welcome' : view);
    else if (view === 'settings') { if (['provider', 'presence', 'name', 'shortcut', 'model'].some((k) => before[k] !== p.settings[k]) || p.shortcutOk !== info.shortcutOk) drawSettings(); else fillLists(); }
  },
  level: (v) => document.querySelectorAll('[data-live=level]').forEach((i) => { i.style.width = `${Math.min(100, Math.sqrt(v) * 230)}%`; }),
  heard: () => document.querySelectorAll('[data-live=heard]').forEach((p) => { p.textContent = 'I heard you! That works.'; p.className = 'hint good'; }),
  teach: (p) => document.querySelectorAll('[data-live=teach]').forEach((t) => { t.textContent = p.done ? `Thank you! Now I know how you say ${S().name}.` : p.stopped ? "I didn't catch it three times. Try again a bit closer to the microphone, or pick an easier name." : `Heard you ${p.count} of ${p.need} times. Again!`; }),
  feed: (p) => { show('chat'); attached = p; syncComposer(); input.focus(); },
};
api.on('panel:event', ({ type, payload }) => events[type]?.(payload));
api.send('panel:ready');
