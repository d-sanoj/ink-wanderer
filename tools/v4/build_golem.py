import bpy, sys, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
bpy.ops.import_scene.fbx(filepath='/workspace/inkgame-user-assets/golem/SK_GolemHumanoid.fbx', ignore_leaf_bones=False)
src = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
B = {b.name: (src.matrix_world @ b.head_local, src.matrix_world @ b.tail_local) for b in src.data.bones}
for md in list(mesh.modifiers): mesh.modifiers.remove(md)
mw = mesh.matrix_world.copy(); mesh.parent = None; mesh.matrix_world = mw
apply_transforms([mesh])
H = lambda n: B[n][0]; T = lambda n: B[n][1]
J = {'hips': (H('root.x'), H('spine_01.x')), 'spine': (H('spine_01.x'), H('spine_02.x')), 'chest': (H('spine_02.x'), H('neck.x')),
     'neck': (H('neck.x'), H('head.x')), 'head': (H('head.x'), H('head.x') + Vector((0, 0, 0.2)))}
for s, x in (('.L', '.l'), ('.R', '.r')):
    J['shoulder' + s] = (H('shoulder' + x), H('arm_stretch' + x))
    J['upperarm' + s] = (H('arm_stretch' + x), H('forearm_stretch' + x))
    J['forearm' + s] = (H('forearm_stretch' + x), H('hand' + x))
    J['hand' + s] = (H('hand' + x), H('c_middle3' + x))
    J['thigh' + s] = (H('thigh_stretch' + x), H('leg_stretch' + x))
    J['shin' + s] = (H('leg_stretch' + x), H('foot' + x))
    J['foot' + s] = (H('foot' + x), T('toes_01' + x))
VG = {'root.x': 'hips', 'spine_01.x': 'spine', 'spine_02.x': 'chest', 'spine_03.x': 'chest', 'neck.x': 'neck', 'head.x': 'head'}
for s, x in (('.L', '.l'), ('.R', '.r')):
    VG.update({'shoulder' + x: 'shoulder' + s, 'arm_stretch' + x: 'upperarm' + s, 'arm_twist' + x: 'upperarm' + s,
               'forearm_stretch' + x: 'forearm' + s, 'forearm_twist' + x: 'forearm' + s, 'hand' + x: 'hand' + s,
               'thigh_stretch' + x: 'thigh' + s, 'thigh_twist' + x: 'thigh' + s, 'leg_stretch' + x: 'shin' + s, 'leg_twist' + x: 'shin' + s,
               'foot' + x: 'foot' + s, 'toes_01' + x: 'foot' + s})
    for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
        for k in (1, 2, 3): VG['c_%s%d%s' % (f, k, x)] = 'hand' + s
print('weighted', merge_vgroups(mesh, VG))
bpy.data.objects.remove(src)
# ---- design: dark basalt body, glowing blue crystal spikes, glowing eye slit
me = mesh.data
co = np.array([v.co[:] for v in me.vertices])
segs = {b: (np.array(J[b][0][:]), np.array(J[b][1][:])) for b in CANON}
def segd(p, a, b):
    ab = b - a; u = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-9), 0, 1); return np.linalg.norm(p - (a + np.outer(u, ab)), axis=1)
D = np.stack([segd(co, *segs[b]) for b in CANON], 1); nb = D.argmin(1); dist = D.min(1)
crystal_v = np.zeros(len(co), bool)
for i, b in enumerate(CANON):
    m = nb == i
    if m.sum() < 10 or not any(k in b for k in ('upperarm', 'forearm', 'shoulder', 'chest', 'shin', 'thigh')): continue
    med = np.median(dist[m]); crystal_v |= m & (dist > med * 1.55)
ls, lt = face_arrays(me)
fv = [list(p.vertices) for p in me.polygons]
fcry = np.array([crystal_v[f].mean() > 0.6 for f in fv])
cent = np.array([p.center[:] for p in me.polygons]); nrm = np.array([p.normal[:] for p in me.polygons])
hz = J['head'][0].z
eye = (cent[:, 2] > hz + 0.045) & (cent[:, 2] < hz + 0.085) & (nrm[:, 1] < -0.6) & (np.abs(cent[:, 0]) < 0.07)
rng = np.random.default_rng(3)
# two stone tones in big patches (low-frequency noise from position) + darker joints
def noise(p):
    return np.sin(p[:, 0] * 23 + 1.3) * np.sin(p[:, 1] * 19 + 0.7) * np.sin(p[:, 2] * 17 + 2.1)
n = noise(cent)
base = np.where(n[:, None] > 0.15, hexrgb(0x4a5263), hexrgb(0x3a404e))
cols = base.copy()
cols[fcry] = hexrgb(0x6fe3ff)
cols[eye] = hexrgb(0x9ff3ff)
print('crystal faces', fcry.sum(), 'eye faces', eye.sum(), 'of', len(cols))
set_face_colors(mesh, cols)
stone = flat_material('golem_stone'); glow = flat_material('glow', emissive=0x6fe3ff); eyem = flat_material('eye', emissive=0x9ff3ff)
me.materials.clear(); me.materials.append(stone); me.materials.append(glow); me.materials.append(eyem)
mi = np.where(eye, 2, np.where(fcry, 1, 0)).astype(np.int32)
me.polygons.foreach_set('material_index', mi)
mn, mx = bbox([mesh]); s = 1.8 / (mx.z - mn.z)
M = Matrix.Scale(s, 4) @ Matrix.Translation(Vector((0, 0, -mn.z)))
mesh.data.transform(M); J = {k: (M @ a, M @ b) for k, (a, b) in J.items()}
a0 = build_deform_armature('a0', J); bind(a0, [mesh])
repose(a0, which=('upperarm', 'forearm', 'hand', 'thigh', 'shin'))
J2 = bake_pose_into_meshes(a0, [mesh]); bpy.data.objects.remove(a0)
arm = final_skeleton('golem_rig', J2); bind(arm, [mesh]); shade_smooth(mesh)
animate_humanoid(arm, combat=True)
export('/workspace/ua-x/out/golem_raw.glb', [arm, mesh], mode='NLA_TRACKS')
