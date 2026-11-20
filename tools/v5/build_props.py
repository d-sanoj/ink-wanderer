"""Free CGTrader props (Royalty Free, /workspace/inkgame-user-assets/props) -> one public/models/props.glb.
Each prop: imported, cleaned (shadow cards / LODs / floors dropped), upright, origin at bottom-centre,
scaled to metres, decimated, flat per-face cel colours (texture sampled per face -> k-means palette ->
neighbour smoothing), fire parts emissive. blender -b -P tools/v5/build_props.py -- out.glb [sheet.png]"""
import sys, os, math, glob
sys.path.insert(0, '/workspace/inkgame/tools/v5'); sys.path.insert(0, '/workspace/inkgame/tools/v4')
import bpy, bmesh, numpy as np
from mathutils import Vector, Matrix
from toon import flat_material, emissive_material, activate, hx, preview_sheet
import conv
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/v5/props_raw.glb'
P = '/workspace/inkgame-user-assets/props/'
RUINS = P + 'Stylized+Ruins-Merged_Assets.fbx'
# name: (file, keep(obj name) -> bool, height m (or ('max', m)), target tris, colour mode, k colours, extra)
SPEC = {
  'ruin_pillar_deco': (RUINS, lambda n: n == 'Big_DecoPillar', 5.6, 900, ('stone', 0xeedcc0), 0, {}),
  'ruin_pillar_flat': (RUINS, lambda n: n == 'Small_FlatPillar', 4.0, 500, ('stone', 0xe8d2b4), 0, {}),
  'ruin_section':     (RUINS, lambda n: n == 'Pillar_Section', 1.2, 200, ('stone', 0xdcc2a2), 0, {}),
  'ruin_base':        (RUINS, lambda n: n == 'Pillar_Base', 0.8, 400, ('stone', 0xd4b898), 0, {}),
  'ruin_capitel':     (RUINS, lambda n: n == 'Capitel', 0.9, 500, ('stone', 0xeedcc0), 0, {}),
  'ruin_cover':       (RUINS, lambda n: n == 'Cover', ('max', 7.5), 1200, ('stone', 0xe2c9a9), 0, {}),
  'arch':             (P + 'x_Arch_FreeFBX/Arch_Free/fbxArch.fbx', lambda n: n == 'arch', 7.0, 1800, ('stone', 0xe6cfae), 0, {'up': 'longest', 'flip': True}),
  'column':           (P + 'x_Ruins_ColumnFBX/Ruins_Column/fbxColumns.fbx', lambda n: n.startswith('Pillar41'), 4.6, 1200, ('stone', 0xf0dfc6), 0, {'up': 'longest'}),
  'rock_cluster':     (P + 'desert_rock_cluster_01.FBX', lambda n: True, 2.4, 900, ('rock',), 0, {}),
  'tree_dead':        (P + 'x_tree_without_leaves1/tree_without_leaves1.fbx', lambda n: 'LOW_RES' in n, 4.2, 1400, ('solid', 0x6b4a3c), 0, {'up': 'longest'}),
  'skull':            (P + 'x_Skull+Low+Poly/Skull Low Poly/Skull Low Poly.fbx', lambda n: True, ('max', 0.55), 700, ('solid', 0xf2e8d2), 0, {}),
  'pot':              (P + 'x_untitled/untitled.fbx', lambda n: True, 0.75, 500, ('tex',), 3, {}),
  'torch':            (P + 'torch.fbx', lambda n: True, 1.5, 500, ('tex',), 3, {'up': 'longest'}),
  'bonfire':          (P + 'x_lowpoly_bonfire/lowpoly_bonfire.glb', lambda n: n != 'Main', ('max', 2.0), 2200, ('bonfire',), 0, {}),
  'tent':             (P + 'tent.fbx', lambda n: True, 2.6, 600, ('solid', 0xdcc8a0), 0, {}),
  'chest':            (P + 'x_chests_all/chests_all/chest_medium/chest_medium.fbx', lambda n: n.split('.')[0] in ('chest', 'lid', 'gold'), 0.75, 900, ('mat', {'lid': 0x9a6a42, 'chest': 0x9a6a42, 'gold': 0xe2b54a}, 'obj'), 0, {'rot': (90, 0, 0)}),
}

def find_img(name):
    base = os.path.basename(name)
    hits = [f for f in glob.glob(P + '**/*', recursive=True) if os.path.basename(f).lower() == base.lower()]
    return hits[0] if hits else None

