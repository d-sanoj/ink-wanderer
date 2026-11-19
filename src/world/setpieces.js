import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from './terrain.js';
import { PAL } from './world.js';

// Story set-pieces: the crashed glider + smoke, the carved height wall, the spire lantern.
/** Layer for effects that should not get depth/normal outlines (they carry their own ink). */
export const FX_LAYER = 1;

export const SPOTS = {
  wreck: new THREE.Vector3(-5.5, 0, 12),
  wake: new THREE.Vector3(-2.2, 0, 9.2),     // where Wren lies at the start
  mural: new THREE.Vector3(15, 0, -55),      // carved height wall; carved face looks toward -x (sunlit)
  muralStand: new THREE.Vector3(11.8, 0, -55),
  gate: new THREE.Vector3(-8, 3.5, -96),
  gateStand: new THREE.Vector3(-8, 0, -93),
  lantern: new THREE.Vector3(-6, 31.3, -122),   // lamp core inside the spire's lamp room
};

export function buildSetpieces(world) {
  const { scene, physics } = world;
  const out = {};

  // ---- crashed glider ----
  const w = SPOTS.wreck; const gy = heightAt(w.x, w.z);
  const glider = new THREE.Group(); glider.position.set(w.x, gy, w.z); glider.rotation.y = 0.6;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 4.2), inkMaterial({ color: 0xe9e0d0 }));
  hull.position.set(0, 0.25, 0); hull.rotation.set(0.18, 0, 0.22);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 6), inkMaterial({ color: PAL.accent }));
  nose.rotation.x = Math.PI / 2 + 0.3; nose.position.set(0, -0.05, 2.6);
  const wingL = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.08, 1.3), inkMaterial({ color: 0xf2ead8 }));
  wingL.position.set(-2.9, 0.55, -0.2); wingL.rotation.set(0.05, 0.1, 0.3);
  const wingR = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.08, 1.3), inkMaterial({ color: 0xf2ead8 }));
  wingR.position.set(2.6, 0.05, 0.7); wingR.rotation.set(-0.2, 0.7, -0.15); // snapped wing
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.3, -1.6, 0, 2.4, -1.2, 0.2, 0.3, 0.6], 3));
  sailGeo.computeVertexNormals();
  const sailMat = inkMaterial({ color: 0xe0405a }); sailMat.side = THREE.DoubleSide;
  const sail = new THREE.Mesh(sailGeo, sailMat); sail.rotation.z = -0.5;
  for (const m of [hull, nose, wingL, wingR, sail]) { m.castShadow = m.receiveShadow = true; glider.add(m); }
  scene.add(glider);
  glider.updateMatrixWorld(true);
  for (const m of [hull, wingL]) physics.addHullFromMesh(m);
  // furrow the glider dug in the sand + scattered planks
  for (let i = 0; i < 5; i++) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.25), inkMaterial({ color: 0x9b6a4a }));
    p.position.set(w.x + 3 + i * 1.3, heightAt(w.x + 3 + i * 1.3, w.z + 2 + i * 0.6) + 0.05, w.z + 2 + i * 0.6);
    p.rotation.y = i * 1.7; p.castShadow = true; scene.add(p);
  }
  // smoke column: hand-drawn puff sprites (FX layer: no outline pass, ink is in the texture)
  const puffTex = new THREE.CanvasTexture(drawPuff()); puffTex.colorSpace = THREE.SRGBColorSpace;
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, alphaTest: 0.02 }));
    m.layers.set(FX_LAYER); m.material.rotation = Math.random() * 6;
    scene.add(m);
    puffs.push({ m, t: i / 14, jx: Math.random() - 0.5, jz: Math.random() - 0.5, s: 0.7 + Math.random() * 0.6 });
  }
  out.smoke = { puffs, origin: new THREE.Vector3(w.x + 0.3, gy + 0.8, w.z + 0.6), on: true };

  // ---- the height wall ----
  const mw = SPOTS.mural; const my = heightAt(mw.x, mw.z);
  world.box(mw.x + 0.4, my + 2.0, mw.z, 0.8, 4.4, 7, PAL.stone);
  world.box(mw.x - 0.2, my + 1.2, mw.z + 3.9, 1.6, 2.6, 1, PAL.stoneDark, 0.2);
  const tex = new THREE.CanvasTexture(drawMural());
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mural = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.8), inkMaterial({ color: 0xffffff, map: tex }));
  mural.position.set(mw.x - 0.01, my + 2.1, mw.z); mural.rotation.y = -Math.PI / 2; mural.receiveShadow = true;
  scene.add(mural);
  out.mural = mural;

  // ---- one lamp still burning in the spire's lamp room ----
  const L = SPOTS.lantern;
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffd36a }));
  core.position.copy(L); scene.add(core);
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, 1.4, 6, 1, true),
    inkMaterial({ color: 0x3a2a2a, space: 'object' }));
  cage.material.side = THREE.DoubleSide; cage.position.copy(L).add(new THREE.Vector3(0, -0.2, 0)); scene.add(cage);
  const glowTex = new THREE.CanvasTexture(drawGlow()); glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.layers.set(FX_LAYER); glow.position.copy(L); glow.scale.setScalar(9); scene.add(glow);
  const light = new THREE.PointLight(0xffb050, 0, 28, 1.4); light.position.copy(L); scene.add(light);
  out.lantern = { core, glow, light, level: 0 };
  return out;
}

