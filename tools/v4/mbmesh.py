import struct, numpy as np, sys
def read_mesh(d, shape_name):
    i=d.find(shape_name.encode()+b'\x00'); m=d.find(b'MESH',i)
    size=struct.unpack('>Q',d[m+8:m+16])[0]; M=d[m+16:m+16+size]
    z=M.index(b'\x00'); off=z+2
    n=struct.unpack('>I',M[off:off+4])[0]; off+=4
    V=np.frombuffer(M[off:off+n*4],dtype='>f4').astype(np.float64).reshape(-1,3); off+=n*4
    ne=struct.unpack('>I',M[off:off+4])[0]; off+=4
    E=(np.frombuffer(M[off:off+ne*4],dtype='>u4').astype(np.int64)&0x1fffffff).reshape(-1,2); off+=ne*4
    nf=struct.unpack('>I',M[off:off+4])[0]; off+=4
    F=np.frombuffer(M[off:off+nf*4],dtype='>u4').astype(np.int64); off+=nf*4
    faces=[]; cur=[]
    for x in F:
        e=x & 0x1fffffff; rev = bool(x & 0x80000000)
        a,b = E[e]
        cur.append(b if rev else a)
        if x & 0x40000000: faces.append(cur); cur=[]
    return V, E, faces, M[off:], i, m, size
if __name__=='__main__':
    d=open(sys.argv[1],'rb').read()
    V,E,faces,rest,i,m,size=read_mesh(d, sys.argv[2])
    print(len(V), len(E), len(faces), 'sizes', np.bincount([len(f) for f in faces]))
    print('bbox', V.min(0), V.max(0))
    b=rest[:160]
    for k in range(0,len(b),16): print(k, b[k:k+16].hex(' '))
    print(len(rest))
