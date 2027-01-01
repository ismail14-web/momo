'use strict';
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, nativeImage, session, clipboard, powerMonitor, utilityProcess, MessageChannelMain, Notification, systemPreferences } = require('electron');
const path = require('path');
const { randomUUID } = require('crypto');
const { JsonFile, DEFAULT_SETTINGS, cleanSettings } = require('./store.js');
const { PET, registerScheme, serveRenderer, createPet, createPanel, panelBounds, perchSpot, workAreaAt } = require('./windows.js');
const { ChatEngine } = require('./chat.js');
const { Reminders, when } = require('./reminders.js');
const { startLmStudio } = require('./server-start.js');
const { openApp, openWeb } = require('./apps.js');
const { greeting, LINES, pick } = require('./personality.js');
const { wakeNameProblem } = require('../shared/wakewords.js');

const TEST = !!process.env.MOMO_TEST;
const ASSETS = path.join(__dirname, '..', '..', 'assets');
if (process.env.MOMO_DATA_DIR) app.setPath('userData', process.env.MOMO_DATA_DIR);
app.setAppUserModelId('app.momo.companion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
// Momo has no business on the internet: no component updates, no dictionaries.
for (const flag of ['disable-component-update', 'disable-background-networking']) app.commandLine.appendSwitch(flag);
registerScheme();

if (!app.requestSingleInstanceLock()) app.quit();
else { app.on('second-instance', () => summon({ by: 'launch' })); app.whenReady().then(start); }

let settings; let data; let chat; let reminders; let tray;
let pet; let petReady = false; const petQueue = [];
let panel = null; let panelReady = null; let panelTimer = null; let panelSide = 'right';
let present = false; let lastTouch = Date.now(); let quietUntil = 0;
let hit = { r: 50, cx: PET.cx, cy: PET.cy, bubble: null }; let held = false; let over = false;
let petPos = { x: -4000, y: -4000 };
let worker = null; let workerReady = false; let micState = 'off'; let wakeTest = false; let teach = null; let crashes = 0;
const bubbles = new Map();

const S = () => settings.data;
const order = (o) => { if (petReady && !pet.isDestroyed()) pet.webContents.send('pet:order', o); else petQueue.push(o); };
const toPanel = (type, payload) => { if (panel && !panel.isDestroyed()) panel.webContents.send('panel:event', { type, payload }); };
const panelOpen = () => !!panel && !panel.isDestroyed() && panel.isVisible();

// ---------------------------------------------------------------------------
function start() {
  settings = new JsonFile(path.join(app.getPath('userData'), 'settings.json'), DEFAULT_SETTINGS);
  settings.data = { ...DEFAULT_SETTINGS, ...cleanSettings(settings.data) };
  data = new JsonFile(path.join(app.getPath('userData'), 'momo.json'), { chats: [], currentChat: '', memories: [], reminders: [] });
  for (const key of ['chats', 'memories', 'reminders']) if (!Array.isArray(data.data[key])) data.data[key] = [];
  chat = new ChatEngine({ data, getSettings: S, emit: toPanel, pet: order, act, startServer: startLmStudio });
  reminders = new Reminders(data, remind);

  serveRenderer();
  session.defaultSession.setSpellCheckerEnabled(false);
  // Belt and braces: his windows can load his own files and nothing else.
  session.defaultSession.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^(momo|file|devtools|blob|data):/.test(d.url) }));
  // Only his own pages get the microphone, and nothing gets anything else.
  const allow = (wc, perm, url) => perm === 'media' && String(url || '').startsWith('momo://app');
  session.defaultSession.setPermissionRequestHandler((wc, perm, done, d) => done(allow(wc, perm, d.requestingUrl) && !(d.mediaTypes || []).includes('video')));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allow(wc, perm, origin) || perm === 'clipboard-sanitized-write');

  Menu.setApplicationMenu(process.platform === 'darwin' ? undefined : null);
  pet = createPet(); wireIpc(); buildTray(); bindShortcut(); startCursorWatch(); startRoutine(); reminders.check();
  for (const ev of ['display-metrics-changed', 'display-removed']) screen.on(ev, () => { sendWorld(); if (panelOpen()) { panel.setBounds(panelBounds(area(), panelSide)); order({ type: 'perch-move', spot: perchSpot(panel.getBounds()) }); } });
  powerMonitor.on('resume', () => { reminders.check(); syncMic(); });
  powerMonitor.on('lock-screen', () => order({ type: 'mic', on: false }));
  powerMonitor.on('unlock-screen', () => syncMic());
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => { app.quitting = true; settings.flush(); data.flush(); worker?.kill(); });
}

