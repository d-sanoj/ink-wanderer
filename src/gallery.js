import * as THREE from 'three';
import { InkRenderer } from './render/InkRenderer.js';
import { inkMaterial, inkUniforms } from './render/inkMaterial.js';
import { preloadModels, instance, Animated, MODEL_NAMES } from './models/assets.js';

// Character gallery / turntable used for model iteration and screenshots.
//   gallery.html?m=wren,moth&a=walk&yaw=0.5&dist=4&h=1&t=0.3&spread=1.6
const q = new URLSearchParams(location.search);
const names = (q.get('m') ?? 'wren').split(',');
const canvas = document.getElementById('c');
const ink = new InkRenderer(canvas);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(+(q.get('fov') ?? 35), 1, 0.05, 500);
camera.layers.enable(1);
const sunDir = new THREE.Vector3(-0.55, 0.62, 0.45).normalize();
const sun = new THREE.DirectionalLight(0xfff1e0, inkUniforms.uSunIntensity.value);
sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 200 });
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
sun.position.copy(sunDir).multiplyScalar(60); scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbcd3f0, 0xf0b090, 1.25));
const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64).rotateX(-Math.PI / 2), inkMaterial({ color: 0xf0c49a, ripples: true }));
ground.receiveShadow = true; scene.add(ground);

await preloadModels([...names.map((n) => n.split(':')[0]), ...(q.has('blade') ? ['blade'] : [])]);
const anim = q.get('a') ?? 'idle';
const spread = +(q.get('spread') ?? 1.4);
const items = [];
names.forEach((spec, i) => {
  const [n, a, s] = spec.split(':');
  const inst = instance(n); if (!inst) return;
  const g = new THREE.Group(); g.add(inst.scene);
  g.position.x = (i - (names.length - 1) / 2) * spread;
  g.rotation.y = +(q.get('ry') ?? 0); g.position.y = +(q.get('y') ?? 0);
  if (s) g.scale.setScalar(+s);
  scene.add(g);
  let A = null;
  if (inst.clips.length) { A = new Animated(inst.scene, inst.clips); A.play(a ?? anim, 0) || A.play('idle', 0); }
  items.push({ g, A, inst, n });
  // blade attaches to Wren's hand when present
  if (n === 'wren' && q.has('blade')) {
    const b = instance('blade'); const sock = inst.nodes[q.get('blade') === 'back' ? 'socket_back' : 'socket_handR'];
    if (b && sock) { sock.add(b.scene); if (q.get('blade') === 'back') { b.scene.rotation.x = Math.PI; b.scene.position.y = 0.16; } }
  }
});
window.__items = items;
const ui = document.getElementById('ui');
if (!q.has('clean')) {
  const sel = document.createElement('select');
  for (const c of items[0]?.inst.clips ?? []) { const o = document.createElement('option'); o.textContent = c.name; if (c.name === anim) o.selected = true; sel.append(o); }
  sel.onchange = () => items.forEach((it) => it.A?.play(sel.value, 0.2));
  ui.append(sel);
}
const yaw = +(q.get('yaw') ?? 0.5), dist = +(q.get('dist') ?? 4), h = +(q.get('h') ?? 1.0), pitch = +(q.get('pitch') ?? 0.12);
const tFix = q.has('t') ? +q.get('t') : null;
const resize = () => { ink.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
let time = 0, last = performance.now(), spin = q.has('spin');
if (tFix !== null) items.forEach((it) => it.A?.update(tFix));
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  if (tFix === null) items.forEach((it) => it.A?.update(dt));
  const a = yaw + (spin ? time * 0.5 : 0);
  camera.position.set(Math.sin(a) * dist * Math.cos(pitch), h + Math.sin(pitch) * dist, Math.cos(a) * dist * Math.cos(pitch));
  camera.lookAt(0, h, 0);
  ink.render(scene, camera, sunDir, time);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
document.body.classList.add('ready');
