import { heightAt } from '../world/terrain.js';
import { CONFIG } from '../config.js';

/**
 * Top-down survey of the finished world: one downward ray per cell against every static collider.
 * Gives a structure height map (for the ink map) and a walkability grid (for the guide's path search).
 * Cell (i, j) covers world x = X0 + i*CELL, z = Z0 + j*CELL.
 */
export const CELL = 1;
export const HALF = CONFIG.world.size / 2;
export const N = Math.round(CONFIG.world.size / CELL);
export const X0 = -HALF, Z0 = -HALF;

export function surveyWorld(physics) {
  const R = physics.RAPIER, w = physics.world;
  w.step(); // make sure the query pipeline knows every collider
  const top = new Float32Array(N * N);      // structure height above terrain (0 = open ground)
  const ground = new Float32Array(N * N);   // terrain height
  const flags = R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_KINEMATIC;
  const ray = new R.Ray({ x: 0, y: 200, z: 0 }, { x: 0, y: -1, z: 0 });
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = X0 + (i + 0.5) * CELL, z = Z0 + (j + 0.5) * CELL;
      const g = heightAt(x, z);
      ground[j * N + i] = g;
      ray.origin.x = x; ray.origin.z = z; ray.origin.y = g + 120;
      const hit = w.castRay(ray, 125, true, flags);
      let h = 0;
      if (hit) { const y = ray.origin.y - hit.timeOfImpact; h = Math.max(0, y - g); }
      top[j * N + i] = h < 0.25 ? 0 : h;
    }
  }
  return { top, ground, N, CELL, X0, Z0 };
}

export const toCell = (x, z) => [Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL)];
export const cellCenter = (i, j) => [X0 + (i + 0.5) * CELL, Z0 + (j + 0.5) * CELL];
