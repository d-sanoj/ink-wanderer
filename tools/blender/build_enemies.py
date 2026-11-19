"""Skitterer, Ruin Sentinel, Dust-Caster and the Glass Warden: jointed constructs whose pivots
(empties) are animated procedurally by src/combat/enemies.js."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, Matrix
from lib import *

OUTDIR = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp'
def export(name, root):
    objs = [root] + list(root.children_recursive)
    export_glb(os.path.join(OUTDIR, name + '.glb'), objs, anim=False)

def soft(o, sub=1):
    finish(o, sub=sub); return o

# ================================================================ Skitterer (sand beetle, ~0.7 m tall)
reset()
orange, stripe, dark, darker = mat('shell', 0xe08a3a), mat('shell_stripe', 0x5a3424), mat('chitin', 0x3a2c30), mat('chitin_dark', 0x241a1e)
eye = mat('eye', 0x2b1b22)
root = node('skitterer')
body = node('body', parent=root)
# wing case: UV sphere with its poles front/back, longitudinal stripes
shell = sphere('shell', 0.5, (0, 0.1, 0.38), orange, scale=(0.88, 0.62, 1.22), segs=20, rings=12, rot=(90, 0, 0))
add_mat(shell, stripe)
def stripe_of(c):
    a = math.atan2(c.x, c.z - 0.24)      # angle around the long axis, 0 = top
    k = int((a + math.pi) / (2 * math.pi) * 20 + 0.5) % 20
    return 1 if k in (7, 10, 13) else 0
paint_by(shell, stripe_of)
# flatten the underside
for v in shell.data.vertices:
    if v.co.z < 0.24: v.co.z = 0.24 + (v.co.z - 0.24) * 0.25
seam = tube('seam', [(0, -0.42, 0.5), (0, -0.2, 0.66), (0, 0.15, 0.7), (0, 0.5, 0.56), (0, 0.66, 0.38)], 0.018, stripe, segs=6)
thorax = sphere('thorax', 0.2, (0, -0.5, 0.3), dark, scale=(1.05, 0.7, 0.7), segs=16, rings=10)
belly = sphere('belly', 0.4, (0, 0.05, 0.25), darker, scale=(0.9, 1.2, 0.35), segs=14, rings=8)
head = sphere('head', 0.17, (0, -0.66, 0.3), dark, scale=(1.15, 0.9, 0.8), segs=16, rings=10)
slit = box('eye', (0.2, 0.045, 0.045), (0, -0.8, 0.33), eye, bevel=0.018, segs=2)
mands = []
for sd in (1, -1):
    mands.append(tube('mand', [(sd * 0.08, -0.76, 0.24), (sd * 0.13, -0.88, 0.22), (sd * 0.1, -0.98, 0.2), (sd * 0.03, -1.01, 0.19)], [0.035, 0.032, 0.024, 0.006], darker, segs=7))
put(body, shell, seam, thorax, belly, head, slit, *mands, name='skitterer_body')
for i in range(6):
    sd = -1 if i < 3 else 1
    y = -0.5 + (i % 3) * 0.24
    piv = node('leg%d' % i, (sd * 0.2, y, 0.28), parent=body)
    spread = (i % 3 - 1) * 0.22
    knee = Vector((sd * 0.5, y + spread * 0.6, 0.46)); foot = Vector((sd * 0.72, y + spread * 1.4, 0.0))
    up = tube('femur', [(sd * 0.2, y, 0.28), (sd * 0.35, y + spread * 0.3, 0.42), knee], [0.035, 0.032, 0.028], dark, segs=7)
    lo = tube('tibia', [knee, knee.lerp(foot, 0.5) + Vector((sd * 0.02, 0, 0.02)), foot], [0.026, 0.02, 0.005], darker, segs=7)
    kn = sphere('knee', 0.036, knee, dark, segs=8, rings=6)
    put(piv, up, lo, kn, name='leg%d_mesh' % i)
export('skitterer', root)

# ================================================================ Ruin Sentinel (~2.4 m)
reset()
stone, stone2, dark, eye = mat('stone', 0xcfae82), mat('stone_dark', 0xa4835e), mat('stone_deep', 0x6e5646), mat('eye', 0x2b1b22)
blue, gold = mat('shield', 0x2f5f9e), mat('rune', 0xe6b84a)
root = node('sentinel'); body = node('body', parent=root)
B = lambda n, s, l, m=stone, bv=0.07, rot=(0, 0, 0): box(n, s, l, m, bevel=bv, segs=3, rot=rot)
torso = B('torso', (1.15, 0.78, 0.95), (0, 0, 1.5))
chest = B('chest', (0.8, 0.12, 0.55), (0, -0.4, 1.6), stone2, 0.05)
belt = B('belt', (0.95, 0.66, 0.2), (0, 0, 1.0), dark, 0.05)
hips = B('hips', (0.85, 0.6, 0.3), (0, 0, 0.85), stone2)
neck = B('neck', (0.3, 0.3, 0.2), (0, 0, 2.02), dark, 0.05)
head = B('head', (0.6, 0.56, 0.52), (0, 0.0, 2.3), stone, 0.1)
brow = B('brow', (0.64, 0.12, 0.1), (0, -0.27, 2.43), stone2, 0.04)
sock = sphere('socket', 0.15, (0, -0.25, 2.29), dark, scale=(1, 0.5, 1), segs=14, rings=8)
ey = sphere('eye', 0.1, (0, -0.31, 2.29), eye, scale=(1, 0.4, 1), segs=12, rings=8)
put(body, torso, chest, belt, hips, neck, head, brow, sock, ey, name='sentinel_body')
for sd, nm in ((1, 'legL'), (-1, 'legR')):
    piv = node(nm, (sd * 0.28, 0, 0.82), parent=body)
    th = B('thigh', (0.36, 0.42, 0.42), (sd * 0.28, 0, 0.6), stone)
    kn = sphere('knee', 0.15, (sd * 0.28, -0.05, 0.38), dark, segs=10, rings=8)
    sh = B('shin', (0.4, 0.46, 0.34), (sd * 0.28, 0, 0.2), stone2)
    ft = B('foot', (0.42, 0.62, 0.16), (sd * 0.28, -0.08, 0.08), dark, 0.06)
    put(piv, th, kn, sh, ft, name=nm + '_mesh')
arms = {}
for sd, nm in ((1, 'armL'), (-1, 'armR')):
    piv = node(nm, (sd * 0.78, 0, 1.85), parent=body)
    pad = B('pad', (0.5, 0.6, 0.38), (sd * 0.8, 0, 1.92), stone, 0.12)
    up = B('upper', (0.32, 0.36, 0.55), (sd * 0.8, 0, 1.5), stone2)
    el = sphere('elbow', 0.14, (sd * 0.8, 0, 1.2), dark, segs=10, rings=8)
    fo = B('fore', (0.36, 0.4, 0.45), (sd * 0.8, 0, 0.98), stone)
    fi = B('fist', (0.46, 0.48, 0.4), (sd * 0.8, -0.02, 0.62), dark, 0.12)
    parts = [pad, up, el, fo, fi]
    if sd > 0:   # tower shield on the left forearm
        prof = [(-0.5, 0.62), (0.5, 0.62), (0.5, -0.38), (0.0, -0.72), (-0.5, -0.38)]
        sh = poly('shield', [(x, 0, z) for x, z in prof], [list(range(5))], blue)
        add_solidify(sh, 0.12, offset=0); md = sh.modifiers.new('bev', 'BEVEL'); md.width = 0.05; md.segments = 2; md.limit_method = 'NONE'
        apply_all(sh)
        rim = tube('rim', [(x, -0.07, z) for x, z in prof + [prof[0]]], 0.045, gold, segs=6, cap0=False, cap1=False)
        r1 = tube('rune1', [(0, -0.08, -0.45), (0, -0.08, 0.42)], 0.04, gold, segs=6)
        r2 = tube('rune2', [(-0.2, -0.08, 0.05), (0, -0.08, 0.25), (0.2, -0.08, 0.05)], 0.035, gold, segs=6)
        r3 = tube('rune3', [(-0.18, -0.08, -0.2), (0, -0.08, 0.0), (0.18, -0.08, -0.2)], 0.035, gold, segs=6)
        shield = join([sh, rim, r1, r2, r3], 'shield')
        transform(shield, loc=(0.28, -0.52, 1.25), rot=(0, 0, -12))
        parts.append(shield)
    put(piv, *parts, name=nm + '_mesh')
export('sentinel', root)

# ================================================================ Dust-Caster (~1.9 m, hovers)
reset()
robe_m, robe_d, mask_m, scarf_m = mat('robe', 0x6e4aa8), mat('robe_dark', 0x4a3278), mat('mask', 0xd9a640), mat('scarf', 0xd8a531)
skin_m, eye, glow = mat('hands', 0x3b2a3a), mat('eye', 0x2b1b22), mat('orb', 0xffb04a, emissive=3.0)
root = node('caster'); body = node('body', parent=root)
def robe_shape(i, a):  # gently scalloped hem / folds
    return 1 + 0.06 * math.sin(a * 6 + i * 0.4)
robe = lathe('robe', [(-0.5, 0.0), (-0.3, 0.14), (0.0, 0.3), (0.4, 0.42), (0.8, 0.4), (1.15, 0.33), (1.42, 0.26), (1.5, 0.15)], robe_m, segs=18, sy=0.85, shape=robe_shape)
soft(robe)
hood = sphere('hood', 0.27, (0, 0.03, 1.72), robe_d, scale=(1, 1.05, 1.15), segs=18, rings=12)
bm = bmesh.new(); bm.from_mesh(hood.data)
for v in bm.verts:
    if v.co.z > 1.8: v.co.y += (v.co.z - 1.8) * 0.6; v.co.z += (v.co.z - 1.8) * 0.5   # peak tips back
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.12 and v.co.z < 1.86 and abs(v.co.x) < 0.17], context='VERTS')
bm.to_mesh(hood.data); bm.free(); finish(hood, solid=0.03, sub=1)
face = sphere('void', 0.17, (0, -0.02, 1.68), robe_d, segs=12, rings=8)
mask = sphere('mask', 0.17, (0, -0.1, 1.69), mask_m, scale=(0.9, 0.55, 1.15), segs=16, rings=10)
bm = bmesh.new(); bm.from_mesh(mask.data)
for v in bm.verts:   # chin point
    if v.co.z < 1.6: v.co.z -= (1.6 - v.co.z) * 0.6
bm.to_mesh(mask.data); bm.free()
slit = box('eye', (0.17, 0.06, 0.035), (0, -0.2, 1.72), eye, bevel=0.012, segs=2)
bpy.ops.mesh.primitive_torus_add(major_radius=0.25, minor_radius=0.075, major_segments=20, minor_segments=8, location=(0, -0.02, 1.47))
sc = bpy.context.active_object; sc.data.materials.append(scarf_m); sc.scale = (1.05, 0.95, 1.1); apply_all(sc)
for p in sc.data.polygons: p.use_smooth = True
tails = [tube('scarf_tail', [(sd * 0.18, -0.15, 1.45), (sd * 0.22, -0.22, 1.25), (sd * 0.24, -0.24, 1.0)], [0.07, 0.065, 0.05], scarf_m, segs=8, ellipse=[(1, 0.3)] * 3, up=(0, -1, 0)) for sd in (1, -1)]
put(body, robe, hood, face, mask, slit, sc, *tails, name='caster_body')
for sd, nm in ((1, 'armL'), (-1, 'armR')):
    # forearms raised forward, open palms cupped under the orb
    piv = node(nm, (sd * 0.26, 0, 1.4), parent=body)
    sl = tube('sleeve', [(sd * 0.26, 0, 1.4), (sd * 0.33, -0.14, 1.24), (sd * 0.27, -0.3, 1.22)], [0.1, 0.12, 0.155], robe_m, segs=12, cap1=False)
    finish(sl, solid=0.02)
    hand = sphere('hand', 0.07, (sd * 0.2, -0.42, 1.27), skin_m, scale=(1.1, 1.2, 0.5), rot=(0, sd * 25, 0), segs=10, rings=6)
    fingers = [tube('finger', [(sd * 0.2 + dx, -0.46, 1.28), (sd * (0.19 + dx * 1.2) , -0.53, 1.33)], 0.017, skin_m, segs=5) for dx in (-0.035, 0, 0.035)]
    put(piv, sl, hand, *fingers, name=nm + '_mesh')
orb = node('orb', (0, -0.62, 1.45), parent=body)
o1 = ico('orb_core', 0.15, (0, -0.62, 1.45), glow, sub=1)
put(orb, o1)
export('caster', root)

# ================================================================ Glass Warden (~3.9 m)
reset()
sand, sand2, glass, glass2 = mat('stone', 0xe0c9a2), mat('stone_dark', 0xb8996f), mat('glass', 0xa8dcea), mat('glass_deep', 0x6fb3cf)
sash, eye, dark = mat('sash', 0xb8323c), mat('eye', 0x2b1b22), mat('joint', 0x56606e)
root = node('warden'); body = node('body', parent=root)
torso = lathe('torso', [(1.85, 0.36), (2.1, 0.46), (2.5, 0.6), (2.85, 0.64), (3.02, 0.5), (3.12, 0.26)], sand, segs=10, sy=0.68)
finish(torso, smooth=False)
abs_ = lathe('waist', [(1.55, 0.32), (1.9, 0.38)], glass, segs=10, sy=0.75); finish(abs_, smooth=False)
plate = lathe('plate', [(2.35, 0.42), (2.75, 0.5), (2.95, 0.38)], sand2, segs=10, sy=0.4, center=(0, -0.26, 0)); finish(plate, smooth=False)
sash_m = lathe('sash', [(1.25, 0.46), (1.4, 0.44), (1.55, 0.41), (1.68, 0.39)], sash, segs=20, sy=0.78)
bm = bmesh.new(); bm.from_mesh(sash_m.data)
for v in bm.verts:   # hanging cloth flaps front and back, pointed hems
    if v.co.z < 1.3:
        a = math.atan2(v.co.x, -v.co.y)
        v.co.z -= 0.6 * max(0, math.cos(a)) ** 4 + 0.45 * max(0, -math.cos(a)) ** 4 + 0.1 * max(0, math.cos(a * 3)) ** 8
bm.to_mesh(sash_m.data); bm.free(); finish(sash_m, solid=0.03, sub=1)
neck = lathe('neck', [(3.05, 0.13), (3.3, 0.12)], glass2, segs=8)
# crystal helmet: faceted glass head with a dark visor and a crown of ice spikes
head = ico('head', 0.4, (0, 0, 3.58), glass, scale=(0.8, 0.85, 1.25), sub=1)
jaw = ico('jaw', 0.26, (0, -0.06, 3.36), glass2, scale=(0.9, 0.9, 0.8), sub=1)
visor = box('eye', (0.4, 0.08, 0.07), (0, -0.32, 3.6), eye, bevel=0.025, segs=2)
crown = [cone('crown', r, 0.0, h, (x, 0.04, 3.82 + h / 2), glass if k else glass2, segs=5, rot=(-8, -x * 55, 0))
         for k, (x, h, r) in enumerate(((0, 0.95, 0.13), (-0.17, 0.62, 0.1), (0.17, 0.62, 0.1), (-0.3, 0.38, 0.07), (0.3, 0.38, 0.07)))]
shoulders = [ico('pauldron', 0.28, (sd * 0.72, 0, 2.97), sand2, scale=(1.1, 1.0, 0.75), sub=1) for sd in (1, -1)]
put(body, torso, abs_, plate, sash_m, neck, head, jaw, visor, *crown, *shoulders, name='warden_body')
for sd, nm in ((1, 'legL'), (-1, 'legR')):
    piv = node(nm, (sd * 0.3, 0, 1.55), parent=body)
    hipj = sphere('hipj', 0.17, (sd * 0.3, 0, 1.5), glass2, segs=10, rings=8)
    th = lathe('thigh', [(0.95, 0.16), (1.2, 0.21), (1.45, 0.19)], sand, segs=8, center=(sd * 0.32, 0, 0)); finish(th, smooth=False)
    kn = ico('knee', 0.15, (sd * 0.33, -0.05, 0.86), glass2, sub=1)
    sh = lathe('shin', [(0.2, 0.13), (0.45, 0.18), (0.75, 0.16)], glass, segs=8, center=(sd * 0.34, 0, 0)); finish(sh, smooth=False)
    ft = ico('foot', 0.22, (sd * 0.34, -0.1, 0.1), sand2, scale=(0.8, 1.4, 0.45), sub=1)
    put(piv, hipj, th, kn, sh, ft, name=nm + '_mesh')
ba = node('bladeArm', (0.92, 0, 2.85), parent=body)
up = lathe('upper', [(2.2, 0.14), (2.5, 0.16), (2.85, 0.15)], sand, segs=8, center=(0.92, 0, 0)); finish(up, smooth=False)
el = sphere('elbow', 0.12, (0.92, 0, 2.17), glass2, segs=10, rings=8)
fo = lathe('fore', [(1.72, 0.17), (1.95, 0.18), (2.12, 0.15)], glass, segs=8, center=(0.92, 0, 0)); finish(fo, smooth=False)
bl = tube('blade', [(0.92, 0, 1.85), (0.92, -0.02, 1.4), (0.92, -0.03, 0.75), (0.92, -0.02, 0.1)], [0.11, 0.13, 0.09, 0.005], glass, segs=4, ellipse=[(0.3, 1.4)] * 4, up=(0, -1, 0), smooth=False)
put(ba, up, el, fo, bl, name='bladeArm_mesh')
oa = node('offArm', (-0.92, 0, 2.85), parent=body)
up2 = lathe('upper', [(2.18, 0.14), (2.5, 0.16), (2.85, 0.15)], sand, segs=8, center=(-0.92, 0, 0)); finish(up2, smooth=False)
el2 = sphere('elbow', 0.12, (-0.92, 0, 2.14), glass2, segs=10, rings=8)
gaunt = box('gauntlet', (0.34, 0.38, 0.55), (-0.93, 0, 1.78), sand2, bevel=0.09, segs=3)
cuff = box('cuff', (0.4, 0.44, 0.12), (-0.93, 0, 2.02), glass2, bevel=0.04, segs=2)
fist = ico('fist', 0.17, (-0.93, -0.02, 1.45), sand, sub=1)
put(oa, up2, el2, gaunt, cuff, fist, name='offArm_mesh')
export('warden', root)
print('EXPORTED enemies')
