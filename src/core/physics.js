import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Thin wrapper around a Rapier world plus helpers to build static colliders
// from simple shapes or from three.js meshes. Dynamic bodies are linked to
// meshes and synced every frame.
export class Physics {
  static async create() {
    await RAPIER.init();
    return new Physics();
  }

  constructor() {
    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: CONFIG.physics.gravity, z: 0 });
    this.world.timestep = CONFIG.physics.fixedDt;
    this.dynamic = []; // { body, mesh, prevPos, prevQuat }
  }

  _fixed(pos, quat) {
    const d = RAPIER.RigidBodyDesc.fixed().setTranslation(pos.x, pos.y, pos.z);
    if (quat) d.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    return this.world.createRigidBody(d);
  }

  addBox(pos, halfExtents, quat = null, friction = 0.8) {
    const body = this._fixed(pos, quat);
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z).setFriction(friction), body);
    return body;
  }

  addCylinder(pos, halfHeight, radius, quat = null) {
    const body = this._fixed(pos, quat);
    this.world.createCollider(RAPIER.ColliderDesc.cylinder(halfHeight, radius), body);
    return body;
  }

  /** Static convex hull from a mesh's world-space vertices. */
  addHullFromMesh(mesh) {
    mesh.updateWorldMatrix(true, false);
    const pts = worldVertices(mesh);
    const desc = RAPIER.ColliderDesc.convexHull(pts);
    if (!desc) return null;
    return this.world.createCollider(desc, this._fixed(new THREE.Vector3()));
  }

  /** Static heightfield centred on the origin: n x n cells over size x size metres, h(x, z) in metres. */
  addHeightfield(nrows, ncols, size, h) {
    const heights = new Float32Array((nrows + 1) * (ncols + 1));
    // column-major: index = col * (nrows + 1) + row; rows run along +Z, columns along +X
    for (let c = 0; c <= ncols; c++) {
      const x = -size / 2 + (c / ncols) * size;
      for (let r = 0; r <= nrows; r++) heights[c * (nrows + 1) + r] = h(x, -size / 2 + (r / nrows) * size);
    }
    return this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(nrows, ncols, heights, { x: size, y: 1, z: size }).setFriction(0.9),
      this._fixed(new THREE.Vector3()));
  }

  /** Static triangle mesh collider from a mesh's world-space geometry. */
  addTrimeshFromMesh(mesh) {
    mesh.updateWorldMatrix(true, false);
    const pts = worldVertices(mesh);
    const g = mesh.geometry;
    let idx;
    if (g.index) idx = new Uint32Array(g.index.array);
    else { idx = new Uint32Array(pts.length / 3); for (let i = 0; i < idx.length; i++) idx[i] = i; }
    return this.world.createCollider(RAPIER.ColliderDesc.trimesh(pts, idx).setFriction(0.9),
      this._fixed(new THREE.Vector3()));
  }

  /** Dynamic body linked to a mesh. shape: 'box' | 'ball' | 'hull' */
  addDynamic(mesh, shape, opts = {}) {
    const p = mesh.position, q = mesh.quaternion;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.3).setAngularDamping(0.6).setCcdEnabled(true));
    let desc;
    if (shape === 'box') desc = RAPIER.ColliderDesc.cuboid(opts.hx, opts.hy, opts.hz);
    else if (shape === 'ball') desc = RAPIER.ColliderDesc.ball(opts.r);
    else desc = RAPIER.ColliderDesc.convexHull(localVertices(mesh));
    desc.setDensity(opts.density ?? 300).setFriction(opts.friction ?? 0.7).setRestitution(opts.restitution ?? 0.05);
    this.world.createCollider(desc, body);
    this.dynamic.push({ body, mesh, prevPos: p.clone(), prevQuat: q.clone(), home: { p: p.clone(), q: q.clone() } });
    return body;
  }

  step() {
    for (const d of this.dynamic) {
      d.prevPos.copy(d.mesh.userData.physPos ?? d.mesh.position);
      d.prevQuat.copy(d.mesh.userData.physQuat ?? d.mesh.quaternion);
    }
    this.world.step();
    for (const d of this.dynamic) {
      const t = d.body.translation(), r = d.body.rotation();
      d.mesh.userData.physPos = new THREE.Vector3(t.x, t.y, t.z);
      d.mesh.userData.physQuat = new THREE.Quaternion(r.x, r.y, r.z, r.w);
      // Props that fall out of the world go back home.
      if (t.y < CONFIG.player.killY) {
        d.body.setTranslation(d.home.p, true); d.body.setRotation(d.home.q, true);
        d.body.setLinvel({ x: 0, y: 0, z: 0 }, true); d.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
  }

  /** Interpolate dynamic meshes between the last two physics states. */
  syncMeshes(alpha) {
    for (const d of this.dynamic) {
      if (!d.mesh.userData.physPos) continue;
      d.mesh.position.lerpVectors(d.prevPos, d.mesh.userData.physPos, alpha);
      d.mesh.quaternion.slerpQuaternions(d.prevQuat, d.mesh.userData.physQuat, alpha);
    }
  }
}

function worldVertices(mesh) {
  const pos = mesh.geometry.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}
function localVertices(mesh) {
  const pos = mesh.geometry.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).multiply(mesh.scale);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}
