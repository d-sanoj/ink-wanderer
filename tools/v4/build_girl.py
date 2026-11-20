import bpy, sys, numpy as np, math
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
STAGE = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'all'
bpy.ops.wm.open_mainfile(filepath='/workspace/ua-x/girl/Asian Female/Beautiful Asian girl 4.0.blend')
bpy.context.scene.render.fps = 30
for n in ('teeth_lower', 'teeth_upper', 'tongue', 'eyelashes', ' bra', 'underwear'):
    o = bpy.data.objects.get(n)
    if o: bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type not in ('MESH',): bpy.data.objects.remove(o)
P = {o.name: o for o in bpy.data.objects}
print('parts', list(P))
for o in P.values():
    for md in list(o.modifiers): o.modifiers.remove(md)
    o.hide_viewport = False; o.hide_render = False; o.hide_set(False)
apply_transforms(list(P.values()))
TEX = '/workspace/ua-x/tex/'
def V3(*a): return Vector(a)
J = {
 'hips': (V3(-0.015, 0.0, 1.80), V3(-0.02, 0.0, 2.00)),
 'spine': (V3(-0.02, 0.0, 2.00), V3(-0.03, -0.01, 2.26)),
 'chest': (V3(-0.03, -0.01, 2.26), V3(0.0, 0.02, 2.66)),
 'neck': (V3(0.0, 0.02, 2.70), V3(0.01, 0.02, 2.88)),
 'head': (V3(0.01, 0.02, 2.88), V3(0.01, 0.0, 3.26)),
 'shoulder.L': (V3(0.05, 0.03, 2.64), V3(0.24, 0.02, 2.67)),
 'upperarm.L': (V3(0.24, 0.02, 2.67), V3(0.48, -0.40, 2.56)),
 'forearm.L': (V3(0.48, -0.40, 2.56), V3(0.70, -0.73, 2.54)),
 'hand.L': (V3(0.70, -0.73, 2.54), V3(0.75, -0.88, 2.58)),
 'shoulder.R': (V3(-0.06, 0.04, 2.64), V3(-0.19, 0.06, 2.66)),
 'upperarm.R': (V3(-0.19, 0.06, 2.66), V3(-0.21, 0.49, 2.42)),
 'forearm.R': (V3(-0.21, 0.49, 2.42), V3(-0.24, 0.25, 1.99)),
 'hand.R': (V3(-0.24, 0.25, 1.99), V3(-0.26, 0.15, 1.83)),
 'thigh.L': (V3(0.11, -0.03, 1.76), V3(0.09, -0.07, 1.03)),
 'shin.L': (V3(0.09, -0.07, 1.03), V3(-0.02, -0.05, 0.19)),
 'foot.L': (V3(-0.02, -0.05, 0.19), V3(-0.07, -0.20, 0.03)),
 'thigh.R': (V3(-0.11, 0.03, 1.76), V3(0.065, 0.27, 1.05)),
 'shin.R': (V3(0.065, 0.27, 1.05), V3(0.235, 0.35, 0.39)),
 'foot.R': (V3(0.235, 0.35, 0.39), V3(0.245, 0.20, 0.03)),
}
body = P['body']
BV = np.array([v.co[:] for v in body.data.vertices])
def refine(p, d, r=0.14, t=0.025):
    p = np.array(p[:]); d = np.array(d[:]); d /= np.linalg.norm(d)
    rel = BV - p; ax = rel @ d; m = (np.abs(ax) < t) & (np.linalg.norm(rel - np.outer(ax, d), axis=1) < r)
    return Vector(BV[m].mean(0)) if m.sum() > 8 else Vector(p)
for limb in (('upperarm', 'forearm', 'hand'), ('thigh', 'shin', 'foot')):
    for s in ('.L', '.R'):
        a, b, c = [x + s for x in limb]
        knee = refine(J[a][1], J[a][1] - J[a][0], r=0.13 if 'arm' in a else 0.16)
        ank = refine(J[b][1], J[b][1] - J[b][0], r=0.1 if 'arm' in a else 0.12)
        print('refine', a, tuple(round(x, 3) for x in J[a][1]), '->', tuple(round(x, 3) for x in knee), b, tuple(round(x, 3) for x in J[b][1]), '->', tuple(round(x, 3) for x in ank))
        J[a] = (J[a][0], knee); J[b] = (knee, ank); J[c] = (ank, J[c][1])
hair = P['hair1']
activate(hair)
m = hair.modifiers.new('rm', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = 0.014; m.use_smooth_shade = True
bpy.ops.object.modifier_apply(modifier='rm')
m = hair.modifiers.new('sm', 'SMOOTH'); m.factor = 0.8; m.iterations = 6; bpy.ops.object.modifier_apply(modifier='sm')
import bmesh as _b0
bm = _b0.new(); bm.from_mesh(hair.data); bm.verts.ensure_lookup_table()
seen = set(); comps = []
for v in bm.verts:
    if v.index in seen: continue
    st = [v]; comp = []; seen.add(v.index)
    while st:
        x = st.pop(); comp.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); st.append(y)
    comps.append(comp)
