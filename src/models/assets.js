import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { inkify } from '../render/inkMaterial.js';

// Character / prop models built by tools/blender/*.py and exported to public/models/*.glb.
// Everything is preloaded once at boot; instances are cheap SkeletonUtils clones that share
// geometry and (inkified) materials.
export const MODEL_NAMES = ['wren', 'blade', 'moth', 'skitterer', 'sentinel', 'caster', 'warden',
  'leviathan_head', 'leviathan_seg', 'leviathan_tail', 'pilgrim_elder', 'pilgrim_merchant', 'pilgrim_courier', 'pilgrim_keeper', 'pilgrim_sage'];

const cache = new Map();
const base = (import.meta.env?.BASE_URL ?? './') + 'models/';

export async function preloadModels(names = MODEL_NAMES, onProgress) {
  const loader = new GLTFLoader();
  let done = 0;
  await Promise.all(names.map(async (n) => {
    if (cache.has(n)) return;
    try {
      const g = await loader.loadAsync(base + n + '.glb');
      inkify(g.scene, { hatchScale: n.startsWith('leviathan') ? 2.2 : 0.32 });
      // strip tracks we drive procedurally (scarf / sockets) and redundant scale tracks
      for (const clip of g.animations) {
        clip.tracks = clip.tracks.filter((t) => !/^(scarf|socket|tail|fx)/.test(t.name) && !t.name.endsWith('.scale'));
      }
      cache.set(n, g);
    } catch (e) { console.warn('model missing', n, e.message); }
    onProgress?.(++done / names.length);
  }));
}

export function hasModel(n) { return cache.has(n); }

/** Returns { scene, clips, nodes } — a fresh instance. nodes: name -> Object3D (bones and parts). */
export function instance(n) {
  const g = cache.get(n);
  if (!g) return null;
  const scene = skeletonClone(g.scene);
  const nodes = {};
  scene.traverse((o) => { if (o.name) nodes[o.name] = o; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh; } });
  return { scene, clips: g.animations, nodes };
}

/** Small helper to play named clips with crossfades on any instance. */
export class Animated {
  constructor(object3d, clips, once = []) {
    this.mixer = new THREE.AnimationMixer(object3d);
    this.actions = {};
    for (const c of clips) {
      const a = this.mixer.clipAction(c);
      if (once.includes(c.name)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      this.actions[c.name] = a;
    }
    this.current = null;
  }
  play(name, fade = 0.2, timeScale = 1) {
    const a = this.actions[name];
    if (!a) return false;
    if (this.current === a) { a.timeScale = timeScale; return true; }
    a.reset(); a.timeScale = timeScale; a.enabled = true; a.setEffectiveWeight(1);
    if (this.current) a.crossFadeFrom(this.current, fade, false); else a.fadeIn(fade);
    a.play(); this.current = a;
    return true;
  }
  update(dt) { this.mixer.update(dt); }
}
