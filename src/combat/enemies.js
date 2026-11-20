import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from '../world/terrain.js';
import { FX_LAYER } from '../world/setpieces.js';
import { instance, hasModel, Animated } from '../models/assets.js';

// Regular enemies. Kinematic, terrain-following, each with its own readable
// telegraph (pose + red eye + ground marker) before it commits to an attack.

const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

let bangTex = null;
function bang() {
  if (bangTex) return bangTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#e0405a'; g.strokeStyle = '#24151d'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(32, 4); g.lineTo(60, 56); g.lineTo(4, 56); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fff6dc'; g.fillRect(29, 20, 6, 20); g.fillRect(29, 44, 6, 6);
  bangTex = new THREE.CanvasTexture(c); bangTex.colorSpace = THREE.SRGBColorSpace; return bangTex;
}

export class Enemy {
  constructor(sys, def, mods) {
    this.sys = sys; this.def = def; this.type = def.type; this.mods = mods;
    this.pos = new THREE.Vector3(def.at[0], heightAt(def.at[0], def.at[1]), def.at[1]);
    this.vel = new THREE.Vector3(); this.knock = new THREE.Vector3();
    this.yaw = Math.atan2(sys.playerPos.x - this.pos.x, sys.playerPos.z - this.pos.z);
    this.state = def.burrow ? 'burrowed' : 'spawn'; this.t = 0; this.cd = rand(0.8, 1.8) / mods.aggr;
    this.dead = false; this.gone = false; this.stun = 0; this.poiseDmg = 0; this.flash = 0;
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body);
    sys.scene.add(this.root);
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0x2b1b22 });
    this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: bang(), transparent: true, depthWrite: false, depthTest: false }));
    this.mark.layers.set(FX_LAYER); this.mark.visible = false; this.mark.renderOrder = 9; this.root.add(this.mark);
    this.hasToken = false;
  }
  /**
   * Mount a model from public/models. v4 skinned models carry clips: they get an animation driver
   * (see animate()). Node names the procedural pose code asks for but the model lacks resolve to
   * detached dummy Object3Ds, so the old limb code keeps running harmlessly.
   */
  model(name, scale = 1, { clipScale = 1, once = [] } = {}) {
    if (!hasModel(name)) return null;
    const inst = instance(name);
    inst.scene.scale.setScalar(scale);
    inst.scene.traverse((o) => { if (o.isMesh && o.material?.name === 'eye') o.material = this.eyeMat; });
    this.eyeIdle = 0xf2a83a; this.eyeMat.color.set(this.eyeIdle);
    this.body.add(inst.scene);
    if (inst.clips.length) { this.anim = new Animated(inst.scene, inst.clips, ['dead', ...once]); this.clipScale = clipScale; }
    const dummies = {};
    return new Proxy(inst.nodes, { get: (t, k) => t[k] ?? (dummies[k] ??= new THREE.Object3D()) });
  }
  /**
   * Clip for the current state: this.clips[state] or this.clipFor(state, speed) -> name | [name, timeScale, startFrac].
   * 'move' / 'idle' are the fallbacks while walking / standing.
   */
  animate(dt) {
    if (!this.anim) return;
    const lp = (this._lastPos ??= this.pos.clone());
    const speed = Math.hypot(this.pos.x - lp.x, this.pos.z - lp.z) / Math.max(dt, 1e-4);
    lp.copy(this.pos);
    this._spd = THREE.MathUtils.lerp(this._spd ?? 0, speed, Math.min(1, dt * 10));
    const moving = (this._moving = this._spd > (this._moving ? 0.3 : 0.6));   // hysteresis
    const v = moving ? Math.max(this._spd, 0.61) : 0;
    let c = this.clipFor?.(this.state, v) ?? this.clips?.[this.state] ?? (moving ? this.clips?.move : this.clips?.idle);
    if (this.dead) c = this.clips?.dying ?? 'dead';
    if (typeof c === 'function') c = c(v);
    if (c) {
      const [nm, ts = 1, from = 0] = typeof c === 'string' ? [c] : c;
      this.anim.play(nm, this.dead ? 0.1 : 0.18, ts * this.clipScale, from);
    }
    this.anim.update(dt);
  }
  init(hp, radius, height) {
    this.maxHp = this.hp = hp * this.mods.hp; this.radius = radius; this.height = height;
    this.mark.position.y = height + 0.6; this.mark.scale.setScalar(0.6);
    if (this.state === 'burrowed') { this.body.position.y = -height - 0.5; this.root.visible = false; }
  }
  get center() { return (this._c ??= new THREE.Vector3()).set(this.pos.x, this.pos.y + this.height * 0.5, this.pos.z); }
  get alive() { return !this.dead; }
  get targetable() { return !this.dead && this.state !== 'burrowed'; }
  distToPlayer() { return Math.hypot(this.sys.playerPos.x - this.pos.x, this.sys.playerPos.z - this.pos.z); }
  yawToPlayer() { return Math.atan2(this.sys.playerPos.x - this.pos.x, this.sys.playerPos.z - this.pos.z); }
  turnTo(yaw, rate, dt) { this.yaw += angDiff(yaw, this.yaw) * (1 - Math.exp(-rate * dt)); }
  setState(s) { this.state = s; this.t = 0; }
  telegraph(on) { this.mark.visible = on; this.eyeMat.color.set(on ? 0xe0405a : (this.eyeIdle ?? 0x2b1b22)); }
  releaseToken() { if (this.hasToken) { this.hasToken = false; this.sys.tokens--; } }
  takeToken() { if (this.hasToken) return true; if (this.sys.tokens >= this.sys.maxTokens) return false; this.sys.tokens++; this.hasToken = true; return true; }
  emerge() { this.root.visible = true; this.setState('spawn'); this.sys.fx.dust(this.pos.clone().setY(this.pos.y + 0.3), 8, 1.4, 4); this.sys.audio.combat('burrow'); }

  /** Damage from the player. Returns dealt damage (0 if guarded). */
  takeHit(hit) {
    if (this.dead || this.state === 'burrowed') return 0;
    let dmg = hit.dmg;
    const guard = this.guardFactor?.(hit) ?? 1;
    dmg *= guard;
    this.hp -= dmg; this.flash = 0.12;
    this.poiseDmg += (hit.poise ?? 10) * (guard < 1 && !hit.guardBreak ? 0.2 : 1);
    tmp.set(this.pos.x - this.sys.playerPos.x, 0, this.pos.z - this.sys.playerPos.z).normalize();
    this.knock.addScaledVector(tmp, (hit.knock ?? 3) * this.knockScale * (guard < 1 ? 0.3 : 1));
    if (this.hp <= 0) { this.die(); return dmg; }
    if (this.poiseDmg >= this.poise) { this.poiseDmg = 0; this.stagger(guard < 1 ? 1.3 : 0.7); }
    return dmg;
  }
  stagger(t) { this.telegraph(false); this.releaseToken(); this.stun = t; this.setState('stun'); this.cleanupTelegraph?.(); }
  die() {
    this.dead = true; this.telegraph(false); this.releaseToken(); this.cleanupTelegraph?.(); this.setState('dying');
    this.sys.fx.ink(this.center.clone(), 12, 0.7); this.sys.fx.dust(this.pos.clone(), 6, 1.2, 3);
    this.sys.audio.combat('kill');
  }
  baseUpdate(dt) {
    // knockback + separation + terrain follow
    this.pos.addScaledVector(this.knock, dt); this.knock.multiplyScalar(Math.exp(-dt * 7));
    const pd = this.distToPlayer(), minD = this.radius + 0.45;
    if (pd < minD && pd > 1e-3) { tmp.set(this.pos.x - this.sys.playerPos.x, 0, this.pos.z - this.sys.playerPos.z).multiplyScalar((minD - pd) / pd); this.pos.add(tmp); }
    const gy = heightAt(this.pos.x, this.pos.z);
    this.pos.y = this.hover ? gy + this.hover : gy;
    this.flash = Math.max(0, this.flash - dt);
    const s = 1 + this.flash * (this.anim ? 0.5 : 2.2);   // skinned models: a gentle squash, not a pop
    this.body.scale.set(s, 1 / s, s);
    this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
    this.animate(dt);
    if (this.state === 'dying') {
      if (this.anim) {   // play the death clip, then sink into the sand
        const k = Math.max(0, this.t - 1.1);
        this.root.position.y -= k * this.height * 1.2;
        if (this.t > 1.9) { this.gone = true; this.dispose(); }
      } else {
        this.root.position.y -= this.t * this.height * 1.4; this.body.rotation.z = this.t * 1.5;
        if (this.t > 0.7) { this.gone = true; this.dispose(); }
      }
    }
    if (this.state === 'stun') { this.stun -= dt; this.body.rotation.z = this.anim ? 0 : Math.sin(this.t * 30) * 0.06; if (this.stun <= 0) { this.body.rotation.z = 0; this.setState('stalk'); } }
    if (this.state === 'spawn') {
      const k = Math.min(1, this.t / 0.6); this.body.position.y = (k - 1) * (this.height + 0.5);
      if (k >= 1) this.setState('stalk');
    }
    if (this.state === 'burrowed') { this.root.visible = false; return false; }
    return this.state !== 'dying' && this.state !== 'stun' && this.state !== 'spawn';
  }
  dispose() { this.sys.scene.remove(this.root); this.eyeMat.dispose(); this.mark.material.dispose(); }
  hitPlayer(a) { return this.sys.hitPlayer({ ...a, dmg: a.dmg * this.mods.dmg }, this); }
  hurtSpheres() { return [{ pos: this.center, r: Math.max(this.radius, this.height * 0.5), mul: 1, ref: this }]; }
}

