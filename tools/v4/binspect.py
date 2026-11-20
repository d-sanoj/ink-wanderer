import bpy, sys, os
argv = sys.argv[sys.argv.index('--')+1:]
p = argv[0]
bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(p)[1].lower()
if ext == '.fbx': bpy.ops.import_scene.fbx(filepath=p, automatic_bone_orientation=False)
elif ext in ('.glb','.gltf'): bpy.ops.import_scene.gltf(filepath=p)
elif ext == '.blend': bpy.ops.wm.open_mainfile(filepath=p)
from mathutils import Vector
tot=0
for o in bpy.data.objects:
    info = f"{o.type:9s} {o.name!r} parent={o.parent.name if o.parent else None} dims={tuple(round(d,3) for d in o.dimensions)} scale={tuple(round(s,3) for s in o.scale)}"
    if o.type=='MESH':
        n=len(o.data.polygons); tot+=n
        info += f" polys={n} mats={[m.name if m else None for m in o.data.materials]} mods={[m.type for m in o.modifiers]} vgroups={len(o.vertex_groups)}"
    if o.type=='ARMATURE':
        info += f" bones={len(o.data.bones)} first={[b.name for b in o.data.bones][:12]}"
    print(info)
print('TOTAL polys', tot)
for a in bpy.data.actions: print('ACTION', a.name, a.frame_range[:], len(a.fcurves))
for m in bpy.data.materials:
    texs=[n.image.name for n in (m.node_tree.nodes if m.use_nodes and m.node_tree else []) if n.type=='TEX_IMAGE' and n.image]
    print('MAT', m.name, tuple(round(c,2) for c in m.diffuse_color), texs)
