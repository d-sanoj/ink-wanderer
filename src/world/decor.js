import * as THREE from 'three';
import { hasProps, placeProp } from './props.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { inkMaterial } from '../render/inkMaterial.js';
import { mulberry32 } from '../core/noise.js';
import { heightAt } from './terrain.js';
import { FX_LAYER } from './setpieces.js';

// Ink-style world dressing: dry shrubs (instanced), banners, a pilgrim camp near the town,
// extra Sefra rooftops/awnings/gate arch, birds, blowing sand and footprints.
const rng = mulberry32(4242);
const R = (a, b) => a + (b - a) * rng();
export const CAMP = new THREE.Vector3(14, 0, -80);

function shrubGeometry() {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const h = R(0.5, 1.2);
    const g = new THREE.CylinderGeometry(0.015, 0.035, h, 4); g.translate(0, h / 2, 0);
    g.rotateZ(R(-0.9, 0.9)); g.rotateY(R(0, Math.PI * 2));
    parts.push(g);
    const t = new THREE.CylinderGeometry(0.01, 0.02, h * 0.5, 3); t.translate(0, h * 0.25, 0);
    t.rotateZ(R(-1.2, 1.2)); t.translate(0, h * 0.5, 0); t.rotateY(R(0, Math.PI * 2)); parts.push(t);
  }
  return mergeGeometries(parts.map((p) => p.toNonIndexed()));
}

export class Decor {
  constructor(world) {
    this.world = world; this.scene = world.scene;
    this.banners = []; this.birds = [];
    this.buildShrubs();
    this.buildBanners();
    this.buildCamp();
    this.buildTownExtras();
    this.buildBirds();
    this.buildSand();
    this.buildFootprints();
  }

