// node scripts/mapdump.mjs out.png  -> the paper map with a 10 m grid + coordinates (vite dev on :5199)
import { chromium } from 'playwright';
import fs from 'fs'; import os from 'os'; import path from 'path';
const root = path.join(os.homedir(), '.cache/ms-playwright');
const d = fs.readdirSync(root).filter((x) => x.startsWith('chromium-')).sort().reverse()[0];
const browser = await chromium.launch({ executablePath: path.join(root, d, 'chrome-linux64/chrome'), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => { if (/survey|merged|rror/.test(m.text())) console.log('[c]', m.text().slice(0, 200)); });
await page.goto('http://localhost:5199/?play&noscale');
await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
const url = await page.evaluate(() => {
  const g = window.__game, src = g.paperMap, c = document.createElement('canvas'); c.width = c.height = src.width;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0);
  const s = src.width / 300; x.font = '10px sans-serif';
  for (let v = -150; v <= 150; v += 10) {
    const p = (v + 150) * s; x.strokeStyle = v % 50 === 0 ? 'rgba(0,0,200,0.5)' : 'rgba(0,0,200,0.15)';
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, c.height); x.moveTo(0, p); x.lineTo(c.width, p); x.stroke();
    if (v % 50 === 0) { x.fillStyle = 'blue'; x.fillText(String(v), p + 2, 10); x.fillText(String(v), 2, p - 2); }
  }
  for (const [nm, px, pz] of (window.__marks ?? [])) { x.fillStyle = 'red'; x.fillRect((px + 150) * s - 3, (pz + 150) * s - 3, 6, 6); x.fillText(nm, (px + 150) * s + 4, (pz + 150) * s); }
  return c.toDataURL('image/png');
});
fs.writeFileSync(process.argv[2], Buffer.from(url.split(',')[1], 'base64'));
await browser.close();
