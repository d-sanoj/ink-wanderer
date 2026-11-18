// Data-driven encounter plan from the crash site to Sefra's gate.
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
    after: 'Follow the old colonnade toward the ruins.',
    moth: 'They only bite things that hold still. Don\u2019t hold still!',
  },
  {
    id: 'ruins', title: 'The Ruins Have Teeth', kind: 'mixed',
    center: [-22, -26], trigger: 9, leash: 36, checkpoint: [-10, 1.2, -14],
    curve: { hp: 0.9, dmg: 1, aggr: 0.85 },
    enemies: [
      { type: 'skitterer', at: [-26, -22] }, { type: 'skitterer', at: [-18, -31] },
      { type: 'sentinel', at: [-25, -31] },
    ],
    filler: 'skitterer',
    reward: { type: 'heart', text: 'Heart container. Wren\u2019s courage holds one more heart.' },
    objective: 'A ruin sentinel woke up. Break its guard with heavy strikes.',
    after: 'Look for the carved wall behind the colonnade.',
    moth: 'Its front is all stone. Hit it from behind, or hit it HARD.',
  },
  {
    id: 'ambush', title: 'Ambush on the Pilgrim Road', kind: 'ambush',
    center: [-6, -66], trigger: 7, leash: 36, checkpoint: [2, 1.2, -56], requires: 'heightWall:done',
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [
      { type: 'caster', at: [-16, -73] }, { type: 'caster', at: [3, -76] },
      { type: 'skitterer', at: [-2, -69], burrow: true }, { type: 'skitterer', at: [-10, -61], burrow: true },
      { type: 'sentinel', at: [-7, -75], burrow: true },
    ],
    filler: 'skitterer',
    reward: { type: 'stamina', text: 'Second wind. Stamina +40%.' },
    objective: 'Ambush! Dust-casters on the dunes. Parry their sand orbs back at them.',
    after: 'The road bends east past the pilgrims\u2019 camp.',
    moth: 'Their orbs bounce if you time a block. Bounce them!',
  },
  {
    id: 'warden', title: 'The Glass Warden', kind: 'miniboss',
    center: [34, -52], trigger: 9, leash: 40, checkpoint: [22, 1.2, -60],
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [{ type: 'warden', at: [36, -46] }],
    filler: null,
    reward: { type: 'charged', text: 'New move: Charged Slash. Hold heavy, then release.' },
    objective: 'The Glass Warden guards the old toll stones.',
    after: 'Rest at the pilgrim camp. Ask about the road to the gate.',
    moth: 'It used to check travellers\u2019 papers. I don\u2019t think we have papers.',
  },
  {
    id: 'leviathan', title: 'The Dune Leviathan', kind: 'boss',
    center: [-44, -70], trigger: 15, leash: 60, checkpoint: [-20, 1.2, -76], requires: 'enc:warden',
    curve: { hp: 1.0, dmg: 1, aggr: 1.0 },
    enemies: [{ type: 'leviathan', at: [-44, -70] }],
    filler: null,
    objective: 'Something vast is moving under the Drowned Road.',
    after: 'The road is open. Go home to Sefra\u2019s gate.',
  },
];

export const BASE = {
  hearts: 3,            // max hearts at start (each heart = 2 half-heart HP units)
  stamina: 100,
};
