import { INK } from './inkmap.js';

/**
 * Minimap (corner, rotates with the camera or north-up), compass strip and the full map (M / Back)
 * with fog of war. Everything is drawn in ink on paper over the surveyed map from inkmap.js.
 * World -> map: north = -z is up, east = +x is right, 2 px per metre on the base map.
 */
const PAPER = '#f4e7cc', RED = '#c8323c', GOLD = '#d69a2a', TEAL = '#2f8c8a';
const FOG_N = 75, FOG_CELL = 4, HALF = 150;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const headingOf = (dx, dz) => Math.atan2(dx, -dz);  // 0 = north, +pi/2 = east

export class MapUI {
  constructor({ paperMap, landmarks, pois, roads }) {
    this.base = this._withRoads(paperMap, roads);
    this.S = this.base.width / (HALF * 2);
    this.landmarks = landmarks; this.pois = pois;
    this.fog = new Uint8Array(FOG_N * FOG_N);
    this.fogCanvas = document.createElement('canvas'); this.fogCanvas.width = this.fogCanvas.height = FOG_N;
    this.fogDirty = true;
    this.discovered = new Set();
    this.markers = [];     // dynamic: { x, z, icon, color, label }
    this.objective = null; // { x, z, label }
    this.settings = { minimap: true, northUp: false, compass: true };
    this.open = false;
    this._build();
    this._t = 0;
  }