def base_color_tex(m):
    if not m or not m.use_nodes: return None
    bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf and bsdf.inputs['Base Color'].is_linked:
        n = bsdf.inputs['Base Color'].links[0].from_node
        for _ in range(4):
            if n.type == 'TEX_IMAGE': break
            ins = [i for i in n.inputs if i.is_linked]
            if not ins: break
            n = ins[0].links[0].from_node
        if n.type == 'TEX_IMAGE' and n.image:
            img = n.image
            try:
                if img.size[0] > 0:
                    w, h = img.size; a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(h, w, 4)[:, :, :3].copy()
            except Exception: pass
            f = find_img(img.filepath or img.name)
            if f: return conv.load_np(f)
    return None

def import_file(f):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(f)[1].lower()
    if ext == '.fbx': bpy.ops.import_scene.fbx(filepath=f)
    else: bpy.ops.import_scene.gltf(filepath=f)

def face_colors(o, mode, k):
    me = o.data; n = len(me.polygons)
    mi = np.empty(n, np.int32); me.polygons.foreach_get('material_index', mi)
    N = np.array([list(p.normal) for p in me.polygons]); C = np.array([list(p.center) for p in me.polygons])
    if mode[0] in ('stone', 'solid', 'rock'):
        b = conv.hexrgb(mode[1] if len(mode) > 1 else 0x9a6f63).astype(np.float64)
        if mode[0] == 'solid': return np.tile(b, (n, 1))
        rng = np.random.default_rng(3)
        if mode[0] == 'rock':   # three rusty desert tones by facet
            pal = np.array([conv.hexrgb(h) for h in (0xa8716b, 0xbc8676, 0x8e5d5a)])
            return pal[rng.integers(0, 3, n)]
        cols = np.tile(b, (n, 1)) * (1 + rng.uniform(-0.04, 0.04, (n, 1)))   # tiny per-face variation, still flat
        cols[N[:, 2] < -0.5] *= 0.88   # undersides a touch darker
        return cols
    if mode[0] == 'mat':
        out = np.zeros((n, 3)) + conv.hexrgb(0x9a6a42)
        for i, p in enumerate(me.polygons):
            key = me.materials[p.material_index].name if me.materials else ''
            if len(mode) > 2: key = me.attributes['srcobj'].data[i].value if 'srcobj' in me.attributes else key
            for sub, h in mode[1].items():
                if (isinstance(key, str) and sub.lower() in key.lower()) or (isinstance(key, int) and OBJNAMES.get(key, '').startswith(sub)): out[i] = conv.hexrgb(h)
        # trim faces on the wood (bands) slightly darker for read
        return out
    if mode[0] == 'bonfire':
        out = np.zeros((n, 3))
        for i, p in enumerate(me.polygons):
            mn = me.materials[p.material_index].name if me.materials else ''
            out[i] = conv.hexrgb(0x6e4a36 if 'Material.01' in mn else 0x8f8a86)
        return out
    cols = np.zeros((n, 3)); have = np.zeros(n, bool)
    for idx, m in enumerate(me.materials):
        sel = mi == idx
        if not sel.any(): continue
        tex = base_color_tex(m)
        if tex is not None and me.uv_layers.active:
            cols[sel] = conv.face_tex_colors(o, tex)[sel]; have[sel] = True
        elif m and m.use_nodes:
            bsdf = next((x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'), None)
            if bsdf: c = np.array(bsdf.inputs['Base Color'].default_value[:3]); cols[sel] = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055); have[sel] = True
    if not have.all(): cols[~have] = conv.hexrgb(0xb08a6a)
    cols = conv.smooth_faces(cols, o, rounds=2)
    if k: cols, _, _ = conv.quantize(cols, min(k, max(1, n - 1)))
    return cols

out_objs = []
OBJNAMES = {}
mat = None
for name, (f, keep, height, tris, mode, k, extra) in SPEC.items():
    import_file(f)
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and keep(o.name)]
    if not objs: print('MISSING', name); continue
    for o in list(bpy.context.scene.objects):
        if o not in objs: bpy.data.objects.remove(o)
    for o in objs:
        o.parent = None if o.parent not in objs else o.parent
    conv.apply_transforms(objs)
    OBJNAMES = {}
    if mode[0] == 'mat' and len(mode) > 2:   # remember which source object each face came from
        for oi, o in enumerate(objs):
            OBJNAMES[oi] = o.name.split('.')[0]
            a = o.data.attributes.new('srcobj', 'INT', 'FACE')
            for d in a.data: d.value = oi
    if extra.get('rot'):
        from mathutils import Euler
        R = Euler([math.radians(x) for x in extra['rot']]).to_matrix().to_4x4()
        for o in objs: o.data.transform(R)
    # fire parts (bonfire) stay a separate emissive object
    fire = [o for o in objs if o.name.startswith('Fire')]
    solid = [o for o in objs if o not in fire]
    body = conv.join(solid, name) if len(solid) > 1 else solid[0]; body.name = name
    if fire: fire_o = conv.join(fire, name + '_fire') if len(fire) > 1 else fire[0]; fire_o.name = name + '_fire'
    parts = [body] + ([fire_o] if fire else [])
    # upright: longest axis -> Z when asked
    if extra.get('up') == 'longest':
        mn, mx = conv.bbox(parts); d = mx - mn; ax = max(range(3), key=lambda i: d[i])
        R = {0: Matrix.Rotation(math.pi / 2, 4, 'Y'), 1: Matrix.Rotation(-math.pi / 2, 4, 'X'), 2: Matrix()}[ax]
        for o in parts: o.data.transform(R)
    if extra.get('flip'):
        for o in parts: o.data.transform(Matrix.Rotation(math.pi, 4, 'Y'))
    mn, mx = conv.bbox(parts); d = mx - mn
    s = (height[1] / max(d)) if isinstance(height, tuple) else height / d.z
    T = Matrix.Scale(s, 4) @ Matrix.Translation(-Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z)))
    for o in parts: o.data.transform(T); o.data.update()
    # decimate (fire budget small)
    budget = {body.name: tris}
    if fire: budget[fire_o.name] = 260
    for o in parts:
        activate(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.0005); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
        conv.decimate(o, budget[o.name])
    cols = face_colors(body, mode, k)
    conv.set_face_colors(body, cols)
    mat = flat_material('toon')
    body.data.materials.clear(); body.data.materials.append(mat)
    for p in body.data.polygons: p.use_smooth = False
    if fire:
        for p in fire_o.data.polygons: p.use_smooth = False
        fire_o.data.materials.clear(); fire_o.data.materials.append(emissive_material('flame', 0xffa640))
        fire_o.parent = body
    tri = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print('PROP', name, 'tris', tri, 'size', tuple(round(x, 2) for x in (conv.bbox([body])[1] - conv.bbox([body])[0])))
    # stash: write a temp blend per prop, merged at the end
    bpy.ops.wm.save_as_mainfile(filepath=f'/tmp/v5/prop_{name}.blend')

