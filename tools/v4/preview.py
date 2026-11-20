# usage: blender -b file -P preview.py -- out.png [importpath]
import bpy, sys, os, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--')+1:]
out = argv[0]
if len(argv) > 1:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    p = argv[1]; ext = os.path.splitext(p)[1].lower()
    if ext == '.fbx': bpy.ops.import_scene.fbx(filepath=p)
    else: bpy.ops.import_scene.gltf(filepath=p)
sc = bpy.context.scene
mn = Vector((1e9,)*3); mx = Vector((-1e9,)*3)
dg = bpy.context.evaluated_depsgraph_get()
for o in sc.objects:
    if o.type != 'MESH' or o.hide_render: continue
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c); mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
ctr = (mn+mx)/2; size = (mx-mn).length
print('BBOX', tuple(round(v,3) for v in mn), tuple(round(v,3) for v in mx))
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co)
cam.type = 'ORTHO'; cam.ortho_scale = max(mx.x-mn.x, mx.z-mn.z, mx.y-mn.y) * 1.15
views = [('front', Vector((0,-1,0))), ('side', Vector((1,0,0))), ('top', Vector((0,0,1)))]
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
sc.render.resolution_x = sc.render.resolution_y = 512
sc.camera = co
base, ext = os.path.splitext(out)
for name, d in views:
    co.location = ctr + d * size * 2
    co.rotation_euler = (d * -1).to_track_quat('-Z', 'Y' if name != 'top' else 'Y').to_euler()
    if name=='top': co.rotation_euler = (0,0,0)
    sc.render.filepath = f"{base}_{name}.png"
    bpy.ops.render.render(write_still=True)
