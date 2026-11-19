#!/bin/bash
# scripts/sheet.sh out.jpg cols "query1|query2|..."  -> contact sheet (vite dev server on :5199)
out=$1; cols=$2; q=$3
rm -f /tmp/g/s-*.png
WAIT=${WAIT:-900} node scripts/gallery-shot.mjs /tmp/g/s.png "$q" ${SZ:-600} ${SZ:-600} | grep ERR | grep -v 404
python3 - "$out" "$cols" <<'PY'
import sys, glob
from PIL import Image
fs = sorted(glob.glob('/tmp/g/s-*.png'), key=lambda f: int(f.split('-')[-1][:-4]))
ims = [Image.open(f) for f in fs]; c = int(sys.argv[2]); w, h = ims[0].size
r = (len(ims) + c - 1) // c
out = Image.new('RGB', (w * c, h * r), 'white')
for i, im in enumerate(ims): out.paste(im, ((i % c) * w, (i // c) * h))
out.thumbnail((1600, 1600)); out.save(sys.argv[1], quality=85)
PY
