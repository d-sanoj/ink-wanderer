// Data-driven encounter plan from the crash site to the old city gate.
// Every number that shapes difficulty lives here (see docs/COMBAT.md).
//
//   curve.hp     enemy HP multiplier for this encounter
//   curve.dmg    enemy damage multiplier
//   curve.aggr   aggression: attack frequency / telegraph speed multiplier
//   filler       enemy type added (Hard) or removed (Easy) to change the count
//
// DIFFICULTY multiplies on top of the per-encounter curve.

export const DIFFICULTY = {
  easy:   { label: 'Easy',   hp: 0.7,  dmg: 0.5, aggr: 0.75, extra: -1, parryWindow: 1.5, staminaRegen: 1.25 },
  normal: { label: 'Normal', hp: 1.0,  dmg: 1.0, aggr: 1.0,  extra: 0,  parryWindow: 1.0, staminaRegen: 1.0 },
  hard:   { label: 'Hard',   hp: 1.35, dmg: 1.5, aggr: 1.3,  extra: 1,  parryWindow: 0.7, staminaRegen: 0.85 },
};

export const ENCOUNTERS = [
  {
    id: 'skirmish', title: 'First Teeth', kind: 'tutorial',
    center: [-6, -10], trigger: 8, leash: 34, checkpoint: [-2, 1.2, 0],
    curve: { hp: 0.7, dmg: 0.5, aggr: 0.6 },
    enemies: [{ type: 'skitterer', at: [-9, -14] }, { type: 'skitterer', at: [-3, -15] }],
    filler: 'skitterer',
    tutorial: [
      'LMB / pad X: light strike, up to a three-hit chain.',
      'RMB / pad Y: heavy strike. Breaks guards.',
      'C or Alt / pad B: dodge roll, invulnerable mid-roll.',
      'Hold Q / pad LB: block. Tap just before a hit to PARRY.',
      'Tab / R3: lock on.',
    ],
    objective: 'Sand skitterers! Defend yourself.',
    after: 'Ruins ahead. Something stirs among the old stones.',
    moth: 'They only bite things that hold still. Don\u2019t hold still!',
  },
  {
    id: 'ruins', title: 'The Ruins Have Teeth', kind: 'mixed',
    center: [-10, -26], trigger: 12, leash: 36, checkpoint: [-2, 1.2, -13],
    curve: { hp: 0.9, dmg: 1, aggr: 0.85 },
    enemies: [
      { type: 'skitterer', at: [-15, -23] }, { type: 'skitterer', at: [-6, -31] },
      { type: 'sentinel', at: [-13, -30] },
    ],
    filler: 'skitterer',
    reward: { type: 'heart', text: 'Heart container. Wren\u2019s courage holds one more heart.' },
    objective: 'A ruin sentinel woke up. Break its guard with heavy strikes.',
    after: 'Walk the colonnade. The ruins continue past the carved wall.',
    moth: 'Its front is all stone. Hit it from behind, or hit it HARD.',
  },
  {
    id: 'ambush', title: 'Ambush on the Pilgrim Road', kind: 'ambush',
    center: [8, -68], trigger: 9, leash: 36, checkpoint: [12, 1.2, -56], requires: 'heightWall:done',
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [
      { type: 'caster', at: [-2, -75] }, { type: 'caster', at: [18, -66] },
      { type: 'skitterer', at: [6, -71], burrow: true }, { type: 'skitterer', at: [11, -63], burrow: true },
      { type: 'sentinel', at: [4, -76], burrow: true },
      { type: 'stalker', at: [16, -77] },
    ],
    filler: 'skitterer',
    reward: { type: 'stamina', text: 'Second wind. Stamina +40%.' },
    objective: 'Ambush! Dust-casters on the dunes, and something hunting with them. Parry the sand orbs back.',
    after: 'Head east of the pilgrims\u2019 camp, to the old toll stones.',
    moth: 'Their orbs bounce if you time a block. Bounce them!',
  },
  {
    id: 'warden', title: 'The Ruin Golem', kind: 'miniboss',
    center: [34, -68], trigger: 9, leash: 40, checkpoint: [24, 1.2, -76],
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [{ type: 'warden', at: [36, -63] }],
    filler: null,
    reward: { type: 'charged', text: 'New move: Charged Slash. Hold heavy, then release.' },
    objective: 'The Ruin Golem wakes among the old toll stones.',
    after: 'Rest at the camp, then take the Drowned Road west of it. Something blocks the road.',
    moth: 'Basalt and blue crystal. Watch its fists, then hit the cracks.',
  },
  {
    id: 'leviathan', title: 'The Dune Leviathan', kind: 'boss',
    center: [-44, -70], trigger: 15, leash: 60, checkpoint: [-20, 1.2, -76], requires: 'enc:warden',
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [{ type: 'leviathan', at: [-44, -70] }],
    filler: null,
    objective: 'Something vast is moving under the Drowned Road.',
    after: 'The road is open. Someone waits at the old city gate.',
  },
  {
    id: 'necromancer', title: 'The Necromancer', kind: 'final',
    center: [-8, -89], trigger: 10, leash: 36, checkpoint: [-6, 1.2, -76], requires: 'enc:leviathan',
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [{ type: 'necromancer', at: [-8, -94] }],
    filler: null,
    objective: 'The Necromancer bars the old gate. Dodge the bone orbs, punish the scythe.',
    after: 'The gate is free. The Pink Sands are yours to roam.',
    moth: 'It raised the sand. Put it down for good!',
  },
];

export const BASE = {
  hearts: 3,            // max hearts at start (each heart = 2 half-heart HP units)
  stamina: 100,
};