# merge all into one scene (side by side for the preview sheet) and export
bpy.ops.wm.read_factory_settings(use_empty=True)
x = 0
for name in SPEC:
    pth = f'/tmp/v5/prop_{name}.blend'
    if not os.path.exists(pth): continue
    with bpy.data.libraries.load(pth) as (a, b): b.objects = [n for n in a.objects if n.startswith(name)]
    for o in b.objects:
        bpy.context.scene.collection.objects.link(o)
roots = [o for o in bpy.context.scene.objects if o.parent is None]
# torch flame: a small emissive cone on the torch head
if 'torch' in bpy.data.objects:
    t = bpy.data.objects['torch']; top = max(v.co.z for v in t.data.vertices)
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.09, radius2=0, depth=0.3, location=(0, 0, top + 0.12))
    fl = bpy.context.active_object; fl.name = 'torch_fire'; fl.data.materials.append(bpy.data.materials.get('flame') or emissive_material('flame', 0xffa640)); fl.parent = t
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_animations=False,
    export_texcoords=False, export_normals=True, export_materials='EXPORT', export_vertex_color='ACTIVE', export_yup=True)
print('EXPORTED', OUT)
if len(argv) > 1:
    # contact sheet: each root shown alone
    import subprocess
    files = []
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'VERTEX'; sc.display.shading.show_object_outline = True
    sc.render.resolution_x = sc.render.resolution_y = 300
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); cam.type = 'ORTHO'; sc.camera = co
    for r in roots:
        for o in roots: o.hide_render = (o is not r)
        for o in roots:
            for ch in o.children: ch.hide_render = o.hide_render
        mn, mx = conv.bbox([r]); c = (mn + mx) / 2; s = max(mx - mn) * 1.25
        cam.ortho_scale = s; d = Vector((0.7, -0.7, 0.45)).normalized()
        co.location = c + d * s * 3; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        f = f'/tmp/v5/pp_{r.name}.png'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); files.append((f, r.name))
    subprocess.run(['python3', '-c', f"""
from PIL import Image, ImageDraw
fs={files!r}
ims=[(Image.open(f),n) for f,n in fs]; cols=6; rows=(len(ims)+cols-1)//cols
o=Image.new('RGB',(cols*300,rows*300),'white')
for i,(im,n) in enumerate(ims): o.paste(im,((i%cols)*300,(i//cols)*300)); ImageDraw.Draw(o).text(((i%cols)*300+5,(i//cols)*300+5),n,fill=(0,0,0))
o.save({argv[1]!r})
"""])
