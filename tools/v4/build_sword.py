import bpy, sys, numpy as np, math
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/workspace/inkgame-user-assets/sword/dragon-spirit-sword.glb')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
s = join(meshes, 'sword') if len(meshes) > 1 else meshes[0]
s.parent = None
apply_transforms([s])
me = s.data
co = np.array([v.co[:] for v in me.vertices])
print('bbox', co.min(0), co.max(0))
# guard = widest slice; handle is on the short side of it
zs = np.linspace(co[:, 2].min(), co[:, 2].max(), 120)
w = [np.ptp(co[(co[:, 2] >= a) & (co[:, 2] < b), 0]) if ((co[:, 2] >= a) & (co[:, 2] < b)).sum() > 3 else 0 for a, b in zip(zs[:-1], zs[1:])]
gi = int(np.argmax(w)); gz = (zs[gi] + zs[gi + 1]) / 2
zmin, zmax = co[:, 2].min(), co[:, 2].max()
handle_up = (zmax - gz) < (gz - zmin)
pommel = zmax if handle_up else zmin
grip = gz + (pommel - gz) * 0.35
print('guard z', gz, 'handle_up', handle_up, 'grip', grip)
mats = [m.name for m in me.materials]
print('mats', mats)
pal = {'Blue Edge Glow': 0x7fe7ff, 'Scratched Metal': 0xc9d3df, 'Scratched Metal.001': 0xaab6c6, 'Oil Slick Metal': 0x5f6f8f,
       'Brushed  Dark Metal': 0x2e3440, 'Pointiness Metal': 0xdfe6ee, 'Material.009': 0x23252b, 'Cloth nubuc perfored diamond': 0x4a2f2a,
       'Cycles Red & Silver Smart Material': 0xb0303c}
mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', mi)
glow_idx = mats.index('Blue Edge Glow') if 'Blue Edge Glow' in mats else -1
cols = np.array([hexrgb(pal.get(mats[i], 0x9aa4b2)) for i in mi])
decimate_target = 10000
# colour first (per face), then decimate (corner colours survive collapse)
set_face_colors(s, cols)
glow = mi == glow_idx
me.materials.clear(); me.materials.append(flat_material('sword')); me.materials.append(flat_material('glow', emissive=0x7fe7ff))
me.polygons.foreach_set('material_index', glow.astype(np.int32))
decimate(s, decimate_target)
print('faces', len(me.polygons))
# grip at origin, blade along +Z (glTF +Y), length 1.15 m
L = zmax - zmin
M = Matrix.Scale(1.15 / L, 4) @ (Matrix.Rotation(math.pi, 4, 'X') if handle_up else Matrix()) @ Matrix.Translation(Vector((-(co[:, 0].min() + co[:, 0].max()) / 2, -(co[:, 1].min() + co[:, 1].max()) / 2, -grip)))
me.transform(M)
co = np.array([v.co[:] for v in me.vertices]); print('final bbox', co.min(0), co.max(0))
shade_smooth(s)
export('/workspace/ua-x/out/sword_raw.glb', [s], anim=False)