  _withRoads(src, roads) {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d'); g.drawImage(src, 0, 0);
    const S = c.width / (HALF * 2);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of roads) {
      g.beginPath();
      r.forEach(([x, z], i) => { const px = (x + HALF) * S, py = (z + HALF) * S; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      g.strokeStyle = 'rgba(36,21,29,0.85)'; g.lineWidth = 4.5; g.setLineDash([]); g.stroke();
      g.strokeStyle = '#efdcb8'; g.lineWidth = 2.6; g.setLineDash([5, 3]); g.stroke();
    }
    g.setLineDash([]);
    return c;
  }

  _build() {
    const wrapEl = document.createElement('div'); wrapEl.id = 'minimap';
    this.mini = document.createElement('canvas'); this.mini.width = this.mini.height = 200;
    wrapEl.appendChild(this.mini); document.body.appendChild(wrapEl); this.miniWrap = wrapEl;
    const comp = document.createElement('div'); comp.id = 'compass';
    this.comp = document.createElement('canvas'); this.comp.width = 560; this.comp.height = 46;
    comp.appendChild(this.comp); document.body.appendChild(comp); this.compWrap = comp;
    const full = document.createElement('div'); full.id = 'fullmap'; full.className = 'hidden';
    full.innerHTML = '<div class="fm-panel"><h2>The Pink Sands</h2><canvas></canvas><div class="fm-legend"></div><p class="small"><b>M</b> / <b>Back</b> / <b>Esc</b> close &middot; explore or climb lookouts to reveal the map</p></div>';
    document.body.appendChild(full); this.fullEl = full; this.fullCanvas = full.querySelector('canvas');
    this.fullCanvas.width = this.fullCanvas.height = 760;
    full.querySelector('.fm-legend').innerHTML = [
      ['objective', 'Objective'], ['encounter', 'Fight'], ['boss', 'Boss'], ['checkpoint', 'Checkpoint'], ['npc', 'Pilgrim'],
      ['lookout', 'Lookout'], ['cache', 'Cache'], ['shrine', 'Wind shrine'], ['castle', 'Castle / fort'], ['tower', 'Tower'],
    ].map(([ic, t]) => `<span><canvas data-icon="${ic}" width="22" height="22"></canvas>${t}</span>`).join('');
    for (const cv of full.querySelectorAll('.fm-legend canvas')) { const g = cv.getContext('2d'); drawIcon(g, cv.dataset.icon, 11, 11, 8); }
  }

  // ---------------------------------------------------------------- fog of war
  reveal(x, z, r) {
    const i0 = Math.max(0, Math.floor((x - r + HALF) / FOG_CELL)), i1 = Math.min(FOG_N - 1, Math.floor((x + r + HALF) / FOG_CELL));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / FOG_CELL)), j1 = Math.min(FOG_N - 1, Math.floor((z + r + HALF) / FOG_CELL));
    let changed = false;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = -HALF + (i + 0.5) * FOG_CELL, cz = -HALF + (j + 0.5) * FOG_CELL;
      if (!this.fog[j * FOG_N + i] && Math.hypot(cx - x, cz - z) < r) { this.fog[j * FOG_N + i] = 1; changed = true; }
    }
    if (changed) this.fogDirty = true;
    return changed;
  }
  revealed(x, z) {
    const i = Math.floor((x + HALF) / FOG_CELL), j = Math.floor((z + HALF) / FOG_CELL);
    return i >= 0 && j >= 0 && i < FOG_N && j < FOG_N && !!this.fog[j * FOG_N + i];
  }
  get explored() { let n = 0; for (const v of this.fog) n += v; return n / this.fog.length; }
  saveFog() { let s = ''; for (let i = 0; i < this.fog.length; i += 6) { let v = 0; for (let k = 0; k < 6; k++) v |= (this.fog[i + k] ?? 0) << k; s += String.fromCharCode(48 + v); } return s; }
  loadFog(s) { this.fog.fill(0); if (!s) return; for (let c = 0; c < s.length; c++) { const v = s.charCodeAt(c) - 48; for (let k = 0; k < 6; k++) if (c * 6 + k < this.fog.length) this.fog[c * 6 + k] = (v >> k) & 1; } this.fogDirty = true; }
  _fogImage() {
    if (!this.fogDirty) return this.fogCanvas;
    const g = this.fogCanvas.getContext('2d'), img = g.createImageData(FOG_N, FOG_N);
    for (let k = 0; k < this.fog.length; k++) { const p = k * 4; img.data[p] = 228; img.data[p + 1] = 214; img.data[p + 2] = 186; img.data[p + 3] = this.fog[k] ? 0 : 255; }
    g.putImageData(img, 0, 0); this.fogDirty = false;
    return this.fogCanvas;
  }

  // ---------------------------------------------------------------- per-frame
  update(dt, { pos, facing, camHeading, visible }) {
    this._t += dt;
    const show = visible && !this.open;
    this.miniWrap.classList.toggle('show', show && this.settings.minimap);
    this.compWrap.classList.toggle('show', show && this.settings.compass);
    if (show && this.settings.minimap) this._drawMini(pos, facing, camHeading);
    if (show && this.settings.compass) this._drawCompass(pos, camHeading);
    if (this.open) this._drawFull(pos, facing);
  }

  _icons(pos) {
    const out = [];
    for (const l of this.landmarks) if (l.far || this.discovered.has(l.id) || this.revealed(l.x, l.z)) out.push({ x: l.x, z: l.z, icon: l.icon, label: l.name, dim: !this.discovered.has(l.id) });
    for (const p of this.pois) {
      if (p.kind === 'shrine') continue; // drawn as landmark
      if (!this.revealed(p.x, p.z) && !p.found) continue;
      out.push({ x: p.x, z: p.z, icon: p.kind, label: p.name ?? (p.kind === 'cache' ? 'Cache' : 'Lookout'), dim: !!p.found });
    }
    for (const m of this.markers) out.push(m);
    return out;
  }

  _drawMini(pos, facing, camHeading) {
    const c = this.mini, g = c.getContext('2d'), W = c.width, r = W / 2 - 6, zoom = 1.45; // px per metre
    const rot = this.settings.northUp ? 0 : -camHeading;
    g.clearRect(0, 0, W, W);
    g.save(); g.beginPath(); g.arc(W / 2, W / 2, r, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#e4d6ba'; g.fillRect(0, 0, W, W);
    g.translate(W / 2, W / 2); g.rotate(rot);
    const k = zoom / this.S;
    g.drawImage(this.base, -(pos.x + HALF) * zoom, -(pos.z + HALF) * zoom, this.base.width * k, this.base.height * k);
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 0.92; g.drawImage(this._fogImage(), -(pos.x + HALF) * zoom, -(pos.z + HALF) * zoom, FOG_N * FOG_CELL * zoom, FOG_N * FOG_CELL * zoom); g.globalAlpha = 1;
    const to = (x, z) => [(x - pos.x) * zoom, (z - pos.z) * zoom];
    for (const ic of this._icons(pos)) {
      let [x, y] = to(ic.x, ic.z);
      const d = Math.hypot(x, y);
      if (d > r - 8) { if (!ic.edge) continue; x *= (r - 9) / d; y *= (r - 9) / d; }
      g.save(); g.translate(x, y); g.rotate(-rot); g.globalAlpha = ic.dim ? 0.55 : 1; drawIcon(g, ic.icon, 0, 0, 6.5, ic.color); g.restore();
    }
    if (this.objective) {
      let [x, y] = to(this.objective.x, this.objective.z); const d = Math.hypot(x, y);
      if (d > r - 10) { x *= (r - 10) / d; y *= (r - 10) / d; }
      g.save(); g.translate(x, y); g.rotate(-rot); drawIcon(g, 'objective', 0, 0, 8 + Math.sin(this._t * 5) * 1.2); g.restore();
    }
    g.restore();
    // player arrow
    g.save(); g.translate(W / 2, W / 2); g.rotate(rot + headingOf(Math.sin(facing), Math.cos(facing)));
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath();
    g.fillStyle = RED; g.fill(); g.lineWidth = 2.2; g.strokeStyle = INK; g.stroke(); g.restore();
    // rim + north tick
    g.lineWidth = 4; g.strokeStyle = INK; g.beginPath(); g.arc(W / 2, W / 2, r, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.2; g.beginPath(); g.arc(W / 2, W / 2, r - 5, 0, Math.PI * 2); g.stroke();
    const na = rot - Math.PI / 2;
    const nx = W / 2 + Math.cos(na) * (r - 1), ny = W / 2 + Math.sin(na) * (r - 1);
    g.fillStyle = PAPER; g.beginPath(); g.arc(nx, ny, 10, 0, Math.PI * 2); g.fill(); g.lineWidth = 2; g.stroke();
    g.fillStyle = RED; g.font = 'bold 13px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nx, ny + 1);
  }

  _drawCompass(pos, cam) {
    const c = this.comp, g = c.getContext('2d'), W = c.width, H = c.height, half = W / 2 - 14, fov = Math.PI * 0.55;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(244,231,204,0.94)'; g.strokeStyle = INK; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(10, 4); g.lineTo(W - 10, 4); g.lineTo(W - 2, 15); g.lineTo(W - 10, 26); g.lineTo(10, 26); g.lineTo(2, 15); g.closePath(); g.fill(); g.stroke();
    const X = (a) => W / 2 + (wrap(a - cam) / fov) * half;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 15) {
      const a = (d * Math.PI) / 180, x = X(a); if (Math.abs(wrap(a - cam)) > fov) continue;
      const card = { 0: 'N', 90: 'E', 180: 'S', 270: 'W', 45: 'NE', 135: 'SE', 225: 'SW', 315: 'NW' }[d];
      if (card) { g.fillStyle = d === 0 ? RED : INK; g.font = `bold ${card.length === 1 ? 15 : 11}px Georgia, serif`; g.fillText(card, x, 15.5); }
      else { g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, 8); g.lineTo(x, d % 45 === 0 ? 22 : 13); g.stroke(); }
    }
    // landmarks + objective
    const items = this._icons(pos).filter((ic) => !ic.dim || ic.icon === 'encounter' || ic.icon === 'boss').map((ic) => ({ ...ic, d: Math.hypot(ic.x - pos.x, ic.z - pos.z) })).filter((ic) => ic.d < 220 && ic.d > 4);
    for (const ic of items) {
      const a = headingOf(ic.x - pos.x, ic.z - pos.z); if (Math.abs(wrap(a - cam)) > fov) continue;
      g.globalAlpha = Math.max(0.35, 1 - ic.d / 260); drawIcon(g, ic.icon, X(a), 15, 5.5, ic.color); g.globalAlpha = 1;
    }
    if (this.objective) {
      const dx = this.objective.x - pos.x, dz = this.objective.z - pos.z, a = headingOf(dx, dz), dist = Math.hypot(dx, dz);
      let x = X(a); const off = Math.abs(wrap(a - cam)) > fov; if (off) x = wrap(a - cam) > 0 ? W - 18 : 18;
      drawIcon(g, 'objective', x, 15, 8);
      g.font = 'bold 12px Georgia, serif'; g.fillStyle = INK;
      const t = `${Math.round(dist)} m`; const tw = g.measureText(t).width + 10;
      g.fillStyle = PAPER; g.fillRect(x - tw / 2, 29, tw, 16); g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect(x - tw / 2, 29, tw, 16);
      g.fillStyle = RED; g.fillText(t, x, 37.5);
    }
  }

  _drawFull(pos, facing) {
    const c = this.fullCanvas, g = c.getContext('2d'), W = c.width, s = W / (HALF * 2);
    g.fillStyle = '#e4d6ba'; g.fillRect(0, 0, W, W);
    g.drawImage(this.base, 0, 0, W, W);
    g.imageSmoothingEnabled = true; g.drawImage(this._fogImage(), 0, 0, W, W);
    // hatch the fog so it reads as unexplored parchment
    g.save(); g.globalAlpha = 0.18; g.strokeStyle = INK; g.lineWidth = 1;
    for (let j = 0; j < FOG_N; j++) for (let i = 0; i < FOG_N; i++) if (!this.fog[j * FOG_N + i]) { const x = i * FOG_CELL * s, y = j * FOG_CELL * s, w = FOG_CELL * s; g.beginPath(); g.moveTo(x, y + w); g.lineTo(x + w, y); g.stroke(); }
    g.restore();
    const P = (x, z) => [(x + HALF) * s, (z + HALF) * s];
    g.font = 'italic 13px Georgia, serif'; g.textAlign = 'center';
    for (const ic of this._icons(pos)) {
      const [x, y] = P(ic.x, ic.z); g.globalAlpha = ic.dim ? 0.6 : 1; drawIcon(g, ic.icon, x, y, 9, ic.color); g.globalAlpha = 1;
      if (ic.label && (this.landmarks.some((l) => l.name === ic.label) || ic.icon === 'boss' || ic.icon === 'encounter')) {
        const tw = g.measureText(ic.label).width + 8; g.fillStyle = 'rgba(244,231,204,0.85)'; g.fillRect(x - tw / 2, y + 11, tw, 15);
        g.fillStyle = INK; g.fillText(ic.label, x, y + 22);
      }
    }
    if (this.objective) { const [x, y] = P(this.objective.x, this.objective.z); drawIcon(g, 'objective', x, y, 12 + Math.sin(this._t * 5) * 1.5); }
    const [px, py] = P(pos.x, pos.z);
    g.save(); g.translate(px, py); g.rotate(headingOf(Math.sin(facing), Math.cos(facing)));
    g.beginPath(); g.moveTo(0, -14); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fillStyle = RED; g.fill(); g.lineWidth = 2.5; g.strokeStyle = INK; g.stroke(); g.restore();
    // compass rose
    g.save(); g.translate(W - 48, 52); g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 2;
    for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -30); g.lineTo(6, 0); g.lineTo(-6, 0); g.closePath(); k === 3 ? (g.fillStyle = RED, g.fill()) : g.stroke(); }
    g.fillStyle = INK; g.font = 'bold 15px Georgia, serif'; g.fillText('N', 0, -34); g.restore();
    g.strokeStyle = INK; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, W - 6);
    g.font = 'italic 14px Georgia, serif'; g.fillStyle = INK; g.textAlign = 'left';
    g.fillText(`Explored ${Math.round(this.explored * 100)}%`, 14, W - 14);
  }

  toggle(force) { this.open = force ?? !this.open; this.fullEl.classList.toggle('hidden', !this.open); return this.open; }
}

