import * as THREE from 'three';
import { CONFIG } from '../config.js';

// Renders the scene in three passes and composites an ink-comic image:
//   1. shadow map (three.js)
//   2. colour pass -> rtColor (rgb = toon colour, a = sun light amount) + depth texture
//   3. normal pass -> rtNormal (view-space normals via overrideMaterial)
//   4. full-screen ink shader: sky + clouds, outlines (depth Laplacian + normal Sobel),
//      screen-space hatching in shade, distance fog, paper grain, linear->sRGB.
export class InkRenderer {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x000000, 1);

    this.normalMaterial = new THREE.MeshNormalMaterial();
    this.rtColor = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
    this.rtNormal = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });

    this.uniforms = {
      tColor: { value: this.rtColor.texture },
      tDepth: { value: this.rtColor.depthTexture },
      tNormal: { value: this.rtNormal.texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 0.1 }, uFar: { value: 1000 },
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uTime: { value: 0 },
      uLineScale: { value: 1 },
      uInk: { value: new THREE.Color(0x24151d) },
      uSkyTop: { value: new THREE.Color(0x2c6fe0) },
      uSkyHorizon: { value: new THREE.Color(0xfbe6cf) },
      uFogColor: { value: new THREE.Color(0xf8d9c2) },
      uFogDensity: { value: 0.0048 },
      uShowOutlines: { value: 1 },
      uScreenHatch: { value: 0 },
    };
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));

    // final pass: depth of field + colour grade + vignette
    this.rtPost = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType });
    this.grade = {
      tInk: { value: this.rtPost.texture }, tDepth: { value: this.rtColor.depthTexture },
      uRes: this.uniforms.uRes, uNear: this.uniforms.uNear, uFar: this.uniforms.uFar,
      uFocus: { value: 10 }, uAperture: { value: 0 },          // aperture = max blur radius in px
      uGain: { value: new THREE.Vector3(1, 1, 1) }, uLift: { value: new THREE.Vector3(0, 0, 0) },
      uSat: { value: 1 }, uContrast: { value: 1 }, uVignette: { value: 0.35 }, uTime: this.uniforms.uTime,
    };
    this.gradeScene = new THREE.Scene();
    this.gradeScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms: this.grade, vertexShader: VERT, fragmentShader: GRADE, depthTest: false, depthWrite: false })));
  }

  /** Dynamic resolution: scale is multiplied into the device pixel ratio. */
  setScale(scale) {
    this.scale = scale;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio) * scale);
    if (this._w) this.setSize(this._w, this._h);
  }

  setSize(w, h) {
    this._w = w; this._h = h;
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    const W = Math.floor(w * pr), H = Math.floor(h * pr);
    this.rtColor.setSize(W, H); this.rtNormal.setSize(W, H); this.rtPost.setSize(W, H);
    this.uniforms.uRes.value.set(W, H);
    this.uniforms.uLineScale.value = Math.max(1, H / 800);
  }

  render(scene, camera, sunDir, time) {
    const r = this.renderer, u = this.uniforms;
    r.setRenderTarget(this.rtColor);
    r.render(scene, camera);
    const bg = scene.background; const sm = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    scene.overrideMaterial = this.normalMaterial;
    r.setRenderTarget(this.rtNormal);
    r.setClearColor(0x8080ff, 1); r.clear();
    const layers = camera.layers.mask;
    camera.layers.set(0);             // FX layer (sprites with baked ink) skips the normal pass
    r.render(scene, camera);
    camera.layers.mask = layers;
    r.setClearColor(0x000000, 1);
    scene.overrideMaterial = null; scene.background = bg; r.shadowMap.autoUpdate = sm;

    u.uNear.value = camera.near; u.uFar.value = camera.far;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uSunDir.value.copy(sunDir);
    u.uTime.value = time;
    r.setRenderTarget(this.rtPost);
    r.render(this.postScene, this.postCam);
    r.setRenderTarget(null);
    r.render(this.gradeScene, this.postCam);
  }
}

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth, tNormal;
uniform vec2 uRes;
uniform float uNear, uFar, uTime, uLineScale, uFogDensity, uShowOutlines, uScreenHatch;
uniform mat4 uInvProj, uCamWorld;
uniform vec3 uSunDir, uInk, uSkyTop, uSkyHorizon, uFogColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }

