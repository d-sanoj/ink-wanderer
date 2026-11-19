import struct, sys
data = open(sys.argv[1],'rb').read()
GROUPS = {b'FOR8', b'LIST', b'CAT8', b'PROP', b'FOR4', b'LIS4', b'CAT4'}
def walk(off, end, depth, out):
    while off < end:
        tag = data[off:off+4]
        if tag in (b'FOR8',b'LIS8',b'CAT8',b'PRO8'):
            size = struct.unpack('>Q', data[off+8:off+16])[0]; hdr = 16
            body = off + hdr
            form = data[body:body+4]
            out.append((depth, tag.decode(), form.decode('latin1'), size, off))
            walk(body + 4, body + size, depth+1, out)  # NOTE: form type padded? 
            nxt = body + size
        else:
            size = struct.unpack('>Q', data[off+8:off+16])[0]; hdr=16
            out.append((depth, tag.decode('latin1'), None, size, off))
            nxt = off + hdr + ((size + 7) & ~7)
        if tag in (b'FOR8',b'LIS8',b'CAT8',b'PRO8'): nxt = off + 16 + size
        off = nxt
out=[]
walk(0, len(data), 0, out)
import collections
if len(sys.argv)>2:
    for d,t,f,s,o in out[:int(sys.argv[2])]:
        extra=''
        if t in ('CREA','STR ','SLCT'): extra = data[o+16:o+16+min(s,80)]
        print('  '*d, t, f or '', s, extra)
else:
    print(collections.Counter(t for d,t,f,s,o in out).most_common(60))
