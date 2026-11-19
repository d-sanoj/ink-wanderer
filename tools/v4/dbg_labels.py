import bpy, sys, numpy as np, colorsys
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
names = argv[0].split(','); out = argv[1]
sc = bpy.context.scene
for o in sc.objects:
    if o.type == 'MESH' and o.name not in names: o.hide_render = True
for n in names:
    o = bpy.data.objects[n]; me = o.data
    G = [g.name for g in o.vertex_groups]
    lab = [max(v.groups, key=lambda g: g.weight).group if v.groups else -1 for v in me.vertices]
    if 'dbg' in me.color_attributes: me.color_attributes.remove(me.color_attributes['dbg'])
    ca = me.color_attributes.new('dbg', 'FLOAT_COLOR', 'POINT')
    for i, l in enumerate(lab):
        h = (l * 0.618) % 1; c = colorsys.hsv_to_rgb(h, 0.8, 1.0) if l >= 0 else (0, 0, 0)
        ca.data[i].color = (*c, 1)
    me.color_attributes.active_color = ca
    for md in o.modifiers: md.show_render = md.show_viewport = False
sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'FLAT'; sc.display.shading.color_type = 'VERTEX'
sc.render.resolution_x = 700; sc.render.resolution_y = 700
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
cam.type = 'ORTHO'; cam.ortho_scale = 2.0
ims = []
for i, d in enumerate([Vector((0, -1, 0)), Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((-1, 0, 0))]):
    co.location = Vector((0.1, 0, 2.3)) + d * 5; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'/tmp/dbg{i}.png'; bpy.ops.render.render(write_still=True)
import subprocess; subprocess.run(['python3','-c',"from PIL import Image;import sys;W=Image.new('RGB',(2800,700));[W.paste(Image.open(f'/tmp/dbg{i}.png').convert('RGB'),(i*700,0)) for i in range(4)];W.save(sys.argv[1])", out])
