import bpy, sys, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
bpy.ops.import_scene.fbx(filepath='/workspace/ua-x/spider/fbx/Spider.fbx', ignore_leaf_bones=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in list(bpy.data.objects):
    if o.type in ('LIGHT', 'CAMERA') or o.name in ('Box', 'Spider_Fur'): 
        if o.name == 'Box':
            mw = arm.matrix_world.copy(); arm.parent = None; arm.matrix_world = mw
        bpy.data.objects.remove(o)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for m in meshes:
    me = m.data
    cent = np.array([p.center[:] for p in me.polygons]); nrm = np.array([p.normal[:] for p in me.polygons])
    if m.name == 'Spider':
        tex = load_np('/workspace/ua-x/tex/Spinnen_Bein_tex_COLOR_.png')
        fc = face_tex_colors(m, tex); l = fc.mean(1)
        # sand spider: ochre carapace, dark banding where the source texture is dark, pale belly
        cols = np.where((l < np.percentile(l, 40))[:, None], hexrgb(0x5a3a2a), hexrgb(0xc98a4b))
        cols[nrm[:, 2] < -0.5] = hexrgb(0xe8c08a)
        set_face_colors(m, cols); set_material(m, flat_material('spider'))
    elif m.name == 'Spider_Eyes':
        set_face_colors(m, np.tile(hexrgb(0xf2a83a), (len(me.polygons), 1))); set_material(m, flat_material('eye', emissive=0xf2a83a))
    else:
        set_face_colors(m, np.tile(hexrgb(0xf3e6c8), (len(me.polygons), 1))); set_material(m, flat_material('fang'))
    shade_smooth(m)
names = {'Attack': 'attack', 'die': 'dead', 'die 2': 'dead2', 'fall': 'fall', 'Jump': 'jump', 'normal': 'rest', 'run_ani_vor': 'run', 'walk_ani_vor': 'walk',
         'warte_pose': 'idle', 'run_left': 'run_left', 'run_right': 'run_right', 'walk_ani_back': 'walk_back'}
for a in list(bpy.data.actions):
    key = a.name.split('|')[-1]
    if key in names: a.name = names[key]; a.use_fake_user = True
    else: bpy.data.actions.remove(a)
arm.animation_data_create(); arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(t)
for a in bpy.data.actions:
    t = arm.animation_data.nla_tracks.new(); t.name = a.name; t.strips.new(a.name, int(a.frame_range[0]), a); t.mute = True
print([a.name for a in bpy.data.actions], arm.matrix_world.to_scale())
export('/workspace/ua-x/out/spider_raw.glb', [arm] + meshes, mode='NLA_TRACKS')
