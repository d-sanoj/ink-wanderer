import * as THREE from 'three';

// Toon material factory. Uses MeshToonMaterial (so shadows, skinning and
// morph targets from future glTF characters all just work) with a 3-band
// gradient ramp, and patches the shader so the *direct sun light amount*
// (0 = full shadow, 1 = fully lit) is written into the alpha channel of the
// colour target. The ink post-process reads that alpha to decide where to
// draw hatching.

export const inkUniforms = { uSunIntensity: { value: 2.6 } };

let gradientMap = null;
function getGradientMap() {
  if (gradientMap) return gradientMap;
  // 5 texels -> dot(N,L) < -0.2: shade, -0.2..0.2: half-tone band, > 0.2: lit.
  const data = new Uint8Array([45, 45, 140, 255, 255]);
  gradientMap = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

const cache = new Map();

/**
 * @param {object} o
 * @param {THREE.ColorRepresentation} [o.color]
 * @param {boolean} [o.vertexColors]
 * @param {boolean} [o.flat] kept for API symmetry; faceting comes from non-indexed geometry
 */
export function inkMaterial({ color = 0xffffff, vertexColors = false, flat = false, map = null, ripples = false, space = 'world', hatchScale = 1 } = {}) {
  const key = `${new THREE.Color(color).getHexString()}|${vertexColors}|${flat}|${map ? map.uuid : ''}|${ripples}|${space}|${hatchScale}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshToonMaterial({ color, vertexColors, map, gradientMap: getGradientMap() });
  patchInk(m, { ripples, space, hatchScale });
  cache.set(key, m);
  return m;
}

/** Patch any MeshToonMaterial (e.g. ones converted from an imported glTF). */
export const inkHatchUniforms = { uHatchOn: { value: 1 }, uInkColor: { value: new THREE.Color(0x24151d) } };

/**
 * Patch a MeshToonMaterial for the ink look.
 *  - alpha of the colour target = direct sun light (used by the post pass for shade tint)
 *  - pen hatching computed in WORLD space (static scenery) or OBJECT space (characters, props
 *    that move) with triplanar projection, so strokes stick to surfaces instead of the screen.
 *    Single hatch on the shade side, cross-hatch in cast shadow, stipple in the half-tone band.
 *    Strokes fade to an equivalent flat tone when they get smaller than ~2 px (no moire).
 *  - optional wind-ripple pen strokes (terrain).
 */
export function patchInk(m, { ripples = false, space = 'world', hatchScale = 1 } = {}) {
  const objectSpace = space === 'object';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSunIntensity = inkUniforms.uSunIntensity;
    shader.uniforms.uHatchOn = inkHatchUniforms.uHatchOn;
    shader.uniforms.uInkColor = inkHatchUniforms.uInkColor;
    shader.uniforms.uHatchScale = { value: hatchScale };
    shader.defines = { ...(shader.defines || {}) };
    if (ripples) shader.defines.INK_RIPPLES = 1;
    shader.vertexShader = 'varying vec3 vInkPos;\nvarying vec3 vInkNrm;\nvarying vec3 vInkWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 inkP = vec4(transformed, 1.0); vec3 inkN = objectNormal;
      #ifdef USE_INSTANCING
        inkP = instanceMatrix * inkP; inkN = mat3(instanceMatrix) * inkN;
      #endif
      vInkWorld = (modelMatrix * inkP).xyz;
      ${objectSpace ? 'vInkPos = transformed; vInkNrm = objectNormal;'
                    : 'vInkPos = vInkWorld; vInkNrm = normalize(mat3(modelMatrix) * inkN);'}`);
    shader.fragmentShader = /* glsl */`
      uniform float uSunIntensity, uHatchOn, uHatchScale;
      uniform vec3 uInkColor;
      varying vec3 vInkPos;
      varying vec3 vInkNrm;
      varying vec3 vInkWorld;
      float inkHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float inkNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(inkHash(i), inkHash(i + vec2(1, 0)), f.x), mix(inkHash(i + vec2(0, 1)), inkHash(i + vec2(1, 1)), f.x), f.y);
      }
      // one family of parallel pen strokes; returns coverage 0..1 (anti-aliased, fades to tone)
      float inkLines(vec2 p, float period, float width, float jitterSeed) {
        float w = inkNoise(p * 0.9 + jitterSeed) * 0.6;
        float c = (p.x + p.y) / period + w;
        float fw = fwidth(c);
        float d = abs(fract(c) - 0.5);
        float line = 1.0 - smoothstep(width - fw, width + fw, d);
        float br = smoothstep(0.15, 0.5, inkNoise(vec2(c * 0.35, (p.x - p.y) * 0.8) + jitterSeed)); // broken strokes
        line *= mix(0.45, 1.0, br) * smoothstep(0.0, 0.04, width);
        float tone = width * 2.0 * 0.8;
        return mix(line, tone, smoothstep(0.28, 0.5, fw));
      }
      float inkPlane(vec2 p, float shade, float seed) {
        float period = 0.2 * uHatchScale;
        float h1 = inkLines(p, period, mix(0.0, 0.3, smoothstep(0.42, 0.85, shade)), seed);
        float h2 = inkLines(vec2(p.x, -p.y), period * 1.2, mix(0.0, 0.26, smoothstep(0.88, 1.0, shade)), seed + 7.0);
        // stipple in the half-tone band
        vec2 cell = floor(p / (0.11 * uHatchScale));
        vec2 f = fract(p / (0.11 * uHatchScale)) - 0.5;
        float band = smoothstep(0.22, 0.38, shade) * (1.0 - smoothstep(0.5, 0.66, shade));
        float dotOn = step(1.0 - band * 0.3, inkHash(cell + seed)) * (1.0 - smoothstep(0.16, 0.26, length(f)));
        float dfw = fwidth(p.x / (0.11 * uHatchScale));
        dotOn = mix(dotOn, band * 0.3 * 0.15, smoothstep(0.25, 0.6, dfw));
        return max(max(h1, h2 * 0.9), dotOn);
      }
      float inkHatch(float shade) {
        vec3 n = abs(normalize(vInkNrm));
        vec3 w = pow(n, vec3(4.0)); w /= (w.x + w.y + w.z);
        vec3 p = vInkPos;
        return inkPlane(p.zy, shade, 1.0) * w.x + inkPlane(p.xz, shade, 3.0) * w.y + inkPlane(p.xy, shade, 5.0) * w.z;
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
      #include <color_fragment>
      #ifdef INK_RIPPLES
      {
        vec2 w = vInkWorld.xz;
        float ph = dot(w, vec2(0.62, 0.78)) * 1.6 + inkNoise(w * 0.08) * 6.0 + inkNoise(w * 0.5) * 0.6;
        float d = abs(fract(ph) - 0.5);
        float dist = length(vViewPosition);
        float aa = fwidth(ph) * 1.2;
        float line = 1.0 - smoothstep(0.035, 0.035 + aa, d);
        float dash = smoothstep(0.62, 0.7, inkNoise(w * vec2(0.35, 0.12) + 3.0));
        float fade = (1.0 - smoothstep(10.0, 26.0, dist)) * (1.0 - smoothstep(0.12, 0.3, aa));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.05, 0.06), line * dash * fade * 0.75);
      }
      #endif`)
      .replace('#include <opaque_fragment>', /* glsl */`
      float inkDiffLum = max(dot(diffuseColor.rgb, vec3(0.3333)), 1e-4);
      float inkLight = dot(reflectedLight.directDiffuse, vec3(0.3333)) / inkDiffLum * PI / uSunIntensity;
      #if NUM_DIR_LIGHTS > 0
        float inkNdl = dot(normal, directionalLights[0].direction);
        if (inkNdl < -0.15) inkLight = max(inkLight, 0.3);
      #endif
      inkLight = clamp(inkLight, 0.0, 1.0);
      float inkFade = 1.0 - smoothstep(60.0, 140.0, length(vViewPosition));
      float inkH = inkHatch(1.0 - inkLight) * uHatchOn * inkFade;
      vec3 inkLin = pow(uInkColor, vec3(2.2));
      vec3 inkOut = mix(outgoingLight, inkLin * 0.9 + outgoingLight * 0.15, inkH * 0.9);
      gl_FragColor = vec4(inkOut, inkLight);
      `);
  };
  m.customProgramCacheKey = () => `ink-v3-${ripples}-${space}-${hatchScale}`;
  return m;
}

/** Convert every material in a loaded model to the ink toon look, keeping colour + map. */
export function inkify(object3d, { hatchScale = 1 } = {}) {
  const made = new Map();
  object3d.traverse((o) => {
    if (!o.isMesh) return;
    const convert = (src) => {
      if (made.has(src)) return made.get(src);
      const emissive = src.emissive && (src.emissive.r + src.emissive.g + src.emissive.b) > 0.01;
      // glowing parts (eyes, lantern, crystals) stay unlit so they read as light sources
      const m = emissive ? new THREE.MeshBasicMaterial({ color: src.emissive.clone().multiplyScalar(1.15) })
        : patchInk(new THREE.MeshToonMaterial({
          color: src.color ?? 0xffffff, map: src.map ?? null, gradientMap: getGradientMap(),
          vertexColors: !!src.vertexColors, transparent: false, side: src.side ?? THREE.FrontSide,
        }), { space: 'object', hatchScale });
      m.name = src.name;
      made.set(src, m);
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
    o.castShadow = true; o.receiveShadow = true;
  });
  return object3d;
}
