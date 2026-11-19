"""Strut Blade and Moth (paper drone companion)."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy
from mathutils import Vector
from lib import *

OUTDIR = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp'

def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None); e.location = loc
    bpy.context.scene.collection.objects.link(e)
    if parent: e.parent = parent
    return e

def parent_keep(child, parent):
    child.parent = parent; child.matrix_parent_inverse = parent.matrix_world.inverted()

# ------------------------------------------------------------------ Strut Blade (grip at origin, blade +Z)
reset()
cream, crimson, brass, grip_c = mat('blade', 0xf4ecdc), mat('edge', 0xc8323f), mat('brass', 0xd6a446), mat('grip', 0xa52a35)
root = empty('blade')
# blade: lens-shaped section, tapering to a point
pts = [(0, 0, 0.2), (0, 0, 0.5), (0, 0, 0.85), (0, 0, 1.0), (0, 0, 1.07)]
bl = tube('blade_steel', pts, [0.032, 0.03, 0.026, 0.016, 0.001], cream, segs=8, ellipse=[(1, 0.24)] * 5, up=(0, 1, 0), smooth=False)
edge = tube('blade_edge', [(0.027, 0, 0.21), (0.025, 0, 0.6), (0.02, 0, 0.92), (0.009, 0, 1.03)], [0.006, 0.006, 0.005, 0.002], crimson, segs=6, ellipse=[(1, 1.4)] * 4, up=(0, 1, 0))
for i, z in enumerate((0.26, 0.31)):
    h = sphere('rivet', 0.008, (0, 0, z), mat('dark', 0x3a2a30), scale=(1, 2.2, 1), segs=8, rings=4)
guard = tube('guard', [(-0.11, 0, 0.13), (-0.095, 0, 0.19), (0, 0, 0.2), (0.095, 0, 0.19), (0.11, 0, 0.13)], 0.017, brass, segs=8, up=(0, 1, 0))
grip = lathe('grip', [(-0.05, 0.022), (0.0, 0.024), (0.1, 0.024), (0.18, 0.022)], grip_c, segs=10)
for z in (-0.01, 0.04, 0.09, 0.14):
    ring = lathe('wrap', [(z, 0.026), (z + 0.012, 0.026)], mat('grip_dark', 0x7d1f29), segs=10)
pommel = sphere('pommel', 0.032, (0, 0, -0.075), brass, scale=(1, 1, 0.85), segs=12, rings=8)
rib = tube('ribbon', [(0, 0.0, -0.1), (0.02, 0.02, -0.16), (0.05, 0.03, -0.22), (0.07, 0.025, -0.27)], [0.016, 0.016, 0.014, 0.01], crimson, segs=6, ellipse=[(1, 0.25)] * 4, up=(0, 1, 0))
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
b = join(parts, 'blade_mesh'); b.parent = root
export_glb(os.path.join(OUTDIR, 'blade.glb'), [root, b], anim=False)

# ------------------------------------------------------------------ Moth: folded paper drone (faces -Y)
reset()
paper, paper_sh, peach, peach2 = mat('paper', 0xf6efe0), mat('paper_fold', 0xe6dac4), mat('wing', 0xf3c6ae), mat('wing2', 0xf7dccb)
dot, brassm, pupil, lensm = mat('dot', 0xc8323f), mat('brass', 0xd6a446), mat('pupil', 0x1d1519), mat('iris', 0xf3e2b0)
glow = mat('lantern_glow', 0xffc35a, emissive=3.0)
root = empty('moth')
body_n = empty('body', parent=root)
# faceted diamond body: an 8-sided bicone, slightly long
b1 = cone('b_top', 0.11, 0.0, 0.16, (0, 0, 0.08), paper, segs=6, scale=(1, 0.8, 1))
b2 = cone('b_bot', 0.11, 0.0, 0.2, (0, 0, -0.1), paper_sh, segs=6, rot=(180, 0, 0), scale=(1, 0.8, 1))
# lens eye on the front
bpy.ops.mesh.primitive_torus_add(major_radius=0.05, minor_radius=0.016, major_segments=16, minor_segments=6, location=(0, -0.085, 0.0), rotation=(math.pi / 2, 0, 0))
ring = bpy.context.active_object; ring.data.materials.append(brassm); apply_all(ring)
for p in ring.data.polygons: p.use_smooth = True
iris = sphere('iris', 0.042, (0, -0.083, 0.0), lensm, scale=(1, 0.35, 1), segs=14, rings=6)
pup = sphere('pupil', 0.024, (0, -0.096, 0.0), pupil, scale=(1, 0.4, 1), segs=12, rings=6)
ants = [tube('ant', [(sd * 0.02, -0.02, 0.14), (sd * 0.05, -0.04, 0.24), (sd * 0.09, -0.02, 0.29)], 0.006, pupil, segs=5, cap1=False) for sd in (1, -1)]
tips = [sphere('anttip', 0.014, (sd * 0.09, -0.02, 0.29), pupil, segs=6, rings=4) for sd in (1, -1)]
for o in [b1, b2, ring, iris, pup] + ants + tips: parent_keep(o, body_n)
# wings: each a flat folded triangle with a small crease, pivot at the body edge
def wing(name, sd, verts, m, dot_at=None):
    piv = empty(name, (sd * 0.07, 0.0, 0.02), parent=body_n)
    vs = [(sd * v[0], v[1], v[2]) for v in verts]
    w = poly(name + '_m', vs, [(0, 1, 2), (0, 2, 3)], m, solidify=0.008)
    w.location = (0, 0, 0)
    parts = [w]
    if dot_at:
        d = sphere('dot', 0.03, (sd * dot_at[0], dot_at[1], dot_at[2]), dot, scale=(1, 1, 0.25), segs=10, rings=4, rot=(0, 0, 0))
        parts.append(d)
    for p in parts:
        p.data.transform(__import__('mathutils').Matrix.Translation(-Vector(piv.location)))
        p.parent = piv
    return piv
# fore wings (upper, large) and hind wings (lower, smaller); flat in the XZ plane, slightly swept back
fw = [(0.0, 0.0, 0.05), (0.26, 0.04, 0.24), (0.36, 0.06, 0.08), (0.17, 0.03, -0.02)]
hw = [(0.0, 0.02, -0.02), (0.17, 0.05, -0.04), (0.24, 0.06, -0.19), (0.07, 0.04, -0.13)]
for sd, suf in ((1, 'L'), (-1, 'R')):
    wing('wingF_' + suf, sd, fw, peach, dot_at=(0.24, 0.035, 0.13))
    wing('wingH_' + suf, sd, hw, peach2)
# lantern hanging under the tail on a short chain (pivot = 'lantern')
lan = empty('lantern', (0, 0, -0.2), parent=body_n)
chain = tube('chain', [(0, 0, -0.19), (0, 0, -0.26)], 0.006, brassm, segs=5)
cap = cone('lcap', 0.04, 0.012, 0.03, (0, 0, -0.27), brassm, segs=8, smooth=True)
globe = sphere('lglobe', 0.035, (0, 0, -0.31), glow, scale=(1, 1, 1.15), segs=12, rings=8)
cage = [tube('cage', [(0.036 * math.cos(a), 0.036 * math.sin(a), -0.285), (0.04 * math.cos(a), 0.04 * math.sin(a), -0.31), (0.034 * math.cos(a), 0.034 * math.sin(a), -0.34)], 0.005, brassm, segs=4) for a in [i * math.pi / 2 for i in range(4)]]
base_ = cone('lbase', 0.03, 0.038, 0.018, (0, 0, -0.35), brassm, segs=8, smooth=True)
for o in [chain, cap, globe, base_] + cage:
    o.data.transform(__import__('mathutils').Matrix.Translation(-Vector((0, 0, -0.2))))
    o.parent = lan
consolidate(root)
objs = [o for o in bpy.context.scene.objects]
export_glb(os.path.join(OUTDIR, 'moth.glb'), objs, anim=False)
print('EXPORTED props')
