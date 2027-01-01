/** Tiny synthesised sounds, so there are no audio files to ship. */
let ctx = null; let volume = 0.5; let on = true;
export const setSound = (enabled, vol) => { on = enabled; volume = vol; };

function tone(t, from, to, len, gain = 0.2, type = 'sine') {
  const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type;
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * volume, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02);
}
const SOUNDS = {
  arrive: (t) => { tone(t, 380, 920, 0.28, 0.16); tone(t + 0.62, 784, 800, 0.12, 0.2, 'triangle'); tone(t + 0.74, 1046, 1060, 0.2, 0.2, 'triangle'); },
  leave: (t) => tone(t, 820, 300, 0.4, 0.13),
  listen: (t) => { tone(t, 660, 680, 0.09, 0.2, 'triangle'); tone(t + 0.09, 990, 1000, 0.15, 0.2, 'triangle'); },
  happy: (t) => [880, 1108, 1318].forEach((f, i) => tone(t + i * 0.07, f, f * 1.03, 0.13, 0.15, 'triangle')),
  done: (t) => tone(t, 740, 1180, 0.13, 0.12),
  boing: (t) => tone(t, 190, 90, 0.17, 0.28),
  whee: (t) => tone(t, 520, 1500, 0.42, 0.14),
  dance: (t) => [523, 659, 784, 659, 880, 784].forEach((f, i) => tone(t + i * 0.15, f, f, 0.14, 0.13, 'triangle')),
  alarm: (t) => [0, 0.5, 1].forEach((d) => { tone(t + d, 1046, 1046, 0.16, 0.3, 'triangle'); tone(t + d + 0.16, 1318, 1318, 0.24, 0.3, 'triangle'); }),
};
export function play(name) {
  if (!on || volume <= 0 || !SOUNDS[name]) return;
  ctx ||= new AudioContext();
  const go = () => SOUNDS[name](ctx.currentTime + 0.02);
  if (ctx.state === 'suspended') ctx.resume().then(go, () => {}); else go();
  clearTimeout(play.idle); play.idle = setTimeout(() => ctx?.suspend(), 4000); // let the sound card sleep
}
