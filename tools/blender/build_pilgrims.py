"""Desert pilgrims (NPCs). Run: blender -b -P tools/blender/build_pilgrims.py -- public/models [variant]
Each variant is a robed humanoid on the shared skeleton with idle/talk/wave clips."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
import bpy, bmesh
from mathutils import Vector
from lib import *
from humanoid import *
import anims

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['/tmp']
OUTDIR = args[0]
ONLY = args[1:] 

def robe_w(co):
    z = co.z
    if z > 1.16: return {'chest': 1.0}
    if z > 0.98: k = (z - 0.98) / 0.18; return {'chest': k, 'spine': 1 - k}
    if z > 0.88: k = (z - 0.88) / 0.1; return {'spine': k, 'hips': 1 - k}
    side = 'thigh.L' if co.x > 0 else 'thigh.R'
    k = max(0.0, min(1.0, (0.88 - z) / 0.45)) * 0.55 * min(1.0, abs(co.x) / 0.1)
    return {'hips': 1 - k, side: k}

def hood_mesh(m, cz=1.615, peak=0.25, open_w=0.16):
    hood = sphere('hood', 0.19, (0, 0.025, cz), m, scale=(1.0, 1.02, 1.08), segs=24, rings=14)
    bm = bmesh.new(); bm.from_mesh(hood.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.02 and v.co.z < cz + 0.095 and abs(v.co.x) < open_w) or v.co.z < 1.43], context='VERTS')
    for v in bm.verts:
        if v.co.z > cz + 0.085 and v.co.y > 0.0: v.co.z += v.co.y * peak
    bm.to_mesh(hood.data); bm.free(); finish(hood, solid=0.02, sub=1)
    return hood

def robe(arm, M, P, col, hem=0.07, flare=0.27, top=1.4, sleeve=None, sash=None):
    prof = [(hem, flare), (0.35, flare * 0.86), (0.7, 0.19), (0.92, 0.165), (1.1, 0.16), (1.25, 0.175), (1.34, 0.165), (top, 0.08)]
    r = lathe('robe', prof, col, segs=22, sy=0.82); finish(r, sub=1)
    P.append(skin(r, arm, fn=robe_w))
    for sd in (1, -1):
        s = '.L' if sd > 0 else '.R'
        sh, el, wr = bone_pt(arm, 'upperarm' + s), bone_pt(arm, 'forearm' + s), bone_pt(arm, 'hand' + s)
        P.append(limb('sleeve_up', arm, sh + Vector((-sd * 0.01, 0, 0.01)), el, 0.07, 0.065, sleeve or col, ['shoulder' + s, 'upperarm' + s, 'forearm' + s], mid=0.004))
        P.append(limb('sleeve_lo', arm, el, wr + Vector((0, 0, 0.02)), 0.065, 0.088, sleeve or col, ['upperarm' + s, 'forearm' + s, 'hand' + s]))
        P.append(skin(sphere('shoulder', 0.085, sh + Vector((-sd * 0.02, 0, -0.005)), sleeve or col, scale=(1.1, 1.0, 0.9), segs=14, rings=8), arm, bones=['chest', 'upperarm' + s]))
        P.extend(mitten(arm, sd, M['skin']))
        # feet peeking out under the hem
        an = bone_pt(arm, 'shin' + s, 'tail')
        P.append(skin(box('shoe', (0.1, 0.2, 0.07), (an.x, an.y - 0.07, 0.04), M['shoe'], bevel=0.03, segs=3), arm, rigid='foot' + s))
    if sash:
        b = lathe('sash', [(0.86, 0.172), (0.97, 0.17)], sash, segs=20, sy=0.84)
        knot = sphere('knot', 0.04, (0.08, -0.14, 0.9), sash, segs=10, rings=6)
        tail = tube('sash_tail', [(0.09, -0.15, 0.89), (0.11, -0.17, 0.72), (0.12, -0.18, 0.6)], [0.035, 0.035, 0.03], sash, segs=8, ellipse=[(1, 0.35)] * 3, up=(0, -1, 0))
        P += [skin(b, arm, rigid='hips'), skin(knot, arm, rigid='hips'), skin(tail, arm, bones=['hips', 'thigh.L'])]
    P.append(skin(lathe('neck', [(1.36, 0.05), (1.5, 0.045)], M['skin'], segs=10), arm, bones=['neck', 'head']))

def held(arm, P, parts, bone='hand.R'):
    for p in parts: P.append(skin(p, arm, rigid=bone))

def build(name, C, extra):
    reset()
    M = {k: mat(k, v) for k, v in C.items()}
    arm = skeleton(name + '_rig')
    P = []
    P += head(arm, M['skin'], M['eye'], brow=M.get('hair', M['eye']))
    extra(arm, M, P)
    body = bind_all(arm, P, name)
    A = Animator(arm)
    anims.make_all(A, combat=False)
    A.bake_all()
    out = os.path.join(OUTDIR, name + '.glb')
    export_glb(out, [arm, body])
    print('EXPORTED', out, len(body.data.vertices), 'verts')

hr = lambda arm, s: bone_pt(arm, 'hand' + s)

# ---- Elder: sand robe, wide straw cone hat, grey hair, staff with a bell
def elder(arm, M, P):
    robe(arm, M, P, M['robe'], sash=M['sash'])
    hair = sphere('hair', 0.148, (0, 0.012, 1.6), M['hair'], segs=18, rings=10)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.05 or v.co.z < 1.5], context='VERTS'); bm.to_mesh(hair.data); bm.free(); finish(hair, solid=0.01)
    hat = lathe('hat', [(1.69, 0.36), (1.72, 0.33), (1.76, 0.2), (1.9, 0.02)], M['straw'], segs=24, cap0=True)
    band = lathe('hatband', [(1.735, 0.27), (1.76, 0.21)], M['sash'], segs=24)
    P += [skin(hair, arm, rigid='head'), skin(hat, arm, rigid='head'), skin(band, arm, rigid='head')]
    h = hr(arm, '.R'); x, y = h.x - 0.01, h.y - 0.04
    staff = tube('staff', [(x, y, 0.02), (x, y, 1.0), (x - 0.01, y, 1.78), (x - 0.06, y, 1.86)], [0.02, 0.022, 0.02, 0.018], M['wood'], segs=8)
    bell = lathe('bell', [(1.68, 0.05), (1.72, 0.045), (1.77, 0.02)], M['brass'], segs=12, center=(x - 0.08, y, 0))
    ribbon = tube('ribbon', [(x, y, 1.6), (x + 0.03, y + 0.03, 1.48), (x + 0.02, y + 0.06, 1.36)], [0.018] * 3, M['sash'], segs=6, ellipse=[(1, 0.3)] * 3, up=(1, 0, 0))
    held(arm, P, [staff, bell, ribbon])

# ---- Merchant: terracotta robe, saffron apron, headband over dark hair, pot-frame on the back
def merchant(arm, M, P):
    robe(arm, M, P, M['robe'], sash=None, flare=0.3)
    hair = sphere('hair', 0.152, (0, 0.012, 1.6), M['hair'], scale=(1.0, 1.0, 1.02), segs=18, rings=10)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.06 and v.co.z < 1.66) or v.co.z < 1.47], context='VERTS'); bm.to_mesh(hair.data); bm.free(); finish(hair, solid=0.012)
    band = lathe('headband', [(1.655, 0.157), (1.69, 0.152)], M['robe'], segs=20)
    apron = lathe('apron', [(0.3, 0.29), (0.5, 0.25), (0.75, 0.2), (0.95, 0.178)], M['sash'], segs=28, sy=0.86)
    bm = bmesh.new(); bm.from_mesh(apron.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > -0.06 - 0.0 * v.co.z or abs(v.co.x) > 0.15], context='VERTS'); bm.to_mesh(apron.data); bm.free(); finish(apron, solid=0.012)
    belt = lathe('belt', [(0.93, 0.168), (0.98, 0.166)], M['wood'], segs=20, sy=0.84)
    P += [skin(hair, arm, rigid='head'), skin(band, arm, rigid='head'), skin(apron, arm, fn=robe_w), skin(belt, arm, rigid='hips')]
    # backpack frame with pots
    fr = []
    for sx in (-1, 1):
        fr.append(tube('frame', [(sx * 0.17, 0.2, 0.75), (sx * 0.17, 0.21, 2.0)], 0.018, M['wood'], segs=6))
    for z in (0.85, 1.25, 1.75): fr.append(tube('rung', [(-0.18, 0.21, z), (0.18, 0.21, z)], 0.016, M['wood'], segs=6))
    pots = [lathe('pot', [(z0, 0.02), (z0 + 0.04 * k2, 0.1 * k2), (z0 + 0.14 * k2, 0.11 * k2), (z0 + 0.22 * k2, 0.05 * k2), (z0 + 0.25 * k2, 0.06 * k2)], M[mn], segs=14, center=(cx, cy, 0))
            for (cx, cy, z0, k2, mn) in ((-0.1, 0.34, 1.7, 1.15, 'pot'), (0.11, 0.34, 1.7, 0.85, 'brass'), (0.12, 0.36, 1.9, 0.65, 'brass'), (0.0, 0.33, 1.27, 1.0, 'pot'))]
    roll = tube('roll', [(-0.2, 0.3, 0.9), (0.2, 0.3, 0.9)], 0.08, M['cloth'], segs=12)
    for p in fr + pots + [roll]: P.append(skin(p, arm, rigid='chest'))
    st = [tube('strap', [(sx * 0.12, -0.1, 1.34), (sx * 0.15, -0.14, 1.15), (sx * 0.16, -0.1, 0.98)], 0.016, M['wood'], segs=6, ellipse=[(1, 0.4)] * 3, up=(0, -1, 0)) for sx in (-1, 1)]
    for p in st: P.append(skin(p, arm, bones=['chest', 'spine']))

# ---- Courier (small): teal tunic + short cape, teal trousers, brown boots, blue scarf, knit cap
def courier(arm, M, P):
    robe(arm, M, P, M['robe'], hem=0.5, flare=0.2, sleeve=M['robe'], sash=None)
    belt = lathe('belt', [(0.9, 0.168), (0.95, 0.166)], M['belt'], segs=20, sy=0.84)
    P.append(skin(belt, arm, rigid='hips'))
    for sd in (1, -1):
        s = '.L' if sd > 0 else '.R'
        hp, kn, an = bone_pt(arm, 'thigh' + s), bone_pt(arm, 'shin' + s), bone_pt(arm, 'shin' + s, 'tail')
        P.append(limb('leg', arm, hp, kn, 0.075, 0.064, M['pants'], ['hips', 'thigh' + s, 'shin' + s]))
        P.append(limb('calf', arm, kn, an + Vector((0, 0, 0.1)), 0.064, 0.058, M['pants'], ['thigh' + s, 'shin' + s]))
        P.extend(boot(arm, sd, M['boot'], M['shoe'], top=0.3))
    cape = lathe('cape', [(1.0, 0.27), (1.15, 0.24), (1.3, 0.2), (1.4, 0.13)], M['cape'], segs=22, sy=0.88)
    finish(cape, solid=0.015, sub=1)
    P.append(skin(cape, arm, fn=lambda co: {'chest': 1.0} if co.z > 1.18 else {'chest': 0.7, 'spine': 0.3}))
    cap = sphere('cap', 0.158, (0, 0.01, 1.63), M['cap'], scale=(1, 1, 0.92), segs=18, rings=10)
    bm = bmesh.new(); bm.from_mesh(cap.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 1.66 - max(0, v.co.y) * 0.4], context='VERTS'); bm.to_mesh(cap.data); bm.free(); finish(cap, solid=0.012)
    cband = lathe('capband', [(1.645, 0.158), (1.69, 0.158)], M['belt'], segs=20, sy=0.98)
    hair = sphere('hair', 0.148, (0, 0.012, 1.6), M['hair'], segs=18, rings=10)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.05 or v.co.z < 1.52], context='VERTS'); bm.to_mesh(hair.data); bm.free(); finish(hair, solid=0.01)
    P += [skin(cap, arm, rigid='head'), skin(cband, arm, rigid='head'), skin(hair, arm, rigid='head')]
    bpy.ops.mesh.primitive_torus_add(major_radius=0.11, minor_radius=0.05, major_segments=20, minor_segments=8, location=(0, -0.005, 1.41))
    w = bpy.context.active_object; w.scale = (1.1, 0.95, 1.2); w.data.materials.append(M['scarf']); apply_all(w)
    for p in w.data.polygons: p.use_smooth = True
    tail = tube('scarf_t', [(-0.08, -0.08, 1.42), (-0.2, -0.02, 1.38), (-0.32, 0.06, 1.33), (-0.42, 0.12, 1.3)], [0.05, 0.05, 0.048, 0.04], M['scarf'], segs=8, ellipse=[(1, 0.3)] * 4, up=(0, 0, 1))
    P += [skin(w, arm, bones=['chest', 'neck']), skin(tail, arm, rigid='chest')]

# ---- Keeper: rose hooded robe, brass water jug at the hip
def keeper(arm, M, P):
    robe(arm, M, P, M['robe'], sash=M['sash'])
    hood = hood_mesh(M['robe'])
    hair = sphere('hair', 0.148, (0, 0.012, 1.6), M['hair'], segs=18, rings=10)
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < -0.05 and v.co.z < 1.64) or v.co.z < 1.52], context='VERTS'); bm.to_mesh(hair.data); bm.free(); finish(hair, solid=0.01)
    P += [skin(hood, arm, rigid='head'), skin(hair, arm, rigid='head')]
    h = hr(arm, '.L')
    jug = lathe('jug', [(0.0, 0.03), (0.05, 0.11), (0.16, 0.12), (0.26, 0.06), (0.32, 0.04), (0.35, 0.055)], M['brass'], segs=16, center=(h.x + 0.1, h.y - 0.02, 0.62))
    handle = tube('jughandle', [(h.x + 0.02, h.y - 0.02, 0.92), (h.x + 0.0, h.y - 0.02, 0.86), (h.x + 0.03, h.y - 0.02, 0.76)], 0.014, M['brass'], segs=6)
    held(arm, P, [jug, handle], 'hand.L')

# ---- Sage: deep blue robe, bald head, big white beard, white diagonal sash and belt
def sage(arm, M, P):
    robe(arm, M, P, M['robe'], sash=None, flare=0.29)
    beard = sphere('beard', 0.12, (0, -0.075, 1.47), M['hair'], scale=(1.15, 0.75, 1.25), segs=14, rings=10)
    bm = bmesh.new(); bm.from_mesh(beard.data)
    for v in bm.verts:
        if v.co.z < 1.42: v.co.x *= 0.6 + (v.co.z - 1.32) * 4; v.co.z -= 0.04
    bm.to_mesh(beard.data); bm.free()
    must = sphere('mustache', 0.055, (0, -0.135, 1.53), M['hair'], scale=(1.5, 0.55, 0.55), segs=10, rings=6)
    brows = [sphere('brow', 0.025, (sd * 0.052, -0.125, 1.625), M['hair'], scale=(1.6, 0.6, 0.6), segs=8, rings=6) for sd in (1, -1)]
    for p in [beard, must] + brows: P.append(skin(p, arm, rigid='head'))
    sash = tube('sash', [(0.16, -0.12, 1.36), (0.0, -0.17, 1.15), (-0.16, -0.16, 0.95), (-0.18, -0.1, 0.9)], 0.05, M['sash'], segs=8, ellipse=[(1, 0.25)] * 4, up=(0, -1, 0))
    sash_b = tube('sash_b', [(0.16, 0.1, 1.36), (0.0, 0.16, 1.15), (-0.18, 0.1, 0.92)], 0.05, M['sash'], segs=8, ellipse=[(1, 0.25)] * 3, up=(0, 1, 0))
    belt = lathe('belt', [(0.88, 0.17), (0.95, 0.168)], M['sash'], segs=20, sy=0.84)
    P += [skin(sash, arm, bones=['chest', 'spine']), skin(sash_b, arm, bones=['chest', 'spine']), skin(belt, arm, rigid='hips')]

BASE = dict(eye=0x1d1519, shoe=0x5a3a2a)
VARIANTS = {
    'pilgrim_elder': (dict(BASE, skin=0xe2b48c, hair=0xd8d2c8, robe=0xe3cfa3, sash=0x8a6fb5, straw=0xe9c46a, wood=0x7a5236, brass=0xd6a446), elder),
    'pilgrim_merchant': (dict(BASE, skin=0xe8b48e, hair=0x3a2a24, robe=0xc8643f, sash=0xf0b23e, wood=0x7a5236, pot=0xb05a3a, brass=0xd6a446, cloth=0x3f7f9a), merchant),
    'pilgrim_courier': (dict(BASE, skin=0xf1c6a0, hair=0x4a2e24, robe=0x2f8c8a, cape=0x2a7a78, cap=0x9a8a78, scarf=0x2f7fd0, belt=0x5a3a2a, pants=0x23686a, boot=0x8a5a36), courier),
    'pilgrim_keeper': (dict(BASE, skin=0xd9a27c, hair=0x2a1f26, robe=0xc97a86, sash=0xf2e3c8, brass=0xd6a446), keeper),
    'pilgrim_sage': (dict(BASE, skin=0xe6bf96, hair=0xf4f0e8, robe=0x2f4f8f, sash=0xf2ece0), sage),
}
for n, (C, fn) in VARIANTS.items():
    if ONLY and n not in ONLY: continue
    build(n, C, fn)
