# Characters

Every character is an original design in the Moebius-like ink style. The approved concept sheets are in
`docs/concepts/` (v2 low-poly sheets; v1 detailed sheets kept for reference). Models are built in code with Blender 4.2
(`tools/blender/*.py`, run headless), exported to `public/models/*.glb`, loaded by `src/models/assets.js` and converted
to ink materials (toon ramp, outlines, hatching) by `inkify()`. Shapes are bevelled, subdivided and smooth-shaded so
they stay simple and readable without looking like blocks.

| Character | File | Concept | How it moves |
|---|---|---|---|
| **Wren** | `build_wren.py` → `wren.glb` | v2-01 | Skinned humanoid (24 joints). Baked clips: idle, idle_armed, walk, run, jump, fall, land, talk, attack_light1/2/3, attack_heavy, attack_charged, charge, block, dodge, hurt, dead. Leg IK is baked to FK. The scarf tail is spring-driven in code. |
| **Strut Blade** | `build_props.py` → `blade.glb` | v2-06 | Cream blade with a crimson edge, brass guard and ribbon. It sits in the back scabbard (`socket_back`) out of combat and moves to `socket_hand.R` while fighting. |
| **Moth** | `build_props.py` → `moth.glb` | v2-02 | Paper moth with a brass lens eye. The fore and hind wing pivots flap with a lag, and a clear glowing lantern hangs from a chain and swings. |
| **Pilgrims** (Hessa, Bram, Sefi, Oma, Tamsin) | `build_pilgrims.py` → `pilgrim_elder / merchant / courier / keeper / sage.glb` | v2-05 | Same skeleton as Wren. Clips: idle, talk (during dialogue), wave (as you approach), and walk/run. |
| **Skitterer** | `build_enemies.py` → `skitterer.glb` | v2-03b | Six-legged striped beetle. Leg pivots use a tripod gait, and the slit eye glows amber, then red on a telegraph. |
| **Ruin Sentinel** | `build_enemies.py` → `sentinel.glb` | v2-03 | Rounded sandstone blocks with a blue/gold kite tower shield on the left arm. Legs and arms are pivots. |
| **Dust-Caster** | `build_enemies.py` → `caster.glb` | v2-03 | Hovering purple robe, brass mask and scarf. The glowing orb floats centred above both raised hands. |
| **Glass Warden** | `build_enemies.py` → `warden.glb` | v2-04 | Sandstone body with a glass crystal helmet and crown spikes, a crimson sash, and a glass blade along the right forearm. |
| **Dune Leviathan** | `build_leviathan.py` → `leviathan_head.glb`, `leviathan_seg.glb` | v2-04b | The armoured head has **exactly three pairs of hooked mandibles** on hinges, a round mouth, gold eyes, a dark spike frill and a caged amber crown crystal. Each of the 16 body rings is a dusty-rose plated segment with a pale belly, scaled per ring. |

Concept vs model close-ups: `docs/shots/c-*.jpg` (regenerate with `scripts/compare.sh` while
`npx vite --port 5199` runs).

## Conventions
- Blender characters face −Y, which becomes +Z in three.js. Feet are at the origin. `.L` bones are on +X.
- glTF node names lose the `.`, so `socket_hand.R` becomes `socket_handR`.
- Clips are pushed to NLA tracks and exported with `export_animation_mode='NLA_TRACKS'`.
- Bones named `scarf*`, `socket*`, `tail*` or `fx*` are not baked into clips; code drives them.
- A material named `eye` is replaced at runtime by the enemy telegraph material. Emissive materials become unlit glow.
