"""Humanoid animation library. Poses are dicts bone -> (rx, ry, rz) degrees in armature rest axes,
plus 'hips' {'rot','loc'} and IK foot controls {'loc','rot'} (metres, armature space deltas).
Axes: +X rot swings a hanging limb backward, +Z turns the body to its left, y<0 is forward."""
import math
from mathutils import Euler, Quaternion
D = math.pi / 180

def qlerp(a, b, k):
    # Linear Euler interpolation: swings authored as rz sweeps stay level (slerp would dip the arm).
    return tuple(x + (y - x) * k for x, y in zip(a, b))

def qslerp(a, b, k):
    """Slerp between two rest-axis Euler triples (degrees), so big swings travel the short way."""
    qa = Euler([x * D for x in a], 'XYZ').to_quaternion(); qb = Euler([x * D for x in b], 'XYZ').to_quaternion()
    e = qa.slerp(qb, k).to_euler('XYZ')
    return (e.x / D, e.y / D, e.z / D)

def ss(x): x = max(0.0, min(1.0, x)); return x * x * (3 - 2 * x)
def lerp(a, b, k): return a + (b - a) * k
def sd_suffix(sd): return '.L' if sd > 0 else '.R'

def blend(p, q, k):
    out = {}
    for key in set(p) | set(q):
        a, b = p.get(key), q.get(key)
        if isinstance(a, dict) or isinstance(b, dict):
            a = a or {}; b = b or {}
            d = {}
            if isinstance(a, tuple): a = {'rot': a}
            if isinstance(b, tuple): b = {'rot': b}
            d['loc'] = tuple(lerp(x, y, k) for x, y in zip(a.get('loc', (0, 0, 0)), b.get('loc', (0, 0, 0))))
            d['rot'] = qlerp(a.get('rot', (0, 0, 0)), b.get('rot', (0, 0, 0)), k)
            out[key] = d
        else:
            a = a or (0, 0, 0); b = b or (0, 0, 0)
            out[key] = qlerp(a, b, k)
    return out

def add(p, q):
    out = dict(p)
    for k, v in q.items():
        if k in out and not isinstance(v, dict) and not isinstance(out[k], dict):
            out[k] = tuple(a + b for a, b in zip(out[k], v))
        elif k in out and isinstance(v, dict):
            d = dict(out[k]) if isinstance(out[k], dict) else {'rot': out[k]}
            for f in ('rot', 'loc'):
                if f in v: d[f] = tuple(a + b for a, b in zip(d.get(f, (0, 0, 0)), v[f]))
            out[k] = d
        else: out[k] = v
    return out

def keyed(keys, ease=True):
    """keys: [(time, pose)] -> fn(u, t) interpolating with smoothstep."""
    def fn(u, t):
        if t <= keys[0][0]: return keys[0][1]
        for (t0, p0), (t1, p1) in zip(keys, keys[1:]):
            if t <= t1:
                k = (t - t0) / max(t1 - t0, 1e-6)
                return blend(p0, p1, ss(k) if ease else k)
        return keys[-1][1]
    return fn

# ----------------------------------------------------------------- base poses
def relaxed(arm_in=16, elbow=-12, armed=False):
    p = {}
    for sd in (1, -1):
        s = sd_suffix(sd)
        p['upperarm' + s] = (2, sd * arm_in, 0)
        p['forearm' + s] = (elbow, 0, 0)
        p['hand' + s] = (0, 0, 0)
    if armed:  # sword held forward-low in the right hand
        p['upperarm.R'] = (-8, -10, 0)
        p['forearm.R'] = (-38, 0, -6)
        p['hand.R'] = (28, 0, 0)
    return p

def feet(lx=0, ly=0, lz=0, rx=0, ry=0, rz=0, lrot=(0, 0, 0), rrot=(0, 0, 0)):
    return {'ik_foot.L': {'loc': (lx, ly, lz), 'rot': lrot}, 'ik_foot.R': {'loc': (rx, ry, rz), 'rot': rrot}}