/** Small ink glyphs used on the map, minimap and compass. */
export function drawIcon(g, icon, x, y, s, color) {
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineWidth = Math.max(1.4, s * 0.26); g.strokeStyle = INK;
  const fill = (c) => { g.fillStyle = c; g.fill(); g.stroke(); };
  switch (icon) {
    case 'objective': g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.7, 0); g.lineTo(0, s); g.lineTo(-s * 0.7, 0); g.closePath(); fill(color ?? RED);
      g.beginPath(); g.arc(0, 0, s * 0.25, 0, 7); g.fillStyle = PAPER; g.fill(); break;
    case 'encounter': g.lineWidth = s * 0.3; g.strokeStyle = color ?? RED; g.beginPath(); g.moveTo(-s * 0.8, -s * 0.8); g.lineTo(s * 0.8, s * 0.8); g.moveTo(s * 0.8, -s * 0.8); g.lineTo(-s * 0.8, s * 0.8); g.stroke();
      g.lineWidth = s * 0.12; g.strokeStyle = INK; g.stroke(); break;
    case 'boss': g.beginPath(); g.arc(0, 0, s * 0.9, 0, 7); fill(color ?? RED); g.fillStyle = INK; g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; g.moveTo(Math.cos(a) * s * 0.35, Math.sin(a) * s * 0.35); g.lineTo(Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8); } g.stroke(); break;
    case 'checkpoint': g.beginPath(); g.moveTo(-s * 0.4, s); g.lineTo(-s * 0.4, -s); g.stroke(); g.beginPath(); g.moveTo(-s * 0.4, -s); g.lineTo(s * 0.8, -s * 0.55); g.lineTo(-s * 0.4, -s * 0.1); g.closePath(); fill(color ?? TEAL); break;
    case 'npc': g.beginPath(); g.arc(0, 0, s * 0.45, 0, 7); fill(color ?? '#3a6fb0'); break;
    case 'lookout': g.beginPath(); g.ellipse(0, 0, s, s * 0.55, 0, 0, 7); fill(PAPER); g.beginPath(); g.arc(0, 0, s * 0.3, 0, 7); g.fillStyle = INK; g.fill(); break;
    case 'cache': g.beginPath(); g.moveTo(-s * 0.3, -s); g.lineTo(s * 0.3, -s); g.quadraticCurveTo(s * 1.1, -s * 0.2, s * 0.5, s * 0.8); g.lineTo(-s * 0.5, s * 0.8); g.quadraticCurveTo(-s * 1.1, -s * 0.2, -s * 0.3, -s); g.closePath(); fill(color ?? GOLD); break;
    case 'shrine': g.beginPath(); g.moveTo(-s, -s * 0.2); g.lineTo(0, -s); g.lineTo(s, -s * 0.2); g.closePath(); fill(TEAL); g.beginPath(); g.moveTo(-s * 0.6, -s * 0.2); g.lineTo(-s * 0.6, s * 0.9); g.moveTo(s * 0.6, -s * 0.2); g.lineTo(s * 0.6, s * 0.9); g.stroke(); break;
    case 'castle': case 'citadel': case 'fort': {
      const big = icon === 'citadel' ? 1.25 : 1;
      g.beginPath(); g.moveTo(-s * big, s); g.lineTo(-s * big, -s * 0.5); g.lineTo(-s * 0.5, -s * 0.5); g.lineTo(-s * 0.5, -s * 0.15); g.lineTo(0, -s * 0.15); g.lineTo(0, -s * (icon === 'fort' ? 0.5 : 1.2)); g.lineTo(s * 0.5, -s * (icon === 'fort' ? 0.5 : 1.2)); g.lineTo(s * 0.5, -s * 0.15); g.lineTo(s * big, -s * 0.5); g.lineTo(s * big, s); g.closePath();
      fill(icon === 'citadel' ? GOLD : '#efd9b8'); if (icon === 'citadel') { g.beginPath(); g.moveTo(s * 0.25, -s * 1.2); g.lineTo(s * 0.25, -s * 1.9); g.stroke(); } break; }
    case 'tower': g.beginPath(); g.moveTo(-s * 0.45, s); g.lineTo(-s * 0.35, -s * 0.6); g.lineTo(0, -s * 1.1); g.lineTo(s * 0.35, -s * 0.6); g.lineTo(s * 0.45, s); g.closePath(); fill('#efd9b8'); break;
    case 'town': g.beginPath(); g.arc(-s * 0.4, s * 0.1, s * 0.55, Math.PI, 0); g.lineTo(s * 0.15, s * 0.8); g.lineTo(-s * 0.95, s * 0.8); g.closePath(); fill('#5fa8c4'); g.beginPath(); g.moveTo(s * 0.4, s * 0.8); g.lineTo(s * 0.4, -s * 1.1); g.lineTo(s * 0.8, -s * 1.1); g.lineTo(s * 0.8, s * 0.8); g.closePath(); fill('#efd9b8'); break;
    case 'camp': g.beginPath(); g.moveTo(-s, s * 0.8); g.lineTo(0, -s); g.lineTo(s, s * 0.8); g.closePath(); fill(color ?? '#e0405a'); break;
    case 'well': g.beginPath(); g.arc(0, s * 0.2, s * 0.6, 0, 7); fill('#5fa8c4'); g.beginPath(); g.moveTo(-s * 0.8, -s * 0.4); g.lineTo(0, -s); g.lineTo(s * 0.8, -s * 0.4); g.stroke(); break;
    case 'statue': g.beginPath(); g.arc(0, -s * 0.6, s * 0.35, 0, 7); fill('#efd9b8'); g.beginPath(); g.moveTo(-s * 0.4, s); g.lineTo(-s * 0.3, -s * 0.2); g.lineTo(s * 0.3, -s * 0.2); g.lineTo(s * 0.4, s); g.closePath(); fill('#efd9b8'); break;
    case 'arch': g.beginPath(); g.moveTo(-s, s); g.lineTo(-s, -s * 0.2); g.quadraticCurveTo(0, -s * 1.4, s, -s * 0.2); g.lineTo(s, s); g.lineTo(s * 0.45, s); g.lineTo(s * 0.45, 0); g.quadraticCurveTo(0, -s * 0.6, -s * 0.45, 0); g.lineTo(-s * 0.45, s); g.closePath(); fill('#efd9b8'); break;
    case 'bridge': g.beginPath(); g.moveTo(-s * 1.2, -s * 0.3); g.lineTo(s * 1.2, -s * 0.3); g.stroke(); g.beginPath(); g.arc(-s * 0.4, s * 0.6, s * 0.45, Math.PI, 0); g.stroke(); g.beginPath(); g.arc(s * 0.5, s * 0.6, s * 0.45, Math.PI, 0); g.stroke(); break;
    case 'ruin': default: g.beginPath(); g.rect(-s * 0.8, -s * 0.2, s * 0.5, s); g.rect(s * 0.25, -s * 0.8, s * 0.5, s * 1.6); fill('#efd9b8'); break;
  }
  g.restore();
}
