# Combat design: Ink Wanderer (first slice)

All tuning numbers live in code, not in this doc:
`src/combat/encounters.js` (encounters, difficulty), `src/combat/PlayerCombat.js` (`MOVES`, dodge, parry),
`src/combat/enemies.js` and `src/combat/Boss.js` (enemy behaviour).

## Player kit

| Action | Keyboard / mouse | Gamepad | Notes |
|---|---|---|---|
| Light strike | LMB or **J** | X / Square | Three-hit chain (light1 → light2 → spinning light3), queued inputs, small lunge |
| Heavy strike | RMB or **K** | Y / Triangle | Overhead, **breaks guards** (sentinels), big poise damage |
| Charged slash | hold heavy ≥0.65 s, release | hold Y | Unlocked by beating the Glass Warden. 360° shockwave |
| Dodge roll | **C** or Alt | B / Circle | i-frames from 0 to 0.34 s of a 0.46 s roll, 18 stamina |
| Block / parry | hold **Q** | LB | Tapping block just before a hit (0.2 s window, scaled by difficulty) **parries**: no damage, attacker staggered, sand orbs bounce back |
| Lock-on | **Tab** / MMB | R3 | Camera frames you and the target; tall targets pull the camera low and back |
| Finisher QTE | E / LMB / Space | Y / X | Shown when the Leviathan falls |

* **Stamina**: 100 (Second Wind upgrade: +40%). Attacks, dodges and blocked hits cost stamina. It refills after 0.7 s without spending. Running dry while blocking breaks your guard.
* **Health**: hearts with half-heart damage. 3 hearts to start; the ruins encounter gives a 4th.
* **Juice**: hit-stop (0.05–0.18 s), distance-scaled camera shake, knockback both ways, ink-splash and star-spark sprites, slash crescents, red hurt vignette, and procedural WebAudio for swings, hits, parries, roars and slams.

## Enemy roster and their telegraphs

| Enemy | Role | Telegraph (read this, then react) | Counter |
|---|---|---|---|
| **Sand skitterer** | Fast swarmer, 30 HP | Crouches and shivers, red eye, red "!" (0.5 s), then lunges | Dodge sideways or parry; dies in a light chain |
| **Ruin sentinel** | Armoured bruiser, 95 HP | Raises both arms; a red ring fills on the ground where the fists will land (0.85 s) | Front shield takes 15% from lights: hit from behind (125%) or break it with heavies. Open for 1 s after slamming |
| **Dust-caster** | Ranged, 40 HP, floats | Spinning red glyph ring + growing orb (1.0 s), then a fan of 3 (or 5 when aggressive) homing sand orbs | Parry an orb to bounce it back (28 damage + stagger). Blinks away if you get close |
| **Glass Warden** (elite) | Mini-boss, 440 HP, name bar | Three-swing combo (arm draws back each time); **dash** (red lane on the ground); **quake** (rises, ring fills, then a shockwave ring expands outward) | Dodge through swings, step out of the lane, **jump** the quake ring. At 50% it enrages and calls 2 skitterers |
| **The Dune Leviathan** (boss) | ~30 m worm, 1150 HP, 3 phases | See below | Strike the head while it is stuck; free the three lanterns in its back |

Only a limited number of enemies may attack at the same time (attack tokens: 1 Easy, 2 Normal, 3 Hard), which keeps group fights readable.

## Encounter sequence: crash site → old city gate

| # | Id | Where | Who | Curve (hp / dmg / aggr) | Reward | Notes |
|---|---|---|---|---|---|---|
| 1 | `skirmish` (tutorial) | Just north of the crash site | 2 skitterers | 0.7 / 0.5 / 0.6 | (none) | Teaches the moves with timed tips |
| 2 | `ruins` (mixed) | Old ruins west of the colonnade | 2 skitterers + sentinel | 0.9 / 1.0 / 0.85 | **Heart container** | Bram at the camp warns "the ruins have teeth" |
| 3 | `ambush` | Pilgrim road after the height wall | 2 casters on the dunes, then 2 skitterers + sentinel erupt from the sand | 1.0 / 1.0 / 1.0 | **Second Wind** (+40% stamina) | Unlocks after passing the carved wall |
| 4 | `warden` (elite) | Old toll stones, east of the camp | Glass Warden (+2 summoned skitterers at 50%) | 1.0 / 1.0 / 1.0 | **Charged Slash** | Guards the old toll stones |
| 5 | `leviathan` (boss) | The Drowned Road, west of the camp | The Dune Leviathan | 1.0 / 1.0 / 1.0 (+ in-fight escalation) | Opens the old city gate | Three pairs of hooked mandibles, caged crown crystal |