def hips(z=0, y=0, x=0, rx=0, ry=0, rz=0):
    return {'hips': {'loc': (x, y, z), 'rot': (rx, ry, rz)}}

def stand(crouch=0.0, armed=False, wide=0.0):
    p = relaxed(armed=armed)
    p.update(hips(z=-crouch))
    p.update(feet(lx=wide, rx=-wide))
    return p

# ----------------------------------------------------------------- clips
def idle(u, t, armed=False):
    b = math.sin(u * 2 * math.pi)
    p = stand(0.015 + 0.006 * b, armed=armed, wide=0.02 if armed else 0)
    p = add(p, {'spine': (-1.5 * b, 0, 0), 'chest': (-1.5 * b, 0, 0), 'head': (1.0 * b, 2 * math.sin(u * 2 * math.pi + 1), 0),
                'upperarm.L': (0, 1.5 * b, 0), 'upperarm.R': (0, -1.5 * b, 0)})
    if armed:
        p = add(p, {'hips': {'rot': (0, 0, -12), 'loc': (0, 0, -0.06)}, 'chest': (4, 0, 8), 'head': (0, 0, 6),
                    'upperarm.L': (-10, 10, 0), 'forearm.L': (-35, 0, 0)})
        p.update(feet(lx=0.04, ly=-0.12, rx=-0.04, ry=0.16, lrot=(0, 0, -12), rrot=(0, 0, -25)))
    return p

def cycle(u, T, speed, beta, lift, bob, lean, arm_amp, elbow, crouch, twist, flight=0.0):
    """Locomotion with planted feet: stance foot moves back at exactly `speed`."""
    L = speed * T
    p = relaxed(arm_in=12, elbow=elbow)
    out = {}
    for sd, ph0 in ((1, 0.0), (-1, 0.5)):
        s = sd_suffix(sd)
        ph = (u + ph0) % 1.0
        if ph < beta:
            k = ph / beta
            y = lerp(-L * beta / 2, L * beta / 2, k)
            z = 0.0
            pitch = 0.0 if k < 0.7 else -25 * (k - 0.7) / 0.3      # heel lifts
        else:
            k = (ph - beta) / (1 - beta)
            e = ss(k)
            y = lerp(L * beta / 2, -L * beta / 2, e)
            z = lift * math.sin(math.pi * k) ** 0.8
            pitch = lerp(-25, 8, ss(k * 1.4)) if k < 0.7 else lerp(8, 0, (k - 0.7) / 0.3)
        out['ik_foot' + s] = {'loc': (0, y + 0.03, z), 'rot': (pitch, 0, 0)}
    w = 2 * math.pi * u
    hz = -crouch - bob * 0.5 - bob * 0.5 * math.cos(2 * w) + flight * max(0, math.sin(2 * w - 0.6)) * 0.0
    p.update(out)
    p['hips'] = {'loc': (0.012 * math.sin(w), 0, hz), 'rot': (lean * 0.4, 2.5 * math.sin(w), twist * math.sin(w))}
    p['spine'] = (lean * 0.3, 0, -twist * 0.6 * math.sin(w))
    p['chest'] = (lean * 0.3 + 1.5 * math.cos(2 * w), 0, -twist * 0.8 * math.sin(w))
    p['head'] = (-lean * 0.5, 0, twist * 0.4 * math.sin(w))
    a = arm_amp * math.cos(w)
    p['upperarm.L'] = (a, 12, 0)
    p['upperarm.R'] = (-a, -12, 0)
    p['forearm.L'] = (elbow - max(0, -a) * 0.5, 0, 0)
    p['forearm.R'] = (elbow - max(0, a) * 0.5, 0, 0)
    return p

