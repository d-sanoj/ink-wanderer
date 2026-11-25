import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { inkify } from '../render/inkMaterial.js';

// Approved character and prop assets keep their source materials. Legacy assets use the ink shader.
export const MODEL_NAMES = ['wren-approved', 'katana-approved', 'moth-flight', 'wren', 'heroine', 'sword', 'spider', 'creep', 'warrior', 'golem', 'necro', 'worm', 'props',
  'moth', 'caster', 'pilgrim_elder', 'pilgrim_merchant', 'pilgrim_courier', 'pilgrim_keeper', 'pilgrim_sage'];

const originalMaterials = new Set(['wren-approved', 'katana-approved', 'moth-flight']);
const cache = new Map();
const base = (import.meta.env?.BASE_URL ?? './') + 'models/';

export async function preloadModels(names = MODEL_NAMES, onProgress) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  await Promise.all(names.map(async (n) => {
    if (cache.has(n)) return;
    try {
      const g = await loader.loadAsync(base + n + '.glb');
      if (!originalMaterials.has(n)) {
        inkify(g.scene, { inkWeight: 1 });
        // Older assets drive scarf, socket and tail transforms procedurally.
        for (const clip of g.animations) {
          clip.tracks = clip.tracks.filter((t) => !/^(scarf|socket|tail|fx)/.test(t.name) && !t.name.endsWith('.scale'));
        }
      }
      cache.set(n, g);
    } catch (e) { console.warn('model missing', n, e.message); }
    onProgress?.(++done / names.length);
  }));
}

export function hasModel(n) { return cache.has(n); }
/** The cached (shared) scene of a static model, e.g. the props library. Clone what you place. */
export function modelScene(n) { return cache.get(n)?.scene ?? null; }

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
  play(name, fade = 0.2, timeScale = 1, from = 0) {
    const a = this.actions[name];
    if (!a) return false;
    if (this.current === a) { a.timeScale = timeScale; return true; }
    // re-entering a looping clip that is still fading out keeps its phase (resetting it to frame 0
    // mid-blend is what made enemies pop when their state flickered); one-shots always restart
    const resume = a.isRunning() && a.loop !== THREE.LoopOnce;
    if (!resume) { a.reset(); if (from) a.time = from * a.getClip().duration; }
    a.timeScale = timeScale; a.enabled = true; a.setEffectiveWeight(1);
    if (this.current) a.crossFadeFrom(this.current, fade, false); else a.fadeIn(fade);
    a.play(); this.current = a;
    return true;
  }
  update(dt) { this.mixer.update(dt); }
}
