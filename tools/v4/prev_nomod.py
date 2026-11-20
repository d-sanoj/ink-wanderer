import bpy, sys
argv = sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=argv[1], ignore_leaf_bones=True)
for o in bpy.data.objects:
    if o.type=='MESH':
        for m in o.modifiers: m.show_render=False; m.show_viewport=False
sys.argv = sys.argv[:sys.argv.index('--')+1] + [argv[0]]
exec(open('/workspace/ua-x/tools/preview.py').read())
