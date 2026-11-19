# blender -b -P animshot.py -- in.glb out.png "idle,walk,attack_light1:0.5,..." [view]
import bpy, sys, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
src, out, acts = argv[0], argv[1], argv[2].split(',')
view = argv[3] if len(argv) > 3 else 'q'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
arm = next((o for o in sc.objects if o.type == 'ARMATURE'), None)
meshes = [o for o in sc.objects if o.type == 'MESH']
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'VERTEX'
import os; R = int(os.environ.get("RES", 384)); sc.render.resolution_x = R; sc.render.resolution_y = R
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
def bb():
    dg = bpy.context.evaluated_depsgraph_get(); mn = Vector((1e9,) * 3); mx = -mn
    for o in meshes:
        e = o.evaluated_get(dg)
        for c in e.bound_box:
            w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx
files = []
for i, a in enumerate(acts):
    name, _, frac = a.partition(':'); frac = float(frac or 0.3)
    an = next((x.name for x in bpy.data.actions if x.name == name or (arm and x.name == name + '_' + arm.name) or x.name.endswith('|' + name)), None)
    if arm and an:
        name = an
        act = bpy.data.actions[name]
        arm.animation_data_create(); arm.animation_data.action = act
        for t in arm.animation_data.nla_tracks: t.mute = True
        f0, f1 = act.frame_range; sc.frame_set(int(f0 + (f1 - f0) * frac))
    elif arm and name != 'rest':
        print('NO ACTION', name, [x.name for x in bpy.data.actions][:30])
    mn, mx = bb(); ctr = (mn + mx) / 2; size = max((mx - mn).x, (mx - mn).y, (mx - mn).z)
    cam.type = 'ORTHO'; cam.ortho_scale = size * 1.15
    d = {'q': Vector((0.7, -1, 0.35)), 'f': Vector((0, -1, 0.05)), 's': Vector((1, 0, 0.05)), 'b': Vector((0, 1, 0.1))}[view].normalized()
    co.location = ctr + d * size * 3; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    p = f'/tmp/as_{i}.png'; sc.render.filepath = p; bpy.ops.render.render(write_still=True); files.append((p, a))
import subprocess, json
open('/tmp/as_list.json', 'w').write(json.dumps([[p, a] for p, a in files]))
print('ACTIONS', [x.name for x in bpy.data.actions])
