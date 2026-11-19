import * as THREE from 'three';
import { inkUniforms } from './inkMaterial.js';

/**
 * Time-of-day / mood presets: sun, sky, fog, lamp and colour grade.
 * Cutscenes switch presets with { type:'env', preset:'dusk', dur:4 }.
 */
export const PRESETS = {
  noon: {
    sunDir: [-0.55, 0.62, -0.45], sunColor: 0xfff1e0, sunIntensity: 2.6,
    hemiSky: 0xbcd3f0, hemiGround: 0xf0b090, hemiIntensity: 1.25,
    skyTop: 0x2c6fe0, skyHorizon: 0xfbe6cf, fog: 0xf8d9c2, fogDensity: 0.0048,
    lamp: 0, gain: [1.0, 1.0, 1.0], lift: [0, 0, 0], sat: 1.0, contrast: 1.0, vignette: 0.3,
  },
  // warm, slightly faded: memories at the height wall
  memory: {
    sunDir: [-0.55, 0.55, -0.5], sunColor: 0xffe2c0, sunIntensity: 2.5,
    hemiSky: 0xd8c8e0, hemiGround: 0xf0b090, hemiIntensity: 1.25,
    skyTop: 0x5a86d0, skyHorizon: 0xfbe2c8, fog: 0xf6d8c0, fogDensity: 0.006,
    lamp: 0, gain: [1.05, 1.0, 0.9], lift: [0.03, 0.02, 0.0], sat: 0.8, contrast: 0.96, vignette: 0.55,
  },
  // golden dusk at Sefra: sun low behind the town, violet sky, the lamp shows
  dusk: {
    sunDir: [-0.28, 0.13, -0.95], sunColor: 0xffa860, sunIntensity: 2.3,
    hemiSky: 0x8e86d0, hemiGround: 0xd98070, hemiIntensity: 1.05,
    skyTop: 0x3a3c9a, skyHorizon: 0xffab70, fog: 0xf0a088, fogDensity: 0.0058,
    lamp: 1, gain: [1.07, 0.97, 0.9], lift: [0.02, 0.0, 0.03], sat: 1.12, contrast: 1.08, vignette: 0.5,
  },
  // boss fight: the sand rises, the sun goes red and small
  storm: {
    sunDir: [-0.4, 0.42, -0.6], sunColor: 0xff8a6a, sunIntensity: 2.0,
    hemiSky: 0xa08ac0, hemiGround: 0xc87060, hemiIntensity: 1.0,
    skyTop: 0x4a2f6a, skyHorizon: 0xe8946a, fog: 0xd89478, fogDensity: 0.0095,
    lamp: 0, gain: [1.08, 0.94, 0.9], lift: [0.03, 0.0, 0.02], sat: 1.05, contrast: 1.12, vignette: 0.6,
  },
  // the fight's first breath: harsh noon, a little desaturated
  arena: {
    sunDir: [-0.5, 0.7, -0.4], sunColor: 0xfff0d8, sunIntensity: 2.7,
    hemiSky: 0xc0c8e0, hemiGround: 0xf0a888, hemiIntensity: 1.2,
    skyTop: 0x3a68c8, skyHorizon: 0xf6dcc0, fog: 0xf2cfb4, fogDensity: 0.0062,
    lamp: 0, gain: [1.02, 1.0, 0.97], lift: [0.01, 0.0, 0.0], sat: 0.92, contrast: 1.06, vignette: 0.45,
  },
};

const C = (h) => new THREE.Color(h);
const _white = new THREE.Color(1, 1, 1);

export class Environment {
  constructor({ sun, hemi, ink, lamp }) {
    this.sun = sun; this.hemi = hemi; this.ink = ink; this.lamp = lamp;
    this.sunDir = new THREE.Vector3();
    this.cur = this._resolve(PRESETS.noon);
    this.from = null; this.to = null; this.t = 1; this.dur = 1;
    this.name = 'noon';
    this._apply(this.cur);
  }
  _resolve(p) {
    return {
      sunDir: new THREE.Vector3(...p.sunDir).normalize(), sunColor: C(p.sunColor), sunIntensity: p.sunIntensity,
      hemiSky: C(p.hemiSky), hemiGround: C(p.hemiGround), hemiIntensity: p.hemiIntensity,
      skyTop: C(p.skyTop), skyHorizon: C(p.skyHorizon), fog: C(p.fog), fogDensity: p.fogDensity, lamp: p.lamp,
      gain: new THREE.Vector3(...p.gain), lift: new THREE.Vector3(...p.lift), sat: p.sat, contrast: p.contrast, vignette: p.vignette,
    };
  }
  set(name, dur = 0) {
    this.name = name;
    this.from = this._clone(this.cur); this.to = this._resolve(PRESETS[name]);
    this.t = 0; this.dur = Math.max(dur, 1e-3);
    if (dur <= 0) this.update(1);
  }
  _clone(e) { const o = {}; for (const k in e) o[k] = e[k]?.clone ? e[k].clone() : e[k]; return o; }
  update(dt) {
    if (!this.to) return;
    this.t = Math.min(1, this.t + dt / this.dur);
    const k = this.t * this.t * (3 - 2 * this.t);
    const a = this.from, b = this.to, c = this.cur;
    for (const key in b) {
      if (typeof b[key] === 'number') c[key] = a[key] + (b[key] - a[key]) * k;
      else if (b[key].isColor) c[key].copy(a[key]).lerp(b[key], k);
      else c[key].copy(a[key]).lerp(b[key], k);
    }
    c.sunDir.normalize();
    this._apply(c);
    if (this.t >= 1) this.to = null;
  }
  _apply(e) {
    this.sunDir.copy(e.sunDir);
    this.sun.color.copy(e.sunColor); this.sun.intensity = e.sunIntensity;
    inkUniforms.uSunIntensity.value = e.sunIntensity;
    // flat cel bands: lit = base colour warmed slightly by the sun, shade = cool sky-tinted base colour
    inkUniforms.uLitTint.value.setRGB(1, 1, 1).lerp(e.sunColor, 0.35);
    inkUniforms.uShadeTint.value.copy(e.hemiSky).lerp(_white, 0.35).multiplyScalar(0.85 * Math.min(1.1, e.hemiIntensity / 1.25));
    this.hemi.color.copy(e.hemiSky); this.hemi.groundColor.copy(e.hemiGround); this.hemi.intensity = e.hemiIntensity;
    const u = this.ink.uniforms, g = this.ink.grade;
    u.uSkyTop.value.copy(e.skyTop); u.uSkyHorizon.value.copy(e.skyHorizon); u.uFogColor.value.copy(e.fog); u.uFogDensity.value = e.fogDensity;
    g.uGain.value.copy(e.gain); g.uLift.value.copy(e.lift); g.uSat.value = e.sat; g.uContrast.value = e.contrast; g.uVignette.value = e.vignette;
    this.lamp?.(e.lamp);
  }
}