let home = null; // work area he currently lives in
const area = () => home || (home = screen.getPrimaryDisplay().workArea);
function sendWorld(point) { home = workAreaAt(point || { x: petPos.x + PET.cx, y: petPos.y + PET.cy }); order({ type: 'world', area: home }); }

function petIsReady() {
  petReady = true; sendWorld(screen.getCursorScreenPoint()); sendSettings(); petQueue.splice(0).forEach(order); syncWake();
  const hidden = process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin;
  if (S().firstRun) { showPet(); openPanel({ view: 'welcome', text: `Hi! I'm ${S().name}!` }); } else if (!hidden || S().presence === 'stay') arrive(greeting(S()));
}
const sendSettings = () => order({ type: 'settings', settings: S(), lines: LINES });

// ---- presence --------------------------------------------------------------
const touch = () => { lastTouch = Date.now(); };
function showPet() { present = true; touch(); if (!pet.isVisible()) { pet.setPosition(-4000, -4000); pet.showInactive(); pet.setAlwaysOnTop(true, 'screen-saver'); } }
function arrive(text, at) { showPet(); order({ type: 'arrive', text, at }); }

/** He was called: fly over and open the chat, ready to type. */
function summon({ by }) {
  quietUntil = 0;
  if (!present) sendWorld(screen.getCursorScreenPoint());
  showPet();
  if (panelOpen()) { panel.focus(); order({ type: 'mood', mood: 'listening', seconds: 2, sound: 'listen' }); return; }
  openPanel({ text: greeting(S()), sound: by === 'voice' ? 'listen' : undefined });
}
function toggle() { if (panelOpen() && panel.isFocused()) closePanel(); else summon({ by: 'key' }); }
function goAway(text = pick(LINES.leave)) { if (panelOpen()) closePanel(true); order({ type: 'leave', text }); }

// ---- panel -----------------------------------------------------------------
function openPanel({ view = 'chat', text, sound } = {}) {
  clearTimeout(panelTimer); touch();
  if (!panelOpen()) panelSide = present && petPos.x > -2000 && petPos.x + PET.cx < area().x + area().width * 0.38 ? 'left' : 'right';
  if (!panel || panel.isDestroyed()) {
    panelReady = Promise.withResolvers(); panel = createPanel(area(), panelSide);
    panel.on('move', () => { if (panelOpen()) order({ type: 'perch-move', spot: perchSpot(panel.getBounds()) }); });
    panel.on('focus', () => pet.moveTop());
    panel.on('close', (e) => { if (!app.quitting && !panel.leaving) { e.preventDefault(); closePanel(); } });
  } else if (!panelOpen()) panel.setBounds(panelBounds(area(), panelSide));
  order({ type: 'perch', spot: perchSpot(panel.getBounds()), text, sound });
  panelReady.promise.then(() => { toPanel('view', { view }); panel.show(); panel.focus(); pet.moveTop(); toPanel('state', chat.state()); chat.warmUp(); });
}
function closePanel(leaving = false) {
  if (!panelOpen()) return;
  panel.hide(); touch(); order({ type: 'mic-level', on: false }); wakeTest = false; if (teach) stopTeach();
  if (!leaving) order({ type: 'unperch' });
  // Give the memory back if the chat isn't reopened soon.
  panelTimer = setTimeout(() => { if (panel && !panel.isDestroyed() && !panel.isVisible() && !chat.busy) { panel.leaving = true; panel.destroy(); panel = null; } }, 5 * 60_000);
}