def walk(u, t): return cycle(u, 0.5, 4.2, 0.42, 0.16, 0.035, 8, 34, -38, 0.03, 10)
def run(u, t): return cycle(u, 0.40, 8.0, 0.32, 0.26, 0.06, 18, 55, -85, 0.07, 14)

def jump(u, t):
    p = relaxed(arm_in=-10, elbow=-30)
    p.update(hips(z=0.02, rx=-6))
    p.update(feet(lx=0, ly=-0.12, lz=0.32, rx=0, ry=0.15, rz=0.16, lrot=(-10, 0, 0), rrot=(30, 0, 0)))
    p.update({'upperarm.L': (-40, -25, 0), 'upperarm.R': (25, 30, 0), 'chest': (-6, 0, 0), 'head': (-4, 0, 0)})
    return p

def fall(u, t):
    w = math.sin(u * 2 * math.pi)
    p = relaxed(arm_in=-45, elbow=-20)
    p.update(hips(z=0.0, rx=4))
    p.update(feet(lx=0.03, ly=-0.08 + 0.04 * w, lz=0.2, rx=-0.03, ry=0.06 - 0.04 * w, rz=0.12, lrot=(-6, 0, 0), rrot=(14, 0, 0)))
    p.update({'upperarm.L': (-15 + 6 * w, -55, 0), 'upperarm.R': (-15 - 6 * w, 55, 0), 'chest': (6, 0, 0), 'head': (8, 0, 0)})
    return p

def land_keys():
    deep = stand(0.0); deep.update(hips(z=-0.24, rx=16)); deep.update({'chest': (14, 0, 0), 'head': (-14, 0, 0),
          'upperarm.L': (-25, -20, 0), 'upperarm.R': (-25, 20, 0), 'forearm.L': (-40, 0, 0), 'forearm.R': (-40, 0, 0)})
    deep.update(feet(lx=0.04, rx=-0.04, ly=-0.03, ry=0.03))
    return keyed([(0, deep), (0.12, deep), (0.4, stand(0.015))])

# ----- combat (sword in right hand; socket points forward out of the fist)
def guard():
    p = idle(0, 0, armed=True); return p

def wrist_line(deg, sd=-1):
    """Wrist bend that swings the blade (fist-forward at rest) toward the forearm line."""
    from mathutils import Vector
    ax = Vector((0.92, 0, -0.4 * -sd)).normalized()
    e = Quaternion(ax, deg * D).to_euler('XYZ')
    return (e.x / D, e.y / D, e.z / D)

def arm_r(rz, ry=66, rx=0, elbow=-12, wrist=90):
    """Right sword arm extended with the blade in line with it (wrist=90): ry raises it to horizontal,
    rz sweeps it around the body (-50 back-right ... +130 front-left)."""
    return {'upperarm.R': (rx, ry, rz), 'forearm.R': (elbow, 0, 0), 'hand.R': wrist_line(wrist)}

def light1_keys():
    g = guard()
    wind = add(add(g, {'hips': {'rot': (0, 0, -14)}, 'chest': (0, 0, -26), 'upperarm.L': (-25, -25, 0)}), {}); wind.update(arm_r(-55, ry=58, elbow=-35))
    strike = add(g, {'hips': {'rot': (0, 0, 18), 'loc': (0, -0.06, -0.05)}, 'chest': (8, 0, 28), 'upperarm.L': (15, 25, 0)}); strike.update(arm_r(70, ry=70))
    follow = add(g, {'hips': {'rot': (0, 0, 26), 'loc': (0, -0.06, -0.06)}, 'chest': (10, 0, 36), 'upperarm.L': (15, 25, 0)}); follow.update(arm_r(135, ry=55, elbow=-30))
    return keyed([(0, g), (0.08, wind), (0.2, strike), (0.27, follow), (0.42, g)])