big = max(len(c) for c in comps)
_b0.ops.delete(bm, geom=[v for c in comps if len(c) < 0.05 * big for v in c], context='VERTS'); bm.to_mesh(hair.data); bm.free()
print('hair after remesh', len(hair.data.polygons), 'components', len(comps))
decimate(hair, 2600)
vg = body.vertex_groups.new(name='keep')
vg.add([i for i, v in enumerate(BV) if v[2] <= 2.84], 0.55, 'REPLACE'); vg.add([i for i, v in enumerate(BV) if v[2] > 2.84], 1.0, 'REPLACE')
targets = {'body': 7000, 'shirt': 1800, 'short': 900, 'L_sock': 600, 'R_sock': 600, 'boot': 1600, 'L_eyes': 160, 'R_eyes': 160}
for n, t in targets.items():
    o = P[n]
    decimate(o, t)
    print('dec', n, len(o.data.polygons))
# hide skin that clothing covers (prevents poke-through after re-posing / animation)
from mathutils.bvhtree import BVHTree
import bmesh as _bm
def cull_covered(body, cloth, maxd):
    trees = []
    for o, d in cloth:
        bm = _bm.new(); bm.from_mesh(o.data); trees.append((BVHTree.FromBMesh(bm), d)); bm.free()
    bm = _bm.new(); bm.from_mesh(body.data); bm.faces.ensure_lookup_table()
    kill = []
    for f in bm.faces:
        c = f.calc_center_median(); n = f.normal
        for t, d in trees:
            hit = t.ray_cast(c + n * 0.002, n, d)
            nr = t.find_nearest(c, 0.03)
            if hit[0] is not None or (nr[0] is not None and d <= 0.045):
                kill.append(f); break
    _bm.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(body.data); bm.free()
    return len(kill)
LR = {'upperarm': 0.1, 'forearm': 0.07, 'hand': 0.06, 'thigh': 0.16, 'shin': 0.1, 'foot': 0.12}
body.vertex_groups.remove(body.vertex_groups['keep'])
print('geo body', geodesic_weights(body, J, ratio=0.6, smooth=10, limb_r=LR, pad=0.02))
ALLOW = {'shirt': [b for b in CANON if b.split('.')[0] not in ('hand', 'thigh', 'shin', 'foot', 'head')],
         'short': ['hips', 'spine', 'thigh.L', 'thigh.R'],
         'L_sock': ['thigh.L', 'shin.L', 'foot.L'], 'R_sock': ['thigh.R', 'shin.R', 'foot.R'],
         'boot': ['shin.L', 'foot.L', 'shin.R', 'foot.R']}
for n in ('shirt', 'short', 'L_sock', 'R_sock', 'boot'):
    print('geo', n, geodesic_weights(P[n], J, bones=ALLOW[n], ratio=0.6, smooth=10, limb_r=LR, pad=0.05 if n == 'shirt' else 0.02))
    for b in CANON:
        if b not in ALLOW[n]: P[n].vertex_groups.new(name=b)
# loose clothes: copy weights from the nearest body vertex facing the same way (clean sleeves / hem), keep geodesic otherwise
from mathutils.kdtree import KDTree
def chain(b):
    c = [b]
    while PARENT.get(c[-1]): c.append(PARENT[c[-1]])
    return c
def hops(a, b):
    ca, cb = chain(a), chain(b)
    for i, x in enumerate(ca):
        if x in cb: return i + cb.index(x)
    return 99
BW = body.data; bnames = [g.name for g in body.vertex_groups]
kd = KDTree(len(BW.vertices))
for v in BW.vertices: kd.insert(v.co, v.index)
kd.balance()
bw = [{bnames[g.group]: g.weight for g in v.groups} for v in BW.vertices]
for n in ('shirt', 'short'):
    o = P[n]; cnt = 0; acc = {}
    onames = [g.name for g in o.vertex_groups]
    for v in o.data.vertices:
        glab = onames[max(v.groups, key=lambda g: g.weight).group] if v.groups else 'hips'
        for co, bi, d in kd.find_n(v.co, 8):
            if d > 0.16: break
            if not bw[bi]: continue
            tl = max(bw[bi], key=bw[bi].get)
            if hops(tl, glab) > 2 or tl not in ALLOW[n]: continue
            if BW.vertices[bi].normal.dot(v.normal) > 0.4:
                acc[v.index] = bw[bi]; cnt += 1; break
    for vi, w in acc.items():
        w = {k: x for k, x in w.items() if k in ALLOW[n]}; t = sum(w.values())
        if t <= 0: continue
        for g in o.vertex_groups: g.remove([vi])
        for k, x in w.items(): o.vertex_groups[k].add([vi], x / t, 'REPLACE')
    print('transfer', n, cnt, len(o.data.vertices))
