import bpy, sys, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
bpy.ops.import_scene.fbx(filepath='/workspace/inkgame-user-assets/creature/Creep.fbx', ignore_leaf_bones=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
decimate(mesh, 5200)
print('faces', len(mesh.data.polygons), 'scale', arm.scale[:], mesh.dimensions[:])
me = mesh.data
cent = np.array([p.center[:] for p in me.polygons]); nrm = np.array([p.normal[:] for p in me.polygons])
# which bone dominates each face -> claws / jaw
vg = {g.index: g.name for g in mesh.vertex_groups}
vb = []
for v in me.vertices:
    g = max(v.groups, key=lambda g: g.weight, default=None); vb.append(vg[g.group] if g else '')
fb = [vb[p.vertices[0]] for p in me.polygons]
claw = np.array([b.startswith(('Fing', 'Find', 'Toe')) for b in fb])
jaw = np.array([b.startswith(('Jaw', 'Tongue')) for b in fb])
up = nrm[:, 2]
cols = np.where((up > 0.35)[:, None], hexrgb(0x5d5560), hexrgb(0x8d8590))   # dark hide on top, ashen underside
cols[claw] = hexrgb(0x2a2228)
cols[jaw] = hexrgb(0xb04a4f)
set_face_colors(mesh, cols); set_material(mesh, flat_material('creep'))
shade_smooth(mesh)
names = {'Idle1_Action': 'idle', 'Idle2_Action': 'idle2', 'Walk1_Action': 'walk', 'Walk2_Action': 'run', 'Punch_Action': 'attack', 'Bite_Action': 'bite',
         'Roar_Action': 'roar', 'Damage_Action': 'hurt', 'Death_Action': 'dead', 'JumpIn_Action': 'jump_in', 'JumpOut_Action': 'jump_out',
         'Crouch_Action': 'crouch', 'Sniff_Action': 'sniff'}
for a in list(bpy.data.actions):
    key = a.name.split('|')[-1]
    if key in names: a.name = names[key]; a.use_fake_user = True
    else: bpy.data.actions.remove(a)
print([a.name for a in bpy.data.actions])
arm.animation_data_create(); arm.animation_data.action = None
for a in bpy.data.actions:
    t = arm.animation_data.nla_tracks.new(); t.name = a.name; t.strips.new(a.name, int(a.frame_range[0]), a); t.mute = True
export('/workspace/ua-x/out/creep_raw.glb', [arm, mesh], mode='NLA_TRACKS')
