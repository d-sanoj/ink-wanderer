"""Small modelling / rigging / animation toolkit for Ink Wanderer characters (Blender 4.2, headless).

Conventions
  * Blender is Z-up and characters face -Y (glTF export turns that into Y-up, +Z forward).
  * Character's left is +X; bones suffixed .L live on +X.
  * Pose rotations are authored as Euler angles (degrees) about the *armature rest axes*
    (X = left/right, Y = front/back, Z = up). +X swings a hanging limb backwards, -X forwards.
    They are converted to bone-local quaternions when keyed.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Euler, Quaternion

D2R = math.pi / 180.0

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30

def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def mat(name, hexcol, emissive=0.0):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    r, g, b = ((hexcol >> 16) & 255) / 255, ((hexcol >> 8) & 255) / 255, (hexcol & 255) / 255
    lin = (srgb2lin(r), srgb2lin(g), srgb2lin(b), 1)
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = lin
    bsdf.inputs['Roughness'].default_value = 1.0
    bsdf.inputs['Metallic'].default_value = 0.0
    if emissive > 0:
        bsdf.inputs['Emission Color'].default_value = lin
        bsdf.inputs['Emission Strength'].default_value = emissive
    m.diffuse_color = lin
    return m

# ------------------------------------------------------------------ mesh helpers
def obj_from_bmesh(bm, name, material, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if material: me.materials.append(material)
    return o

def _frames(pts, up_hint):
    n = len(pts); tans = []
    for i in range(n):
        a = pts[max(i - 1, 0)]; b = pts[min(i + 1, n - 1)]
        t = b - a
        tans.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
    ref = up_hint.copy()
    if abs(ref.dot(tans[0])) > 0.95: ref = Vector((0, 1, 0)) if abs(tans[0].y) < 0.9 else Vector((1, 0, 0))
    side = tans[0].cross(ref).normalized(); out = []
    for i, t in enumerate(tans):
        if i > 0:
            side = side - t * side.dot(t)
            if side.length < 1e-6: side = t.cross(ref)
            side.normalize()
        out.append((t, side, side.cross(t).normalized()))
    return out

def tube(name, pts, radii, material, segs=12, ellipse=None, cap0=True, cap1=True, up=(0, 0, 1),
         smooth=True, twist=0.0, shape=None, offsets=None):
    """Sweep a ring along pts. radii: float or list. ellipse: [(sx, sy)] per point (side, normal axes).
    shape(i, angle) -> radius multiplier. offsets(i, angle) -> Vector added to the ring vertex."""
    pts = [Vector(p) for p in pts]
    if not isinstance(radii, (list, tuple)): radii = [radii] * len(pts)
    fr = _frames(pts, Vector(up))
    bm = bmesh.new(); rings = []
    for i, p in enumerate(pts):
        t, s, nm = fr[i]
        ex, ey = ellipse[i] if ellipse else (1, 1)
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs + twist
            m = shape(i, a) if shape else 1.0
            v = p + (s * math.cos(a) * ex + nm * math.sin(a) * ey) * radii[i] * m
            if offsets: v = v + offsets(i, a)
            ring.append(bm.verts.new(v))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(segs):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]))
    if cap0 and radii[0] > 1e-5: bm.faces.new(list(reversed(rings[0])))
    if cap1 and radii[-1] > 1e-5: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bmesh(bm, name, material, smooth)

def lathe(name, profile, material, segs=16, center=(0, 0, 0), sx=1.0, sy=1.0, **kw):
    """profile: [(z, r)] around a vertical axis through center; sx/sy scale X / Y (depth)."""
    c = Vector(center)
    pts = [c + Vector((0, 0, z)) for z, r in profile]
    return tube(name, pts, [r for z, r in profile], material, segs=segs, ellipse=[(sx, sy)] * len(pts), up=(0, 1, 0), **kw)

def box(name, size, loc, material, rot=(0, 0, 0), bevel=0.0, segs=3, smooth=True):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    o = obj_from_bmesh(bm, name, material, smooth=smooth)
    if bevel > 0:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = segs; md.limit_method = 'NONE'
    o.location = loc; o.rotation_euler = Euler([r * D2R for r in rot])
    return apply_all(o)

def sphere(name, r, loc, material, scale=(1, 1, 1), segs=16, rings=10, rot=(0, 0, 0), smooth=True):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
    o = obj_from_bmesh(bm, name, material, smooth=smooth)
    o.location = loc; o.scale = scale; o.rotation_euler = Euler([x * D2R for x in rot])
    return apply_all(o)

def ico(name, r, loc, material, scale=(1, 1, 1), sub=1, rot=(0, 0, 0), smooth=False):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    o = obj_from_bmesh(bm, name, material, smooth=smooth)
    o.location = loc; o.scale = scale; o.rotation_euler = Euler([x * D2R for x in rot])
    return apply_all(o)

def cone(name, r0, r1, depth, loc, material, segs=8, rot=(0, 0, 0), scale=(1, 1, 1), smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=depth)
    o = obj_from_bmesh(bm, name, material, smooth=smooth)
    o.location = loc; o.rotation_euler = Euler([x * D2R for x in rot]); o.scale = scale
    return apply_all(o)

def poly(name, verts, faces, material, smooth=False, solidify=0.0):
    bm = bmesh.new(); vs = [bm.verts.new(Vector(v)) for v in verts]
    for f in faces: bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = obj_from_bmesh(bm, name, material, smooth)
    if solidify: add_solidify(o, solidify); apply_all(o)
    return o

def add_subsurf(o, lvl=1):
    md = o.modifiers.new('sub', 'SUBSURF'); md.levels = lvl; md.render_levels = lvl
    return o

def add_solidify(o, t, offset=-1):
    md = o.modifiers.new('sol', 'SOLIDIFY'); md.thickness = t; md.offset = offset; md.use_even_offset = True
    return o

def apply_all(o):
    for md in list(o.modifiers):
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.object.modifier_apply(modifier=md.name)
    o.data.transform(o.matrix_basis)
    o.matrix_basis = Matrix.Identity(4)
    return o

def finish(o, sub=0, solid=0.0, smooth=True):
    if solid: add_solidify(o, solid)
    if sub: add_subsurf(o, sub)
    apply_all(o)
    for p in o.data.polygons: p.use_smooth = smooth
    return o

def mirror_x(o, name=None):
    me = o.data.copy()
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0))); me.flip_normals()
    n = bpy.data.objects.new(name or o.name + '_m', me)
    bpy.context.scene.collection.objects.link(n)
    return n

def transform(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    o.location = loc; o.rotation_euler = Euler([x * D2R for x in rot]); o.scale = scale
    return apply_all(o)

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for p in objs: p.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name; o.data.name = name
    return o

# ------------------------------------------------------------------ armature + skinning
def armature(name, bones):
    """bones: list of (name, head, tail, parent[, deform])."""
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for b in bones:
        e = arm.edit_bones.new(b[0]); e.head = b[1]; e.tail = b[2]; e.roll = 0
        e.use_deform = b[4] if len(b) > 4 else True
        if b[3]: e.parent = eb[b[3]]; e.use_connect = False
        eb[b[0]] = e
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones: pb.rotation_mode = 'QUATERNION'
    return ob

def _seg_dist(p, a, b):
    ab = b - a; L2 = ab.length_squared
    u = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, (p - a).dot(ab) / L2))
    return (p - (a + ab * u)).length

def skin(obj, arm, bones=None, rigid=None, fn=None, power=6.0):
    """Tag a part with vertex weights: rigid bone, inverse-distance blend of allowed bones, or fn(co)->{bone:w}."""
    A = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}
    for v in obj.data.vertices:
        co = v.co
        if rigid: w = {rigid: 1.0}
        elif fn: w = fn(co)
        else:
            ds = sorted((_seg_dist(co, *A[n]), n) for n in bones)[:2]
            if len(ds) == 1: w = {ds[0][1]: 1.0}
            else:
                (d0, n0), (d1, n1) = ds
                w0 = 1.0 / max(d0, 1e-4) ** power; w1 = 1.0 / max(d1, 1e-4) ** power
                w = {n0: w0 / (w0 + w1), n1: w1 / (w0 + w1)}
        for n, x in w.items():
            if x <= 1e-4: continue
            if n not in obj.vertex_groups: obj.vertex_groups.new(name=n)
            obj.vertex_groups[n].add([v.index], x, 'REPLACE')
    return obj

def bind_all(arm, parts, name='body'):
    body = join(parts, name)
    body.parent = arm
    md = body.modifiers.new('arm', 'ARMATURE'); md.object = arm
    return body

# ------------------------------------------------------------------ animation
class Animator:
    """Authors clips by sampling a pose function at 30 fps, then bakes constraints (leg IK) to FK keys.
    fn(u, t) -> {bone: (rx, ry, rz) | {'rot':..., 'loc':...}} with u = normalised phase (loops) or t."""
    def __init__(self, arm, fps=30):
        self.arm = arm; self.fps = fps
        self.rest = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
        self.clips = []

    def _key(self, pose, frame):
        pbs = self.arm.pose.bones
        for bn, val in pose.items():
            pb = pbs.get(bn)
            if pb is None: continue
            rot = loc = None
            if isinstance(val, dict): rot, loc = val.get('rot'), val.get('loc')
            elif bn.startswith('ik_') or bn.startswith('pole_'): loc = val
            else: rot = val
            R = self.rest[bn]
            if rot is not None:
                Dq = Euler((rot[0] * D2R, rot[1] * D2R, rot[2] * D2R), 'XYZ').to_matrix()
                pb.rotation_quaternion = (R.inverted() @ Dq @ R).to_quaternion()
                pb.keyframe_insert('rotation_quaternion', frame=frame, group=bn)
            if loc is not None:
                pb.location = R.inverted() @ Vector(loc)
                pb.keyframe_insert('location', frame=frame, group=bn)

    def clip(self, name, dur, fn, loop=True):
        arm = self.arm; arm.animation_data_create()
        for pb in arm.pose.bones:
            pb.rotation_quaternion = Quaternion(); pb.location = Vector(); pb.scale = Vector((1, 1, 1))
        act = bpy.data.actions.new(name + '_src')
        arm.animation_data.action = act
        n = max(2, int(round(dur * self.fps)))
        for f in range(n + 1):
            t = f / self.fps
            self._key(fn(f / n, t), f)
        self.clips.append((name, act, n))

    def bake_all(self):
        arm = self.arm; scn = bpy.context.scene
        bpy.ops.object.select_all(action='DESELECT')
        arm.select_set(True); bpy.context.view_layer.objects.active = arm
        bpy.ops.object.mode_set(mode='POSE')
        for b in arm.data.bones: b.select = b.use_deform and not b.name.startswith(('scarf', 'socket', 'tail', 'fx'))
        out = []
        for name, act, n in self.clips:
            arm.animation_data.action = act
            scn.frame_start = 0; scn.frame_end = n
            bpy.ops.nla.bake(frame_start=0, frame_end=n, only_selected=True, visual_keying=True,
                             clear_constraints=False, use_current_action=False, bake_types={'POSE'})
            baked = arm.animation_data.action; baked.name = name
            for fc in list(baked.fcurves):
                if fc.data_path.endswith('.scale'): baked.fcurves.remove(fc)
            baked.use_fake_user = True; out.append(baked)
            bpy.data.actions.remove(act)
        bpy.ops.object.mode_set(mode='OBJECT')
        for pb in arm.pose.bones:
            for c in list(pb.constraints): pb.constraints.remove(c)
            pb.rotation_quaternion = Quaternion(); pb.location = Vector()
        arm.animation_data.action = None
        for a in out:
            tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
            tr.strips.new(a.name, 0, a); tr.mute = True
        return out

def ik_chain(arm, end_bone, target, pole=None, chain=2, pole_angle=-90, copy_rot=None):
    c = arm.pose.bones[end_bone].constraints.new('IK')
    c.target = arm; c.subtarget = target; c.chain_count = chain
    if pole: c.pole_target = arm; c.pole_subtarget = pole; c.pole_angle = pole_angle * D2R
    if copy_rot:
        cr = arm.pose.bones[copy_rot].constraints.new('COPY_ROTATION'); cr.target = arm; cr.subtarget = target
    return c

def export_glb(path, objects, anim=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True,
        export_animations=anim, export_animation_mode='NLA_TRACKS',
        export_def_bones=True, export_yup=True, export_texcoords=False, export_normals=True,
        export_materials='EXPORT', export_skins=True, export_morph=False,
        export_optimize_animation_size=True, export_force_sampling=True, export_frame_step=1,
        export_anim_single_armature=True, export_reset_pose_bones=True)

def consolidate(root):
    """Join the direct mesh children of every node under root into one mesh per node (fewer draw calls)."""
    nodes = [root] + [o for o in root.children_recursive if o.type == 'EMPTY']
    for n in nodes:
        meshes = [c for c in n.children if c.type == 'MESH']
        if len(meshes) > 1:
            j = join(meshes, n.name + '_mesh')

def node(name, loc=(0, 0, 0), parent=None):
    """Empty used as an animation pivot (exported as a glTF node)."""
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    if parent: e.parent = parent
    e.location = Vector(loc) - (world_pos(parent) if parent else Vector())
    return e

def world_pos(o):
    p = Vector(); x = o
    while x: p += x.location; x = x.parent
    return p

def put(pivot, *meshes, name=None):
    """Parent meshes (built in world space) under pivot, joined into one mesh."""
    ms = [m for m in meshes if m is not None]
    if not ms: return None
    m = join(ms, name or (pivot.name + '_mesh')) if len(ms) > 1 else ms[0]
    off = world_pos(pivot)
    m.data.transform(Matrix.Translation(-off))
    m.parent = pivot
    return m

def paint_by(o, fn):
    """Set face material_index = fn(face_center) (materials must already be appended)."""
    for p in o.data.polygons:
        p.material_index = fn(p.center)
    return o

def add_mat(o, *ms):
    for m in ms:
        if m.name not in [x.name for x in o.data.materials]: o.data.materials.append(m)
    return o
