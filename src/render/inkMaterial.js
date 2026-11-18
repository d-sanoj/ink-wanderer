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
export function inkMaterial({ color = 0xffffff, vertexColors = false, flat = false, map = null } = {}) {
  const key = `${new THREE.Color(color).getHexString()}|${vertexColors}|${flat}|${map ? map.uuid : ''}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshToonMaterial({ color, vertexColors, map, gradientMap: getGradientMap() });
  patchInk(m);
  cache.set(key, m);
  return m;
}

/** Patch any MeshToonMaterial (e.g. ones converted from an imported glTF). */
export function patchInk(m) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSunIntensity = inkUniforms.uSunIntensity;
    shader.fragmentShader = 'uniform float uSunIntensity;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      /* glsl */`
      float inkDiffLum = max(dot(diffuseColor.rgb, vec3(0.3333)), 1e-4);
      float inkLight = dot(reflectedLight.directDiffuse, vec3(0.3333)) / inkDiffLum * PI / uSunIntensity;
      gl_FragColor = vec4(outgoingLight, clamp(inkLight, 0.0, 1.0));
      `);
  };
  m.customProgramCacheKey = () => 'ink-toon-v1';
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
