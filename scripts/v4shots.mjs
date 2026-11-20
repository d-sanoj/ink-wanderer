// v4 visual-overhaul screenshots (JPEG, SwiftShader). Usage: node scripts/v4shots.mjs [baseUrl] [outDir]
// Characters are spawned in front of the player with their AI frozen on a chosen clip/frame.
import { chromium } from 'playwright';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'docs/shots/v4';
fs.mkdirSync(out, { recursive: true });
const root = path.join(os.homedir(), '.cache/ms-playwright');
const chrome = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse().map((d) => path.join(root, d, 'chrome-linux64/chrome')).find(fs.existsSync);

// camera behind the player; enemy `dist` m ahead (offset `side`), facing the camera, frozen on clip@frac
const showcase = (type, dist, clip, frac = 0.3, side = 1.6, pitch = -0.12, camD = 5) => async (p) => {
  await p.evaluate(({ pitch, camD }) => { const g = window.__game; g.controller.facing = 0.3; g.tpc.yaw = 0.3 + Math.PI; g.tpc.pitch = pitch; g.tpc.wantDistance = g.tpc.curDistance = camD; }, { pitch, camD });
  await p.waitForTimeout(500);
  await p.evaluate(({ type, dist, clip, frac, side }) => {
    const g = window.__game, T = g.THREE, c = g.combat;
    const f = new T.Vector3(); g.camera.getWorldDirection(f); f.y = 0; f.normalize();
    const r = new T.Vector3(-f.z, 0, f.x);
    const P = g.controller.pos;
    const at = [P.x + f.x * dist + r.x * side, P.z + f.z * dist + r.z * side];
    const e = new g.ENEMY_TYPES[type](c, { type, at }, { hp: 1, dmg: 0, aggr: 1 });
    e.yaw = Math.atan2(-f.x, -f.z) + 0.45;
    e.state = 'show'; e.clipFor = () => [clip, 0.0001, frac];
    e.update = (dt) => { e.t += dt; e.baseUpdate(dt); };
    c.enemies.push(e);
  }, { type, dist, clip, frac, side });
  await p.waitForTimeout(1500);
};
const views = [
  { name: 'player-closeup', q: '?play&notriggers&pos=-2,1.2,4&cam=0,-0.05,2.4', act: async (p) => {
    await p.evaluate(() => { const g = window.__game; g.controller.facing = 0.4; g.tpc.yaw = 0.4; g.tpc.pitch = -0.08; });
    await p.waitForTimeout(1500);
  } },
  { name: 'player-attack', q: '?play&notriggers&pos=-2,1.2,4&cam=0,-0.05,3.2', act: async (p) => {
    await p.evaluate(() => { const g = window.__game; g.controller.facing = -0.9; g.tpc.yaw = -0.2; g.tpc.pitch = -0.1; });
    await p.waitForTimeout(600); await p.keyboard.press('KeyJ'); await p.waitForTimeout(260);
  } },
  { name: 'player-desert', q: '?play&notriggers&pos=20,1.2,-30&cam=2.2,-0.18,7' },
  { name: 'wide-terrain', q: '?play&notriggers&pos=10,1.2,-45&cam=2.4,-0.42,16' },
  { name: 'ruins', q: '?play&notriggers&pos=-2,1,-19&cam=-2.36,-0.3,7' },
  { name: 'enemy-spider', q: '?play&notriggers&pos=-2,1.2,4', act: showcase('skitterer', 4, 'attack', 0.35, 1.2, -0.2, 4) },
  { name: 'enemy-creature', q: '?play&notriggers&pos=-2,1.2,4', act: showcase('stalker', 5, 'roar', 0.3, 1.8, -0.1, 5) },
  { name: 'enemy-warrior', q: '?play&notriggers&pos=-2,1.2,4', act: showcase('sentinel', 4.5, 'attack_heavy', 0.3, 1.6, -0.08, 4.5) },
  { name: 'boss-golem', q: '?play&notriggers&pos=-2,1.2,4', act: showcase('warden', 7, 'charge', 0.6, 2.4, 0.05, 6) },
  { name: 'boss-necromancer', q: '?play&notriggers&pos=-2,1.2,4', act: showcase('necromancer', 6, 'attack1', 0.3, 2.2, 0.0, 5.5) },
  { name: 'boss-leviathan', q: '?play&enc=leviathan&pos=-30,1,-72&cam=1.57,-0.12,9', wait: 2500, act: async (p) => { await p.evaluate(() => window.__game.cutscenes.finish(true)); await p.waitForTimeout(3500); } },
  { name: 'boss-leviathan-head', q: '?play&enc=leviathan&pos=-30,1,-72&cam=1.3,-0.05,7', wait: 2500, act: async (p) => {
    await p.evaluate(() => window.__game.cutscenes.finish(true)); await p.waitForTimeout(1500);
    await p.evaluate(() => { const b = window.__game.combat.boss; b.cinematic = true; b.collapse(); b.roar(20); });
    await p.waitForTimeout(3000);
  } },
  { name: 'combat-ruins', q: '?play&enc=ruins&pos=-3,1,-19&cam=0.78,-0.25', wait: 5500 },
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
  await page.evaluate(() => { const g = window.__game; document.querySelectorAll('#hint').forEach((e) => (e.style.display = 'none')); if (g.hud?.el?.toast) g.hud.el.toast.style.display = 'none'; if (g.companion?.root) g.companion.root.visible = false; });
  if (v.act) await v.act(page);
  await page.waitForTimeout(500);
  if (v.fps !== false) {
    const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
    console.log('fps', v.name, fps.toFixed(1));
  }
  await page.screenshot({ path: path.join(out, `${v.name}.jpg`), type: 'jpeg', quality: 88 });
  console.log('shot', v.name);
  await page.close();
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'console: clean');
await browser.close();
