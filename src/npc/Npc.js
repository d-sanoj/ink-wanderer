import * as THREE from 'three';
import { inkMaterial } from '../render/inkMaterial.js';
import { heightAt } from '../world/terrain.js';
import { CAMP } from '../world/decor.js';

/**
 * Placeholder townsfolk: capsule + hood + scarf, idle sway, turn to face the player.
 * Each NPC has `talks`: an array of conversations (played in order, last one repeats).
 * Lines are [speaker, text]. Swap the placeholder via npc.modelSlot like the Player.
 */
export const NPC_DEFS = [
  {
    id: 'hessa', name: 'Hessa', color: 0x7a5aa8, hood: 0xf2e3c8, at: [CAMP.x - 1.5, CAMP.z + 4.2], height: 1.65,
    talks: [
      [['Hessa', 'You walked in from that glider smoke? Then the sand decided to keep you. It rarely does.'],
       ['Wren', 'Is anyone still living in Sefra?'],
       ['Hessa', 'The well went dry three winters ago. Most left. But somebody lights the spire lamp every dusk.'],
       ['Hessa', 'We pilgrims camp out here for it. A town that keeps a light on isn\u2019t dead yet.']],
      [['Hessa', 'Go on, child. Whoever keeps that lamp has been waiting a long time.']],
    ],
  },
  {
    id: 'bram', name: 'Bram', color: 0x3a6fb0, hood: 0xcf8a4c, at: [CAMP.x + 3.2, CAMP.z + 3.6], height: 1.9,
    talks: [
      [['Bram', 'Water, two coins a cup. Or a story, if you\u2019re short on coins.'],
       ['Wren', 'I\u2019m short on everything.'],
       ['Bram', 'Then here\u2019s the story: the ruins by the old road have teeth now. Things crawl out of the sand there.'],
       ['Bram', 'And under the dunes south of the gate, something big turns over in its sleep. Mind your feet.']],
      [['Bram', 'If the sand starts humming, run toward rock. Never toward more sand.']],
    ],
  },
  {
    id: 'sefi', name: 'Sefi', color: 0xe0405a, hood: 0xf2c14e, at: [CAMP.x + 1, CAMP.z - 1.2], height: 1.15,
    talks: [
      [['Sefi', 'Are you the sister? The lamp boy says a sister is coming back. With a paper bird.'],
       ['Moth', 'Moth. I\u2019m a moth.'],
       ['Sefi', 'He says she always gets lost, so he keeps the light on. Every night. Even when it\u2019s windy.'],
       ['Wren', '\u2026Thank you. I\u2019m nearly there.']],
      [['Sefi', 'Tell the lamp boy I said he can sleep now.']],
    ],
  },
];

export class Npc {
  constructor(scene, physics, def) {
    this.def = def; this.name = def.name; this.talkIndex = 0;
    const [x, z] = def.at;
    this.root = new THREE.Object3D(); this.root.position.set(x, heightAt(x, z), z);
    this.modelSlot = new THREE.Group(); this.root.add(this.modelSlot); scene.add(this.root);
    const h = def.height, r = 0.3 * (h / 1.7);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r, 5, 10), inkMaterial({ color: def.color, space: 'object', hatchScale: 0.6 }));
    body.position.y = h / 2;
    const hood = new THREE.Mesh(new THREE.ConeGeometry(r * 1.25, h * 0.32, 8), inkMaterial({ color: def.hood, space: 'object', hatchScale: 0.6 }));
    hood.position.y = h * 0.9;
    const face = new THREE.Mesh(new THREE.BoxGeometry(r * 1.1, r * 0.35, r * 0.4), inkMaterial({ color: 0x2b1b22, space: 'object' }));
    face.position.set(0, h * 0.8, r * 0.85);
    for (const m of [body, hood, face]) { m.castShadow = true; this.modelSlot.add(m); }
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
    this.modelSlot.rotation.z = Math.sin(this.t * 1.3) * 0.03;
    this.modelSlot.scale.y = 1 + Math.sin(this.t * 2.1) * 0.012;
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
