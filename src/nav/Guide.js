import * as THREE from 'three';
import { heightAt } from '../world/terrain.js';
import { FX_LAYER } from '../world/setpieces.js';

/**
 * The guiding wind. Hold G / D-pad up / the GUIDE button: an A* path over the surveyed walkability
 * grid leads to the current objective, and the wind shows it. Inked paper streaks race along the
 * path, sand blows the same way, nearby grass bends with it, and Moth flies ahead on the route.
 * If the player wanders without getting closer for a while, a softer gust plays on its own.
 */
const NC = 2;            // nav cell size (m)
const SEG = 18;          // ribbon segments
const STREAKS = 14;

export class Guide {
  constructor({ scene, survey, companion, audio, grass }) {
    this.scene = scene; this.companion = companion; this.audio = audio; this.grass = grass;
    this._buildGrid(survey);
    this.path = null; this.pathLen = 0; this.cum = [];
    this.strength = 0; this.holding = false; this.soft = 0; this.repath = 0;
    this.target = null; this.enabledFx = true; this.autoHint = true;
    this.wander = { best: Infinity, t: 0, moved: 0, last: null, cooldown: 30 };
    this.t = 0; this.cueCd = 0;
    this._buildStreaks(); this._buildSand();
    this.active = false; this._grassTouched = new Set();
  }

