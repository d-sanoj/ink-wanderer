"""The Dune Leviathan: head (with three pairs of hooked mandibles on hinges) and a unit body segment.
Both face -Y in Blender (+Z in three.js); src/combat/Boss.js strings segments along a curve."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector, Matrix, Euler
from lib import *

OUTDIR = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp'
def export(name, root):
    export_glb(os.path.join(OUTDIR, name + '.glb'), [root] + list(root.children_recursive), anim=False)

ROSE, ROSE_D, SAND, SAND_D, SPIKE, BONE = 0xb86a72, 0x8e4c5a, 0xe9cfa6, 0xcdae84, 0x3c2c3e, 0xf1e2c4

# ---------------------------------------------------------------- unit segment (radius ~1)
reset()
rose, rose_d, sand, spike = mat('plate', ROSE), mat('plate_dark', ROSE_D), mat('belly', SAND), mat('spike', SPIKE)
root = node('leviathan_seg')
core = sphere('core', 1.0, (0, 0, 0), sand, scale=(1.0, 1.1, 0.92), segs=18, rings=12)
# overlapping armour plate: upper ~60% of a slightly larger, longer shell, trailing edge flared
shell = sphere('shell', 1.07, (0, 0.06, 0.05), rose, scale=(1.0, 1.12, 0.95), segs=18, rings=12)
bm = bmesh.new(); bm.from_mesh(shell.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.42], context='VERTS')
for v in bm.verts:
    if v.co.y > 0.5: v.co.z += (v.co.y - 0.5) * 0.25   # flare at the back so plates overlap like scales
bm.to_mesh(shell.data); bm.free(); finish(shell, solid=0.05)
# side plate band (darker) and a dorsal spike
band = lathe('band', [(-0.5, 1.02), (0.5, 1.02)], rose_d, segs=18, sx=1.0, sy=0.92)
transform(band, rot=(90, 0, 0))
bm = bmesh.new(); bm.from_mesh(band.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.15 or v.co.z > 0.55], context='VERTS')
bm.to_mesh(band.data); bm.free(); finish(band, solid=0.04)
sp = cone('dorsal', 0.2, 0.0, 0.75, (0, 0.2, 1.25), spike, segs=5, rot=(25, 0, 0))
put(root, core, shell, band, sp, name='seg_mesh')
export('leviathan_seg', root)

# ---------------------------------------------------------------- head
reset()
rose, rose_d, sand, spike = mat('plate', ROSE), mat('plate_dark', ROSE_D), mat('belly', SAND), mat('spike', SPIKE)
bone_m, mouth, eye, cage = mat('mandible', BONE), mat('mouth', 0x2a141c), mat('eye', 0xf2c14e, emissive=2.5), mat('cage', 0x2a2230)
root = node('leviathan_head')
# blunt armoured skull along -Y (front = -Y), slightly wider than tall
skull = tube('skull', [(0, 1.6, 0.1), (0, 0.6, 0.15), (0, -0.8, 0.1), (0, -2.0, 0.0), (0, -2.55, -0.05), (0, -2.75, -0.05)],
             [2.1, 2.35, 2.3, 2.05, 1.75, 1.2], sand, segs=20, ellipse=[(1.0, 0.9)] * 6, up=(0, 0, 1))
soft(skull) if False else finish(skull)
# top armour: overlapping plates on the upper half
plates = []
for i, (y, r) in enumerate(((1.0, 2.5), (-0.2, 2.45), (-1.3, 2.25), (-2.2, 1.95))):
    p = sphere('hplate', r, (0, y, 0.18), rose if i % 2 == 0 else rose_d, scale=(1.0, 0.55, 0.92), segs=20, rings=12)
    bm = bmesh.new(); bm.from_mesh(p.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.15 + abs(v.co.x) * 0.05], context='VERTS')
    bm.to_mesh(p.data); bm.free(); finish(p, solid=0.08)
    plates.append(p)
# brow ridge over the eyes
brow = tube('brow', [(-1.6, -2.05, 1.05), (-0.6, -2.4, 1.35), (0.6, -2.4, 1.35), (1.6, -2.05, 1.05)], 0.28, rose_d, segs=10)
eyes = [sphere('eye', 0.26, (sd * 1.35, -2.25, 0.75), eye, scale=(0.8, 0.6, 1.0), segs=12, rings=8) for sd in (1, -1)]
# round mouth (dark disc set into the snout) with a lip ring
mouth_d = sphere('mouthd', 1.15, (0, -2.72, -0.15), mouth, scale=(1.0, 0.25, 0.9), segs=20, rings=10)
bpy.ops.mesh.primitive_torus_add(major_radius=1.18, minor_radius=0.2, major_segments=24, minor_segments=8, location=(0, -2.72, -0.15), rotation=(math.pi / 2, 0, 0))
lip = bpy.context.active_object; lip.scale = (1.0, 1.0, 0.9); lip.data.materials.append(rose_d); apply_all(lip)
for p in lip.data.polygons: p.use_smooth = True
# frill: fan of dark spikes behind the head
frill = []
for i in range(7):
    a = (i - 3) * 0.38
    base = Vector((math.sin(a) * 2.0, 1.2, 0.6 + math.cos(a) * 1.4))
    tip = base + Vector((math.sin(a) * 1.6, 1.1, math.cos(a) * 1.9))
    frill.append(tube('frill', [base, base.lerp(tip, 0.5), tip], [0.42, 0.28, 0.02], spike, segs=6, smooth=False))
# lantern cage on the crown (the crystal itself is a glowing mesh added in code)
bars = []
cz, cy = 2.45, -0.6
for k in range(6):
    a = k * math.pi / 3
    bars.append(tube('bar', [(0.62 * math.cos(a), cy + 0.62 * math.sin(a), cz - 0.75), (0.82 * math.cos(a), cy + 0.82 * math.sin(a), cz), (0.4 * math.cos(a), cy + 0.4 * math.sin(a), cz + 0.85)], 0.07, cage, segs=5))
ringb = lathe('cage_base', [(cz - 0.9, 0.8), (cz - 0.7, 0.75)], cage, segs=16, center=(0, cy, 0))
ringt = sphere('cage_top', 0.18, (0, cy, cz + 0.9), cage, segs=8, rings=6)
put(root, skull, *plates, brow, *eyes, mouth_d, lip, *frill, *bars, ringb, ringt, name='head_mesh')
# three pairs of hooked mandibles around the mouth: top, middle (sides), bottom
for k, ang in enumerate((-35, 35, -95, 95, -150, 150)):   # degrees from the top, around the -Y axis
    a = math.radians(ang)
    rim = Vector((math.sin(a) * 1.2, -2.75, -0.15 + math.cos(a) * 1.08))
    outer = node('jaw%d' % k, rim, parent=root)
    outer.rotation_euler = Euler((0, a, 0))      # local +Z now points radially outward from the mouth
    hinge = bpy.data.objects.new('jaw%d_hinge' % k, None); bpy.context.scene.collection.objects.link(hinge); hinge.parent = outer
    L = 2.3 if k < 4 else 1.9
    # built in hinge-local space: base at origin, curving forward (-Y) and hooking inward (-Z)
    pts = [(0, 0.15, 0.05), (0, -L * 0.35, 0.25), (0, -L * 0.7, 0.15), (0, -L * 0.95, -0.25), (0, -L * 1.02, -0.6)]
    jm = tube('mandible', pts, [0.36, 0.32, 0.24, 0.13, 0.02], bone_m, segs=8, ellipse=[(0.75, 1.0)] * 5, up=(0, 0, 1))
    jm.parent = hinge
export('leviathan_head', root)
print('EXPORTED leviathan')
