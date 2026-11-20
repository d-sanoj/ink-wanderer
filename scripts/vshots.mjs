// Visual comparison shots (JPEG). Usage: node scripts/vshots.mjs [baseUrl] [outDir] [prefix]
// Views: close zoom, far zoom, fog (storm preset), a vista, characters, NPC, combat, minimap.
import { chromium } from 'playwright';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'docs/shots';
const prefix = process.argv[4] ?? 'v';
fs.mkdirSync(out, { recursive: true });
const root = path.join(os.homedir(), '.cache/ms-playwright');
const chrome = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse().map((d) => path.join(root, d, 'chrome-linux64/chrome')).find(fs.existsSync);
const views = [
  { name: 'zoom-close', q: '?play&pos=-2,1.2,4&cam=2.6,-0.12,2.5' },
  { name: 'zoom-far', q: '?play&pos=-2,1.2,4&cam=0.3,-0.25,12' },
  { name: 'fog', q: '?play&pos=-2,1.2,4&cam=-0.59,-0.05,8', act: (p) => p.evaluate(() => window.__game.env.set('storm', 0)) },
  { name: 'vista-citadel', q: '?play&pos=0,1,6&cam=-0.59,-0.02,8' },
  { name: 'vista-varrow', q: '?play&pos=-90,4,-82&cam=0.57,-0.04,9' },
  { name: 'town', q: '?play&pos=-6,4.8,-80&cam=0,-0.08,6' },
  { name: 'npc', q: '?play&pos=12.5,4,-72.2&cam=0.2,-0.15,3.5' },
  { name: 'combat-sentinel', q: '?play&enc=ruins&pos=-3,1,-19&cam=0.78,-0.25', wait: 5500 },
  { name: 'combat-warden', q: '?play&enc=warden&pos=30,1,-74&cam=-2.64,-0.2', wait: 5000, act: async (p) => { await p.keyboard.press('Tab'); await p.waitForTimeout(1500); } },
  { name: 'boss', q: '?play&enc=leviathan&pos=-30,1,-72&cam=1.57,-0.2', wait: 2500, act: async (p) => { await p.evaluate(() => window.__game.cutscenes.finish(true)); await p.waitForTimeout(3500); } },
  { name: 'minimap-guide', q: '?play&pos=-2,1.2,4&cam=0.15,-0.22,7', act: async (p) => { await p.keyboard.down('KeyG'); await p.waitForTimeout(2600); } },
  { name: 'full-map', q: '?play&pos=-2,1.2,4', act: async (p) => { await p.evaluate(() => { const g = window.__game; for (const [x, z] of [[-2, 4], [-4, -30], [6, -60], [12, -80], [-30, 0], [-60, 2], [16, 52], [-38, -30]]) g.mapUI.reveal(x, z, 36); }); await p.keyboard.press('KeyM'); await p.waitForTimeout(900); } },
];
const only = process.env.ONLY?.split(',');
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
for (const v of views) {
  if (only && !only.some((o) => v.name.startsWith(o))) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(`${v.name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${v.name}: ${m.text()}`); });
  await page.goto(base + v.q + '&noscale');
  await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
  await page.waitForTimeout(v.wait ?? 3000);
  if (v.act) await v.act(page);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__game?.hud?.hideToast?.());
  await page.screenshot({ path: path.join(out, `${prefix}-${v.name}.jpg`), type: 'jpeg', quality: 85 });
  console.log('shot', v.name);
  await page.close();
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'console: clean');
await browser.close();