// -------------------------------------------------------------- Skitterer
// Fast sand beetle. Circles you, crouches with a red eye, then lunges.
// v4: rendered as the sand spider (spider.glb). The Stalker below reuses this AI with the creature.
export class Skitterer extends Enemy {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(30, 0.5, 0.7); this.poise = 14; this.knockScale = 1.4; this.lungeDmg = 1;
    this.orbit = Math.random() < 0.5 ? 1 : -1;
    if (this.mountModel()) return;
    const M = this.model('skitterer');
    if (M) { this.legs = [0, 1, 2, 3, 4, 5].map((i) => M['leg' + i]); this.legBase = this.legs.map((l) => l.rotation.y); return; }
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), inkMaterial({ color: 0xd99a5b, space: 'object' }));
    shell.scale.set(1, 0.7, 1.25); shell.position.y = 0.25;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.2), inkMaterial({ color: 0x7b4a35, space: 'object' }));
    stripe.position.y = 0.42;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.3), inkMaterial({ color: 0x7b4a35, space: 'object' }));
    head.position.set(0, 0.3, 0.6);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.05), this.eyeMat); eye.position.set(0, 0.34, 0.76);
    const mand = [-1, 1].map((sd) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 4), inkMaterial({ color: 0x2b1b22, space: 'object' })); m.rotation.x = Math.PI / 2; m.position.set(sd * 0.13, 0.22, 0.82); return m; });
    this.legs = [];
    for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.06), inkMaterial({ color: 0x2b1b22, space: 'object' })); const sd = i < 3 ? -1 : 1; l.position.set(sd * 0.48, 0.12, -0.35 + (i % 3) * 0.35); this.legs.push(l); }
    for (const m of [shell, stripe, head, eye, ...mand, ...this.legs]) { m.castShadow = true; this.body.add(m); }
    this.orbit = Math.random() < 0.5 ? 1 : -1;
  }
  mountModel() {
    const M = this.model('spider', 0.68, { once: ['attack', 'jump'] });
    if (!M) return false;
    this.legs = [0, 1, 2, 3, 4, 5].map((i) => M['leg' + i]);
    this.clips = {
      stalk: (v) => (v > 0.5 ? ['run', THREE.MathUtils.clamp(v / 4.5, 0.6, 1.6)] : ['idle', 1]),
      windup: ['idle', 1.6], lunge: ['attack', 1.4, 0.15], recover: ['walk', 1.2], stun: ['idle', 0.4],
      spawn: 'idle', burrowed: 'idle',
    };
    return true;
  }
  update(dt) {
    this.t += dt;
    if (!this.baseUpdate(dt)) return;
    const d = this.distToPlayer(), toP = this.yawToPlayer(), aggr = this.mods.aggr;
    // tripod gait: legs 0,2,4 vs 1,3,5 alternate; swing forward/back plus a lift on the swing phase
    const legWave = (sp) => this.legs.forEach((l, i) => { const ph = this.t * sp + ((i + (i < 3 ? 0 : 1)) % 2) * Math.PI; l.rotation.y = Math.sin(ph) * 0.35 * (i < 3 ? 1 : -1); l.rotation.z = Math.max(0, Math.cos(ph)) * 0.25 * (i < 3 ? -1 : 1); });
    switch (this.state) {
      case 'stalk': {
        this.cd -= dt;
        const want = 3.6;
        const tang = toP + Math.PI / 2 * this.orbit;
        const radial = THREE.MathUtils.clamp((d - want) * 0.8, -1, 1);
        const sp = 5.2 * Math.sqrt(aggr);
        this.pos.x += (Math.sin(toP) * radial + Math.sin(tang) * 0.7) * sp * dt;
        this.pos.z += (Math.cos(toP) * radial + Math.cos(tang) * 0.7) * sp * dt;
        this.turnTo(toP, 8, dt); legWave(26);
        if (Math.random() < dt * 0.3) this.orbit *= -1;
        if (this.cd <= 0 && d < 5 && this.takeToken()) { this.setState('windup'); this.telegraph(true); this.sys.audio.combat('tele_small'); }
        break;
      }
      case 'windup': {
        this.turnTo(toP, 10, dt);
        this.body.position.y = -0.12; this.body.rotation.x = 0.25 + Math.sin(this.t * 60) * 0.04;
        if (this.t > 0.5 / aggr) { this.telegraph(false); this.body.rotation.x = 0; this.body.position.y = 0; this.lungeYaw = this.yaw; this.lungeSp = THREE.MathUtils.clamp(2 * (d - 0.4) / 0.36, 8, 28); this.didHit = false; this.setState('lunge'); this.sys.audio.combat('swish_small'); }
        break;
      }
      case 'lunge': {
        const sp = this.lungeSp * (1 - this.t / 0.36);
        const ox = this.pos.x, oz = this.pos.z;
        this.pos.x += Math.sin(this.lungeYaw) * sp * dt; this.pos.z += Math.cos(this.lungeYaw) * sp * dt;
        legWave(40);
        // swept test so low frame rates can't tunnel through the player
        const P = this.sys.playerPos, sx = this.pos.x - ox, sz = this.pos.z - oz, L2 = sx * sx + sz * sz || 1;
        const u = THREE.MathUtils.clamp(((P.x - ox) * sx + (P.z - oz) * sz) / L2, 0, 1);
        const sd = Math.hypot(P.x - (ox + sx * u), P.z - (oz + sz * u));
        if (!this.didHit && sd < this.radius + 0.95) {
          this.didHit = true;
          const r = this.hitPlayer({ dmg: this.lungeDmg, from: this.pos.clone(), knock: 5 * (this.lungeDmg > 1 ? 1.5 : 1) });
          if (r === 'parry') this.stagger(1.4);
        }
        if (this.t > 0.36 && this.state === 'lunge') { this.setState('recover'); this.releaseToken(); }
        break;
      }
      case 'recover':
        legWave(10);
        if (this.t > 0.55) { this.setState('stalk'); this.cd = rand(1.2, 2.4) / aggr; }
        break;
    }
  }
}