  // ---------------------------------------------------------------- walkability + A*
  _buildGrid(sv) {
    const n = Math.floor((sv.N * sv.CELL) / NC); this.n = n; this.x0 = sv.X0; this.z0 = sv.Z0;
    const ok = new Uint8Array(n * n), gh = new Float32Array(n * n), f = NC / sv.CELL;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let free = true, g = 0;
      for (let b = 0; b < f && free; b++) for (let a = 0; a < f; a++) { const k = (j * f + b) * sv.N + (i * f + a); if (sv.top[k] > 0.3) { free = false; break; } g += sv.ground[k]; }
      gh[j * n + i] = g / (f * f);
      const x = this.x0 + (i + 0.5) * NC, z = this.z0 + (j + 0.5) * NC;
      ok[j * n + i] = free && Math.max(Math.abs(x), Math.abs(z)) < 128 ? 1 : 0;
    }
    // too-steep cells (neighbour height jump > 1.3 m over 2 m) are blocked too
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const h = gh[j * n + i];
      if (Math.abs(gh[j * n + i + 1] - h) > 1.3 || Math.abs(gh[(j + 1) * n + i] - h) > 1.3) ok[j * n + i] = 0;
    }
    this.ok = ok; this.gh = gh;
  }
  cell(x, z) { return [Math.floor((x - this.x0) / NC), Math.floor((z - this.z0) / NC)]; }
  center(i, j) { return [this.x0 + (i + 0.5) * NC, this.z0 + (j + 0.5) * NC]; }
  walkable(i, j) { return i >= 0 && j >= 0 && i < this.n && j < this.n && this.ok[j * this.n + i] === 1; }
  nearestWalkable(i, j) {
    if (this.walkable(i, j)) return [i, j];
    for (let r = 1; r < 14; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (this.walkable(i + di, j + dj)) return [i + di, j + dj];
    }
    return null;
  }
  /** A* (8-connected) from world (sx,sz) to (tx,tz); returns smoothed [[x,z],...] or null. */
  findPath(sx, sz, tx, tz) {
    const n = this.n, s = this.nearestWalkable(...this.cell(sx, sz)), t = this.nearestWalkable(...this.cell(tx, tz));
    if (!s || !t) return null;
    const S = s[1] * n + s[0], T = t[1] * n + t[0];
    const g = new Float32Array(n * n).fill(Infinity), from = new Int32Array(n * n).fill(-1), closed = new Uint8Array(n * n);
    const heap = new MinHeap();
    const hfn = (k) => { const dx = Math.abs((k % n) - t[0]), dz = Math.abs(((k / n) | 0) - t[1]); return (dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz)); };
    g[S] = 0; heap.push(S, hfn(S));
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    let found = false, iter = 0;
    while (heap.size && iter++ < 60000) {
      const k = heap.pop(); if (closed[k]) continue; closed[k] = 1;
      if (k === T) { found = true; break; }
      const i = k % n, j = (k / n) | 0;
      for (const [di, dj, c] of D) {
        const a = i + di, b = j + dj; if (!this.walkable(a, b)) continue;
        if (di && dj && (!this.walkable(i + di, j) || !this.walkable(i, j + dj))) continue; // no corner cutting
        const kk = b * n + a; if (closed[kk]) continue;
        const climb = Math.abs(this.gh[kk] - this.gh[k]);
        const ng = g[k] + c + climb * 1.5;
        if (ng < g[kk]) { g[kk] = ng; from[kk] = k; heap.push(kk, ng + hfn(kk)); }
      }
    }
    if (!found) return null;
    const cells = []; for (let k = T; k !== -1; k = from[k]) cells.push(k); cells.reverse();
    // string pulling with grid line-of-sight
    const pts = [cells[0]];
    let anchor = 0;
    for (let q = 2; q < cells.length; q++) if (!this._los(cells[anchor], cells[q])) { anchor = q - 1; pts.push(cells[anchor]); }
    pts.push(cells[cells.length - 1]);
    const out = pts.map((k) => this.center(k % n, (k / n) | 0));
    out[0] = [sx, sz];
    return out;
  }
  _los(a, b) {
    const n = this.n; let x0 = a % n, y0 = (a / n) | 0; const x1 = b % n, y1 = (b / n) | 0;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx - dy;
    for (;;) {
      if (!this.walkable(x0, y0)) return false;
      if (x0 === x1 && y0 === y1) return true;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
      if (!this.walkable(x0, y0)) return false;
    }
  }
  _setPath(p) {
    this.path = p; this.cum = [0];
    for (let i = 1; i < p.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    this.pathLen = this.cum[this.cum.length - 1];
  }
  /** Point + tangent at distance d along the current path. */
  at(d, out = { x: 0, z: 0, tx: 0, tz: 1 }) {
    const p = this.path, c = this.cum; d = Math.max(0, Math.min(this.pathLen, d));
    let i = 1; while (i < c.length - 1 && c[i] < d) i++;
    const seg = c[i] - c[i - 1] || 1, u = (d - c[i - 1]) / seg;
    out.x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u; out.z = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u;
    out.tx = (p[i][0] - p[i - 1][0]) / seg; out.tz = (p[i][1] - p[i - 1][1]) / seg;
    return out;
  }

  // ---------------------------------------------------------------- visuals
  _buildStreaks() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 1 } },
      vertexShader: 'attribute vec2 uvv; attribute float alpha; varying vec2 vUv; varying float vA; void main(){ vUv = uvv; vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uOpacity; varying vec2 vUv; varying float vA;
        void main(){
          float edge = step(vUv.y, 0.22) + step(0.78, vUv.y);              // inked edges, paper core
          vec3 col = mix(vec3(1.0, 0.965, 0.9), vec3(0.14, 0.08, 0.11), clamp(edge, 0.0, 1.0));
          float a = smoothstep(0.0, 0.25, vUv.x) * (1.0 - smoothstep(0.6, 1.0, vUv.x)) * vA * uOpacity;
          // dry-brush breaks along the stroke
          float brk = step(0.18, fract(vUv.x * 7.0 + vUv.y * 0.6));
          gl_FragColor = vec4(col, a * mix(0.45, 1.0, brk));
        }`,
    });
    this.streaks = [];
    for (let s = 0; s < STREAKS; s++) {
      const g = new THREE.BufferGeometry(), nV = (SEG + 1) * 2;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nV * 3), 3));
      const uv = new Float32Array(nV * 2); for (let i = 0; i <= SEG; i++) { uv[i * 4] = i / SEG; uv[i * 4 + 1] = 0; uv[i * 4 + 2] = i / SEG; uv[i * 4 + 3] = 1; }
      g.setAttribute('uvv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(nV).fill(1), 1));
      const idx = []; for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setIndex(idx);
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.layers.set(FX_LAYER); m.visible = false; m.renderOrder = 5;
      this.scene.add(m);
      const st = { m, s: 0, len: 4, speed: 16, h: 1, w: 0.12, ph: 0, side: 0, life: 0 };
      this._respawnStreak(st, -2 - Math.random() * 10); this.streaks.push(st);
    }
    this.streakMat = mat;
  }
  _buildSand() {
    const n = 320, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.sand = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff1d8, size: 0.2, transparent: true, opacity: 0, depthWrite: false }));
    this.sand.frustumCulled = false; this.sand.layers.set(FX_LAYER); this.scene.add(this.sand);
    this.sandP = Array.from({ length: n }, () => ({ d: Math.random() * 30, off: (Math.random() - 0.5) * 7, y: Math.random() * 1.6, sp: 8 + Math.random() * 8, ph: Math.random() * 6 }));
  }
  _respawnStreak(st, near) {
    st.s = near + Math.random() * 8; st.len = 7 + Math.random() * 6; st.speed = 12 + Math.random() * 7;
    st.h = 0.35 + Math.random() * 1.4; st.w = 0.2 + Math.random() * 0.22; st.side = (Math.random() - 0.5) * 3.2; st.ph = Math.random() * 6; st.life = 0;
  }

  // ---------------------------------------------------------------- per frame
  /** objective: {x,z} or null; ctx: { pos, holding, mode, inCombat, camera } */
  update(dt, { objective, pos, holding, playing, camera }) {
    this.t += dt; this.cueCd -= dt; this.repath -= dt;
    this.target = objective;
    const want = playing && !!objective && (holding || this.soft > 0);
    if (want && (this.repath <= 0 || !this.path)) {
      this.repath = 0.6;
      const p = this.findPath(pos.x, pos.z, objective.x, objective.z);
      if (p && p.length > 1) this._setPath(p); else this.path = null;
    }
    const goal = want && this.path ? (holding ? 1 : 0.55) : 0;
    this.strength += (goal - this.strength) * Math.min(1, dt * (goal > this.strength ? 4 : 2.8));
    if (this.soft > 0) this.soft -= dt;
    if (holding && !this.holding && this.cueCd <= 0 && objective) { this.audio?.cue('guide'); this.cueCd = 1.2; }
    if (!holding && this.holding) this.companion.follow();
    this.holding = holding;
    this.active = this.strength > 0.02 && !!this.path;
    this._wander(dt, objective, pos, playing && !holding);
    if (!this.active) { for (const st of this.streaks) st.m.visible = false; this.sand.material.opacity = 0; this._restoreGrass(); if (!holding && this._mothLed) { this.companion.follow(); this.companion.lookTarget = null; this._mothLed = false; } return; }

    // progress of the player along the path (closest point on the first segments)
    const near = this._closestD(pos);
    const fx = this.enabledFx;
    // streaks
    const camPos = camera.position, tmp = {}, v = new THREE.Vector3(), side = new THREE.Vector3(), toCam = new THREE.Vector3();
    const reach = Math.min(this.pathLen, near + 42);
    this.streakMat.uniforms.uOpacity.value = Math.min(0.9, this.strength);
    for (let si = 0; si < this.streaks.length; si++) {
      const st = this.streaks[si];
      const used = holding ? this.streaks.length : 6;
      st.m.visible = fx && si < used;
      if (!st.m.visible) continue;
      st.life += dt; st.s += st.speed * dt;
      if (st.s - st.len > reach || st.s < near - 2 || st.life > 4) this._respawnStreak(st, near - 1);
      const pos3 = st.m.geometry.attributes.position, al = st.m.geometry.attributes.alpha;
      for (let i = 0; i <= SEG; i++) {
        const d = st.s - st.len + (i / SEG) * st.len;
        this.at(d, tmp);
        const wob = Math.sin(d * 0.45 + st.ph + this.t * 2.2) * 0.9;
        const px = tmp.x - tmp.tz * (st.side + wob), pz = tmp.z + tmp.tx * (st.side + wob);
        const y = heightAt(px, pz) + st.h + Math.sin(d * 0.8 + st.ph) * 0.25 + (i / SEG) * 0.15;
        v.set(px, y, pz);
        toCam.copy(camPos).sub(v).normalize();
        side.set(tmp.tx, 0, tmp.tz).cross(toCam).normalize();
        const w = st.w * Math.sin((i / SEG) * Math.PI) * (0.6 + 0.4 * this.strength);
        pos3.setXYZ(i * 2, v.x + side.x * w, v.y + side.y * w, v.z + side.z * w);
        pos3.setXYZ(i * 2 + 1, v.x - side.x * w, v.y - side.y * w, v.z - side.z * w);
        const fade = d > reach - 6 ? Math.max(0, (reach - d) / 6) : 1;
        al.setX(i * 2, fade); al.setX(i * 2 + 1, fade);
      }
      pos3.needsUpdate = true; al.needsUpdate = true;
    }
    // blowing sand
    const sp = this.sand.geometry.attributes.position;
    this.sand.material.opacity = fx ? 0.85 * this.strength : 0;
    for (let k = 0; k < this.sandP.length; k++) {
      const p = this.sandP[k];
      p.d += p.sp * dt; if (p.d > 28) { p.d = -2 + Math.random() * 4; p.off = (Math.random() - 0.5) * 7; p.y = Math.random() * 1.4; }
      this.at(near + p.d, tmp);
      const o = p.off + Math.sin(this.t * 3 + p.ph) * 0.3;
      const px = tmp.x - tmp.tz * o, pz = tmp.z + tmp.tx * o;
      sp.setXYZ(k, px, heightAt(px, pz) + 0.1 + p.y + Math.sin(this.t * 5 + p.ph) * 0.12, pz);
    }
    sp.needsUpdate = true;
    // grass bends toward the path direction
    this._bendGrass(pos, near);
    // Moth leads the way
    const ahead = this.at(Math.min(this.pathLen, near + 6 + Math.sin(this.t * 1.5) * 1.2), {});
    if (holding || this.soft > 0) {
      this.companion.goTo(new THREE.Vector3(ahead.x, heightAt(ahead.x, ahead.z) + 2.1, ahead.z));
      const look = this.at(Math.min(this.pathLen, near + 14), {});
      this.companion.lookTarget = new THREE.Vector3(look.x, heightAt(look.x, look.z) + 2, look.z);
      this._mothLed = true;
    }
  }
  _closestD(pos) {
    let best = Infinity, bd = 0; const p = this.path;
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1][0], az = p[i - 1][1], bx = p[i][0], bz = p[i][1], L = this.cum[i] - this.cum[i - 1] || 1;
      const u = Math.max(0, Math.min(1, ((pos.x - ax) * (bx - ax) + (pos.z - az) * (bz - az)) / (L * L)));
      const d = Math.hypot(ax + (bx - ax) * u - pos.x, az + (bz - az) * u - pos.z);
      if (d < best) { best = d; bd = this.cum[i - 1] + u * L; }
    }
    return bd;
  }
  _bendGrass(pos, near) {
    const G = this.grass; if (!G) return;
    const dir = this.at(near + 4, {}), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const axis = new THREE.Vector3(dir.tz, 0, -dir.tx); // bend around the axis perpendicular to the wind
    const qb = new THREE.Quaternion();
    for (let i = 0; i < G.list.length; i++) {
      const [x, z, sc, ry] = G.list[i];
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d > 26) { if (this._grassTouched.has(i)) { this._grassTouched.delete(i); this._setGrass(i, 0, axis, m, q, e, v, s, qb); } continue; }
      const k = this.strength * (1 - d / 26) * (0.5 + 0.25 * Math.sin(this.t * 7 + x * 0.7 + z * 0.3));
      this._grassTouched.add(i); this._setGrass(i, k * 0.9, axis, m, q, e, v, s, qb);
    }
    G.mesh.instanceMatrix.needsUpdate = true;
  }
  _setGrass(i, k, axis, m, q, e, v, s, qb) {
    const G = this.grass, [x, z, sc, ry] = G.list[i];
    q.setFromEuler(e.set(0, ry, 0)); qb.setFromAxisAngle(axis, k); q.premultiply(qb);
    m.compose(v.set(x, heightAt(x, z) - 0.05, z), q, s.set(sc, sc, sc)); G.mesh.setMatrixAt(i, m);
  }
  _restoreGrass() {
    if (!this._grassTouched.size || !this.grass) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), qb = new THREE.Quaternion(), ax = new THREE.Vector3(1, 0, 0);
    for (const i of this._grassTouched) this._setGrass(i, 0, ax, m, q, e, v, s, qb);
    this._grassTouched.clear(); this.grass.mesh.instanceMatrix.needsUpdate = true;
  }
  /** Auto soft hint: wandering a while without getting closer to the objective. */
  _wander(dt, objective, pos, eligible) {
    const w = this.wander; w.cooldown -= dt;
    if (!objective || !eligible || !this.autoHint) { w.t = 0; w.moved = 0; w.best = Infinity; w.last = null; return false; }
    const d = Math.hypot(objective.x - pos.x, objective.z - pos.z);
    if (w.last) w.moved += Math.hypot(pos.x - w.last.x, pos.z - w.last.z);
    w.last = { x: pos.x, z: pos.z };
    if (d < w.best - 6) { w.best = d; w.t = 0; w.moved = 0; return false; }
    w.t += dt;
    if (d < 14) return false;
    if (w.cooldown <= 0 && ((w.t > 45 && w.moved > 40) || w.t > 75)) {
      w.cooldown = 90; w.t = 0; w.moved = 0; w.best = d;
      this.soft = 4.5; this.repath = 0; this.audio?.cue('guideSoft');
      this.onSoftHint?.();
      return true;
    }
    return false;
  }
  /** Debug/test hook: trigger the soft hint now. */
  softHint() { this.soft = 4.5; this.repath = 0; this.onSoftHint?.(); }
}

class MinHeap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pri) {
    const k = this.k, p = this.p; let i = k.length; k.push(key); p.push(pri);
    while (i > 0) { const par = (i - 1) >> 1; if (p[par] <= p[i]) break; [k[par], k[i]] = [k[i], k[par]]; [p[par], p[i]] = [p[i], p[par]]; i = par; }
  }
  pop() {
    const k = this.k, p = this.p, top = k[0], lk = k.pop(), lp = p.pop();
    if (k.length) {
      k[0] = lk; p[0] = lp; let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < k.length && p[l] < p[m]) m = l; if (r < k.length && p[r] < p[m]) m = r; if (m === i) break; [k[m], k[i]] = [k[i], k[m]]; [p[m], p[i]] = [p[i], p[m]]; i = m; }
    }
    return top;
  }
}
