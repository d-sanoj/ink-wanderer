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
      uSkyTop: { value: new THREE.Color(0x3f7fd0) },
      uSkyHorizon: { value: new THREE.Color(0xf7e6d6) },
      uFogColor: { value: new THREE.Color(0xf3dccb) },
      uFogDensity: { value: 0.0062 },
      uShowOutlines: { value: 1 },
    };
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false });
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  setSize(w, h) {
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    const W = Math.floor(w * pr), H = Math.floor(h * pr);
    this.rtColor.setSize(W, H); this.rtNormal.setSize(W, H);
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
    r.render(scene, camera);
    r.setClearColor(0x000000, 1);
    scene.overrideMaterial = null; scene.background = bg; r.shadowMap.autoUpdate = sm;

    u.uNear.value = camera.near; u.uFar.value = camera.far;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uSunDir.value.copy(sunDir);
    u.uTime.value = time;
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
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
uniform float uNear, uFar, uTime, uLineScale, uFogDensity, uShowOutlines;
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
vec3 sky(vec3 dir, vec2 px) {
  float h = clamp(dir.y, 0.0, 1.0);
  float band = floor(pow(h, 0.55) * 5.0) / 5.0;           // posterised gradient
  vec3 top = toSRGB(uSkyTop), hor = toSRGB(uSkyHorizon);
  vec3 col = mix(hor, top, smoothstep(0.0, 1.0, band * 1.15));
  // sun disc with ink ring
  float sd = acos(clamp(dot(dir, normalize(uSunDir)), -1.0, 1.0));
  col = mix(col, vec3(1.0, 0.97, 0.88), 1.0 - smoothstep(0.075, 0.078, sd));
  float ring = 1.0 - smoothstep(0.0, 0.004, abs(sd - 0.079));
  col = mix(col, toSRGB(uInk), ring * 0.85);
  // clouds on a virtual plane
  if (dir.y > 0.02) {
    vec2 cp = dir.xz / (dir.y + 0.08) * 1.4 + vec2(uTime * 0.01, 0.0);
    float c = fbm(cp * 0.9) + 0.25 * vnoise(cp * 5.0);
    float t = 0.66 - 0.12 * smoothstep(0.0, 0.5, dir.y);
    float w = fwidth(c) * 1.2;
    float mask = smoothstep(t, t + w, c);
    float shade = smoothstep(t + 0.12, t + 0.12 + w, c);
    vec3 cloud = mix(vec3(0.97, 0.86, 0.84), vec3(1.0, 0.98, 0.95), shade);
    col = mix(col, cloud, mask);
    float edge = 1.0 - smoothstep(0.0, w * 1.6, abs(c - t));
    col = mix(col, toSRGB(uInk), edge * 0.9 * smoothstep(0.02, 0.15, dir.y));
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
    col = sky(dir, frag);
    fog = 1.0;
  } else {
    col = toSRGB(cs.rgb);
    float light = cs.a;

    // ---- hatching (screen space) where the sun does not reach ----
    float s = uLineScale;
    float n = vnoise(frag * 0.08) * 2.0;
    float period = 5.0 * s;
    float l1 = abs(fract((frag.x + frag.y + n) / period) - 0.5) * period;          // diagonal /
    float l2 = abs(fract((frag.x - frag.y + n * 1.3) / (period * 1.15)) - 0.5) * period * 1.15; // other diagonal
    float shade = 1.0 - light;
    float w1 = smoothstep(0.45, 0.9, shade) * 0.9 * s;    // line half-width grows in darker areas
    float w2 = smoothstep(0.82, 1.0, shade) * 0.75 * s;
    float h1 = 1.0 - smoothstep(w1 - 0.6, w1 + 0.6, l1);
    float h2 = 1.0 - smoothstep(w2 - 0.6, w2 + 0.6, l2);
    // break up the hatching like real pen strokes
    float breakup = smoothstep(0.25, 0.55, vnoise(frag * vec2(0.03, 0.11) + 5.0));
    float hatch = max(h1 * mix(0.55, 1.0, breakup), h2 * 0.8) * (1.0 - fog);
    hatch *= step(0.01, w1);
    col = mix(col, toSRGB(uInk) * 0.9 + col * 0.25, hatch * 0.75);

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
    float dEdge = smoothstep(0.012, 0.03, abs(lap) / ic);       // silhouette / creases
    float nE = smoothstep(0.18, 0.4, nEdge);
    // object silhouettes against the sky
    float edge = max(dEdge, nE * (1.0 - smoothstep(60.0, 160.0, zc) * 0.6));
    edge *= uShowOutlines;
    col = mix(col, toSRGB(uInk), edge * (1.0 - fog * 0.85));

    // ---- distance fog toward pale sky ----
    vec3 fogc = mix(toSRGB(uFogColor), sky(normalize(vec3(dir.x, 0.0, dir.z) + vec3(0, 0.02, 0)), frag), 0.35);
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

  // ---- paper grain + fibres + vignette ----
  float grain = hash(floor(frag) + fract(uTime * 0.0) * 0.0) - 0.5;
  float fibre = vnoise(frag * vec2(0.02, 0.6)) - 0.5;
  float blot = fbm(frag * 0.004) - 0.5;
  col *= 1.0 + grain * 0.07 + fibre * 0.03 + blot * 0.07;
  col = mix(col, col * vec3(1.0, 0.96, 0.9), 0.25);       // warm paper tint
  vec2 vc = uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.35;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