// -------------------------------------------------------------- Stalker (wild hunting creature)
// Same circling / crouch / lunge AI as the spider, but bigger, tougher and it hits twice as hard.
export class Stalker extends Skitterer {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(75, 0.8, 1.9); this.poise = 34; this.knockScale = 0.6; this.lungeDmg = 2;
  }
  mountModel() {
    const M = this.model('creep', 0.36, { once: ['attack', 'bite', 'jump_in', 'hurt'] });
    if (!M) return false;
    this.legs = [0, 1, 2, 3, 4, 5].map((i) => M['leg' + i]);
    this.clips = {
      // natural-speed playback (v4 drove these at up to 4x, which read as stutter)
      stalk: (v) => (v > 0.5 ? ['run', THREE.MathUtils.clamp(v / 3.2, 0.9, 1.8)] : ['idle', 1]),
      windup: ['crouch', 1.4], lunge: ['attack', 2, 0.12], recover: ['walk', 1.3], stun: ['hurt', 1],
      spawn: ['roar', 1.3], burrowed: 'idle',
    };
    return true;
  }
}

// -------------------------------------------------------------- Sentinel
// Armoured ruin sentinel. Stone front guard; raises both arms, then slams.
export class Sentinel extends Enemy {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(95, 0.75, 2.4); this.poise = 42; this.knockScale = 0.35;
    // v4: the disciplined warrior (warrior.glb, 18 humanoid clips)
    const W = this.model('warrior', 1.22, { once: ['attack_heavy', 'hurt'] });
    if (W) {
      this.legs = [W.legL, W.legR]; this.arms = [W.armL, W.armR]; this.shield = W.armL;
      this.clips = {
        stalk: (v) => (v > 0.4 ? ['walk', THREE.MathUtils.clamp(v / 5.1, 0.4, 1.2)] : ['block', 1]),   // stride matched to 1.22x scale
        windup: ['charge', 1], slam: ['attack_heavy', 1.3, 0.55], recover: ['idle_armed', 1], stun: ['hurt', 0.8],
        spawn: 'idle_armed', burrowed: 'idle',
      };
      return;
    }
    const M = this.model('sentinel');
    if (M) { this.legs = [M.legL, M.legR]; this.arms = [M.armL, M.armR]; this.shield = M.armL; return; }
    const stone = inkMaterial({ color: 0xb79a86, flat: true, space: 'object' });
    const dark = inkMaterial({ color: 0x6d5a5e, flat: true, space: 'object' });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 0.8), stone); torso.position.y = 1.45;
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.35, 0.6), dark); hips.position.y = 0.85;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.55), stone); head.position.y = 2.25;
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10), this.eyeMat); eye.rotation.x = Math.PI / 2; eye.position.set(0, 2.27, 0.29);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.25, 0.18), inkMaterial({ color: 0x3a6fb0, flat: true, space: 'object' }));
    shield.position.set(0, 1.4, 0.5);
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.04), inkMaterial({ color: 0xf2c14e, space: 'object' })); rune.position.set(0, 1.4, 0.6);
    this.legs = [-1, 1].map((sd) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.8, 0.4), dark); l.position.set(sd * 0.28, 0.4, 0); return l; });
    this.arms = [-1, 1].map((sd) => {
      const pivot = new THREE.Group(); pivot.position.set(sd * 0.78, 1.85, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.2, 0.4), stone); arm.position.y = -0.55;
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.4, 0.5), dark); fist.position.y = -1.2;
      arm.castShadow = fist.castShadow = true; pivot.add(arm, fist); this.body.add(pivot); return pivot;
    });
    for (const m of [torso, hips, head, eye, shield, rune, ...this.legs]) { m.castShadow = true; this.body.add(m); }
    this.shield = shield;
  }
  guardFactor(hit) {
    if (this.state === 'stun' || this.state === 'recover') return 1;
    const fromYaw = Math.atan2(this.sys.playerPos.x - this.pos.x, this.sys.playerPos.z - this.pos.z);
    const front = Math.abs(angDiff(fromYaw, this.yaw)) < 1.3;
    if (!front) return 1.25; // back-stab bonus
    if (hit.guardBreak) return 0.6;
    this.sys.onGuarded(this, hit);
    return 0.15;
  }
  cleanupTelegraph() { this.sys.fx.remove(this.tele); this.tele = null; this.arms.forEach((a) => (a.rotation.x = 0)); }
  update(dt) {
    this.t += dt;
    if (!this.baseUpdate(dt)) return;
    const d = this.distToPlayer(), toP = this.yawToPlayer(), aggr = this.mods.aggr;
    const walk = (sp) => { this.legs[0].rotation.x = Math.sin(this.t * sp) * 0.4; this.legs[1].rotation.x = -Math.sin(this.t * sp) * 0.4; };
    switch (this.state) {
      case 'stalk': {
        this.cd -= dt;
        this.turnTo(toP, 3, dt);
        if (d > 2.4) { const sp = 2.3 * Math.sqrt(aggr); this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt; walk(6); }
        if (this.cd <= 0 && d < 3.4 && this.takeToken()) {
          this.setState('windup'); this.telegraph(true); this.sys.audio.combat('tele_big');
          this.slamAt = new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 1.8, 0, this.pos.z + Math.cos(this.yaw) * 1.8);
          this.tele = this.sys.fx.telegraph(this.slamAt.x, this.slamAt.z, 1.7, 0.85 / aggr);
        }
        break;
      }
      case 'windup': {
        const k = Math.min(1, this.t / (0.85 / aggr));
        this.arms.forEach((a) => (a.rotation.x = -2.9 * k));
        this.body.rotation.x = -0.15 * k;
        if (k >= 1) {
          this.telegraph(false); this.cleanupTelegraph(); this.setState('slam');
          this.arms.forEach((a) => (a.rotation.x = -0.4)); this.body.rotation.x = 0.25;
          this.sys.fx.shock(this.slamAt.x, this.slamAt.z, 2.4, 0.35); this.sys.fx.dust(this.slamAt.clone().setY(heightAt(this.slamAt.x, this.slamAt.z)), 6, 1.2, 4);
          this.sys.audio.combat('slam_small'); this.sys.shake(0.25, this.slamAt);
          const pd = Math.hypot(this.sys.playerPos.x - this.slamAt.x, this.sys.playerPos.z - this.slamAt.z);
          if (pd < 1.9 + 0.35) { const r = this.hitPlayer({ dmg: 2, from: this.pos.clone(), knock: 8 }); if (r === 'parry') this.stagger(1.6); }
        }
        break;
      }
      case 'slam': if (this.t > 0.2) { this.setState('recover'); this.releaseToken(); } break;
      case 'recover':
        this.body.rotation.x = 0.25 * (1 - this.t / 1.0);
        if (this.t > 1.0) { this.body.rotation.x = 0; this.arms.forEach((a) => (a.rotation.x = 0)); this.setState('stalk'); this.cd = rand(1.4, 2.6) / aggr; }
        break;
    }
  }
}

