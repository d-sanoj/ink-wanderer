import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from './terrain.js';
import { PAL } from './world.js';
import { FX_LAYER } from './setpieces.js';
import { mulberry32 } from '../core/noise.js';
import { hasProps, propMesh, placeProp } from './props.js';

/**
 * Fills the Pink Sands with landmarks that double as navigation aids: the hero citadel on the
 * north-east mesa, castles, forts, lookout towers, a bridge, arches, statues, wells, wind
 * shrines, a second camp, rock formations, an old post road with waystones, vegetation and a
 * distant skyline. Everything static is merged by mergeStatics() (one draw call per colour).
 * LANDMARKS / POIS feed the minimap, compass and the guide.
 */
const rng = mulberry32(9001);
const R = (a, b) => a + (b - a) * rng();
const C = {
  wall: PAL.wall, stone: PAL.stone, dark: PAL.stoneDark, roof: PAL.roof, dome: PAL.dome, mesa: PAL.mesaA,
  red: 0xe0405a, blue: 0x3a6fb0, gold: 0xf2c14e, wood: 0x7b4a35, rope: 0x3a2a2a, rock: PAL.rock, rock2: PAL.mesaC,
  paper: 0xfbf3e4, teal: 0x2f8c8a,
};

// icon: castle | fort | tower | camp | well | shrine | statue | arch | bridge | town | citadel | ruin
export const LANDMARKS = [];
// kind: lookout (reveals the map) | cache (heart shard) | shrine (restores hearts)
export const POIS = [];

export class Landmarks {
  constructor(world, decor) {
    this.w = world; this.scene = world.scene; this.decor = decor;
    this.anim = [];     // { obj, fn(t) } for vanes, flags, beacons
    this.foot = [];     // [x, z, r] footprints so vegetation keeps clear
    this.grass = null;
    this.road = [];
    const mt = world.mesaTops ?? [];
    const ne = mt.find((m) => m.x === 70 && m.z === -98);
    if (ne) this.citadel(ne);
    this.castleVarrow(-104, -104);
    this.fort(-86, 2);
    this.bastion(76, 96);
    this.tower('Sunward Watch', -38, -30, 0.6);
    this.tower('Eastern Watch', 102, -6, Math.PI / 2);
    this.tower('Southern Watch', 6, 76, -0.4);
    this.bridge(28, 58, 62, 58);
    this.gateArch(-6, -86, 0.15);
    this.gateArch(1, -18, 0.05, true);
    this.colossus(34, -38);
    this.statueHead(-22, 30);
    this.rockArch(74, 78, 0.5, 9);
    this.rockArch(-102, 62, -0.3, 8);
    this.rockArch(-66, -24, 1.2, 6);
    this.well('Old Well', 13, 13);
    this.well('Pilgrim Well', 60, -52);
    this.camp(-26, 96);
    this.shrine('Shrine of the East Wind', 46, 40);
    this.shrine('Shrine of the West Wind', -56, 56);
    this.shrine('Shrine of the Last Breeze', -32, -44);
    for (const [x, z, n] of [[-120, -10, 5], [120, 70, 4], [-70, 120, 5], [118, -70, 4], [36, 10, 3], [-110, 100, 4], [-30, 130, 3], [130, 20, 3], [56, 120, 3], [-130, -60, 3]]) this.hoodoos(x, z, n);
    // places that already existed
    this.mark('town', 'The Old City', 'town', -8, -118, { far: true, h: 36 });
    this.mark('camp', "Pilgrims' Camp", 'camp', 14, -80);
    this.mark('ruins', 'The Ruins', 'ruin', -4, -36);
    this.mark('watchtower', 'Old Watchtower', 'tower', 64, -20, { far: true, h: 18 });
    this.mark('wreck', 'Glider Wreck', 'ruin', -5.5, 12);
    this.mark('mural', 'The Carved Wall', 'ruin', 15, -55);
    this.postRoad();
    this.skyline();
    this.vegetation();
    this.caches();
  }

