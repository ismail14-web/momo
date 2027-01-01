import { Character } from './character.js';
import { Brain } from './brain.js';
import { Mic } from './mic.js';
import { play, setSound } from './sfx.js';

const api = window.momo;
const canvas = document.getElementById('stage'); const ctx = canvas.getContext('2d');
const bubble = document.getElementById('bubble'); const bubbleText = document.getElementById('bubble-text');
const W = 320; const H = 340; const CX = 160; const CY = 176; // must match PET in main/windows.js
const SIZES = { small: 34, medium: 44, large: 58 };
const ENERGY = { calm: { gap: [14, 30], fly: 0.6 }, normal: { gap: [7, 16], fly: 1 }, playful: { gap: [3, 8], fly: 1.35 } };

let lines = {}; let settings = null; let onBattery = false;
const pick = (l) => l[Math.floor(Math.random() * l.length)];

const ch = new Character();
const brain = new Brain(ch, {
  say: (key, ms) => { if (bubble.hidden || !bubble.classList.contains('sticky')) say(lines[key] ? pick(lines[key]) : key, ms); },
  sound: play,
  gone: () => { hideBubble(); stopLoop(); api.send('pet:gone'); },
});

// ---- speech bubble ---------------------------------------------------------
let bubbleTimer = 0; let onBubbleClick = null;
function say(text, ms = 2600, sticky = null) {
  bubbleText.textContent = text; bubble.hidden = false; bubble.classList.toggle('sticky', !!sticky); onBubbleClick = sticky;
  bubble.style.animation = 'none'; void bubble.offsetWidth; bubble.style.animation = '';
  ch.talkLevel = Math.min(1, 0.4 + text.length / 60); clearTimeout(bubbleTimer);
  if (ms) bubbleTimer = setTimeout(hideBubble, ms);
  placeBubble();
}
function hideBubble() { bubble.hidden = true; bubble.classList.remove('sticky'); onBubbleClick = null; clearTimeout(bubbleTimer); reportHit(); }
function placeBubble() {
  if (bubble.hidden) return;
  const w = bubble.offsetWidth; const h = bubble.offsetHeight; const top = CY - brain.R * 1.42 - h;
  const below = brain.y - CY + top < brain.world.y;
  bubble.classList.toggle('below', below); bubble.style.top = `${below ? CY + brain.R * 1.22 : Math.max(0, top)}px`;
  // Near a screen edge, slide the bubble back into view but keep its tail on him.
  const left = brain.x - w / 2; const over = Math.max(0, brain.world.x + 6 - left) - Math.max(0, left + w - (brain.world.x + brain.world.width - 6));
  bubble.style.setProperty('--shift', `${Math.max(-w / 2 + 22, Math.min(w / 2 - 22, over))}px`);
  reportHit();
}
let lastHit = '';
function reportHit() {
  let rect = null;
  if (!bubble.hidden && onBubbleClick) { const r = bubble.getBoundingClientRect(); rect = { x: r.x, y: r.y, w: r.width, h: r.height }; }
  const key = JSON.stringify([rect, brain.R]); if (key === lastHit) return; lastHit = key;
  api.send('pet:hit', { r: brain.R * 1.12, cx: CX, cy: CY, bubble: rect });
}
bubble.addEventListener('click', () => { const fn = onBubbleClick; hideBubble(); fn?.(); });

// ---- frame loop ------------------------------------------------------------
let raf = 0; let last = 0; let sentX = NaN; let sentY = NaN;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const fps = brain.still ? (brain.napping ? 12 : onBattery ? 24 : 30) : 60;
  if (now - last < 1000 / fps - 4) return;
  const dt = Math.min(0.1, (now - last) / 1000) || 0.016; last = now;
  for (let left = dt; left > 0; left -= 1 / 60) brain.update(Math.min(left, 1 / 60)); // small steps keep the springs stable
  if (!brain.visible) return;
  const x = Math.round(brain.x - CX); const y = Math.round(brain.y - CY);
  if (x !== sentX || y !== sentY) { sentX = x; sentY = y; api.send('pet:move', { x, y }); if (!bubble.hidden) placeBubble(); }
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  ch.draw(ctx, CX, CY, brain.R);
}
function startLoop() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function stopLoop() { cancelAnimationFrame(raf); raf = 0; sentX = sentY = NaN; ctx.clearRect(0, 0, W, H); }

