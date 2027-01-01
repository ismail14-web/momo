/**
 * Momo's body. Everything is drawn from numbers on a 2D canvas, there are no
 * image files. `target` holds the pose we want, springs pull the live pose
 * towards it, so any two expressions blend into each other.
 */

export const PALETTES = {
  sky:    { name: 'Sky',    core: '#4f7bff', rim: '#a8c8ff', shade: '#3a5cf0', face: '#ffffff', blush: '#ff9fc4', accent: '#4f6df5' },
  lilac:  { name: 'Lilac',  core: '#9a7bff', rim: '#dccbff', shade: '#7a58ef', face: '#ffffff', blush: '#ffa6d8', accent: '#7d5cf0' },
  peach:  { name: 'Peach',  core: '#ff8a6b', rim: '#ffd2b8', shade: '#f2684c', face: '#ffffff', blush: '#ffdf8e', accent: '#e2583a' },
  mint:   { name: 'Mint',   core: '#22b893', rim: '#a9ecd2', shade: '#119a7b', face: '#ffffff', blush: '#ffb8b0', accent: '#0f8f71' },
  ink:    { name: 'Ink',    core: '#17181d', rim: '#3b3e4a', shade: '#08090b', face: '#ffffff', blush: '#ff7fa6', accent: '#4a4f63' },
  snow:   { name: 'Snow',   core: '#ffffff', rim: '#dfe4f2', shade: '#b9c1da', leaf: '#6fc99a', face: '#1b1d26', blush: '#ffb3c9', accent: '#5b6178' },
};

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

class Spring {
  constructor(value, stiffness = 170, damping = 18) {
    this.v = value; this.t = value; this.d = 0; this.k = stiffness; this.c = damping;
  }
  step(dt) {
    this.d += ((this.t - this.v) * this.k - this.d * this.c) * dt;
    this.v += this.d * dt;
    return this.v;
  }
  kick(amount) { this.d += amount; }
}

/** Named expressions. Anything left out falls back to `calm`. */
export const MOODS = {
  calm:      { eyes: 'pill', open: 1, smile: 0.75, mouth: 0, blush: 0.55, lobes: 0, glow: 0.35 },
  happy:     { eyes: 'arc', open: 1, smile: 1, mouth: 0.45, blush: 1, glow: 0.7 },
  joy:       { eyes: 'arc', open: 1, smile: 1, mouth: 1, blush: 1, glow: 1 },
  curious:   { eyes: 'pill', open: 1.15, smile: 0.4, mouth: 0, blush: 0.5, tilt: 0.16 },
  listening: { eyes: 'pill', open: 1.22, smile: 0.7, mouth: 0.12, blush: 0.7, glow: 1 },
  thinking:  { eyes: 'pill', open: 0.72, smile: 0.1, mouth: 0, blush: 0.4, lobes: 1, glow: 0.8 },
  talking:   { eyes: 'pill', open: 1, smile: 0.8, mouth: 0.4, blush: 0.6, glow: 0.6 },
  sleepy:    { eyes: 'pill', open: 0.35, smile: 0.35, mouth: 0, blush: 0.5, squish: 0.06, glow: 0.15 },
  asleep:    { eyes: 'line', open: 1, smile: 0.3, mouth: 0.1, blush: 0.6, squish: 0.13, glow: 0.08 },
  surprised: { eyes: 'dot', open: 1.3, smile: 0, mouth: 0.7, blush: 0.3, squish: -0.08, glow: 0.7 },
  sad:       { eyes: 'pill', open: 0.7, smile: -0.7, mouth: 0, blush: 0.25, squish: 0.05, glow: 0.1 },
  love:      { eyes: 'heart', open: 1.1, smile: 1, mouth: 0.5, blush: 1, glow: 1 },
  starry:    { eyes: 'star', open: 1.15, smile: 1, mouth: 0.7, blush: 0.9, glow: 1 },
  dizzy:     { eyes: 'spiral', open: 1, smile: -0.25, mouth: 0.25, blush: 0.4, glow: 0.3 },
  cheeky:    { eyes: 'wink', open: 1, smile: 1, mouth: 0.2, blush: 0.9, glow: 0.5 },
};

