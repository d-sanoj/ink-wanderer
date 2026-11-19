import bpy, sys, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
bpy.ops.import_scene.fbx(filepath='/workspace/inkgame-user-assets/warrior/warrior.fbx', ignore_leaf_bones=True)
src = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
B = {b.name: (src.matrix_world @ b.head_local, src.matrix_world @ b.tail_local) for b in src.data.bones}
# texture
img = None
for n in mesh.active_material.node_tree.nodes:
    if n.type == 'TEX_IMAGE' and n.image and 'normal' not in n.image.name and 'rough' not in n.image.name and 'metal' not in n.image.name: img = n.image
print('IMG', img.name, img.size, img.packed_file is not None)
img.scale(1024, 1024)
a = np.empty(1024 * 1024 * 4, np.float32); img.pixels.foreach_get(a); tex = a.reshape(1024, 1024, 4)[:, :, :3].copy()
# detach from the broken FBX bind: keep raw rest vertices in world space
for md in list(mesh.modifiers): mesh.modifiers.remove(md)
mw = mesh.matrix_world.copy(); mesh.parent = None; mesh.matrix_world = mw
apply_transforms([mesh])
decimate(mesh, 14000)
print('faces', len(mesh.data.polygons))
fc = face_tex_colors(mesh, tex)
fc = smooth_faces(fc, mesh, 1)
def pal(C):
    out = []
    for c in C:
        l = c.mean()
        c = 0.10 + c * 0.85                      # lift pure blacks so the ink line still reads
        if c.max() - c.min() < 0.06:              # neutral greys -> cool steel
            c = c * np.array([0.92, 0.96, 1.08])
        out.append(np.clip(c, 0, 1))
    return np.array(out)
cols, C, lab = quantize(fc, 6, pal)
print('PALETTE', [('#%02x%02x%02x' % tuple(int(x * 255) for x in c)) for c in C])
set_face_colors(mesh, cols)
set_material(mesh, flat_material('warrior'))
# joints from the source rig (Mixamo-style names)
H = lambda n: B[n][0]
J = {
 'hips': (H('Hips'), H('Spine')), 'spine': (H('Spine'), H('Spine1')), 'chest': (H('Spine1'), H('Neck')),
 'neck': (H('Neck'), H('Head')), 'head': (H('Head'), B['Head'][1] + (B['Head'][1] - H('Head')) * 0.9),
}
for s, S in (('.L', 'Left'), ('.R', 'Right')):
    J['shoulder' + s] = (H(S + 'Shoulder'), H(S + 'Arm'))
    J['upperarm' + s] = (H(S + 'Arm'), H(S + 'ForeArm'))
    J['forearm' + s] = (H(S + 'ForeArm'), H(S + 'Hand'))
    J['hand' + s] = (H(S + 'Hand'), B[S + 'Hand'][1])
    J['thigh' + s] = (H(S + 'UpLeg'), H(S + 'Leg'))
    J['shin' + s] = (H(S + 'Leg'), H(S + 'Foot'))
    J['foot' + s] = (H(S + 'Foot'), B[S + 'ToeBase'][1])
VG = {'Hips': 'hips', 'Spine': 'spine', 'Spine1': 'chest', 'Spine2': 'chest', 'Neck': 'neck', 'Head': 'head', 'Head_end': 'head'}
for s, S in (('.L', 'Left'), ('.R', 'Right')):
    VG.update({S + 'Shoulder': 'shoulder' + s, S + 'Arm': 'upperarm' + s, S + 'ForeArm': 'forearm' + s, S + 'Hand': 'hand' + s, S + 'Hand_end': 'hand' + s,
               S + 'UpLeg': 'thigh' + s, S + 'Leg': 'shin' + s, S + 'Foot': 'foot' + s, S + 'ToeBase': 'foot' + s, S + 'ToeBase_end': 'foot' + s})
print('weighted', merge_vgroups(mesh, VG))
bpy.data.objects.remove(src)
# normalise: feet on z=0, 1.8 m tall
mn, mx = bbox([mesh]); s = 1.8 / (mx.z - mn.z); off = Vector((-(mn.x + mx.x) / 2 * 0, -0.0, -mn.z))
M = Matrix.Scale(s, 4) @ Matrix.Translation(off)
mesh.data.transform(M)
J = {k: (M @ a, M @ b) for k, (a, b) in J.items()}
a0 = build_deform_armature('a0', J); bind(a0, [mesh])
repose(a0, which=('upperarm', 'forearm', 'thigh', 'shin'))
J2 = bake_pose_into_meshes(a0, [mesh]); bpy.data.objects.remove(a0)
arm = final_skeleton('warrior_rig', J2); bind(arm, [mesh]); shade_smooth(mesh)
animate_humanoid(arm, combat=True)
export('/workspace/ua-x/out/warrior_raw.glb', [arm, mesh], mode='NLA_TRACKS')