// ---- things he can do without the model ------------------------------------
async function act(i) {
  const s = S();
  switch (i.type) {
    case 'remind': { const r = reminders.add(i); panelData(); return { mood: 'happy', reply: i.kind === 'timer' ? `Timer set! It rings ${when(r.at)}.` : `Okay! I'll remind you ${when(r.at)}: ${r.text}` }; }
    case 'remind-help': return { mood: 'curious', reply: 'When should I remind you? For example: "remind me in 20 minutes to check the oven" or "remind me at 6pm to call mum".' };
    case 'remind-list': return { reply: reminders.list.length ? `Coming up:\n${reminders.list.map((r) => `- ${r.text} (${when(r.at)})`).join('\n')}` : 'No reminders right now.' };
    case 'remind-clear': { const n = reminders.clear(); panelData(); return { reply: n ? `Done, I cleared ${n === 1 ? 'it' : `all ${n}`}.` : 'There was nothing to cancel.' }; }
    case 'remember': {
      data.data.memories.push({ id: randomUUID(), text: i.text }); data.data.memories.splice(0, Math.max(0, data.data.memories.length - 40)); data.save(); panelData();
      return { mood: 'love', reply: "Got it, I'll remember that." };
    }
    case 'memory-list': { const m = data.data.memories; const list = [...(s.userName ? [`Your name is ${s.userName}`] : []), ...m.map((x) => x.text)]; return { mood: 'happy', reply: list.length ? `Here is what you told me:\n${list.map((x) => `- ${x}`).join('\n')}` : 'Nothing yet. Say "remember that..." and I will.' }; }
    case 'memory-clear': data.data.memories = []; data.save(); change({ userName: '' }); return { mood: 'sad', reply: 'Okay, I forgot everything you told me about yourself.' };
    case 'time': return { mood: 'happy', reply: `It's ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` };
    case 'date': return { mood: 'happy', reply: `It's ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` };
    case 'open': return (await openWeb(i.url)) ? { mood: 'happy', reply: `Opening ${i.label}!` } : { mood: 'sad', reply: "I couldn't open that." };
    case 'app': return (await openApp(i.app)) ? { mood: 'happy', reply: `Opening ${i.app}!` } : { mood: 'sad', reply: `I couldn't open ${i.app} on this computer.` };
    case 'trick': order({ type: 'trick', trick: i.trick }); return { reply: { dance: 'La la la~', spin: 'Wheee!', fly: 'Watch this!', jump: 'Boing!', wave: 'Hiii!', sleep: 'Zzz...', wake: "I'm awake!", smile: 'Like this?', come: 'Coming!' }[i.trick] };
    case 'leave': { const text = pick(i.night ? LINES.night : LINES.leave); setTimeout(() => goAway(text), 900); return { mood: 'happy', reply: text }; }
    case 'color': change({ palette: i.palette }); return { mood: 'starry', reply: `Ta-da! I'm ${i.word} now.` };
    case 'username': change({ userName: i.name }); return { mood: 'love', reply: `Nice to meet you, ${S().userName}!` };
    case 'rename': { const bad = s.wakeEnabled && wakeNameProblem(i.name); if (bad) return { mood: 'curious', reply: bad }; change({ name: i.name }); return { mood: 'starry', reply: `I'm ${S().name} now! Say "Hey ${S().name}" to call me.` }; }
    default: return { reply: 'Hmm?' };
  }
}

function remind(r, late) {
  if (!present) sendWorld(screen.getCursorScreenPoint());
  const text = late ? `You missed this while I was asleep: ${r.text}` : r.text;
  if (panelOpen()) order({ type: 'say', text, sticky: true, id: bubble(() => {}), sound: 'alarm', mood: 'joy' });
  else { const was = present; showPet(); if (!was) order({ type: 'arrive' }); setTimeout(() => order({ type: 'say', text, sticky: true, id: bubble(() => {}), sound: 'alarm', mood: 'joy' }), was ? 0 : 1300); }
  if (Notification.isSupported() && !TEST) new Notification({ title: S().name, body: text, silent: true }).show();
}
const bubble = (fn) => { const id = randomUUID(); bubbles.set(id, fn); return id; };