export class Character {
  constructor() {
    this.palette = PALETTES.sky;
    this.time = Math.random() * 100;
    this.s = {
      yaw: new Spring(0, 120, 17), pitch: new Spring(0, 120, 17), roll: new Spring(0, 130, 14),
      squish: new Spring(0, 260, 13), lobes: new Spring(0, 70, 13),
      open: new Spring(1, 320, 30), smile: new Spring(0.75, 150, 18), mouth: new Spring(0, 260, 24),
      blush: new Spring(0.5, 60, 15), glow: new Spring(0.3, 60, 14),
      sprout: new Spring(0, 130, 7),
      lx: new Spring(-1.02, 130, 15), ly: new Spring(0.34, 130, 15),
      rx: new Spring(1.02, 130, 15), ry: new Spring(0.34, 130, 15),
    };
    this.spin = 0;          // extra yaw for full turns, radians
    this.eyes = 'pill';     // style on screen
    this.nextEyes = 'pill'; // style to swap to while the eyes are shut
    this.blink = 0; this.blinkIn = 2; this.doubleBlink = false;
    this.talkLevel = 0;
    this.wave = 0;          // seconds of waving left
    this.cheer = 0;         // seconds with both hands up
    this.particles = [];
    this.mood = 'calm';
    this.setMood('calm');
  }

  setPalette(id) { this.palette = PALETTES[id] || PALETTES.sky; }

  setMood(name) {
    const m = { ...MOODS.calm, squish: 0, tilt: 0, ...(MOODS[name] || {}) };
    this.mood = name; this.m = m;
    this.s.open.t = m.open; this.s.smile.t = m.smile; this.s.mouth.t = m.mouth;
    this.s.blush.t = m.blush; this.s.glow.t = m.glow; this.s.lobes.t = m.lobes || 0;
    this.s.squish.t = m.squish;
    if (this.nextEyes !== m.eyes) { this.nextEyes = m.eyes; if (this.blink <= 0) this.blink = 1; }
  }

  look(x, y) { this.s.yaw.t = clamp(x, -1, 1) * 0.72; this.s.pitch.t = clamp(y, -1, 1) * 0.5; }
  bounce(amount = 2.4) { this.s.squish.kick(amount); this.s.sprout.kick(amount * 2); }

  emit(kind, count = 1, spread = 0.7) {
    for (let i = 0; i < count && this.particles.length < 40; i++) {
      const a = Math.random() * TAU;
      const slow = kind === 'zzz' || kind === 'note';
      this.particles.push({
        kind, x: Math.cos(a) * spread * (slow ? 0.5 : 1), y: Math.sin(a) * spread * 0.6 - 0.6,
        vx: slow ? 0.25 + Math.random() * 0.15 : Math.cos(a) * (0.3 + Math.random() * 0.5),
        vy: slow ? -0.35 : -0.35 - Math.random() * 0.55,
        age: 0, life: slow ? 2.4 : 1 + Math.random() * 0.7,
        size: 0.1 + Math.random() * 0.09, rot: (Math.random() - 0.5) * 0.9,
      });
    }
  }

  /** @param motion {{vx:number, vy:number, ax:number}} in body radii per second */
  update(dt, motion = { vx: 0, vy: 0, ax: 0 }) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const s = this.s;

    // Lean into the flight, stretch with speed, and let the sprout lag behind.
    s.roll.t = clamp(motion.vx * 0.045, -0.5, 0.5) + (this.m.tilt || 0);
    s.sprout.t = clamp(-motion.vx * 0.09, -0.9, 0.9) + Math.sin(this.time * 1.7) * 0.1;

