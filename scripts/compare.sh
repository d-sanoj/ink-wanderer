#!/bin/bash
# scripts/compare.sh -> docs/shots/c-*.jpg : v2 concept sheet beside in-engine model close-ups
# (needs the vite dev server on :5199: npx vite --port 5199 --strictPort)
set -e
mk() { # name concept "q1|q2|..."   (ONLY=wren,moth to limit)
  if [ -n "$ONLY" ] && [[ ",$ONLY," != *",$1,"* ]]; then return; fi
  rm -f /tmp/g/c-*.png
  WAIT=${WAIT:-1500} node scripts/gallery-shot.mjs /tmp/g/c.png "$3" 700 700 | grep ERR | grep -v 404 || true
  python3 - "$1" "$2" <<'PY'
import sys, glob
from PIL import Image
fs = sorted(glob.glob('/tmp/g/c-*.png'), key=lambda f: int(f.split('-')[-1][:-4]))
ims = [Image.open(f).convert('RGB') for f in fs]
H = 700
con = Image.open(sys.argv[2]).convert('RGB'); con = con.resize((int(con.width * H / con.height), H))
out = Image.new('RGB', (con.width + H * len(ims) + 8 * len(ims), H), (30, 22, 28))
out.paste(con, (0, 0)); x = con.width + 8
for im in ims: out.paste(im, (x, 0)); x += H + 8
out.thumbnail((2400, 2400)); out.save('docs/shots/c-' + sys.argv[1] + '.jpg', quality=86)
print('docs/shots/c-' + sys.argv[1] + '.jpg')
PY
}
C=docs/concepts
mk wren $C/v2-01-wren-traveller.jpg "m=wren:idle&dist=3.2&h=1.05&yaw=0.35&blade=back|m=wren:idle&dist=3.2&h=1.1&yaw=2.7&blade=back|m=wren:attack_heavy&t=0.36&dist=3.6&h=1.1&yaw=0.9&blade=hand"
mk moth $C/v2-02-moth-companion.jpg "m=moth:idle:2&dist=3.2&h=1.3&y=1.0&yaw=0.3&pitch=0.05|m=moth:idle:2&dist=3.2&h=1.3&y=1.0&yaw=1.2&pitch=0.05"
mk blade $C/v2-06-strut-blade.jpg "m=blade:idle:1.2&dist=1.7&h=0.6&yaw=0.2&y=0.1|m=wren:idle_armed&dist=2.6&h=1.0&yaw=0.6&blade=hand"
mk skitterer $C/v2-03b-skitterer.jpg "m=skitterer&dist=4.2&h=0.45&yaw=0.6&pitch=0.35|m=skitterer&dist=4.2&h=0.45&yaw=1.57&pitch=0.15"
mk enemies $C/v2-03-enemies.jpg "m=sentinel&dist=5&h=1.3&yaw=0.5|m=caster&dist=4.5&h=1.5&yaw=0.3"
mk warden $C/v2-04-bosses.jpg "m=warden&dist=7.5&h=2.6&yaw=0.5|m=warden&dist=7.5&h=2.6&yaw=2.3"
mk leviathan $C/v2-04b-leviathan.jpg "m=leviathan_head&y=3&yaw=0.35&dist=13&h=3&pitch=0.1|m=leviathan_head,leviathan_seg&y=3&spread=6&yaw=1.3&dist=15&h=3.5&pitch=0.2"
mk pilgrims $C/v2-05-pilgrims.jpg "m=pilgrim_elder,pilgrim_merchant,pilgrim_courier:idle:0.8&a=idle&dist=4.6&h=1.0&yaw=0.2&spread=1.0|m=pilgrim_keeper,pilgrim_sage&a=talk&dist=3.6&h=1.0&yaw=0.2&spread=1.0"
