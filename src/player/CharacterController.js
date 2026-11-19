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
    this.pos.copy(p); this.prevPos.copy(p);
    this.vel.set(0, 0, 0);
    this.fallStartY = p.y;
    this.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
  }

  /** Interpolated feet position for rendering. */
  renderFeet(alpha, out) {
    return out.lerpVectors(this.prevPos, this.pos, alpha).setY(out.y - this.feetOffset);
  }

  get horizontalSpeed() { return this.actualSpeed ?? 0; }

  animState() {
    if (this.landTimer > 0) return 'land';
    if (!this.grounded && this.timeSinceGrounded > 0.08) return this.vel.y > 0 ? 'jump' : 'fall';
    const s = this.horizontalSpeed;
    if (s > (this.cfg.walkSpeed + this.cfg.runSpeed) / 2 - 0.3) return 'run';
    if (s > 0.6) return 'walk';
    return 'idle';
  }
}