Encounters unlock in order. Each has a **checkpoint** just outside its trigger radius: dying ("The ink runs dry") fades out, resets that encounter and puts you back at the checkpoint with full hearts. Leaving the leash radius also resets the fight. Progress (cleared encounters, hearts, stamina, charged slash, checkpoint) is saved to localStorage.

### Difficulty (pause menu → Difficulty)

| | HP | Damage | Aggression | Enemy count | Parry window | Stamina regen |
|---|---|---|---|---|---|---|
| Easy | ×0.7 | ×0.5 | ×0.75 | one fewer filler | ×1.5 | ×1.25 (blocked orbs also bounce) |
| Normal | ×1 | ×1 | ×1 | as listed | ×1 | ×1 |
| Hard | ×1.35 | ×1.5 | ×1.3 | one extra filler | ×0.7 | ×0.85 |

Aggression shortens telegraphs and cooldowns, speeds up movement, and makes casters fire 5-orb fans.

## The Dune Leviathan

* **Intro cinematic:** the sand breathes, the worm erupts, roars, and the title card reads *"Lord of the Drowned Road."* Moth points out the glowing lanterns in its back.
* **Phase I (100–66%)**
  * **Slam:** rears back, a red ring tracks your feet and then locks. It crashes down (unblockable) and leaves its **head stuck** for about 4 s, the main damage window (head ×1.6).
  * **Sweep:** the head drops low and a ring marks the danger zone; it sweeps around its burrow. Jump it or roll through.
  * **Spit:** jaws open, eyes go red, then a fan of large sand orbs. Parry them back into it.
* **Phase transition (66%):** cinematic roar, **six rock pillars burst out of the arena** (cover against orbs), and the sky turns to dusk.
* **Phase II (66–33%)** adds **burrow & erupt:** it dives, a dust mound hunts you, a ring fills, and it erupts beneath you (launch). Spit volleys double.
* **Phase transition (33%):** roar, **ink pools** sink into the sand and slow you down, storm grade.
* **Phase III (33–0%):** faster everything, triple spit volleys, shorter stuck windows.
* **Weak points:** three swallowed **lanterns** in its back (×2.2 damage). When the body sags after a slam you can reach them. Each lantern freed takes 7% of its max HP and plays a chime.
* **Finisher:** at 0 HP it collapses and a **QTE** appears (2.6 s, slow motion). Success plays the finisher cinematic: Wren runs up and shatters the crown lantern, the worm dissolves into ink and sand, and the swallowed lanterns rise out of the sand. If you miss, it shrugs you off and fights on with 6% HP.
* **After the fight:** the old city gate opens and the objective switches to free roam.

## Character models

Enemy and boss visuals are Blender models (`tools/blender/build_enemies.py`, `build_leviathan.py`) made of named pivot
nodes that the AI above animates directly, so timings and hitboxes didn't change:
skitterer `leg0..leg5` (tripod gait), sentinel `legL/legR/armL/armR` (shield on `armL`), caster `armL/armR/orb`,
warden `legL/legR/bladeArm/offArm`, leviathan head `jaw0..jaw5_hinge` (three mandible pairs opened by `jaw`) and a
unit body segment scaled per ring. Meshes using the material `eye` are swapped for the runtime telegraph material
(amber idle, red wind-up). See [CHARACTERS.md](CHARACTERS.md).

## Testing hooks

`?play&enc=<id>` starts with every earlier encounter cleared (e.g. `?play&enc=leviathan&pos=-30,1,-72`).
`&bosshp=0.05` starts the boss low, `&diff=hard`, and `&nocombat` disables encounters.
`node scripts/playtest.mjs` covers attack damage, dodge i-frames, parry, death → checkpoint and the boss intro trigger.
