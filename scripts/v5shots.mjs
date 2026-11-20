// v5 model + jitter verification shots. Usage: node scripts/v5shots.mjs [baseUrl] [outDir] [prefix]
//   stills: close-ups of every character (front/back, joints visible), the bosses at scale
//   seq-*:  deterministic frame sequences (?step: exactly 1/60 s per game frame) -> contact sheet + GIF
// Runs against any build that has the ?step hook (the "before" build is v4 + that hook only).
import { chromium } from 'playwright';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? 'docs/shots/v5';
const prefix = process.argv[4] ?? '';
fs.mkdirSync(out, { recursive: true });
const root = path.join(os.homedir(), '.cache/ms-playwright');
const chrome = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse().map((d) => path.join(root, d, 'chrome-linux64/chrome')).find(fs.existsSync);
const only = process.env.ONLY?.split(',');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v5seq-'));

const cam = async (p, { yaw, pitch = -0.08, dist = 2.6, facing }) => p.evaluate(({ yaw, pitch, dist, facing }) => {
  const g = window.__game; if (facing !== undefined) { g.controller.facing = facing; g.controller.prevFacing = facing; }
  g.tpc.yaw = yaw; g.tpc.pitch = pitch; g.tpc.wantDistance = g.tpc.curDistance = dist;
}, { yaw, pitch, dist, facing });
const step = (p, n) => p.evaluate((n) => window.__step(n), n);
/** Spawn an enemy `dist` m in front of the camera, facing it, AI frozen; clip(st) decides the clip. */
const spawn = (p, { type, dist, side = 0, clip, frac = 0, ts = 1, yawOff = 0.35 }) => p.evaluate(({ type, dist, side, clip, frac, ts, yawOff }) => {
  const g = window.__game, T = g.THREE, c = g.combat;
  const f = new T.Vector3(); g.camera.getWorldDirection(f); f.y = 0; f.normalize();
  const r = new T.Vector3(-f.z, 0, f.x), P = g.controller.pos;
  const e = new g.ENEMY_TYPES[type](c, { type, at: [P.x + f.x * dist + r.x * side, P.z + f.z * dist + r.z * side] }, { hp: 1, dmg: 0, aggr: 1 });
  e.yaw = Math.atan2(-f.x, -f.z) + yawOff; e.state = 'show'; e.clipFor = () => [clip, ts, frac];
  e.update = (dt) => { e.t += dt; e.baseUpdate(dt); };
  c.enemies.push(e); window.__show = e;
}, { type, dist, side, clip, frac, ts, yawOff });
const hideUi = (p) => p.evaluate(() => {
  const g = window.__game; document.querySelectorAll('#hint,#hud,#minimap,#compass,.compass,#objective,#toast').forEach((e) => (e.style.visibility = 'hidden'));
  if (g.companion?.root) g.companion.root.visible = false;
});

