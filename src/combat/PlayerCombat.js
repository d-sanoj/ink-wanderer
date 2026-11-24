import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';

// Player combat state machine: light chain, heavy, charged slash, dodge roll with
// i-frames, block + parry window, stamina, half-heart health, hurt/knockback.
// Movement during moves is expressed as a forced velocity the controller obeys.

export const MOVES = {
  light1: { dur: 0.42, hit: [0.11, 0.21], dmg: 10, reach: 2.3, arc: 120, lunge: 3.2, stamina: 8, next: 'light2', cancel: 0.25, poise: 8, knock: 2.5, swing: [-1.2, 1.1], anim: 'attack_light1' },
  light2: { dur: 0.42, hit: [0.1, 0.2], dmg: 11, reach: 2.3, arc: 130, lunge: 3.2, stamina: 8, next: 'light3', cancel: 0.25, poise: 8, knock: 2.5, swing: [1.2, -1.1], anim: 'attack_light2' },
  light3: { dur: 0.62, hit: [0.16, 0.3], dmg: 16, reach: 2.6, arc: 200, lunge: 4.5, stamina: 12, next: null, cancel: 0.45, poise: 18, knock: 6, swing: [-2.2, 2.4], spin: true, anim: 'attack_light3' },
  heavy:  { dur: 0.86, hit: [0.38, 0.5], dmg: 26, reach: 2.8, arc: 150, lunge: 5, stamina: 22, next: null, cancel: 0.65, poise: 45, knock: 9, swing: [-0.2, 0.2], overhead: true, guardBreak: true, anim: 'attack_heavy' },
  charged:{ dur: 0.72, hit: [0.1, 0.3], dmg: 46, reach: 3.6, arc: 360, lunge: 6, stamina: 30, next: null, cancel: 0.6, poise: 80, knock: 12, swing: [-3.1, 3.1], spin: true, guardBreak: true, anim: 'attack_charged' },
};
const DODGE = { dur: 0.46, iframes: [0, 0.34], speed: 12, stamina: 18 };
const PARRY_WINDOW = 0.2;

export class PlayerCombat {
  constructor(player, controller, sys) {
    this.player = player; this.controller = controller; this.sys = sys;
    this.maxHearts = 3; this.hp = 6;
    this.staminaMax = 100; this.stamina = 100; this.staminaDelay = 0;
    this.hasCharged = false;
    this.state = 'free'; this.t = 0; this.move = null; this.hitSet = new Set();
    this.queued = null; this.invuln = 0; this.blockT = 0; this.blocking = false;
    this.chargeT = 0; this.heavyHeld = false;
    this.knock = new THREE.Vector2(); this.dodgeDir = new THREE.Vector2();
    this.hurtT = 0; this.dead = false;
    this.lastLightT = 0;
    this._buildBlade();
  }

