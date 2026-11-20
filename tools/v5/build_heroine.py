"""Heroine (player), v5 stylised low-poly. blender -b -P tools/v5/build_heroine.py -- out.glb [preview.png]"""
import sys; sys.path.insert(0, '/workspace/inkgame/tools/v5')
from toon import *
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/v5/heroine_raw.glb'
reset()
arm = canonical_rig('heroine_rig')
J = joints(arm)
N, E = humanoid_nodes(dict(hip=(0.155, 0.13), waist=(0.148, 0.125), belly=(0.152, 0.13), chest=(0.16, 0.145), ctop=(0.145, 0.12),
                           uarm=0.054, elbow=0.05, farm=0.05, wrist=0.042))
body = skin_body('heroine', N, E, sub=1)
C = dict(sweater=0xf0b73e, sweater_d=0xd39a2e, skin=0xf4c9a8, denim=0x6d8fc4, stock=0x2a2433, boot=0x4a3027, sole=0x231a1c, lace=0xcdb48a)
def col(b, c, n):
    z, ax = c.z, abs(c.x)
    if b.startswith('foot') or (b.startswith('shin') and z < 0.25):
        if z < 0.035: return C['sole']
        if c.y < -0.03 and abs(c.x) > 0 and z > 0.07 and z < 0.22 and int(z * 60) % 2 == 0: return C['lace']
        return C['boot']
    if b.startswith('shin'): return C['stock']
    if b.startswith('thigh'):
        if z > 0.765: return C['denim']
        if z > 0.66: return C['skin']
        return C['stock']
    if b.startswith('hand'): return C['skin'] if z < 0.905 else C['sweater_d']
    if b in ('neck', 'head'): return C['skin']
    if b in ('hips',) and z < 0.85: return C['denim']
    if not b.startswith(('upperarm', 'forearm', 'hand')) and ax < 0.11 and c.y < -0.03 and z > 1.33 - 2.2 * max(0.0, 0.09 - ax): return C['skin']   # V-neck
    if not b.startswith(('upperarm', 'forearm', 'hand')) and ax < 0.075 and z > 1.375: return C['skin']
    if b.startswith('forearm') and z < 0.93: return C['sweater_d']   # cuff
    if z < 0.87 and b in ('hips', 'spine'): return C['sweater_d']   # hem band
    return C['sweater']
names = [b.name for b in arm.data.bones if b.use_deform and not b.name.startswith(('scarf', 'socket'))]
paint(body, col, J, names)
mat = flat_material('toon'); body.data.materials.append(mat)
weight_body(body, arm)
# oversized sweater hem: a short flared skirt over the hips, weights copied from the body
hem = lathe('hem', [(1.0, 0.146), (0.95, 0.156), (0.9, 0.162), (0.86, 0.165), (0.835, 0.165)], segs=20, sy=0.8, cy=0.004, solid=0.012)
paint_fn(hem, lambda c, n: C['sweater_d'] if c.z < 0.855 else C['sweater'])
hem.data.materials.append(mat)
transfer_weights(body, hem)

# ---- head (rigid): face, eyes, brows, mouth, auburn wavy bob
P = []
head = prim('uv_sphere', (0, -0.005, 1.585), (0.118, 0.122, 0.135), segments=16, ring_count=10); rigid(head, 'head', C['skin'], mat)
# jaw taper
for v in head.data.vertices:
    if v.co.z < 1.56: k = (1.56 - v.co.z) / 0.08; v.co.x *= 1 - 0.28 * k; v.co.y = v.co.y * (1 - 0.15 * k) - 0.012 * k
P.append(head)
for sd in (1, -1):
    e = prim('uv_sphere', (sd * 0.045, -0.11, 1.582), (0.02, 0.01, 0.028), segments=8, ring_count=6); P.append(rigid(e, 'head', 0x2a1a22, mat))
    w = prim('uv_sphere', (sd * 0.05, -0.117, 1.594), (0.006, 0.004, 0.007), segments=6, ring_count=4); P.append(rigid(w, 'head', 0xfff4e6, mat))
    b = prim('cube', (sd * 0.046, -0.112, 1.625), (0.024, 0.006, 0.005), rot=(0, sd * -8, 0)); P.append(rigid(b, 'head', 0x7a3424, mat))
m = prim('uv_sphere', (0, -0.118, 1.528), (0.018, 0.006, 0.006), segments=8, ring_count=4); P.append(rigid(m, 'head', 0xc0565a, mat))
n = prim('uv_sphere', (0, -0.126, 1.56), (0.01, 0.012, 0.014), segments=6, ring_count=4); P.append(rigid(n, 'head', 0xe8b394, mat))
# hair: cap + bob that flares out at the jaw, cut open over the face, side fringe
hair = prim('uv_sphere', (0, 0.006, 1.6), (0.145, 0.15, 0.155), segments=18, ring_count=12)
bm = bmesh.new(); bm.from_mesh(hair.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.05 and v.co.z < 1.64 and abs(v.co.x) < 0.11) or v.co.z < 1.49], context='VERTS')
for v in bm.verts:
    if v.co.z < 1.58:   # bob flares outward and curls toward the jaw
        k = (1.58 - v.co.z) / 0.09; v.co.x *= 1 + 0.26 * k; v.co.y = v.co.y * (1 + 0.1 * k) + 0.01 * k
    if v.co.z < 1.51: v.co.z += 0.01 * math.sin(math.atan2(v.co.x, v.co.y) * 7)   # wavy ends
bm.to_mesh(hair.data); bm.free()
md = hair.modifiers.new('s', 'SOLIDIFY'); md.thickness = 0.018; md.offset = 1; activate(hair); bpy.ops.object.modifier_apply(modifier='s')
for p in hair.data.polygons: p.use_smooth = True
P.append(rigid(hair, 'head', 0x8e3a22, mat))
fr = prim('uv_sphere', (0.035, -0.118, 1.665), (0.085, 0.035, 0.045), rot=(0, -18, 0), segments=10, ring_count=6); P.append(rigid(fr, 'head', 0x8e3a22, mat))
fr2 = prim('uv_sphere', (-0.07, -0.105, 1.64), (0.04, 0.03, 0.06), rot=(0, 20, 0), segments=8, ring_count=6); P.append(rigid(fr2, 'head', 0x8e3a22, mat))
for o in P:
    for p in o.data.polygons: p.use_smooth = True
P.append(hem)
body = attach(body, P, arm)
print('TRIS', tris(body), 'VERTS', len(body.data.vertices))
animate(arm)
export(OUT, [arm, body])
if len(argv) > 1:
    preview_sheet(argv[1], arm, [(None, 0, 'front'), (None, 0, 'side'), (None, 0, 'q'), ('idle', 10, 'q'), ('run', 3, 'side'), ('run', 9, 'q'),
                                 ('walk', 5, 'q'), ('attack_light1', 6, 'q'), ('attack_heavy', 12, 'q2'), ('attack_light3', 8, 'front'), ('dodge', 8, 'side'), ('jump', 6, 'q')])
