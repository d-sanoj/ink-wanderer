"""Wren, the traveller. Run: blender -b -P tools/blender/build_wren.py -- out.glb"""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
from lib import *
from humanoid import *
import anims

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/wren.glb'
reset()
C = dict(coat=0xf2e8d5, coat_in=0xd9cbb0, scarf=0xc73a3f, tunic=0x2f7f7c, pants=0xc58f45, boot=0x9b4b2c, sole=0x4a2a22,
         glove=0x2c2529, leather=0x7a4a2e, brass=0xd6a446, skin=0xf1c6a0, hair=0x2a1f26, eye=0x1d1519, lens=0x9fd4dc)
M = {k: mat(k, v) for k, v in C.items()}
arm = skeleton('wren_rig')
P = []

# --- head, hair, hood, goggles
P += head(arm, M['skin'], M['eye'], brow=M['hair'])
hair = sphere('hair', 0.151, (0, 0.006, 1.6), M['hair'], scale=(1.0, 0.98, 1.0), segs=20, rings=12)
import bmesh
bm = bmesh.new(); bm.from_mesh(hair.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.06 and v.co.z < 1.635) or v.co.z < 1.53], context='VERTS')
bm.to_mesh(hair.data); bm.free(); finish(hair, solid=0.012)
P.append(skin(hair, arm, rigid='head'))
for i, x in enumerate((-0.07, -0.025, 0.03, 0.075)):   # fringe tufts
    t = cone('fringe', 0.035, 0.0, 0.09, (x, -0.13, 1.645), M['hair'], segs=6, rot=(200, 0, 15 if x > 0 else -15), scale=(1.2, 0.5, 1), smooth=True)
    P.append(skin(t, arm, rigid='head'))
hood = sphere('hood', 0.19, (0, 0.025, 1.615), M['coat'], scale=(1.0, 1.02, 1.08), segs=24, rings=14)
bm = bmesh.new(); bm.from_mesh(hood.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.02 and v.co.z < 1.71 and abs(v.co.x) < 0.16) or v.co.z < 1.43], context='VERTS')
for v in bm.verts:   # soft peak at the back/top
    if v.co.z > 1.7 and v.co.y > 0.0: v.co.z += (v.co.y) * 0.25
bm.to_mesh(hood.data); bm.free(); finish(hood, solid=0.02, sub=1)
P.append(skin(hood, arm, rigid='head'))
# goggles on the hood brow
for sd in (1, -1):
    bpy.ops.mesh.primitive_torus_add(major_radius=0.042, minor_radius=0.013, major_segments=14, minor_segments=6,
                                     location=(sd * 0.055, -0.155, 1.745), rotation=(math.radians(70), 0, 0))
    g = bpy.context.active_object; g.data.materials.append(M['brass']); apply_all(g)
    for p in g.data.polygons: p.use_smooth = True
    l = sphere('lens', 0.034, (sd * 0.055, -0.152, 1.745), M['lens'], scale=(1, 0.35, 1), rot=(-20, 0, 0), segs=12, rings=6)
    P += [skin(g, arm, rigid='head'), skin(l, arm, rigid='head')]
strap = lathe('gogstrap', [(-0.011, 0.172), (0.011, 0.172)], M['leather'], segs=24, center=(0, 0, 0), sy=1.0)
transform(strap, loc=(0, 0.02, 1.725), rot=(-12, 0, 0))
P.append(skin(strap, arm, rigid='head'))

# --- torso: tunic, belt
tunic = lathe('tunic', [(0.80, 0.14), (0.9, 0.15), (1.05, 0.145), (1.2, 0.16), (1.33, 0.15), (1.42, 0.07)], M['tunic'], segs=18, sy=0.78)
P.append(skin(tunic, arm, bones=['hips', 'spine', 'chest', 'neck']))
neck = lathe('neck', [(1.36, 0.05), (1.5, 0.045)], M['skin'], segs=10)
P.append(skin(neck, arm, bones=['neck', 'head']))
belt = lathe('belt', [(0.89, 0.157), (0.94, 0.16)], M['leather'], segs=20, sy=0.8)
buckle = box('buckle', (0.06, 0.02, 0.05), (0, -0.128, 0.915), M['brass'], bevel=0.008, segs=2)
P += [skin(belt, arm, rigid='hips'), skin(buckle, arm, rigid='hips')]

# --- coat: one panel wrapping from left front edge round the back to the right front edge
def coat_rx(z):
    pts = [(0.28, 0.27), (0.45, 0.245), (0.7, 0.215), (0.85, 0.2), (0.98, 0.185), (1.15, 0.195), (1.3, 0.215), (1.39, 0.17)]
    for (z0, r0), (z1, r1) in zip(pts, pts[1:]):
        if z <= z1: return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    return pts[-1][1]
