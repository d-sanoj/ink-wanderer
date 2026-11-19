"""Ruin Sentinel warrior (disciplined mini-boss), v5 stylised low-poly: dark plate armour, fur collar,
horned helm, round shield on the left forearm, straight sword in the right hand.
blender -b -P tools/v5/build_warrior.py -- out.glb [sheet.png]"""
import sys; sys.path.insert(0, '/workspace/inkgame/tools/v5')
from toon import *
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/v5/warrior_raw.glb'
reset()
arm = canonical_rig('warrior_rig', wide=1.1)
J = joints(arm)
C = dict(plate=0x3a4150, plate_l=0x6a7486, under=0x2a2430, skin=0xb07a5a, fur=0xd9cfbf, red=0xa8343c, gold=0xc9a24a, leather=0x5a3a2a, steel=0xc9d1db)
mat = flat_material('toon'); eye = emissive_material('eye', 0xf2a83a)
N, E = humanoid_nodes(dict(hip=(0.16, 0.18), waist=(0.15, 0.17), belly=(0.17, 0.2), chest=(0.2, 0.24), ctop=(0.18, 0.2), neck=0.065,
                           armroot=0.075, shoulder=0.075, uarm=0.065, elbow=0.058, farm=0.066, wrist=0.05, palm=0.045, finger=0.032, thumb=0.022,
                           thigh=0.1, thigh2=0.09, knee=0.07, calf=0.075, ankle=0.06, toe=0.055, heel=0.05), sx=1.1)
body = skin_body('warrior', N, E, sub=1)
def col(b, c, n):
    if b.startswith('hand'): return C['plate']
    if b.startswith('forearm'): return C['plate_l'] if c.z < 0.97 else C['plate']
    if b.startswith('upperarm'): return C['under'] if c.z < 1.2 else C['plate']
    if b.startswith('foot') or (b.startswith('shin') and c.z < 0.22): return C['plate']
    if b.startswith('shin'): return C['plate_l'] if c.y < -0.02 else C['plate']
    if b.startswith('thigh'): return C['under']
    if b in ('neck', 'head'): return C['under']
    if b == 'chest' and c.y < -0.05 and abs(c.x) < 0.035: return C['red']
    return C['plate']
names = [b.name for b in arm.data.bones if b.use_deform and not b.name.startswith(('scarf', 'socket'))]
paint(body, col, J, names); body.data.materials.append(mat)
weight_body(body, arm)
parts = []
# tassets: a short split-less skirt of plates
sk = lathe('tassets', [(0.98, 0.18), (0.9, 0.2), (0.78, 0.22), (0.66, 0.235)], segs=20, sy=0.85, solid=0.015)
paint_fn(sk, lambda c, n: C['red'] if abs(c.x) < 0.05 and c.y < 0 else (C['gold'] if c.z > 0.95 else C['leather']))
set_weights(sk, skirt_weights(0.98, 0.95, k_max=0.7, width=0.06)); sk.data.materials.append(mat); parts.append(sk)
belt = lathe('belt', [(0.99, 0.185), (0.94, 0.19)], segs=20, sy=0.85, solid=0.02); solid_color(belt, C['leather']); belt.data.materials.append(mat)
set_weights(belt, lambda co: {'hips': 1.0}); parts.append(belt)
# fur collar + pauldrons
fur = lathe('fur', [(1.46, 0.09), (1.42, 0.16), (1.36, 0.22), (1.31, 0.22)], segs=18, sy=0.8, solid=0.03); solid_color(fur, C['fur']); fur.data.materials.append(mat)
set_weights(fur, lambda co: {'chest': 1.0}); parts.append(fur)
for sd, bn in ((1, 'shoulder.L'), (-1, 'shoulder.R')):
    pa = prim('uv_sphere', (sd * 0.22, 0.0, 1.35), (0.11, 0.11, 0.075), rot=(0, sd * -22, 0), segments=12, ring_count=7); parts.append(rigid(pa, bn, C['plate_l'], mat))
    for k in range(2):
        sp = prim('cone', (sd * (0.2 + k * 0.06), 0.0, 1.43 - k * 0.02), (1, 1, 1), rot=(0, sd * -(25 + k * 18), 0), vertices=6, radius1=0.025, radius2=0, depth=0.1)
        parts.append(rigid(sp, bn, C['steel'], mat))
# helm with horns and a glowing visor slit
hm = prim('uv_sphere', (0, 0.0, 1.585), (0.13, 0.14, 0.15), segments=14, ring_count=9); parts.append(rigid(hm, 'head', C['plate'], mat))
vz = prim('cube', (0, -0.135, 1.585), (0.07, 0.012, 0.012)); parts.append(rigid(vz, 'head', None, eye))
cr = prim('cube', (0, -0.02, 1.73), (0.012, 0.11, 0.03)); parts.append(rigid(cr, 'head', C['red'], mat))
for sd in (1, -1):
    hp = [Vector((sd * 0.11, -0.01, 1.64)), Vector((sd * 0.2, 0.0, 1.7)), Vector((sd * 0.23, 0.02, 1.8)), Vector((sd * 0.21, 0.04, 1.88))]
    parts.append(rigid(tube('horn', hp, [0.035, 0.03, 0.02, 0.004], segs=6), 'head', C['fur'], mat))
# round shield on the left forearm
fa = arm.data.bones['forearm.L']; c0 = fa.head_local.lerp(fa.tail_local, 0.55) + Vector((0.07, -0.02, 0))
sh = prim('cylinder', tuple(c0), (1, 1, 1), rot=(0, 90, 0), vertices=16, radius=0.27, depth=0.04); solid_color(sh, C['plate'])
paint_fn(sh, lambda c, n: C['gold'] if (c - c0).length > 0.23 or (c - c0).length < 0.05 else (C['red'] if abs((c - c0).y) < 0.03 or abs((c - c0).z) < 0.03 else C['plate']))
parts.append(rigid(sh, 'forearm.L', None, mat))
# sword in the right hand (along the hand socket, like the player's)
sb = arm.data.bones['socket_hand.R']; g0 = sb.head_local.copy(); fw = (sb.tail_local - sb.head_local).normalized()
grip = tube('grip', [g0 - fw * 0.1, g0 + fw * 0.07], [0.018, 0.018], segs=6); parts.append(rigid(grip, 'hand.R', C['leather'], mat))
guard = prim('cube', tuple(g0 + fw * 0.08), (0.12, 0.018, 0.022)); parts.append(rigid(guard, 'hand.R', C['gold'], mat))
bl = tube('blade', [g0 + fw * 0.09, g0 + fw * 0.7, g0 + fw * 0.86], [0.035, 0.03, 0.002], segs=6, flat=0.25, thin_axis=(0, 0, 1)); parts.append(rigid(bl, 'hand.R', C['steel'], mat))
body = attach(body, parts, arm)
print('TRIS', tris(body), 'VERTS', len(body.data.vertices))
animate(arm)
export(OUT, [arm, body])
if len(argv) > 1:
    preview_sheet(argv[1], arm, [(None, 0, 'front'), (None, 0, 'side'), (None, 0, 'q'), ('walk', 5, 'q'), ('attack_heavy', 14, 'q'), ('block', 10, 'q'),
                                 ('charge', 10, 'q'), ('run', 4, 'side'), ('idle_armed', 10, 'q'), ('hurt', 4, 'q'), ('attack_light1', 6, 'q'), ('dead', 26, 'side')], scale=2.3)
