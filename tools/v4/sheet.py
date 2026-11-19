import json, sys
from PIL import Image, ImageDraw
L = json.load(open('/tmp/as_list.json')); n = len(L); cols = min(n, 6); rows = (n + cols - 1) // cols
W = Image.new('RGB', (cols * 384, rows * 384), 'white')
for i, (p, a) in enumerate(L):
    im = Image.open(p).convert('RGB'); W.paste(im, ((i % cols) * 384, (i // cols) * 384)); ImageDraw.Draw(W).text(((i % cols) * 384 + 4, (i // cols) * 384 + 4), a, fill=(255, 0, 0))
W.save(sys.argv[1])