def coat_ry(z): return coat_rx(z) * (0.8 if z > 0.9 else 0.8 + (0.9 - z) * 0.15)
def coat_gap(z):  # half-angle of the front opening
    return 0.42 if z > 1.15 else 0.42 + (1.15 - z) * 0.85
def hem(a):       # a: angle from front (0) around to the back (pi)
    z = 0.30
    d = abs(a - math.pi)
    z += 0.34 * max(0.0, 1 - d / 0.42) ** 1.3         # back split
    z -= 0.05 * max(0.0, 1 - abs(d - 0.75) / 0.35)    # pointed tails
    z += 0.03 * max(0.0, 1 - abs(a - 1.6) / 0.3)      # small side notch
    return z
bm = bmesh.new(); NA, NZ = 40, 18; ztop = 1.39; rows = []
for j in range(NZ + 1):
    v = j / NZ; row = []
    for k in range(NA + 1):
        # sample a = angle along the panel at the hem to define the column, then interpolate z
        f = k / NA
        a_top = coat_gap(ztop) + (2 * math.pi - 2 * coat_gap(ztop)) * f
        zb = hem(a_top if a_top <= math.pi else 2 * math.pi - a_top)
        z = ztop + (zb - ztop) * v
        g = coat_gap(z); a = g + (2 * math.pi - 2 * g) * f
        rx, ry = coat_rx(z), coat_ry(z)
        x = math.sin(a) * rx; y = -math.cos(a) * ry
        row.append(bm.verts.new((x, y + 0.01, z)))
    rows.append(row)
