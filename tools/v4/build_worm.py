import bpy, sys, heapq, numpy as np, math
sys.path.insert(0, '/workspace/ua-x/tools')
from conv import *
exec(open('/workspace/ua-x/tools/worm_import.py').read().split("if __name__ == '__main__':")[0])
bpy.ops.wm.read_factory_settings(use_empty=True)
objs = import_worm()
for o in objs[1:]: bpy.data.objects.remove(o)
body = objs[0]; me = body.data
me.transform(Matrix.Scale(0.01, 4))
V = np.array([v.co[:] for v in me.vertices]); nV = len(V)
E = np.array([e.vertices[:] for e in me.edges])
# --- tail tip = vertex with max Y (worm lies along +Y), geodesic distance from it
tail = int(np.argmax(V[:, 1]))
adj = [[] for _ in range(nV)]
for a, b in E:
    w = float(np.linalg.norm(V[a] - V[b])); adj[a].append((b, w)); adj[b].append((a, w))
def dijkstra(src):
    d = np.full(nV, np.inf); d[src] = 0; pq = [(0.0, src)]
    while pq:
        x, u = heapq.heappop(pq)
        if x > d[u]: continue
        for v, w in adj[u]:
            if x + w < d[v]: d[v] = x + w; heapq.heappush(pq, (x + w, v))
    return d
dt = dijkstra(tail)
head = int(np.argmax(dt)); dh = dijkstra(head)
# parameter along the body from the head tip: rings of equal (dt - dh)
p = (dh - dt + dt.max()) / 2  # ~0 at head, ~L at tail
nb = 60
edges_ = np.linspace(0, p.max(), nb + 1)
C = []
for a, b in zip(edges_[:-1], edges_[1:]):
    m = (p >= a) & (p < b)
    if m.sum() > 3: C.append(V[m].mean(0))
C = np.array(C)
# smooth the centreline, extend to tips
for _ in range(3): C[1:-1] = (C[:-2] + C[1:-1] * 2 + C[2:]) / 4
C = np.vstack([V[head], C, V[tail]])
seg = np.linalg.norm(np.diff(C, axis=0), axis=1); S = np.concatenate([[0], np.cumsum(seg)]); L = S[-1]
print('length m', L)
# rotation-minimising frames along the centreline
T = np.gradient(C, S, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]
N = np.zeros_like(T); up = np.array([0, 0, 1.0])
n0 = up - T[-1] * (up @ T[-1]); N[-1] = n0 / np.linalg.norm(n0)
for i in range(len(T) - 2, -1, -1):        # transport from the tail (lies flat) to the head
    n = N[i + 1] - T[i] * (N[i + 1] @ T[i]); N[i] = n / np.linalg.norm(n)
Bn = np.cross(T, N)
# project each vertex on the polyline
def project(v):
    a = C[:-1]; b = C[1:]; ab = b - a
    u = np.clip(((v - a) * ab).sum(1) / (ab * ab).sum(1), 0, 1)
    q = a + ab * u[:, None]; d = np.linalg.norm(v - q, axis=1); i = int(np.argmin(d))
    return i, u[i], q[i]
out = np.zeros_like(V); sv = np.zeros(nV)
for k, v in enumerate(V):
    i, u, q = project(v)
    t = T[i] * (1 - u) + T[i + 1] * u; t /= np.linalg.norm(t)
    n = N[i] * (1 - u) + N[i + 1] * u; n -= t * (n @ t); n /= np.linalg.norm(n)
    b = np.cross(t, n)
    s = S[i] + seg[i] * u
    off = v - q
    # straight worm along +Y (head at y=0), belly down (-Z), 'n' = up
    out[k] = (off @ b * -1, s + off @ t, off @ n)
    sv[k] = s
for v, c in zip(me.vertices, out): v.co = c
me.update()
np.save('/workspace/ua-x/out/worm_s.npy', sv)
print('straight bbox', out.min(0), out.max(0))
img = bpy.data.images.load('/workspace/ua-x/tex/Worm_SSS_Color.png')
m = bpy.data.materials.new('w'); m.use_nodes = True
t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
m.node_tree.links.new(t.outputs[0], m.node_tree.nodes['Principled BSDF'].inputs[0])
me.materials.append(m)
bpy.ops.wm.save_as_mainfile(filepath='/workspace/ua-x/out/worm_straight.blend')
