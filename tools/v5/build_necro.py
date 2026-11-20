"""Necromancer (final boss), v5 stylised low-poly: hooded robe, mantle, bell sleeves, scythe.
blender -b -P tools/v5/build_necro.py -- out.glb [sheet.png]"""
import sys; sys.path.insert(0, '/workspace/inkgame/tools/v5')
from toon import *
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/v5/necro_raw.glb'
reset()
arm = canonical_rig('necro_rig')
J = joints(arm)
C = dict(robe=0x3e2c55, robe_d=0x2a1e3b, trim=0xd8c9a0, bone=0xe3dccb, void=0x0c0910, belt=0x231a2c, gold=0xc9a24a, wood=0x4a3326, blade=0xc4ccd6, edge=0xeef2f6)
mat = flat_material('toon'); eye = emissive_material('eye', 0x9ff5c8)
# gaunt body, bell sleeves
N, E = humanoid_nodes(dict(hip=(0.13, 0.1), waist=(0.11, 0.085), belly=(0.12, 0.09), chest=(0.14, 0.11), ctop=(0.13, 0.1),
                           armroot=0.06, shoulder=0.058, uarm=0.05, elbow=0.05, farm=0.066, wrist=0.075, palm=0.03, finger=0.02,
                           thigh=0.07, thigh2=0.06, knee=0.048, calf=0.048, ankle=0.04))
body = skin_body('necro', N, E, sub=1)
def col(b, c, n):
    if b.startswith('hand'): return C['bone'] if c.z < 0.9 else C['trim']
    if b.startswith('forearm') and c.z < 0.95: return C['trim'] if c.z > 0.925 else C['robe_d']
    if b.startswith(('foot',)) or (b.startswith('shin') and c.z < 0.2): return C['belt']
    if b in ('neck', 'head'): return C['void']
    return C['robe']
names = [b.name for b in arm.data.bones if b.use_deform and not b.name.startswith(('scarf', 'socket'))]
paint(body, col, J, names); body.data.materials.append(mat)
weight_body(body, arm)
parts = []
# robe: one surface of revolution from the chest to the floor (no separate panels)
robe = lathe('robe', [(1.3, 0.15), (1.16, 0.155), (1.0, 0.15), (0.9, 0.165), (0.7, 0.2), (0.5, 0.235), (0.3, 0.27), (0.12, 0.3), (0.04, 0.31)], segs=24, sy=0.82, solid=0.015)
paint_fn(robe, lambda c, n: C['trim'] if c.z < 0.1 else (C['robe_d'] if (c.y < -0.12 and abs(c.x) < 0.04 and c.z < 0.85) else C['robe']))
transfer_weights(body, robe)
set_weights(robe, skirt_weights(1.3, 0.9, k_max=0.75, width=0.06, upper=lambda co: {g.name: 1.0 for g in []} or ({'hips': 1.0} if co.z < 1.0 else ({'spine': 1.0} if co.z < 1.14 else {'chest': 1.0}))))
robe.data.materials.append(mat); parts.append(robe)
belt = lathe('belt', [(0.95, 0.172), (0.9, 0.175)], segs=24, sy=0.82, solid=0.02); solid_color(belt, C['belt']); belt.data.materials.append(mat)
set_weights(belt, lambda co: {'hips': 1.0}); parts.append(belt)
sk = prim('uv_sphere', (0, -0.15, 0.925), (0.035, 0.025, 0.04), segments=8, ring_count=6); parts.append(rigid(sk, 'hips', C['bone'], mat))
# mantle over the shoulders (chest + a little of each shoulder)
mantle = lathe('mantle', [(1.43, 0.07), (1.39, 0.15), (1.33, 0.23), (1.24, 0.27), (1.16, 0.27)], segs=24, sy=0.75, solid=0.02)
paint_fn(mantle, lambda c, n: C['trim'] if c.z < 1.19 else C['robe_d'])
set_weights(mantle, lambda co: {'chest': 1.0, 'shoulder.L': 0.6 * sig((co.x - 0.12) / 0.03), 'shoulder.R': 0.6 * sig((-co.x - 0.12) / 0.03)})
mantle.data.materials.append(mat); parts.append(mantle)
# hood with a dark void and two glowing eyes
hood = prim('uv_sphere', (0, 0.01, 1.6), (0.15, 0.16, 0.17), segments=18, ring_count=12)
bm = bmesh.new(); bm.from_mesh(hood.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.07 and abs(v.co.x) < 0.1 and v.co.z < 1.69 and v.co.z > 1.47)], context='VERTS')
for v in bm.verts:
    if v.co.z > 1.68 and v.co.y > -0.02: v.co.z += (v.co.y + 0.02) * 0.6; v.co.y += 0.03   # pointed peak at the back
    if v.co.z < 1.5: v.co.x *= 1.15; v.co.y *= 1.1
