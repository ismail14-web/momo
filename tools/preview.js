// Renders preview images of Momo for the README. Run: node tools/preview.js <panel-screenshot.png> <out-dir> (needs Playwright and ffmpeg)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const src = path.join(__dirname, '..', 'src', 'renderer'); const [, , panel, out] = process.argv; const W = 960; const H = 680;
(async () => {
  const srv = http.createServer((q, r) => { if (q.url.endsWith('.js')) { r.setHeader('content-type', 'text/javascript'); r.end(fs.readFileSync(path.join(src, path.basename(q.url)))); } else if (q.url === '/panel.png') r.end(fs.readFileSync(panel)); else { r.setHeader('content-type', 'text/html'); r.end(`<body style="margin:0"><canvas id=c width=${W} height=${H}></canvas>`); } }).listen(0);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: W, height: H } }); await p.goto(`http://localhost:${srv.address().port}/`); const frames = fs.mkdtempSync('/tmp/frames-');
  await p.evaluate(async ({ W, H }) => {
    const { Character } = await import('/character.js'); const { Brain } = await import('/brain.js'); const img = new Image(); img.src = '/panel.png'; await img.decode(); const c = document.getElementById('c').getContext('2d');
    const ch = new Character(); const br = new Brain(ch, { say() {}, sound() {}, gone() {} }); br.world = { x: 0, y: 0, width: W, height: H }; br.cursor = { x: 420, y: 420 }; let t = 0; let fade = 0; let open = false; const px = W - 404 - 12; const py = H - 600 - 8;
    const at = { 0.3: () => br.arrive({ x: 330, y: 330 }, () => br.free()), 3.2: () => br.trick('spin'), 5: () => { br.mood('love', 1.8); ch.emit('heart', 6); ch.bounce(2); }, 6.8: () => br.trick('dance'), 9.2: () => { br.dance = 0; br.perch({ x: px + 74, y: py + 14 }); open = true; }, 10.6: () => br.setBase('thinking'), 12.6: () => br.setBase('talking'), 14: () => { br.setBase('calm'); br.mood('happy', 3); ch.wave = 1.2; } };
    window.step = (dt) => {
      const next = t + dt; for (const k in at) if (Number(k) > t && Number(k) <= next) at[k](); t = next; if (br.state === 'free') br.nextAct = 99; if (ch.mood === 'talking') ch.talkLevel = 0.8;
      for (let i = 0; i < 3; i++) br.update(dt / 3); if (open) fade = Math.min(1, fade + dt * 4);
      const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#f6c9b4'); g.addColorStop(0.55, '#b9c4e6'); g.addColorStop(1, '#8fb0d8'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.globalAlpha = fade; c.drawImage(img, px, py + (1 - fade) * 14); c.globalAlpha = 1; if (br.visible) ch.draw(c, br.x, br.y, br.R);
    };
  }, { W, H });
  const N = 15.5 * 20; for (let i = 0; i < N; i++) { await p.evaluate(() => window.step(1 / 20)); await p.screenshot({ path: path.join(frames, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 }); }
  await b.close(); srv.close(); fs.mkdirSync(out, { recursive: true }); fs.copyFileSync(path.join(frames, `${String(Math.round(14.9 * 20)).padStart(4, '0')}.jpg`), path.join(out, 'preview.jpg'));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '20', '-i', path.join(frames, '%04d.jpg'), '-vf', 'scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=bayer:bayer_scale=3', path.join(out, 'preview.gif')]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', path.join(frames, '%04d.jpg'), '-vf', 'select=not(mod(n\\,26)),scale=480:-1,tile=4x3', '-frames:v', '1', path.join(out, 'sheet.jpg')]); fs.rmSync(frames, { recursive: true });
})();
