import * as THREE from 'three';
import { CONFIG } from '../config.js';

/** Orbit camera around the player with smoothing and collision (sphere cast). */
export class ThirdPersonCamera {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.yaw = 0;              // yaw 0: camera sits at +z, looking toward -z
    this.pitch = -0.25;
    this.distance = CONFIG.camera.distance;
    this.wantDistance = CONFIG.camera.distance;
    this.curDistance = this.distance;
    this.focus = new THREE.Vector3();
    this.excludeCollider = null;
    this._ball = new physics.RAPIER.Ball(0.25);
  }

  rotate(dx, dy) {
    const c = CONFIG.camera;
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, c.minPitch, c.maxPitch);
  }

  zoom(delta) {
    const c = CONFIG.camera;
    this.wantDistance = THREE.MathUtils.clamp(this.wantDistance + delta, 2.5, c.maxDistance);
  }

  /** Unit forward/right on the ground plane for camera-relative movement. */
  groundBasis(fwd, right) {
    fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    right.set(-fwd.z, 0, fwd.x);
  }

  snap(target) { this.focus.copy(target).y += CONFIG.camera.height; this.update(1, target, true); }

  update(dt, playerFeet, instant = false) {
    const c = CONFIG.camera;
    const goal = new THREE.Vector3(playerFeet.x, playerFeet.y + c.height, playerFeet.z);
    const k = instant ? 1 : 1 - Math.exp(-c.followLerp * dt);
    this.focus.lerp(goal, k);
    // vertical follow a bit lazier to keep jumps readable
    this.focus.y += (goal.y - this.focus.y) * (instant ? 1 : 1 - Math.exp(-6 * dt)) * 0;

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      -Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch));

    // collision: shape-cast a small ball from focus toward the desired camera spot
    let allowed = this.wantDistance;
    const R = this.physics.RAPIER;
    const hit = this.physics.world.castShape(
      { x: this.focus.x, y: this.focus.y, z: this.focus.z }, { x: 0, y: 0, z: 0, w: 1 },
      { x: dir.x, y: dir.y, z: dir.z }, this._ball, 0, this.wantDistance, true,
      R.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, this.excludeCollider);
    if (hit) allowed = Math.max(c.minDistance, hit.time_of_impact - 0.05);
    // pull in fast, ease out slowly
    const kk = allowed < this.curDistance ? 1 - Math.exp(-30 * dt) : 1 - Math.exp(-3 * dt);
    this.curDistance += (allowed - this.curDistance) * (instant ? 1 : kk);

    this.camera.position.copy(this.focus).addScaledVector(dir, this.curDistance);
    this.camera.lookAt(this.focus);
  }
}
