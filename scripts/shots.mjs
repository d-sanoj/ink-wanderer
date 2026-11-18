// Headless screenshots with WebGL via SwiftShader. Usage:
//   npm run preview &  then  node scripts/shots.mjs [baseUrl] [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'shots';
fs.mkdirSync(out, { recursive: true });

function findChrome() {
  const root = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(root) ? fs.readdirSync(root).sort().reverse() : []) {
    const p = path.join(root, d, 'chrome-linux64/chrome');
    if (d.startsWith('chromium-') && fs.existsSync(p)) return p;
  }
  return undefined;
}

const views = [
  { name: '01-title', q: '' , wait: 2500 },
  { name: '02-spawn', q: '?play&cam=3.4,-0.22,7' },
  { name: '03-ruins', q: '?play&pos=-2,1.2,-24&cam=0.5,-0.3,9' },
  { name: '04-tower', q: '?play&pos=63,15.2,-20&cam=1.9,-0.2,8' },
  { name: '05-town', q: '?play&pos=-6,4.8,-80&cam=0,-0.08,6' },
  { name: '06-mushrooms', q: '?play&pos=-30,3,8&cam=-2.2,-0.12,7' },
  { name: '08-camp', q: '?play&pos=10,4,-66&cam=0.35,-0.15,7' },
  { name: '07-touch-ui', q: '?play&touch&cam=0.6,-0.2,7' },
  { name: '10-opening-sweep', q: '?scene=opening&at=5', wait: 1500 },
  { name: '11-opening-spire', q: '?scene=opening&at=12', wait: 1500 },
  { name: '12-opening-wreck', q: '?scene=opening&at=19', wait: 1500 },
  { name: '13-opening-moth', q: '?scene=opening&at=33', wait: 1500 },
  { name: '14-opening-shoulder', q: '?scene=opening&at=50', wait: 1500 },
  { name: '20-wall', q: '?scene=heightWall&pos=6,1.5,-50&at=11', wait: 1500 },
  { name: '21-wall-twoshot', q: '?scene=heightWall&pos=6,1.5,-50&at=19', wait: 1500 },
  { name: '30-gate', q: '?scene=gate&pos=-8,4.5,-88&at=4', wait: 1500 },
  { name: '31-gate-lantern', q: '?scene=gate&pos=-8,4.5,-88&at=19', wait: 1500 },
  { name: '32-gate-twoshot', q: '?scene=gate&pos=-8,4.5,-88&at=27', wait: 1500 },
  { name: '22-wall-carving', q: '?scene=heightWall&pos=6,1.5,-50&at=13.5', wait: 1500 },
  { name: '40-npc-talk', q: '?play&pos=12.5,4,-74.2&cam=0,-0.2', wait: 1500, act: async (page) => { await page.keyboard.press('KeyE'); await page.waitForTimeout(9000); } },
  { name: '41-pause', q: '?play&pos=12,4,-70&cam=0.3,-0.2', act: async (page) => { await page.keyboard.press('KeyP'); await page.waitForTimeout(400); } },
  { name: '33-end-card', q: '?scene=gate&pos=-8,4.5,-88&at=35', wait: 1500 },
];
const only = process.env.ONLY?.split(',');

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? findChrome(),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
for (const v of views) {
  if (only && !only.some((o) => v.name.startsWith(o))) continue;
  await page.goto(base + (v.q ? v.q + '&noscale' : '?noscale'));
  await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.waitForTimeout(v.wait ?? 3500);
  if (v.act) await v.act(page);
  await page.screenshot({ path: path.join(out, v.name + '.png') });
  console.log('shot', v.name);
}
if (process.env.FPS) {
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / 3); }; requestAnimationFrame(f); }));
  console.log('headless fps (software GL):', fps.toFixed(1));
}
console.log(errors.length ? 'CONSOLE:\n' + errors.join('\n') : 'console: clean');
await browser.close();