// -------------------------------------------------------------- Dust-caster
// Hooded ranged caster. Spinning glyph ring = it is about to fire three sand orbs.
export class Caster extends Enemy {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(40, 0.5, 1.9); this.poise = 16; this.knockScale = 1; this.hover = 0.5;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.glyph = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.04, 4, 32), new THREE.MeshBasicMaterial({ color: 0xe0405a, transparent: true, opacity: 0.9 }));
    this.glyph.rotation.x = Math.PI / 2; this.glyph.position.y = 0.1; this.glyph.visible = false; this.glyph.layers.set(FX_LAYER);
    const M = this.model('caster');
    if (M) { this.orb = M.orb; this.arms = [M.armL, M.armR]; this.body.add(this.glyph); return; }
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 8, 1, true), inkMaterial({ color: 0x7a5aa8, space: 'object' }));
    robe.position.y = 0.8;
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 8), inkMaterial({ color: 0x4a3470, space: 'object' })); hood.position.y = 1.85;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), inkMaterial({ color: 0x24151d, space: 'object' })); face.position.set(0, 1.62, 0.1);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.05), this.eyeMat); eye.position.set(0, 1.66, 0.29);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 5, 10), inkMaterial({ color: 0xf2c14e, space: 'object' })); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.45;
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 0), inkMaterial({ color: 0xf0a050, flat: true, space: 'object' })); this.orb.position.set(0, 1.2, 0.55);
    const ringGeo = new THREE.TorusGeometry(1.0, 0.04, 4, 32);
    this.glyph = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xe0405a, transparent: true, opacity: 0.9 }));
    this.glyph.rotation.x = Math.PI / 2; this.glyph.position.y = 0.1; this.glyph.visible = false; this.glyph.layers.set(FX_LAYER);
    for (const m of [robe, hood, face, eye, scarf, this.orb]) { m.castShadow = true; this.body.add(m); }
    this.body.add(this.glyph);
    this.strafe = Math.random() < 0.5 ? 1 : -1;
  }
  cleanupTelegraph() { this.glyph.visible = false; this.orb.scale.setScalar(1); }
  update(dt) {
    this.t += dt;
    this.body.position.y = Math.sin(this.t * 2.2) * 0.12;
    if (this.arms) {   // orb hovers above the open hands; hands lift as it charges a cast
      this.orb.userData.y0 ??= this.orb.position.y;
      this.orb.position.y = this.orb.userData.y0 + Math.sin(this.t * 3.1) * 0.05;
      this.orb.rotation.y += dt * 2.4; this.orb.rotation.x += dt * 1.3;
      const lift = this.state === 'windup' ? -0.55 : -0.08 + Math.sin(this.t * 2.2 + 1) * 0.06;
      for (const a of this.arms) a.rotation.x += (lift - a.rotation.x) * Math.min(1, dt * 8);
    }
    if (!this.baseUpdate(dt)) return;
    const d = this.distToPlayer(), toP = this.yawToPlayer(), aggr = this.mods.aggr;
    this.turnTo(toP, 5, dt);
    switch (this.state) {
      case 'stalk': {
        this.cd -= dt;
        const want = 11, radial = THREE.MathUtils.clamp((d - want) * 0.5, -1, 1);
        const tang = toP + Math.PI / 2 * this.strafe, sp = 2.6;
        this.pos.x += (Math.sin(toP) * radial + Math.sin(tang) * 0.6) * sp * dt;
        this.pos.z += (Math.cos(toP) * radial + Math.cos(tang) * 0.6) * sp * dt;
        if (Math.random() < dt * 0.25) this.strafe *= -1;
        if (d < 4 && this.cd < 1.2) { this.setState('blink'); this.telegraph(true); this.sys.fx.dust(this.pos.clone(), 4, 0.8, 2); break; }
        if (this.cd <= 0 && d < 22 && this.takeToken()) { this.setState('windup'); this.telegraph(true); this.glyph.visible = true; this.sys.audio.combat('tele_cast'); }
        break;
      }
      case 'windup': {
        const T = 1.0 / aggr;
        this.glyph.rotation.z += dt * 9; this.glyph.scale.setScalar(1.6 - (this.t / T) * 0.6);
        this.orb.scale.setScalar(1 + (this.t / T) * 1.5);
        if (this.t > T) {
          this.telegraph(false); this.cleanupTelegraph();
          const from = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 0.6, 1.2 + this.body.position.y, Math.cos(this.yaw) * 0.6));
          const n = this.mods.aggr > 1.1 ? 5 : 3;
          for (let i = 0; i < n; i++) {
            const a = toP + (i - (n - 1) / 2) * 0.28;
            this.sys.projectiles.spawn({ pos: from.clone(), dir: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), speed: 10, homing: 1.1, dmg: 1 * this.mods.dmg, owner: this, life: 3.2 });
          }
          this.sys.audio.combat('cast'); this.setState('recover'); this.releaseToken();
        }
        break;
      }
      case 'blink': {
        if (this.t > 0.35) {
          this.telegraph(false);
          const a = toP + Math.PI + rand(-1, 1);
          this.sys.fx.dust(this.pos.clone(), 6, 1, 3);
          this.pos.x = this.sys.playerPos.x - Math.sin(a) * -9; this.pos.z = this.sys.playerPos.z - Math.cos(a) * -9;
          this.sys.fx.dust(this.pos.clone(), 6, 1, 3); this.sys.audio.combat('blink');
          this.setState('stalk'); this.cd = Math.max(this.cd, 1.4);
        }
        break;
      }
      case 'recover': if (this.t > 0.8) { this.setState('stalk'); this.cd = rand(2.2, 3.4) / aggr; } break;
    }
  }
}

