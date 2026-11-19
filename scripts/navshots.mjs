// Navigation screenshots: minimap+compass, guiding wind, full map. Usage: node scripts/navshots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
function findChrome() {
  const root = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(root) ? fs.readdirSync(root).sort().reverse() : []) {
    const p = path.join(root, d, 'chrome-linux64/chrome');
    if (d.startsWith('chromium-') && fs.existsSync(p)) return p;
  }
  return undefined;
}
const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'shots';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? findChrome(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const shots = [
  { name: '80-minimap-compass', q: '?play&pos=-2,1.2,4&cam=0.3,-0.18,8', act: async (p) => { await p.waitForTimeout(1500); } },
  { name: '81-guide-wind', q: '?play&pos=-2,1.2,4&cam=0.15,-0.22,7', act: async (p) => { await p.keyboard.down('KeyG'); await p.waitForTimeout(2600); } },
  { name: '82-guide-wind-camp', q: '?play&enc=warden&pos=12,1.2,-62&cam=-1.3,-0.2,7', act: async (p) => { await p.keyboard.down('KeyG'); await p.waitForTimeout(2600); } },
  { name: '83-full-map', q: '?play&pos=-2,1.2,4', act: async (p) => {
    await p.evaluate(() => { const g = window.__game; for (const [x, z] of [[-2, 4], [-4, -30], [6, -60], [12, -80], [-30, 0], [-60, 2], [16, 52], [-38, -30]]) g.mapUI.reveal(x, z, 36); g.mapUI.discovered.add('citadel'); });
    await p.waitForTimeout(600); await p.keyboard.press('KeyM'); await p.waitForTimeout(900); } },
];
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(base + s.q);
  await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await s.act(page);
  await page.evaluate(() => window.__game.hud.hideToast());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${s.name}.jpg`, type: 'jpeg', quality: 85 });
  console.log('shot', s.name);
  await page.close();
}
await browser.close();
