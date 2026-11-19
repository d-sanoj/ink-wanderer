import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from '../world/terrain.js';
import { CAMP } from '../world/decor.js';

import { instance, hasModel, Animated } from '../models/assets.js';

/**
 * Pilgrims camped on the old road. Each uses a Blender model (tools/blender/build_pilgrims.py)
 * with idle/talk clips, turns to face the player, and has `talks`: conversations played in
 * order (the last one repeats). Lines are [speaker, text]. Ambient flavour only, no plot.
 */
export const NPC_DEFS = [
  {
    id: 'hessa', name: 'Hessa', model: 'pilgrim_elder', color: 0xe3cfa3, hood: 0xe9c46a, at: [CAMP.x - 1.5, CAMP.z + 4.2], height: 1.7,
    talks: [
      [['Hessa', 'Sit a while, traveller. The dunes walk slower than you think.'],
       ['Wren', 'Which way is the road?'],
       ['Hessa', 'Follow the stone posts. Where the posts lean, the sand has moved. Where they fall, go around.']],
      [['Hessa', 'Rest by the fire before you go on. The wind will wait.']],
    ],
  },
  {
    id: 'bram', name: 'Bram', model: 'pilgrim_merchant', color: 0xc8643f, hood: 0xf0b23e, at: [CAMP.x + 3.2, CAMP.z + 3.6], height: 1.85,
    talks: [
      [['Bram', 'Water, two coins a cup. Or a good story, if you\u2019re short on coins.'],
       ['Wren', 'I\u2019m short on everything.'],
       ['Bram', 'Then a warning, free: the ruins by the old road have teeth now. Things crawl out of the sand there.'],
       ['Bram', 'And under the dunes south of the gate, something big turns over in its sleep. Mind your feet.']],
      [['Bram', 'If the sand starts humming, run toward rock. Never toward more sand.']],
    ],
  },
  {
    id: 'sefi', name: 'Sefi', model: 'pilgrim_courier', color: 0x2f8c8a, hood: 0xd8913f, at: [CAMP.x + 1, CAMP.z - 1.2], height: 1.2,
    talks: [
      [['Sefi', 'Is that a real sword? Can it cut glass? The tall glass knight cuts everything.'],
       ['Moth', 'It cuts sand-beetles. Mostly.'],
       ['Sefi', 'I run messages between camps. I\u2019m the fastest runner here. Race you to the posts!']],
      [['Sefi', 'Watch out for the floating mask-people. They throw sparkly balls.']],
    ],
  },
  {
    id: 'oma', name: 'Oma', model: 'pilgrim_keeper', color: 0xc97a86, hood: 0xc97a86, at: [CAMP.x - 3.6, CAMP.z + 0.6], height: 1.68,
    talks: [
      [['Oma', 'Drink first, talk after. Nobody crosses the flats on a dry throat.'],
       ['Wren', 'Thank you.'],
       ['Oma', 'The wells are deep out here, and kind if you\u2019re patient. The beetles are neither.']],
      [['Oma', 'Mind the shields on the stone sentinels. Go round them, not through them.']],
    ],
  },
  {
    id: 'tamsin', name: 'Tamsin', model: 'pilgrim_sage', color: 0x2f4f8f, hood: 0x24356a, at: [CAMP.x + 4.2, CAMP.z + 1.2], height: 1.75,
    talks: [
      [['Tamsin', 'I write down the shapes the wind leaves in the dunes. No two days alike.'],
       ['Moth', 'That sounds\u2026 endless.'],
       ['Tamsin', 'That is the appeal. Go well, and parry what you can\u2019t dodge.']],
      [['Tamsin', 'Strike after the glint, not before. Patience is a blade too.']],
    ],
  },
];

const BASE_H = 1.78; // model height incl. hat-free head