    // Blinking, which is also how eye styles get swapped.
    if (this.blink > 0) {
      const before = this.blink;
      this.blink -= dt * 8.5;
      if (before > 0.5 && this.blink <= 0.5) this.eyes = this.nextEyes;
      if (this.blink <= 0) {
        this.blink = 0;
        if (this.doubleBlink) { this.doubleBlink = false; this.blink = 1; }
      }
    } else if ((this.blinkIn -= dt) <= 0) {
      this.blinkIn = 1.8 + Math.random() * 4.2;
      if (this.eyes === 'pill' || this.eyes === 'dot') { this.blink = 1; this.doubleBlink = Math.random() < 0.18; }
    }

    // Mouth flaps while an answer streams in.
    this.talkLevel = Math.max(0, this.talkLevel - dt * 2.2);
    if (this.talkLevel > 0) s.mouth.t = 0.18 + this.talkLevel * (0.35 + 0.35 * Math.sin(this.time * 17) * Math.sin(this.time * 7.3));
    else s.mouth.t = this.m.mouth;

    // Hands: rest beside the body unless they have something to do.
    const sway = Math.sin(this.time * 2.1) * 0.05;
    s.lx.t = -1.04; s.rx.t = 1.04; s.ly.t = 0.34 + sway; s.ry.t = 0.34 - sway;
    if (this.mood === 'thinking') { s.rx.t = 0.5; s.ry.t = 0.78; }
    if (this.mood === 'asleep') { s.lx.t = -0.42; s.rx.t = 0.42; s.ly.t = s.ry.t = 0.72; }
    if (this.mood === 'love') { s.lx.t = -0.55; s.rx.t = 0.55; s.ly.t = s.ry.t = 0.62; }
    if (this.mood === 'surprised') { s.lx.t = -0.95; s.rx.t = 0.95; s.ly.t = s.ry.t = -0.05; }
    if (this.cheer > 0) {
      this.cheer -= dt;
      const b = Math.sin(this.time * 13) * 0.12;
      s.lx.t = -1.02; s.rx.t = 1.02; s.ly.t = -0.55 + b; s.ry.t = -0.55 - b;
    }
    if (this.wave > 0) {
      this.wave -= dt;
      s.rx.t = 1.08 + Math.sin(this.time * 13) * 0.17; s.ry.t = -0.5;
    }
    for (const k in s) s[k].step(dt);