for j in range(NZ):
    for k in range(NA):
        bm.faces.new((rows[j][k], rows[j][k + 1], rows[j + 1][k + 1], rows[j + 1][k]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
coat = obj_from_bmesh(bm, 'coat', M['coat'])
coat.data.materials.append(M['coat_in'])
add_solidify(coat, 0.022, offset=1); coat.modifiers['sol'].material_offset = 1
finish(coat, sub=1)
def coat_w(co):
    z = co.z
    if z > 1.16: return {'chest': 1.0}
    if z > 0.98: k = (z - 0.98) / 0.18; return {'chest': k, 'spine': 1 - k}
    if z > 0.88: k = (z - 0.88) / 0.1; return {'spine': k, 'hips': 1 - k}
    side = 'thigh.L' if co.x > 0 else 'thigh.R'
    front = max(0.0, min(1.0, (-co.y + 0.05) / 0.2))
    k = max(0.0, min(1.0, (0.88 - z) / 0.35)) * (0.25 + 0.4 * front) * min(1.0, abs(co.x) / 0.12)
    return {'hips': 1 - k, side: k}
P.append(skin(coat, arm, fn=coat_w))
# collar roll
collar = lathe('collar', [(1.33, 0.18), (1.39, 0.175), (1.43, 0.13)], M['coat'], segs=20, sy=0.85)
P.append(skin(collar, arm, bones=['chest', 'neck']))

# --- sleeves + gloves
for sd in (1, -1):
    s = '.L' if sd > 0 else '.R'
    sh, el, wr = bone_pt(arm, 'upperarm' + s), bone_pt(arm, 'forearm' + s), bone_pt(arm, 'hand' + s)
    up = limb('sleeve_up', arm, sh + Vector((-sd * 0.01, 0, 0.01)), el, 0.068, 0.06, M['coat'], ['shoulder' + s, 'upperarm' + s, 'forearm' + s], mid=0.004)
    lo = limb('sleeve_lo', arm, el, wr + Vector((0, 0, 0.03)), 0.06, 0.072, M['coat'], ['upperarm' + s, 'forearm' + s, 'hand' + s])
    cuff = lathe('sleevecuff', [(0, 0.074), (0.035, 0.078)], M['coat_in'], segs=14, center=wr + Vector((0, 0, 0.025)))
    shoulder = sphere('shoulderpad', 0.085, sh + Vector((-sd * 0.02, 0.0, -0.005)), M['coat'], scale=(1.1, 1.0, 0.9), segs=14, rings=8)
    P += [up, lo, skin(cuff, arm, rigid='forearm' + s), skin(shoulder, arm, bones=['chest', 'upperarm' + s])]
    P += mitten(arm, sd, M['glove'])
    # trousers + boots
    hp, kn, an = bone_pt(arm, 'thigh' + s), bone_pt(arm, 'shin' + s), bone_pt(arm, 'shin' + s, 'tail')
    P.append(limb('thigh', arm, hp + Vector((0, 0, 0.04)), kn, 0.085, 0.066, M['pants'], ['hips', 'thigh' + s, 'shin' + s], mid=0.006))
    P.append(limb('calf', arm, kn, an + Vector((0, 0, 0.18)), 0.066, 0.06, M['pants'], ['thigh' + s, 'shin' + s], mid=0.006))
    P += boot(arm, sd, M['boot'], M['sole'], top=0.37)
pelvis = lathe('pelvis', [(0.74, 0.12), (0.82, 0.15), (0.9, 0.15)], M['pants'], segs=18, sy=0.8)
P.append(skin(pelvis, arm, bones=['hips', 'thigh.L', 'thigh.R']))

# --- scarf: thick neck wrap, a front tail and a trailing back tail (scarf bones = code-driven sway)
bpy.ops.mesh.primitive_torus_add(major_radius=0.105, minor_radius=0.05, major_segments=20, minor_segments=8, location=(0, -0.005, 1.41))
wrap = bpy.context.active_object; wrap.scale = (1.05, 0.95, 1.25); wrap.data.materials.append(M['scarf']); apply_all(wrap)
for p in wrap.data.polygons: p.use_smooth = True
P.append(skin(wrap, arm, bones=['chest', 'neck']))
front = tube('scarf_front', [(0.07, -0.12, 1.38), (0.085, -0.15, 1.28), (0.09, -0.155, 1.16), (0.095, -0.15, 1.08)], [0.05, 0.048, 0.046, 0.04], M['scarf'],
             segs=10, ellipse=[(1, 0.35)] * 4, up=(0, -1, 0))
P.append(skin(front, arm, rigid='chest'))
back_pts = [(0.03, 0.10, 1.40), (0.07, 0.17, 1.33), (0.09, 0.2, 1.27), (0.11, 0.24, 1.2), (0.13, 0.27, 1.13), (0.145, 0.3, 1.06), (0.16, 0.32, 1.0)]
back = tube('scarf_back', back_pts, [0.055, 0.055, 0.053, 0.05, 0.048, 0.045, 0.03], M['scarf'], segs=10, ellipse=[(1, 0.32)] * 7, up=(0, 1, 0))
def scarf_w(co):
    z = co.z
    if z > 1.33: return {'chest': 1.0}
    if z > 1.25: k = (1.33 - z) / 0.08; return {'chest': 1 - k, 'scarf1': k}
    if z > 1.13: k = (1.25 - z) / 0.12; return {'scarf1': 1 - k, 'scarf2': k}
    k = min(1.0, (1.13 - z) / 0.1); return {'scarf2': 1 - k, 'scarf3': k}
P.append(skin(back, arm, fn=scarf_w))

# --- satchel (strap left shoulder -> right hip) and scabbard on the back
strap = tube('satchel_strap', [(0.15, -0.11, 1.34), (0.05, -0.16, 1.18), (-0.08, -0.17, 1.0), (-0.17, -0.14, 0.88)],
             [0.018] * 4, M['leather'], segs=6, ellipse=[(1.0, 0.45)] * 4, up=(0, -1, 0))
strap_b = tube('satchel_strap_b', [(0.15, 0.11, 1.34), (0.0, 0.17, 1.15), (-0.19, 0.12, 0.92)], [0.018] * 3, M['leather'], segs=6, ellipse=[(1, 0.45)] * 3, up=(0, 1, 0))
bag = box('satchel', (0.07, 0.18, 0.15), (-0.235, -0.0, 0.82), M['leather'], bevel=0.025, segs=3)
flap = box('flap', (0.075, 0.185, 0.07), (-0.24, -0.0, 0.875), M['leather'], bevel=0.02, segs=3)
clasp = box('clasp', (0.02, 0.03, 0.035), (-0.277, 0.0, 0.85), M['brass'], bevel=0.006, segs=2)
P += [skin(strap, arm, bones=['chest', 'spine', 'hips']), skin(strap_b, arm, bones=['chest', 'spine', 'hips']),
      skin(bag, arm, rigid='hips'), skin(flap, arm, rigid='hips'), skin(clasp, arm, rigid='hips')]
sb = arm.data.bones['socket_back']
d = (sb.tail_local - sb.head_local).normalized()
scab = tube('scabbard', [sb.head_local - d * 0.66, sb.head_local - d * 0.05, sb.head_local + d * 0.02], [0.012, 0.038, 0.04], M['leather'], segs=10, ellipse=[(1, 0.45)] * 3, up=(0, 1, 0))
scab_band = tube('scab_band', [sb.head_local - d * 0.3, sb.head_local - d * 0.25], [0.044, 0.044], M['brass'], segs=10, ellipse=[(1, 0.5)] * 2, up=(0, 1, 0))
sstrap = tube('scab_strap', [(0.17, 0.10, 1.33), (0.02, 0.18, 1.2), (-0.16, 0.14, 0.95)], [0.016] * 3, M['leather'], segs=6, ellipse=[(1, 0.45)] * 3, up=(0, 1, 0))
P += [skin(scab, arm, rigid='chest'), skin(scab_band, arm, rigid='chest'), skin(sstrap, arm, bones=['chest', 'spine'])]

body = bind_all(arm, P, 'wren')
A = Animator(arm)
anims.make_all(A, combat=True)
A.bake_all()
export_glb(OUT, [arm, body])
print('EXPORTED', OUT, len(body.data.vertices), 'verts')
