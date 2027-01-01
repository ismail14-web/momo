/**
 * What Momo does and where he is. Positions are screen coordinates of the
 * centre of his body. He is always in exactly one state:
 *   away    hidden            fly     following a curve to somewhere
 *   free    living his life   perch   sitting on the chat panel
 *   drag    held by the mouse thrown  bouncing around after a throw
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const ENERGY = { calm: { gap: [14, 30], fly: 0.6 }, normal: { gap: [7, 16], fly: 1 }, playful: { gap: [3, 8], fly: 1.35 } };

export class Brain {
  /** @param ch Character  @param io {say(line|text, ms), sound(name), gone(), lines} */
  constructor(ch, io) {
    this.ch = ch; this.io = io;
    this.world = { x: 0, y: 0, width: 1280, height: 720 };
    this.cursor = { x: 0, y: 0 };
    this.R = 46; this.energy = ENERGY.normal;
    this.state = 'away';
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.anchor = { x: 0, y: 0 };
    this.path = null; this.nextAct = 4; this.lookFor = 0; this.lookAt = null;
    this.moodFor = 0; this.baseMood = 'calm'; this.napping = false;
    this.stroke = 0; this.strokeRest = 0; this.lastCursor = null; this.time = 0;
    this.spinLeft = 0; this.dance = 0; this.thinkingAt = 0;
  }

  // ---- helpers -----------------------------------------------------------
  bounds() {
    const m = this.R * 1.25; const w = this.world;
    return { l: w.x + m, r: w.x + w.width - m, t: w.y + this.R * 1.6, b: w.y + w.height - this.R * 1.02 };
  }
  inside(x, y) { const b = this.bounds(); return { x: clamp(x, b.l, b.r), y: clamp(y, b.t, b.b) }; }
  mood(name, seconds = 0) { this.ch.setMood(name); this.moodFor = seconds; }
  setBase(name) { this.baseMood = name; this.mood(name); }
  spin(turns = 1) { this.spinLeft += Math.PI * 2 * turns; }
  get visible() { return this.state !== 'away'; }
  /** True when a low frame rate is good enough. */
  get still() { return (this.state === 'free' || this.state === 'perch') && !this.spinLeft && !this.dance && Math.hypot(this.vx, this.vy) < 25 && !this.ch.particles.length; }

  // ---- flights -----------------------------------------------------------
  flyTo(x, y, opts = {}) {
    const from = { x: this.x, y: this.y }; const d = Math.hypot(x - from.x, y - from.y);
    const nx = -(y - from.y) / (d || 1); const ny = (x - from.x) / (d || 1);
    const arc = opts.arc ?? rand(-0.35, 0.35) * d;
    const mid = (t, k) => ({ x: from.x + (x - from.x) * t + nx * arc * k, y: from.y + (y - from.y) * t + ny * arc * k });
    // Curves stay on screen, except when he comes from or goes to the outside.
    const isIn = (q) => { const k = this.inside(q.x, q.y); return Math.abs(k.x - q.x) < 20 && Math.abs(k.y - q.y) < 20; };
    const keep = isIn(from) && isIn({ x, y }) ? (q) => this.inside(q.x, q.y) : (q) => q;
    this.path = { from, a: keep(mid(0.3, 1)), b: keep(mid(0.72, 0.55)), to: { x, y }, t: 0, dur: opts.dur ?? clamp(d / (520 * this.energy.fly), 0.55, 2.4), then: opts.then, trail: opts.trail ?? 0.05 };
    this.state = 'fly'; this.anchor = { x, y }; this.napping = false;
  }

  /** Flies in from outside the nearest edge with a smile. */
  arrive(to, then) {
    const b = this.bounds(); const t = this.inside(to?.x ?? b.r - this.R * 1.2, to?.y ?? b.b - this.R * 3);
    if (this.state === 'away') {
      const fromLeft = t.x < this.world.x + this.world.width / 2;
      this.x = fromLeft ? this.world.x - this.R * 2 : this.world.x + this.world.width + this.R * 2;
      this.y = clamp(t.y - rand(120, 320), this.world.y + this.R * 2, b.b);
    }
    this.baseMood = 'calm'; this.mood('joy', 2.6); this.io.sound('arrive');
    this.flyTo(t.x, t.y, { dur: 1.05, arc: rand(60, 140), then: () => {
      this.ch.bounce(3); this.ch.emit('spark', 6); this.ch.wave = 1.3; then?.();
    } });
    this.spin(1);
  }

  leave() {
    if (this.state === 'away') return;
    this.mood('happy'); this.ch.wave = 1.1; this.anchor = { x: this.x, y: this.y };
    this.state = 'fly';
    this.path = { from: { x: this.x, y: this.y }, a: { x: this.x, y: this.y }, b: { x: this.x, y: this.y }, to: { x: this.x, y: this.y }, t: 0, dur: 1.2, trail: 0, then: () => {
      const left = this.x < this.world.x + this.world.width / 2;
      const tx = left ? this.world.x - this.R * 3 : this.world.x + this.world.width + this.R * 3;
      this.io.sound('leave');
      this.flyTo(tx, clamp(this.y - 260, this.world.y + this.R, this.y), { dur: 1, arc: left ? -50 : 50, then: () => { this.state = 'away'; this.io.gone(); } });
    } };
  }

  perch(spot) {
    const go = () => { this.state = 'perch'; this.ch.bounce(2); };
    this.perchSpot = spot; this.dance = 0;
    if (this.state === 'away') this.arrive(spot, go);
    else if (this.state === 'perch') this.anchor = { ...spot };
    else { this.mood('happy', 1.6); this.flyTo(spot.x, spot.y, { dur: 0.7, then: go }); }
    this.anchor = { ...spot };
  }
  movePerch(spot) { this.perchSpot = spot; if (this.state === 'perch') this.anchor = { ...spot }; else if (this.state === 'fly' && this.path) this.path.to = { ...spot }; }
  unperch() {
    this.perchSpot = null; this.setBase('calm');
    if (this.state === 'perch' || this.state === 'fly') { const t = this.inside(this.x, this.y + this.R * 1.5); this.flyTo(t.x, t.y, { dur: 0.8, then: () => this.free() }); }
  }
  free() { this.state = 'free'; this.anchor = this.inside(this.x, this.y); this.nextAct = rand(...this.energy.gap); }

  // ---- the mouse ---------------------------------------------------------
  grab() {
    this.state = 'drag'; this.path = null; this.dance = 0; this.napping = false; this.trackX = [];
    this.mood('surprised'); if (Math.random() < 0.5) this.io.say('drag', 1800);
  }
  dragTo(x, y, now) {
    this.trackX.push({ x, y, now }); while (this.trackX.length > 2 && now - this.trackX[0].now > 90) this.trackX.shift();
    this.anchor = { x, y };
  }
  drop() {
    const a = this.trackX?.[0]; const b = this.trackX?.at(-1); const dt = a && b ? (b.now - a.now) / 1000 : 0;
    this.vx = dt > 0.01 ? clamp((b.x - a.x) / dt, -2600, 2600) : 0; this.vy = dt > 0.01 ? clamp((b.y - a.y) / dt, -2600, 2600) : 0;
    this.throwSpeed = Math.hypot(this.vx, this.vy);
    if (this.throwSpeed > 500) { this.state = 'thrown'; this.ch.cheer = 1.4; this.mood('joy'); this.io.sound('whee'); return; }
    this.vx = this.vy = 0; this.afterHold();
  }
  afterHold() {
    if (this.perchSpot) { this.mood('happy', 1.2); this.flyTo(this.perchSpot.x, this.perchSpot.y, { dur: 0.7, then: () => { this.state = 'perch'; } }); }
    else { this.mood('happy', 1.2); this.free(); }
  }

  /** Petting: the pointer rubbing over him without a click. */
  onCursor(p) {
    const prev = this.lastCursor; this.lastCursor = p; this.cursor = p;
    if (!prev || (this.state !== 'free' && this.state !== 'perch')) return;
    const moved = Math.hypot(p.x - prev.x, p.y - prev.y); const near = Math.hypot(p.x - this.x, p.y - this.y) < this.R * 1.05;
    if (near && moved > 1.5) { this.stroke += Math.min(moved, 30); this.strokeRest = 0; }
    if (this.stroke > this.R * 7 && this.time > (this.petReady || 0)) {
      this.stroke = 0; this.petReady = this.time + 2.2; this.mood('love', 2.4); this.ch.emit('heart', 5); this.ch.bounce(1.6); this.io.sound('happy');
      if (this.napping) this.wake(); else if (Math.random() < 0.45) this.io.say('pet', 1700);
    }
  }

  // ---- naps --------------------------------------------------------------
  nap() {
    if (this.state !== 'free' || this.napping) return;
    const b = this.bounds(); this.mood('sleepy');
    this.flyTo(this.x, b.b, { dur: 1.8, arc: 0, trail: 0, then: () => { this.free(); this.napping = true; this.mood('asleep'); } });
  }
  wake() {
    if (!this.napping) return;
    this.napping = false; this.mood('surprised', 0.8); this.ch.bounce(-3); this.nextAct = 3;
    const t = this.inside(this.x, this.y - this.R * 2.4); this.flyTo(t.x, t.y, { dur: 0.9, arc: 0, then: () => { this.free(); this.mood('happy', 1.5); } });
  }

  // ---- tricks ------------------------------------------------------------
  trick(name) {
    if (this.state === 'away' || this.state === 'drag') return;
    if (name === 'sleep') { if (this.state === 'free') this.nap(); else this.mood('asleep', 5); return; }
    if (name === 'wake') { this.wake(); return; }
    this.napping = false;
    if (name === 'dance') { this.dance = 5; this.mood('joy', 5); this.io.sound('dance'); this.ch.emit('note', 3); }
    else if (name === 'spin') { this.mood('starry', 2); this.spin(2); this.ch.emit('spark', 7); this.ch.bounce(2); this.io.sound('happy'); }
    else if (name === 'jump') { this.mood('joy', 1.6); this.ch.bounce(-4); this.vy = -620; this.ch.cheer = 1; this.io.sound('happy'); }
    else if (name === 'wave') { this.mood('happy', 2); this.ch.wave = 2; }
    else if (name === 'smile') { this.mood('joy', 3); this.ch.emit('heart', 3); }
    else if (name === 'come') { const t = this.inside(this.cursor.x - this.R * 2, this.cursor.y - this.R * 1.4); if (this.state === 'free') this.flyTo(t.x, t.y, { then: () => { this.free(); this.ch.wave = 1; } }); this.mood('happy', 2); }
    else if (name === 'fly') this.loop();
  }

  /** A lap around the screen, then back to where he was. */
  loop() {
    const home = { x: this.x, y: this.y }; const back = this.state === 'perch'; const b = this.bounds(); const dirX = home.x > (b.l + b.r) / 2 ? -1 : 1;
    const p1 = this.inside(home.x + dirX * rand(350, 620), b.t + rand(20, 120)); const p2 = this.inside(home.x + dirX * rand(150, 420), b.b - rand(60, 200));
    this.mood('joy', 4); this.ch.cheer = 3;
    this.flyTo(p1.x, p1.y, { dur: 1, trail: 0.03, then: () => { this.spin(1); this.flyTo(p2.x, p2.y, { dur: 0.9, trail: 0.03, then: () => this.flyTo(home.x, home.y, { dur: 0.9, then: () => { if (back && this.perchSpot) { this.state = 'perch'; this.anchor = { ...this.perchSpot }; } else this.free(); } }) }); } });
  }

  /** Picks something to do on his own. */
  act() {
    this.nextAct = rand(...this.energy.gap);
    if (this.napping) { this.ch.emit('zzz', 1); this.nextAct = rand(1.6, 2.6); return; }
    const b = this.bounds(); const near = Math.hypot(this.cursor.x - this.x, this.cursor.y - this.y);
    const options = [
      [3, () => { // wander off a little
        const t = this.inside(this.x + rand(-420, 420) * this.energy.fly, this.y + rand(-200, 200) * this.energy.fly);
        this.mood(Math.random() < 0.5 ? 'happy' : 'calm', 1.5); this.flyTo(t.x, t.y, { then: () => this.free() });
      }],
      [2, () => { this.lookAt = { x: this.x + rand(-400, 400), y: this.y + rand(-250, 200) }; this.lookFor = rand(1.2, 2.6); this.mood('curious', this.lookFor); }],
      [1.2, () => this.mood('cheeky', 1.6)],
      [1, () => { this.mood('happy', 1.5); this.ch.bounce(-3); this.vy = -360; }],
      [0.9 * this.energy.fly, () => { this.mood('starry', 1.6); this.spin(1); this.ch.emit('spark', 4); }],
      [0.7 * this.energy.fly, () => { this.dance = 3; this.mood('happy', 3); this.ch.emit('note', 2); }],
      [0.5 * this.energy.fly, () => this.loop()],
      [0.9, () => { this.mood('sleepy', 2.4); this.ch.s.mouth.kick(9); }],
      [0.8, () => this.io.say('idle', 2600)],
      [near > 260 && near < 900 ? 0.9 : 0, () => { // curious about the pointer, but keeps his distance
        const a = Math.atan2(this.y - this.cursor.y, this.x - this.cursor.x); const t = this.inside(this.cursor.x + Math.cos(a) * 150, this.cursor.y + Math.sin(a) * 150);
        this.mood('curious', 2.5); this.flyTo(t.x, t.y, { then: () => this.free() });
      }],
      [near < this.R * 2.3 ? 2 : 0, () => { // in the way of what you are doing: move over
        const a = Math.atan2(this.y - this.cursor.y, this.x - this.cursor.x); const t = this.inside(this.x + Math.cos(a) * 240, this.y + Math.sin(a) * 240); this.flyTo(t.x, t.y, { then: () => this.free() });
      }],
      [0.6, () => { const t = { x: rand(b.l, b.r), y: b.b }; this.flyTo(t.x, t.y, { then: () => { this.free(); this.ch.bounce(2.5); this.nextAct = rand(5, 10); } }); }],
    ];
    let roll = Math.random() * options.reduce((n, o) => n + o[0], 0);
    for (const [w, fn] of options) { if ((roll -= w) <= 0 && w > 0) { fn(); return; } }
  }

  // ---- every frame -------------------------------------------------------
  update(dt) {
    if (this.state === 'away') return;
    dt = Math.min(dt, 0.05); this.time += dt;
    const ch = this.ch; const px = this.x; const py = this.y;
    if ((this.strokeRest += dt) > 0.5) this.stroke = Math.max(0, this.stroke - 400 * dt);

    if (this.state === 'fly' && this.path) {
      const p = this.path; p.t += dt / p.dur; const t = ease(Math.min(1, p.t)); const u = 1 - t;
      const at = (k) => u * u * u * p.from[k] + 3 * u * u * t * p.a[k] + 3 * u * t * t * p.b[k] + t * t * t * p.to[k];
      this.x = at('x'); this.y = at('y'); this.vx = (this.x - px) / dt; this.vy = (this.y - py) / dt;
      if (p.trail && Math.hypot(this.vx, this.vy) > 260 && Math.random() < dt / p.trail / 2) ch.emit('puff', 1, 0.3);
      if (p.t >= 1) { this.path = null; this.vx *= 0.2; this.vy *= 0.2; if (p.then) p.then(); else this.free(); }
    } else if (this.state === 'thrown') {
      this.vy += 1500 * dt; this.vx *= 1 - 0.5 * dt; this.x += this.vx * dt; this.y += this.vy * dt;
      const b = this.bounds(); const hit = (k) => { ch.bounce(clamp(Math.abs(k) / 260, 1, 5)); if (Math.abs(k) > 160) this.io.sound('boing'); };
      if (this.x < b.l || this.x > b.r) { hit(this.vx); this.vx *= -0.66; this.x = clamp(this.x, b.l, b.r); }
      if (this.y > b.b) { if (this.vy > 60) hit(this.vy); this.vy *= -0.6; this.vx *= 0.86; this.y = b.b; }
      if (this.y < b.t) { hit(this.vy); this.vy *= -0.5; this.y = b.t; }
      if (this.y >= b.b - 2 && Math.abs(this.vy) < 110 && Math.abs(this.vx) < 130) {
        const hard = this.throwSpeed > 1400; this.vx = this.vy = 0;
        if (hard) { this.mood('dizzy', 2.6); this.io.say('dizzy', 2200); this.free(); this.nextAct = 4; if (this.perchSpot) setTimeout(() => this.perchSpot && this.state === 'free' && this.afterHold(), 2400); } else this.afterHold();
      }
    } else {
      // Spring to the anchor plus a lazy figure-of-eight so he never stands still.
      const drag = this.state === 'drag'; const asleep = this.napping; const perch = this.state === 'perch';
      const amp = drag ? 0 : asleep ? 0 : perch ? 3.5 : 8; const beat = this.dance > 0;
      let tx = this.anchor.x + Math.sin(this.time * 0.9) * amp; let ty = this.anchor.y + Math.sin(this.time * 1.8) * amp * 0.8;
      if (beat) { this.dance -= dt; tx += Math.sin(this.time * 6.2) * 20; ty -= Math.abs(Math.sin(this.time * 6.2)) * 16; ch.s.roll.kick(Math.sin(this.time * 6.2) * 26 * dt); if (Math.random() < dt * 1.2) ch.emit('note', 1); }
      const k = drag ? 520 : 42; const c = drag ? 34 : 9;
      this.vx += ((tx - this.x) * k - this.vx * c) * dt; this.vy += ((ty - this.y) * k - this.vy * c) * dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
      if (this.state === 'free' && (this.nextAct -= dt) <= 0) this.act();
    }

    if (this.spinLeft > 0) { const step = Math.min(this.spinLeft, dt * (4 + this.spinLeft * 2.2)); this.spinLeft -= step; ch.spin += step; if (this.spinLeft <= 0.0001) { this.spinLeft = 0; ch.spin = 0; } }
    if (this.moodFor > 0 && (this.moodFor -= dt) <= 0) ch.setMood(this.napping ? 'asleep' : this.baseMood);

    // Where he looks: something specific, the way he flies, or your pointer.
    if (this.lookFor > 0) this.lookFor -= dt; else this.lookAt = null;
    const speed = Math.hypot(this.vx, this.vy);
    if (this.napping) ch.look(0, 0.25);
    else if (this.baseMood === 'thinking') ch.look(Math.sin(this.time * 1.3) * 0.5, -0.65);
    else if (speed > 230 && this.state !== 'drag') ch.look(this.vx / 620, this.vy / 900);
    else {
      const at = this.lookAt || this.cursor; const dx = at.x - this.x; const dy = at.y - this.y; const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260); ch.look((dx / d) * k, (dy / d) * k);
    }
    ch.update(dt, { vx: this.vx / this.R, vy: this.vy / this.R });
  }
}
