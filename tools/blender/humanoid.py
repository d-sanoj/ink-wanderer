"""Shared humanoid skeleton (Wren + pilgrims) and basic body parts."""
import math
from mathutils import Vector
from lib import *

def skeleton(name='rig', s=1.0, wide=1.0):
    """Stylised ~1.72 m skeleton (big head). s scales height, wide scales shoulders/hips."""
    S = lambda x, y, z: (x * wide, y, z * s)
    bones = [
        ('hips', S(0, 0, 0.92), S(0, 0, 1.02), None),
        ('spine', S(0, 0, 1.02), S(0, 0, 1.16), 'hips'),
        ('chest', S(0, 0, 1.16), S(0, 0, 1.37), 'spine'),
        ('neck', S(0, 0, 1.37), S(0, 0, 1.45), 'chest'),
        ('head', S(0, 0, 1.45), S(0, 0, 1.76), 'neck'),
    ]
    for sd, suf in ((1, '.L'), (-1, '.R')):
        bones += [
            ('shoulder' + suf, S(0.04 * sd, 0, 1.33), S(0.17 * sd, 0, 1.345), 'chest'),
            ('upperarm' + suf, S(0.17 * sd, 0, 1.345), S(0.27 * sd, 0.01, 1.11), 'shoulder' + suf),
            ('forearm' + suf, S(0.27 * sd, 0.01, 1.11), S(0.335 * sd, -0.02, 0.90), 'upperarm' + suf),
            ('hand' + suf, S(0.335 * sd, -0.02, 0.90), S(0.355 * sd, -0.03, 0.80), 'forearm' + suf),
            ('thigh' + suf, S(0.095 * sd, 0, 0.88), S(0.10 * sd, -0.015, 0.48), 'hips'),
            ('shin' + suf, S(0.10 * sd, -0.015, 0.48), S(0.10 * sd, 0.015, 0.095), 'thigh' + suf),
            ('foot' + suf, S(0.10 * sd, 0.015, 0.095), S(0.10 * sd, -0.12, 0.03), 'shin' + suf),
            # controls (not exported)
            ('ik_foot' + suf, S(0.10 * sd, 0.015, 0.095), S(0.10 * sd, -0.12, 0.03), None, False),
            ('pole_knee' + suf, S(0.10 * sd, -0.8, 0.5), S(0.10 * sd, -0.8, 0.6), None, False),
        ]
    # sockets for the sword (deforming flag so they export; they carry no weights)
    bones += [
        ('socket_hand.R', S(-0.345, -0.035, 0.85), S(-0.345, -0.135, 0.85), 'hand.R'),
        ('socket_back', S(-0.14, 0.235, 1.30), S(-0.22, 0.25, 1.45), 'chest'),
        ('scarf1', S(0.05, 0.12, 1.39), S(0.09, 0.2, 1.27), 'chest'),
        ('scarf2', S(0.09, 0.2, 1.27), S(0.13, 0.27, 1.13), 'scarf1'),
        ('scarf3', S(0.13, 0.27, 1.13), S(0.16, 0.32, 1.0), 'scarf2'),
    ]
    arm = armature(name, bones)
    ik_chain(arm, 'shin.L', 'ik_foot.L', 'pole_knee.L', copy_rot='foot.L')
    ik_chain(arm, 'shin.R', 'ik_foot.R', 'pole_knee.R', copy_rot='foot.R')
    return arm

ARM_BONES = lambda sd: ['shoulder' + sd, 'upperarm' + sd, 'forearm' + sd]

def head(arm, m_skin, m_eye, s=1.0, cz=1.58, eyes_y=None, brow=None, mouth=True):
    """Round head with dot eyes, small nose, optional brows. Returns list of parts (rigid to head)."""
    parts = []
    h = sphere('head', 0.14, (0, -0.005, cz * s), m_skin, scale=(1.0, 0.96, 1.07), segs=20, rings=12)
    parts.append(h)
    for sd in (1, -1):
        e = sphere('eye', 0.02, (sd * 0.05, -0.128, (cz - 0.005) * s), m_eye, scale=(0.75, 0.45, 1.25), segs=10, rings=6)
        parts.append(e)
        if brow:
            b = box('brow', (0.045, 0.012, 0.012), (sd * 0.052, -0.13, (cz + 0.04) * s), brow, rot=(0, sd * 8, 0), bevel=0.005, segs=2)
            parts.append(b)
    parts.append(sphere('nose', 0.016, (0, -0.142, (cz - 0.03) * s), m_skin, scale=(0.9, 0.8, 1.0), segs=8, rings=6))
    if mouth:
        parts.append(box('mouth', (0.03, 0.01, 0.006), (0, -0.133, (cz - 0.065) * s), m_eye, bevel=0.003, segs=2))
    for p in parts: skin(p, arm, rigid='head')
    return parts

def mitten(arm, sd, m, s=1.0, wide=1.0):
    """Chunky glove: rounded palm block + thumb, rigid to hand bone."""
    suf = '.L' if sd > 0 else '.R'
    hb = arm.data.bones['hand' + suf]
    c = (hb.head_local + hb.tail_local) * 0.5
    palm = sphere('palm', 0.05, c + Vector((0.0, -0.005, -0.005)), m, scale=(0.75, 1.0, 1.05), segs=12, rings=8)
    thumb = sphere('thumb', 0.022, c + Vector((-sd * 0.02, -0.04, 0.01)), m, scale=(1, 1, 1.4), segs=8, rings=6)
    cuff = lathe('cuff', [(-0.03, 0.045), (0.03, 0.05)], m, segs=12, center=hb.head_local + Vector((0, 0, 0.0)))
    for p in (palm, thumb, cuff): skin(p, arm, rigid='hand' + suf)
    return [palm, thumb, cuff]

def limb(name, arm, a, b, r0, r1, m, bones, segs=12, mid=None, ell=(1, 1), n=6):
    """Rounded tube between bone joints a->b (positions), radii r0->r1 with optional mid bulge."""
    a, b = Vector(a), Vector(b)
    pts, rr = [], []
    for i in range(n + 1):
        u = i / n
        pts.append(a.lerp(b, u))
        r = r0 + (r1 - r0) * u
        if mid: r += mid * math.sin(u * math.pi)
        rr.append(r)
    o = tube(name, pts, rr, m, segs=segs, ellipse=[ell] * len(pts))
    skin(o, arm, bones=bones)
    return o

def bone_pt(arm, name, end='head'):
    b = arm.data.bones[name]
    return (b.head_local if end == 'head' else b.tail_local).copy()

def boot(arm, sd, m, m_sole, s=1.0, top=0.36, r=0.068, cuff=0.084):
    suf = '.L' if sd > 0 else '.R'
    ank = bone_pt(arm, 'shin' + suf, 'tail')
    x = ank.x
    shaft = lathe('bootshaft', [(0.06 * s, r), (0.2 * s, r * 0.98), ((top - 0.04) * s, r * 1.02), (top * s, cuff), ((top + 0.02) * s, cuff * 0.9)],
                  m, segs=14, center=(x, ank.y + 0.005, 0), sy=1.1)
    skin(shaft, arm, rigid='shin' + suf)
    # foot: rounded wedge
    foot = box('bootfoot', (0.11, 0.24, 0.1), (x, ank.y - 0.065, 0.055), m, bevel=0.04, segs=3)
    sole = box('sole', (0.115, 0.245, 0.03), (x, ank.y - 0.065, 0.015), m_sole, bevel=0.012, segs=2)
    for p in (foot, sole): skin(p, arm, rigid='foot' + suf)
    return [shaft, foot, sole]
