import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { mulberry32 } from '../core/noise.js';
import { inkMaterial } from '../render/inkMaterial.js';
import { buildTerrain, heightAt } from './terrain.js';
import { hasProps, placeProp } from './props.js';

// Palette (sRGB hex). Kept small on purpose: comic-print feel.
export const PAL = {
  mesaA: 0xd9806f, mesaB: 0xeaa48a, mesaC: 0xc4655f, mesaTop: 0xf3c9a6,
  stem: 0xb8625e, cap: 0xf0b48e, capUnder: 0x9c4f55,
  stone: 0xf3dcc3, stoneDark: 0xd8b49c, wall: 0xf1d3b6, dome: 0x5fa8c4, roof: 0xd0705f,
  crate: 0xcf8a4c, rock: 0xa8716b, accent: 0x3a6fb0,
};

const rng = mulberry32(CONFIG.world.seed + 99);
const rand = (a, b) => a + (b - a) * rng();

/** Jitter shared vertices (no cracks), then split into flat facets. */
function faceted(geo, amount, keepY = false) {
  geo = geo.index ? geo : geo; // indexed geometry from three primitives
  const pos = geo.attributes.position;
  const map = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    if (!map.has(k)) map.set(k, [rand(-amount, amount), keepY ? 0 : rand(-amount, amount) * 0.5, rand(-amount, amount)]);
    const d = map.get(k);
    pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2]);
  }
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}

export class World {
  constructor(scene, physics) {
    this.scene = scene; this.physics = physics;
    this.spawn = new THREE.Vector3(0, heightAt(0, 6) + 1.2, 6);
    this.props = [];
    this.terrain = buildTerrain(scene, physics);
    this.buildMesas();
    this.buildMushrooms();
    this.buildRuins();
    this.buildWatchtower();
    this.buildTown();
    this.scatterRocks();
    if (hasProps()) this.scatterDesertProps();
    this.buildDynamicProps();
  }

  add(mesh, collider = 'hull') {
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.static = true;
    this.scene.add(mesh);
    if (!collider) return mesh;
    if (collider === 'hull') this.physics.addHullFromMesh(mesh);
    else if (collider === 'trimesh') this.physics.addTrimeshFromMesh(mesh);
    return mesh;
  }

