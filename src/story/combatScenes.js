import * as THREE from 'three';

// In-fight cinematics: boss reveal, phase transitions, and the finisher.
// Positions may be functions so shots can frame the moving leviathan.

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function frame(sys) {
  const C = sys.boss.center.clone();
  const P = sys.controller.pos.clone();
  const toP = P.clone().sub(C).setY(0).normalize();
  const side = V(toP.z, 0, -toP.x);
  return { C, P, toP, side };
}

export function bossIntroScene(sys) {
  const { C, P, toP, side } = frame(sys);
  const boss = sys.boss;
  const head = () => boss.head.clone();
  const g = C.y;
  return {
    id: 'bossIntro', mood: 'cutscene', letterbox: true, handheld: 0.06, skippable: true,
    shots: [
      { dur: 2.4, type: 'hold', pos: P.clone().addScaledVector(toP, 4).addScaledVector(side, 1.4).setY(P.y + 1.2), look: C.clone().setY(g + 2), dof: { focus: 'player', aperture: 4 } },
      { dur: 3.0, type: 'dolly', from: C.clone().addScaledVector(toP, 24).addScaledVector(side, -6).setY(g + 1.5), to: C.clone().addScaledVector(toP, 26).addScaledVector(side, -8).setY(g + 7), lookFrom: C.clone().setY(g + 2), lookTo: C.clone().setY(g + 11), fov: 50, shake: 0.5 },
      { dur: 3.0, type: 'hold', pos: C.clone().addScaledVector(toP, 13).addScaledVector(side, 7).setY(g + 3), look: head, fov: 38, dof: { focus: head, aperture: 3 } },
      { dur: 3.2, type: 'hold', pos: () => sys.controller.pos.clone().addScaledVector(toP, 3.6).addScaledVector(side, 1.3).setY(sys.controller.pos.y + 1.4), look: head, fov: 46, dof: { focus: head, aperture: 2 } },
    ],
    events: [
      { t: 0, type: 'objective', text: '' },
      { t: 0, type: 'env', preset: 'arena', dur: 2 },
      { t: 0, type: 'face', at: C.clone() },
      { t: 0.2, type: 'cue', name: 'gust' },
      { t: 0.3, type: 'say', speaker: 'Moth', text: 'Wren\u2026 the sand is breathing.', dur: 2 },
      { t: 0.8, type: 'call', fn: () => sys.shake(0.35) },
      { t: 2.6, type: 'call', fn: () => boss.erupt(C) },
      { t: 5.6, type: 'call', fn: () => boss.roar(2.4) },
      { t: 6.0, type: 'card', title: 'THE DUNE LEVIATHAN', sub: 'It swallowed the post road, and every rider on it.', dur: 3 },
      { t: 8.6, type: 'say', speaker: 'Moth', text: 'The riders\u2019 lanterns. They\u2019re still burning inside it.', dur: 2.6 },
      { t: 10.0, type: 'say', speaker: 'Wren', text: 'Then that\u2019s where my letters went.', dur: 1.6 },
      { t: 0, type: 'call', fn: () => {}, },
      { t: 11.5, type: 'env', preset: 'arena', dur: 0.1 },
    ],
  };
}

export function bossPhaseScene(sys, phase) {
  const { C, toP, side } = frame(sys);
  const boss = sys.boss;
  const head = () => boss.head.clone();
  const g = C.y;
  const p2 = phase === 2;
  return {
    id: 'bossPhase' + phase, mood: 'cutscene', letterbox: true, handheld: 0.08,
    shots: [
      { dur: 2.0, type: 'hold', pos: C.clone().addScaledVector(toP, 16).addScaledVector(side, p2 ? 5 : -5).setY(g + 0.8), look: head, fov: 44, shake: 0.6 },
      { dur: 2.6, type: 'orbit', center: C.clone().setY(g + 4), radius: 26, height: 8, fromDeg: THREE.MathUtils.radToDeg(Math.atan2(toP.x, toP.z)) - 30, toDeg: THREE.MathUtils.radToDeg(Math.atan2(toP.x, toP.z)) + 10, fov: 52 },
    ],
    events: [
      { t: 0.1, type: 'call', fn: () => boss.roar(2.2) },
      { t: 0.4, type: 'env', preset: p2 ? 'dusk' : 'storm', dur: 3 },
      { t: 1.4, type: 'call', fn: () => (p2 ? sys.raisePillars() : sys.sinkPools()) },
      { t: 1.6, type: 'call', fn: () => sys.banner(p2 ? 'PHASE II' : 'PHASE III', p2 ? 'It tears the road open. Hide behind the stones.' : 'The sand drains to ink. Mind the pools.', 2.6) },
      { t: 2.2, type: 'say', speaker: p2 ? 'Moth' : 'Wren', text: p2 ? 'It\u2019s digging! Watch the ground!' : 'Hold on to me, Moth. Almost there.', dur: 2.2 },
    ],
  };
}

