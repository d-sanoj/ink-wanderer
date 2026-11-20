import bpy, sys
argv = sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
p=argv[0]
if p.endswith('.fbx'): bpy.ops.import_scene.fbx(filepath=p)
else: bpy.ops.import_scene.gltf(filepath=p)
for o in bpy.data.objects:
    if o.type=='ARMATURE':
        print('ARM', o.name, o.matrix_world.to_scale())
        for b in o.data.bones:
            h=o.matrix_world@b.head_local; t=o.matrix_world@b.tail_local
            print(f"  {b.name:32s} par={b.parent.name if b.parent else '-':28s} h=({h.x:.3f},{h.y:.3f},{h.z:.3f}) t=({t.x:.3f},{t.y:.3f},{t.z:.3f}) def={b.use_deform}")