def light2_keys():
    g = guard()
    wind = add(g, {'hips': {'rot': (0, 0, 22)}, 'chest': (6, 0, 30)}); wind.update(arm_r(140, ry=50, elbow=-45))
    strike = add(g, {'hips': {'rot': (0, 0, -18), 'loc': (0, -0.06, -0.05)}, 'chest': (8, 0, -28), 'upperarm.L': (-30, -20, 0)}); strike.update(arm_r(10, ry=72))
    follow = add(g, {'hips': {'rot': (0, 0, -24), 'loc': (0, -0.06, -0.06)}, 'chest': (8, 0, -36), 'upperarm.L': (-30, -20, 0)}); follow.update(arm_r(-45, ry=62, elbow=-25))
    return keyed([(0, g), (0.07, wind), (0.19, strike), (0.27, follow), (0.42, g)])

def light3_keys():
    g = guard()
    wind = add(g, {'hips': {'rot': (0, 0, -24), 'loc': (0, 0, -0.1)}, 'chest': (10, 0, -32), 'upperarm.L': (-30, -40, 0)}); wind.update(arm_r(-60, ry=60, elbow=-40))
    spin = add(g, {'hips': {'rot': (0, 0, 10), 'loc': (0, -0.05, -0.14)}, 'chest': (14, 0, 22), 'upperarm.L': (-20, -75, 0), 'forearm.L': (-10, 0, 0)}); spin.update(arm_r(40, ry=78))
    return keyed([(0, g), (0.13, wind), (0.24, spin), (0.42, spin), (0.62, g)])

def heavy_keys():
    g = guard()
    up = add(g, {'hips': {'rot': (-6, 0, 0), 'loc': (0, 0.04, 0.0)}, 'chest': (-16, 0, 0), 'head': (-6, 0, 0),
                 'upperarm.L': (-175, -25, 0), 'forearm.L': (-40, 0, 0), 'hand.L': (0, 0, 0)}); up.update(arm_r(0, ry=-12, rx=-200, elbow=-25, wrist=60))
    down = add(g, {'hips': {'rot': (12, 0, 0), 'loc': (0, -0.1, -0.18)}, 'chest': (26, 0, 0), 'head': (-14, 0, 0),
                   'upperarm.L': (-70, -25, 0), 'forearm.L': (-20, 0, 0)}); down.update(arm_r(0, ry=-15, rx=-70, elbow=-5, wrist=70))
    for p in (up, down): p.update(feet(lx=0.05, ly=-0.18, rx=-0.05, ry=0.2, rrot=(0, 0, -20)))
    return keyed([(0, g), (0.28, up), (0.36, up), (0.46, down), (0.64, down), (0.86, g)])

def charge_pose(u, t):
    g = guard(); b = math.sin(u * 2 * math.pi * 3) * 1.5
    p = add(g, {'hips': {'rot': (0, 0, -28), 'loc': (0, 0.0, -0.15)}, 'chest': (12, 0, -30 + b), 'upperarm.L': (-60, -40, 0), 'forearm.L': (-30, 0, 0)})
    p.update(arm_r(-70, ry=40, elbow=-30, wrist=95)); return p

def charged_keys():
    c = charge_pose(0, 0)
    spin = add(guard(), {'hips': {'rot': (0, 0, 14), 'loc': (0, -0.04, -0.16)}, 'chest': (14, 0, 22), 'upperarm.L': (-20, -80, 0)}); spin.update(arm_r(40, ry=80))
    return keyed([(0, c), (0.1, spin), (0.34, spin), (0.72, guard())])

def block_pose(u, t):
    g = guard(); b = math.sin(u * 2 * math.pi) * 1
    p = add(g, {'hips': {'loc': (0, 0.03, -0.1)}, 'chest': (8 + b, 0, 12), 'upperarm.L': (-50, -10, 0), 'forearm.L': (-80, 0, 0)})
    p.update({'upperarm.R': (-60, 0, 35), 'forearm.R': (-75, 0, 0), 'hand.R': (0, 0, -85)}); return p

