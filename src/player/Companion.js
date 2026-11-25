import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { Animated, instance, hasModel } from '../models/assets.js';

/**
 * Moth flies at the traveller's shoulder or leads the wind guide.
 * Same model-slot pattern as Player: swap the placeholder via setModel().
 * Cutscenes can override its target with goTo(vec3) and release with follow().
 */
export class Companion {
  constructor(scene) {
    this.root = new THREE.Object3D(); this.root.name = 'companion';
    this.modelSlot = new THREE.Group(); this.root.add(this.modelSlot);
    scene.add(this.root);
    const flight = instance('moth-flight');
    const inst = !flight && hasModel('moth') ? instance('moth') : null;
    if (flight) {
      this.modelSlot.add(flight.scene);
      this.animation = new Animated(flight.scene, flight.clips);
      this.animation.play('Flying_Fixed', 0.05);
      this.placeholder = null;
    } else if (inst) {
      // moth.glb (tools/blender/build_props.py): folded-paper body, two wing pairs, brass lens, lantern
      inst.scene.scale.setScalar(1.6);
      this.modelSlot.add(inst.scene);
      this.parts = { wl: [inst.nodes.wingF_L, inst.nodes.wingH_L], wr: [inst.nodes.wingF_R, inst.nodes.wingH_R], lantern: inst.nodes.lantern, body: inst.nodes.body };
      this.placeholder = null;
    } else { this.placeholder = this._build(); this.modelSlot.add(this.placeholder); }
    this.vel = new THREE.Vector3();
    this.override = null;
    this.visible = true;
    this.t = Math.random() * 10;
    this.lookTarget = null;
  }

  setModel(object3d) { this.modelSlot.clear(); this.modelSlot.add(object3d); this.placeholder = null; this.parts = null; this.animation = null; }
  goTo(v) { this.override = v.clone(); }
  follow() { this.override = null; }
  setVisible(v) { this.visible = v; this.root.visible = v; }
  place(v) { this.root.position.copy(v); this.vel.set(0, 0, 0); }

  _build() {
    const g = new THREE.Group();
    const paper = inkMaterial({ color: 0xfbf3e4, space: 'object', hatchScale: 0.35 });
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), paper);
    body.scale.set(0.8, 0.8, 1.9);
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0.42, 0.05, 0.02, 0.05, 0, -0.18, 0, 0, 0.12, 0.05, 0, -0.18, 0.42, 0.05, 0.02], 3));
    wingGeo.computeVertexNormals();
    const wingMat = inkMaterial({ color: 0xf6dcc4, space: 'object', hatchScale: 0.35 }); wingMat.side = THREE.DoubleSide;
    const wl = new THREE.Mesh(wingGeo, wingMat), wr = new THREE.Mesh(wingGeo, wingMat);
    wr.scale.x = -1;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), inkMaterial({ color: 0xe0405a, space: 'object', hatchScale: 0.35 }));
    dot.position.set(0, 0.06, 0.12);
    for (const m of [body, wl, wr, dot]) { m.castShadow = true; g.add(m); }
    g.scale.setScalar(1.9);
    g.userData = { wl, wr };
    return g;
  }

  update(dt, playerRoot, cam) {
    this.t += dt;
    let target;
    if (this.override) target = this.override.clone();
    else {
      const yaw = playerRoot.rotation.y;
      const off = (this.animation ? new THREE.Vector3(-0.79, 1.61, 0.22) : new THREE.Vector3(0.75, 1.95, -0.35))
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      target = playerRoot.position.clone().add(off);
    }
    target.y += Math.sin(this.t * 2.1) * 0.12;
    target.x += Math.sin(this.t * 1.3) * 0.08;
    // critically-damped-ish spring
    const k = 22, c = 8.5;
    const acc = target.sub(this.root.position).multiplyScalar(k).addScaledVector(this.vel, -c);
    this.vel.addScaledVector(acc, dt);
    this.root.position.addScaledVector(this.vel, dt);
    // face motion or look target (or the camera when idle)
    const look = this.lookTarget ?? (this.vel.lengthSq() > 0.3 ? this.root.position.clone().add(this.vel) : cam.position);
    const dir = look.clone().sub(this.root.position); dir.y = 0;
    if (dir.lengthSq() > 1e-4) {
      const yaw = Math.atan2(dir.x, dir.z);
      let d = yaw - this.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * (1 - Math.exp(-6 * dt));
    }
    if (this.animation) {
      const speed = THREE.MathUtils.lerp(0.95, 1.24, THREE.MathUtils.clamp(this.vel.length() / 5.5, 0, 1));
      this.animation.play('Flying_Fixed', 0, speed);
      this.animation.update(dt);
    }
    if (this.parts) {
      const fast = this.vel.length() > 1;
      const ph = this.t * (fast ? 24 : 11);
      const f = 0.25 + Math.sin(ph) * (fast ? 0.7 : 0.5);
      const h = 0.15 + Math.sin(ph - 0.7) * (fast ? 0.55 : 0.35);   // hind wings lag the fore wings
      this.parts.wl[0].rotation.z = f; this.parts.wr[0].rotation.z = -f;
      if (this.parts.wl[1]) { this.parts.wl[1].rotation.z = h; this.parts.wr[1].rotation.z = -h; }
      this.parts.body.rotation.x = THREE.MathUtils.clamp(this.vel.length() * 0.06, 0, 0.45) + Math.sin(ph) * 0.03;
      this.parts.body.position.y = Math.sin(ph) * 0.012;
      // lantern swings on its chain, lagging the motion
      const lz = THREE.MathUtils.clamp(-this.vel.x * 0.05, -0.5, 0.5), lx = THREE.MathUtils.clamp(this.vel.z * 0.05, -0.5, 0.5);
      this.parts.lantern.rotation.x += (lx + Math.sin(this.t * 2.7) * 0.08 - this.parts.lantern.rotation.x) * Math.min(1, dt * 5);
      this.parts.lantern.rotation.z += (lz - this.parts.lantern.rotation.z) * Math.min(1, dt * 5);
    }
    if (this.placeholder) {
      const f = 0.35 + Math.sin(this.t * (this.vel.length() > 1 ? 26 : 13)) * 0.55;
      this.placeholder.userData.wl.rotation.z = f; this.placeholder.userData.wr.rotation.z = -f;
      this.placeholder.rotation.x = THREE.MathUtils.clamp(this.vel.y * -0.15, -0.5, 0.5);
    }
  }
}