  // ------------------------------------------------------------------ primitives
  mesh(geo, color, x, y, z, { ry = 0, rx = 0, rz = 0, col = 'hull', flat = true } = {}) {
    const m = new THREE.Mesh(geo, inkMaterial({ color, flat }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    return this.w.add(m, col);
  }
  box(x, y, z, sx, sy, sz, color, ry = 0, col = true) {
    if (col) return this.w.box(x, y, z, sx, sy, sz, color, ry);
    return this.mesh(new THREE.BoxGeometry(sx, sy, sz), color, x, y, z, { ry, col: null });
  }
  cyl(x, y, z, rt, rb, h, color, segs = 10, col = 'hull') { return this.mesh(new THREE.CylinderGeometry(rt, rb, h, segs), color, x, y + h / 2, z, { col }); }
  cone(x, y, z, r, h, color, segs = 10) { return this.mesh(new THREE.ConeGeometry(r, h, segs), color, x, y + h / 2, z, { col: null }); }
  dome(x, y, z, r, color) { return this.mesh(new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), color, x, y, z, { col: null, flat: false }); }
  base(x, z, r) { let m = Infinity; for (let a = 0; a < 6.28; a += 0.8) m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); return Math.min(m, heightAt(x, z)) - 0.4; }
  /** Wall from (x1,z1) to (x2,z2), sunk into the dunes, with merlons. */
  wall(x1, z1, x2, z2, h, color = C.wall, t = 1.4, merlons = true) {
    const len = Math.hypot(x2 - x1, z2 - z1), ry = -Math.atan2(z2 - z1, x2 - x1);
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    const b = Math.min(heightAt(x1, z1), heightAt(x2, z2), heightAt(mx, mz)) - 0.6;
    const top = Math.max(heightAt(x1, z1), heightAt(x2, z2), heightAt(mx, mz)) + h;
    this.box(mx, (b + top) / 2, mz, len, top - b, t, color, ry);
    if (merlons) for (let k = 0.6; k < len - 0.5; k += 1.8) {
      const u = k / len;
      this.box(x1 + (x2 - x1) * u, top + 0.45, z1 + (z2 - z1) * u, 0.9, 0.9, t * 1.05, color, ry, false);
    }
    return top;
  }
  /** Box with an arbitrary orientation and a matching collider (ramps). */
  oriented(x, y, z, sx, sy, sz, color, euler, col = true) {
    const m = this.mesh(new THREE.BoxGeometry(sx, sy, sz), color, x, y, z, { col: null });
    m.rotation.copy(euler);
    if (col) this.w.physics.addBox(m.position, { x: sx / 2, y: sy / 2, z: sz / 2 }, new THREE.Quaternion().setFromEuler(euler));
    return m;
  }
  roundTower(x, z, r, h, roof = C.roof, color = C.wall, b = null) {
    b ??= this.base(x, z, r);
    this.cyl(x, b, z, r, r * 1.12, h, color, 12);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; this.box(x + Math.cos(a) * r * 0.92, b + h + 0.4, z + Math.sin(a) * r * 0.92, 0.8, 0.8, 0.8, color, -a, false); }
    if (roof) this.cone(x, b + h + 0.1, z, r * 1.2, r * 1.7, roof, 12);
    return b + h;
  }
  flag(x, y, z, color, size = 1.4) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, size * 2.6, 6), inkMaterial({ color: C.rope }));
    pole.position.set(x, y + size * 1.3, z); pole.userData.static = true; pole.castShadow = true; this.scene.add(pole);
    const g = new THREE.PlaneGeometry(size * 1.4, size * 0.8, 6, 1); g.translate(size * 0.7, 0, 0);
    const mat = inkMaterial({ color }); mat.side = THREE.DoubleSide;
    const cloth = new THREE.Mesh(g, mat); cloth.position.set(x, y + size * 2.2, z); this.scene.add(cloth);
    const basePos = g.attributes.position.array.slice(), ph = R(0, 6);
    this.anim.push((t) => {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = basePos[i * 3] / (size * 1.4); p.setZ(i, Math.sin(t * 4 + ph + u * 5) * 0.18 * u * size); }
      p.needsUpdate = true; cloth.rotation.y = 0.6 + Math.sin(t * 0.3 + ph) * 0.2;
    });
  }
  glow(x, y, z, color = 0xffc070, s = 6) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.set(x, y, z); sp.scale.setScalar(s); sp.layers.set(FX_LAYER); this.scene.add(sp);
    return sp;
  }
  mark(id, name, icon, x, z, extra = {}) { LANDMARKS.push({ id, name, icon, x, z, ...extra }); }

  // ------------------------------------------------------------------ the hero citadel (on the NE mesa)
  citadel({ x, z, y, r }) {
    const R0 = r * 0.82;
    // curtain wall with 8 towers around the mesa top
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, a2 = ((i + 1) / 8) * Math.PI * 2;
      const tx = x + Math.cos(a) * R0, tz = z + Math.sin(a) * R0;
      this.cyl(tx, y - 0.5, tz, 1.8, 2.1, 10, C.wall, 10, null);
      this.cone(tx, y + 9.5, tz, 2.4, 4, C.roof, 10);
      const x2 = x + Math.cos(a2) * R0, z2 = z + Math.sin(a2) * R0, len = Math.hypot(x2 - tx, z2 - tz);
      this.box((tx + x2) / 2, y + 3, (tz + z2) / 2, len, 7, 1.4, C.wall, -Math.atan2(z2 - tz, x2 - tx), false);
    }
    // tiers of the keep
    let yy = y - 0.5;
    for (const [w, h, col] of [[R0 * 1.1, 9, C.wall], [R0 * 0.75, 10, C.stone], [R0 * 0.45, 12, C.wall]]) {
      this.box(x, yy + h / 2, z, w, h, w, col, 0.3, false);
      for (let k = 0; k < 4; k++) { const a = 0.3 + k * Math.PI / 2 + Math.PI / 4; const d = w * 0.7; this.cyl(x + Math.cos(a) * d, yy, z - Math.sin(a) * d, 1.4, 1.6, h + 3, C.wall, 10, null); this.cone(x + Math.cos(a) * d, yy + h + 3, z - Math.sin(a) * d, 1.9, 3.4, C.roof); }
      yy += h;
    }
    // great tower, dome and beacon spire
    this.cyl(x, yy, z, 2.6, 3.4, 16, C.wall, 12, null);
    this.dome(x, yy + 16, z, 3.6, C.dome);
    this.cone(x, yy + 19, z, 0.9, 9, C.roof, 8);
    const g = this.glow(x, yy + 18.5, z, 0xffd27a, 14);
    this.anim.push((t) => { g.material.opacity = 0.65 + Math.sin(t * 1.3) * 0.2; });
    for (const s of [-1, 1]) this.flag(x + s * 3, yy + 16, z, s > 0 ? C.red : C.gold, 2.2);
    for (const [dx, dz] of [[-1, 0], [1, 0.3], [0.2, 1]]) this.dome(x + dx * R0 * 0.6, y + 8.5, z + dz * R0 * 0.6, 2.4, C.dome);
    this.mark('citadel', 'The Ninefold Citadel', 'citadel', x, z, { far: true, h: yy + 20 });
  }

  // ------------------------------------------------------------------ ruined castle (NW)
  castleVarrow(cx, cz) {
    const b = this.base(cx, cz, 14);
    const corners = [[-13, -11], [13, -11], [13, 11], [-13, 11]];
    corners.forEach(([dx, dz], i) => {
      this.roundTower(cx + dx, cz + dz, 3, i === 1 ? 9 : 15, i === 1 ? null : C.roof);
      const [ex, ez] = corners[(i + 1) % 4];
      // south wall has the gate and a breach
      if (i === 2) { this.wall(cx + dx, cz + dz, cx + 3, cz + ez, 8); this.wall(cx - 3, cz + ez, cx + ex, cz + ez, 8); }
      else if (i === 0) { this.wall(cx + dx, cz + dz, cx + 2, cz + ez, 9); this.wall(cx + 7, cz + ez, cx + ex, cz + ez, 4, C.wall, 1.4, false); }
      else this.wall(cx + dx, cz + dz, cx + ex, cz + ez, 9);
    });
    // keep with a tall broken spire
    this.box(cx, b + 7, cz - 2, 10, 14, 9, C.stone, 0);
    this.roundTower(cx + 3, cz - 4, 2.2, 22, C.roof, C.wall, b + 1);
    this.dome(cx - 2.5, b + 14, cz - 2, 2.6, C.dome);
    this.flag(cx + 3, b + 24, cz - 4, C.red, 2);
    // rubble
    for (let i = 0; i < 10; i++) this.box(cx + R(-12, 12), b + 0.6, cz + R(10, 16), R(0.8, 2), R(0.6, 1.4), R(0.8, 2), C.wall, R(0, 3));
    this.foot.push([cx, cz, 18]);
    this.mark('varrow', 'Castle Varrow', 'castle', cx, cz, { far: true, h: b + 26 });
  }

  // ------------------------------------------------------------------ walled fort (W): keep doubles as a lookout
  fort(cx, cz) {
    const H = 16, b = this.base(cx, cz, 12);
    const P = [[-H, -H], [H, -H], [H, H], [-H, H]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = P[i], [bx, bz] = P[(i + 1) % 4];
      this.roundTower(cx + ax, cz + az, 2.4, 9);
      if (i === 1) { // east wall: the gate (gap) facing the road from spawn
        this.wall(cx + ax, cz + az, cx + ax, cz - 3, 6); this.wall(cx + ax, cz + 3, cx + bx, cz + bz, 6);
        this.box(cx + H, b + 7.6, cz, 1.6, 1.2, 7.2, C.dark, 0, false);
      } else if (i === 2) { this.wall(cx + ax, cz + az, cx + 4, cz + bz, 6); this.wall(cx - 6, cz + bz, cx + bx, cz + bz, 3, C.wall, 1.4, false); } // breach
      else this.wall(cx + ax, cz + az, cx + bx, cz + bz, 6);
    }
    // keep with a ramp up its side (lookout)
    const kx = cx - 6, kz = cz - 5, kh = 7;
    this.box(kx, b + kh / 2, kz, 8, kh, 8, C.stone, 0);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) this.box(kx + s * 3.6, b + kh + 0.45, kz - 3.6 + i * 2.4, 0.8, 0.9, 0.8, C.stone, 0, false);
    const ang = Math.atan2(kh, 14);
    this.oriented(kx + 4 + 7, b + kh / 2 - 0.15, kz + 2, Math.hypot(14, kh), 0.5, 3, C.dark, new THREE.Euler(0, 0, -ang));
    this.flag(kx - 3, b + kh, kz - 3, C.blue, 1.6);
    this.well(null, cx + 6, cz + 7);
    for (let i = 0; i < 8; i++) this.box(cx + R(-10, 10), b + 0.5, cz + R(-10, 12), R(0.8, 1.8), R(0.5, 1.2), R(0.8, 1.8), C.stone, R(0, 3));
    this.foot.push([cx, cz, 20]);
    this.mark('fort', 'Fort Hollowmere', 'fort', cx, cz);
    POIS.push({ id: 'look-fort', kind: 'lookout', name: 'Hollowmere Keep', x: kx, z: kz, y: b + kh, r: 3.6, reveal: 90 });
    POIS.push({ id: 'cache-fort', kind: 'cache', x: cx + 10, z: cz - 10 });
  }
  // ------------------------------------------------------------------ star bastion (SE)
  bastion(cx, cz) {
    const n = 5, Rr = 13;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2, a2 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(a) * Rr, z1 = cz + Math.sin(a) * Rr, x2 = cx + Math.cos(a2) * Rr, z2 = cz + Math.sin(a2) * Rr;
      this.roundTower(x1, z1, 2.2, i === 2 ? 5 : 8, i === 2 ? null : C.roof, PAL.mesaB);
      if (i === 0) { const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2; this.wall(x1, z1, mx - (x2 - x1) * 0.12, mz - (z2 - z1) * 0.12, 5, PAL.mesaB); this.wall(mx + (x2 - x1) * 0.12, mz + (z2 - z1) * 0.12, x2, z2, 5, PAL.mesaB); }
      else this.wall(x1, z1, x2, z2, i === 2 ? 2.5 : 5, PAL.mesaB);
    }
    const b = this.base(cx, cz, 4);
    this.cyl(cx, b, cz, 3, 3.6, 7, PAL.mesaB, 8); this.dome(cx, b + 7, cz, 3, C.dome);
    this.flag(cx, b + 9.5, cz, C.gold, 1.6);
    this.foot.push([cx, cz, 16]);
    this.mark('bastion', 'The Red Bastion', 'fort', cx, cz);
    POIS.push({ id: 'cache-bastion', kind: 'cache', x: cx + 3, z: cz + 5 });
  }

  // ------------------------------------------------------------------ lookout tower with a ramp
  tower(name, x, z, ry) {
    const H = 9, b = this.base(x, z, 3);
    this.box(x, b + H / 2, z, 5, H, 5, C.stone, ry);
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const loc = (u, v) => [x + u * cs + v * sn, z - u * sn + v * cs];   // local (u along x, v along z) rotated by ry
    for (const [u, v] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2], [0, -2.2], [-2.2, 0], [0, 2.2]]) { const [px, pz] = loc(u, v); this.box(px, b + H + 0.55, pz, 0.9, 1.1, 0.9, C.stone, ry, false); }
    this.box(...(() => { const [px, pz] = loc(0, 0); return [px, b + H + 0.1, pz]; })(), 5.4, 0.3, 5.4, C.dark, ry, false);
    // ramp along the +u side, rising toward the platform
    const run = 15, ang = Math.atan2(H, run), L = Math.hypot(run, H);
    // ramp beside the +u face, rising toward -v onto a landing level with the platform
    const [cx2, cz2] = loc(2.5 + 1.6, 0.2 + run / 2);
    this.oriented(cx2, b + H / 2 - 0.2, cz2, 3, 0.5, L, C.dark, new THREE.Euler(ang, ry, 0, 'YXZ'));
    // side wall so the ramp meets the platform edge
    const [lx, lz] = loc(2.5 + 1.6, -1.5); this.box(lx, b + H - 0.25, lz, 3.2, 0.5, 3.4, C.dark, ry);
    this.flag(...(() => { const [px, pz] = loc(-2, -2); return [px, b + H + 1, pz]; })(), C.red, 1.3);
    this.foot.push([x, z, 12]);
    const id = 'look-' + name.split(' ')[0].toLowerCase();
    this.mark(id, name, 'tower', x, z);
    POIS.push({ id, kind: 'lookout', name, x, z, y: b + H, r: 3, reveal: 85 });
  }
  // ------------------------------------------------------------------ bridge over a dune trough
  bridge(x1, z1, x2, z2) {
    const len = Math.hypot(x2 - x1, z2 - z1), ry = -Math.atan2(z2 - z1, x2 - x1);
    const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
    let maxG = -Infinity; for (let u = 0; u <= len; u += 2) maxG = Math.max(maxG, heightAt(x1 + dx * u, z1 + dz * u));
    const deckY = maxG + 3.2, span = len - 20;
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    this.box(mx, deckY, mz, span, 0.6, 3.4, C.stone, ry);
    for (let k = 0; k <= span; k += 1.6) for (const s of [-1, 1]) {
      const u = -span / 2 + k; this.box(mx + dx * u - dz * s * 1.55, deckY + 0.6, mz + dz * u + dx * s * 1.55, 0.5, 0.7, 0.5, C.stone, ry, false);
    }
    // arched piers
    for (let k = 1; k < 4; k++) {
      const u = -span / 2 + (span * k) / 4, px = mx + dx * u, pz = mz + dz * u, g = heightAt(px, pz) - 0.6;
      this.box(px, (g + deckY) / 2, pz, 1.4, deckY - g, 3.2, C.dark, ry);
    }
    for (let k = 0; k < 4; k++) for (let i = 1; i < 8; i++) { // arch voussoirs between piers
      const u0 = -span / 2 + (span * k) / 4, w = span / 4, th = (i / 8) * Math.PI;
      const u = u0 + w / 2 - Math.cos(th) * w / 2, yy = deckY - 0.4 - (1 - Math.sin(th)) * Math.min(3, deckY - maxG + 0.5);
      this.box(mx + dx * u, yy, mz + dz * u, 0.8, 0.5, 3.0, C.stone, ry, false);
    }
    // ramps at both ends
    for (const s of [-1, 1]) {
      const ex = mx + dx * s * (span / 2 + 5), ez = mz + dz * s * (span / 2 + 5), g = heightAt(ex + dx * s * 5, ez + dz * s * 5);
      const rise = deckY - g, L = Math.hypot(10, rise), ang = Math.atan2(rise, 10) * -s;
      this.oriented(ex, (deckY + g) / 2 - 0.2, ez, L + 0.4, 0.5, 3.4, C.dark, new THREE.Euler(0, ry, ang, 'YXZ'));
    }
    this.flag(mx - dz * 1.6, deckY + 0.3, mz + dx * 1.6, C.blue, 1.2);
    this.foot.push([mx, mz, len / 2 + 2]);
    this.mark('bridge', 'The Dry Bridge', 'bridge', mx, mz);
    POIS.push({ id: 'cache-bridge', kind: 'cache', x: mx + dz * 3, z: mz - dx * 3 });
  }

  // ------------------------------------------------------------------ arches, statues, rocks
  gateArch(x, z, ry, small = false) {
    const h = small ? 6 : 8, w = small ? 7 : 9, b = this.base(x, z, w / 2);
    const cs = Math.cos(ry), sn = Math.sin(ry);
    for (const s of [-1, 1]) this.box(x + s * (w / 2) * cs, b + h / 2, z - s * (w / 2) * sn, 1.4, h, 1.6, C.wall, ry);
    this.box(x, b + h + 0.5, z, w + 2.2, 1.2, 1.8, C.dark, ry);
    for (let i = 1; i < 8; i++) { const th = (i / 8) * Math.PI, u = -Math.cos(th) * (w / 2 - 0.7); this.box(x + u * cs, b + h - 0.5 - (1 - Math.sin(th)) * 2.2, z - u * sn, 0.9, 0.6, 1.4, C.wall, ry, false); }
    this.cone(x, b + h + 1.1, z, 0.5, 1.4, C.red, 6);
    if (!small) { this.flag(x + (w / 2) * cs, b + h + 1.1, z - (w / 2) * sn, C.red, 1.2); this.mark('arch-gate', 'Arch of Arrival', 'arch', x, z); }
    else this.mark('arch-road', 'Waymark Arch', 'arch', x, z);
  }
  colossus(x, z) {
    const b = this.base(x, z, 3);
    this.box(x, b + 1.2, z, 5, 2.4, 5, C.dark, 0.2);
    const S = C.stone;
    for (const s of [-1, 1]) this.box(x + s * 0.9, b + 4.5, z, 1.2, 4.4, 1.4, S, 0.2);
    this.box(x, b + 8.6, z, 3.2, 4, 2, S, 0.2);
    this.mesh(new THREE.IcosahedronGeometry(1.15, 0), S, x, b + 11.6, z);
    this.cone(x, b + 12.3, z, 0.8, 1.6, C.gold, 5);
    // left arm raised, pointing north toward the town; the right arm broken off and lying at its feet
    const arm = this.box(x - 2.0, b + 11.2, z - 1.2, 1, 4.2, 1, S, 0, false); arm.rotation.set(-0.9, 0, 0.35);
    this.box(x + 3.5, b + 0.5, z + 2.5, 3.6, 1, 1.1, S, 1.1);
    this.foot.push([x, z, 5]);
    this.mark('colossus', 'The Pointing Colossus', 'statue', x, z);
  }
  statueHead(x, z) {
    const b = heightAt(x, z) - 1.6;
    this.mesh(new THREE.IcosahedronGeometry(4.2, 1), C.stone, x, b + 2.6, z, { rx: 0.3, rz: -0.25 });
    this.mesh(new THREE.ConeGeometry(0.9, 2.4, 4), C.dark, x - 0.3, b + 3, z - 4.1, { rx: -1.4 });           // nose
    for (const s of [-1, 1]) this.box(x + s * 1.6, b + 4.3, z - 3.5, 1.6, 0.4, 0.8, C.dark, 0, false);    // brows
    for (let i = 0; i < 5; i++) this.cone(x - 3 + i * 1.5, b + 6.2 - Math.abs(i - 2) * 0.5, z + 0.5, 0.6, 2.2 - Math.abs(i - 2) * 0.3, C.gold, 5); // crown
    this.box(x + 7, b + 1.5, z + 3, 3, 1.4, 1.6, C.stone, 0.7); // fallen hand
    for (let i = 0; i < 3; i++) this.box(x + 6 + i * 0.9, b + 2.2, z + 2.2 + i * 0.4, 0.5, 1.2, 0.5, C.stone, 0.7, false);
    this.foot.push([x, z, 9]);
    this.mark('head', 'The Sleeping King', 'statue', x, z);
    POIS.push({ id: 'cache-head', kind: 'cache', x: x + 5, z: z - 4 });
  }
  rockArch(x, z, ry, s) {
    const cs = Math.cos(ry), sn = Math.sin(ry);
    for (let i = 0; i <= 10; i++) {
      const th = (i / 10) * Math.PI, u = -Math.cos(th) * s, px = x + u * cs, pz = z - u * sn;
      const y = heightAt(px, pz) - 1 + Math.sin(th) * s * 1.1;
      this.mesh(new THREE.DodecahedronGeometry(s * 0.32, 0), i % 2 ? C.rock : C.rock2, px, y, pz, { rx: R(0, 3), ry: R(0, 3) });
    }
    this.foot.push([x, z, s + 3]);
    this.mark('rockarch' + LANDMARKS.length, 'Stone Arch', 'arch', x, z);
  }
  hoodoos(x, z, n) {
    for (let i = 0; i < n; i++) {
      const px = x + R(-7, 7), pz = z + R(-7, 7), h = R(5, 13), r = R(1, 2.2);
      let y = heightAt(px, pz) - 0.8;
      for (let k = 0; k < 3; k++) { const hh = h / 3; this.cyl(px, y, pz, r * (0.8 - k * 0.12), r * (1 - k * 0.1), hh, k % 2 ? C.mesa : C.rock2, 7); y += hh; }
      this.mesh(new THREE.DodecahedronGeometry(r * 1.2, 0), C.rock, px, y + r * 0.5, pz, { ry: R(0, 3) });
    }
    this.foot.push([x, z, 10]);
  }
  well(name, x, z) {
    const b = heightAt(x, z) - 0.3;
    this.cyl(x, b, z, 1.2, 1.3, 1.1, C.stone, 10);
    this.cyl(x, b + 1.08, z, 1.0, 1.0, 0.05, 0x2a1a20, 10, null);
    for (const s of [-1, 1]) this.box(x + s * 1.1, b + 2, z, 0.2, 2.2, 0.2, C.wood, 0, false);
    this.box(x, b + 3.05, z, 2.6, 0.2, 0.25, C.wood, 0, false);
    this.mesh(new THREE.ConeGeometry(1.7, 1, 4), C.roof, x, b + 3.5, z, { ry: Math.PI / 4, col: null });
    this.cyl(x, b + 1.6, z, 0.22, 0.18, 0.35, C.wood, 8, null);
    this.foot.push([x, z, 4]);
    if (name) this.mark('well-' + LANDMARKS.length, name, 'well', x, z);
  }
  camp(cx, cz) {
    const cols = [0x3a6fb0, 0xf2e3c8, 0xe0405a];
    [[0, 0, 0.2], [6, 4, 1.4], [-5, 5, -0.7]].forEach(([dx, dz, ry], i) => {
      const x = cx + dx, z = cz + dz, y = heightAt(x, z);
      const t = this.mesh(new THREE.ConeGeometry(2.3, 2.7, 4, 1, false), cols[i], x, y + 1.3, z, { ry });
      t.castShadow = true;
    });
    this.well(null, cx + 1, cz - 6);
    for (const [dx, dz] of [[3, -3], [-3, -2]]) this.box(cx + dx, heightAt(cx + dx, cz + dz) + 0.4, cz + dz, 0.8, 0.8, 0.8, PAL.crate, R(0, 1));
    this.decor?.banner(cx - 4, cz - 4, 6, C.gold);
    if (hasProps()) this.campProps(cx, cz, 0.3);
    this.foot.push([cx, cz, 11]);
    this.mark('camp2', "Dune Riders' Camp", 'camp', cx, cz);
    POIS.push({ id: 'cache-camp', kind: 'cache', x: cx + 7, z: cz - 3 });
  }
  /** v5: tent, campfire, torches and pots from the props library around a camp centre. */
  campProps(cx, cz, ry) {
    const P = (n, dx, dz, o) => placeProp(this.scene, this.w.physics, n, cx + dx, cz + dz, o);
    P('tent', -9, -2, { ry: ry + 1.2, s: 0.9 });
    P('bonfire', 2.5, 3.5, { s: 0.75, col: null });
    for (const [dx, dz] of [[-1, 6.5], [6, 0.5]]) P('torch', dx, dz, { s: 1.2, col: null });
    for (const [dx, dz] of [[4.2, -3.6], [4.8, -2.8]]) P('pot', dx, dz, { s: 0.9, ry: dx, col: null });
    this.foot.push([cx - 9, cz - 2, 4]);
  }
  shrine(name, x, z) {
    const b = this.base(x, z, 2);
    this.cyl(x, b, z, 2.4, 2.7, 0.9, C.dark, 8);
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; this.box(x + Math.cos(a) * 1.6, b + 2.4, z + Math.sin(a) * 1.6, 0.35, 3, 0.35, C.wall, -a, false); }
    this.mesh(new THREE.ConeGeometry(2.4, 1.4, 4), C.teal, x, b + 4.6, z, { ry: Math.PI / 4, col: null });
    // spinning paper wind-vane + floating glyph
    const vane = new THREE.Group(); vane.position.set(x, b + 6, z);
    const paper = inkMaterial({ color: C.paper, flat: true }), red = inkMaterial({ color: C.red, flat: true });
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.3, 3), i % 2 ? red : paper); m.rotation.z = (i * Math.PI) / 2; m.position.set(Math.cos((i * Math.PI) / 2 + Math.PI / 2) * 0.6, Math.sin((i * Math.PI) / 2 + Math.PI / 2) * 0.6, 0); vane.add(m); }
    this.scene.add(vane);
    const glyph = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), new THREE.MeshBasicMaterial({ color: 0x9fe0dc }));
    glyph.position.set(x, b + 2.2, z); this.scene.add(glyph);
    const gl = this.glow(x, b + 2.2, z, 0x8fe0d8, 3);
    this.anim.push((t) => { vane.rotation.z = t * 2.2; vane.rotation.y = Math.sin(t * 0.3) * 0.4; glyph.position.y = b + 2.2 + Math.sin(t * 1.6) * 0.15; glyph.rotation.y = t; gl.material.opacity = 0.6 + Math.sin(t * 2) * 0.2; });
    // prayer flags
    const pts = [[x - 1.6, b + 3.6, z - 1.6], [x + 6, b + 1.5, z + 2]];
    this.box(pts[1][0], b + 0.75, pts[1][2], 0.15, 1.8, 0.15, C.wood, 0, false);
    for (let i = 1; i < 8; i++) { const u = i / 8; const fx = pts[0][0] + (pts[1][0] - pts[0][0]) * u, fz = pts[0][2] + (pts[1][2] - pts[0][2]) * u, fy = pts[0][1] + (pts[1][1] - pts[0][1]) * u - Math.sin(u * Math.PI) * 0.6;
      this.mesh(new THREE.ConeGeometry(0.22, 0.5, 3), [C.red, C.gold, C.blue, C.paper][i % 4], fx, fy - 0.25, fz, { rx: Math.PI, col: null }); }
    this.foot.push([x, z, 6]);
    const id = 'shrine-' + name.split(' ').pop().toLowerCase();
    this.mark(id, name, 'shrine', x, z);
    POIS.push({ id, kind: 'shrine', name, x, z, r: 3.2 });
  }

  // ------------------------------------------------------------------ the old post road + waystones
  postRoad() {
    const routes = [
      [[0, 4], [-1, -14], [-2, -30], [-5, -46], [-5, -55], [6, -57], [8, -64], [10, -72], [12, -82], [-6, -86], [-7, -93]],   // spawn -> camp -> gate
      [[12, -76], [24, -72], [33, -66]],                       // camp -> toll stones (warden)
      [[10, -80], [-6, -78], [-22, -74], [-32, -72]],          // camp -> Drowned Road (leviathan)
      [[0, 4], [-30, 0], [-60, 2], [-68, 2]],                  // spawn -> Fort Hollowmere
      [[0, 4], [10, 30], [16, 52], [28, 58]],                  // spawn -> bridge
      [[-2, -30], [-20, -32], [-34, -31]],                     // ruins -> Sunward Watch
    ];
    const tile = new THREE.BoxGeometry(1.15, 0.12, 1.0);
    const cols = [0xc9a487, 0xb8907a, 0xd2b08e];
    for (const r of routes) {
      this.road.push(r);
      let acc = 0;
      for (let i = 0; i < r.length - 1; i++) {
        const [ax, az] = r[i], [bx, bz] = r[i + 1], len = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
        for (let u = 0; u < len; u += 1.3) {
          const k = u / len, x = ax + (bx - ax) * k, z = az + (bz - az) * k;
          for (const s of [-0.65, 0.65]) {
            if (rng() < 0.25) continue; // broken paving
            const px = x - Math.sin(ry) * s * 0 + Math.sin(-ry) * 0 + (bz - az) / len * s, pz = z - (bx - ax) / len * s;
            const y = heightAt(px, pz);
            const n = new THREE.Vector3(heightAt(px - 0.5, pz) - heightAt(px + 0.5, pz), 1, heightAt(px, pz - 0.5) - heightAt(px, pz + 0.5)).normalize();
            const m = new THREE.Mesh(tile, inkMaterial({ color: cols[(rng() * 3) | 0], flat: true }));
            m.position.set(px, y + 0.02, pz);
            m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry + R(-0.1, 0.1)));
            m.receiveShadow = true; m.userData.static = true; this.scene.add(m);
          }
          acc += 1.3;
          if (acc > 14) { // waystone with a red cap
            acc = 0;
            const px = x + (bz - az) / len * 2.1, pz = z - (bx - ax) / len * 2.1, y = heightAt(px, pz) - 0.3;
            this.cyl(px, y, pz, 0.28, 0.36, 1.7, C.wall, 6);
            this.cone(px, y + 1.7, pz, 0.32, 0.45, C.red, 6);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ far skyline ring (no colliders)
  skyline() {
    const near = inkMaterial({ color: 0xd39a8c, flat: true }), far = inkMaterial({ color: 0xe6b9a8, flat: true });
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + R(-0.05, 0.05), d = R(230, 300), x = Math.cos(a) * d, z = Math.sin(a) * d;
      const w = R(20, 55), h = R(18, 60);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.7, w, h, 7), i % 3 ? far : near);
      m.position.set(x, h / 2 + 8, z); m.rotation.y = R(0, 3); m.userData.static = true; this.scene.add(m);
      if (i % 9 === 4) { // a distant spire / castle silhouette
        const s = new THREE.Mesh(new THREE.CylinderGeometry(2, 4, 40, 6), near); s.position.set(x, h + 28, z); s.userData.static = true; this.scene.add(s);
        const c = new THREE.Mesh(new THREE.ConeGeometry(5, 12, 6), near); c.position.set(x, h + 54, z); c.userData.static = true; this.scene.add(c);
      }
    }
  }

  // ------------------------------------------------------------------ vegetation: grass tufts (bendable) + agaves
  vegetation() {
    const clear = (x, z) => this.foot.every(([fx, fz, r]) => Math.hypot(x - fx, z - fz) > r) && Math.hypot(x + 8, z + 118) > 26 && Math.hypot(x + 44, z + 70) > 20 && Math.max(Math.abs(x), Math.abs(z)) < 132;
    // grass tuft: 7 thin blades
    const blades = [];
    for (let i = 0; i < 5; i++) {
      const g = new THREE.ConeGeometry(0.022, R(0.45, 0.8), 3); g.translate(0, 0.35, 0);
      g.rotateZ(R(-0.45, 0.45)); g.rotateX(R(-0.45, 0.45)); g.translate(R(-0.12, 0.12), 0, R(-0.12, 0.12));
      blades.push(g);
    }
    const tuft = mergeGeos(blades);
    const centers = [];
    for (let i = 0; i < 70; i++) { const x = R(-128, 128), z = R(-128, 128); if (clear(x, z)) centers.push([x, z]); }
    for (const r of this.road) for (const [x, z] of r) centers.push([x + R(-6, 6), z + R(-6, 6)]);
    const list = [];
    for (const [cx, cz] of centers) for (let k = 0; k < 12; k++) { const x = cx + R(-6, 6), z = cz + R(-6, 6); if (clear(x, z) && Math.hypot(x, z - 6) > 14) list.push([x, z, R(0.7, 1.4), R(0, 6)]); }
    const grass = new THREE.InstancedMesh(tuft, inkMaterial({ color: 0xd8c27a }), list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    list.forEach(([x, z, s, ry], i) => { m.compose(v.set(x, heightAt(x, z) - 0.05, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(s, s, s)); grass.setMatrixAt(i, m); });
    grass.castShadow = false; grass.layers.set(FX_LAYER); this.scene.add(grass); // no outline pass: thin blades would turn to black scribbles
    this.grass = { mesh: grass, list, bend: new Float32Array(list.length * 2) };
    // agaves / desert succulents in small clusters
    const leaves = [];
    for (let i = 0; i < 9; i++) { const g = new THREE.ConeGeometry(0.12, 1.1, 3); g.translate(0, 0.5, 0); g.rotateZ(0.6); g.rotateY((i / 9) * Math.PI * 2); leaves.push(g); }
    const agave = mergeGeos(leaves);
    const pos = [];
    for (let i = 0; i < 40; i++) { const x = R(-128, 128), z = R(-128, 128); if (!clear(x, z)) continue; for (let k = 0; k < 4; k++) pos.push([x + R(-3, 3), z + R(-3, 3), R(0.6, 1.3)]); }
    const ag = new THREE.InstancedMesh(agave, inkMaterial({ color: 0x6f8f6a, flat: true }), pos.length);
    pos.forEach(([x, z, s], i) => { m.compose(v.set(x, heightAt(x, z) - 0.1, z), q.setFromEuler(e.set(0, R(0, 6), 0)), sc.set(s, s, s)); ag.setMatrixAt(i, m); });
    ag.castShadow = true; this.scene.add(ag);
  }

  caches() {
    // a few extra caches tucked behind landmarks
    POIS.push({ id: 'cache-varrow', kind: 'cache', x: -104, z: -88 });
    POIS.push({ id: 'cache-arch', kind: 'cache', x: 76, z: 82 });
    const urn = new THREE.LatheGeometry([[0.01, 0], [0.32, 0.05], [0.42, 0.35], [0.3, 0.7], [0.18, 0.78], [0.22, 0.88]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
    for (const p of POIS) {
      if (p.kind !== 'cache') continue;
      const y = heightAt(p.x, p.z) - 0.05;
      const g = new THREE.Group(); g.position.set(p.x, y, p.z);
      const sp = this.glow(0, 1.2, 0, 0xffd27a, 1.6); this.scene.remove(sp); sp.position.set(0, 1.2, 0);
      const chest = hasProps() ? propMesh('chest') : null; // v5: CGTrader chest (no collider: it hides once looted)
      if (chest) { chest.scale.setScalar(1.15); chest.rotation.y = Math.atan2(-p.x, -p.z); g.add(chest, sp); }
      else {
        const body = new THREE.Mesh(urn, inkMaterial({ color: 0xc8643f, flat: true })); body.castShadow = true;
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 14), inkMaterial({ color: C.gold })); band.rotation.x = Math.PI / 2; band.position.y = 0.42;
        g.add(body, band, sp);
      }
      this.scene.add(g);
      p.obj = g; p.y = y;
      this.anim.push((t) => { if (!p.found) sp.material.opacity = 0.5 + Math.sin(t * 3 + p.x) * 0.35; });
    }
  }

  update(t) { for (const f of this.anim) f(t); }
}

function mergeGeos(list) {
  const geos = list.map((g) => g.toNonIndexed());
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of geos) { g.computeVertexNormals(); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
