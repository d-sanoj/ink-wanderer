import * as THREE from 'three';
import { FX_LAYER } from '../world/setpieces.js';
import { heightAt } from '../world/terrain.js';

// Pooled combat VFX in the ink style: hand-drawn star sparks, ink splats,
// slash crescents, ground telegraphs and shockwave rings. All live on the FX
// layer so the outline pass ignores them.

function canvasTex(draw, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const INK = '#24151d';
const TEX = {
  star: () => canvasTex((g, s) => {
    g.translate(s / 2, s / 2); g.fillStyle = '#fff6dc'; g.strokeStyle = INK; g.lineWidth = 6; g.lineJoin = 'round';
    g.beginPath();
    for (let i = 0; i < 16; i++) { const r = i % 2 ? s * 0.13 : s * (0.36 + (i % 4 === 0 ? 0.08 : 0)); const a = (i / 16) * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.stroke(); g.fill();
  }),
  blot: () => canvasTex((g, s) => {
    g.translate(s / 2, s / 2); g.fillStyle = INK;
    g.beginPath();
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2; const r = s * (0.26 + 0.1 * Math.sin(i * 2.7) * Math.sin(i * 1.3)); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.fill();
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = s * (0.36 + (i % 3) * 0.04); g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, s * (0.02 + (i % 4) * 0.012), 0, 7); g.fill(); }
  }),
  dust: () => canvasTex((g, s) => {
    g.translate(s / 2, s / 2); g.fillStyle = '#f3d2a8'; g.strokeStyle = INK; g.lineWidth = 5;
    g.beginPath(); for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; const r = s * (0.3 + 0.07 * Math.sin(i * 3.1)); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke();
  }),
};

export class CombatFX {
  constructor(scene) {
    this.scene = scene;
    this.tex = { star: TEX.star(), blot: TEX.blot(), dust: TEX.dust() };
    this.sprites = [];
    this.meshes = [];
    this.group = new THREE.Group(); scene.add(this.group);
    this._ringGeo = new THREE.RingGeometry(0.82, 1, 48, 1); this._ringGeo.rotateX(-Math.PI / 2);
    this._discGeo = new THREE.CircleGeometry(1, 48); this._discGeo.rotateX(-Math.PI / 2);
    this._planeGeo = new THREE.PlaneGeometry(1, 1); this._planeGeo.rotateX(-Math.PI / 2); this._planeGeo.translate(0, 0, -0.5);
  }

  _sprite(tex, opts) {
    let s = this.sprites.find((x) => !x.visible && x.material.map === tex);
    if (!s) {
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      s.layers.set(FX_LAYER); s.renderOrder = 5; this.group.add(s); this.sprites.push(s);
    }
    s.visible = true; s.material.opacity = 1; s.material.rotation = Math.random() * 6.28;
    s.userData = { t: 0, life: 0.4, vel: new THREE.Vector3(), grow: 0, size: 1, gravity: 0, ...opts };
    s.scale.setScalar(s.userData.size);
    return s;
  }

