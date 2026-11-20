import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { inkMaterial, inkify } from '../render/inkMaterial.js';
import { instance, hasModel } from '../models/assets.js';

/**
 * Visual side of the player. Physics lives in CharacterController; this class owns the scene
 * graph and animation state.
 *
 *   root (Object3D, at the feet, yaw = facing)
 *     └─ modelSlot (Group)  <- heroine.glb (skinned, 18 clips) — tools/v4/build_girl.py (auto-rigged)
 *
 * Animation states come from CharacterController.animState() and PlayerCombat.animState().
 * Locomotion clips are speed-matched (feet stay planted), one-shots clamp on their last frame,
 * and every change crossfades. The Strut Blade lives on the back socket and moves to the
 * hand socket while armed (in combat / attacking).
 */
export const ANIM_STATES = ['idle', 'idle_armed', 'walk', 'run', 'jump', 'fall', 'land', 'talk',
  'attack_light1', 'attack_light2', 'attack_light3', 'attack_heavy', 'attack_charged', 'charge', 'block', 'dodge', 'hurt', 'dead'];
const ONCE = new Set(['jump', 'land', 'attack_light1', 'attack_light2', 'attack_light3', 'attack_heavy', 'attack_charged', 'dodge', 'hurt', 'dead']);
const FADE = { attack_light1: 0.06, attack_light2: 0.06, attack_light3: 0.06, attack_heavy: 0.08, attack_charged: 0.06, dodge: 0.05, hurt: 0.05, land: 0.08, jump: 0.1, block: 0.1 };
// clip lengths are authored to match the combat move durations, so no time scaling is needed
const WALK_CYCLE_SPEED = { walk: CONFIG.player.walkSpeed, run: CONFIG.player.runSpeed };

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
    this.armed = false;
    this.rig = null;
    const pick = ['heroine', 'wren'].find((n) => hasModel(n));
    const inst = pick ? instance(pick) : null;
    if (inst) this.setModel(inst.scene, inst.clips, {}, { inkStyle: false, nodes: inst.nodes });
    else { this.placeholder = this._buildPlaceholder(); this.modelSlot.add(this.placeholder); }
    // blade (separate prop so it can switch sockets)
    const bn = ['sword', 'blade'].find((n) => hasModel(n));
    const b = bn ? instance(bn) : null;
    this.blade = b?.scene ?? null;
    if (this.blade) {
      this.bladeTip = new THREE.Object3D(); this.bladeTip.position.set(0, bn === 'sword' ? 0.78 : 1.0, 0); this.blade.add(this.bladeTip);
      this._socketBlade();
    }
    this.scarfVel = new THREE.Vector2(); this.scarfAng = new THREE.Vector2();
  }

  setPose(pose) { this.pose = pose; }
  onPose(fn) { (this.poseListeners ??= new Set()).add(fn); return () => this.poseListeners.delete(fn); }

  /** Subscribe to animation state changes: fn(newState, prevState). Returns unsubscribe. */
  onAnimState(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Swap in a model: object3d (+ clips named after ANIM_STATES, or remapped with clipMap). */
  setModel(object3d, clips = [], clipMap = {}, { scale = 1, yOffset = 0, inkStyle = true, nodes = null } = {}) {
    this.modelSlot.clear();
    if (inkStyle) inkify(object3d);
    object3d.scale.setScalar(scale);
    object3d.position.y = yOffset;
    this.modelSlot.add(object3d);
    this.placeholder = null;
    this.rig = nodes ?? {};
    if (!nodes) object3d.traverse((o) => { if (o.name) this.rig[o.name] = o; });
    this.mixer = new THREE.AnimationMixer(object3d);
    this.actions = {};
    for (const s of ANIM_STATES) {
      const clip = clips.find((c) => c.name === (clipMap[s] ?? s));
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      if (ONCE.has(s)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      this.actions[s] = a;
    }
    this._current = null;
    this._play(this.state, 0);
  }

  setArmed(on) {
    if (on === this.armed) return;
    this.armed = on;
    this._socketBlade();
    if (this.state === 'idle') this._play('idle', 0.25);
  }
  _socketBlade() {
    if (!this.blade || !this.rig) return;
    const sock = this.rig[this.armed ? 'socket_handR' : 'socket_back'];
    if (!sock) return;
    sock.add(this.blade);
    if (this.armed) { this.blade.position.set(0, 0, 0); this.blade.rotation.set(0, 0, 0); }
    else { this.blade.position.set(0, 0.16, 0); this.blade.rotation.set(Math.PI, 0, 0); }
  }

  setAnimState(next) {
    if (next === this.state) return;
    const prev = this.state;
    this.state = next; this.stateTime = 0;
    this._play(next, FADE[next] ?? 0.18);
    for (const fn of this.listeners) fn(next, prev);
  }

  _play(state, fade) {
    if (!this.mixer) return;
    const key = state === 'idle' && this.armed && this.actions.idle_armed ? 'idle_armed' : state;
    const action = this.actions[key] ?? this.actions.idle;
    if (!action || action === this._current) return;
    action.reset(); action.enabled = true; action.setEffectiveTimeScale(1); action.setEffectiveWeight(1);
    if (this._current && fade > 0) action.crossFadeFrom(this._current, fade, false);
    else { for (const a of Object.values(this.actions)) if (a !== action) a.stop(); }
    action.play();
    this._current = action;
  }

  /**
   * @param {number} dt
   * @param {{speed:number, vy:number, grounded:boolean}} motion
   */
  update(dt, motion) {
    this.stateTime += dt;
    if (this.mixer) {
      const a = this.actions[this.state];
      if (a && WALK_CYCLE_SPEED[this.state]) a.setEffectiveTimeScale(THREE.MathUtils.clamp(motion.speed / WALK_CYCLE_SPEED[this.state], 0.5, 1.6));
      this.mixer.update(dt);
      this._secondary(dt, motion);
    }
    if (this.placeholder) this._animatePlaceholder(dt, motion);
  }

  /** Scarf tail: a damped spring that trails behind with speed and flutters in the wind. */
  _secondary(dt, motion) {
    const s1 = this.rig?.scarf1; if (!s1) return;
    const t = (this._st = (this._st ?? 0) + dt);
    const wantX = -Math.min(1.1, motion.speed * 0.11) - (motion.grounded ? 0 : THREE.MathUtils.clamp(-motion.vy * 0.05, -0.5, 0.6));
    const wantZ = Math.sin(t * 2.3) * 0.08 + Math.sin(t * 7.1) * 0.04 * Math.min(1, motion.speed / 4);
    const k = 60, c = 9;
    this.scarfVel.x += ((wantX - this.scarfAng.x) * k - this.scarfVel.x * c) * dt;
    this.scarfVel.y += ((wantZ - this.scarfAng.y) * k - this.scarfVel.y * c) * dt;
    this.scarfAng.addScaledVector(this.scarfVel, dt);
    const f = Math.sin(t * 9) * 0.06 * Math.min(1, motion.speed / 3);
    const bones = [this.rig.scarf1, this.rig.scarf2, this.rig.scarf3];
    bones.forEach((b, i) => {
      if (!b) return;
      b.userData.q0 ??= b.quaternion.clone();
      b.quaternion.copy(b.userData.q0);
      b.rotateX(this.scarfAng.x * (0.5 + i * 0.25) + f * (i + 1));
      b.rotateZ(this.scarfAng.y * (1 + i * 0.5));
    });
  }

  // ---------- fallback when the glTF is missing ----------
  _buildPlaceholder() {
    const { radius, halfHeight } = CONFIG.player;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, halfHeight * 2, 6, 12), inkMaterial({ color: 0xf7efe2, space: 'object', hatchScale: 0.6 }));
    body.position.y = halfHeight + radius; body.castShadow = true; g.add(body);
    return g;
  }
  _animatePlaceholder() {}
}
