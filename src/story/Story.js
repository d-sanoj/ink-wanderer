import * as THREE from 'three';
import { CUTSCENES } from './cutscenes.js';
import { SPOTS } from '../world/setpieces.js';

/**
 * Story flow for the slice: trigger volumes in the world start cutscenes once,
 * in order. Volumes are axis-aligned boxes (min/max in world space).
 */
export class Story {
  constructor(game) {
    this.game = game;
    this.flags = new Set();
    this.volumes = [
      { id: 'heightWall', requires: 'opening', box: new THREE.Box3(new THREE.Vector3(5, -10, SPOTS.mural.z - 7), new THREE.Vector3(14.5, 30, SPOTS.mural.z + 7)) },
      { id: 'gate', requires: 'opening', box: new THREE.Box3(new THREE.Vector3(SPOTS.gate.x - 9, -10, SPOTS.gate.z - 2), new THREE.Vector3(SPOTS.gate.x + 9, 40, SPOTS.gate.z + 8)) },
    ];
  }

  start(id, onDone) {
    this.flags.add(id);
    this.game.playCutscene(CUTSCENES[id], () => { this.flags.add(id + ':done'); onDone?.(); });
  }

  update(playerPos) {
    if (this.game.cutscenes.playing) return;
    for (const v of this.volumes) {
      if (this.flags.has(v.id)) continue;
      if (v.requires && !this.flags.has(v.requires)) continue;
      if (v.box.containsPoint(playerPos)) { this.start(v.id); break; }
    }
  }
}
