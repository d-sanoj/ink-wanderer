"""v5 stylised low-poly characters: one continuous Skin-modifier body along the canonical humanoid
skeleton (tools/blender/humanoid.py), extra loops around shoulders/elbows/hips/knees, flat per-face
colours, bone-heat weights smoothed + limited to 4 influences, canonical procedural clips."""
import sys, os, math
sys.path.insert(0, '/workspace/inkgame/tools/blender'); sys.path.insert(0, '/workspace/inkgame/tools/v4')
import bpy, bmesh
import numpy as np
from mathutils import Vector
from lib import reset, armature, ik_chain, Animator, D2R
import anims

def srgb2lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hx(h): return tuple(srgb2lin(((h >> s) & 255) / 255) for s in (16, 8, 0))

def activate(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

def flat_material(name='toon'):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = 1.0
    vc = m.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    m.node_tree.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    return m

def emissive_material(name, h):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; c = hx(h)
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = 1.0
    return m

def joints(arm):
    return {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}

def skin_body(name, nodes, edges, sub=1):
    """nodes: list of (co, rx, ry). edges: index pairs. Returns applied mesh object."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([n[0] for n in nodes], edges, [])
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    md = o.modifiers.new('skin', 'SKIN'); md.use_smooth_shade = True; md.branch_smoothing = 0.6
    sv = me.skin_vertices[0].data
    for i, n in enumerate(nodes):
        sv[i].radius = (n[1], n[2]); sv[i].use_root = (i == 0)
    if sub: s = o.modifiers.new('sub', 'SUBSURF'); s.levels = sub; s.render_levels = sub
    activate(o)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    for p in o.data.polygons: p.use_smooth = True
    return o

def chain(nodes, edges, pts, start=None):
    """Append points [(co, rx, ry)] as a chain; connect first to `start` index. Returns indices."""
    idx = []
    for p in pts:
        nodes.append((Vector(p[0]), p[1], p[2])); i = len(nodes) - 1
        prev = idx[-1] if idx else start
        if prev is not None: edges.append((prev, i))
        idx.append(i)
    return idx

def seg_dist(P, a, b):
    a = np.asarray(a); b = np.asarray(b); d = b - a; L2 = max(float(d @ d), 1e-12)
    t = np.clip(((P - a) @ d) / L2, 0, 1)
    return np.linalg.norm(P - (a + np.outer(t, d)), axis=1)

def nearest_bone(P, J, names):
    D = np.stack([seg_dist(P, *J[n]) for n in names], 1)
    return [names[i] for i in D.argmin(1)]

def paint(o, fn, J, names):
    """fn(bone, center Vector, normal Vector) -> hex colour. Flat per face (loop colours)."""
    me = o.data
    C = np.array([list(p.center) for p in me.polygons])
    nb = nearest_bone(C, J, names)
    cols = [hx(fn(nb[i], Vector(C[i]), p.normal)) for i, p in enumerate(me.polygons)]
    if 'Col' in me.color_attributes: me.color_attributes.remove(me.color_attributes['Col'])
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for i, p in enumerate(me.polygons):
        c = cols[i]
        for li in p.loop_indices: ca.data[li].color = (*c, 1.0)
    me.color_attributes.active_color = ca

def solid_color(o, h):
    me = o.data; c = hx(h)
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for d in ca.data: d.color = (*c, 1.0)
    me.color_attributes.active_color = ca

def prim(kind, loc, scale=(1, 1, 1), rot=(0, 0, 0), **kw):
    getattr(bpy.ops.mesh, 'primitive_' + kind + '_add')(location=loc, rotation=tuple(r * D2R for r in rot), **kw)
    o = bpy.context.active_object; o.scale = scale
    activate(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o

def rigid(o, bone, h=None, mat=None):
    if h is not None: solid_color(o, h)
    for g in list(o.vertex_groups): o.vertex_groups.remove(g)
    g = o.vertex_groups.new(name=bone); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    if mat: o.data.materials.clear(); o.data.materials.append(mat)
    return o

def weight_body(body, arm, smooth_repeat=4, allow=None):
    """Bone-heat automatic weights, then smooth / limit 4 / normalise (deform bones only)."""
    nodef = [b for b in arm.data.bones if not b.use_deform]
    off = [b for b in arm.data.bones if b.use_deform and (b.name.startswith(('scarf', 'socket')) or (allow and b.name not in allow))]
    for b in off: b.use_deform = False
    bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    for b in off: b.use_deform = True
    activate(body)
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=smooth_repeat, expand=0.0)
    bpy.ops.object.vertex_group_clean(group_select_mode='ALL', limit=0.01)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    unw = sum(1 for v in body.data.vertices if not v.groups)
    print('WEIGHTS unweighted verts:', unw)
    return body

def attach(body, parts, arm):
    """Join rigid parts (already carrying a single vertex group) into the body; keep one armature modifier."""
    for p in parts:
        for g in p.vertex_groups: pass
    objs = [body] + parts
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    b = bpy.context.view_layer.objects.active
    mods = [m for m in b.modifiers if m.type == 'ARMATURE']
    for m in mods[1:]: b.modifiers.remove(m)
    if not mods: m = b.modifiers.new('arm', 'ARMATURE'); m.object = arm
    b.parent = arm
    return b

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)

def export(path, objs, anim=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False,
        export_animations=anim, export_animation_mode='NLA_TRACKS', export_def_bones=True, export_yup=True,
        export_texcoords=False, export_normals=True, export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_skins=True, export_morph=False, export_optimize_animation_size=False, export_force_sampling=True,
        export_frame_step=1, export_anim_single_armature=True, export_reset_pose_bones=True, export_leaf_bone=False)
    print('EXPORTED', path)

def humanoid_nodes(R=None, sx=1.0):
    """Skin-modifier graph matching humanoid.skeleton(s=1, wide=1). R overrides radii by key.
    Extra nodes either side of the shoulder, elbow, hip and knee give those joints 3-5 edge loops."""
    r = dict(crotch=0.095, hip=0.15, waist=0.125, belly=0.13, chest=0.145, ctop=0.13, neck=0.05, head_in=0.04,
             armroot=0.062, shoulder=0.056, uarm=0.05, elbow=0.043, farm=0.042, wrist=0.034, palm=0.032, finger=0.022, thumb=0.014,
             thigh=0.085, thigh2=0.075, knee=0.053, calf=0.056, ankle=0.04, toe=0.038, heel=0.036)
    r.update(R or {})
    def rr(k): v = r[k]; return (v, v) if not isinstance(v, tuple) else v
    N, E = [], []
    N.append((Vector((0, 0, 0.835)), *rr('crotch')))
    torso = chain(N, E, [((0, 0, 0.92), *rr('hip')), ((0, 0, 1.0), *rr('waist')), ((0, 0, 1.08), *rr('belly')),
                         ((0, 0.005, 1.17), *rr('chest')), ((0, 0.01, 1.25), *rr('chest')), ((0, 0.01, 1.31), *rr('ctop')),
                         ((0, 0.005, 1.37), *rr('neck')), ((0, 0, 1.43), *rr('neck')), ((0, -0.005, 1.5), *rr('head_in'))], 0)
    for sd in (1, -1):
        X = lambda x, y, z: (x * sd * sx, y, z)
        chain(N, E, [(X(0.095, 0, 0.80), *rr('thigh')), (X(0.097, -0.004, 0.70), *rr('thigh2')), (X(0.099, -0.009, 0.6), *rr('thigh2')),
                     (X(0.1, -0.012, 0.53), *rr('knee')), (X(0.1, -0.015, 0.48), *rr('knee')), (X(0.1, -0.012, 0.43), *rr('knee')),
                     (X(0.1, -0.002, 0.33), *rr('calf')), (X(0.1, 0.008, 0.2), *rr('ankle')), (X(0.1, 0.015, 0.1), *rr('ankle')),
                     (X(0.1, -0.05, 0.05), *rr('toe')), (X(0.1, -0.12, 0.035), *rr('toe'))], 0)
        heel = chain(N, E, [(X(0.1, 0.04, 0.045), *rr('heel'))], len(N) - 3)
        a = chain(N, E, [(X(0.085, 0.01, 1.315), *rr('armroot')), (X(0.15, 0.005, 1.33), *rr('shoulder')), (X(0.19, 0.004, 1.27), *rr('uarm')),
                         (X(0.225, 0.007, 1.19), *rr('uarm')), (X(0.255, 0.009, 1.14), *rr('elbow')), (X(0.27, 0.01, 1.11), *rr('elbow')),
                         (X(0.283, 0.005, 1.08), *rr('elbow')), (X(0.305, -0.005, 1.0), *rr('farm')), (X(0.33, -0.018, 0.92), *rr('wrist')),
                         (X(0.34, -0.022, 0.87), *rr('palm')), (X(0.35, -0.028, 0.81), *rr('finger'))], torso[5])
        chain(N, E, [(X(0.325, -0.05, 0.86), *rr('thumb'))], a[8])
    return N, E

def canonical_rig(name, s=1.0, wide=1.0):
    from humanoid import skeleton
    return skeleton(name, s=s, wide=wide)

def animate(arm, extra=None):
    A = Animator(arm); anims.make_all(A, combat=True)
    if extra: extra(A)
    return A.bake_all()

def preview(path, objs=None, views=('front', 'side'), pose=None):
    """Workbench flat vertex-colour render (orthographic) for quick checks."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'FLAT'; sc.display.shading.color_type = 'VERTEX'
    sc.display.shading.show_object_outline = True
    sc.render.resolution_x = 900; sc.render.resolution_y = 900
    cam = bpy.data.cameras.new('pc'); co = bpy.data.objects.new('pc', cam); sc.collection.objects.link(co)
    cam.type = 'ORTHO'; cam.ortho_scale = 2.0; sc.camera = co
    for v in views:
        d = {'front': Vector((0, -1, 0)), 'side': Vector((1, 0, 0)), 'back': Vector((0, 1, 0)), 'q': Vector((0.7, -0.7, 0.15))}[v]
        co.location = Vector((0, 0, 0.9)) + d * 5
        co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = path.replace('.png', f'_{v}.png'); bpy.ops.render.render(write_still=True)

def preview_sheet(path, arm, shots, view='q', scale=2.0, size=420):
    """shots: list of (action name | None for rest, frame). Renders each and tiles them into one PNG."""
    import subprocess
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'VERTEX'
    sc.display.shading.show_object_outline = True
    sc.render.resolution_x = sc.render.resolution_y = size
    cam = bpy.data.cameras.new('pc'); co = bpy.data.objects.new('pc', cam); sc.collection.objects.link(co)
    cam.type = 'ORTHO'; cam.ortho_scale = scale; sc.camera = co
    dirs = {'front': Vector((0, -1, 0)), 'side': Vector((1, 0, 0)), 'back': Vector((0, 1, 0)), 'q': Vector((0.7, -0.7, 0.2)), 'q2': Vector((-0.7, -0.7, 0.1))}
    files = []
    for i, (act, fr, *v) in enumerate(shots):
        d = dirs[v[0] if v else view].normalized()
        co.location = Vector((0, 0, scale * 0.45)) + d * 8
        co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        if act is None: arm.data.pose_position = 'REST'
        else:
            arm.data.pose_position = 'POSE'; arm.animation_data.action = bpy.data.actions[act]
        sc.frame_set(int(fr))
        f = path.replace('.png', f'_{i:02d}.png'); sc.render.filepath = f; bpy.ops.render.render(write_still=True); files.append(f)
    subprocess.run(['python3', '-c', f"""
from PIL import Image, ImageDraw
fs={files!r}; labels={[f'{a or "rest"}@{f}' for a, f, *_ in shots]!r}
ims=[Image.open(f) for f in fs]; n=len(ims); cols=min(n,6); rows=(n+cols-1)//cols
o=Image.new('RGB',(cols*{size},rows*{size}),'white')
for i,im in enumerate(ims):
    o.paste(im,((i%cols)*{size},(i//cols)*{size})); ImageDraw.Draw(o).text(((i%cols)*{size}+6,(i//cols)*{size}+6),labels[i],fill=(0,0,0))
o.save({path!r})
import os
for f in fs: os.remove(f)
"""])
    arm.data.pose_position = 'POSE'

def lathe(name, prof, segs=20, sy=1.0, cx=0.0, cy=0.0, solid=0.0, cap=False):
    """Open surface of revolution about Z. prof: [(z, r)] top->bottom. Returns object."""
    bm = bmesh.new(); rings = []
    for z, r in prof:
        rings.append([bm.verts.new((cx + r * math.sin(2 * math.pi * i / segs), cy + r * sy * math.cos(2 * math.pi * i / segs), z)) for i in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segs): bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i]))
    if cap: bm.faces.new(rings[-1][::-1])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    bmesh_fix = None
    if solid:
        md = o.modifiers.new('s', 'SOLIDIFY'); md.thickness = solid; md.offset = 1; activate(o); bpy.ops.object.modifier_apply(modifier='s')
    activate(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    for p in o.data.polygons: p.use_smooth = True
    return o

def transfer_weights(src, dst):
    """Copy skin weights from the body onto a garment (nearest face, interpolated), then limit 4 + normalise."""
    for g in src.vertex_groups:
        if g.name not in dst.vertex_groups: dst.vertex_groups.new(name=g.name)
    md = dst.modifiers.new('dt', 'DATA_TRANSFER'); md.object = src; md.use_vert_data = True
    md.data_types_verts = {'VGROUP_WEIGHTS'}; md.vert_mapping = 'POLYINTERP_NEAREST'
    md.layers_vgroup_select_src = 'ALL'; md.layers_vgroup_select_dst = 'NAME'
    activate(dst); bpy.ops.object.modifier_apply(modifier='dt')
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=2)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return dst