// -------------------------------------------------------------- Glass Warden (elite mini-boss)
// Toll-keeper construct with a glass blade arm. Three-swing combo, telegraphed dash, quake ring.
export class Warden extends Enemy {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(440, 1.1, 3.8); this.poise = 150;
    this.state = 'idle'; this.combo = 0; this.phase = 1; this.summoned = false;
    if (this.mountModel()) return;
    const M = this.model('warden');
    if (M) { this.legs = [M.legL, M.legR]; this.bladeArm = M.bladeArm; this.offArm = M.offArm; return; }
    const stone = inkMaterial({ color: 0xc9b2a0, flat: true, space: 'object' });
    const dark = inkMaterial({ color: 0x5a4650, flat: true, space: 'object' });
    const glass = inkMaterial({ color: 0x9fd6e6, flat: true, space: 'object', hatchScale: 0.6 });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 1.6, 6), stone); torso.position.y = 2.3;
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.3, 6), inkMaterial({ color: 0xe0405a, flat: true, space: 'object' })); belt.position.y = 1.55;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), stone); head.position.y = 3.45; head.scale.y = 1.3;
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.08), this.eyeMat); eye.position.set(0, 3.5, 0.38);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.6, 4), glass); crown.position.y = 4.05;
    this.legs = [-1, 1].map((sd) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.5, 0.55), dark); l.position.set(sd * 0.42, 0.75, 0); return l; });
    this.bladeArm = new THREE.Group(); this.bladeArm.position.set(1.05, 2.8, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.0, 0.45), stone); arm.position.y = -0.45;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 2.6), glass); blade.position.set(0, -0.95, 1.2);
    this.bladeArm.add(arm, blade);
    this.offArm = new THREE.Group(); this.offArm.position.set(-1.05, 2.8, 0);
    const oarm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.3, 0.5), stone); oarm.position.y = -0.6; this.offArm.add(oarm);
    for (const m of [torso, belt, head, eye, crown, ...this.legs, arm, blade, oarm]) { m.castShadow = true; }
    this.body.add(torso, belt, head, eye, crown, ...this.legs, this.bladeArm, this.offArm);
    this.state = 'idle'; this.combo = 0; this.phase = 1; this.summoned = false;
  }
  /** v5: the basalt golem (golem.glb, stylised low-poly) — blue crystal growths, 18 humanoid clips, ~3.4x the player. */
  mountModel() {
    const G = this.model('golem', 3.4, { once: ['attack_light1', 'attack_light2', 'attack_light3', 'jump', 'land', 'hurt'] });
    if (!G) return false;
    this.legs = [G.legL, G.legR]; this.bladeArm = G.bladeArm; this.offArm = G.offArm;
    this.init(440, 1.5, 5.8); this.reach = 5.2;
    this.clipFor = (st, v) => ({
      idle: ['idle', 1], stalk: v > 0.4 ? ['walk', THREE.MathUtils.clamp(v / 14, 0.25, 0.9)] : ['idle_armed', 1],   // stride matched to 3.4x scale
      comboWind: ['charge', 1.4], comboHit: ['attack_light' + (1 + (this.combo % 3)), 1.1, 0.35],
      dashWind: ['charge', 1], dash: ['run', 0.7], quakeWind: ['jump', 0.7], recover: ['idle_armed', 1],
      stun: ['hurt', 0.6], spawn: ['idle', 1],
    })[st];
    return true;
  }
  guardFactor() { return this.state === 'stun' ? 1.3 : 1; }
  cleanupTelegraph() { this.sys.fx.remove(this.tele); this.tele = null; }
  pick() {
    const d = this.distToPlayer(), r = Math.random();
    if (d > 7) return r < 0.6 ? 'dashWind' : 'quakeWind';
    if (d < 3.6) return r < 0.7 ? 'comboWind' : 'quakeWind';
    return r < 0.45 ? 'dashWind' : r < 0.75 ? 'comboWind' : 'quakeWind';
  }
  update(dt) {
    this.t += dt;
    if (!this.baseUpdate(dt)) return;
    const d = this.distToPlayer(), toP = this.yawToPlayer();
    const aggr = this.mods.aggr * (this.phase === 2 ? 1.25 : 1);
    if (this.phase === 1 && this.hp < this.maxHp * 0.5) {
      this.phase = 2; this.sys.onElitePhase(this);
      if (!this.summoned) { this.summoned = true; this.sys.spawnExtra('skitterer', this.pos, 2); }
    }
    const walk = (sp) => { this.legs[0].rotation.x = Math.sin(this.t * sp) * 0.35; this.legs[1].rotation.x = -Math.sin(this.t * sp) * 0.35; };
    switch (this.state) {
      case 'idle': if (d < 18) { this.setState('stalk'); this.cd = 1; } break;
      case 'stalk': {
        this.cd -= dt; this.turnTo(toP, 4, dt);
        if (d > 3) { const sp = 3.4 * Math.sqrt(aggr); this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt; walk(5); }
        this.bladeArm.rotation.x = -0.3;
        if (this.cd <= 0) { this.setState(this.pick()); this.telegraph(true); this.combo = 0; this.sys.audio.combat('tele_big'); }
        break;
      }
      case 'comboWind': {
        const T = (this.combo === 2 ? 0.65 : this.combo === 0 ? 0.55 : 0.35) / aggr;
        this.turnTo(toP, 6, dt);
        const sd = this.combo % 2 ? -1 : 1;
        this.bladeArm.rotation.set(-1.4, 1.4 * sd * Math.min(1, this.t / T), 0);
        if (this.t > T) { this.telegraph(false); this.setState('comboHit'); this.sys.audio.combat('swish_big'); this.didHit = false; }
        break;
      }
      case 'comboHit': {
        const sd = this.combo % 2 ? -1 : 1;
        this.bladeArm.rotation.set(-1.4, THREE.MathUtils.lerp(1.4 * sd, -1.6 * sd, Math.min(1, this.t / 0.16)), 0);
        this.pos.x += Math.sin(this.yaw) * 4 * dt; this.pos.z += Math.cos(this.yaw) * 4 * dt;
        if (!this.didHit && this.t > 0.06) {
          this.didHit = true;
          this.sys.fx.slash(this.pos.clone().setY(this.pos.y + this.height * 0.5), this.yaw, 2.4, (this.reach ?? 3.6) - 0.4, 0, 0x9fd6e6);
          const front = Math.abs(angDiff(toP, this.yaw)) < 1.3;
          if (d < (this.reach ?? 4.2) && front) { const r = this.hitPlayer({ dmg: this.combo === 2 ? 3 : 2, from: this.pos.clone(), knock: this.combo === 2 ? 10 : 6 }); if (r === 'parry') { this.stagger(1.2); break; } }
        }
        if (this.t > 0.3) { this.combo++; if (this.combo < 3) { this.setState('comboWind'); this.telegraph(true); } else { this.setState('recover'); } }
        break;
      }
      case 'dashWind': {
        const T = 0.8 / aggr;
        if (this.t < T * 0.7) this.turnTo(toP, 8, dt);
        if (!this.tele && this.t > 0.05) this.tele = { lane: this.sys.fx.lane(this.pos, this.yaw, 16, 2.2, T) };
        if (this.tele?.lane) { this.tele.lane.position.set(this.pos.x, heightAt(this.pos.x, this.pos.z) + 0.12, this.pos.z); this.tele.lane.rotation.y = this.yaw + Math.PI; }
        this.bladeArm.rotation.set(-1.57, 0, 0); this.body.rotation.x = 0.2;
        if (this.t > T) { this.telegraph(false); this.sys.fx.remove(this.tele?.lane); this.tele = null; this.setState('dash'); this.didHit = false; this.sys.audio.combat('dash'); }
        break;
      }
      case 'dash': {
        const sp = 16;
        this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt;
        if (Math.random() < 0.5) this.sys.fx.dust(this.pos.clone(), 1, 1, 1);
        if (!this.didHit && d < 1.8) { this.didHit = true; const r = this.hitPlayer({ dmg: 2, from: this.pos.clone(), knock: 11, launch: 6 }); if (r === 'parry') { this.stagger(1.8); break; } }
        if (this.t > 0.6 || Math.hypot(this.pos.x - this.sys.encCenter.x, this.pos.z - this.sys.encCenter.z) > 30) { this.body.rotation.x = 0; this.setState('recover'); }
        break;
      }
      case 'quakeWind': {
        const T = 0.95 / aggr;
        this.body.position.y = Math.sin(Math.min(1, this.t / T) * Math.PI * 0.5) * 1.6;
        if (!this.tele) this.tele = this.sys.fx.telegraph(this.pos.x, this.pos.z, 2.5, T);
        if (this.t > T) {
          this.telegraph(false); this.cleanupTelegraph(); this.body.position.y = 0;
          this.sys.fx.shock(this.pos.x, this.pos.z, 10, 0.8); this.sys.fx.dust(this.pos.clone(), 10, 1.6, 6);
          this.sys.audio.combat('slam_big'); this.sys.shake(0.5, this.pos);
          this.sys.addShockwave({ x: this.pos.x, z: this.pos.z, r: 0.5, maxR: 10, speed: 12.5, band: 0.9, dmg: 2 * this.mods.dmg, owner: this });
          this.setState('recover');
        }
        break;
      }
      case 'recover':
        this.bladeArm.rotation.set(-0.3, 0, 0);
        if (this.t > 1.0 / Math.sqrt(aggr)) { this.setState('stalk'); this.cd = rand(0.8, 1.6) / aggr; }
        break;
    }
  }
}