float viewZ(vec2 uv) { // positive linear distance along view axis
  float d = texture2D(tDepth, uv).x;
  float ndc = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear));
}
vec3 nrm(vec2 uv) { return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

vec3 viewDirWorld(vec2 uv) {
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return normalize((uCamWorld * vec4(normalize(p.xyz / p.w), 0.0)).xyz);
}

// Sky with flat colour bands, an inked sun and outlined comic clouds (in sRGB space).
vec3 sky(vec3 dir, bool clouds) {
  float h = clamp(dir.y, 0.0, 1.0);
  float band = floor(pow(h, 0.4) * 6.0) / 6.0;           // posterised gradient
  vec3 top = toSRGB(uSkyTop), hor = toSRGB(uSkyHorizon);
  vec3 col = mix(hor, top, clamp(band * 1.35, 0.0, 1.0));
  // sun disc with ink ring
  float sd = acos(clamp(dot(dir, normalize(uSunDir)), -1.0, 1.0));
  col = mix(col, vec3(1.0, 0.97, 0.88), 1.0 - smoothstep(0.075, 0.078, sd));
  float ring = 1.0 - smoothstep(0.0, 0.004, abs(sd - 0.079));
  col = mix(col, toSRGB(uInk), ring * 0.85);
  // big, simple comic clouds on a virtual plane
  if (clouds && dir.y > 0.015) {
    vec2 cp = dir.xz / (dir.y + 0.15) * 1.3 + vec2(uTime * 0.01, 0.0);
    float c = vnoise(cp * 1.1) * 0.6 + vnoise(cp * 2.3 + 4.0) * 0.28 + vnoise(cp * 5.0) * 0.12;
    float t = 0.58;
    float w = fwidth(c) * 1.3;
    float mask = smoothstep(t, t + w, c);
    float lit = smoothstep(t + 0.07, t + 0.07 + w, vnoise((cp + vec2(0.035, 0.05)) * 1.1) * 0.6 + vnoise((cp + vec2(0.035, 0.05)) * 2.3 + 4.0) * 0.28 + vnoise((cp + vec2(0.035, 0.05)) * 5.0) * 0.12);
    vec3 cloud = mix(vec3(0.98, 0.80, 0.80), vec3(1.0, 0.98, 0.94), lit);
    float fade = smoothstep(0.015, 0.12, dir.y);
    col = mix(col, cloud, mask * fade);
    float edge = 1.0 - smoothstep(0.0, w * 1.4, abs(c - t));
    col = mix(col, toSRGB(uInk), edge * 0.85 * fade);
  }
  return col;
}

void main() {
  vec2 px = 1.0 / uRes;
  vec2 uv = vUv;
  vec2 frag = uv * uRes;

  // Hand-drawn wobble: offset sampling for line detection slightly with noise.
  vec2 wob = (vec2(vnoise(frag * 0.05 + 3.0), vnoise(frag * 0.05 + 11.0)) - 0.5) * 1.2 * px * uLineScale;

  float rawD = texture2D(tDepth, uv).x;
  vec3 dir = viewDirWorld(uv);
  vec4 cs = texture2D(tColor, uv);
  vec3 col;

  float z = viewZ(uv);
  float fog = 1.0 - exp(-pow(z * uFogDensity, 1.6));

  if (rawD >= 0.99999) {
    col = sky(dir, true);
    fog = 1.0;
  } else {
    col = toSRGB(cs.rgb);
    float light = cs.a;

    // ---- cool, slightly violet shadows (comic print style) ----
    float shade = 1.0 - light;
    col = mix(col, col * vec3(0.78, 0.72, 0.98), smoothstep(0.4, 0.8, shade) * 0.6);

    // ---- hatching (screen space) where the sun does not reach ----
    float s = uLineScale;
    float n = vnoise(frag * 0.06) * 2.5;
    float period = 6.0 * s;
    float l1 = abs(fract((frag.x + frag.y + n) / period) - 0.5) * period;
    float l2 = abs(fract((frag.x - frag.y + n * 1.3) / (period * 1.2)) - 0.5) * period * 1.2;
    float w1 = smoothstep(0.4, 0.85, shade) * 0.85 * s;
    float w2 = smoothstep(0.9, 1.0, shade) * 0.7 * s;
    float h1 = 1.0 - smoothstep(w1 - 0.45, w1 + 0.45, l1);
    float h2 = 1.0 - smoothstep(w2 - 0.45, w2 + 0.45, l2);
    float breakup = smoothstep(0.2, 0.6, vnoise(frag * vec2(0.025, 0.09) + 5.0));
    float hatch = max(h1 * mix(0.5, 1.0, breakup), h2 * 0.85) * (1.0 - fog);
    hatch *= step(0.01, w1);
    // stipple dots in the half-tone band
    vec2 cell = floor(frag / (4.0 * s));
    vec2 inCell = fract(frag / (4.0 * s)) - 0.5;
    float band = smoothstep(0.25, 0.4, shade) * (1.0 - smoothstep(0.55, 0.7, shade));
    float dotOn = step(1.0 - band * 0.35, hash(cell)) * (1.0 - smoothstep(0.18, 0.3, length(inCell)));
    hatch = max(hatch, dotOn * (1.0 - fog));
    col = mix(col, toSRGB(uInk), hatch * 0.8 * uScreenHatch);

    // ---- outlines ----
    float o = 1.5 * uLineScale;
    vec2 uvw = uv + wob;
    float zc = viewZ(uvw);
    float ic = 1.0 / zc;
    float lap = 0.0; vec3 nc = nrm(uvw);
    float nEdge = 0.0;
    vec2 offs[8];
    offs[0] = vec2(-1, -1); offs[1] = vec2(0, -1); offs[2] = vec2(1, -1); offs[3] = vec2(-1, 0);
    offs[4] = vec2(1, 0); offs[5] = vec2(-1, 1); offs[6] = vec2(0, 1); offs[7] = vec2(1, 1);
    for (int i = 0; i < 8; i++) {
      vec2 q = uvw + offs[i] * px * o;
      lap += 1.0 / viewZ(q) - ic;
      nEdge = max(nEdge, 1.0 - dot(nc, nrm(q)));
    }
    float dScale = 1.0 + zc / 45.0;
    float dEdge = smoothstep(0.02 * dScale, 0.045 * dScale, abs(lap) / ic);       // silhouette / creases
    float nE = smoothstep(0.18, 0.4, nEdge);
    // object silhouettes against the sky
    float edge = max(dEdge, nE * (1.0 - smoothstep(60.0, 160.0, zc) * 0.6));
    edge *= uShowOutlines;
    col = mix(col, toSRGB(uInk), edge * (1.0 - fog * 0.85));

    // ---- distance fog toward pale sky ----
    vec3 fogc = mix(toSRGB(uFogColor), sky(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0, 0.02, 0)), false), 0.35);
    col = mix(col, fogc, fog);
  }

  // Outline sky silhouettes too (geometry edge against sky handled above from the geometry side)
  if (rawD >= 0.99999) {
    float o = 1.5 * uLineScale;
    float near = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 q = uv + wob + vec2(float(i == 0) - float(i == 1), float(i == 2) - float(i == 3)) * px * o;
      float dq = texture2D(tDepth, q).x;
      if (dq < 0.99999) near = max(near, 1.0 - (1.0 - exp(-pow(viewZ(q) * uFogDensity, 1.6))) * 0.85);
    }
    col = mix(col, toSRGB(uInk), near * uShowOutlines);
  }

  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 1.18);
  // ---- paper grain + fibres + vignette ----
  float grain = hash(floor(frag) + fract(uTime * 0.0) * 0.0) - 0.5;
  float fibre = vnoise(frag * vec2(0.02, 0.6)) - 0.5;
  float blot = fbm(frag * 0.004) - 0.5;
  col *= 1.0 + grain * 0.07 + fibre * 0.03 + blot * 0.07;
  col = mix(col, col * vec3(1.0, 0.96, 0.9), 0.25);       // warm paper tint
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const GRADE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tInk, tDepth;
uniform vec2 uRes;
uniform float uNear, uFar, uFocus, uAperture, uSat, uContrast, uVignette, uTime;
uniform vec3 uGain, uLift;
float viewZ(vec2 uv) {
  float ndc = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear));
}
float coc(vec2 uv) { float z = viewZ(uv); return clamp(abs(z - uFocus) / max(z, 0.01) * 2.2, 0.0, 1.0) * uAperture; }
void main() {
  vec2 px = 1.0 / uRes;
  vec3 col = texture2D(tInk, vUv).rgb;
  if (uAperture > 0.01) {
    float c = coc(vUv);
    if (c > 0.6) {
      vec3 acc = col; float wsum = 1.0;
      for (int i = 0; i < 20; i++) {
        float fi = float(i) + 0.5;
        float r = sqrt(fi / 20.0) * c;
        float a = fi * 2.39996;
        vec2 q = vUv + vec2(cos(a), sin(a)) * r * px;
        float w = clamp(coc(q) / max(c, 0.001), 0.0, 1.0);   // don't pull sharp foreground into blur
        acc += texture2D(tInk, q).rgb * w; wsum += w;
      }
      col = acc / wsum;
    }
  }
  col = col * uGain + uLift;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat);
  col = (col - 0.5) * uContrast + 0.5;
  vec2 vc = vUv - 0.5; vc.x *= uRes.x / uRes.y * 0.75;
  col *= 1.0 - smoothstep(0.2, 0.9, length(vc)) * uVignette;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
