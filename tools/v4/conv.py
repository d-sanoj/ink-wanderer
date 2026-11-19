"""Shared Blender helpers for converting the user-supplied assets into Ink Wanderer GLBs."""
import bpy, bmesh, sys, math, numpy as np
sys.path.insert(0, '/workspace/inkgame/tools/blender')
from lib import armature, ik_chain, Animator, D2R
import anims
from mathutils import Vector, Matrix, Quaternion

def srgb2lin(c): c = np.asarray(c, np.float64); return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def hexrgb(h): return np.array([((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255])

def load_np(path):
    img = bpy.data.images.load(path); w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a)
    out = a.reshape(h, w, 4)[:, :, :3].copy(); bpy.data.images.remove(img)
    return out

def face_arrays(me):
    n = len(me.polygons)
    ls = np.empty(n, np.int32); me.polygons.foreach_get('loop_start', ls)
    lt = np.empty(n, np.int32); me.polygons.foreach_get('loop_total', lt)
    return ls, lt

def face_tex_colors(obj, tex):
    """Average texture colour (sRGB 0..1) per face, sampled at each corner + the face's UV centre."""
    me = obj.data; uvl = me.uv_layers.active
    uv = np.empty(len(me.loops) * 2, np.float32); uvl.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    h, w = tex.shape[:2]
    def samp(u):
        px = np.clip(((u[:, 0] % 1.0) * w).astype(int), 0, w - 1); py = np.clip(((u[:, 1] % 1.0) * h).astype(int), 0, h - 1)
        return tex[py, px]
    ls, lt = face_arrays(me)
    fidx = np.repeat(np.arange(len(lt)), lt)
    fc = np.zeros((len(lt), 3)); np.add.at(fc, fidx, samp(uv))
    cuv = np.zeros((len(lt), 2)); np.add.at(cuv, fidx, uv); cuv /= lt[:, None]
    return (fc + samp(cuv) * 2) / (lt[:, None] + 2)

def kmeans(X, k, iters=25, seed=1):
    rng = np.random.default_rng(seed)
    C = X[rng.choice(len(X), k, replace=False)]
    for _ in range(iters):
        d = ((X[:, None, :] - C[None]) ** 2).sum(-1); lab = d.argmin(1)
        for j in range(k):
            if (lab == j).any(): C[j] = X[lab == j].mean(0)
    d = ((X[:, None, :] - C[None]) ** 2).sum(-1)
    return C, d.argmin(1)

def set_face_colors(obj, cols_srgb, name='Col'):
    """Flat per-face colour (sRGB input) -> linear FLOAT_COLOR corner attribute (exported as COLOR_0)."""
    me = obj.data
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    attr = me.color_attributes.new(name, 'FLOAT_COLOR', 'CORNER')
    ls, lt = face_arrays(me)
    lin = srgb2lin(np.clip(cols_srgb, 0, 1))
    per = np.repeat(lin, lt, axis=0)
    rgba = np.concatenate([per, np.ones((len(per), 1))], 1).astype(np.float32)
    attr.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = attr
    try: me.color_attributes.render_color_index = 0
    except Exception: pass

def smooth_faces(cols, obj, rounds=2):
    """Majority/average filter of face colours over edge neighbours: removes speckle so regions read as flat fills."""
    me = obj.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    nb = [[g.index for e in f.edges for g in e.link_faces if g.index != f.index] for f in bm.faces]
    bm.free()
    for _ in range(rounds):
        new = cols.copy()
        for i, n in enumerate(nb):
            if n: new[i] = (cols[i] * 2 + cols[n].sum(0)) / (2 + len(n))
        cols = new
    return cols

def quantize(cols, k, palette=None, labels_out=None):
    C, lab = kmeans(cols, k)
    if palette is not None: C = palette(C)
    return C[lab], C, lab

def decimate(obj, target_faces, vgroup=None, vg_factor=1.0):
    n = len(obj.data.polygons)
    if n <= target_faces: return
    m = obj.modifiers.new('dec', 'DECIMATE'); m.ratio = target_faces / n
    if vgroup: m.vertex_group = vgroup; m.vertex_group_factor = vg_factor; m.invert_vertex_group = True
    m.use_collapse_triangulate = True
    activate(obj); bpy.ops.object.modifier_apply(modifier=m.name)

def activate(obj):
    for o in bpy.context.selected_objects: o.select_set(False)
    obj.select_set(True); bpy.context.view_layer.objects.active = obj

def apply_transforms(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def shade_smooth(obj):
    me = obj.data
    me.shade_smooth()
    try: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception: pass
    if hasattr(me, 'has_custom_normals') and me.has_custom_normals:
        activate(obj); bpy.ops.mesh.customdata_custom_splitnormals_clear()

def flat_material(name='ink', emissive=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    if emissive is not None:
        c = srgb2lin(hexrgb(emissive))
        bsdf.inputs['Emission Color'].default_value = (*c, 1); bsdf.inputs['Emission Strength'].default_value = 1.0
        bsdf.inputs['Base Color'].default_value = (*c, 1)
    else:
        # vertex colour drives base colour so the exporter writes COLOR_0
        vc = m.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
        m.node_tree.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    return m

def set_material(obj, m):
    obj.data.materials.clear(); obj.data.materials.append(m)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    return o

def bbox(objs):
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in objs:
        for v in o.data.vertices:
            w = o.matrix_world @ v.co; mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
    return mn, mx

def export(path, objs, anim=True, mode='ACTIONS'):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=anim, export_animation_mode=mode,
        export_def_bones=True, export_yup=True, export_texcoords=False, export_normals=True,
        export_materials='EXPORT', export_vertex_color='ACTIVE', export_skins=True, export_morph=False,
        export_optimize_animation_size=True, export_force_sampling=True, export_frame_step=1,
        export_anim_single_armature=True, export_reset_pose_bones=True, export_leaf_bone=False)
    print('EXPORTED', path)

# ------------------------------------------------------------------ canonical humanoid
CANON = ['hips', 'spine', 'chest', 'neck', 'head'] + [b + s for s in ('.L', '.R') for b in ('shoulder', 'upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot')]
PARENT = {'hips': None, 'spine': 'hips', 'chest': 'spine', 'neck': 'chest', 'head': 'neck'}
for s in ('.L', '.R'):
    PARENT.update({'shoulder' + s: 'chest', 'upperarm' + s: 'shoulder' + s, 'forearm' + s: 'upperarm' + s, 'hand' + s: 'forearm' + s,
                   'thigh' + s: 'hips', 'shin' + s: 'thigh' + s, 'foot' + s: 'shin' + s})
# rest directions of the stylised Ink Wanderer skeleton (humanoid.py), +X = character's left
CANON_DIR = {'upperarm': Vector((0.10, 0.01, -0.235)), 'forearm': Vector((0.065, -0.03, -0.21)), 'hand': Vector((0.02, -0.01, -0.10)),
             'thigh': Vector((0.005, -0.015, -0.40)), 'shin': Vector((0.0, 0.03, -0.385)), 'foot': Vector((0.0, -0.135, -0.065))}

def build_deform_armature(name, J):
    """J: bone -> (head, tail) Vectors. Deform bones only, used for weighting + reposing."""
    bones = [(b, tuple(J[b][0]), tuple(J[b][1]), PARENT[b]) for b in CANON]
    return armature(name, bones)

def repose(arm, which=('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'), dirs=None):
    dirs = dirs or CANON_DIR
    activate(arm); bpy.ops.object.mode_set(mode='POSE')
    for side, sx in (('.L', 1), ('.R', -1)):
        for b in which:
            bpy.context.view_layer.update()
            pb = arm.pose.bones[b + side]
            cur = (pb.tail - pb.head).normalized()
            d = dirs[b].copy(); d.x *= sx
            q = cur.rotation_difference(d.normalized())
            T = Matrix.Translation(pb.head)
            pb.matrix = T @ q.to_matrix().to_4x4() @ T.inverted() @ pb.matrix
    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')

def bake_pose_into_meshes(arm, meshes):
    """Apply the armature deformation to the meshes (vertex groups kept) and return posed joint positions."""
    bpy.context.view_layer.update()
    J = {}
    for b in CANON:
        pb = arm.pose.bones[b]
        J[b] = (arm.matrix_world @ pb.head, arm.matrix_world @ pb.tail)
    for m in meshes:
        for md in list(m.modifiers):
            if md.type == 'ARMATURE':
                activate(m); bpy.ops.object.modifier_apply(modifier=md.name)
        m.parent = None
    return J

def final_skeleton(name, J, hand_socket=True):
    """Full rig like humanoid.skeleton(): deform bones at J + IK foot / knee pole controls + sword sockets."""
    bones = [(b, tuple(J[b][0]), tuple(J[b][1]), PARENT[b]) for b in CANON]
    for s in ('.L', '.R'):
        fh, ft = J['foot' + s]; kh = J['shin' + s][0]
        bones += [('ik_foot' + s, tuple(fh), tuple(ft), None, False),
                  ('pole_knee' + s, (kh.x, kh.y - 0.8, kh.z), (kh.x, kh.y - 0.8, kh.z + 0.1), None, False)]
    hh, ht = J['hand.R']
    c = hh.lerp(ht, 0.55)
    bones.append(('socket_hand.R', tuple(c), tuple(c + Vector((0, -0.1, 0))), 'hand.R'))
    ch, ct = J['chest']
    back = Vector((ch.x - 0.14, ch.y + 0.2, ct.z - 0.05))
    bones.append(('socket_back', tuple(back), tuple(back + Vector((-0.08, 0.015, 0.15))), 'chest'))
    arm = armature(name, bones)
    for s in ('.L', '.R'):
        ik_chain(arm, 'shin' + s, 'ik_foot' + s, 'pole_knee' + s, copy_rot='foot' + s)
    return arm

def bind(arm, meshes):
    for m in meshes:
        m.parent = arm
        for md in list(m.modifiers):
            if md.type == 'ARMATURE': m.modifiers.remove(md)
        md = m.modifiers.new('arm', 'ARMATURE'); md.object = arm

def merge_vgroups(obj, mapping):
    """mapping: source group name -> canonical name. Weights summed, unmapped groups go to fallback by parent chain."""
    me = obj.data
    idx = {g.index: g.name for g in obj.vertex_groups}
    acc = {}
    for v in me.vertices:
        w = {}
        for g in v.groups:
            tgt = mapping.get(idx[g.group])
            if tgt is None: continue
            w[tgt] = w.get(tgt, 0) + g.weight
        s = sum(w.values())
        if s > 0: acc[v.index] = {k: x / s for k, x in w.items()}
    for g in list(obj.vertex_groups): obj.vertex_groups.remove(g)
    for b in CANON: obj.vertex_groups.new(name=b)
    for vi, w in acc.items():
        for k, x in w.items(): obj.vertex_groups[k].add([vi], x, 'REPLACE')
    return len(acc), len(me.vertices)

def animate_humanoid(arm, combat=True, extra=None):
    A = Animator(arm)
    anims.make_all(A, combat=combat)
    if extra: extra(A)
    return A.bake_all()

def seg_dist(P, a, b):
    a = np.asarray(a); b = np.asarray(b); d = b - a; L2 = max(d @ d, 1e-12)
    t = np.clip(((P - a) @ d) / L2, 0, 1)
    return np.linalg.norm(P - (a + np.outer(t, d)), axis=1)

def geodesic_weights(obj, J, bones=None, ratio=0.6, smooth=8, maxr=None, rigid=(), limb_r=None, torso_ratio=0.85, pad=0.0, occlude=True):
    """Label each vertex with the bone nearest in *surface* distance (multi-source Dijkstra over mesh edges,
    seeded by vertices that are unambiguously close to one bone), then smooth weights along the surface.
    Avoids the cross-limb bleeding of heat weights when limbs touch in the source pose."""
    import heapq
    bones = bones or CANON
    me = obj.data; mw = obj.matrix_world
    V = np.array([(mw @ v.co)[:] for v in me.vertices]); n = len(V)
    D = np.stack([seg_dist(V, J[b][0][:], J[b][1][:]) for b in bones], 1)
    order = np.argsort(D, 1); d1 = D[np.arange(n), order[:, 0]]; d2 = D[np.arange(n), order[:, 1]]
    seed = d1 < ratio * d2
    if maxr is not None: seed &= d1 < maxr
    if limb_r:
        nb = np.array([bones[k] for k in order[:, 0]])
        lim = np.array([limb_r.get(b.split('.')[0], np.inf) + pad for b in nb])
        torso = ~np.isfinite(lim)
        seed = np.where(torso, d1 < torso_ratio * d2, (d1 < ratio * d2) & (d1 < lim))
    # the owning bone must lie *inside* the surface (behind the vertex normal): rejects hands resting on hips, touching legs
    Nn = np.array([(mw.to_3x3() @ v.normal).normalized()[:] for v in me.vertices])
    near = np.empty_like(V)
    for k, b in enumerate(bones):
        m = order[:, 0] == k
        if not m.any(): continue
        a = np.array(J[b][0][:]); dd = np.array(J[b][1][:]) - a; t = np.clip(((V[m] - a) @ dd) / max(dd @ dd, 1e-12), 0, 1)
        near[m] = a + np.outer(t, dd)
    inward = np.einsum('ij,ij->i', near - V, Nn) < -0.3 * d1
    seed &= inward
    if occlude:
        # the bone must "see" the vertex: no other surface of this mesh in between (thick cloth inner layers, hems under hands)
        from mathutils.bvhtree import BVHTree
        import bmesh as _bm
        bm = _bm.new(); bm.from_mesh(me); bm.transform(mw); tree = BVHTree.FromBMesh(bm); bm.free()
        for i in np.nonzero(seed)[0]:
            o = Vector(near[i]); dv = Vector(V[i]) - o; L = dv.length
            if L < 1e-6: continue
            hit = tree.ray_cast(o, dv / L, L * 0.97)
            if hit[0] is not None: seed[i] = False
    E = np.array([e.vertices[:] for e in me.edges])
    adj = [[] for _ in range(n)]
    for a, b in E:
        l = float(np.linalg.norm(V[a] - V[b])); adj[a].append((b, l)); adj[b].append((a, l))
    dist = np.full(n, np.inf); lab = np.full(n, -1)
    h = []
    for i in np.nonzero(seed)[0]:
        dist[i] = 0.0; lab[i] = order[i, 0]; h.append((0.0, int(i)))
    heapq.heapify(h)
    # limb labels may not spread past the joint they hang from (t < tmin along the bone)
    TT = np.zeros((n, len(bones)))
    for k, b in enumerate(bones):
        a = np.array(J[b][0][:]); dd = np.array(J[b][1][:]) - a; TT[:, k] = ((V - a) @ dd) / max(dd @ dd, 1e-12)
    tmin = np.array([-0.06 if b.split('.')[0] in ('upperarm', 'thigh') else (-0.2 if b.split('.')[0] in ('forearm', 'shin', 'hand', 'foot') else -1e9) for b in bones])
    cap = np.array([(limb_r.get(b.split('.')[0], np.inf) * 1.7 + pad) if limb_r else np.inf for b in bones])
    while h:
        d, i = heapq.heappop(h)
        if d > dist[i]: continue
        li = lab[i]
        for j, l in adj[i]:
            if d + l < dist[j] and TT[j, li] >= tmin[li] and D[j, li] < cap[li]: dist[j] = d + l; lab[j] = li; heapq.heappush(h, (d + l, j))
    miss = lab < 0; lab[miss] = order[miss, 0]
    W = np.zeros((n, len(bones))); W[np.arange(n), lab] = 1
    deg = np.array([max(len(a), 1) for a in adj])
    rows = np.repeat(np.arange(n), [len(a) for a in adj]); cols = np.array([j for a in adj for j, _ in a], int)
    rigid_idx = [bones.index(b) for b in rigid if b in bones]
    for _ in range(smooth):
        S = np.zeros_like(W); np.add.at(S, rows, W[cols]); S /= deg[:, None]
        W = 0.5 * W + 0.5 * S
    # top-4, renormalise
    idx = np.argsort(-W, 1)[:, :4]; T = np.zeros_like(W); T[np.arange(n)[:, None], idx] = W[np.arange(n)[:, None], idx]
    T /= T.sum(1, keepdims=True)
    for g in list(obj.vertex_groups): obj.vertex_groups.remove(g)
    G = [obj.vertex_groups.new(name=b) for b in bones]
    for k, g in enumerate(G):
        nz = np.nonzero(T[:, k] > 0.01)[0]
        for i in nz: g.add([int(i)], float(T[i, k]), 'REPLACE')
    return int(seed.sum()), int(miss.sum()), n
