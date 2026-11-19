# Ink Wanderer

A browser third-person action-adventure slice: one small desert, drawn like an ink comic
(flat toon colour bands, hand-inked outlines, world-space pen hatching and stipple, paper grain) in a real
3D world with Rapier character physics, a short emotional story told through cutscenes, melee combat,
five escalating encounters and a 30 m multi-phase boss with in-fight cinematics.

Stack: **Vite + three.js + @dimforge/rapier3d-compat**, plain JS, no frameworks, no external assets
(everything is procedural: geometry, textures, audio).

![title](docs/shots/01-title.jpg)

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (open via any static server, e.g. npm run preview)
npm run preview    # serves dist/ on http://localhost:4173
```

Title screen: **New Game** plays the story end to end: opening cinematic, then the tutorial skirmish, the ruins,
the height-wall memory, the pilgrim-road ambush, the Glass Warden, the townsfolk at the camp, the Dune Leviathan
on the Drowned Road, and finally the dusk arrival at Sefra's gate (the ending). **Continue** resumes your save;
**Free Roam** skips the opening. **P / Esc / Start** opens the pause menu (volume, look sensitivity, invert Y, outlines,
hatching, **difficulty Easy/Normal/Hard**). The full combat design is in [docs/COMBAT.md](docs/COMBAT.md).

![boss](docs/shots/62-boss-fight.jpg)

### Controls
| | Keyboard / mouse | Gamepad (standard) | Touch |
|---|---|---|---|
| Move | WASD / arrows | Left stick | Left-half virtual stick |
| Look | Mouse (click for pointer lock), wheel zoom | Right stick | Drag on the right half |
| Run | Shift | L3 / RT | RUN toggle |
| Jump | Space | A | JUMP |
| Light / heavy strike | LMB or J / RMB or K (hold to charge) | X / Y | HIT |
| Dodge roll | C or Alt | B | ROLL |
| Block / parry | hold Q (tap just before a hit) | LB | |
| Lock-on | Tab / middle mouse | R3 | |
| Talk | E | Y | |
| Pause | P / Esc | Start | |
| Skip cutscene | hold Space / Enter / E | hold A | hold JUMP |
| Misc | F fps, O outlines, H hint, R unstuck | Select = hint | |

## What's in the slice
- **World** (~300 x 300 m): procedural dune heightfield with wind ripples, 6 layered mesas, 8 mushroom rock towers,
  a ruins test course (step heights 0.2/0.35/0.55/0.8 m, ramps 18/32/44/56 deg, stairs, arches), a 14 m
  watchtower ramp for fall testing, the walled town of Sefra with a lit spire, scattered rocks, pushable crates and boulders.
- **Ink renderer** (`src/render`): MeshToonMaterial with a 3-band ramp that also writes the sun-light amount into alpha;
  a full-screen pass does depth-Laplacian + normal outlines with a hand wobble, screen-space hatching (single hatch on
  the shade side, cross-hatch in cast shadows), stipple in the half-tone band, violet shadow tint, posterised sky
  with inked sun and clouds, distance fog, paper grain and vignette. Dynamic resolution keeps the frame rate up.
- **Physics** (`src/player/CharacterController.js`): Rapier kinematic character controller with camera-relative
  movement, run, jump with coyote time and buffering, gravity, slope limit and sliding on steep slopes, auto-step,
  snap-to-ground, impulses on dynamic bodies, hard landings, fatal-fall respawn with a message.
- **Camera**: third-person orbit with pointer lock, sphere-cast collision, smooth follow and zoom.
- **Story + cutscenes**: see [docs/STORY.md](docs/STORY.md). Data-driven cutscenes (`src/story/cutscenes.js`)
  run by `src/cutscene/CutscenePlayer.js`: hold/dolly/spline/orbit camera shots with easing, letterbox, fades,
  typewriter dialogue with speaker names, captions, title cards, actor hooks (place/walk/face/pose/fly), audio cues,
  hold-to-skip, input locked during scenes, triggered by volumes in the world (`src/story/Story.js`).
- **Combat** (`src/combat`): light/heavy chain, charged slash, dodge roll with i-frames, block and parry, stamina,
  half-heart health, hit-stop, camera shake, knockback, ink-splash VFX, lock-on. Enemies: sand skitterers, ruin sentinels,
  dust-casters and the Glass Warden elite, each with a readable telegraph. The **Dune Leviathan** boss has slam, sweep,
  spit, and burrow-and-erupt attacks, lantern weak points, phase-transition cinematics that change the arena
  (rock pillars, ink pools), and a QTE finisher. Encounters are data-driven (`encounters.js`) with a difficulty curve,
  checkpoints, rewards (heart container, stamina, charged slash) and Easy/Normal/Hard.
- **Townsfolk + save**: three pilgrims at the camp with talk prompts and over-the-shoulder dialogue scenes;
  localStorage save (story flags, position, combat progress, settings) with autosave and Continue.
- **Audio**: procedural WebAudio wind, mood drone, story cues, combat SFX, a boss roar and a fight drum (`src/audio/AudioManager.js`).

## File structure (and where characters plug in)

```
src/
  main.js                 boot, game loop, modes (title / cutscene / play), debug URL params
  config.js               all tuning numbers (speeds, jump, slopes, camera, render)
  core/physics.js         Rapier world + static/dynamic collider helpers
  core/noise.js           seeded noise
  render/InkRenderer.js   colour + normal passes and the ink post-process shader
  render/inkMaterial.js   toon material factory, patchInk(), inkify(model)  <- converts glTF materials to the ink look
  world/terrain.js        heightAt(x,z) + terrain mesh/collider
  world/world.js          mesas, rock towers, ruins, tower, town, rocks, crates
  world/setpieces.js      story set-pieces: glider wreck + smoke, carved height wall, spire lantern
  world/dust.js           footstep/landing dust
  player/Player.js        VISUAL player: root -> modelSlot; anim states idle/walk/run/jump/fall/land; poses
  player/Companion.js     Moth: same modelSlot pattern, follow + cutscene overrides
  player/CharacterController.js   physics only (no visuals)
  camera/ThirdPersonCamera.js
  input/Input.js          keyboard/mouse, gamepad, touch
  cutscene/CutscenePlayer.js, CutsceneUI.js
  story/cutscenes.js      story scenes as data;  story/combatScenes.js  boss intro / phase / finisher
  story/Story.js          trigger volumes + flags
  combat/CombatSystem.js  encounters, checkpoints, lock-on, hit-stop, shake, HUD, boss flow
  combat/PlayerCombat.js  player moves (MOVES table), dodge, parry, stamina, health; placeholder blade
  combat/enemies.js       skitterer, sentinel, caster, Glass Warden, projectiles
  combat/Boss.js          the Dune Leviathan
  combat/encounters.js    ENCOUNTERS + DIFFICULTY (all difficulty numbers)
  combat/vfx.js           sparks, ink splats, slash arcs, telegraph rings, shockwaves
  npc/Npc.js              camp townsfolk + dialogue scenes;  core/Save.js;  ui/Menus.js (pause)
  render/Environment.js   noon / memory / dusk / arena / storm presets with colour grade
  audio/AudioManager.js
