// Draws the app icons from the live character code. Run: node tools/icons.js (needs Playwright and Pillow)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const src = path.join(__dirname, '..', 'src', 'renderer'); const out = path.join(__dirname, '..', 'assets');
(async () => {
  const srv = http.createServer((q, r) => { if (q.url === '/character.js') { r.setHeader('content-type', 'text/javascript'); r.end(fs.readFileSync(path.join(src, 'character.js'))); } else { r.setHeader('content-type', 'text/html'); r.end('<body style="margin:0"><canvas id=c width=512 height=512></canvas>'); } }).listen(0);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 512, height: 512 } }); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.evaluate(async () => { const { Character } = await import('/character.js'); const k = new Character(); k.setMood('calm'); k.time = 0; for (let i = 0; i < 120; i++) { k.update(1 / 60); k.blink = 0; k.blinkIn = 9; } k.s.glow.v = 0; k.draw(document.getElementById('c').getContext('2d'), 256, 296, 196); });
  await p.screenshot({ path: path.join(out, 'icon.png'), omitBackground: true }); await b.close(); srv.close();
  execFileSync('python3', ['-c', "import sys;from PIL import Image;d=sys.argv[1];i=Image.open(d+'/icon.png').convert('RGBA');i.save(d+'/icon.ico',sizes=[(s,s) for s in (16,20,24,32,40,48,64,128,256)]);i.resize((32,32),Image.LANCZOS).save(d+'/tray.png')", out]);
})();