def dodge_keys():
    g = stand(0)
    tuck = relaxed(arm_in=-10, elbow=-90)
    tuck.update(hips(z=-0.3, rx=30))
    tuck.update(feet(lx=0.02, ly=0.05, lz=0.3, rx=-0.02, ry=0.1, rz=0.28, lrot=(-40, 0, 0), rrot=(-40, 0, 0)))
    tuck.update({'spine': (30, 0, 0), 'chest': (30, 0, 0), 'head': (25, 0, 0), 'upperarm.L': (-70, 20, 0), 'upperarm.R': (-70, -20, 0)})
    return keyed([(0, g), (0.06, tuck), (0.36, tuck), (0.46, stand(0.08))])

def hurt_keys():
    g = guard()
    hit = add(g, {'hips': {'rot': (-10, 0, 8), 'loc': (0, 0.06, -0.05)}, 'chest': (-22, 0, 10), 'head': (-20, 0, -10), 'upperarm.L': (-30, -40, 0), 'upperarm.R': (-20, 30, 0)})
    return keyed([(0, g), (0.08, hit), (0.18, hit), (0.4, g)])

def dead_keys():
    kn = stand(0); kn.update(hips(z=-0.42, rx=20)); kn.update(feet(lx=0.05, ly=-0.25, rx=-0.05, ry=0.35, rz=0.0, rrot=(70, 0, 0)))
    kn.update({'chest': (30, 0, 0), 'head': (30, 0, 0), 'upperarm.L': (-10, 0, 0), 'upperarm.R': (-10, 0, 0), 'forearm.L': (-20, 0, 0), 'forearm.R': (-20, 0, 0)})
    slump = dict(kn); slump.update(hips(z=-0.62, rx=40)); slump['chest'] = (40, 0, 10); slump['head'] = (20, 0, 20)
    return keyed([(0, stand(0)), (0.35, kn), (0.9, slump)])

def talk(u, t):
    w = 2 * math.pi * u
    p = idle(u, t)
    g = max(0, math.sin(w)) ** 2
    return add(p, {'upperarm.R': (-30 * g, 15 * g, 0), 'forearm.R': (-50 * g, 0, -20 * g), 'hand.R': (0, 0, 0),
                   'head': (4 * math.sin(w * 2), 6 * math.sin(w), 0), 'chest': (0, 0, 4 * math.sin(w))})

def wave(u, t):
    p = idle(u, t)
    w = math.sin(u * 2 * math.pi * 2)
    return add(p, {'upperarm.L': (-150, -30, 0), 'forearm.L': (-30, 0, 20 * w)})

def make_all(A, combat=True):
    from functools import partial
    A.clip('idle', 3.0, lambda u, t: idle(u, t))
    A.clip('walk', 0.5, walk)
    A.clip('run', 0.4, run)
    A.clip('jump', 0.4, jump)
    A.clip('fall', 1.0, fall)
    A.clip('land', 0.4, land_keys(), loop=False)
    A.clip('talk', 2.4, talk)
    if combat:
        A.clip('idle_armed', 2.0, lambda u, t: idle(u, t, armed=True))
        A.clip('attack_light1', 0.42, light1_keys(), loop=False)
        A.clip('attack_light2', 0.42, light2_keys(), loop=False)
        A.clip('attack_light3', 0.62, light3_keys(), loop=False)
        A.clip('attack_heavy', 0.86, heavy_keys(), loop=False)
        A.clip('attack_charged', 0.72, charged_keys(), loop=False)
        A.clip('charge', 1.0, charge_pose)
        A.clip('block', 1.0, block_pose)
        A.clip('dodge', 0.46, dodge_keys(), loop=False)
        A.clip('hurt', 0.4, hurt_keys(), loop=False)
        A.clip('dead', 0.9, dead_keys(), loop=False)
    else:
        A.clip('wave', 2.0, wave)
