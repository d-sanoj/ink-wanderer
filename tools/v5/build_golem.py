"""Ruin Golem (ruins boss), v5 stylised low-poly: chunky dark slate body, blue crystal growths.
Authored at player scale with a wide frame; the game scales it ~3.5x. blender -b -P tools/v5/build_golem.py -- out.glb [sheet.png]"""
import sys; sys.path.insert(0, '/workspace/inkgame/tools/v5')
from toon import *
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/v5/golem_raw.glb'
reset()
arm = canonical_rig('golem_rig', wide=1.25)
J = joints(arm)
C = dict(rock=0x3c4250, rock_l=0x566073, rock_d=0x2a2e38, moss=0x5d6b4c)
mat = flat_material('toon'); crys = emissive_material('crystal', 0x6fd6ff); eye = emissive_material('eye', 0x9be8ff)
N, E = humanoid_nodes(dict(crotch=0.13, hip=(0.21, 0.28), waist=(0.19, 0.26), belly=(0.24, 0.34), chest=(0.29, 0.4), ctop=(0.24, 0.32), neck=0.1, head_in=0.08,
                           armroot=0.11, shoulder=0.12, uarm=0.1, elbow=0.085, farm=0.12, wrist=0.1, palm=0.095, finger=0.075, thumb=0.045,
                           thigh=0.14, thigh2=0.125, knee=0.095, calf=0.115, ankle=0.085, toe=0.08, heel=0.075), sx=1.25)
body = skin_body('golem', N, E, sub=1)
def col(b, c, n):
    k = (int(c.x * 23) * 7 + int(c.y * 19) * 3 + int(c.z * 17) * 5) % 5   # stable faceted rock variation
    if c.z > 1.36 and b in ('neck', 'head'): return C['rock_d']
    if b.startswith(('hand', 'foot')): return C['rock_d']
    if n.z > 0.6 and k < 2: return C['moss']
    return C['rock_l'] if k == 0 else C['rock']
names = [b.name for b in arm.data.bones if b.use_deform and not b.name.startswith(('scarf', 'socket'))]
paint(body, col, J, names); body.data.materials.append(mat)
weight_body(body, arm)
for p in body.data.polygons: p.use_smooth = False   # faceted stone
parts = []
# head: small blocky skull sunk between the shoulders, glowing visor slit
hd = prim('ico_sphere', (0, -0.02, 1.5), (0.13, 0.13, 0.12), subdivisions=1); parts.append(rigid(hd, 'head', C['rock_d'], mat))
vs = prim('cube', (0, -0.13, 1.51), (0.08, 0.012, 0.016)); parts.append(rigid(vs, 'head', None, eye))
# stone plates: shoulders, chest, forearms, knees
plates = [('chest', (0, -0.12, 1.22), (0.22, 0.09, 0.14)), ('shoulder.L', (0.26, 0, 1.38), (0.14, 0.13, 0.1)), ('shoulder.R', (-0.26, 0, 1.38), (0.14, 0.13, 0.1)),
          ('forearm.L', (0.39, -0.01, 1.0), (0.1, 0.1, 0.12)), ('forearm.R', (-0.39, -0.01, 1.0), (0.1, 0.1, 0.12)),
          ('shin.L', (0.125, -0.07, 0.46), (0.09, 0.07, 0.09)), ('shin.R', (-0.125, -0.07, 0.46), (0.09, 0.07, 0.09)), ('hips', (0, -0.1, 0.9), (0.18, 0.08, 0.08))]
for bn, loc, sc in plates:
    pl = prim('ico_sphere', loc, sc, subdivisions=1); parts.append(rigid(pl, bn, C['rock_l'], mat))
# crystal clusters (blue, emissive): back, shoulders, forearms
cr = [('chest', (0.06, 0.16, 1.3), (25, 0, 10), 0.22), ('chest', (-0.08, 0.17, 1.24), (35, 0, -20), 0.17), ('chest', (0.0, 0.15, 1.38), (15, 0, 0), 0.16),
      ('shoulder.L', (0.3, 0.02, 1.45), (0, 25, 0), 0.18), ('shoulder.L', (0.24, 0.06, 1.46), (15, 10, 0), 0.12),
      ('shoulder.R', (-0.3, 0.02, 1.45), (0, -25, 0), 0.18), ('shoulder.R', (-0.24, 0.06, 1.46), (15, -10, 0), 0.12),
      ('forearm.L', (0.45, 0.04, 1.05), (0, 50, 0), 0.12), ('forearm.R', (-0.45, 0.04, 1.05), (0, -50, 0), 0.12)]
for bn, loc, rot, h in cr:
    c = prim('cone', (loc[0], loc[1], loc[2] + h * 0.4), (1, 1, 1), rot=rot, vertices=5, radius1=h * 0.28, radius2=0, depth=h)
    parts.append(rigid(c, bn, None, crys))
body = attach(body, parts, arm)
print('TRIS', tris(body), 'VERTS', len(body.data.vertices))
animate(arm)
export(OUT, [arm, body])
if len(argv) > 1:
    preview_sheet(argv[1], arm, [(None, 0, 'front'), (None, 0, 'side'), (None, 0, 'q'), ('walk', 5, 'q'), ('attack_light1', 6, 'q'), ('attack_heavy', 14, 'q'),
                                 ('charge', 10, 'q'), ('run', 4, 'side'), ('jump', 6, 'q'), ('hurt', 4, 'q'), ('idle_armed', 10, 'q'), ('dead', 26, 'side')], scale=2.4)
