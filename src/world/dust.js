import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';

/** Tiny pooled ink-puff particles for footsteps, jumps and landings. */
export class Dust {
  constructor(scene, size = 24) {
    const geo = new THREE.IcosahedronGeometry(0.22, 0);
    const mat = inkMaterial({ color: 0xf8dcc4 });
    this.pool = [];
    for (let i = 0; i < size; i++) {
      const m = new THREE.Mesh(geo, mat); m.visible = false; scene.add(m);
      this.pool.push({ m, life: 0, vel: new THREE.Vector3() });
    }
    this.i = 0;
  }
  burst(pos, count) {
    for (let k = 0; k < count; k++) {
      const p = this.pool[this.i++ % this.pool.length];
      const a = Math.random() * Math.PI * 2, s = 0.8 + Math.random() * 1.6;
      p.m.position.set(pos.x + Math.cos(a) * 0.2, pos.y + 0.1, pos.z + Math.sin(a) * 0.2);
      p.vel.set(Math.cos(a) * s, 0.6 + Math.random() * 0.8, Math.sin(a) * s);
      p.life = 1; p.m.visible = true; p.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    }
  }
  update(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt * 1.6;
      if (p.life <= 0) { p.m.visible = false; continue; }
      p.vel.multiplyScalar(1 - dt * 3);
      p.m.position.addScaledVector(p.vel, dt);
      p.m.scale.setScalar(Math.sin(p.life * Math.PI) * (1.6 - p.life * 0.6));
    }
  }
}