// ---- settings --------------------------------------------------------------
function change(patch) {
  const clean = cleanSettings(patch); const before = { ...S() };
  if ('name' in clean && !clean.name) delete clean.name;
  Object.assign(S(), clean); const s = S(); settings.save(); sendSettings();
  const changed = (...keys) => keys.some((k) => JSON.stringify(before[k]) !== JSON.stringify(s[k]));
  if (changed('provider', 'customUrl', 'model')) { chat.forgetConnection(); chat.connect(true); }
  if (changed('wakeEnabled', 'name', 'wakeSensitivity', 'wakeBareName', 'wakeLearned', 'micId')) syncWake(changed('micId', 'wakeEnabled'));
  if (changed('shortcut')) bindShortcut();
  if (changed('launchAtLogin') && !TEST) app.setLoginItemSettings({ openAtLogin: s.launchAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] });
  if (changed('name', 'wakeEnabled')) buildTrayMenu();
  if (changed('presence')) touch();
  panelData();
}
function panelData() {
  toPanel('data', { settings: S(), reminders: reminders.list.map((r) => ({ ...r, when: when(r.at) })), memories: data.data.memories, mic: micInfo(), shortcutOk, version: app.getVersion(), packaged: app.isPackaged });
}

let shortcutOk = true;
function bindShortcut() {
  globalShortcut.unregisterAll(); shortcutOk = true; if (!S().shortcut) return;
  try { shortcutOk = globalShortcut.register(S().shortcut, toggle); } catch { shortcutOk = false; }
}