// -------------------------------------------------------------- The Necromancer (final boss)
// Warden AI (three-swing scythe combo, quake ring, phase-2 summons) with the dash swapped for a
// homing bone-orb volley like the dust-casters', and a short blink when you crowd it.
export class Necromancer extends Warden {
  constructor(sys, def, mods) {
    super(sys, def, mods);
    this.init(720, 1.0, 2.9); this.poise = 170; this.knockScale = 0.1; this.name = 'The Necromancer';
    this.eyeIdle = 0x8ff0c8; this.eyeMat.color.set(this.eyeIdle);
  }
  mountModel() {
    // v5: stylised low-poly rig (canonical humanoid clips + cast / roar), all at ~natural speed
    const N = this.model('necro', 1.3, { once: ['attack_light1', 'attack_light2', 'attack_heavy', 'cast', 'roar', 'jump', 'hurt'] });
    if (!N) return false;
    this.legs = [N.legL, N.legR]; this.bladeArm = N.bladeArm; this.offArm = N.offArm;
    this.clipFor = (st, v) => ({
      idle: ['idle_armed', 1], stalk: v > 0.4 ? ['walk', THREE.MathUtils.clamp(v / 5.4, 0.45, 1)] : ['idle_armed', 1],
      comboWind: ['charge', 1], comboHit: [this.combo === 2 ? 'attack_heavy' : this.combo % 2 ? 'attack_light2' : 'attack_light1', this.combo === 2 ? 1.6 : 1.3, this.combo === 2 ? 0.3 : 0.1],
      castWind: ['cast', 1.1], dashWind: ['cast', 1.1], dash: ['walk', 1.2],
      quakeWind: ['jump', 0.9], recover: ['idle_armed', 1], stun: ['hurt', 1], spawn: ['roar', 1],
    })[st];
    return true;
  }
  pick() {
    const d = this.distToPlayer(), r = Math.random();
    if (d > 7) return r < 0.7 ? 'castWind' : 'quakeWind';
    if (d < 3.6) return r < 0.65 ? 'comboWind' : 'quakeWind';
    return r < 0.45 ? 'castWind' : r < 0.75 ? 'comboWind' : 'quakeWind';
  }
  update(dt) {
    super.update(dt);
    if (this.dead || this.state !== 'castWind') return;
    const aggr = this.mods.aggr * (this.phase === 2 ? 1.25 : 1), T = 1.1 / aggr, toP = this.yawToPlayer();
    this.turnTo(toP, 6, dt);
    if (this.t > T) {
      this.telegraph(false);
      const from = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 0.9, 2.2, Math.cos(this.yaw) * 0.9));
      const n = this.phase === 2 ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const a = toP + (i - (n - 1) / 2) * 0.22;
        this.sys.projectiles.spawn({ pos: from.clone(), dir: new THREE.Vector3(Math.sin(a), -0.05, Math.cos(a)), speed: 11, homing: 0.9, dmg: 1 * this.mods.dmg, owner: this, life: 3.4, scale: 1.2 });
      }
      this.sys.audio.combat('cast'); this.setState('recover');
    }
  }
}