bm.to_mesh(hood.data); bm.free()
md = hood.modifiers.new('s', 'SOLIDIFY'); md.thickness = 0.02; md.offset = 1; activate(hood); bpy.ops.object.modifier_apply(modifier='s')
parts.append(rigid(hood, 'head', C['robe'], mat))
void = prim('uv_sphere', (0, -0.02, 1.58), (0.11, 0.11, 0.13), segments=12, ring_count=8); parts.append(rigid(void, 'head', C['void'], mat))
for sd in (1, -1):
    e = prim('uv_sphere', (sd * 0.04, -0.12, 1.59), (0.022, 0.01, 0.012), segments=8, ring_count=4); parts.append(rigid(e, 'head', None, eye))
# scythe in the right hand (along the hand socket axis, like the player's sword)
sb = arm.data.bones['socket_hand.R']; g0 = sb.head_local.copy(); fw = (sb.tail_local - sb.head_local).normalized()
pole = tube('pole', [g0 - fw * 0.55, g0, g0 + fw * 1.5], [0.022, 0.024, 0.02], segs=8); parts.append(rigid(pole, 'hand.R', C['wood'], mat))
tip = g0 + fw * 1.5
dn = Vector((0, 0, -1)); bk = -fw
bpts = [tip + dn * -0.03, tip + dn * 0.14 + bk * 0.04, tip + dn * 0.3 + bk * 0.2, tip + dn * 0.4 + bk * 0.45, tip + dn * 0.4 + bk * 0.72, tip + dn * 0.34 + bk * 0.9]
blade = tube('blade', bpts, [0.06, 0.08, 0.075, 0.06, 0.035, 0.006], segs=8, flat=0.16, thin_axis=(1, 0, 0))
paint_fn(blade, lambda c, n: C['edge'] if c.z < tip.z - 0.2 and (c - tip).length > 0.2 and n.z < 0 else C['blade'])
blade.data.materials.append(mat); parts.append(rigid(blade, 'hand.R'))
cap = prim('uv_sphere', tuple(tip), (0.045, 0.045, 0.045), segments=8, ring_count=6); parts.append(rigid(cap, 'hand.R', C['gold'], mat))
for sd, bn in ((1, 'shoulder.L'), (-1, 'shoulder.R')):
    pa = prim('uv_sphere', (sd * 0.2, 0.0, 1.36), (0.085, 0.08, 0.05), rot=(0, sd * -25, 0), segments=10, ring_count=6); parts.append(rigid(pa, bn, C['bone'], mat))
    for k in range(3):
        sp = prim('cone', (sd * (0.17 + k * 0.04), 0.0, 1.41 - k * 0.012), (0.018, 0.018, 0.05), rot=(0, sd * -(20 + k * 12), 0), vertices=6, radius1=1, radius2=0, depth=1)
        parts.append(rigid(sp, bn, C['trim'], mat))
body = attach(body, parts, arm)
for p in body.data.polygons: p.use_smooth = True
print('TRIS', tris(body), 'VERTS', len(body.data.vertices))

def extra(A):
    from anims import stand, add, keyed, relaxed
    g = stand(0)
    raise_ = add(g, {'chest': (-12, 0, 0), 'head': (-14, 0, 0), 'upperarm.L': (-150, -20, 0), 'upperarm.R': (-150, 20, 0), 'forearm.L': (-20, 0, 0), 'forearm.R': (-20, 0, 0)})
    push = add(g, {'hips': {'loc': (0, -0.06, -0.06)}, 'chest': (14, 0, 0), 'upperarm.L': (-85, -10, 0), 'upperarm.R': (-85, 10, 0), 'forearm.L': (-10, 0, 0), 'forearm.R': (-10, 0, 0)})
    A.clip('cast', 1.2, keyed([(0, g), (0.45, raise_), (0.7, raise_), (0.85, push), (1.05, push), (1.2, g)]), loop=False)
    wide = add(g, {'hips': {'loc': (0, 0.04, -0.05)}, 'chest': (-20, 0, 0), 'head': (-25, 0, 0), 'upperarm.L': (-30, -70, 0), 'upperarm.R': (-30, 70, 0), 'forearm.L': (-15, 0, 0), 'forearm.R': (-15, 0, 0)})
    A.clip('roar', 1.4, keyed([(0, g), (0.35, wide), (1.05, wide), (1.4, g)]), loop=False)
animate(arm, extra)
export(OUT, [arm, body])
if len(argv) > 1:
    preview_sheet(argv[1], arm, [(None, 0, 'front'), (None, 0, 'side'), (None, 0, 'q'), ('walk', 5, 'q'), ('attack_heavy', 14, 'q'), ('attack_light2', 6, 'q'),
                                 ('cast', 20, 'q'), ('roar', 20, 'front'), ('hurt', 4, 'q'), ('idle_armed', 10, 'q'), ('run', 4, 'side'), ('dead', 26, 'side')], scale=2.6)