// ---- mouse: click to chat, drag to carry, flick to throw -------------------
let down = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  down = { x: e.screenX, y: e.screenY, ox: brain.x - e.screenX, oy: brain.y - e.screenY, moved: false };
  canvas.setPointerCapture(e.pointerId); api.send('pet:hold', true); document.body.classList.add('grabbing');
});
canvas.addEventListener('pointermove', (e) => {
  if (!down) return;
  if (!down.moved && Math.hypot(e.screenX - down.x, e.screenY - down.y) > 6) { down.moved = true; brain.grab(); }
  if (down.moved) brain.dragTo(e.screenX + down.ox, e.screenY + down.oy, performance.now());
});
function release() {
  if (!down) return; const d = down; down = null; document.body.classList.remove('grabbing'); api.send('pet:hold', false);
  if (d.moved) brain.drop(); else { if (brain.napping) brain.wake(); ch.bounce(2); api.send('pet:click'); }
}
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); api.send('pet:menu'); });

// ---- feeding him a text file -----------------------------------------------
addEventListener('dragover', (e) => { e.preventDefault(); if (ch.mood !== 'starry') brain.mood('starry', 1); });
addEventListener('drop', async (e) => {
  e.preventDefault(); const file = e.dataTransfer.files[0]; if (!file) return;
  const text = file.size <= 2_000_000 ? await file.text() : null;
  if (text === null || text.slice(0, 4000).includes('\u0000')) { brain.mood('sad', 2.5); say('I can only read text files for now.', 3200); return; }
  brain.mood('joy', 2); ch.bounce(3); ch.emit('spark', 5); play('happy'); api.send('pet:feed', { name: file.name, text: text.slice(0, 200_000) });
});

// ---- wake word microphone --------------------------------------------------
let lastLevel = 0; let wantLevel = false;
const mic = new Mic({
  onState: (state) => api.send('mic:state', state),
  onLevel: (rms) => { if (wantLevel && performance.now() - lastLevel > 90) { lastLevel = performance.now(); api.send('mic:level', rms); } },
});
window.addEventListener('message', (e) => { if (e.source === window && e.data === 'momo:mic-port') { mic.port = e.ports[0]; mic.port.start(); } });

// ---- orders from the main process ------------------------------------------
const orders = {
  world: (o) => {
    brain.world = o.area;
    if (brain.visible && brain.state === 'free') { brain.anchor = brain.inside(brain.anchor.x, brain.anchor.y); }
  },
  settings: (o) => {
    settings = o.settings; lines = o.lines; ch.setPalette(settings.palette); brain.R = SIZES[settings.size]; brain.energy = ENERGY[settings.energy];
    setSound(settings.sounds, settings.volume); reportHit();
  },
  cursor: (o) => brain.onCursor(o),
  hover: (o) => document.body.classList.toggle('grab', o.on),
  arrive: (o) => { startLoop(); if (brain.visible) { brain.wake(); brain.mood('happy', 1.5); if (o.text) say(o.text, 2600); } else brain.arrive(o.at, () => { brain.free(); if (o.text) say(o.text, 2600); }); },
  perch: (o) => { startLoop(); brain.napping = false; brain.perch(o.spot); if (o.sound) play(o.sound); if (o.text) say(o.text, 2400); },
  'perch-move': (o) => brain.movePerch(o.spot),
  unperch: () => brain.unperch(),
  leave: (o) => { if (o.text && brain.visible) say(o.text, 1500); brain.perchSpot = null; brain.leave(); },
  base: (o) => brain.setBase(o.mood),
  mood: (o) => { brain.mood(o.mood, o.seconds || 2.5); if (o.emit) ch.emit(o.emit, 5); if (o.sound) play(o.sound); },
  talk: (o) => { ch.talkLevel = Math.min(1, ch.talkLevel + 0.25 + (o.n || 0) / 60); },
  trick: (o) => brain.trick(o.trick),
  nap: () => brain.nap(),
  wake: () => brain.wake(),
  say: (o) => { say(o.text, o.sticky ? 0 : o.ms || 3000, o.sticky ? () => api.send('pet:bubble-ok', o.id) : null); if (o.mood) brain.mood(o.mood, 4); if (o.sound) play(o.sound); },
  mic: (o) => { if (o.on) mic.start(o.deviceId); else mic.stop(); },
  'mic-level': (o) => { wantLevel = o.on; },
};
api.on('pet:order', (o) => orders[o.type]?.(o));

navigator.getBattery?.().then((b) => {
  let warned = false;
  const check = () => { onBattery = !b.charging; if (b.charging) warned = false; else if (b.level <= 0.15 && !warned) { warned = true; api.send('pet:battery-low'); } };
  check(); b.addEventListener('chargingchange', check); b.addEventListener('levelchange', check);
}).catch(() => {});

if (api.test) window.__momo = { brain, ch, mic }; // only set by the automated tests
api.send('pet:ready');
