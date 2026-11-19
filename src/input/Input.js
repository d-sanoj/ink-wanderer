import * as THREE from 'three';
import { CONFIG } from '../config.js';

/**
 * Unified input: keyboard + mouse (pointer lock), standard-mapping gamepad,
 * and touch (left-half virtual stick, right-half drag look, jump/run buttons).
 * Call poll(dt) once per frame, then read move / look / run / jump.
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.move = new THREE.Vector2();   // x = right, y = forward (-1..1)
    this.look = new THREE.Vector2();   // radians this frame
    this.run = false;
    this.jumpPressed = false;          // edge-triggered, consumed by game
    this.zoom = 0;
    this.locked = false;
    this.usingGamepad = false;
    this.toggles = new Set();          // one-shot keys like 'KeyF'
    this._mouse = new THREE.Vector2();
    this._padJumpWas = false;
    this._padSkip = false;
    this._padWas = {};
    this.sensitivity = 1; this.invertY = false;
    this.skipHeld = false;
    this._touch = { stickId: null, stickOrigin: new THREE.Vector2(), stick: new THREE.Vector2(), lookId: null, lookLast: new THREE.Vector2(), lookDelta: new THREE.Vector2(), run: false };

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.toggles.add(e.code);
      if (e.code === 'Space') { this.jumpPressed = true; e.preventDefault(); }
      if (e.code === 'Tab' || e.code === 'AltLeft') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    addEventListener('mousemove', (e) => { if (this.locked) { this._mouse.x += e.movementX; this._mouse.y += e.movementY; } });
    addEventListener('mousedown', (e) => { if (!this.locked) return; const c = 'Mouse' + e.button; this.keys.add(c); this.toggles.add(c); });
    addEventListener('mouseup', (e) => this.keys.delete('Mouse' + e.button));
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { this.zoom += Math.sign(e.deltaY) * 0.8; }, { passive: true });
    this._setupTouch();
  }

  requestLock() { if (!this.isTouch) this.canvas.requestPointerLock?.(); }

  /** Hold-to-guide: G, D-pad up, or the touch WIND button. */
  get guideHeld() { return this.keys.has('KeyG') || this.keys.has('PadUp') || this.keys.has('TouchGuide'); }
  consumeToggle(code) { const had = this.toggles.has(code); this.toggles.delete(code); return had; }

  poll(dt) {
    const k = this.keys, c = CONFIG.camera;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    this.run = k.has('ShiftLeft') || k.has('ShiftRight');
    this.look.set(this._mouse.x * c.mouseSensitivity, this._mouse.y * c.mouseSensitivity);
    this.pad = null;
    this._mouse.set(0, 0);

    // ---- gamepad (standard mapping) ----
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || p.mapping !== 'standard') continue;
      const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      const lx = dz(p.axes[0]), ly = dz(p.axes[1]), rx = dz(p.axes[2]), ry = dz(p.axes[3]);
      if (lx || ly || rx || ry || p.buttons.some((b) => b.pressed)) this.usingGamepad = true;
      mx += lx; my -= ly;
      this.look.x += rx * c.stickSensitivity * dt;
      this.look.y += ry * c.stickSensitivity * dt * 0.7;
      const jump = p.buttons[0]?.pressed;           // A / Cross
      this._padSkip = jump;
      if (jump && !this._padJumpWas) this.jumpPressed = true;
      this._padJumpWas = jump;
      // run: hold B / Circle, L3 or right trigger
      if (p.buttons[10]?.pressed || (p.buttons[7]?.value ?? 0) > 0.4) this.run = true;
      const edge = (i, code) => { const b = !!p.buttons[i]?.pressed; if (b && !this._padWas[i]) this.toggles.add(code); this._padWas[i] = b; };
      edge(9, 'Pause'); edge(8, 'KeyM'); edge(3, 'KeyE');
      edge(2, 'PadX'); edge(1, 'PadB'); edge(11, 'PadR3');
      for (const [i, code] of [[3, 'PadY'], [4, 'PadLB'], [12, 'PadUp']]) {
        const b = !!p.buttons[i]?.pressed, was = this.keys.has(code);
        if (b && !was) { this.keys.add(code); this.toggles.add(code); } else if (!b && was) this.keys.delete(code);
      }
      this.pad = p;
      break;
    }

    // ---- touch ----
    const t = this._touch;
    if (t.stickId !== null) { mx += t.stick.x; my -= t.stick.y; }
    this.look.x += t.lookDelta.x * 0.006; this.look.y += t.lookDelta.y * 0.006; t.lookDelta.set(0, 0);
    if (t.run) this.run = true;

    this.skipHeld = k.has('Space') || k.has('Enter') || k.has('KeyE') || this._padSkip || t.skipHeld;
    this.look.multiplyScalar(this.sensitivity); if (this.invertY) this.look.y *= -1;
    this.move.set(mx, my);
    if (this.move.lengthSq() > 1) this.move.normalize();
  }

  _setupTouch() {
    this.isTouch = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
    if (!this.isTouch) return;
    document.body.classList.add('touch');
    const t = this._touch, el = this.canvas;
    const stickEl = document.getElementById('stick'), knob = document.getElementById('stick-knob');
    el.addEventListener('touchstart', (e) => {
      for (const tt of e.changedTouches) {
        if (tt.clientX < innerWidth * 0.45 && t.stickId === null) {
          t.stickId = tt.identifier; t.stickOrigin.set(tt.clientX, tt.clientY); t.stick.set(0, 0);
          stickEl.style.display = 'block'; stickEl.style.left = tt.clientX + 'px'; stickEl.style.top = tt.clientY + 'px';
        } else if (t.lookId === null) { t.lookId = tt.identifier; t.lookLast.set(tt.clientX, tt.clientY); }
      }
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      for (const tt of e.changedTouches) {
        if (tt.identifier === t.stickId) {
          t.stick.set(tt.clientX - t.stickOrigin.x, tt.clientY - t.stickOrigin.y).divideScalar(55);
          if (t.stick.length() > 1) t.stick.normalize();
          knob.style.transform = `translate(${t.stick.x * 40}px, ${t.stick.y * 40}px)`;
        } else if (tt.identifier === t.lookId) {
          t.lookDelta.x += tt.clientX - t.lookLast.x; t.lookDelta.y += tt.clientY - t.lookLast.y;
          t.lookLast.set(tt.clientX, tt.clientY);
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const tt of e.changedTouches) {
        if (tt.identifier === t.stickId) { t.stickId = null; t.stick.set(0, 0); stickEl.style.display = 'none'; knob.style.transform = ''; }
        if (tt.identifier === t.lookId) t.lookId = null;
      }
    };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    const jb = document.getElementById('btn-jump'), rb = document.getElementById('btn-run');
    jb.addEventListener('touchstart', (e) => { this.jumpPressed = true; t.skipHeld = true; e.preventDefault(); }, { passive: false });
    jb.addEventListener('touchend', () => { t.skipHeld = false; });
    for (const [id, code] of [['btn-atk', 'TouchAtk'], ['btn-dodge', 'TouchDodge']]) {
      const b = document.getElementById(id); if (b) b.addEventListener('touchstart', (e) => { this.toggles.add(code); e.preventDefault(); }, { passive: false });
    }
    const gb = document.getElementById('btn-guide'), mb = document.getElementById('btn-map');
    if (gb) { gb.addEventListener('touchstart', (e) => { this.keys.add('TouchGuide'); e.preventDefault(); }, { passive: false }); for (const ev of ['touchend', 'touchcancel']) gb.addEventListener(ev, () => this.keys.delete('TouchGuide')); }
    if (mb) mb.addEventListener('touchstart', (e) => { this.toggles.add('KeyM'); e.preventDefault(); }, { passive: false });
    rb.addEventListener('touchstart', (e) => { t.run = !t.run; rb.classList.toggle('on', t.run); e.preventDefault(); }, { passive: false });
  }
}
