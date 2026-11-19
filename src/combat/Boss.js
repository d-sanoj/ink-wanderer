import * as THREE from 'three';
import { instance, hasModel } from '../models/assets.js';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from '../world/terrain.js';
import { FX_LAYER } from '../world/setpieces.js';

// The Dune Leviathan: a ~33 m sand-worm (v4: the user's rigged worm model, see _buildWorm).
// Its body is always a curve from its burrow hole up to the head, so it reads as
// rising out of the sand. Three swallowed post-rider lanterns glow in its back:
// they are weak points, reachable when it slams its head down and the body sags.

const N = 16, SPACING0 = 1.95;
// v5: the Leviathan is scaled up so it dwarfs the mesas: girth + length x GIANT (the worm mesh is
// scaled per bone, its bones spaced SPACING apart) and every rear / slam height is raised to match.
const GIANT = 1.6, SPACING = SPACING0 * GIANT;
const H = (y) => y * GIANT;
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const v3 = () => new THREE.Vector3();

let glowTex = null;
function glow() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.4, 'rgba(255,190,80,0.6)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c); return glowTex;
}

export class Leviathan {
  constructor(sys, def, mods) {
    this.sys = sys; this.mods = mods; this.type = 'leviathan'; this.isBoss = true;
    this.name = 'The Dune Leviathan';
    this.center = new THREE.Vector3(def.at[0], heightAt(def.at[0], def.at[1]), def.at[1]);
    this.ground = this.center.y;
    this.maxHp = this.hp = 1150 * mods.hp;
    this.phase = 1; this.dead = false; this.gone = false;
    this.hole = this.center.clone();
    this.head = this.center.clone().setY(this.ground - 12);
    this.headTarget = this.head.clone();
    this.ctrlLift = 1;         // 1 = arched body, 0 = sagging on the sand
    this.jaw = 0; this.state = 'hidden'; this.t = 0; this.cd = 2;
    this.flash = 0; this.stunned = false; this.cinematic = false;
    this.root = new THREE.Group(); sys.scene.add(this.root);
    this._build();
    this.lanterns = [4, 8, 12].map((i) => ({ seg: i, hp: 70 * mods.hp, alive: true }));
    this.lanterns.forEach((l) => this._lanternMesh(l));
    this.pos = this.center; // for leash/encounter bookkeeping
    this.root.visible = false;
  }

