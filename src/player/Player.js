import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { inkMaterial, inkify } from '../render/inkMaterial.js';

/**
 * Visual side of the player. Physics lives in CharacterController; this class
 * only owns the scene graph and animation state.
 *
 *   root (Object3D, at the feet, yaw = facing)
 *     └─ modelSlot (Group)  <- placeholder capsule now, rigged glTF later
 *
 * Swapping in a character:
 *   const gltf = await new GLTFLoader().loadAsync('/models/hero.glb');
 *   player.setModel(gltf.scene, gltf.animations, {
 *     idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump', fall: 'Fall', land: 'Land',
 *   });
 * Clip names map to our animation states; missing clips fall back to idle.
 */
export const ANIM_STATES = ['idle', 'walk', 'run', 'jump', 'fall', 'land'];

export class Player {
  constructor(scene) {
    this.root = new THREE.Object3D();
    this.root.name = 'player';
    this.modelSlot = new THREE.Group();
    this.root.add(this.modelSlot);
    scene.add(this.root);

    this.state = 'idle';
    this.stateTime = 0;
    this.mixer = null;
    this.actions = {};
    this.listeners = new Set();
    this.placeholder = this._buildPlaceholder();
    this.modelSlot.add(this.placeholder);
  }

  /**
   * Cutscene poses. With a real model, map these to clips (e.g. 'LyingIdle', 'GetUp')
   * via onPose listeners; the placeholder just tips the capsule over.
   */
  setPose(pose, instant = false) {
    this.pose = pose;
    this.poseBlend = instant ? (pose === 'lying' ? 1 : 0) : this.poseBlend ?? 0;
    for (const fn of this.poseListeners ?? []) fn(pose);
  }
  onPose(fn) { (this.poseListeners ??= new Set()).add(fn); return () => this.poseListeners.delete(fn); }

  /** Subscribe to animation state changes: fn(newState, prevState). Returns unsubscribe. */
  onAnimState(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Replace the placeholder with a real model. */
  setModel(object3d, clips = [], clipMap = {}, { scale = 1, yOffset = 0, inkStyle = true } = {}) {
    this.modelSlot.clear();
    if (inkStyle) inkify(object3d);
    object3d.scale.setScalar(scale);
    object3d.position.y = yOffset;
    this.modelSlot.add(object3d);
    this.placeholder = null;
    this.mixer = new THREE.AnimationMixer(object3d);
    this.actions = {};
    for (const s of ANIM_STATES) {
      const clip = clips.find((c) => c.name === (clipMap[s] ?? s));
      if (clip) this.actions[s] = this.mixer.clipAction(clip);
    }
    if (this.actions.jump) { this.actions.jump.setLoop(THREE.LoopOnce); this.actions.jump.clampWhenFinished = true; }
    if (this.actions.land) { this.actions.land.setLoop(THREE.LoopOnce); this.actions.land.clampWhenFinished = true; }
    this._play(this.state, 0);
  }

  setAnimState(next) {
    if (next === this.state) return;
    const prev = this.state;
    this.state = next; this.stateTime = 0;
    this._play(next, 0.18);
    for (const fn of this.listeners) fn(next, prev);
  }

  _play(state, fade) {
    if (!this.mixer) return;
    const action = this.actions[state] ?? this.actions.idle;
    if (!action) return;
    for (const a of Object.values(this.actions)) if (a !== action) a.fadeOut(fade);
    action.reset().fadeIn(fade).play();
  }

  /**
   * @param {number} dt
   * @param {{speed:number, vy:number, grounded:boolean}} motion
   */
  update(dt, motion) {
    this.stateTime += dt;
    if (this.mixer) {
      // keep walk/run cadence matched to ground speed
      const a = this.actions[this.state];
      if (a && (this.state === 'walk' || this.state === 'run')) {
        a.timeScale = motion.speed / (this.state === 'run' ? CONFIG.player.runSpeed : CONFIG.player.walkSpeed);
      }
      this.mixer.update(dt);
    }
    if (this.placeholder) this._animatePlaceholder(dt, motion);
    // pose blend (lying <-> standing), applied to the model slot so it works for any model
    const want = this.pose === 'lying' ? 1 : 0;
    this.poseBlend = this.poseBlend ?? 0;
    this.poseBlend += (want - this.poseBlend) * (1 - Math.exp(-dt * (want ? 20 : 2.2)));
    const b = this.poseBlend;
    this.modelSlot.rotation.x = -Math.PI / 2 * b + Math.sin(b * Math.PI) * 0.0;
    this.modelSlot.position.y = 0.36 * b;
    this.modelSlot.rotation.z = 0.25 * b;
  }

  // ---------- placeholder (clearly a stand-in) ----------
  _buildPlaceholder() {
    const { radius, halfHeight } = CONFIG.player;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, halfHeight * 2, 6, 12), inkMaterial({ color: 0xf7efe2, space: 'object', hatchScale: 0.6 }));
    body.position.y = halfHeight + radius;
    const scarf = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.08, radius * 1.12, 0.2, 12), inkMaterial({ color: 0xe0405a, space: 'object', hatchScale: 0.6 }));
    scarf.position.y = 1.35;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.04), inkMaterial({ color: 0xe0405a, space: 'object', hatchScale: 0.6 }));
    tail.position.set(0.12, 1.15, -radius - 0.02); tail.rotation.z = 0.2;
    // visor shows facing direction (+z is forward)
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.12), inkMaterial({ color: 0x2b4f8f, space: 'object', hatchScale: 0.6 }));
    visor.position.set(0, 1.55, radius - 0.03);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.2), inkMaterial({ color: 0x3a6fb0, space: 'object', hatchScale: 0.6 }));
    pack.position.set(0, 1.0, -radius - 0.06);
    for (const m of [body, scarf, tail, visor, pack]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
    g.userData = { body, tail };
    return g;
  }

  _animatePlaceholder(dt, motion) {
    const g = this.placeholder, t = this.stateTime;
    let sy = 1, lean = 0, bob = 0;
    switch (this.state) {
      case 'walk': bob = Math.abs(Math.sin(t * 9)) * 0.06; lean = 0.08; break;
      case 'run': bob = Math.abs(Math.sin(t * 13)) * 0.1; lean = 0.2; break;
      case 'jump': sy = 1.12; break;
      case 'fall': sy = 1.05; break;
      case 'land': sy = 1 - 0.3 * Math.max(0, 1 - t / 0.25); break;
      default: sy = 1 + Math.sin(t * 2) * 0.015;
    }
    const k = 1 - Math.exp(-dt * 18);
    g.scale.y += (sy - g.scale.y) * k;
    const sxz = 1 / Math.sqrt(g.scale.y);
    g.scale.x = g.scale.z = sxz;
    g.position.y += (bob - g.position.y) * k;
    g.rotation.x += (lean - g.rotation.x) * k;
    g.userData.tail.rotation.x = -Math.min(1.2, motion.speed * 0.12 + (motion.grounded ? 0 : 0.5));
  }
}