export class Npc {
  constructor(scene, physics, def) {
    this.def = def; this.name = def.name; this.talkIndex = 0; this.talking = false;
    const [x, z] = def.at;
    this.root = new THREE.Object3D(); this.root.position.set(x, heightAt(x, z), z);
    this.modelSlot = new THREE.Group(); this.root.add(this.modelSlot); scene.add(this.root);
    const h = def.height, r = 0.3 * (h / 1.7);
    if (def.model && hasModel(def.model)) {
      const inst = instance(def.model);
      inst.scene.scale.setScalar(h / BASE_H);
      inst.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.modelSlot.add(inst.scene);
      this.anim = new Animated(inst.scene, inst.clips);
      this.anim.play('idle', 0);
      this.anim.mixer.update(Math.random() * 3);
    } else {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r, 5, 10), inkMaterial({ color: def.color, space: 'object', hatchScale: 0.6 }));
      body.position.y = h / 2;
      const hood = new THREE.Mesh(new THREE.ConeGeometry(r * 1.25, h * 0.32, 8), inkMaterial({ color: def.hood, space: 'object', hatchScale: 0.6 }));
      hood.position.y = h * 0.9;
      const face = new THREE.Mesh(new THREE.BoxGeometry(r * 1.1, r * 0.35, r * 0.4), inkMaterial({ color: 0x2b1b22, space: 'object' }));
      face.position.set(0, h * 0.8, r * 0.85);
      for (const m of [body, hood, face]) { m.castShadow = true; this.modelSlot.add(m); }
    }
    this.body = this.modelSlot;
    this.t = Math.random() * 10;
    this.yaw = Math.random() * 6;
    physics.addCylinder(new THREE.Vector3(x, this.root.position.y + h / 2, z), h / 2, r + 0.05);
  }
  get position() { return this.root.position; }
  nextTalk() { const t = this.def.talks[Math.min(this.talkIndex, this.def.talks.length - 1)]; this.talkIndex++; return t; }
  update(dt, playerPos) {
    this.t += dt;
    const d = playerPos.distanceTo(this.root.position);
    const target = d < 7 ? Math.atan2(playerPos.x - this.root.position.x, playerPos.z - this.root.position.z) : this.yaw;
    let a = target - this.root.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
    this.root.rotation.y += a * (1 - Math.exp(-dt * 4));
    if (this.anim) {
      this.anim.play(this.talking ? 'talk' : (d < 4 && !this._waved ? 'wave' : 'idle'), 0.35);
      if (d < 4) { this._waveT = (this._waveT || 0) + dt; if (this._waveT > 2) this._waved = true; }
      else if (d > 9) { this._waved = false; this._waveT = 0; }
      this.anim.update(dt);
    } else {
      this.modelSlot.rotation.z = Math.sin(this.t * 1.3) * 0.03;
      this.modelSlot.scale.y = 1 + Math.sin(this.t * 2.1) * 0.012;
    }
  }
}

/** Build a short dialogue cutscene for a conversation (over-the-shoulder cuts per speaker). */
export function dialogueScene(npc, lines, playerRoot) {
  const P = playerRoot.position.clone(), N = npc.position.clone();
  const mid = P.clone().lerp(N, 0.5);
  const dir = N.clone().sub(P).setY(0).normalize();
  const side = new THREE.Vector3(dir.z, 0, -dir.x);
  const shots = [], events = [];
  let t = 0;
  events.push({ t: 0, type: 'face', at: [N.x, 0, N.z] });
  events.push({ t: 0, type: 'fly', to: [P.x + side.x * 0.9 - dir.x * 0.6, P.y + 2.1, P.z + side.z * 0.9 - dir.z * 0.6] });
  // establishing two-shot
  shots.push({ dur: 1.6, type: 'hold', pos: [mid.x + side.x * 4.6, mid.y + 2.4, mid.z + side.z * 4.6], look: [mid.x, mid.y + 1.3, mid.z], dof: { focus: [mid.x, mid.y + 1.3, mid.z], aperture: 3 } });
  t = 1.6;
  for (const [speaker, text] of lines) {
    const dur = Math.max(2.6, text.length / 15 + 0.8);
    const npcSpeaks = speaker === npc.name;
    const from = npcSpeaks ? P : N, to = npcSpeaks ? N : P;
    const back = to.clone().sub(from).setY(0).normalize();
    const sd = new THREE.Vector3(back.z, 0, -back.x).multiplyScalar(-1.35);
    const cam = from.clone().addScaledVector(back, -2.9).add(sd).setY(from.y + 1.6);
    const look = to.clone().setY(to.y + (npcSpeaks ? npc.def.height * 0.85 : 1.5));
    shots.push({ dur, type: 'dolly', from: cam.toArray(), to: cam.clone().addScaledVector(back, 0.25).toArray(), look: look.clone().sub(sd.clone().multiplyScalar(0.35)).toArray(), dof: { focus: look.toArray(), aperture: 5 }, fov: 36 });
    events.push({ t, type: 'say', speaker, text, dur: dur - 0.2 });
    t += dur;
  }
  events.push({ t: t - 0.2, type: 'follow' });
  return { id: 'talk-' + npc.def.id, mood: 'cutscene', letterbox: true, handheld: 0.03, shots, events };
}