  _build() {
    if (hasModel('worm')) return this._buildWorm();
    if (hasModel('leviathan_head') && hasModel('leviathan_seg')) return this._buildModel();
    const skin = inkMaterial({ color: 0xd8a080, flat: true, space: 'object' });
    const plate = inkMaterial({ color: 0x6d4a5e, flat: true, space: 'object' });
    const belly = inkMaterial({ color: 0xf3c9a6, flat: true, space: 'object' });
    const spikeM = inkMaterial({ color: 0x3a2a40, flat: true, space: 'object' });
    this.segs = [];
    for (let i = 0; i < N; i++) {
      const r = THREE.MathUtils.lerp(2.5, 0.7, i / (N - 1));
      const g = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), i % 2 ? skin : belly); ball.scale.set(1, 0.92, 1.15);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.02, r * 1.5, 7, 1, false, 0, Math.PI), plate);
      top.rotation.z = Math.PI / 2; top.rotation.y = Math.PI / 2; top.position.y = r * 0.18; top.scale.set(1, 1, 1);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(r * 0.22, r * 0.9, 4), spikeM); spike.position.y = r * 1.15;
      for (const m of [ball, top, spike]) { m.castShadow = true; g.add(m); }
      this.root.add(g);
      this.segs.push({ g, r, pos: v3(), dir: new THREE.Vector3(0, 0, 1) });
    }
    // head
    const h = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.8, 5.2, 7), plate); skull.rotation.x = Math.PI / 2; skull.position.z = 1.4;
    const brow = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.8, 2.4), skin); brow.position.set(0, 1.5, 1.8);
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xf2c14e });
    const eyes = [-1, 1].map((sd) => { const e = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.2), this.eyeMat); e.position.set(sd * 1.1, 1.0, 3.3); e.rotation.z = sd * 0.25; return e; });
    this.jaws = [-1, 1].map((sd) => {
      const p = new THREE.Group(); p.position.set(sd * 0.9, -0.6, 3.6);
      const j = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.0, 5), spikeM); j.rotation.x = Math.PI / 2; j.position.z = 1.2; j.castShadow = true;
      p.add(j); h.add(p); p.userData.sd = sd; return p;
    });
    const frill = [];
    for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.4, 4), spikeM); const a = (i - 2) * 0.45; f.position.set(Math.sin(a) * 2.2, 1.6 + Math.cos(a) * 0.8, -0.6); f.rotation.set(-0.9, 0, -a); frill.push(f); }
    // crown lantern (finisher target)
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: 0xffd36a })); crown.position.set(0, 2.4, 0.6);
    const cage = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), new THREE.MeshBasicMaterial({ color: 0x24151d, wireframe: true })); cage.position.copy(crown.position);
    const cg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070 }));
    cg.position.copy(crown.position); cg.scale.setScalar(3.2); cg.layers.set(FX_LAYER);
    for (const m of [skull, brow, ...eyes, ...frill]) { m.castShadow = true; h.add(m); }
    h.add(crown, cage, cg);
    this.crown = crown;
    this.headG = h; this.root.add(h);
  }
  /**
   * v4: the user's rigged worm (worm.glb, tools/v4/build_worm*.py): one 33 m skinned mesh,
   * straightened along -Z with the mouth at the origin, bones 'head' + 'seg00..15' spaced exactly
   * SPACING apart, and five mouth petals parented to the head. The segment groups below are still
   * posed by _pose(); every frame each bone is snapped onto its group (world = group * bindRotation),
   * so the body bends smoothly along the same curve the old ring segments followed.
   */
  _buildWorm() {
    const inst = instance('worm');
    this.root.add(inst.scene);
    inst.scene.updateMatrixWorld(true);
    let mesh = null; inst.scene.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
    const sk = mesh.skeleton;
    const bind = new Map();
    sk.bones.forEach((b, k) => {
      const m = sk.boneInverses[k].clone().invert();
      const p = v3(), q = new THREE.Quaternion(), sc = v3(); m.decompose(p, q, sc);
      bind.set(b.name, { p, q });
    });
    // per-segment top radius from the bind-pose geometry (lantern + hit-sphere placement)
    const pos = mesh.geometry.attributes.position, top = (z0, z1) => { let t = 0.6; for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i); if (z > z0 && z < z1) t = Math.max(t, pos.getY(i)); } return t; };
    this.segs = [];
    this.wormBones = [];
    for (let i = 0; i < N; i++) {
      const g = new THREE.Group(); this.root.add(g);
      const zc = -(i + 1) * SPACING0;
      const r = top(zc - 0.8, zc + 0.8);
      this.segs.push({ g, r, R: r * GIANT, pos: v3(), dir: new THREE.Vector3(0, 0, 1) });
      const b = sk.bones.find((x) => x.name === 'seg' + String(i).padStart(2, '0'));
      if (b) { b.matrixAutoUpdate = false; this.wormBones.push({ b, g, q: bind.get(b.name).q }); }
    }
    const h = new THREE.Group(); h.scale.setScalar(GIANT);
    this.headG = h; this.root.add(h);
    this._recolorWorm(mesh);
    const hb = sk.bones.find((x) => x.name === 'head');
    hb.matrixAutoUpdate = false; this.wormBones.push({ b: hb, g: h, q: bind.get('head').q, head: true });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xf2c14e });
    // mouth petals bloom open with this.jaw: rotate each about the rim tangent, in head-bone space
    const qhInv = bind.get('head').q.clone().invert();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(qhInv);
    this.jaws = sk.bones.filter((x) => /^petal/.test(x.name)).map((b) => {
      const radial = b.position.clone().addScaledVector(fwd, -b.position.dot(fwd)).normalize();
      b.userData.axis = new THREE.Vector3().crossVectors(fwd, radial).normalize();
      b.userData.q0 = b.quaternion.clone(); b.userData.worm = true;
      return b;
    });
    const headTop = top(-4, -1);
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffd36a }));
    crown.scale.set(0.8, 1.4, 0.8); crown.position.set(0, headTop + 0.35, -2.4);
    const cg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070 }));
    cg.position.copy(crown.position); cg.scale.setScalar(3.2); cg.layers.set(FX_LAYER);
    h.add(crown, cg);
    this.crown = crown;
    // a ring of ivory teeth around the maw (rides the head, the petals bloom around it)
    const rim = top(-1.2, 0.2) * 0.82, toothM = inkMaterial({ color: 0xf3ead2, flat: true, space: 'object' });
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, t = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.75, 5), toothM);
      t.position.set(Math.cos(a) * rim, Math.sin(a) * rim * 0.95, 0.15);
      t.rotation.set(0, 0, a - Math.PI / 2); t.rotateX(-1.05); t.castShadow = true; h.add(t);
    }
    this.wormMesh = mesh; mesh.frustumCulled = false;
  }
  /** Clean cel colours: dark back plates, sand flanks, pale belly, darker ring grooves, a dark maw.
   *  (v4 used luminance-quantised texture colours, which read as blotches.) */
  _recolorWorm(mesh) {
    const g = mesh.geometry, pos = g.attributes.position, nrm = g.attributes.normal;
    const col = new Float32Array(pos.count * 3), c = new THREE.Color();
    const BACK = new THREE.Color(0x9a5a43), FLANK = new THREE.Color(0xd39563), BELLY = new THREE.Color(0xf1cfa3), GROOVE = new THREE.Color(0x7b4636), MAW = new THREE.Color(0x5a1f2c);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), ny = nrm.getY(i), y = pos.getY(i), x = pos.getX(i);
      const ph = ((-z % SPACING0) + SPACING0) % SPACING0;
      if (z > -0.9 && Math.hypot(x, y) < 1.4 && nrm.getZ(i) < 0.2) c.copy(MAW);
      else if (z < -1.5 && (ph < 0.16 || ph > SPACING0 - 0.16)) c.copy(GROOVE);
      else if (ny > 0.45) c.copy(BACK);
      else if (ny > -0.35) c.copy(FLANK);
      else c.copy(BELLY);
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) { m.vertexColors = true; if (m.color) m.color.set(0xffffff); if (m.map) m.map = null; m.needsUpdate = true; }
  }
  _wormSkin() {
    const q = new THREE.Quaternion(), sc = v3();
    for (const w of this.wormBones) {
      q.copy(w.g.quaternion).multiply(w.q);
      sc.setScalar(w.g.scale.x);
      w.b.matrix.compose(w.g.position, q, sc);
      w.b.matrixWorldNeedsUpdate = true;
    }
    const tmpQ = new THREE.Quaternion();
    for (const j of this.jaws) {
      tmpQ.setFromAxisAngle(j.userData.axis, 0.08 + this.jaw * 0.85 + Math.sin(this.t * 9 + j.id) * 0.04 * this.jaw);
      j.quaternion.copy(tmpQ).multiply(j.userData.q0);
    }
  }
  /** Blender model (tools/blender/build_leviathan.py): armoured head with three pairs of hinged
   *  mandibles, and a scaled unit segment per body ring. */
  _buildModel() {
    this.segs = [];
    for (let i = 0; i < N; i++) {
      const r = THREE.MathUtils.lerp(2.5, 0.7, i / (N - 1));
      const g = new THREE.Group();
      const seg = instance('leviathan_seg').scene; seg.scale.setScalar(r); seg.rotation.z = (i % 2) * 0.12 - 0.06;
      g.add(seg); this.root.add(g);
      this.segs.push({ g, r, pos: v3(), dir: new THREE.Vector3(0, 0, 1) });
    }
    const h = new THREE.Group();
    const inst = instance('leviathan_head');
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xf2c14e });
    inst.scene.traverse((o) => { if (o.isMesh && o.material?.name === 'eye') o.material = this.eyeMat; });
    h.add(inst.scene);
    this.jaws = [0, 1, 2, 3, 4, 5].map((k) => { const j = inst.nodes['jaw' + k + '_hinge']; j.userData.model = true; j.userData.k = k; return j; });
    // glowing crown crystal inside the modelled cage (finisher target)
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0xffd36a }));
    crown.scale.set(0.8, 1.4, 0.8); crown.position.set(0, 2.45, 0.6);
    const cg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070 }));
    cg.position.copy(crown.position); cg.scale.setScalar(3.2); cg.layers.set(FX_LAYER);
    h.add(crown, cg);
    this.crown = crown;
    this.headG = h; this.root.add(h);
  }
  _lanternMesh(l) {
    const s = this.segs[l.seg];
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0xffd36a }));
    core.position.y = s.r * 1.0; core.position.z = 0.6;
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb060 }));
    gl.position.copy(core.position); gl.scale.setScalar(2.6); gl.layers.set(FX_LAYER);
    s.g.add(core, gl); l.core = core; l.glow = gl;
  }

  get alive() { return !this.dead; }
  get targetable() { return this.root.visible && this.state !== 'hidden' && this.state !== 'burrowed'; }
  /** Lock-on point. */
  lockPoint(out = v3()) {
    if (this.stunned) return out.copy(this.head).add({ x: 0, y: 1.5, z: 0 });
    const lan = this.lanterns.find((l) => l.alive && this.ctrlLift < 0.5);
    if (lan) return out.copy(this.segs[lan.seg].pos).add({ x: 0, y: this.segs[lan.seg].R ?? this.segs[lan.seg].r, z: 0 });
    return out.copy(this.head);
  }
  hurtSpheres() {
    if (!this.targetable) return [];
    const out = [{ pos: this.head, r: this.wormBones ? 2.6 * GIANT : 2.6, mul: this.stunned ? 1.6 : 0.5, ref: this, part: 'head' }];
    for (const l of this.lanterns) if (l.alive) { const s = this.segs[l.seg]; out.push({ pos: s.pos.clone().add({ x: 0, y: s.R ? s.R * 0.75 : s.r, z: 0 }), r: 1.1 * (s.R ? GIANT : 1), mul: 2.2, ref: this, part: 'lantern', lantern: l }); }
    for (let i = 1; i < N; i += 2) { const s = this.segs[i]; if (s.pos.y > this.ground - (s.R ?? s.r) * 0.5) out.push({ pos: s.pos, r: s.R ?? s.r, mul: 0.3, ref: this, part: 'body' }); }
    return out;
  }
  takeHit(hit, part) {
    if (this.dead || this.cinematic || this.state === 'downed' || this.state === 'dissolve') return 0;
    let dmg = hit.dmg * (hit.mul ?? 1);
    if (part?.part === 'lantern') {
      const l = part.lantern; l.hp -= hit.dmg;
      if (l.hp <= 0 && l.alive) { l.alive = false; l.core.visible = false; l.glow.visible = false; dmg += this.maxHp * 0.07; this.sys.onLanternBroken(this, l); }
    }
    this.hp -= dmg; this.flash = 0.15;
    if (this.hp <= 0) { this.hp = 0; this.sys.onBossDowned(this); }
    else if (this.phase === 1 && this.hp < this.maxHp * 0.66) { this.phase = 2; this.sys.onBossPhase(this, 2); }
    else if (this.phase === 2 && this.hp < this.maxHp * 0.33) { this.phase = 3; this.sys.onBossPhase(this, 3); }
    return dmg;
  }

  setState(s) { this.state = s; this.t = 0; }
  aggr() { return this.mods.aggr * (this.phase === 3 ? 1.3 : this.phase === 2 ? 1.12 : 1); }
  playerFlat() { return this.sys.playerPos; }

  // ---- scripted beats used by cinematics ----
  erupt(at) {
    this.root.visible = true;
    this.hole.set(at.x, this.ground, at.z);
    this.head.set(at.x, this.ground - 6, at.z); const a = Math.atan2(this.sys.playerPos.x - at.x, this.sys.playerPos.z - at.z); this.headTarget.set(at.x + Math.sin(a) * 5, this.ground + H(12), at.z + Math.cos(a) * 5);
    this.ctrlLift = 1; this.setState('emerge');
    this.sys.fx.dust(this.hole.clone(), 16, 2.6, 9); this.sys.audio.combat('erupt'); this.sys.shake(0.9, this.hole);
  }
  roar(dur = 2) { this.roarT = dur; this.sys.audio.combat('roar'); this.sys.shake(0.6, this.head); }
  hideNow() { this.root.visible = false; this.setState('hidden'); }
  collapse() { // downed for the finisher
    this.cleanup(); this.stunned = true; this.setState('downed');
    const a = Math.atan2(this.sys.playerPos.x - this.hole.x, this.sys.playerPos.z - this.hole.z);
    this.headTarget.set(this.hole.x + Math.sin(a) * 10, this.ground + H(1.6), this.hole.z + Math.cos(a) * 10);
  }
  dissolve() { this.dead = true; this.setState('dissolve'); }
  cleanup() { this.sys.fx.remove(this.tele); this.tele = null; }

  update(dt) {
    this.t += dt;
    const P = this.playerFlat(), aggr = this.aggr();
    const toP = Math.atan2(P.x - this.hole.x, P.z - this.hole.z);
    const dP = Math.hypot(P.x - this.hole.x, P.z - this.hole.z);
    let follow = 3.5, sway = 1;
    if (this.roarT > 0) { this.roarT -= dt; this.jaw = Math.min(1, this.jaw + dt * 6); } else this.jaw = Math.max(0, this.jaw - dt * 3);
    switch (this.state) {
      case 'hidden': this.root.visible = false; break;
      case 'emerge': follow = 2.2; if (this.t > 1.6 && !this.cinematic) this.setState('rear'); break;
      case 'rear': {
        // hover above the hole, track the player with the head
        const r = THREE.MathUtils.clamp(dP * 0.45, 5, 9);
        this.headTarget.set(this.hole.x + Math.sin(toP) * r, this.ground + H(11) + Math.sin(this.t * 0.8) * 1.2, this.hole.z + Math.cos(toP) * r);
        this.ctrlLift += (1 - this.ctrlLift) * dt * 2;
        if (this.cinematic) break;
        this.cd -= dt;
        if (this.cd <= 0) this.pick(dP);
        break;
      }
      // ---- SLAM: rears back (ring at your feet), then crashes down. Head stuck afterwards = weak point.
      case 'slamWind': {
        const T = 1.15 / aggr;
        if (this.t < T * 0.7) { this.slamAt = P.clone(); const d = Math.min(14, Math.hypot(P.x - this.hole.x, P.z - this.hole.z)); const a = toP; this.slamAt.set(this.hole.x + Math.sin(a) * d, this.ground, this.hole.z + Math.cos(a) * d); this.tele?.set(this.slamAt.x, this.slamAt.z); }
        if (!this.tele) this.tele = this.sys.fx.telegraph(P.x, P.z, 4.2, T);
        this.headTarget.set(this.hole.x - Math.sin(toP) * 3, this.ground + H(16), this.hole.z - Math.cos(toP) * 3);
        this.eyeMat.color.set(0xe0405a); this.jaw = 0.6;
        if (this.t > T) { this.cleanup(); this.setState('slam'); }
        break;
      }
      case 'slam': {
        follow = 18; sway = 0;
        this.headTarget.set(this.slamAt.x, this.ground + H(1.6), this.slamAt.z);
        if (this.t > 0.22 && !this.slamHit) {
          this.slamHit = true;
          this.sys.fx.shock(this.slamAt.x, this.slamAt.z, 7, 0.6); this.sys.fx.dust(this.slamAt.clone(), 14, 2.2, 7);
          this.sys.audio.combat('slam_big'); this.sys.shake(1.0, this.slamAt);
          if (Math.hypot(P.x - this.slamAt.x, P.z - this.slamAt.z) < 4.6) this.sys.hitPlayer({ dmg: 3 * this.mods.dmg, from: this.slamAt.clone(), knock: 12, launch: 7, unblockable: true }, this);
          this.sys.addShockwave({ x: this.slamAt.x, z: this.slamAt.z, r: 4, maxR: this.phase >= 2 ? 11 : 4.1, speed: 11, band: 0.8, dmg: 2 * this.mods.dmg, owner: this });
        }
        if (this.t > 0.4) { this.slamHit = false; this.eyeMat.color.set(0x8a7a70); this.stunned = true; this.setState('stuck'); this.sys.onBossStunned(this); }
        break;
      }
      case 'stuck': {
        follow = 6; sway = 0.2;
        this.headTarget.set(this.slamAt.x, this.ground + H(1.4) + Math.sin(this.t * 7) * 0.08, this.slamAt.z);
        this.ctrlLift += (0.0 - this.ctrlLift) * dt * 3;
        if (this.t > (this.phase === 3 ? 3.2 : 4.2)) { this.stunned = false; this.eyeMat.color.set(0xf2c14e); this.setState('rear'); this.cd = 1.2 / aggr; this.roar(1.2); }
        break;
      }
      // ---- SWEEP: head drops low on one side and sweeps around the hole. Jump it or roll through.
      case 'sweepWind': {
        const T = 0.95 / aggr;
        this.sweepA0 = this.sweepA0 ?? toP - 1.7 * (this.sweepDir = Math.random() < 0.5 ? 1 : -1);
        this.headTarget.set(this.hole.x + Math.sin(this.sweepA0) * 9, this.ground + H(2.2), this.hole.z + Math.cos(this.sweepA0) * 9);
        this.eyeMat.color.set(0xe0405a);
        if (!this.tele) this.tele = this.sys.fx.telegraph(this.hole.x, this.hole.z, 11, T);
        if (this.t > T) { this.cleanup(); this.setState('sweep'); this.sys.audio.combat('swish_big'); this.sweptHit = false; }
        break;
      }
      case 'sweep': {
        follow = 10;
        const a = this.sweepA0 + this.sweepDir * 3.4 * Math.min(1, this.t / (0.85 / Math.sqrt(aggr)));
        this.headTarget.set(this.hole.x + Math.sin(a) * 9, this.ground + H(1.9), this.hole.z + Math.cos(a) * 9);
        if (Math.random() < 0.6) this.sys.fx.dust(this.head.clone().setY(this.ground), 1, 1.4, 2);
        const hp = this.sys.playerPos;
        if (!this.sweptHit && Math.hypot(hp.x - this.head.x, hp.z - this.head.z) < 3.2 && hp.y - this.ground < 2.3) {
          this.sweptHit = true; this.sys.hitPlayer({ dmg: 2 * this.mods.dmg, from: this.hole.clone(), knock: 11, launch: 5 }, this);
        }
        if (this.t > 0.95 / Math.sqrt(aggr)) { this.sweepA0 = null; this.eyeMat.color.set(0xf2c14e); this.setState('rear'); this.cd = rand(1.4, 2.2) / aggr; }
        break;
      }
      // ---- SPIT: mouth opens, glowing throat, then a fan (or volleys) of sand orbs. Parry them back!
      case 'spitWind': {
        const T = 0.9 / aggr; this.jaw = Math.min(1, this.t / T); this.eyeMat.color.set(0xe0405a);
        if (this.t > T) {
          const vol = this.phase === 3 ? 3 : this.phase === 2 ? 2 : 1;
          this.volleys = vol; this.setState('spit');
        }
        break;
      }
      case 'spit': {
        this.jaw = 1;
        if (this.t > 0.32 && this.volleys > 0) {
          this.t = 0; this.volleys--;
          const n = 5 + this.phase * 1, mouth = this.head.clone().add(this._fwd.clone().multiplyScalar(4));
          for (let i = 0; i < n; i++) {
            const a = Math.atan2(P.x - mouth.x, P.z - mouth.z) + (i - (n - 1) / 2) * 0.17;
            const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
            const flat = Math.hypot(P.x - mouth.x, P.z - mouth.z), dy = mouth.y - (P.y + 0.5);
            const speed = 13; const tt = flat / speed; dir.y = (-dy / tt) / speed; dir.normalize();
            this.sys.projectiles.spawn({ pos: mouth.clone(), dir, speed, homing: 0.5, dmg: 2 * this.mods.dmg, owner: this, life: 3, scale: 1.7 });
          }
          this.sys.audio.combat('cast'); this.sys.shake(0.2, this.head);
        }
        if (this.volleys <= 0 && this.t > 0.5) { this.eyeMat.color.set(0xf2c14e); this.setState('rear'); this.cd = rand(1.2, 2.0) / aggr; }
        break;
      }
      // ---- BURROW & ERUPT (phase 2+): dives; a sand mound hunts you; then it erupts beneath.
      case 'dive': {
        follow = 7;
        this.headTarget.set(this.hole.x, this.ground - H(14), this.hole.z);
        if (this.t > 1.1) { this.root.visible = false; this.moundPos = this.hole.clone(); this.setState('hunt'); this.sys.audio.combat('burrow'); }
        break;
      }
      case 'hunt': {
        const T = 2.6 / Math.sqrt(aggr);
        const sp = 7.5 * aggr;
        const dx = P.x - this.moundPos.x, dz = P.z - this.moundPos.z, d = Math.hypot(dx, dz);
        if (this.t < T && d > 0.1) { this.moundPos.x += dx / d * Math.min(d, sp * dt); this.moundPos.z += dz / d * Math.min(d, sp * dt); }
        if (Math.random() < dt * 14) this.sys.fx.dust(this.moundPos.clone().setY(heightAt(this.moundPos.x, this.moundPos.z)), 1, 1.3, 2.5);
        this.sys.shake(0.06, this.moundPos);
        if (this.t >= T && !this.tele) { this.tele = this.sys.fx.telegraph(this.moundPos.x, this.moundPos.z, 3.8, 0.8 / aggr); this.sys.audio.combat('tele_big'); }
        if (this.t >= T + 0.8 / aggr) {
          this.cleanup();
          this.hole.set(this.moundPos.x, this.ground, this.moundPos.z);
          this.head.set(this.hole.x, this.ground - 4, this.hole.z);
          for (const s of this.segs) s.pos.set(this.hole.x, this.ground - 6, this.hole.z);
          this.root.visible = true;
          this.headTarget.set(this.hole.x, this.ground + H(13), this.hole.z);
          this.sys.fx.dust(this.hole.clone(), 18, 2.6, 9); this.sys.audio.combat('erupt'); this.sys.shake(0.9, this.hole);
          if (Math.hypot(P.x - this.hole.x, P.z - this.hole.z) < 4) this.sys.hitPlayer({ dmg: 3 * this.mods.dmg, from: this.hole.clone(), knock: 9, launch: 12, unblockable: true }, this);
          this.setState('emergeFast');
        }
        break;
      }
      case 'emergeFast': follow = 9; if (this.t > 0.8) { this.setState('rear'); this.cd = 0.8 / aggr; this.relocate(); } break;
      case 'downed': follow = 4; sway = 0.1; this.ctrlLift += (0 - this.ctrlLift) * dt * 2; this.eyeMat.color.set(0x8a7a70); break;
      case 'dissolve': {
        this.root.position.y -= dt * 1.2; this.root.scale.setScalar(Math.max(0.01, 1 - this.t * 0.12));
        if (Math.random() < dt * 30) { const s = this.segs[Math.floor(Math.random() * N)]; this.sys.fx.ink(s.pos.clone(), 3, 1.2); this.sys.fx.dust(s.pos.clone(), 2, 2, 3); }
        if (this.t > 4) { this.gone = true; this.root.visible = false; }
        break;
      }
    }
    // return the hole toward the arena centre over time (keeps it in bounds)
    const k = 1 - Math.exp(-follow * dt);
    this.head.lerp(this.headTarget, k);
    if (sway) { this.head.x += Math.sin(this.t * 1.3) * 0.02 * sway; this.head.z += Math.cos(this.t * 1.1) * 0.02 * sway; }
    this._pose(dt);
  }

  relocate() { /* the hole stays where it erupted; slam/sweep work from anywhere */ }

  pick(dP) {
    const r = Math.random(), p = this.phase;
    let s;
    if (p === 1) s = r < 0.45 ? 'slamWind' : r < 0.75 ? 'sweepWind' : 'spitWind';
    else s = r < 0.32 ? 'slamWind' : r < 0.52 ? 'sweepWind' : r < 0.72 ? 'spitWind' : 'dive';
    if (dP > 16 && s === 'sweepWind') s = p > 1 ? 'dive' : 'spitWind';
    this.setState(s); this.sys.audio.combat(s === 'dive' ? 'burrow' : 'tele_big');
  }

  _pose(dt) {
    // quadratic curve from below the hole, up through a lifted control point, to the head
    const g = this.ground;
    const p0 = new THREE.Vector3(this.hole.x, g - H(10), this.hole.z);
    const lift = THREE.MathUtils.lerp(1.5, Math.max(this.head.y - g, 4) * 1.15, this.ctrlLift);
    const p1 = new THREE.Vector3(this.hole.x + (this.head.x - this.hole.x) * 0.15, g + lift, this.hole.z + (this.head.z - this.hole.z) * 0.15);
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, this.head.clone());
    const L = curve.getLength();
    const tmp = v3();
    for (let i = 0; i < N; i++) {
      const s = this.segs[i];
      const dist = (i + 1) * SPACING;
      const u = 1 - dist / L;
      if (u >= 0) curve.getPointAt(u, tmp); else tmp.copy(p0).y -= -u * L;
      // sagging body rests on the sand rather than sinking
      if (this.ctrlLift < 0.6 && u > 0.05) tmp.y = Math.max(tmp.y, g + (s.R ? s.R * 0.3 : s.r * 0.45));
      s.pos.lerp(tmp, Math.min(1, dt * 14) || 1);
      s.g.position.copy(s.pos);
      const ahead = i === 0 ? this.head : this.segs[i - 1].pos;
      s.g.lookAt(ahead);
      const fl = 1 + this.flash * (this.wormBones ? 0.25 : 1.5); s.g.scale.setScalar(fl * (this.wormBones ? GIANT : 1));
    }
    this.flash = Math.max(0, this.flash - dt);
    this.headG.position.copy(this.head);
    const lookFrom = this.segs[0].pos;
    this._fwd = (this._fwd ?? v3()).subVectors(this.head, lookFrom).normalize();
    // face mostly toward the player while rearing
    const P = this.sys.playerPos;
    const want = v3().set(P.x, Math.min(P.y + 1, this.head.y), P.z).sub(this.head).normalize();
    const f = this.stunned || this.state === 'sweep' ? this._fwd : this._fwd.clone().lerp(want, 0.7).normalize();
    this.headG.lookAt(this.head.clone().add(f));
    if (this.wormBones) this._wormSkin();
    for (const j of this.jaws) {
      if (j.userData.worm) continue;
      if (j.userData.model) j.rotation.x = -(0.02 + this.jaw * 0.75 + Math.sin(this.t * 9 + j.userData.k) * 0.03 * this.jaw);
      else j.rotation.y = j.userData.sd * (0.1 + this.jaw * 0.6);
    }
    this.crown.rotation.y += dt * 2;
    for (const l of this.lanterns) if (l.alive) l.glow.scale.setScalar(2.4 + Math.sin(this.sys.time * 6 + l.seg) * 0.4);
  }
}
