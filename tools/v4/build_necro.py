import bpy, sys, glob, os, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
D = '/workspace/ua-x/necro/'
bpy.ops.import_scene.fbx(filepath=D + 'FBX+MB+BASE+MESH/FBX+MB BASE MESH/base mesh.fbx', ignore_leaf_bones=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
base_objs = set(bpy.data.objects)
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
names = {'idle1': 'idle', 'idle2': 'idle2', 'walk': 'walk', 'atack1': 'attack1', 'atack2': 'attack2', 'spellcast1': 'cast', 'roar': 'roar',
         'getgit': 'hurt', 'death': 'dead', 'jump': 'jump', 'wound': 'wound'}
for f in sorted(glob.glob(D + 'animation+pack/Animation FBX/*.fbx')):
    key = os.path.basename(f).split('@')[1][:-4]
    before = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=f, ignore_leaf_bones=False)
    new = [a for a in bpy.data.actions if a not in before]
    for a in new:
        if a.name.startswith('Necromancer_Reference') and '|' in a.name and a.name.split('|')[0].startswith('Necromancer_Reference'): a.name = names[key]; a.use_fake_user = True
        else: bpy.data.actions.remove(a)
    for o in list(bpy.data.objects):
        if o not in base_objs: bpy.data.objects.remove(o)
print('ACTIONS', [(a.name, a.frame_range[:]) for a in bpy.data.actions])
for o in list(bpy.data.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
# design palette by piece: robes deep violet, cloth trims ash, bones ivory, metal steel, scythe blade pale steel w/ violet glow edge
info = []
for m in meshes:
    d = m.dimensions; vol = d.x * d.y * d.z; info.append((m.name, round(vol, 4), [round(x, 2) for x in d], m.active_material.name if m.active_material else ''))
info.sort(key=lambda r: -r[1])

cols_by = {}
for name, vol, d, mat in info:
    mx = max(d); mn_ = min(d)
    if mat.endswith('Weapon'): c = None
    elif max(d) > 1.8: c = 0x3d2b55                 # long robe
    elif vol > 0.3: c = 0x2a2236                    # cloak / torso layers
    elif mx > 0.6 and mn_ < 0.12: c = 0x707684      # chains
    elif vol > 0.01: c = 0xe3d8bf                   # skulls / big bones
    elif vol > 0.003: c = 0x8a6a4a                  # straps / leather
    else: c = 0xd8c48a                              # small trinkets: tarnished gold
    cols_by[name] = c
for m in meshes:
    me = m.data; n = len(me.polygons)
    c = cols_by[m.name]
    if c is None:
        cent = np.array([p.center[:] for p in me.polygons])
        # scythe: dark haft, pale blade (blade = faces far from the haft line, i.e. the wide part at the top)
        z = cent[:, 2]; top = z > np.percentile(z, 70)
        cols = np.where(top[:, None], hexrgb(0xc9d2e0), hexrgb(0x3a2c2a))
    else: cols = np.tile(hexrgb(c), (n, 1))
    set_face_colors(m, cols)
body = join(meshes, 'necromancer')
set_material(body, flat_material('necro'))
print('faces', len(body.data.polygons))
decimate(body, 14000)
print('faces after', len(body.data.polygons))
shade_smooth(body)
arm.animation_data_create(); arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(t)
for a in bpy.data.actions:
    t = arm.animation_data.nla_tracks.new(); t.name = a.name; t.strips.new(a.name, int(a.frame_range[0]), a); t.mute = True
export('/workspace/ua-x/out/necro_raw.glb', [arm, body], mode='NLA_TRACKS')
