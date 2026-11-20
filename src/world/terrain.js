import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { fbm2, smoothstep, valueNoise2 } from '../core/noise.js';
import { inkMaterial } from '../render/inkMaterial.js';

const S = CONFIG.world.seed;
// Areas kept flat so we can place things on them: [x, z, radius, height]
export const FLAT_ZONES = [
  [0, 0, 22, 0.0],        // spawn / courtyard
  [0, -34, 26, 0.0],      // ruins test course
  [-8, -118, 34, 3.5],    // walled town plateau
  [42, -20, 26, 0.0],     // watchtower ramp
  [-44, -70, 24, 0.6],    // the Drowned Road: leviathan arena
];

// v4: real-world relief from the user's heightmap-8k.exr (tools/v4: central window, resampled to
// 257x257, high-passed so the eroded channels stay but the big bowl does not fight the flat
// zones; the bowl only lifts the outer rim). Stored as float32 metres in public/terrain/.
// Loaded once before the world is built; until then (or if missing) heightAt is the old
// procedural dunes only, so tools that import heightAt keep working.
let HM = null, HN = 0;
export async function loadHeightmap(url = (import.meta.env?.BASE_URL ?? './') + 'terrain/heightmap257.f32') {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    HM = new Float32Array(await r.arrayBuffer()); HN = Math.round(Math.sqrt(HM.length));
  } catch (e) { console.warn('heightmap missing, procedural dunes only', e.message); }
}
function hmAt(x, z) {
  if (!HM) return 0;
  const size = CONFIG.world.size;
  const u = THREE.MathUtils.clamp((x / size + 0.5) * (HN - 1), 0, HN - 1.001);
  const v = THREE.MathUtils.clamp((z / size + 0.5) * (HN - 1), 0, HN - 1.001);
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const a = HM[j * HN + i], b = HM[j * HN + i + 1], c = HM[(j + 1) * HN + i], d = HM[(j + 1) * HN + i + 1];
  return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
}

/** Terrain height at world (x, z). Pure function shared by mesh, physics and prop placement. */
export function heightAt(x, z) {
  const warp = fbm2(x * 0.008, z * 0.008, 3, S) * 6.0;
  // long wind-swept dune ridges with a sharp crest on one side
  const ph = (x * 0.62 + z * 0.78) * 0.045 + warp;
  const fr = ph - Math.floor(ph);
  const crest = fr < 0.7 ? smoothstep(0, 0.7, fr) : 1 - smoothstep(0.7, 1.0, fr);
  let h = crest * 5.0 * (0.4 + 0.8 * fbm2(x * 0.012 + 40, z * 0.012, 3, S + 1));
  h += (fbm2(x * 0.02, z * 0.02, 4, S + 2) - 0.5) * 4.0;
  h += (valueNoise2(x * 0.15, z * 0.15, S + 3) - 0.5) * 0.25;
  if (HM) h = h * 0.55 + hmAt(x, z);

  for (const [cx, cz, r, fh] of FLAT_ZONES) {
    const d = Math.hypot(x - cx, z - cz);
    const k = smoothstep(r * 0.6, r * 1.25, d);
    h = fh + (h - fh) * k;
  }
  // rising dunes near the edge keep the player in
  const e = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(115, 150, e) * 22;
  return h;
}

export function buildTerrain(scene, physics) {
  const { size, segments } = CONFIG.world;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sandA = new THREE.Color(0xf6b48f), sandB = new THREE.Color(0xee8f86), sandC = new THREE.Color(0xfbd2ad);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);
    // colour: big posterised patches of peach / pink / pale sand
    const n = fbm2(x * 0.02 + 9, z * 0.02, 3, S + 7);
    if (n < 0.42) c.copy(sandB); else if (n < 0.62) c.copy(sandA); else c.copy(sandC);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, inkMaterial({ color: 0xffffff, vertexColors: true, ripples: true, inkWeight: 0.28 }));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);
  // Rapier heightfield on the same grid as the render mesh (cheaper than a 97k-triangle trimesh)
  physics.addHeightfield(segments, segments, size, (x, z) => heightAt(x, z));

  // Invisible boundary walls
  for (const [x, z, hx, hz] of [[0, 150, 150, 1], [0, -150, 150, 1], [150, 0, 1, 150], [-150, 0, 1, 150]]) {
    physics.addBox(new THREE.Vector3(x, 30, z), { x: hx, y: 60, z: hz });
  }
  return mesh;
}
