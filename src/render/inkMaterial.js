import * as THREE from 'three';

// Flat cel material (v4 "light ink" look).
//  - MeshToonMaterial underneath, so shadows, skinning and morphs from glTF just work
//  - exactly two tone bands: lit and shade. The shade band is a flat, cool tint of the base colour
//    (no 3D gradients on bodies); cast shadows from the (soft, PCF) shadow map land in the same band.
//  - no hatching / stipple any more; the only ink left is the thin outline drawn by the post pass.
//  - alpha of the colour target = per-material outline weight (characters 1, props ~0.7, terrain ~0.3),
//    so the post pass can keep the ground only lightly inked.

export const inkUniforms = {
  uSunIntensity: { value: 2.6 },
  uLitTint: { value: new THREE.Color(1, 0.98, 0.95) },
  uShadeTint: { value: new THREE.Color(0.62, 0.6, 0.78) },
};
// kept for the debug toggles in main.js (hatching no longer exists; the flag is ignored)
export const inkHatchUniforms = { uHatchOn: { value: 0 }, uInkColor: { value: new THREE.Color(0x2a1d22) } };

let gradientMap = null;
function getGradientMap() {
  if (gradientMap) return gradientMap;
  // dot(N,L)*0.5+0.5 -> 4 texels: shade below dot(N,L) = 0, lit above. Two bands only.
  const data = new Uint8Array([0, 0, 255, 255]);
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
 * @param {number} [o.inkWeight] outline strength written for the post pass (0..1)
 */
export function inkMaterial({ color = 0xffffff, vertexColors = false, flat = false, map = null, ripples = false, space = 'world', hatchScale = 1, inkWeight = 0.7 } = {}) {
  const key = `${new THREE.Color(color).getHexString()}|${vertexColors}|${flat}|${map ? map.uuid : ''}|${ripples}|${inkWeight}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshToonMaterial({ color, vertexColors, map, gradientMap: getGradientMap() });
  patchInk(m, { ripples, inkWeight });
  cache.set(key, m);
  return m;
}

/** Patch any MeshToonMaterial for the flat cel look. Extra args (space, hatchScale) are accepted and ignored. */
export function patchInk(m, { ripples = false, inkWeight = 0.7 } = {}) {
  m.userData.inkWeight = inkWeight;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSunIntensity = inkUniforms.uSunIntensity;
    shader.uniforms.uLitTint = inkUniforms.uLitTint;
    shader.uniforms.uShadeTint = inkUniforms.uShadeTint;
    shader.uniforms.uInkWeight = { value: inkWeight };
    shader.defines = { ...(shader.defines || {}) };
    if (ripples) shader.defines.INK_RIPPLES = 1;
    shader.vertexShader = 'varying vec3 vInkWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 inkP = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        inkP = instanceMatrix * inkP;
      #endif
      vInkWorld = (modelMatrix * inkP).xyz;`);
    shader.fragmentShader = /* glsl */`
      uniform float uSunIntensity, uInkWeight;
      uniform vec3 uLitTint, uShadeTint;
      varying vec3 vInkWorld;
      float inkHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float inkNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(inkHash(i), inkHash(i + vec2(1, 0)), f.x), mix(inkHash(i + vec2(0, 1)), inkHash(i + vec2(1, 1)), f.x), f.y);
      }
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
      #include <color_fragment>
      #ifdef INK_RIPPLES
      {
        // faint wind ripples close to the camera only (terrain stays mostly clean colour)
        vec2 w = vInkWorld.xz;
        float ph = dot(w, vec2(0.62, 0.78)) * 1.6 + inkNoise(w * 0.08) * 6.0 + inkNoise(w * 0.5) * 0.6;
        float d = abs(fract(ph) - 0.5);
        float dist = length(vViewPosition);
        float aa = fwidth(ph) * 1.2;
        float line = 1.0 - smoothstep(0.03, 0.03 + aa, d);
        float dash = smoothstep(0.62, 0.7, inkNoise(w * vec2(0.35, 0.12) + 3.0));
        float fade = (1.0 - smoothstep(8.0, 20.0, dist)) * (1.0 - smoothstep(0.12, 0.3, aa));
        diffuseColor.rgb *= 1.0 - line * dash * fade * 0.16;
      }
      #endif`)
      .replace('#include <opaque_fragment>', /* glsl */`
      float inkDiffLum = max(dot(diffuseColor.rgb, vec3(0.3333)), 1e-4);
      float inkLight = dot(reflectedLight.directDiffuse, vec3(0.3333)) / inkDiffLum * PI / max(uSunIntensity, 1e-3);
      inkLight = clamp(inkLight, 0.0, 1.0);
      vec3 inkOut = diffuseColor.rgb * mix(uShadeTint, uLitTint, inkLight) + totalEmissiveRadiance;
      gl_FragColor = vec4(inkOut, uInkWeight);
      `);
  };
  m.customProgramCacheKey = () => `cel-v4-${ripples}-${inkWeight}`;
  return m;
}

/** Convert every material in a loaded model to the flat cel look, keeping colour + map. */
export function inkify(object3d, { inkWeight = 1 } = {}) {
  const made = new Map();
  object3d.traverse((o) => {
    if (!o.isMesh) return;
    const convert = (src) => {
      if (made.has(src)) return made.get(src);
      const emissive = src.emissive && (src.emissive.r + src.emissive.g + src.emissive.b) > 0.01;
      // glowing parts (eyes, lantern, crystals) stay unlit so they read as light sources
      const m = emissive ? new THREE.MeshBasicMaterial({ color: src.emissive.clone().multiplyScalar(1.15), vertexColors: false })
        : patchInk(new THREE.MeshToonMaterial({
          color: src.color ?? 0xffffff, map: src.map ?? null, gradientMap: getGradientMap(),
          vertexColors: !!src.vertexColors, transparent: false, side: src.side ?? THREE.FrontSide,
        }), { inkWeight });
      m.name = src.name;
      made.set(src, m);
      return m;
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
    o.castShadow = true; o.receiveShadow = true;
  });
  return object3d;
}