public/models/            drop .glb characters here
scripts/shots.mjs         headless screenshots (WebGL via SwiftShader)
scripts/playtest.mjs      21 automated movement, story, save and combat checks
```

### Swapping in a rigged character
```js
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
const gltf = await new GLTFLoader().loadAsync('models/wren.glb');
player.setModel(gltf.scene, gltf.animations, {
  idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump', fall: 'Fall', land: 'Land',
}, { scale: 1, yOffset: 0 });       // feet at the root origin, facing +Z
player.onAnimState((next, prev) => {/* footstep sounds, VFX */});
player.onPose((pose) => {/* 'lying' / 'stand' -> play GetUp clip etc. */});
companion.setModel(mothGltf.scene);
```
`setModel` runs `inkify()` so imported materials get the toon ramp + hatching; walk/run clip speed is synced to
ground speed. Physics never touches the model, so any rig works.

## Debug URL params
`?play` skip title · `?pos=x,y,z` · `?cam=yaw,pitch,dist` · `?scene=opening|heightWall|gate&at=12` (jump into a cutscene) ·
`?touch` force touch UI · `?noscale` disable dynamic resolution · `?notriggers` · `?nocombat` ·
`?enc=skirmish|ruins|ambush|warden|leviathan` (start with earlier encounters cleared) · `?bosshp=0.05` · `?diff=easy|hard`.

## Tests
```bash
npm run build && npm run preview &   # then:
node scripts/playtest.mjs            # movement, ramps, falls, crates, triggers, skip, New Game, NPC talk, pause, save/continue, attack, dodge i-frames, parry, death->checkpoint, boss intro
node scripts/shots.mjs               # screenshots into shots/
```

## Known gaps
- Placeholder capsule, paper moth and primitive enemies. Combat anim states (`attack_light1..3`, `attack_heavy`,
  `attack_charged`, `dodge`, `block`, `charge`, `hurt`, `dead`) are sent through `player.onAnimState`, ready for real clips.
- The Leviathan's back can't be climbed: the lanterns are reachable from the ground when its body sags after a slam.
- Enemies follow the terrain without navmesh pathing (fights take place in open ground).
- Town interior is set dressing; audio is procedural placeholder.
