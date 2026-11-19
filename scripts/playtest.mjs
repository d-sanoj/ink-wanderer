// Automated movement checks against the running preview server.
import { chromium } from 'playwright';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const base = process.argv[2] ?? 'http://localhost:4173/';
const root = path.join(os.homedir(), '.cache/ms-playwright');
const chrome = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse().map((d) => path.join(root, d, 'chrome-linux64/chrome')).find(fs.existsSync);
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

async function setup(q) {
  await page.goto(base + '?play&' + q + (q.includes('enc=') ? '' : '&nocombat'));
  await page.waitForFunction(() => document.body.classList.contains('ready'));
  await page.waitForTimeout(1200);
}
const st = () => page.evaluate(() => { const c = window.__game.controller; return { x: +c.pos.x.toFixed(2), y: +c.pos.y.toFixed(2), z: +c.pos.z.toFixed(2), g: c.grounded, steep: c.steep, anim: window.__game.player.state, fall: +c.lastFall.toFixed(1) }; });
async function hold(keys, ms) { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); }
const results = [];
const check = (name, ok, info) => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(info)}`); };

// 1. walk forward on flat ground (camera yaw PI => forward is +z? we set cam yaw so W = -z)
await setup('cam=0,-0.2');
let a = await st(); await hold(['KeyW'], 1500); let b = await st();
check('walk moves forward (-z, yaw 0)', b.z < a.z - 2 && b.g, { a, b });
await hold(['KeyW', 'ShiftLeft'], 1500); let c = await st();
check('run is faster', (b.z - c.z) > (a.z - b.z) * 1.3, { b, c });
// 2. jump
await page.keyboard.press('Space');
// sample the apex over ~1.5 s (frame-rate independent: software GL can stall a few frames)
let j = await st(); for (let i = 0; i < 15; i++) { await page.waitForTimeout(100); const s2 = await st(); if (s2.y > j.y) j = s2; }
check('jump leaves ground', j.y > c.y + 0.8, { c, j });
await page.waitForFunction(() => window.__game.controller.grounded, null, { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(300); let jl = await st();
check('lands again', jl.g && Math.abs(jl.y - c.y) < 0.3, { jl });
// 3. auto-step: 0.35 block at x=-10.6,z=-18 ; walk into it from +z
await setup('pos=-10.6,1.2,-13&cam=0,-0.2');
await hold(['KeyW'], 1900); let s1 = await st();
check('steps up 0.35 ledge', s1.y > 1.15 && s1.z < -16.3, s1);
// 0.8 block at x=-4.4 blocks walking
await setup('pos=-4.4,1.2,-13&cam=0,-0.2');
await hold(['KeyW'], 1700); let s2 = await st();
check('0.8 ledge blocks walking', s2.z > -16.8 && s2.y < 1.3, s2);
// 4. ramps: 32 deg climbable (x=7), 56 deg not (x=17). Ramps rise toward -z from z=-38+cos*3.5
await setup('pos=7,1.2,-30&cam=0,-0.2');
await hold(['KeyW'], 4800); let r1 = await st();
check('climbs 32deg ramp', r1.y > 3.0, r1);
await setup('pos=17,1.2,-30&cam=0,-0.2');
await hold(['KeyW'], 3200); let r2 = await st();
check('cannot climb 56deg ramp', r2.y < 3.0, r2);
// 5. steep slide: drop the player onto the middle of the 56deg ramp
await setup('pos=17,4.5,-39&cam=0,-0.2');
await page.waitForTimeout(1500); let sl = await st();
check('slides off steep ramp', sl.z > -37.5 && sl.y < 2.5, sl);
// 6. fatal fall from tower platform (14m)
await setup('pos=64,15.2,-18&cam=3.14159,-0.2');
let t0 = await st();
await hold(['KeyW'], 1200); // walk off the +z edge of the 14 m platform
await page.waitForTimeout(2500); let t1 = await st();
const toast = await page.evaluate(() => document.getElementById('toast').textContent);
check('fatal fall respawns with message', toast.length > 0, { t0, t1, toast });
// 7. pushing crates
await setup('pos=8,1.2,0&cam=0,-0.2');
const crate0 = await page.evaluate(() => { const d = window.__game.physics.dynamic[0].body.translation(); return { x: d.x, z: d.z }; });
await hold(['KeyW'], 2500);
const crate1 = await page.evaluate(() => { const d = window.__game.physics.dynamic.map((q) => q.body.translation()); return d.slice(0, 6).map((p) => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) })); });
check('crates get pushed', crate1.some((p) => p.z < -4.3), { crate0, crate1 });
// 8. progression volume (no story): passing the carved wall sets a flag + objective, no cutscene
await setup('pos=8,1.5,-55&cam=0,-0.2');
await page.waitForTimeout(600);
const m2 = await page.evaluate(() => ({ mode: window.__game.mode, flag: window.__game.story.flags.has('heightWall:done'), obj: document.getElementById('objective').textContent }));
check('wall volume sets progress flag without a cutscene', m2.mode === 'play' && m2.flag && /ruins/i.test(m2.obj), m2);
// 9. title -> New Game -> straight into play (story removed), player can move
await page.goto(base); await page.waitForFunction(() => document.body.classList.contains('ready'));
await page.click('#btn-new'); await page.waitForTimeout(800);
const p0 = await st(); await hold(['KeyW'], 800); const p1 = await st();
const m3 = await page.evaluate(() => ({ mode: window.__game.mode, cinematic: document.body.classList.contains('cinematic') }));
check('New Game starts in play (no opening cutscene)', m3.mode === 'play' && !m3.cinematic && Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.5, { m3, p0, p1 });
// 9b. character models loaded (no placeholders)
const models = await page.evaluate(() => { const g = window.__game; return { player: !!g.player.rig, npcs: g.npcs.map((n) => !!n.anim), boss: g.combat.constructor.name }; });
check('player and NPC models loaded', models.player && models.npcs.every(Boolean), models);
// 10. NPC talk, pause menu, save + continue
await setup('pos=12.5,4,-72&cam=0,-0.2');
await page.evaluate(() => { const g = window.__game; const n = g.npcs[0]; g.controller.teleport(n.position.clone().add(new g.THREE.Vector3(0, 1.2, 1.6))); });
await page.waitForTimeout(500);
const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
await page.keyboard.press('KeyE'); await page.waitForTimeout(700);
const talkMode = await page.evaluate(() => ({ mode: window.__game.mode, dlg: document.getElementById('dialogue').className }));
check('talk prompt + E starts NPC dialogue', /Talk to/.test(prompt) && talkMode.mode === 'cutscene', { prompt, talkMode });
await page.evaluate(() => window.__game.cutscenes.finish(true)); await page.waitForTimeout(300);
await page.keyboard.press('KeyP'); await page.waitForFunction(() => window.__game.mode === 'paused', null, { timeout: 3000 }).catch(() => {});
const pm = await page.evaluate(() => ({ mode: window.__game.mode, open: window.__game.menu.open }));
await page.keyboard.press('KeyP'); await page.waitForFunction(() => window.__game.mode === 'play', null, { timeout: 3000 }).catch(() => {});
const pm2 = await page.evaluate(() => window.__game.mode);
check('P pauses and resumes', pm.mode === 'paused' && pm.open && pm2 === 'play', { pm, pm2 });
const savedPos = await page.evaluate(() => { window.__game.controller.safePos.set(20, 3, -70); window.__game.saveGame(); return JSON.parse(localStorage.getItem('inkwanderer.save.v1')).pos; });
await page.goto(base); await page.waitForFunction(() => document.body.classList.contains('ready'));
const contVisible = await page.evaluate(() => !document.getElementById('btn-continue').classList.contains('hidden'));
await page.click('#btn-continue'); await page.waitForTimeout(500);
const loaded = await st();
check('save + Continue restores position', contVisible && Math.abs(loaded.x - 20) < 0.5 && Math.abs(loaded.z + 70) < 0.5, { savedPos, loaded });
// 11. navigation: minimap, compass, full map + fog, guiding wind, points of interest
await setup('enc=warden&pos=12,1,-62&cam=-1.3,-0.2');
await page.waitForTimeout(1200);
const nav0 = await page.evaluate(() => {
  const g = window.__game, mm = document.getElementById('minimap'), cp = document.getElementById('compass');
  const ink = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n / (d.length / 4); };
  return { mini: mm.classList.contains('show') && ink(mm.querySelector('canvas')) > 0.5, compass: cp.classList.contains('show') && ink(cp.querySelector('canvas')) > 0.3, obj: g.mapUI.objective, explored: g.mapUI.explored };
});
check('minimap + compass are drawn in play', nav0.mini && nav0.compass, nav0);
check('objective marker points at the next fight (Glass Warden)', !!nav0.obj && Math.hypot(nav0.obj.x - 34, nav0.obj.z + 68) < 1, nav0.obj);
await page.keyboard.down('KeyG'); await page.waitForTimeout(1600);
const gd = await page.evaluate(() => {
  const g = window.__game.guide, p = g.path ?? [], last = p[p.length - 1] ?? [0, 0];
  let walk = true; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az); for (let u = 0; u <= L; u += 0.5) { const [ci, cj] = g.cell(ax + (bx - ax) * u / L, az + (bz - az) * u / L); if (!g.walkable(ci, cj) && u > 1) walk = false; } }
  return { active: g.active, strength: +g.strength.toFixed(2), pts: p.length, len: +g.pathLen.toFixed(1), end: last.map((v) => +v.toFixed(1)), walk, streaks: g.streaks.filter((s) => s.m.visible).length, sand: +g.sand.material.opacity.toFixed(2), moth: !!window.__game.companion.override };
});
await page.keyboard.up('KeyG'); await page.waitForFunction(() => !window.__game.guide.active, null, { timeout: 6000 }).catch(() => {});
const gd2 = await page.evaluate(() => ({ active: window.__game.guide.active, moth: !!window.__game.companion.override }));
check('hold G: wind path to the objective over walkable ground', gd.active && gd.pts >= 2 && Math.hypot(gd.end[0] - 34, gd.end[1] + 68) < 4 && gd.walk, gd);
check('hold G: ink streaks + sand + Moth leads', gd.streaks >= 8 && gd.sand > 0.2 && gd.moth, gd);
check('release G: wind fades, Moth returns', !gd2.active && !gd2.moth, gd2);
const around = await page.evaluate(() => { const g = window.__game.guide; const p = g.findPath(-104, -84, -104, -113); return p ? { pts: p.length, len: p.reduce((a, q, i) => i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0) } : null; });
check('guide routes through Castle Varrow\'s gate and around its keep', !!around && around.pts >= 3 && around.len > 31, around);
await page.evaluate(() => window.__game.guide.softHint()); await page.waitForTimeout(600);
const soft = await page.evaluate(() => ({ active: window.__game.guide.active, toast: document.getElementById('toast').textContent }));
check('auto soft-hint plays a gust + Moth toast', soft.active && /Moth/.test(soft.toast), soft);
await page.keyboard.press('KeyM'); await page.waitForTimeout(500);
const fm = await page.evaluate(() => ({ mode: window.__game.mode, open: !document.getElementById('fullmap').classList.contains('hidden') }));
await page.keyboard.press('KeyM'); await page.waitForTimeout(400);
const fm2 = await page.evaluate(() => window.__game.mode);
check('M opens the full map and closes it again', fm.mode === 'map' && fm.open && fm2 === 'play', { fm, fm2 });
const fog = await page.evaluate(async () => {
  const g = window.__game, e0 = g.mapUI.explored;
  g.controller.teleport(new g.THREE.Vector3(60, 3, -52)); await new Promise((r) => setTimeout(r, 1200));
  return { e0, e1: g.mapUI.explored, revealed: g.mapUI.revealed(60, -52) };
});
check('fog of war reveals as you explore', fog.e1 > fog.e0 && fog.revealed, fog);
const look = await page.evaluate(async () => {
  const g = window.__game, q = g.POIS.find((p) => p.id === 'look-Sunward Watch' || (p.kind === 'lookout' && p.name === 'Sunward Watch')), e0 = g.mapUI.explored;
  g.controller.teleport(new g.THREE.Vector3(q.x, q.y + 1.2, q.z)); await new Promise((r) => setTimeout(r, 1500));
  return { found: q.found, e0, e1: g.mapUI.explored, y: +g.controller.pos.y.toFixed(1), top: +q.y.toFixed(1) };
});
check('climbing a lookout reveals the land around it', look.found && look.e1 > look.e0 + 0.03, look);
const cache = [];
for (const id of ['cache-head', 'cache-camp', 'cache-bridge']) {
  await page.evaluate(async (id) => { const g = window.__game, q = g.POIS.find((p) => p.id === id); g.controller.teleport(new g.THREE.Vector3(q.x + 1.1, q.y + 1.2, q.z)); await new Promise((r) => setTimeout(r, 900)); }, id);
  const pr = await page.evaluate(() => document.getElementById('prompt').textContent);
  await page.keyboard.press('KeyE'); await page.waitForTimeout(400);
  cache.push(await page.evaluate(({ id, pr }) => { const g = window.__game; return { id, pr, found: g.POIS.find((p) => p.id === id).found, shards: g.explore.shards, hearts: g.combat.progress.hearts }; }, { id, pr }));
}
check('caches open with E and give heart shards', cache.every((c) => c.found && /cache/i.test(c.pr)) && cache[2].shards === 3, cache);
check('three shards make a new heart', cache[2].hearts === cache[0].hearts + 1, cache.map((c) => c.hearts));
const exSave = await page.evaluate(() => { window.__game.saveGame(); const s = JSON.parse(localStorage.getItem('inkwanderer.save.v1')); return { found: s.explore?.found ?? [], shards: s.explore?.shards, fog: (s.explore?.fog ?? '').length }; });
await page.goto(base); await page.waitForFunction(() => document.body.classList.contains('ready'));
await page.click('#btn-continue'); await page.waitForTimeout(600);
const exLoad = await page.evaluate(() => { const g = window.__game; return { shards: g.explore.shards, found: g.POIS.filter((p) => p.found).map((p) => p.id), explored: +g.mapUI.explored.toFixed(3), urnHidden: g.POIS.find((p) => p.id === 'cache-head').obj.visible === false }; });
check('map fog, shards and opened caches persist in the save', exLoad.shards === 3 && exLoad.found.includes('cache-camp') && exLoad.explored > 0.02 && exLoad.urnHidden, { exSave, exLoad });
// 12. combat
await setup('enc=skirmish&pos=-6,1,-5&cam=0,-0.2');
await page.waitForTimeout(1500);
const atk = await page.evaluate(async () => {
  const g = window.__game, c = g.combat, e = c.enemies[0];
  e.pos.set(c.controller.pos.x, e.pos.y, c.controller.pos.z - 1.6); e.state = 'stun'; e.stun = 5; g.controller.facing = Math.PI;
  const hp0 = e.hp; return { hp0 };
});
await page.keyboard.press('KeyJ'); await page.waitForTimeout(700);
const atk2 = await page.evaluate(() => Math.round(window.__game.combat.enemies[0]?.hp ?? 0));
check('light attack damages an enemy', atk2 < atk.hp0, { ...atk, after: atk2 });
await page.evaluate(() => { const c = window.__game.combat; c.enemies.forEach((e) => { e.state = 'stun'; e.stun = 30; }); c.pc.state = 'free'; c.pc.invuln = 0; c.pc.stamina = 100; });
await page.keyboard.press('KeyC'); await page.waitForTimeout(150);
const dodge = await page.evaluate(() => { const c = window.__game.combat; return { r: c.pc.receive({ dmg: 1, from: c.controller.pos.clone().add(new window.__game.THREE.Vector3(0, 0, -1)) }), state: c.pc.state }; });
check('dodge roll has i-frames', dodge.r === 'dodged', dodge);
await page.waitForTimeout(900);
const parry = await page.evaluate(async () => {
  const g = window.__game, c = g.combat; c.pc.state = 'free'; c.pc.invuln = 0; c.pc.stamina = 100;
  const p = c.controller.pos, f = g.controller.facing;
  return new Promise((res) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
    // hit lands on the first frame the block is up (frame-rate independent: SwiftShader can run at <15 fps)
    const t0 = performance.now();
    const tick = () => {
      if (c.pc.state !== 'block' && performance.now() - t0 < 1500) return requestAnimationFrame(tick);
      const r = c.pc.receive({ dmg: 1, from: p.clone().add(new g.THREE.Vector3(Math.sin(f), 0, Math.cos(f))) });
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' })); res({ r, st: c.pc.state });
    };
    requestAnimationFrame(tick);
  });
});
check('block tapped just before a hit parries', parry.r === 'parry', parry);
await page.evaluate(() => { const c = window.__game.combat; c.pc.state = 'free'; c.pc.invuln = 0; c.pc.hp = 1; c.hitPlayer({ dmg: 2, from: c.controller.pos.clone().add(new window.__game.THREE.Vector3(1, 0, 0)) }); });
await page.waitForTimeout(3000);
await page.waitForFunction(() => !window.__game.combat.pc.dead, null, { timeout: 12000 }).catch(() => {}); // slow software GL: game time runs behind wall time
await page.waitForTimeout(300);
const resp = await page.evaluate(() => { const c = window.__game.combat; return { hp: c.pc.hp, dead: c.pc.dead, x: +c.controller.pos.x.toFixed(1), z: +c.controller.pos.z.toFixed(1), enc: c.active?.id ?? null }; });
check('death respawns at the checkpoint with full hearts', !resp.dead && resp.hp === 6 && Math.abs(resp.x + 2) < 1 && Math.abs(resp.z) < 1, resp);
// 13. boss intro cinematic triggers
await setup('enc=leviathan&pos=-30,1,-72&cam=1.57,-0.2');
await page.waitForTimeout(1500);
const boss = await page.evaluate(() => ({ mode: window.__game.mode, boss: !!window.__game.combat.boss, cleared: window.__game.combat.progress.cleared.length }));
check('Leviathan encounter plays its intro cinematic', boss.mode === 'cutscene' && boss.boss, boss);
console.log(results.join('\n'));
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