  buildShrubs() {
    const geo = shrubGeometry();
    const n = 140;
    const mesh = new THREE.InstancedMesh(geo, inkMaterial({ color: 0x7a4b3a }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let k = 0;
    while (k < n) {
      const x = R(-135, 135), z = R(-135, 135);
      if (Math.hypot(x, z) < 8 || Math.hypot(x + 8, z + 118) < 26) continue;
      const s = R(0.6, 1.5);
      m.compose(new THREE.Vector3(x, heightAt(x, z) - 0.05, z), q.setFromEuler(new THREE.Euler(0, R(0, 6), 0)), sc.set(s, s * R(0.7, 1.2), s));
      mesh.setMatrixAt(k++, m);
    }
    mesh.castShadow = true; mesh.receiveShadow = false;
    this.scene.add(mesh);
  }

  banner(x, z, h, color, y0 = null) {
    const y = y0 ?? heightAt(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, h, 6), inkMaterial({ color: 0x3a2a2a }));
    pole.position.set(x, y + h / 2, z); pole.castShadow = true; this.scene.add(pole);
    const clothGeo = new THREE.PlaneGeometry(0.9, 2.4, 1, 6); clothGeo.translate(0.45, -1.2, 0);
    const mat = inkMaterial({ color }); mat.side = THREE.DoubleSide;
    const cloth = new THREE.Mesh(clothGeo, mat);
    cloth.position.set(x, y + h - 0.2, z); cloth.castShadow = true; this.scene.add(cloth);
    const base = clothGeo.attributes.position.array.slice();
    this.banners.push({ cloth, base, phase: R(0, 6) });
  }

  buildBanners() {
    for (const [x, z, c] of [[-17, -46, 0xe0405a], [5, -46, 0x3a6fb0], [-2, -22, 0xe0405a], [20, -58, 0xf2c14e]]) this.banner(x, z, 5.5, c);
    // on Sefra's gate towers
    for (const s of [-1, 1]) this.banner(-8 + s * 6.1, -94.2, 4, 0xe0405a, 3.5 + 11);
  }

  buildCamp() {
    const c = CAMP; const w = this.world;
    const tentCols = [0xf2e3c8, 0xe0405a, 0x3a6fb0, 0xf2c14e];
    [[0, 0, 0.3], [6, -3, 1.6], [-5, -4, -0.6], [3, 6, 2.4]].forEach(([dx, dz, ry], i) => {
      const x = c.x + dx, z = c.z + dz, y = heightAt(x, z);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(2.4, 2.8, 4, 1, true), inkMaterial({ color: tentCols[i] }));
      tent.material.side = THREE.DoubleSide;
      tent.position.set(x, y + 1.35, z); tent.rotation.y = ry; tent.castShadow = tent.receiveShadow = true;
      this.scene.add(tent);
      w.physics.addCylinder(new THREE.Vector3(x, y + 1.2, z), 1.2, 1.6);
      const flap = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.6), inkMaterial({ color: 0x3b2530 }));
      flap.position.set(x + Math.sin(ry) * 1.25, y + 0.8, z + Math.cos(ry) * 1.25); flap.rotation.y = ry; this.scene.add(flap);
    });
    // campfire: stones ring + logs + flame
    const fy = heightAt(c.x, c.z + 2);
    if (hasProps()) {   // v5: CGTrader campfire (stone ring + logs) and two torches
      placeProp(this.scene, null, 'bonfire', c.x, c.z + 2, { s: 0.85, col: null });
      for (const [dx, dz] of [[-6.5, 3], [7, -6]]) placeProp(this.scene, null, 'torch', c.x + dx, c.z + dz, { s: 1.2, col: null });
    } else for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), inkMaterial({ color: 0x8c6a62 }));
      st.position.set(c.x + Math.cos(a) * 0.8, fy + 0.1, c.z + 2 + Math.sin(a) * 0.8); this.scene.add(st);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 6), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
    flame.position.set(c.x, fy + 0.5, c.z + 2); this.scene.add(flame); this.flame = flame;
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 6), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
    inner.position.set(c.x, fy + 0.35, c.z + 2); this.scene.add(inner);
    // crates, water jars, a cart
    for (const [dx, dz] of [[-2, 3], [-2.6, 3.8], [8, 1]]) w.box(c.x + dx, heightAt(c.x + dx, c.z + dz) + 0.4, c.z + dz, 0.8, 0.8, 0.8, 0xcf8a4c, R(0, 1));
    for (const [dx, dz] of [[2, -1], [2.5, -1.6], [1.6, -1.8]]) {
      const jar = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), inkMaterial({ color: 0x5fa8c4 }));
      jar.scale.y = 1.3; jar.position.set(c.x + dx, heightAt(c.x + dx, c.z + dz) + 0.4, c.z + dz); jar.castShadow = true; this.scene.add(jar);
    }
    this.banner(c.x - 1, c.z - 7, 6, 0xf2c14e);
  }

  buildTownExtras() {
    const w = this.world, cx = -8, cz = -118, base = 3.5;
    // gate arch between the two gate towers
    w.box(cx, base + 9.4, cz + 21.3, 9.5, 1.4, 1.6, 0xd8b49c);
    w.box(cx, base + 10.6, cz + 21.3, 6, 1.0, 1.2, 0xf1d3b6);
    // sand drifts against the closed inner doors and walls
    for (const [dx, dz, s] of [[0, 19.5, 3], [-12, 15, 4], [13, 14, 3.5], [-17, -4, 4]]) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), inkMaterial({ color: 0xf6c4a0 }));
      d.scale.y = 0.35; d.position.set(cx + dx, base - 0.2, cz + dz); d.receiveShadow = true; this.scene.add(d);
    }
    // rooftops: parapets and striped awnings on the houses
    const houses = [[-6, -8, 7, 5, 6], [8, -2, 6, 7, 5], [-12, 6, 5, 4, 5], [6, 10, 6, 5, 4], [0, -16, 6, 9, 6], [-14, -6, 4, 6, 4], [14, -10, 5, 4, 5]];
    for (const [hx, hz, wd, h, d] of houses) {
      const x = cx + hx, z = cz + hz;
      const aw = new THREE.Mesh(new THREE.BoxGeometry(wd * 0.7, 0.08, 1.4), inkMaterial({ color: rng() < 0.5 ? 0xe0405a : 0x3a6fb0 }));
      aw.position.set(x, base + h * 0.45, z + d / 2 + 0.6); aw.rotation.x = 0.35; aw.castShadow = true; this.scene.add(aw);
      const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.8), inkMaterial({ color: 0x2f1d24 }));
      door.position.set(x, base + 0.9, z + d / 2 + 0.02); this.scene.add(door);
    }
    // two more houses with flat roofs and parapets, and a few chimneys (no smoke...)
    for (const [hx, hz, wd, h, d] of [[-2, 6, 5, 6, 5], [12, 4, 4, 5, 6], [-18, 2, 4, 5, 4]]) {
      w.box(cx + hx, base + h / 2, cz + hz, wd, h, d, 0xf1d3b6, R(-0.2, 0.2));
      w.box(cx + hx, base + h + 0.3, cz + hz, wd + 0.2, 0.6, d + 0.2, 0xd8b49c);
      w.box(cx + hx + wd * 0.3, base + h + 1.0, cz + hz - d * 0.2, 0.6, 1.6, 0.6, 0xc4655f);
    }
  }

  buildBirds() {
    const mat = new THREE.MeshBasicMaterial({ color: 0x2a1820, side: THREE.DoubleSide });
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.15, 0.9, 0.15, 0, 0, 0, -0.2], 3));
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      const l = new THREE.Mesh(wing, mat), r = new THREE.Mesh(wing, mat); r.scale.x = -1;
      g.add(l, r); g.scale.setScalar(R(0.9, 1.4)); this.scene.add(g);
      this.birds.push({ g, l, r, c: new THREE.Vector3(R(-60, 60), R(35, 60), R(-110, 30)), rad: R(14, 30), sp: R(0.15, 0.3) * (rng() < 0.5 ? 1 : -1), ph: R(0, 6) });
    }
  }

  buildSand() {
    const n = 500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = R(-30, 30); pos[i * 3 + 1] = R(0, 4); pos[i * 3 + 2] = R(-30, 30); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sand = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff0dc, size: 0.06, transparent: true, opacity: 0.8, depthWrite: false }));
    this.sand.layers.set(FX_LAYER); this.sand.frustumCulled = false;
    this.scene.add(this.sand);
    this.sandOrigin = new THREE.Vector3();
  }

  buildFootprints() {
    const n = 90;
    const geo = new THREE.CircleGeometry(0.12, 8); geo.scale(1, 1.8, 1); geo.rotateX(-Math.PI / 2);
    this.prints = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xa8605a, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), n);
    this.prints.layers.set(FX_LAYER); this.prints.frustumCulled = false; this.prints.count = 0;
    this.scene.add(this.prints);
    this.printIdx = 0; this.lastPrint = new THREE.Vector3(1e9, 0, 0); this.printSide = 1;
  }

  /** Called every frame with the player's feet, facing and whether they are on sand. */
  update(dt, time, feet, facing, groundedOnSand, camera) {
    for (const b of this.banners) {
      const p = b.cloth.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = b.base[i * 3], y = b.base[i * 3 + 1];
        p.setZ(i, Math.sin(time * 3 + b.phase + x * 3 - y * 1.5) * 0.12 * (x / 0.9));
      }
      p.needsUpdate = true; b.cloth.geometry.computeVertexNormals();
    }
    if (this.flame) { const f = 1 + Math.sin(time * 17) * 0.12 + Math.sin(time * 9) * 0.08; this.flame.scale.set(1, f, 1); }
    for (const b of this.birds) {
      const a = time * b.sp + b.ph;
      b.g.position.set(b.c.x + Math.cos(a) * b.rad, b.c.y + Math.sin(a * 2) * 2, b.c.z + Math.sin(a) * b.rad);
      b.g.rotation.y = -a + (b.sp > 0 ? 0 : Math.PI);
      const f = Math.sin(time * 8 + b.ph) * 0.6; b.l.rotation.z = f; b.r.rotation.z = -f;
    }
    // blowing sand follows the camera; wind toward +x/+z
    const sp = this.sand.geometry.attributes.position;
    this.sand.position.set(Math.floor(camera.position.x / 60) * 60, 0, Math.floor(camera.position.z / 60) * 60);
    for (let i = 0; i < sp.count; i++) {
      let x = sp.getX(i) + dt * 6.5, z = sp.getZ(i) + dt * 3.0, y = sp.getY(i) + Math.sin(time * 2 + i) * dt * 0.3;
      const wx = this.sand.position.x + x, wz = this.sand.position.z + z;
      if (x > 60) x -= 120; if (z > 60) z -= 120;
      const lx = camera.position.x - this.sand.position.x, lz = camera.position.z - this.sand.position.z;
      if (x - lx > 30) x -= 60; if (z - lz > 30) z -= 60;
      if (x - lx < -30) x += 60; if (z - lz < -30) z += 60;
      const gy = heightAt(this.sand.position.x + x, this.sand.position.z + z);
      if (y < gy + 0.05 || y > gy + 3.5) y = gy + 0.1 + Math.random() * 2.5;
      sp.setXYZ(i, x, y, z); void wx; void wz;
    }
    sp.needsUpdate = true;
    // footprints
    if (groundedOnSand && feet.distanceTo(this.lastPrint) > 0.62) {
      this.lastPrint.copy(feet);
      this.printSide *= -1;
      const side = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing)).multiplyScalar(0.14 * this.printSide);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(feet.x + side.x, heightAt(feet.x, feet.z) + 0.03, feet.z + side.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, facing, 0)), new THREE.Vector3(1, 1, 1));
      this.prints.setMatrixAt(this.printIdx, m);
      this.printIdx = (this.printIdx + 1) % 90;
      this.prints.count = Math.min(90, this.prints.count + 1);
      this.prints.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * Performance: merge static ink meshes that share a material into one draw call each.
 * Only top-level meshes flagged userData.static are merged (colliders were built already).
 */
export function mergeStatics(scene) {
  const groups = new Map();
  for (const o of [...scene.children]) {
    if (!o.isMesh || !o.userData.static || o.isInstancedMesh) continue;
    const key = o.material.uuid + (o.castShadow ? 's' : '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  let before = 0, after = 0;
  for (const list of groups.values()) {
    before += list.length;
    if (list.length < 2) { after++; continue; }
    const geos = list.map((m) => {
      m.updateMatrixWorld(true);
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.applyMatrix4(m.matrixWorld);
      return g;
    });
    const merged = new THREE.Mesh(mergeGeometries(geos), list[0].material);
    merged.castShadow = list[0].castShadow; merged.receiveShadow = true;
    for (const m of list) scene.remove(m);
    scene.add(merged); after++;
  }
  return { before, after };
}
