# v4 asset conversion (Blender 4.2, headless)

Scripts that turned the user-supplied assets into the meshopt GLBs in `public/models/`.
`conv.py` holds the shared helpers (flat per-face colours from textures, k-means palettes,
decimation, canonical humanoid skeleton re-posing, geodesic auto-weights, export).

| GLB | source | script | rig / animation |
| --- | --- | --- | --- |
| heroine.glb | Asian Female (unrigged .blend) | build_girl.py | **auto-rigged** (geodesic weights) + 18 procedural clips from `tools/blender/anims.py` |
| sword.glb | dragon-spirit-sword.glb | build_sword.py | static, grip at origin, blade +Y |
| warrior.glb | warrior.fbx | build_warrior.py | source skin weights merged to canonical bones, procedural clips |
| golem.glb | SK_GolemHumanoid.fbx | build_golem.py | source weights merged, procedural clips |
| creep.glb | Creep.fbx + rig.blend | build_creature.py | source rig + source clips |
| spider.glb | spider.rar (fbx) | build_spider.py | source rig + source clips |
| necro.glb | FBX-MB-BASE-MESH + animation-pack | build_necro.py | source rig + source clips |
| worm.glb | FreeWormRigged.zip (Maya .mb only) | mbparse.py, mbmesh.py, worm_import.py, build_worm.py, build_worm2.py | custom .mb parser, straightened, new 17-bone chain + 5 mouth petals, driven in code |

Pack: `npx gltfpack -i x_raw.glb -o x.glb -cc -kn -km` (`-noq` for the worm).