  box(x, y, z, sx, sy, sz, color, rotY = 0, rotZ = 0, rotX = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), inkMaterial({ color }));
    m.position.set(x, y, z); m.rotation.set(rotX, rotY, rotZ);
    m.castShadow = m.receiveShadow = true; m.userData.static = true;
    this.scene.add(m);
    m.updateWorldMatrix(true, false);
    this.physics.addBox(m.position, { x: sx / 2, y: sy / 2, z: sz / 2 }, m.quaternion);
    return m;
  }

  buildMesas() {
    const spots = [[-85, -55, 22, 34], [92, 38, 26, 42], [-62, 92, 18, 28], [70, -98, 20, 46], [-120, 20, 16, 30], [20, 118, 24, 24]];
    const strata = [PAL.mesaC, PAL.mesaA, PAL.mesaB, PAL.mesaA];
    for (const [x, z, r, h] of spots) {
      const base = heightAt(x, z) - 4;
      let y = base, rr = r * 1.15;
      const layers = 4;
      for (let i = 0; i < layers; i++) {
        const lh = (h + 4) / layers * (i === 0 ? 1.3 : 0.9);
        const top = rr * rand(0.82, 0.95);
        const g = faceted(new THREE.CylinderGeometry(top, rr, lh, 11, 1), r * 0.06, true);
        const m = new THREE.Mesh(g, inkMaterial({ color: strata[i % strata.length], flat: true }));
        m.position.set(x, y + lh / 2, z); m.rotation.y = rand(0, 6);
        this.add(m);
        y += lh; rr = top * rand(0.97, 1.02);
      }
      // flat cap
      const cap = new THREE.Mesh(faceted(new THREE.CylinderGeometry(rr * 0.98, rr, 0.8, 11, 1), r * 0.04, true),
        inkMaterial({ color: PAL.mesaTop, flat: true }));
      cap.position.set(x, y + 0.4, z);
      this.add(cap);
      (this.mesaTops ??= []).push({ x, z, y: y + 0.8, r: rr * 0.98 });
    }
  }

  buildMushrooms() {
    const spots = [[-38, 18, 12], [-52, -12, 16], [28, 34, 10], [58, 12, 18], [-24, 58, 14], [44, 70, 11], [-70, 40, 9], [85, -40, 15]];
    for (const [x, z, h] of spots) {
      const g0 = heightAt(x, z) - 1;
      const sr = rand(1.4, 2.2);
      const stem = new THREE.Mesh(faceted(new THREE.CylinderGeometry(sr * 0.7, sr * 1.25, h, 8, 3), 0.35),
        inkMaterial({ color: PAL.stem, flat: true }));
      stem.position.set(x, g0 + h / 2, z); stem.rotation.z = rand(-0.06, 0.06);
      this.add(stem);
      const cr = rand(4, 6.5);
      const capGeo = new THREE.CylinderGeometry(cr * 0.85, cr, 2.2, 10, 1);
      const cap = new THREE.Mesh(faceted(capGeo, 0.45), inkMaterial({ color: PAL.cap, flat: true }));
      cap.position.set(x, g0 + h + 0.8, z); cap.rotation.set(rand(-0.08, 0.08), rand(0, 6), rand(-0.08, 0.08));
      this.add(cap);
      const under = new THREE.Mesh(faceted(new THREE.CylinderGeometry(cr * 0.96, sr, 1.4, 10, 1), 0.3),
        inkMaterial({ color: PAL.capUnder, flat: true }));
      under.position.set(x, g0 + h - 0.9, z);
      this.add(under);
    }
  }

  buildRuins() {
    const S = PAL.stone, D = PAL.stoneDark;
    // Step-height test row: 0.2 / 0.35 (auto-step) and 0.55 / 0.8 (needs a jump)
    [0.2, 0.35, 0.55, 0.8].forEach((h, i) => this.box(-14 + i * 3.2, h / 2, -18, 2.6, h, 2.6, i < 2 ? S : D));

    // Staircase to a platform (0.3 m risers)
    const px = -12, pz = -34;
    for (let i = 0; i < 8; i++) this.box(px, 0.15 + i * 0.3 - (i * 0.3) / 2, pz + 6 - i * 0.6, 3, 0.3 + i * 0.3, 0.6, S);
    this.box(px, 1.2, pz, 5, 2.4, 5, D);
    if (hasProps()) placeProp(this.scene, this.physics, 'ruin_section', px - 1.6, pz - 1.6, { y: 2.4, s: 1.1, ry: 0.6 });
    else this.box(px - 2.2, 3.2, pz - 2.2, 0.8, 1.6, 0.8, S); // broken column on the platform

    // Ramps of increasing steepness: 18 / 32 / 44 deg (climbable) and 56 deg (slides)
    [18, 32, 44, 56].forEach((deg, i) => {
      const a = THREE.MathUtils.degToRad(deg), L = 7;
      const x = 2 + i * 5, z = -38;
      this.box(x, Math.sin(a) * L / 2 - 0.2, z, 3, 0.4, L, i === 3 ? PAL.mesaA : S, 0, 0, a); // rises toward -z
      this.box(x, Math.sin(a) * L - 0.2 + 0.0, z - Math.cos(a) * L / 2 - 1, 3, 0.4, 2, D); // landing
    });
    // Landing supports
    [18, 32, 44, 56].forEach((deg, i) => {
      const a = THREE.MathUtils.degToRad(deg), L = 7, hh = Math.sin(a) * L - 0.4;
      this.box(2 + i * 5, hh / 2, -38 - Math.cos(a) * L / 2 - 1, 2.6, hh, 1.6, D);
    });

    if (hasProps()) this.buildRuinProps();
    else {
      // Colonnade of arches (fallback blocks when props.glb is missing)
      for (let i = 0; i < 4; i++) {
        const x = -14 + i * 6, z = -52;
        this.box(x - 1.8, 2.5, z, 1, 5, 1, S);
        this.box(x + 1.8, 2.5, z, 1, 5, 1, S);
        if (i !== 2) this.box(x, 5.4, z, 5, 0.8, 1.2, D);
      }
      this.box(-2, 0.4, -49, 5, 0.8, 1.2, D, 0.5, 0.05);
      for (const [x, z, h] of [[18, -50, 3], [22, -46, 1.5], [-20, -40, 2.2], [-22, -28, 4]]) this.box(x, h / 2, z, 1, h, 1, S, rand(0, 3));
    }
    // Low walls to vault / walk along
    this.box(10, 0.6, -26, 8, 1.2, 0.8, S, 0.2);
    this.box(-4, 0.9, -60, 14, 1.8, 0.9, D);
  }

  /** v5: the CGTrader ruins kit replaces the placeholder blocks (colonnade, lintel, broken columns). */
  buildRuinProps() {
    const P = (n, x, z, o) => placeProp(this.scene, this.physics, n, x, z, o);
    const r = mulberry32(CONFIG.world.seed + 501);
    // colonnade: two ruined column-and-lintel runs, standing pillars between, one gap
    P('column', -14, -52, { s: 1.2, col: 'trimesh' });
    P('ruin_pillar_flat', -8 - 1.8, -52, { s: 1.25 }); P('ruin_pillar_flat', -8 + 1.8, -52, { s: 1.25, ry: 1.6 });
    P('ruin_pillar_deco', -2 - 1.8, -52, { s: 0.9 }); P('ruin_section', -2 + 1.8, -52, { s: 1.2, ry: 0.4 });
    P('column', 4, -52, { s: 1.2, ry: Math.PI, col: 'trimesh' });
    // fallen lintel / capital rubble
    P('ruin_cover', -1, -48.5, { s: 0.7, ry: 0.5, col: 'trimesh' });
    P('ruin_capitel', -12, -56.5, { s: 1.3, ry: 2.2 });
    // the gate arch on the path from the ruins toward the camp, torches either side
    P('arch', -5, -44, { s: 1.0, col: 'trimesh' });
    for (const sx of [-1, 1]) P('torch', -5 + sx * 3.6, -42.6, { s: 1.2, col: null });
    // broken columns
    P('ruin_pillar_deco', 18, -50, { s: 0.6, ry: r() * 6 });
    P('ruin_section', 22, -46, { s: 1.25, ry: r() * 6 });
    P('ruin_base', -20, -40, { s: 1.4 }); P('ruin_section', -20, -40, { dy: 1.1, s: 1.1, ry: r() * 6 });
    P('ruin_pillar_flat', -22, -28, { s: 1.0, ry: r() * 6 });
    P('ruin_base', 22, -58, { s: 1.6, ry: 0.3 });
    P('ruin_pillar_deco', -18, -57, { s: 0.85, ry: 0.9 });
    // ruin clutter: pots, a skull, a dead tree
    for (const [x, z] of [[-9, -49], [-8.4, -49.6], [8, -48], [-16, -44]]) P('pot', x, z, { s: 0.8 + r() * 0.4, ry: r() * 6, col: null });
    P('skull', 3, -60, { s: 0.9, ry: 2.5, col: null });
    P('tree_dead', 19, -64, { s: 1.1, ry: 1.2 });
  }

  /** v5: desert dressing (rock clusters, dead trees, skulls, pots) away from roads, arenas and the test course. */
  scatterDesertProps() {
    const r = mulberry32(CONFIG.world.seed + 777), R = (a, b) => a + (b - a) * r();
    const clear = (x, z) => !(Math.hypot(x, z) < 20 || Math.hypot(x, z + 34) < 30 || Math.hypot(x + 8, z + 118) < 34
      || Math.hypot(x + 44, z + 70) < 30 || Math.hypot(x + 30, z + 72) < 26 || Math.hypot(x - 34, z + 68) < 22
      || Math.hypot(x + 8, z + 89) < 20 || Math.hypot(x + 26, z - 96) < 16 || Math.hypot(x - 14, z + 80) < 12
      || (Math.abs(x) < 14 && z < 10 && z > -100) || (x > 30 && x < 70 && Math.abs(z + 20) < 8));
    const put = (name, n, s0, s1, col) => {
      for (let i = 0, t = 0; i < n && t < 400; t++) {
        const x = R(-130, 130), z = R(-130, 130);
        if (!clear(x, z)) continue;
        placeProp(this.scene, this.physics, name, x, z, { s: R(s0, s1), ry: R(0, 6.28), dy: -0.1, col }); i++;
      }
    };
    put('rock_cluster', 16, 0.8, 2.2, 'hull');
    put('tree_dead', 12, 0.8, 1.4, 'hull');
    put('skull', 10, 0.8, 1.6, null);
    put('pot', 6, 0.8, 1.2, null);
  }

  buildWatchtower() {
    // Long 20 deg ramp up to a 14 m platform: walk off it to test fall damage.
    const H = 14, a = THREE.MathUtils.degToRad(20);
    const run = H / Math.tan(a), L = H / Math.sin(a);
    const topX = 64, z = -20;
    const cx = topX - 3 - run / 2;
    this.box(cx, H / 2 - 0.25, z, L, 0.5, 3.2, PAL.stone, 0, a, 0);
    this.box(topX, H - 0.25, z, 6, 0.5, 6, PAL.stoneDark);
    this.box(topX, (H - 0.5) / 2, z, 3, H - 0.5, 3, PAL.mesaA);
    // ramp support pillars
    for (let i = 1; i < 4; i++) {
      const x = topX - 3 - run * (i / 4), h = H * (1 - i / 4) - 0.6;
      this.box(x, h / 2, z, 0.9, h, 0.9, PAL.stoneDark);
    }
    // flag
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5, 6), inkMaterial({ color: 0x3a2a2a }));
    pole.position.set(topX + 2.4, H + 2.5, z + 2.4); this.scene.add(pole); pole.castShadow = true;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.1), inkMaterial({ color: PAL.dome }));
    flag.material.side = THREE.DoubleSide;
    flag.position.set(topX + 3.4, H + 4.3, z + 2.4); this.scene.add(flag); flag.castShadow = true;
    this.flag = flag;
  }

  buildTown() {
    const cx = -8, cz = -118, base = 3.5, R = 22;
    const segs = 18;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      // gate facing +z (toward spawn)
      const da = Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2));
      if (Math.abs(da) < 0.2) continue;
      const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      const len = 2 * Math.PI * R / segs + 0.4;
      this.box(x, base + 2, z, len, 8, 1.4, PAL.wall, -a + Math.PI / 2);
      for (let k = -1; k <= 1; k++) {
        const ox = Math.cos(-a + Math.PI / 2) * k * 2.4, oz = -Math.sin(-a + Math.PI / 2) * k * 2.4;
        this.box(x + ox, base + 6.5, z + oz, 1.2, 1, 1.5, PAL.wall, -a + Math.PI / 2);
      }
    }
    // gate towers
    for (const s of [-1, 1]) {
      const a = Math.PI / 2 + s * 0.28;
      const t = new THREE.Mesh(faceted(new THREE.CylinderGeometry(2.2, 2.6, 11, 10), 0.1), inkMaterial({ color: PAL.wall, flat: true }));
      t.position.set(cx + Math.cos(a) * R, base + 5.5, cz + Math.sin(a) * R); this.add(t);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3, 3.5, 10), inkMaterial({ color: PAL.roof, flat: true }));
      roof.position.set(t.position.x, base + 12.7, t.position.z); this.add(roof);
    }
    // houses with domes
    const houses = [[-6, -8, 7, 5, 6], [8, -2, 6, 7, 5], [-12, 6, 5, 4, 5], [6, 10, 6, 5, 4], [0, -16, 6, 9, 6], [-14, -6, 4, 6, 4], [14, -10, 5, 4, 5]];
    for (const [hx, hz, w, h, d] of houses) {
      const x = cx + hx, z = cz + hz;
      this.box(x, base + h / 2, z, w, h, d, PAL.wall, rand(-0.2, 0.2));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) * 0.45, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
        inkMaterial({ color: rng() < 0.5 ? PAL.dome : PAL.roof }));
      dome.position.set(x, base + h, z); this.add(dome);
    }
    // central spire
    const sp = new THREE.Mesh(faceted(new THREE.CylinderGeometry(1.2, 2.4, 26, 8), 0.1), inkMaterial({ color: PAL.wall, flat: true }));
    sp.position.set(cx + 2, base + 13, cz - 4); this.add(sp);
    // lamp room on top of the spire (the lamp itself is a story set-piece)
    const top = base + 26, sx = cx + 2, sz = cz - 4;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 1.6, 0.6, 10), inkMaterial({ color: PAL.stoneDark, flat: true }));
    deck.position.set(sx, top + 0.3, sz); this.add(deck);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 2.6, 6), inkMaterial({ color: PAL.wall }));
      post.position.set(sx + Math.cos(a) * 1.9, top + 1.9, sz + Math.sin(a) * 1.9); this.add(post, null);
    }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), inkMaterial({ color: PAL.dome }));
    dome.position.set(sx, top + 3.2, sz); this.add(dome);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.2, 8), inkMaterial({ color: PAL.roof }));
    tip.position.set(sx, top + 6.9, sz); this.add(tip);
  }

  scatterRocks() {
    for (let i = 0; i < 45; i++) {
      const x = rand(-135, 135), z = rand(-135, 135);
      if (Math.hypot(x, z) < 18 || Math.hypot(x, z + 34) < 28 || Math.hypot(x + 8, z + 118) < 32 || Math.hypot(x + 44, z + 70) < 27) continue;
      const s = rand(0.6, 2.6);
      const g = faceted(new THREE.DodecahedronGeometry(1, 0), 0.25);
      const m = new THREE.Mesh(g, inkMaterial({ color: rng() < 0.5 ? PAL.rock : PAL.mesaC, flat: true }));
      m.scale.set(s * rand(0.8, 1.5), s * rand(0.5, 0.9), s * rand(0.8, 1.4));
      m.position.set(x, heightAt(x, z) + s * 0.2, z); m.rotation.set(rand(0, 1), rand(0, 6), rand(0, 1));
      this.add(m);
    }
  }

  buildDynamicProps() {
    const crateMat = inkMaterial({ color: PAL.crate, flat: true, space: 'object', hatchScale: 0.7 });
    const bandMat = inkMaterial({ color: 0x7b4a35, space: 'object', hatchScale: 0.7 });
    const mkCrate = (x, y, z, s) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
      // a darker band so crates read as crates
      const band = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.18, s * 1.02), bandMat);
      m.add(band);
      m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; band.castShadow = true;
      this.scene.add(m);
      this.physics.addDynamic(m, 'box', { hx: s / 2, hy: s / 2, hz: s / 2, density: 120 });
    };
    // a little pyramid of crates near spawn
    const cx = 7, cz = -4;
    for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) mkCrate(cx + i * 1.05 + row * 0.52, 0.5 + row * 1.0, cz, 1);
    mkCrate(-6, 0.4, -3, 0.8); mkCrate(-7.2, 0.4, -2.2, 0.8);
    // round boulders you can shove down the ramps
    const rockMat = inkMaterial({ color: PAL.rock, flat: true, space: 'object', hatchScale: 0.7 });
    for (const [x, z, r] of [[-3, -8, 0.6], [3, -12, 0.8], [12, -30, 0.7], [-8, -24, 0.5]]) {
      const m = new THREE.Mesh(faceted(new THREE.IcosahedronGeometry(r, 1), r * 0.08), rockMat);
      m.position.set(x, r + 0.1, z); m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      this.physics.addDynamic(m, 'ball', { r, density: 250, friction: 0.9 });
    }
  }

  update(t) {
    if (this.flag) this.flag.rotation.y = Math.sin(t * 2.3) * 0.25;
  }
}
