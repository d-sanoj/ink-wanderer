import * as THREE from 'three';
import { SPOTS } from '../world/setpieces.js';

/**
 * World progression (no narrative): flags for encounters/regions plus trigger volumes that
 * set a flag once and show a short hint. Kept under the old name because saves store `flags`.
 * Volumes are axis-aligned boxes (min/max in world space).
 */
export class Story {
  constructor(game) {
    this.game = game;
    this.flags = new Set();
    this.volumes = [
      { id: 'heightWall', requires: 'opening', hint: 'Old carvings in the wall. The ruins stir beyond them.', objective: 'Clear the ruins beyond the carved wall.',
        box: new THREE.Box3(new THREE.Vector3(5, -10, SPOTS.mural.z - 7), new THREE.Vector3(14.5, 30, SPOTS.mural.z + 7)) },
      { id: 'gate', requires: 'opening', needs: 'enc:leviathan', blocked: 'Sand is banked high against the doors. Something vast moves under the Drowned Road to the west\u2026',
        hint: 'The old gate. The Pink Sands are yours to roam.', objective: 'Free roam. Revisit any fight from the pause menu checkpoints.',
        box: new THREE.Box3(new THREE.Vector3(SPOTS.gate.x - 9, -10, SPOTS.gate.z - 2), new THREE.Vector3(SPOTS.gate.x + 9, 40, SPOTS.gate.z + 8)) },
    ];
  }

  /** Mark a volume as reached (no cutscene). */
  start(id, onDone) {
    this.flags.add(id); this.flags.add(id + ':done');
    const v = this.volumes.find((x) => x.id === id);
    if (v?.hint) this.game.hud?.toast(v.hint, 4);
    if (v?.objective) this.game.ui?.setObjective(v.objective);
    onDone?.();
  }

  update(playerPos) {
    if (this.game.cutscenes.playing) return;
    for (const v of this.volumes) {
      if (this.flags.has(v.id)) continue;
      if (v.requires && !this.flags.has(v.requires)) continue;
      if (!v.box.containsPoint(playerPos)) { v._in = false; continue; }
      if (v.needs && !this.flags.has(v.needs) && this.game.combat?.enabled) {
        if (!v._in) { v._in = true; this.game.hud?.toast(v.blocked, 4); this.game.ui?.setObjective(this.game.combat.gateHint()); }
        continue;
      }
      this.start(v.id); break;
    }
  }
}