const Q = '?play&notriggers&step&noscale&pos=-2,1.2,4';
const views = [
  // ---------- stills
  { name: 'player-closeup', q: Q, act: async (p) => { await cam(p, { yaw: 0.4, facing: 0.4, pitch: -0.05, dist: 2.3 }); await step(p, 40); } },
  { name: 'player-back', q: Q, act: async (p) => { await cam(p, { yaw: 0.4 + Math.PI, facing: 0.4, pitch: -0.12, dist: 2.6 }); await step(p, 40); } },
  { name: 'player-side', q: Q, act: async (p) => { await cam(p, { yaw: 0.4 + Math.PI / 2, facing: 0.4, pitch: -0.08, dist: 2.6 }); await step(p, 40); } },
  { name: 'enemy-warrior', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: -0.06, dist: 4 }); await step(p, 10); await spawn(p, { type: 'sentinel', dist: 3.6, side: 1.3, clip: 'idle_armed' }); await step(p, 50); } },
  { name: 'enemy-creature', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: -0.08, dist: 4.5 }); await step(p, 10); await spawn(p, { type: 'stalker', dist: 4.2, side: 1.6, clip: 'roar', frac: 0.3 }); await step(p, 50); } },
  { name: 'enemy-creature-close', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: -0.05, dist: 2.2 }); await step(p, 10); await spawn(p, { type: 'stalker', dist: 2.6, side: 0.9, clip: 'attack', frac: 0.45, yawOff: 0.9 }); await step(p, 30); } },
  { name: 'enemy-spider', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: -0.2, dist: 3.6 }); await step(p, 10); await spawn(p, { type: 'skitterer', dist: 3.2, side: 1.1, clip: 'idle' }); await step(p, 50); } },
  { name: 'boss-necromancer', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: 0.02, dist: 4.5 }); await step(p, 10); await spawn(p, { type: 'necromancer', dist: 4.6, side: 1.7, clip: 'idle_armed' }); await step(p, 50); } },
  { name: 'boss-golem-scale', q: Q, act: async (p) => { await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: 0.12, dist: 9 }); await step(p, 10); await spawn(p, { type: 'warden', dist: 8, side: 3.2, clip: 'idle_armed' }); await step(p, 50); } },
  { name: 'boss-leviathan', q: '?play&enc=leviathan&step&noscale&pos=-30,1,-72&cam=1.57,0.02,10', wait: 1500, act: async (p) => {
    await step(p, 30); await p.evaluate(() => window.__game.cutscenes.finish(true)); await step(p, 200); await cam(p, { yaw: 1.57, pitch: 0.05, dist: 10 }); await step(p, 20); } },
  { name: 'boss-leviathan-head', q: '?play&enc=leviathan&step&noscale&pos=-30,1,-72&cam=1.3,-0.05,9', wait: 1500, act: async (p) => {
    await step(p, 30); await p.evaluate(() => window.__game.cutscenes.finish(true)); await step(p, 90);
    await p.evaluate(() => { const b = window.__game.combat.boss; b.cinematic = true; b.collapse(); b.roar(20); }); await step(p, 180); } },
  // ---------- v5 props (CGTrader, Royalty Free) in the world
  ...[['props-ruins-arch', -5, -35, 0, 0.12, 9], ['props-colonnade', 0, -47, 0.9, -0.15, 7], ['props-ruins-wide', -4, -40, 0.35, -0.38, 24],
    ['props-camp', -24, 104, -0.5, -0.2, 12], ['props-pilgrims-camp', 14, -72, 0, 0.12, 8], ['props-desert', 40, 34, 2.3, -0.32, 30]]
    .map(([name, x, z, yaw, pitch, dist]) => ({ name, q: `?play&notriggers&step&noscale&pos=${x},1.2,${z}`, act: async (p) => {
      await cam(p, { yaw, facing: yaw, pitch, dist }); await step(p, 40); } })),
  // ---------- sequences (frames every `every` steps)
  { name: 'seq-player-run', q: Q, seq: { n: 16, every: 2 }, act: async (p) => {
    await cam(p, { yaw: Math.PI / 2, facing: Math.PI / 2, pitch: -0.05, dist: 2.8 }); await step(p, 10);
    await p.keyboard.down('ShiftLeft'); await p.keyboard.down('KeyD'); await step(p, 50); } , after: async (p) => { await p.keyboard.up('KeyD'); await p.keyboard.up('ShiftLeft'); } },
  { name: 'seq-player-attack', q: Q, seq: { n: 18, every: 3, press: { 0: 'KeyJ', 8: 'KeyJ', 15: 'KeyJ' } }, act: async (p) => {
    await cam(p, { yaw: 0.4 + 0.9, facing: 0.4, pitch: -0.06, dist: 2.7 }); await step(p, 30); } },
  { name: 'seq-necromancer-attack', q: Q, seq: { n: 16, every: 3 }, act: async (p) => {
    await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: 0.0, dist: 4.4 }); await step(p, 10);
    await spawn(p, { type: 'necromancer', dist: 4.4, side: 1.6, clip: 'charge' }); await step(p, 20);
    await p.evaluate(() => { const e = window.__show, n = Object.keys(e.anim.actions); e.clipFor = () => [n.includes('attack_heavy') ? 'attack_heavy' : 'attack1', 1, 0]; }); } },
  { name: 'seq-golem-walk', q: Q, seq: { n: 14, every: 3 }, act: async (p) => {
    await cam(p, { yaw: 0.3 + Math.PI, facing: 0.3, pitch: 0.1, dist: 9 }); await step(p, 10);
    await spawn(p, { type: 'warden', dist: 8, side: 3.2, clip: 'walk', yawOff: 1.2, ts: 0.5 }); await step(p, 20); } },
];
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
for (const v of views) {
  if (only && !only.some((o) => v.name.startsWith(o))) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(`${v.name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${v.name}: ${m.text()}`); });
  await page.goto(base + v.q);
  await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 120000 });
  await page.waitForTimeout(v.wait ?? 300);
  await step(page, 5); await hideUi(page);
  if (v.act) await v.act(page);
  const file = path.join(out, `${prefix}${v.name}`);
  if (!v.seq) { await page.screenshot({ path: file + '.jpg', type: 'jpeg', quality: 88 }); console.log('shot', v.name); }
  else {
    const frames = [];
    for (let i = 0; i < v.seq.n; i++) {
      if (v.seq.press?.[i]) await page.keyboard.press(v.seq.press[i]);
      await step(page, v.seq.every);
      const f = path.join(tmp, `${prefix}${v.name}-${String(i).padStart(2, '0')}.png`);
      await page.screenshot({ path: f, clip: { x: 340, y: 110, width: 600, height: 600 } }); frames.push(f);
    }
    if (v.after) await v.after(page);
    // contact sheet + GIF (PIL)
    execFileSync('python3', ['-c', `
import sys, json
from PIL import Image, ImageDraw
fs = json.loads(sys.argv[1]); out = sys.argv[2]; every = int(sys.argv[3])
ims = [Image.open(f).convert('RGB') for f in fs]
w, h = 300, 300; cols = 6; rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h), 'white')
for i, im in enumerate(ims):
    t = im.resize((w, h), Image.LANCZOS); ImageDraw.Draw(t).text((6, 6), f'f{i * every}', fill=(0, 0, 0)); sheet.paste(t, ((i % cols) * w, (i // cols) * h))
sheet.save(out + '.jpg', quality=88)
g = [im.resize((360, 360), Image.LANCZOS).quantize(colors=128, method=Image.Quantize.MEDIANCUT) for im in ims]
g[0].save(out + '.gif', save_all=True, append_images=g[1:], duration=int(1000 * every / 60), loop=0, optimize=True)
`, JSON.stringify(frames), file, String(v.seq.every)]);
    console.log('seq', v.name, frames.length);
  }
  await page.close();
}
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'console: clean');
await browser.close();