def paint_fn(o, fn):
    """fn(center, normal) -> hex, flat per face."""
    me = o.data
    if 'Col' in me.color_attributes: me.color_attributes.remove(me.color_attributes['Col'])
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for p in me.polygons:
        c = hx(fn(p.center, p.normal))
        for li in p.loop_indices: ca.data[li].color = (*c, 1.0)
    me.color_attributes.active_color = ca

def set_weights(o, fn):
    """fn(co) -> {bone: w}; normalised, top 4."""
    for g in list(o.vertex_groups): o.vertex_groups.remove(g)
    for v in o.data.vertices:
        w = {k: x for k, x in fn(v.co).items() if x > 1e-3}
        top = sorted(w.items(), key=lambda kv: -kv[1])[:4]; s = sum(x for _, x in top)
        for k, x in top:
            g = o.vertex_groups.get(k) or o.vertex_groups.new(name=k)
            g.add([v.index], x / s, 'REPLACE')
    return o

def sig(x): return 1.0 / (1.0 + math.exp(-x))

def skirt_weights(top_z, hip_z, k_max=0.6, width=0.07, upper=None):
    """Robe / skirt below the hips: hips blended toward the thigh on each side, more toward the hem."""
    def fn(co):
        if co.z > hip_z: return upper(co) if upper else {'hips': 1.0}
        k = min(1.0, (hip_z - co.z) / max(hip_z - 0.05, 1e-3)) * k_max
        wl = sig(co.x / width)
        return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}
    return fn

def tube(name, pts, radii, segs=8, flat=1.0, thin_axis=None):
    """Closed tapered tube along pts (Vectors). thin_axis: squash the cross-section along this world axis by `flat`."""
    bm = bmesh.new(); rings = []
    for i, p in enumerate(pts):
        p = Vector(p); d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        if thin_axis is not None:
            w = Vector(thin_axis); w = (w - d * w.dot(d)).normalized(); u = w.cross(d).normalized()
        else:
            u = d.orthogonal().normalized(); w = d.cross(u)
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * j / segs) + w * flat * math.sin(2 * math.pi * j / segs)) * radii[i]) for j in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for j in range(segs): bm.faces.new((a[j], a[(j + 1) % segs], b[(j + 1) % segs], b[j]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    activate(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    return o