  /** Bright ink-outlined star burst at a hit. */
  spark(pos, n = 5, size = 0.7) {
    for (let i = 0; i < n; i++) {
      const s = this._sprite(this.tex.star, { life: 0.18 + Math.random() * 0.12, size: size * (0.5 + Math.random() * 0.7), grow: -1.5,
        vel: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 5, (Math.random() - 0.5) * 7) });
      s.position.copy(pos);
    }
  }
  /** Ink splash: droplets that arc and splat. */
  ink(pos, n = 6, size = 0.5) {
    for (let i = 0; i < n; i++) {
      const s = this._sprite(this.tex.blot, { life: 0.45 + Math.random() * 0.3, size: size * (0.4 + Math.random() * 0.8), grow: 0.6, gravity: -14,
        vel: new THREE.Vector3((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6) });
      s.position.copy(pos);
    }
  }
  dust(pos, n = 6, size = 1.2, spread = 3) {
    for (let i = 0; i < n; i++) {
      const s = this._sprite(this.tex.dust, { op: 0.75, life: 0.6 + Math.random() * 0.5, size: size * (0.6 + Math.random() * 0.6), grow: 1.4, fade: true,
        vel: new THREE.Vector3((Math.random() - 0.5) * spread, 1 + Math.random() * spread * 0.6, (Math.random() - 0.5) * spread) });
      s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * size, 0, (Math.random() - 0.5) * size));
    }
  }

  _mesh(geo, color, opacity, opts) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.layers.set(FX_LAYER); m.renderOrder = 4; this.group.add(m);
    m.userData = { t: 0, life: 0.3, opacity, ...opts }; this.meshes.push(m);
    return m;
  }

  /** Slash crescent: a pale arc with an ink rim, facing `yaw`, sweeping `arc` radians. */
  slash(center, yaw, arc = 2, radius = 1.8, tilt = 0, color = 0xfff6e8) {
    const geo = new THREE.RingGeometry(radius * 0.55, radius, 24, 1, -arc / 2 + Math.PI / 2, arc); geo.rotateX(-Math.PI / 2);
    const rim = new THREE.RingGeometry(radius, radius * 1.07, 24, 1, -arc / 2 + Math.PI / 2, arc); rim.rotateX(-Math.PI / 2);
    for (const [g, c, o] of [[geo, color, 0.85], [rim, 0x24151d, 0.9]]) {
      const m = this._mesh(g, c, o, { life: 0.16, dispose: true, grow: 0.25 });
      m.position.copy(center); m.rotation.set(0, yaw + Math.PI, 0); m.rotateZ(tilt); m.rotation.order = 'YXZ';
    }
  }

  /** Ground telegraph circle that fills over `dur` seconds. Returns handle with .done(). */
  telegraph(x, z, radius, dur, color = 0xe0405a) {
    const y = heightAt(x, z) + 0.08;
    const ring = this._mesh(this._ringGeo, color, 0.85, { life: dur + 0.1, keep: true });
    const fill = this._mesh(this._discGeo, color, 0.28, { life: dur + 0.1, keep: true, fillTo: radius, dur });
    ring.position.set(x, y, z); ring.scale.setScalar(radius);
    fill.position.set(x, y + 0.01, z); fill.scale.setScalar(0.01);
    return { ring, fill, set(px, pz) { const yy = heightAt(px, pz) + 0.08; ring.position.set(px, yy, pz); fill.position.set(px, yy + 0.01, pz); } };
  }
  /** Rectangular lane telegraph (charges / dashes). */
  lane(from, yaw, length, width, dur, color = 0xe0405a) {
    const m = this._mesh(this._planeGeo, color, 0.35, { life: dur + 0.1, keep: true, pulse: true });
    m.position.set(from.x, heightAt(from.x, from.z) + 0.12, from.z); m.rotation.y = yaw + Math.PI; m.scale.set(width, 1, length);
    return m;
  }
  /** Expanding shockwave ring (visual only; damage handled by the attacker). */
  shock(x, z, maxR, dur = 0.6, color = 0xfff6e8) {
    const m = this._mesh(this._ringGeo, color, 0.9, { life: dur, keep: true, expand: maxR });
    m.position.set(x, heightAt(x, z) + 0.15, z); m.scale.setScalar(0.3);
    const rim = this._mesh(this._ringGeo, 0x24151d, 0.8, { life: dur, keep: true, expand: maxR * 1.04 });
    rim.position.copy(m.position).y -= 0.01; rim.scale.setScalar(0.3);
    return m;
  }

  update(dt) {
    for (const s of this.sprites) {
      if (!s.visible) continue;
      const u = s.userData; u.t += dt;
      if (u.t >= u.life) { s.visible = false; continue; }
      u.vel.y += u.gravity * dt; s.position.addScaledVector(u.vel, dt); u.vel.multiplyScalar(1 - dt * 3);
      s.scale.setScalar(Math.max(0.01, s.scale.x * (1 + u.grow * dt)));
      const k = u.t / u.life; s.material.opacity = (u.op ?? 1) * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
      if (u.op && s.position.distanceToSquared(this.camPos ?? s.position) < 9) s.material.opacity *= 0.15;
    }
    for (let i = this.meshes.length - 1; i >= 0; i--) {
      const m = this.meshes[i], u = m.userData; u.t += dt;
      const k = u.t / u.life;
      if (k >= 1) { this.group.remove(m); m.material.dispose(); if (u.dispose) m.geometry.dispose(); this.meshes.splice(i, 1); continue; }
      if (u.fillTo) m.scale.setScalar(Math.max(0.01, u.fillTo * Math.min(1, u.t / u.dur)));
      if (u.expand) { m.scale.setScalar(0.3 + (u.expand - 0.3) * Math.sin(k * Math.PI / 2)); m.material.opacity = u.opacity * (1 - k); }
      else if (u.pulse) m.material.opacity = u.opacity * (0.6 + 0.4 * Math.sin(u.t * 18));
      else if (!u.keep) { m.material.opacity = u.opacity * (1 - k); if (u.grow) m.scale.multiplyScalar(1 + u.grow * dt * 6); }
    }
  }
  remove(m) { if (!m) return; for (const x of [m.ring, m.fill, m]) if (x?.userData) x.userData.life = 0; }
}