// -------------------------------------------------------------- projectiles
export class Projectiles {
  constructor(sys) {
    this.sys = sys; this.list = [];
    this.geo = new THREE.IcosahedronGeometry(0.28, 0);
    this.mat = inkMaterial({ color: 0xf0a050, flat: true, space: 'object' });
    this.matR = inkMaterial({ color: 0x9fd6e6, flat: true, space: 'object' });
  }
  spawn(p) {
    const m = new THREE.Mesh(this.geo, this.mat); m.castShadow = true; m.position.copy(p.pos); m.scale.setScalar(p.scale ?? 1);
    this.sys.scene.add(m);
    this.list.push({ ...p, vel: p.dir.clone().multiplyScalar(p.speed), mesh: m, t: 0, reflected: false, radius: 0.35 * (p.scale ?? 1) });
  }
  update(dt) {
    const pp = this.sys.playerCenter;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.t += dt;
      if (!p.reflected && p.homing && p.t < 1.1) {
        tmp.subVectors(pp, p.mesh.position); tmp.y *= 0.4; tmp.normalize().multiplyScalar(p.speed);
        p.vel.lerp(tmp, Math.min(1, p.homing * dt));
      }
      if (p.gravity) p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt); p.mesh.rotation.x += dt * 8; p.mesh.rotation.y += dt * 5;
      const ground = heightAt(p.mesh.position.x, p.mesh.position.z);
      let kill = p.t > p.life || p.mesh.position.y < ground - 0.1;
      if (!kill && !p.reflected && p.mesh.position.distanceTo(pp) < p.radius + 0.55) {
        const r = this.sys.hitPlayer({ dmg: p.dmg, from: p.mesh.position.clone().sub(p.vel), knock: 4, projectile: true }, p.owner);
        if (r === 'parry' || (r === 'block' && this.sys.diff.label === 'Easy')) {
          // bounce it back at its owner
          p.reflected = true; p.mesh.material = this.matR; p.t = 0; p.life = 2;
          const target = p.owner?.center ?? p.mesh.position.clone().sub(p.vel);
          p.vel.subVectors(target, p.mesh.position).normalize().multiplyScalar(18);
        } else if (r !== 'dodged') kill = true;
      }
      if (!kill && p.reflected) {
        for (const e of this.sys.hittables()) {
          if (e.pos.distanceTo(p.mesh.position) < e.r + p.radius) { this.sys.damageTarget(e, { dmg: 28, poise: 30, knock: 4, reflected: true }, p.mesh.position); kill = true; break; }
        }
      }
      if (kill) { this.sys.fx.dust(p.mesh.position.clone(), 3, 0.6, 2); this.sys.scene.remove(p.mesh); this.list.splice(i, 1); }
    }
  }
  clear() { for (const p of this.list) this.sys.scene.remove(p.mesh); this.list.length = 0; }
}

export const ENEMY_TYPES = { skitterer: Skitterer, stalker: Stalker, sentinel: Sentinel, caster: Caster, warden: Warden, necromancer: Necromancer };