export function finisherScene(sys) {
  const boss = sys.boss;
  const H = boss.headTarget.clone();
  const P = sys.controller.pos.clone();
  const toP = P.clone().sub(H).setY(0).normalize();
  const side = V(toP.z, 0, -toP.x);
  const stand = H.clone().addScaledVector(toP, 7).addScaledVector(side, 2.5); stand.y = H.y;
  const crown = () => boss.crown.getWorldPosition(new THREE.Vector3());
  const g = boss.ground;
  return {
    id: 'finisher', mood: 'ending', letterbox: true, handheld: 0.05,
    shots: [
      { dur: 2.0, type: 'dolly', from: H.clone().addScaledVector(side, 10).addScaledVector(toP, 4).setY(g + 2), to: H.clone().addScaledVector(side, 8).addScaledVector(toP, 5).setY(g + 2.6), look: H.clone().addScaledVector(toP, 2).setY(g + 1.8), fov: 46 },
      { dur: 1.4, type: 'hold', pos: stand.clone().addScaledVector(toP, 3).addScaledVector(side, 2).setY(g + 0.8), look: crown, fov: 40, dof: { focus: 'player', aperture: 3 } },
      { dur: 1.0, type: 'hold', pos: () => crown().addScaledVector(toP, 6).addScaledVector(side, 8).add(V(0, 3, 0)), look: crown, fov: 30, shake: 0.4 },
      { dur: 4.2, type: 'dolly', from: H.clone().addScaledVector(toP, 14).addScaledVector(side, 6).setY(g + 3), to: H.clone().addScaledVector(toP, 20).addScaledVector(side, 9).setY(g + 10), look: H.clone().setY(g + 2), fov: 50 },
      { dur: 7.6, type: 'hold', pos: stand.clone().addScaledVector(side, 5).addScaledVector(toP, 2.5).setY(g + 2.0), look: stand.clone().addScaledVector(toP, -2).setY(g + 1.6), fov: 42, dof: { focus: 'player', aperture: 2.5 } },
    ],
    events: [
      { t: 0, type: 'walk', to: stand, run: true },
      { t: 0.1, type: 'say', speaker: 'Wren', text: 'Let them go.', dur: 1.6 },
      { t: 2.2, type: 'face', at: H.clone() },
      { t: 3.2, type: 'call', fn: () => { sys.pc.startAttack('heavy'); } },
      { t: 3.6, type: 'call', fn: () => { const c = crown(); sys.fx.spark(c, 16, 1.8); sys.fx.ink(c, 14, 1); sys.audio.combat('lantern'); sys.audio.combat('slam_big'); sys.shake(1); boss.crown.visible = false; boss.roar(2.5); } },
      { t: 4.4, type: 'call', fn: () => boss.dissolve() },
      { t: 4.6, type: 'card', title: 'THE DUNE LEVIATHAN', sub: 'Released. A hundred small lights rise out of the sand.', dur: 3.4 },
      { t: 8.6, type: 'say', speaker: 'Moth', text: 'It was carrying them. Every rider\u2019s lantern\u2026 and their post bags.', dur: 2.6 },
      { t: 10.6, type: 'say', speaker: 'Wren', text: 'Letters. Addressed to me. Two years of them.', dur: 2.4 },
      { t: 12.6, type: 'say', speaker: 'Moth', text: 'The last one isn\u2019t in Ila\u2019s hand.', dur: 1.8 },
      { t: 14.4, type: 'say', speaker: 'Wren', text: '\u2026Then I\u2019ll read it at home.', dur: 1.8 },
      { t: 15.8, type: 'objective', text: 'The road is open. Go home to Sefra\u2019s gate.' },
    ],
  };
}
