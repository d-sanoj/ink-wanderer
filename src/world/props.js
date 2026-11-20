import * as THREE from 'three';
import { hasModel, modelScene } from '../models/assets.js';
import { heightAt } from './terrain.js';

// v5: free CGTrader props (Royalty Free; tools/v5/build_props.py -> public/models/props.glb, one node per
// prop, flat vertex-colour cel fills). Placed by World / Landmarks; static colliders per mesh.
//   ruin_pillar_deco, ruin_pillar_flat, ruin_section, ruin_base, ruin_capitel, ruin_cover, arch, column,
//   rock_cluster, tree_dead, skull, pot, torch (+ flame), bonfire (+ fire), tent, chest
export function hasProps() { return hasModel('props'); }

export function propMesh(name) {
  const src = modelScene('props')?.getObjectByName(name);
  if (!src) return null;
  const o = src.clone(true);
  o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
  o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.userData.static = true; } });
  return o;
}

/**
 * Place a prop on the ground. opts: { ry, s, y (absolute), dy, tilt:[rx,rz], col: 'hull' | 'trimesh' | null }
 * Returns the Object3D (or null when props.glb is missing).
 */
export function placeProp(scene, physics, name, x, z, { ry = 0, s = 1, y, dy = 0, tilt, col = 'hull' } = {}) {
  const o = propMesh(name);
  if (!o) return null;
  o.position.set(x, (y ?? heightAt(x, z)) + dy, z); o.rotation.set(tilt?.[0] ?? 0, ry, tilt?.[1] ?? 0); o.scale.setScalar(s);
  scene.add(o); o.updateMatrixWorld(true);
  if (col && physics) o.traverse((m) => {
    if (!m.isMesh || /fire/.test(m.name)) return;
    if (col === 'trimesh') physics.addTrimeshFromMesh(m); else physics.addHullFromMesh(m);
  });
  return o;
}
