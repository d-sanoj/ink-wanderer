# tools/v5 — simplified low-poly characters + props (Blender 4.2, headless)

Why: the v4 auto-rigged / retargeted meshes tore at the shoulders, elbows, hips and knees (multi-piece meshes,
noisy bone-heat weights, 4x sped-up clips, quantized keys). v5 rebuilds the tearing characters as simple,
continuous, stylized meshes using the source assets only as reference.

* `toon.py` — shared helpers: Skin-modifier body along the canonical humanoid skeleton (extra nodes around
  every joint), bone-heat weights -> smooth -> clean -> limit 4 -> normalize, rigid parts (head, hair, props),
  lathe/tube helpers for skirts, robes, blades; flat per-face colours ('Col' attribute, 'toon' material),
  emissive 'eye' / 'crystal' / 'flame' materials; canonical procedural clips at natural speed; export.
* `build_heroine.py` (~3.8k tris), `build_necro.py` (~5.1k), `build_warrior.py` (~3.4k), `build_golem.py` (~2.0k).
* `build_props.py` — CGTrader free props (Royalty Free, sources in `/workspace/inkgame-user-assets/props/`):
  import -> keep wanted objects -> upright/scale -> decimate to a tri budget -> flat cel colours -> one node
  per prop in `props.glb`.

```
B=/path/to/blender-4.2.3/blender
for c in heroine necro warrior golem; do $B -b -P tools/v5/build_$c.py -- /tmp/v5/${c}_raw.glb; done
$B -b -P tools/v5/build_props.py -- /tmp/v5/props_raw.glb /tmp/v5/props.png
npx gltfpack -i /tmp/v5/heroine_raw.glb -o public/models/heroine.glb -cc -kn -km -noq   # characters: no key quantization
npx gltfpack -i /tmp/v5/props_raw.glb   -o public/models/props.glb   -cc -kn -km
```
Verification shots: `node scripts/v5shots.mjs http://localhost:4173/ docs/shots/v5 [prefix]` (needs `?step`).