print('culled', cull_covered(body, [(P['shirt'], 0.10), (P['short'], 0.06), (P['L_sock'], 0.04), (P['R_sock'], 0.04), (P['boot'], 0.06)], 0))
def tex_cols(o, f, k, pal=None):
    tex = load_np(TEX + f); fc = face_tex_colors(o, tex); fc = smooth_faces(fc, o, 1)
    C, lab = kmeans(fc, k)
    if pal: C = pal(C)
    return C[lab], C
def lift(C, sat=1.15, lo=0.08):
    l = C.mean(1, keepdims=True); C = l + (C - l) * sat
    return np.clip(lo + C * (1 - lo), 0, 1)
tex = load_np(TEX + 'body_basecolor.png'); fc = face_tex_colors(body, tex); fc = smooth_faces(fc, body, 1)
C, lab = kmeans(fc, 4); print('skin', C)
lum = C @ np.array([0.3, 0.59, 0.11]); red = (C[:, 0] - C[:, 1]) / np.maximum(C[:, 0], 1e-3)
SKIN = np.array([0.95, 0.76, 0.63]); SKIN2 = np.array([0.88, 0.64, 0.54]); LIPS = np.array([0.80, 0.40, 0.42])
fz = np.array([p.center.z for p in body.data.polygons])
cmap = []
for k in range(4):
    if lum[k] >= np.sort(lum)[-2]: cmap.append(SKIN)
    elif red[k] > 0.45: cmap.append(LIPS)
    else: cmap.append(SKIN2)
cols = np.array([cmap[l] if fz[i] > 2.86 else SKIN for i, l in enumerate(lab)])
set_face_colors(body, cols)
cols, C = tex_cols(P['shirt'], 'shirt_basecolor.png', 2, lambda C: lift(C, 1.25)); set_face_colors(P['shirt'], cols); print('shirt', C)
cols, C = tex_cols(P['short'], 'shirt_basecolor.png', 2, lambda C: lift(C, 1.2)); set_face_colors(P['short'], cols); print('short', C)
for n in ('L_sock', 'R_sock'):
    set_face_colors(P[n], np.tile(np.array([0.24, 0.16, 0.14]), (len(P[n].data.polygons), 1)))
cols, C = tex_cols(P['boot'], 'outfit_basecolor.png', 2, lambda C: lift(C, 1.0, 0.12)); set_face_colors(P['boot'], cols); print('boot', C)
for n in ('L_eyes', 'R_eyes'):
    cols, C = tex_cols(P[n], 'Eye_BaseColor.png', 3); set_face_colors(P[n], cols)
hn = np.array([p.normal[:] for p in hair.data.polygons])
set_face_colors(hair, np.where((hn[:, 2] > 0.2)[:, None], hexrgb(0x9a4a2c), hexrgb(0x6e2f1f)))
mat = flat_material('girl')
for o in P.values(): set_material(o, mat)
a0 = build_deform_armature('a0', J)
body.parent = a0; md = body.modifiers.new('arm', 'ARMATURE'); md.object = a0
for n in ('hair1', 'L_eyes', 'R_eyes'):
    o = P[n]; g = o.vertex_groups.new(name='head'); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
meshes = list(P.values())
for o in meshes:
    if o is body: continue
    o.parent = a0; md = o.modifiers.new('arm', 'ARMATURE'); md.object = a0
bpy.ops.wm.save_as_mainfile(filepath='/workspace/ua-x/out/girl_rigged_src.blend')
dirs = dict(CANON_DIR); dirs['foot'] = Vector((0.0, -0.9, -0.42))
repose(a0, which=('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'), dirs=dirs)
J2 = bake_pose_into_meshes(a0, meshes); bpy.data.objects.remove(a0)
mn, mx = bbox(meshes); s = 1.70 / (mx.z - mn.z)
cx = J2['hips'][0].x; cy = J2['hips'][0].y
M = Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-cx, -cy, -mn.z)))
for o in meshes: o.data.transform(M)
J2 = {k: (M @ a, M @ b) for k, (a, b) in J2.items()}
girl = join(meshes, 'girl')
print('girl faces', len(girl.data.polygons))
arm = final_skeleton('girl_rig', J2); bind(arm, [girl]); shade_smooth(girl)
bpy.ops.wm.save_as_mainfile(filepath='/workspace/ua-x/out/girl_rest.blend')
animate_humanoid(arm, combat=True)
export('/workspace/ua-x/out/girl_raw.glb', [arm, girl], mode='NLA_TRACKS')
