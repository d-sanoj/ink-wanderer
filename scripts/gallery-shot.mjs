// node scripts/gallery-shot.mjs out.png "m=wren&a=idle&yaw=0.4"   (needs `npx vite --port 5199` running)
import { chromium } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
function findChrome() {
  const root = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(root) ? fs.readdirSync(root).sort().reverse() : []) {
    const p = path.join(root, d, 'chrome-linux64/chrome');
    if (d.startsWith('chromium-') && fs.existsSync(p)) return p;
  }
}
const [out, query, w = 900, h = 900] = process.argv.slice(2);
const exe = findChrome();
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? exe, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(e.message));
for (const [i, qq] of query.split('|').entries()) {
  await page.goto(`http://localhost:5199/gallery.html?clean&${qq}`);
  await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.waitForTimeout(+(process.env.WAIT ?? 1500));
  const o = query.includes('|') ? out.replace('.png', `-${i}.png`) : out;
  await page.screenshot({ path: o }); console.log('shot', o);
}
if (errs.length) console.log('ERR', errs.join('\n'));
await browser.close();
