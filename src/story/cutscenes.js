import * as THREE from 'three';
import { SPOTS } from '../world/setpieces.js';
import { heightAt } from '../world/terrain.js';

// All story cutscenes as data. Times are seconds from the start of the scene.
const g = (x, z, up = 0) => [x, heightAt(x, z) + up, z];
const P = (dx, dy, dz) => (ctx) => ctx.actors.player.root.position.clone().add(new THREE.Vector3(dx, dy, dz));
const W = SPOTS.wake, M = SPOTS.mural, G = SPOTS.gate, L = SPOTS.lantern;

export const CUTSCENES = {
  // ------------------------------------------------------------------ opening
  opening: {
    id: 'opening', mood: 'cutscene',
    shots: [
      // 1. high sweep over the dunes toward the mesas
      { dur: 8, type: 'spline', points: [[-70, 42, 120], [-30, 30, 80], [0, 24, 45]], lookPoints: [[-85, 20, -55], [-40, 14, -60], [-8, 18, -118]], ease: 'inOutSine' },
      // 2. through the colonnade toward the distant spire
      { dur: 7, type: 'dolly', from: [-8.6, 2.6, -43], to: [-8.2, 3.4, -49.5], lookFrom: [-6, 22, -122], lookTo: [-6, 27, -122], ease: 'inOutSine', fov: 40, dof: { focus: [-6, 28, -122], aperture: 7 } },
      // 3. smoke, then crane down onto the wreck and Wren lying in the sand
      { dur: 6, type: 'dolly', from: g(W.x + 4, W.z + 10, 12), to: g(W.x + 2.2, W.z + 3.4, 1.6), lookFrom: g(SPOTS.wreck.x, SPOTS.wreck.z, 7), lookTo: g(W.x, W.z, 0.3), ease: 'inOutCubic', shake: 0.25, dof: { focus: 'player', aperture: 4 } },
      // 4. Wren gets up; Moth crawls out of the satchel (slow orbit)
      { dur: 15.5, type: 'orbit', center: g(W.x, W.z, 1.2), radius: 4.2, height: 0.5, fromDeg: 20, toDeg: 75, lookOffset: [0, 0.2, 0], ease: 'inOutSine', dof: { focus: 'player', aperture: 4 } },
      // 5. close two-shot
      { dur: 9, type: 'dolly', from: P(2.2, 1.0, 1.6), to: P(1.7, 0.8, 1.2), lookFrom: P(0.2, 0.6, 0), lookTo: P(0.3, 0.7, 0), ease: 'inOutSine', fov: 45, dof: { focus: 'companion', aperture: 5 } },
      // 6. over the shoulder toward Sefra
      { dur: 6, type: 'dolly', from: P(1.9, 1.5, 3.6), to: P(1.7, 1.9, 4.8), look: [-14, 20, -120], ease: 'inOutSine', dof: { focus: [-6, 20, -120], aperture: 2.5 } },
    ],
    events: [
      { t: 0, type: 'fade', to: 1, dur: 0 },
      { t: 0, type: 'env', preset: 'noon', dur: 0 },
      { t: 0, type: 'place', actor: 'player', pos: g(W.x, W.z, 1.0), yaw: Math.PI * 0.85 },
      { t: 0, type: 'pose', actor: 'player', pose: 'lying' },
      { t: 0, type: 'place', actor: 'companion', pos: g(W.x - 0.2, W.z + 0.2, 0.25) },
      { t: 0, type: 'fly', to: g(W.x - 0.2, W.z + 0.2, 0.25) },
      { t: 0.3, type: 'say', text: 'Some places wait for you.', dur: 3.2 },
      { t: 0.5, type: 'fade', to: 0, dur: 3.5 },
      { t: 3.8, type: 'say', text: 'Some don\u2019t.', dur: 2.6 },
      { t: 8.6, type: 'say', speaker: 'Wren', text: 'Sefra. Eleven years since I last saw that spire.', dur: 4.6 },
      { t: 13.2, type: 'cue', name: 'gust' },
      { t: 15.1, type: 'cue', name: 'thud' },
      { t: 16, type: 'say', text: 'The Pink Sands. A day\u2019s walk from home.', dur: 3.8 },
      { t: 21.6, type: 'pose', actor: 'player', pose: 'stand' },
      { t: 23.5, type: 'cue', name: 'flutter' },
      { t: 23.5, type: 'fly', to: g(W.x + 0.6, W.z + 0.6, 1.9) },
      { t: 24.0, type: 'lookAt', actor: 'companion', at: 'player' },
      { t: 24.2, type: 'say', speaker: 'Moth', text: '\u2026Wren? Wren. You\u2019re breathing. Good. The glider isn\u2019t.', dur: 4.2 },
      { t: 28.6, type: 'say', speaker: 'Wren', text: 'Is the map dry?', dur: 2.4 },
      { t: 31.2, type: 'say', speaker: 'Moth', text: 'The map is fine. I\u2019m fine too, thank you for asking.', dur: 3.6 },
      { t: 35.2, type: 'say', speaker: 'Wren', text: 'Ila\u2019s letters?', dur: 2.4 },
      { t: 38.0, type: 'say', speaker: 'Moth', text: '\u2026All of them. Still tied with her ribbon.', dur: 3.6 },
      { t: 41.8, type: 'say', speaker: 'Wren', text: 'Then we walk. She\u2019ll have the kettle on.', dur: 3.4 },
      { t: 42.5, type: 'face', at: [-6, 0, -120] },
      { t: 45.2, type: 'say', speaker: 'Moth', text: '(Two years of no letters, and she\u2019ll have the kettle on.)', dur: 3.6 },
      { t: 45.5, type: 'follow' },
      { t: 45.5, type: 'lookAt', actor: 'companion', at: null },
      { t: 48.6, type: 'objective', text: 'Walk home to Sefra. Follow the old colonnade.' },
    ],
  },

  // ------------------------------------------------------------- height wall
  heightWall: {
    id: 'heightWall', mood: 'cutscene',
    shots: [
      // follow Wren in toward the wall
      { dur: 5, type: 'dolly', from: P(-3, 2.2, 4), to: [M.x - 9, 2.6, M.z + 5], lookFrom: P(1, 0.6, -1), lookTo: [M.x, 2.2, M.z], ease: 'inOutSine' },
      // the carvings: slow push, drifting down the ruler to the last (lower) mark
      { dur: 9, type: 'dolly', from: [M.x - 6.2, 3.0, M.z + 0.2], to: [M.x - 4.4, 3.2, M.z - 1.0], lookFrom: [M.x, 2.9, M.z - 0.4], lookTo: [M.x, 3.3, M.z - 1.7], ease: 'inOutSine', fov: 44, dof: { focus: [M.x, 3.2, M.z - 1.7], aperture: 5 } },
      // two-shot: Wren and Moth in front of the wall
      { dur: 10, type: 'orbit', center: (c) => c.actors.player.root.position.clone().add(new THREE.Vector3(0, 1.4, 0)), radius: 3.6, height: 0.2, fromDeg: -120, toDeg: -80, lookOffset: [0.6, 0.2, 0], ease: 'inOutSine', dof: { focus: 'player', aperture: 4 } },
      // she turns away toward the town
      { dur: 5, type: 'dolly', from: [M.x - 5, 1.7, M.z - 3], to: [M.x - 6.5, 2.0, M.z - 4.5], look: [M.x - 1, 1.4, M.z], ease: 'inOutSine' },
    ],
    events: [
      { t: 0, type: 'objective', text: '' },
      { t: 0, type: 'walk', to: [M.x - 3.2, 0, M.z + 0.4] },
      { t: 0.5, type: 'env', preset: 'memory', dur: 4 },
      { t: 22.5, type: 'env', preset: 'noon', dur: 4 },
      { t: 0.5, type: 'fly', to: [M.x - 1.0, 3.4, M.z + 1.6] },
      { t: 1.0, type: 'cue', name: 'chime' },
      { t: 4.4, type: 'face', at: [M.x, 0, M.z + 0.3] },
      { t: 5.2, type: 'say', speaker: 'Wren', text: 'Our wall. Ila carved her height here every summer. A little higher each time.', dur: 5.2 },
      { t: 10.6, type: 'say', speaker: 'Moth', text: 'This last mark is lower than the one before it.', dur: 3.6 },
      { t: 14.4, type: 'say', speaker: 'Wren', text: '\u2026She was supposed to keep growing.', dur: 3.6 },
      { t: 15.0, type: 'fly', to: [M.x - 3.0, 2.2, M.z - 0.6] },
      { t: 18.2, type: 'say', speaker: 'Moth', text: 'Wren, the letters stopped two years ago. Maybe we should\u2014', dur: 3.6 },
      { t: 21.8, type: 'say', speaker: 'Wren', text: 'The gate\u2019s not far. Come on.', dur: 2.6 },
      { t: 22.0, type: 'face', at: [-8, 0, -118] },
      { t: 23.0, type: 'follow' },
      { t: 23.6, type: 'objective', text: 'Reach the gate of Sefra.' },
    ],
  },

  // -------------------------------------------------------------------- gate
  gate: {
    id: 'gate', mood: 'ending', handheld: 0.06,
    shots: [
      // 1. wide: the gate at dusk, Wren small in the lower third
      { dur: 6, type: 'dolly', from: [G.x + 9, G.y + 2.5, G.z + 36], to: [G.x + 5, G.y + 2.2, G.z + 27], lookFrom: [G.x, G.y + 6, G.z - 4], lookTo: [G.x, G.y + 7, G.z - 8], ease: 'inOutSine', fov: 42 },
      // 2. low over-the-shoulder: Wren's silhouette foreground left, spire + lamp right third
      { dur: 8, type: 'dolly', from: P(1.8, 0.2, 3.4), to: P(1.4, 0.35, 2.6), lookFrom: [G.x + 2, G.y + 9, G.z - 10], lookTo: [L.x - 3, L.y - 2, L.z], ease: 'inOutSine', fov: 46, dof: { focus: [L.x, L.y, L.z], aperture: 4 } },
      // 3. the lamp: a lit lamp in the spire's lamp room, framed on the right third
      { dur: 7, type: 'dolly', from: [L.x - 9, L.y + 0.2, L.z + 11], to: [L.x - 7.6, L.y + 0.6, L.z + 9.4], lookFrom: [L.x - 3, L.y + 0.4, L.z], lookTo: [L.x - 2.6, L.y + 0.5, L.z], ease: 'inOutSine', fov: 34, dof: { focus: [L.x, L.y, L.z], aperture: 3 } },
      // 4. two-shot of Wren and Moth looking up, lamp glow behind
      { dur: 9, type: 'orbit', center: (c) => c.actors.player.root.position.clone().add(new THREE.Vector3(0, 1.4, 0)), radius: 3.0, height: -0.3, fromDeg: 62, toDeg: 96, lookOffset: [0, 0.5, 0], ease: 'inOutSine', dof: { focus: 'player', aperture: 5 } },
      // 5. crane up and away: the town, the lamp, the two of them
      { dur: 9, type: 'dolly', from: P(0.5, 1.8, 5), to: [G.x + 3, G.y + 14, G.z + 30], lookFrom: P(0, 1.2, -4), lookTo: [L.x, L.y - 6, L.z], ease: 'inOutSine' },
    ],
    events: [
      { t: 0, type: 'objective', text: '' },
      { t: 0, type: 'walk', to: [SPOTS.gateStand.x, 0, SPOTS.gateStand.z - 1.5] },
      { t: 0, type: 'env', preset: 'dusk', dur: 5 },
      { t: 0.3, type: 'cue', name: 'bell' },
      { t: 1.5, type: 'say', speaker: 'Wren', text: 'No smoke from the kitchens. No bells.', dur: 3.6 },
      { t: 5.4, type: 'say', speaker: 'Moth', text: 'Sand against the doors. A lot of sand.', dur: 3.2 },
      { t: 9.0, type: 'say', speaker: 'Moth', text: 'Wren. Look up. There\u2019s one light. Top of the spire.', dur: 4.6 },
      { t: 15.5, type: 'cue', name: 'chime' },
      { t: 16.0, type: 'say', speaker: 'Wren', text: 'Ila always said she\u2019d leave a light on for me.', dur: 4.4 },
      { t: 21.5, type: 'face', at: [L.x, 0, L.z] },
      { t: 22.5, type: 'fly', to: (c) => c.actors.player.root.position.clone().add(new THREE.Vector3(0.6, 2.0, -0.4)) },
      { t: 23.0, type: 'say', speaker: 'Moth', text: 'Then someone is still keeping it.', dur: 3.6 },
      { t: 27.2, type: 'say', speaker: 'Wren', text: '\u2026Let\u2019s go and say thank you.', dur: 3.2 },
      { t: 31.5, type: 'fade', to: 1, dur: 2.5 },
      { t: 33.0, type: 'card', title: 'INK WANDERER', sub: 'End of the first slice. Thank you for walking.', dur: 5.5 },
      { t: 37.5, type: 'fade', to: 0, dur: 1.5 },
      { t: 38.9, type: 'follow' },
      { t: 38.9, type: 'objective', text: 'Free roam. The rest of Sefra is still being drawn.' },
    ],
  },
};