// ---- tray ------------------------------------------------------------------
function buildTray() { tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, process.platform === 'win32' ? 'icon.ico' : 'tray.png'))); tray.on('click', () => summon({ by: 'tray' })); buildTrayMenu(); }
function menu() {
  const s = S();
  return Menu.buildFromTemplate([
    { label: `Call ${s.name}`, click: () => summon({ by: 'tray' }) },
    { label: 'Send away', click: () => goAway() },
    { type: 'separator' },
    { label: 'Listen for my voice', type: 'checkbox', checked: s.wakeEnabled, click: (m) => change({ wakeEnabled: m.checked }) },
    { label: 'Quiet for one hour', click: () => { quietUntil = Date.now() + 3600_000; goAway('Okay, shhh...'); } },
    { label: 'Settings', click: () => { showPet(); openPanel({ view: 'settings' }); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}
function buildTrayMenu() { tray.setToolTip(S().wakeEnabled ? `${S().name}: say "Hey ${S().name}"` : S().name); tray.setContextMenu(menu()); }

// ---- pointer watch: eye contact and click-through --------------------------
function startCursorWatch() {
  let lx; let ly; let tick = 0;
  setInterval(() => {
    if (!present || !petReady) return;
    const p = screen.getCursorScreenPoint(); tick++;
    if (!held) {
      const x = p.x - petPos.x; const y = p.y - petPos.y; const b = hit.bubble;
      const on = Math.hypot(x - hit.cx, y - hit.cy) < hit.r || (!!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      // Everything around him stays clickable, as if he weren't there.
      if (on !== over) { over = on; pet.setIgnoreMouseEvents(!on); order({ type: 'hover', on }); }
    }
    if ((p.x !== lx || p.y !== ly) && (tick % 2 === 0 || over)) { lx = p.x; ly = p.y; order({ type: 'cursor', x: p.x, y: p.y }); }
  }, 33);
}

// ---- once a minute: breaks, naps, going home -------------------------------
function startRoutine() {
  let active = 0; let napping = false; let lastTick = Date.now();
  setInterval(() => {
    const idle = TEST ? 0 : powerMonitor.getSystemIdleTime(); const s = S(); const now = Date.now();
    if (now - lastTick > 5 * 60_000) active = 0; lastTick = now; // the laptop was asleep
    if (idle > 300) active = 0; else if (idle < 120) active += 0.25;
    if (present && !panelOpen() && idle > 240 && !napping) { napping = true; order({ type: 'nap' }); } else if (napping && idle < 20) { napping = false; order({ type: 'wake' }); }
    if (s.breakMinutes && active >= s.breakMinutes && now > quietUntil) {
      active = 0; if (!panelOpen()) { const was = present; if (!was) { sendWorld(screen.getCursorScreenPoint()); arrive(); } touch(); setTimeout(() => order({ type: 'say', text: pick(LINES.breaks), ms: 9000, mood: 'happy', sound: 'happy' }), was ? 0 : 1400); }
    }
    if (present && s.presence === 'visit' && !panelOpen() && now - lastTouch > s.visitMinutes * 60_000) goAway();
  }, 15_000);
}

// ---- hearing his name ------------------------------------------------------
const micInfo = () => ({ state: S().wakeEnabled ? micState : 'off', ready: workerReady, blocked: process.platform === 'win32' && systemPreferences.getMediaAccessStatus('microphone') === 'denied' });
function wakeConfig() { const s = S(); return { name: s.name, sensitivity: s.wakeSensitivity, allowBareName: s.wakeBareName, learned: s.wakeLearnedFor === s.name ? s.wakeLearned : [] }; }
function syncMic() { const on = S().wakeEnabled && !wakeNameProblem(S().name); order({ type: 'mic', on, deviceId: S().micId }); }

function syncWake(restartMic = true) {
  const on = S().wakeEnabled && !wakeNameProblem(S().name);
  if (!on) { worker?.kill(); worker = null; workerReady = false; order({ type: 'mic', on: false }); panelData(); return; }
  if (!worker) {
    const mine = utilityProcess.fork(path.join(__dirname, 'wake-worker.js'), [], { serviceName: 'Momo hearing' }); worker = mine;
    mine.on('message', onWorker);
    mine.on('exit', () => {
      if (worker !== mine) return; worker = null; workerReady = false; panelData();
      if (!app.quitting && ++crashes <= 5) setTimeout(() => syncWake(false), 3000 * crashes);
    });
    const { port1, port2 } = new MessageChannelMain();
    mine.postMessage({ type: 'init', modelDir: path.join(ASSETS, 'wake').replace('app.asar', 'app.asar.unpacked'), config: wakeConfig() });
    mine.postMessage({ type: 'audio-port' }, [port1]); pet.webContents.postMessage('mic:port', null, [port2]);
    restartMic = true;
  } else { workerReady = false; worker.postMessage({ type: 'init', modelDir: '', config: wakeConfig() }); }
  if (restartMic) syncMic();
}
function onWorker(m) {
  if (m.type === 'ready') { workerReady = true; panelData(); }
  else if (m.type === 'wake') {
    if (wakeTest) { toPanel('heard', {}); order({ type: 'mood', mood: 'joy', seconds: 1.5, sound: 'happy' }); return; }
    if (Date.now() < quietUntil) return;
    summon({ by: 'voice' });
  } else if (m.type === 'taught' && teach) {
    if (Date.now() - teach.last < 1200) return;
    teach.last = Date.now(); teach.found.push(m.pieces); toPanel('teach', { count: teach.found.length, need: 3 }); order({ type: 'mood', mood: 'happy', seconds: 1, sound: 'happy' });
    if (teach.found.length >= 3) { const learned = [...new Set(teach.found)]; stopTeach(true); change({ wakeLearned: learned, wakeLearnedFor: S().name }); syncWake(false); toPanel('teach', { done: true }); }
  } else if (m.type === 'error') { console.error('wake word:', m.message); }
}
function stopTeach(quiet) { if (!teach) return; clearTimeout(teach.timer); teach = null; if (!quiet) { syncWake(false); toPanel('teach', { stopped: true }); } }

// ---- messages from the windows ---------------------------------------------
function wireIpc() {
  const fromPet = (ch, fn) => ipcMain.on(ch, (e, d) => { if (e.sender === pet?.webContents) fn(d); });
  const fromPanel = (ch, fn) => ipcMain.on(ch, (e, d) => { if (e.sender === panel?.webContents) fn(d); });
  const ask = (ch, fn) => ipcMain.handle(ch, (e, d) => { if (e.sender !== panel?.webContents) throw new Error('not allowed'); return fn(d); });

  fromPet('pet:ready', petIsReady);
  // Passing the size every time stops Windows from slowly growing the window on scaled screens.
  fromPet('pet:move', (p) => { if (!present || !Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return; petPos = { x: p.x, y: p.y }; pet.setBounds({ x: p.x, y: p.y, width: PET.w, height: PET.h }); });
  fromPet('pet:hit', (h) => { hit = h; });
  fromPet('pet:hold', (on) => { held = !!on; touch(); if (!on) { const a = workAreaAt(screen.getCursorScreenPoint()); if (a.x !== area().x || a.y !== area().y) sendWorld(screen.getCursorScreenPoint()); } });
  fromPet('pet:click', () => { if (panelOpen()) { panel.focus(); order({ type: 'mood', mood: 'joy', seconds: 1.4, sound: 'happy' }); } else openPanel({ text: greeting(S()) }); });
  fromPet('pet:menu', () => menu().popup());
  fromPet('pet:gone', () => { present = false; over = false; petPos = { x: -4000, y: -4000 }; pet.setIgnoreMouseEvents(true); pet.hide(); });
  fromPet('pet:bubble-ok', (id) => { bubbles.get(id)?.(); bubbles.delete(id); touch(); });
  fromPet('pet:battery-low', () => { if (Date.now() < quietUntil) return; const was = present; if (!was) arrive(); setTimeout(() => order({ type: 'say', text: pick(LINES.battery), ms: 9000, mood: 'sad' }), was ? 0 : 1400); });
  fromPet('pet:feed', (f) => { openPanel({}); panelReady.promise.then(() => toPanel('feed', { name: String(f.name).slice(0, 120), text: String(f.text) })); });
  fromPet('mic:state', (st) => { micState = st; panelData(); });
  fromPet('mic:level', (v) => toPanel('level', v));

  fromPanel('panel:ready', () => { panelData(); toPanel('state', chat.state()); toPanel('server', chat.serverInfo()); panelReady.resolve(); });
  fromPanel('panel:close', () => closePanel());
  fromPanel('panel:typing', () => { touch(); if (!chat.busy) order({ type: 'base', mood: 'listening' }); });
  fromPanel('panel:view', (v) => order({ type: 'mic-level', on: v === 'settings' || v === 'welcome' }));

  ask('chat:ask', ({ text, file }) => { touch(); order({ type: 'base', mood: 'calm' }); chat.ask(text, file); });
  ask('chat:stop', () => chat.stop());
  ask('chat:new', () => chat.newChat());
  ask('chat:open', (id) => chat.open(id));
  ask('chat:delete', (id) => chat.remove(id));
  ask('chat:retry', () => { chat.retry(); });
  ask('chat:clipboard', () => clipboard.readText().slice(0, 20_000));
  ask('copy', (t) => clipboard.writeText(String(t)));
  ask('settings:set', (patch) => {
    if (patch?.name !== undefined) { const bad = S().wakeEnabled && wakeNameProblem(patch.name); if (bad) return { error: bad }; }
    change(patch); return { ok: true };
  });
  ask('server:check', async () => { await chat.connect(true); return chat.serverInfo(); });
  ask('server:start', async () => { const r = await startLmStudio(); await chat.connect(true); return { ...r, server: chat.serverInfo() }; });
  ask('memory:remove', (id) => { data.data.memories = data.data.memories.filter((m) => m.id !== id); data.save(); panelData(); });
  ask('reminder:remove', (id) => { reminders.remove(id); panelData(); });
  ask('wake:test', (on) => { wakeTest = !!on; });
  ask('wake:teach', () => { if (!worker) return { error: 'I need the microphone for this. Turn on voice calling first.' }; stopTeach(true); teach = { found: [], last: 0, timer: setTimeout(() => stopTeach(), 45_000) }; worker.postMessage({ type: 'teach' }); return { ok: true }; });
  ask('wake:teach-stop', () => stopTeach());
  ask('open:link', (url) => openWeb(String(url)));
}
if (TEST) globalThis.__momoMain = { summon, goAway, get panel() { return panel; }, get pet() { return pet; }, get chat() { return chat; }, get state() { return { present, micState, workerReady, petPos, panelOpen: panelOpen() }; } };
