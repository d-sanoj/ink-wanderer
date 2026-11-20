import * as THREE from 'three';
import { CONFIG } from '../config.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

/**
 * Rapier kinematic character controller: camera-relative movement, run,
 * jump with coyote time + buffering, gravity, slope limit + sliding,
 * auto-step, snap-to-ground, pushes dynamic bodies, fall damage/respawn.
 * Runs at the fixed physics rate; exposes an interpolated position for rendering.
 */
export class CharacterController {
  constructor(physics, spawn) {
    const R = (this.R = physics.RAPIER);
    const P = (this.cfg = CONFIG.player);
    this.physics = physics;
    this.world = physics.world;
    this.body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z));
    this.collider = this.world.createCollider(R.ColliderDesc.capsule(P.halfHeight, P.radius).setFriction(0), this.body);

    const kcc = (this.kcc = this.world.createCharacterController(0.03));
    kcc.setUp({ x: 0, y: 1, z: 0 });
    kcc.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(P.maxSlopeClimbDeg));
    kcc.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(P.minSlopeSlideDeg));
    kcc.enableAutostep(P.stepHeight, P.stepMinWidth, false);
    kcc.enableSnapToGround(P.snapToGround);
    kcc.setSlideEnabled(true);
    kcc.setApplyImpulsesToDynamicBodies(true);
    kcc.setCharacterMass(P.mass);

    this.pos = new THREE.Vector3().copy(spawn);
    this.prevPos = this.pos.clone();
    this.vel = new THREE.Vector3();   // horizontal velocity in x/z, vertical in y
    this.grounded = false;
    this.steep = false;
    this.groundNormal = new THREE.Vector3(0, 1, 0);
    this.timeSinceGrounded = 0;
    this.jumpBufferTimer = 0;
    this.jumping = false;
    this.fallStartY = spawn.y;
    this.landTimer = 0;
    this.safePos = spawn.clone();
    this.safeTimer = 0;
    this.respawning = 0;
    this.facing = 0;
    this.prevFacing = 0;
    this.animSpeed = 0;      // smoothed horizontal speed for animation (no per-step flicker)
    this._loco = 'idle';     // locomotion state with hysteresis
    this.events = { onLand: null, onFatalFall: null, onJump: null };
    this.lastFall = 0;
  }

  get feetOffset() { return this.cfg.halfHeight + this.cfg.radius; }

  /**
   * @param {number} dt fixed step
   * @param {{move:THREE.Vector2, run:boolean, jumpPressed:boolean}} input move is already camera-relative (x,z)
   */
  step(dt, input) {
    const P = this.cfg;
    this.prevPos.copy(this.pos);
    if (this.respawning > 0) { this.respawning -= dt; return; }

    if (input.jumpPressed) this.jumpBufferTimer = P.jumpBuffer; else this.jumpBufferTimer -= dt;
    this.landTimer = Math.max(0, this.landTimer - dt);

    // ---- horizontal: accelerate toward target velocity ----
    const stagger = this.landTimer > 0 ? 0.35 : 1;
    const speed = (input.run ? P.runSpeed : P.walkSpeed) * stagger;
    const target = tmp.set(input.move.x, 0, input.move.y).multiplyScalar(speed);
    const accel = this.grounded ? P.accelGround : P.accelAir;
    const k = 1 - Math.exp(-accel * dt);
    if (input.forceVel) { this.vel.x = input.forceVel.x; this.vel.z = input.forceVel.z; }
    else { this.vel.x += (target.x - this.vel.x) * k; this.vel.z += (target.z - this.vel.z) * k; }

    // ---- jump (coyote + buffer) ----
    const canJump = this.timeSinceGrounded <= P.coyoteTime && !this.jumping && !this.steep;
    if (this.jumpBufferTimer > 0 && canJump) {
      this.vel.y = P.jumpVelocity;
      this.jumping = true;
      this.jumpBufferTimer = 0;
      this.timeSinceGrounded = Infinity;
      this.events.onJump?.();
    }

    // ---- gravity + steep slope sliding ----
    this.vel.y += CONFIG.physics.gravity * dt;
    if (this.steep) {
      // slide down the slope: gravity projected on the surface
      const n = this.groundNormal;
      const down = tmp.set(0, -1, 0).addScaledVector(n, n.y).normalize();
      this.vel.x += down.x * P.slideAccel * dt;
      this.vel.z += down.z * P.slideAccel * dt;
    }
    if (this.grounded && !this.steep && this.vel.y < 0) this.vel.y = -2; // keep pressed to ground

    const desired = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt };
    this.kcc.computeColliderMovement(this.collider, desired, this.R.QueryFilterFlags.EXCLUDE_SENSORS);
    const mv = this.kcc.computedMovement();
    const wasGrounded = this.grounded;
    const groundedKcc = this.kcc.computedGrounded();

    // ground probe: normal under the feet (for slope sliding)
    this._probeGround();
    this.grounded = groundedKcc && !this.steep;

    // bonk head on ceilings
    if (this.vel.y > 0 && mv.y < desired.y * 0.5) this.vel.y = 0;
    // NOTE: we intentionally do not feed the collision-resolved movement back into
    // vel.x/z on the ground: doing so kills Rapier's auto-step and ramp entry.
    this.actualSpeed = Math.hypot(mv.x, mv.z) / dt;
    // contact jitter on the heightfield / auto-step makes the raw per-step speed noisy: smooth it for
    // animation state + clip time-scale so walk/run do not flicker and clips do not stutter
    this.animSpeed += (this.actualSpeed - this.animSpeed) * (1 - Math.exp(-14 * dt));
    if (!this.grounded && dt > 0) { // in the air, walls do absorb momentum
      const keep = 0.25;
      this.vel.x = this.vel.x * keep + (mv.x / dt) * (1 - keep);
      this.vel.z = this.vel.z * keep + (mv.z / dt) * (1 - keep);
    }

    this.pos.x += mv.x; this.pos.y += mv.y; this.pos.z += mv.z;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });

    // ---- landing / fall tracking ----
    if (this.grounded) {
      if (!wasGrounded) {
        const fell = this.fallStartY - this.pos.y;
        this.lastFall = fell;
        if (fell > P.fatalFallHeight) { this._fatal(); return; }
        if (fell > P.hardLandingHeight) this.landTimer = 0.35;
        this.events.onLand?.(fell);
      }
      this.timeSinceGrounded = 0;
      this.jumping = false;
      this.fallStartY = this.pos.y;
      this.safeTimer += dt;
      if (this.safeTimer > 0.5 && this.groundNormal.y > 0.9) { this.safePos.copy(this.pos); this.safeTimer = 0; }
    } else {
      this.timeSinceGrounded += dt;
      // sliding down a steep slope is not falling
      this.fallStartY = this.steep ? this.pos.y : Math.max(this.fallStartY, this.pos.y);
      if (this.pos.y < P.killY) this._fatal();
    }
  }

  _probeGround() {
    const R = this.R;
    const ray = new R.Ray({ x: this.pos.x, y: this.pos.y - this.feetOffset + 0.3, z: this.pos.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(ray, 0.7, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.collider);
    if (hit) {
      this.groundNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      const ang = this.groundNormal.angleTo(UP);
      this.steep = ang > THREE.MathUtils.degToRad(this.cfg.minSlopeSlideDeg);
    } else {
      this.groundNormal.set(0, 1, 0);
      this.steep = false;
    }
  }

  _fatal() {
    this.events.onFatalFall?.();
    this.respawning = 0.9;
    this.teleport(this.safePos);
  }

  teleport(p) {
    this.pos.copy(p); this.prevPos.copy(p); this.animSpeed = 0; this._smoothY = undefined;
    this.vel.set(0, 0, 0);
    this.fallStartY = p.y;
    this.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
  }

  /** Interpolated feet position for rendering (no smoothing; cameras / teleports use this). */
  renderFeet(alpha, out) {
    return out.lerpVectors(this.prevPos, this.pos, alpha).setY(out.y - this.feetOffset);
  }

  /**
   * Feet position for the character model: interpolated between fixed steps, plus a short critically
   * damped filter on Y while grounded so the capsule's contact offset / snap-to-ground on the heightfield
   * and auto-steps don't make the body pop up and down.
   */
  visualFeet(alpha, dt, out) {
    this.renderFeet(alpha, out);
    const y = out.y;
    if (this._smoothY === undefined || !this.grounded || Math.abs(y - this._smoothY) > 0.6) { this._smoothY = y; this._vy = 0; }
    else {
      const w = 22, x = this._smoothY - y;   // critically damped spring toward the physics height
      this._vy += (-w * w * x - 2 * w * this._vy) * dt;
      this._smoothY += this._vy * dt;
      if (this._smoothY < y - 0.08) this._smoothY = y - 0.08;   // never sink visibly into the ground
    }
    out.y = this._smoothY;
    return out;
  }

  /** Interpolated facing for rendering. */
  renderFacing(alpha) {
    let d = this.facing - this.prevFacing; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 1.2) return this.facing;   // scripted snap
    return this.prevFacing + d * alpha;
  }

  get horizontalSpeed() { return this.actualSpeed ?? 0; }

  animState() {
    if (this.landTimer > 0) return 'land';
    if (!this.grounded && this.timeSinceGrounded > 0.08) return this.vel.y > 0 ? 'jump' : 'fall';
    const s = this.animSpeed, mid = (this.cfg.walkSpeed + this.cfg.runSpeed) / 2, L = this._loco;
    // hysteresis: entering a faster state needs a clear margin, leaving it needs a clear drop
    if (L === 'run') this._loco = s < mid - 0.8 ? (s > 0.4 ? 'walk' : 'idle') : 'run';
    else if (L === 'walk') this._loco = s > mid + 0.1 ? 'run' : s < 0.35 ? 'idle' : 'walk';
    else this._loco = s > mid + 0.1 ? 'run' : s > 0.7 ? 'walk' : 'idle';
    return this._loco;
  }
}
