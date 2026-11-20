import bpy, sys, numpy as np
sys.path.insert(0, '/workspace/ua-x/tools')
from mbmesh import read_mesh
import struct
MB = '/workspace/ua-x/worm/Free Worm Rigged/Free Worm Monster_rigged.mb'
d = open(MB, 'rb').read()
def uv_block(rest, nfv):
    # 'map1' name, count, floats, count, indices
    i = rest.find(b'map1\x00')
    off = i + 5
    n = struct.unpack('>I', rest[off:off+4])[0]; off += 4
    U = np.frombuffer(rest[off:off+n*4], dtype='>f4').reshape(-1, 2); off += n*4
    m = struct.unpack('>I', rest[off:off+4])[0]; off += 4
    I = np.frombuffer(rest[off:off+m*4], dtype='>u4').astype(np.int64)
    return U, I
def build(name, shape):
    V, E, faces, rest, *_ = read_mesh(d, shape)
    me = bpy.data.meshes.new(name)
    me.from_pydata([(v[0], -v[2], v[1]) for v in V], [], faces)
    try:
        U, I = uv_block(rest, sum(len(f) for f in faces))
        if len(I) == sum(len(f) for f in faces):
            uvl = me.uv_layers.new(name='UVMap')
            uv = U[I]
            uvl.data.foreach_set('uv', uv.astype(np.float32).ravel())
    except Exception as e: print('uv fail', name, e)
    me.validate(); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o
def import_worm():
    objs = [build('Body', 'BodyShapeOrig')]
    for s in ['teeth_Shape1Orig1', 'teeth_Shape4Orig3', 'teeth_Shape5Orig4', 'teeth_Shape2Orig2', 'teeth_Shape3Orig5']:
        objs.append(build('teeth_' + s[-1], s))
    return objs
if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = import_worm()
    for o in objs[1:]: bpy.data.objects.remove(o)
    objs=objs[:1]
    for o in objs: print(o.name, len(o.data.vertices), [round(x,1) for x in o.dimensions])
    img = bpy.data.images.load('/workspace/ua-x/worm/Free Worm Rigged/texture/Worm_SSS_Color.jpg')
    m = bpy.data.materials.new('w'); m.use_nodes = True
    t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
    m.node_tree.links.new(t.outputs[0], m.node_tree.nodes['Principled BSDF'].inputs[0])
    objs[0].data.materials.append(m)
    argv = sys.argv[sys.argv.index('--')+1:]
    sys.argv = sys.argv[:sys.argv.index('--')+1] + [argv[0]]
    exec(open('/workspace/ua-x/tools/preview.py').read())