  _buildBlade() {
    if (this.player.blade) {
      // real Strut Blade model rides the hand / back sockets and is posed by the clips;
      // keep a detached dummy so the procedural fallback code below stays harmless.
      this.blade = new THREE.Group(); this.bladeTip = this.player.bladeTip;
      return;
    }
    // fallback "strut blade": a glider strut sharpened into a sword (clearly a stand-in)
    const pivot = new THREE.Group(); pivot.position.set(0.42, 1.05, 0.05);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 6), inkMaterial({ color: 0x3a2a30, space: 'object' }));
    grip.rotation.x = Math.PI / 2; grip.position.z = 0.05;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.06), inkMaterial({ color: 0xf2c14e, space: 'object' }));
    guard.position.z = 0.19;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.025, 1.05), inkMaterial({ color: 0xf7efe2, space: 'object', hatchScale: 0.5 }));
    blade.position.z = 0.73;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 4), inkMaterial({ color: 0xf7efe2, space: 'object' }));
    tip.rotation.x = Math.PI / 2; tip.position.z = 1.34;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 1.0), inkMaterial({ color: 0xe0405a, space: 'object' }));
    edge.position.set(0.04, 0, 0.73);
    for (const m of [grip, guard, blade, tip, edge]) { m.castShadow = true; pivot.add(m); }
    this.blade = pivot; this.bladeTip = tip;
    this.player.modelSlot.add(pivot);
    this.restPose();
  }
  restPose() { this.blade.rotation.set(2.5, 0.15, 0); this.blade.position.set(0.42, 1.0, -0.05); }

  animState() {
    switch (this.state) {
      case 'attack': return this.move.anim;
      case 'free': return null;
      default: return this.state; // dodge | block | charge | hurt | dead
    }
  }
  get busy() { return this.state !== 'free' && this.state !== 'block'; }
  get canAct() { return !this.dead && (this.state === 'free' || this.state === 'block'); }
  get isInvulnerable() { return this.invuln > 0 || (this.state === 'dodge' && this.t >= DODGE.iframes[0] && this.t <= DODGE.iframes[1]); }

  reset(full = true) {
    this.state = 'free'; this.t = 0; this.move = null; this.dead = false; this.invuln = 1; this.knock.set(0, 0);
    if (full) { this.hp = this.maxHearts * 2; this.stamina = this.staminaMax; }
    this.restPose();
  }

  spend(n) { if (this.stamina <= 0) return false; this.stamina = Math.max(0, this.stamina - n); this.staminaDelay = 0.7; return true; }

  /** Inputs are edge events gathered by CombatSystem from Input. */
  handleInput(inp, moveWorld) {
    if (this.dead) return;
    if (inp.dodge && (this.canAct || (this.state === 'attack' && this.t > this.move.hit[1]))) this.startDodge(moveWorld);
    else if (inp.light) {
      if (this.canAct) { const chain = this.lastLightT < 0.35 && MOVES[this.lastMove]?.next; this.startAttack(chain || 'light1'); }
      else if (this.state === 'attack' && this.move.next) this.queued = this.move.next;
    }
    if (inp.heavyDown && this.canAct) { this.heavyHeld = true; this.chargeT = 0; if (!this.hasCharged) this.startAttack('heavy'); else this.state = 'charge', this.t = 0; }
    if (inp.heavyUp && this.state === 'charge') this.startAttack(this.chargeT > 0.65 ? 'charged' : 'heavy');
    if (!inp.heavyHeld) this.heavyHeld = false;
    // block
    if (inp.blockDown && this.canAct) { this.state = 'block'; this.blockT = 0; }
    if (this.state === 'block' && !inp.blockHeld) this.state = 'free';
  }

  startAttack(name) {
    const m = MOVES[name];
    if (this.stamina <= 0) { this.sys.audio.combat('empty'); this.state = 'free'; return; }
    this.spend(m.stamina);
    this.state = 'attack'; this.move = m; this.moveName = name; this.t = 0; this.hitSet.clear(); this.queued = null;
    this.sys.onPlayerSwing(this, m);
    this._swooshed = false;
  }

  startDodge(moveWorld) {
    if (!this.spend(DODGE.stamina)) { this.sys.audio.combat('empty'); return; }
    this.state = 'dodge'; this.t = 0;
    const f = this.controller.facing;
    if (moveWorld.lengthSq() > 0.04) this.dodgeDir.copy(moveWorld).normalize();
    else this.dodgeDir.set(-Math.sin(f), -Math.cos(f)); // back-step
    this.sys.audio.combat('dodge');
    this.sys.fx.dust(this.controller.renderFeet(1, new THREE.Vector3()), 4, 0.8, 2);
  }

  /**
   * Incoming attack. Returns 'parry' | 'block' | 'hit' | 'dodged'.
   * @param {{dmg:number, from:THREE.Vector3, knock?:number, unblockable?:boolean, parryable?:boolean, projectile?:boolean}} a
   */
  receive(a) {
    if (this.dead) return 'dodged';
    if (this.isInvulnerable) { if (this.state === 'dodge') this.sys.onPerfectDodge?.(); return 'dodged'; }
    const p = this.controller.pos;
    const toA = Math.atan2(a.from.x - p.x, a.from.z - p.z);
    let df = toA - this.controller.facing; df = Math.atan2(Math.sin(df), Math.cos(df));
    const facing = Math.abs(df) < 1.4;
    if (this.state === 'block' && facing && !a.unblockable) {
      const pw = PARRY_WINDOW * (this.sys.diff?.parryWindow ?? 1);
      if (this.blockT < pw && a.parryable !== false) { this.stamina = Math.min(this.staminaMax, this.stamina + 15); return 'parry'; }
      this.stamina -= a.dmg * 14; this.staminaDelay = 0.8;
      this.knock.set(p.x - a.from.x, p.z - a.from.z).normalize().multiplyScalar((a.knock ?? 4) * 0.5);
      this.hurtT = 0.12;
      if (this.stamina <= 0) { this.stamina = 0; this.state = 'hurt'; this.t = 0; this.hurtT = 0.8; return 'guardbreak'; }
      return 'block';
    }
    // big hits ignore half-blocks; take damage
    this.hp = Math.max(0, this.hp - Math.max(1, Math.round(a.dmg)));
    this.invuln = 0.75;
    this.knock.set(p.x - a.from.x, p.z - a.from.z); if (this.knock.lengthSq() < 1e-4) this.knock.set(0, 1);
    this.knock.normalize().multiplyScalar(a.knock ?? 6);
    if (a.launch) this.controller.vel.y = a.launch;
    this.state = 'hurt'; this.t = 0; this.hurtT = a.knock > 9 ? 0.7 : 0.38; this.move = null;
    if (this.hp <= 0) { this.dead = true; this.state = 'dead'; }
    return 'hit';
  }

  /** Fixed step. Returns movement override for the character controller. */
  step(dt, moveWorld) {
    this.invuln = Math.max(0, this.invuln - dt);
    this.lastLightT += dt;
    // stamina regen
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0 && this.state !== 'block') this.stamina = Math.min(this.staminaMax, this.stamina + 34 * (this.sys.diff?.staminaRegen ?? 1) * dt);
    else if (this.state === 'block') this.stamina = Math.min(this.staminaMax, this.stamina + 8 * dt);
    const out = { forceVel: null, moveScale: 1, canJump: this.state === 'free', faceYaw: null };
    const f = this.controller.facing;
    this.t += dt;
    switch (this.state) {
      case 'attack': {
        const m = this.move, u = this.t / m.dur;
        // lunge forward during wind-up into the hit window
        const lunge = this.t < m.hit[1] ? m.lunge * (1 - this.t / m.hit[1]) : 0;
        out.forceVel = { x: Math.sin(f) * lunge, z: Math.cos(f) * lunge };
        out.faceYaw = this.sys.lockYaw(); out.canJump = false;
        // blade swing animation
        const [a0, a1] = m.swing;
        const k = THREE.MathUtils.smoothstep(this.t, m.hit[0] - 0.06, m.hit[1]);
        if (m.overhead) { this.blade.rotation.set(THREE.MathUtils.lerp(-2.6, 0.6, k), 0, 0); this.blade.position.set(0.25, 1.3 - k * 0.3, 0.2); }
        else { this.blade.rotation.set(-0.05, THREE.MathUtils.lerp(a0, a1, k), Math.PI / 2 * 0.9 * Math.sign(a1 - a0)); this.blade.position.set(0.1, 1.05, 0.25); }
        if (m.spin && !this.player.katana) this.player.modelSlot.rotation.y = -k * Math.PI * 2 * (m === MOVES.charged ? 1 : 0.6);
        if (this.t >= m.hit[0] && this.t <= m.hit[1] + 1e-3) this.sys.resolvePlayerHits(this, m);
        if (!this._swooshed && this.t >= m.hit[0] - 0.03) { this._swooshed = true; this.sys.onPlayerSwoosh(this, m); }
        if (this.queued && this.t >= m.cancel) { this.lastMove = this.moveName; const q = this.queued; this.player.modelSlot.rotation.y = 0; this.startAttack(q); break; }
        if (u >= 1) { this.lastMove = this.moveName; this.lastLightT = 0; this.state = 'free'; this.player.modelSlot.rotation.y = 0; this.restPose(); }
        break;
      }
      case 'charge': {
        this.chargeT += dt; out.moveScale = 0.25; out.canJump = false; out.faceYaw = this.sys.lockYaw();
        this.blade.rotation.set(-0.3, -2.4, 1.2); this.blade.position.set(0.3, 1.0, -0.2);
        if (this.chargeT > 0.65 && !this._chargedCue) { this._chargedCue = true; this.sys.onChargeReady(this); }
        if (this.chargeT < 0.65) this._chargedCue = false;
        break;
      }
      case 'dodge': {
        const u = this.t / DODGE.dur;
        const sp = DODGE.speed * (1 - u * 0.75);
        out.forceVel = { x: this.dodgeDir.x * sp, z: this.dodgeDir.y * sp }; out.canJump = false;
        out.faceYaw = Math.atan2(this.dodgeDir.x, this.dodgeDir.y);
        if (!this.player.rig) { this.player.modelSlot.rotation.x = -u * Math.PI * 2; this.player.modelSlot.scale.setScalar(0.75 + 0.25 * Math.abs(Math.cos(u * Math.PI))); }
        if (u >= 1) { this.state = 'free'; this.player.modelSlot.rotation.x = 0; this.player.modelSlot.scale.setScalar(1); }
        break;
      }
      case 'block': {
        this.blockT += dt; out.moveScale = 0.35; out.canJump = false; out.faceYaw = this.sys.lockYaw();
        this.blade.rotation.set(-0.2, 1.45, 1.5); this.blade.position.set(0.0, 1.25, 0.35);
        break;
      }
      case 'hurt': case 'dead': {
        out.forceVel = { x: this.knock.x, z: this.knock.y }; out.canJump = false;
        this.knock.multiplyScalar(Math.exp(-dt * 6));
        if (this.state === 'hurt' && this.t > this.hurtT) { this.state = 'free'; this.restPose(); }
        if (this.state === 'dead' && !this.player.rig) this.player.modelSlot.rotation.x = Math.max(-Math.PI / 2, this.player.modelSlot.rotation.x - dt * 6);
        break;
      }
      default:
        if (this.knock.lengthSq() > 0.05 && this.state === 'free') { out.forceVel = null; this.knock.multiplyScalar(Math.exp(-dt * 8)); }
    }
    if (this.state === 'block' || (this.state === 'free' && this.hurtT > 0)) {
      this.hurtT = Math.max(0, this.hurtT - dt);
      if (this.knock.lengthSq() > 0.05) { out.forceVel = { x: this.knock.x, z: this.knock.y }; this.knock.multiplyScalar(Math.exp(-dt * 8)); }
    }
    if (this.state === 'free' && !this.dead) out.faceYaw = moveWorld.lengthSq() > 0.01 ? null : this.sys.lockYaw();
    return out;
  }
}