export function updateSetpieces(sp, dt, time, camera) {
  if (sp.smoke.on) {
    for (const p of sp.smoke.puffs) {
      p.t = (p.t + dt * 0.11) % 1;
      const k = p.t;
      const spread = 0.4 + k * 2.2;
      p.m.position.copy(sp.smoke.origin).add(new THREE.Vector3(
        k * k * 9 + p.jx * spread + Math.sin(time * 0.7 + k * 9) * 0.3, k * 13, -k * k * 4 + p.jz * spread));
      p.m.scale.setScalar((1.2 + k * 4.5) * p.s);
      p.m.material.opacity = k < 0.1 ? k / 0.1 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
    }
  }
  const l = sp.lantern, flick = 1 + Math.sin(time * 7.3) * 0.04 + Math.sin(time * 13.1) * 0.03;
  l.glow.material.opacity = (0.25 + l.level * 0.75) * flick;
  l.glow.scale.setScalar((5 + l.level * 6) * flick);
  l.light.intensity = l.level * 60 * flick;
}

// Child-drawn height marks: a canvas "carving" in ink on pale stone.
function drawMural() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 608;
  const g = c.getContext('2d');
  g.fillStyle = '#f3dcc3'; g.fillRect(0, 0, c.width, c.height);
  // weathering blotches
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(160,110,90,${Math.random() * 0.08})`;
    g.beginPath(); g.arc(Math.random() * 1024, Math.random() * 608, 6 + Math.random() * 40, 0, 7); g.fill();
  }
  const ink = '#2a1820';
  const wob = (x, y) => [x + (Math.random() - 0.5) * 3, y + (Math.random() - 0.5) * 3];
  const line = (pts, w = 5, col = ink) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath();
    pts.forEach(([x, y], i) => { const [a, b] = wob(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke();
  };
  // height ruler on the left: notches climbing year after year, then one lower
  const base = 560, x0 = 150;
  line([[x0, base], [x0, 70]], 4);
  const marks = [470, 432, 398, 360, 330, 296, 268, 240, 313];
  marks.forEach((y, i) => {
    const last = i === marks.length - 1;
    line([[x0 - 30, y], [x0 + 40, y]], last ? 6 : 4, last ? '#b8323f' : ink);
    g.fillStyle = last ? '#b8323f' : ink; g.font = '26px Georgia';
    g.fillText(`I. ${i + 6}`, last ? x0 - 110 : x0 + 50, y + 8);
  });
  // a tall stick figure and a small one holding hands, and a moth above
  const fig = (cx, top, h) => {
    const head = h * 0.14;
    g.strokeStyle = ink; g.lineWidth = 5; g.beginPath(); g.arc(cx, top + head, head, 0, 7); g.stroke();
    line([[cx, top + head * 2], [cx, top + h * 0.65]]);
    line([[cx, top + h * 0.65], [cx - h * 0.15, top + h]]); line([[cx, top + h * 0.65], [cx + h * 0.15, top + h]]);
    line([[cx - h * 0.2, top + h * 0.4], [cx, top + h * 0.3], [cx + h * 0.2, top + h * 0.4]]);
  };
  fig(560, 220, 300); fig(700, 360, 160);
  line([[580, 340], [690, 430]], 4);
  g.fillStyle = ink; g.font = 'bold 34px Georgia'; g.fillText('W.', 540, 205); g.fillText('I.', 692, 345);
  // moth doodle
  line([[835, 180], [800, 150], [790, 200], [835, 180], [870, 150], [880, 200], [835, 180]], 4);
  // the promise
  g.font = 'italic 40px Georgia'; g.fillStyle = ink;
  g.fillText('wait for me here', 470, 110);
  g.font = 'italic 30px Georgia'; g.fillStyle = '#b8323f';
  g.fillText('I waited. I. ', 760, 560);
  return c;
}

function drawPuff() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const blobs = [[128, 140, 70], [80, 150, 46], [176, 150, 48], [104, 100, 48], [156, 104, 44]];
  const path = (grow) => { g.beginPath(); for (const [x, y, r] of blobs) { g.moveTo(x + r + grow, y); g.arc(x, y, r + grow, 0, Math.PI * 2); } };
  g.fillStyle = '#2a1820'; path(6); g.fill();                 // ink rim
  g.fillStyle = '#d9c3c6'; path(0); g.fill();                 // shade
  g.save(); path(0); g.clip();
  g.fillStyle = '#f6ebe4';
  for (const [x, y, r] of blobs) { g.beginPath(); g.arc(x - r * 0.25, y - r * 0.3, r * 0.82, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = 'rgba(42,24,32,0.55)'; g.lineWidth = 3;     // a few hatch strokes in the shade
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(60 + i * 18, 214); g.lineTo(84 + i * 18, 186); g.stroke(); }
  g.restore();
  return c;
}

function drawGlow() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 4, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,230,160,1)'); grd.addColorStop(0.18, 'rgba(255,190,90,0.75)');
  grd.addColorStop(0.5, 'rgba(255,140,60,0.18)'); grd.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  // inked rays, comic style
  g.strokeStyle = 'rgba(255,220,150,0.55)'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.1, r0 = 34, r1 = i % 2 ? 80 : 112;
    g.beginPath(); g.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); g.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1); g.stroke();
  }
  return c;
}