    for (const p of this.particles) {
      p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'zzz' || p.kind === 'note') p.x += Math.sin(p.age * 3) * 0.12 * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }

  /** Outline radius at angle a (0 = right, clockwise), unit body. */
  outline(a, lobes) {
    const sx = Math.cos(a); const sy = Math.sin(a);
    // Soft mochi: a superellipse, a bit heavier at the bottom.
    const n = 2.2;
    let r = Math.pow(Math.pow(Math.abs(sx), n) + Math.pow(Math.abs(sy / 0.95), n), -1 / n);
    r *= 1 + 0.035 * sy;
    const breathe = Math.sin(a * 2 + this.time * 1.1) * 0.008 + Math.sin(a * 3 - this.time * 0.9) * 0.007;
    r += breathe;
    if (lobes > 0.001) {
      const wave = Math.abs(Math.sin((a + this.time * 0.55) * 3.5));
      r *= 1 + lobes * (0.17 * Math.pow(wave, 0.75) - 0.1);
    }
    return r;
  }

  /** Draws centred on (cx, cy) with body radius R. */
  draw(ctx, cx, cy, R) {
    const s = this.s; const p = this.palette;
    ctx.save();
    ctx.translate(cx, cy);

    // Glow
    const glow = clamp(s.glow.v, 0, 1.3);
    if (glow > 0.02) {
      const g = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.5);
      g.addColorStop(0, this.rgba(p.rim, 0.42 * glow)); g.addColorStop(1, this.rgba(p.rim, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 1.5, 0, TAU); ctx.fill();
    }

    ctx.rotate(s.roll.v);
    const q = clamp(s.squish.v, -0.3, 0.32);
    ctx.scale(1 + q * 0.9, 1 - q);
    ctx.translate(0, q * R * 0.45);

    this.drawSprout(ctx, R);
    this.drawBody(ctx, R);
    this.drawFace(ctx, R);
    this.drawHand(ctx, R, s.lx.v, s.ly.v, -1);
    this.drawHand(ctx, R, s.rx.v, s.ry.v, 1);
    ctx.restore();

    ctx.save(); ctx.translate(cx, cy);
    for (const part of this.particles) this.drawParticle(ctx, R, part);
    ctx.restore();
  }

  bodyPaint(ctx, R) {
    const p = this.palette; const yaw = this.s.yaw.v; const pitch = this.s.pitch.v;
    const g = ctx.createRadialGradient(yaw * R * 0.35, R * (-0.08 + pitch * 0.3), R * 0.08, 0, R * 0.05, R * 1.13);
    g.addColorStop(0, p.core); g.addColorStop(0.55, this.mix(p.core, p.rim, 0.28)); g.addColorStop(1, p.rim);
    return g;
  }

  drawBody(ctx, R) {
    const lobes = clamp(this.s.lobes.v, 0, 1.1);
    ctx.beginPath();
    const N = 96;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU; const r = this.outline(a, lobes) * R;
      const x = Math.cos(a) * r; const y = Math.sin(a) * r;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = this.bodyPaint(ctx, R);
    ctx.fill();
    ctx.save(); ctx.clip();
    // Under-shade and a soft window of light give the flat shape some volume.
    let g = ctx.createRadialGradient(0, -R * 0.35, R * 0.9, 0, -R * 0.35, R * 1.5);
    g.addColorStop(0, this.rgba(this.palette.shade, 0)); g.addColorStop(1, this.rgba(this.palette.shade, 0.5));
    ctx.fillStyle = g; ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
    g = ctx.createRadialGradient(-R * 0.42, -R * 0.62, 0, -R * 0.42, -R * 0.62, R * 0.55);
    g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
    ctx.restore();
  }

  /** The two-leaf sprout. It bends with speed, so it shows where he's going. */
  drawSprout(ctx, R) {
    const bend = clamp(this.s.sprout.v, -1.3, 1.3);
    const baseY = -R * 0.9; const turn = Math.cos(this.spin + this.s.yaw.v);
    const tipX = bend * R * 0.34; const tipY = baseY - R * (0.3 - Math.abs(bend) * 0.07);
    const leafy = this.palette.leaf;
    const tone1 = leafy || this.mix(this.palette.core, this.palette.rim, 0.4);
    const tone2 = leafy ? this.mix(leafy, '#ffffff', 0.3) : this.mix(this.palette.core, this.palette.rim, 0.62);
    ctx.strokeStyle = tone1;
    ctx.lineWidth = R * 0.085; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, baseY + R * 0.06); ctx.quadraticCurveTo(0, baseY - R * 0.14, tipX, tipY); ctx.stroke();
    const leaf = (dir, len, tone) => {
      ctx.save(); ctx.translate(tipX, tipY); ctx.rotate(bend * 0.5 + dir * (0.28 + 0.06 * Math.sin(this.time * 2.3)));
      ctx.scale(dir * (0.55 + 0.45 * Math.abs(turn)), 1);
      ctx.fillStyle = tone; ctx.beginPath(); ctx.moveTo(0, R * 0.03);
      ctx.bezierCurveTo(R * 0.06, -R * 0.26 * len, R * 0.34 * len, -R * 0.3 * len, R * 0.43 * len, -R * 0.12 * len);
      ctx.bezierCurveTo(R * 0.34 * len, R * 0.1, R * 0.12, R * 0.12, 0, R * 0.03);
      ctx.fill(); ctx.restore();
    };
    leaf(-1, 0.8, tone2);
    leaf(1, 1, tone1);
  }

  drawHand(ctx, R, x, y, side) {
    ctx.save(); ctx.translate(x * R, y * R);
    ctx.rotate(side * (0.35 - y * 0.5));
    const g = ctx.createRadialGradient(-R * 0.04, -R * 0.06, 0, 0, 0, R * 0.22);
    g.addColorStop(0, this.mix(this.palette.core, this.palette.rim, 0.75)); g.addColorStop(1, this.mix(this.palette.core, this.palette.rim, 0.3));
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, R * 0.15, R * 0.19, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /** Puts a face feature on the sphere. Returns null when it is on the far side. */
  project(lon, lat, R) {
    const a = lon + this.s.yaw.v + this.spin; const b = lat + this.s.pitch.v;
    const z = Math.cos(a) * Math.cos(b);
    if (z < 0.12) return null;
    return { x: Math.sin(a) * Math.cos(b * 0.6) * R * 0.93, y: Math.sin(b) * R * 0.92, sx: clamp(Math.cos(a), 0.12, 1), sy: clamp(Math.cos(b), 0.3, 1), z: clamp((z - 0.12) * 5, 0, 1) };
  }

  drawFace(ctx, R) {
    const p = this.palette; const s = this.s;
    const put = (lon, lat, fn) => {
      const q = this.project(lon, lat, R); if (!q) return;
      ctx.save(); ctx.globalAlpha *= q.z; ctx.translate(q.x, q.y); ctx.scale(q.sx, q.sy); fn(); ctx.restore();
    };
    // Cheeks
    for (const side of [-1, 1]) {
      put(side * 0.62, 0.27, () => {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.19);
        g.addColorStop(0, this.rgba(p.blush, 0.85 * clamp(s.blush.v, 0, 1))); g.addColorStop(1, this.rgba(p.blush, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, R * 0.19, R * 0.13, 0, 0, TAU); ctx.fill();
      });
    }
    // Eyes
    const shut = this.blink > 0 ? Math.abs(this.blink - 0.5) * 2 : 1;
    for (const side of [-1, 1]) put(side * 0.34, -0.1, () => this.drawEye(ctx, R, side, shut));
    // Mouth
    put(0, 0.27, () => {
      const open = clamp(s.mouth.v, 0, 1.1); const smile = clamp(s.smile.v, -1, 1.1);
      const w = R * (0.13 + 0.05 * Math.abs(smile) + 0.02 * open); const curve = smile * R * 0.13;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (this.mood === 'surprised') {
        ctx.fillStyle = p.face; ctx.beginPath(); ctx.ellipse(0, R * 0.05, R * 0.075, R * (0.05 + 0.06 * open), 0, 0, TAU); ctx.fill();
      } else if (open > 0.1) {
        // Open smile: a bowl with a little tongue
        ctx.beginPath(); ctx.moveTo(-w, 0);
        ctx.quadraticCurveTo(0, curve * 0.35, w, 0);
        ctx.bezierCurveTo(w * 0.95, R * (0.1 + 0.2 * open), -w * 0.95, R * (0.1 + 0.2 * open), -w, 0);
        ctx.closePath(); ctx.fillStyle = p.face; ctx.fill();
        ctx.save(); ctx.clip(); ctx.fillStyle = p.blush; ctx.beginPath();
        ctx.ellipse(0, R * (0.1 + 0.13 * open), w * 0.58, R * 0.07, 0, 0, TAU); ctx.fill(); ctx.restore();
      } else {
        ctx.strokeStyle = p.face; ctx.lineWidth = R * 0.062;
        ctx.beginPath(); ctx.moveTo(-w, 0); ctx.quadraticCurveTo(0, curve * 1.5, w, 0); ctx.stroke();
      }
    });
  }

  drawEye(ctx, R, side, shut) {
    const open = clamp(this.s.open.v, 0.05, 1.5); const p = this.palette;
    let style = this.eyes;
    if (style === 'wink') style = side > 0 ? 'arc' : 'pill';
    ctx.fillStyle = ctx.strokeStyle = p.face; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const w = R * 0.175;
    if (style === 'pill') {
      const h = Math.max(R * 0.05, R * 0.44 * open * shut);
      ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) / 2); ctx.fill();
    } else if (style === 'dot') {
      const r = R * 0.115 * open;
      ctx.beginPath(); ctx.ellipse(0, 0, r, Math.max(R * 0.03, r * shut), 0, 0, TAU); ctx.fill();
    } else if (style === 'arc' || style === 'line') {
      const d = (style === 'arc' ? -1 : 0.55) * R * 0.17 * shut;
      ctx.lineWidth = R * (style === 'arc' ? 0.085 : 0.06);
      ctx.beginPath(); ctx.moveTo(-R * 0.13, R * 0.05); ctx.quadraticCurveTo(0, R * 0.05 + d * 1.7, R * 0.13, R * 0.05); ctx.stroke();
    } else if (style === 'heart') {
      const z = R * 0.19 * open * (1 + 0.1 * Math.sin(this.time * 7));
      ctx.scale(1, Math.max(0.1, shut)); this.heart(ctx, z); ctx.fill();
    } else if (style === 'star') {
      ctx.scale(1, Math.max(0.1, shut)); ctx.rotate(Math.sin(this.time * 2.4) * 0.22); this.star(ctx, R * 0.2 * open); ctx.fill();
    } else if (style === 'spiral') {
      ctx.lineWidth = R * 0.04; ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * TAU * 2.1 + this.time * 7 * side; const r = (i / 40) * R * 0.15;
        if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(0, 0);
      }
      ctx.stroke();
    }
  }

  heart(ctx, z) {
    ctx.beginPath(); ctx.moveTo(0, z * 0.8);
    ctx.bezierCurveTo(-z * 1.5, -z * 0.15, -z * 0.75, -z * 1.15, 0, -z * 0.4);
    ctx.bezierCurveTo(z * 0.75, -z * 1.15, z * 1.5, -z * 0.15, 0, z * 0.8);
  }

  star(ctx, z) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU - Math.PI / 2; const r = i % 2 ? z * 0.42 : z;
      if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }

  drawParticle(ctx, R, q) {
    const t = q.age / q.life; const z = q.size * R * Math.min(1, t * 6);
    ctx.save(); ctx.globalAlpha = clamp((1 - t) * 2.2, 0, 1);
    ctx.translate(q.x * R, q.y * R); ctx.rotate(q.rot);
    const ring = 'rgba(20,24,50,.28)';
    if (q.kind === 'heart') { ctx.fillStyle = '#ff6f9f'; this.heart(ctx, z * 1.2); ctx.fill(); }
    else if (q.kind === 'spark') { ctx.fillStyle = '#ffd25e'; ctx.rotate(q.age * 2); this.star(ctx, z * 1.15); ctx.fill(); }
    else if (q.kind === 'puff') { ctx.fillStyle = this.rgba(this.palette.rim, 0.8); ctx.beginPath(); ctx.arc(0, 0, z * (0.7 + t), 0, TAU); ctx.fill(); }
    else {
      const text = q.kind === 'zzz' ? 'z' : q.kind === 'note' ? '\u266a' : '!';
      ctx.font = `800 ${z * (q.kind === 'zzz' ? 2.2 + t : 3)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.lineWidth = z * 0.35; ctx.strokeStyle = ring; ctx.fillStyle = '#fff';
      ctx.strokeText(text, 0, 0); ctx.fillText(text, 0, 0);
    }
    ctx.restore();
  }

  // Colour helpers (hex in, css out)
  rgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  rgba(hex, a) { const [r, g, b] = this.rgb(hex); return `rgba(${r},${g},${b},${a})`; }
  mix(a, b, t) { const x = this.rgb(a); const y = this.rgb(b); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',')})`; }
}
