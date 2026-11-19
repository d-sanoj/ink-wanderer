import bpy, sys, numpy as np, math
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
bpy.ops.wm.open_mainfile(filepath='/workspace/ua-x/out/worm_straight.blend')
body = bpy.data.objects['Body']; me = body.data
SCALE = 33.0 / 4.43; SP = 1.95 / SCALE; N = 16
# --- colours from the texture, remapped to a desert-rust palette by luminance
tex = load_np('/workspace/ua-x/tex/Worm_SSS_Color.png')
fc = face_tex_colors(body, tex); fc = smooth_faces(fc, body, 2)
l = fc @ np.array([0.3, 0.59, 0.11])
q = np.quantile(l, [0.3, 0.62, 0.85])
pal = [hexrgb(0x5b2f2c), hexrgb(0x8e4a3a), hexrgb(0xc7835a), hexrgb(0xecc996)]
cols = np.array([pal[int(np.searchsorted(q, x))] for x in l])
cent = np.array([p.center[:] for p in me.polygons])
mouth = (cent[:, 1] < 0.05) & (np.hypot(cent[:, 0], cent[:, 2] + 0.06) < 0.05)
cols[mouth] = hexrgb(0x9c3b4a)
set_face_colors(body, cols)
set_material(body, flat_material('worm'))
# --- weights: chain joints along +Y (head tip at 0), 5 mouth petals
V = np.array([v.co[:] for v in me.vertices]); s = V[:, 1]
joints = [0.0] + [(i + 1) * SP for i in range(N)]
names = ['head'] + ['seg%02d' % i for i in range(N)]
for nm in names: body.vertex_groups.new(name=nm)
for i, y in enumerate(s):
    j = int(np.searchsorted(joints, y)) - 1
    if j < 0: w = {0: 1.0}
    elif j >= len(joints) - 1: w = {len(joints) - 1: 1.0}
    else:
        u = (y - joints[j]) / (joints[j + 1] - joints[j]); u = u * u * (3 - 2 * u)
        w = {j: 1 - u, j + 1: u}
    for k, x in w.items():
        if x > 1e-3: body.vertex_groups[names[k]].add([i], x, 'REPLACE')
PC = np.array([0.0, -0.06])            # mouth centre in (x, z)
petal_r0 = 0.03; petal_len = 0.09
for k in range(5): body.vertex_groups.new(name='petal%d' % k)
ang = np.arctan2(V[:, 0] - PC[0], V[:, 2] - PC[1])
rad = np.hypot(V[:, 0] - PC[0], V[:, 2] - PC[1])
# find petal phase from the geometry: the petals are the 5 bulges of the lip; use a fixed start aligned to the top
for i in range(len(V)):
    if s[i] > petal_len or rad[i] < 0.012: continue
    k = int(((ang[i] + math.pi / 5) % (2 * math.pi)) / (2 * math.pi / 5)) % 5
    f = (1 - s[i] / petal_len) ** 1.2
    if f <= 0.02: continue
    for g in body.vertex_groups:
        if g.name in names:
            try:
                w0 = g.weight(i); g.add([i], w0 * (1 - f), 'REPLACE')
            except RuntimeError: pass
    body.vertex_groups['petal%d' % k].add([i], f, 'REPLACE')
# --- armature: chain bones point forward (-Y); petals hinge at the lip base, pointing forward
bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
ad = bpy.data.armatures.new('worm_rig'); arm = bpy.data.objects.new('worm_rig', ad); bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
eb = {}
for nm, y in zip(names, joints):
    e = ad.edit_bones.new(nm); e.head = (0, y, 0); e.tail = (0, y - 0.1, 0); eb[nm] = e
for k in range(5):
    a = -math.pi / 5 + k * 2 * math.pi / 5 + math.pi / 5   # sector centre angle
    x = PC[0] + math.sin(a) * petal_r0; z = PC[1] + math.cos(a) * petal_r0
    e = ad.edit_bones.new('petal%d' % k); e.head = (x, petal_len, z); e.tail = (x, 0.0, z); e.parent = eb['head']
bpy.ops.object.mode_set(mode='OBJECT')
body.parent = arm; md = body.modifiers.new('arm', 'ARMATURE'); md.object = arm
# final size: 33 m long. Bake scale into mesh + bones
arm.scale = (SCALE,) * 3; body.scale = (1, 1, 1)
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
decimate(body, 9000)
shade_smooth(body)
print('faces', len(me.polygons), 'dims', body.dimensions[:])
export('/workspace/ua-x/out/worm_raw.glb', [arm, body], anim=False)
