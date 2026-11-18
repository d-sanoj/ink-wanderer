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
export function inkMaterial({ color = 0xffffff, vertexColors = false, flat = false, map = null, ripples = false } = {}) {
  const key = `${new THREE.Color(color).getHexString()}|${vertexColors}|${flat}|${map ? map.uuid : ''}|${ripples}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshToonMaterial({ color, vertexColors, map, gradientMap: getGradientMap() });
  patchInk(m, { ripples });
  cache.set(key, m);
  return m;
}

/** Patch any MeshToonMaterial (e.g. ones converted from an imported glTF). */
export function patchInk(m, { ripples = false } = {}) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSunIntensity = inkUniforms.uSunIntensity;
    if (ripples) {
      shader.defines = { ...(shader.defines || {}), INK_RIPPLES: 1 };
      shader.vertexShader = 'varying vec3 vInkWorld;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n  vInkWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    }
    shader.fragmentShader = /* glsl */`
      uniform float uSunIntensity;
      #ifdef INK_RIPPLES
      varying vec3 vInkWorld;
      float inkHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float inkNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(inkHash(i), inkHash(i + vec2(1, 0)), f.x), mix(inkHash(i + vec2(0, 1)), inkHash(i + vec2(1, 1)), f.x), f.y);
      }
      #endif
    ` + shader.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
      #include <color_fragment>
      #ifdef INK_RIPPLES
      {
        // sparse wind-ripple pen strokes on sand, in world space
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
        // Faces turned away from the sun get the single-hatch band; true cast shadows
        // on sun-facing surfaces fall to 0 and get cross-hatching.
        float inkNdl = dot(normal, directionalLights[0].direction);
        if (inkNdl < -0.15) inkLight = max(inkLight, 0.3);
      #endif
      gl_FragColor = vec4(outgoingLight, clamp(inkLight, 0.0, 1.0));
      `);
  };
  m.customProgramCacheKey = () => (ripples ? 'ink-toon-ripples-v2' : 'ink-toon-v2');
  return m;
}

/** Convert every material in a loaded model to the ink toon look, keeping colour + map. */
export function inkify(object3d) {
  object3d.traverse((o) => {
    if (!o.isMesh) return;
    const convert = (src) => {
      const m = new THREE.MeshToonMaterial({
        color: src.color ?? 0xffffff, map: src.map ?? null, gradientMap: getGradientMap(),
        transparent: false,
      });
      return patchInk(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
    o.castShadow = true; o.receiveShadow = true;
  });
  return object3d;
}
