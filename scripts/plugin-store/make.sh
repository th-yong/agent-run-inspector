#!/bin/bash
# Catalog images for the Orca plugin (plugin/assets): icon, cover and six screenshots, from the panel on made-up
# data (plugin/src/fake.ts, clock pinned to 17:20) drawn at 3x and placed in Designer's frames (compose.html).
# Needs: aside (the browser, DPR 2; the panel iframe is scaled 1.5x), python3 with Pillow, rsvg-convert. Port 7461.
# Run from the repo root: bash scripts/plugin-store/make.sh
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd); A=$D/../../plugin/assets; cd "$D"
node build.mjs ../../plugin/src h 2>/dev/null
python3 srv.py "$D" & SRV=$!; trap 'kill $SRV' EXIT; sleep 1
RH='const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round) }; const all = (s) => [...d.querySelectorAll(s)];'
./shoot.sh dark.png dark 320 1400 "$RH out = { lanes: R(d.querySelector('.lanes')), list: R(d.querySelector('.list')) }"
./shoot.sh sheet.png dark 320 600 "$RH d.documentElement.style.scrollbarWidth = 'none'; await wait(300); click(all('g.bar.k-question.open')[0]); await wait(800); d.scrollingElement.scrollTop = 9999; await wait(300); d.scrollingElement.scrollTop += Math.floor(all('line.base')[3].getBoundingClientRect().top) - 21; await wait(300); out = { dev: R(all('line.base')[3]), sheet: R(d.querySelector('.sheet')) }"
./shoot.sh bot.png dark 320 1400 "$RH click(all('button.name')[4]); await wait(800); d.activeElement?.blur(); out = { detail: R(d.querySelector('.detail')) }"
./shoot.sh inst-dark.png 'dark%26missing' 320 1400 "$RH out = { card: R(d.querySelector('.box.card')) }"
./shoot.sh inst-light.png missing 320 1400 "$RH out = { card: R(d.querySelector('.box.card')) }"
./shoot.sh light790.png '' 790 900 "$RH const t = d.querySelector('.time'); for (let i = 0; i < 6; i++) { t.scrollLeft = 0; t.dispatchEvent(new Event('scroll')); await wait(700) } out = { win: d.querySelector('.win')?.textContent }"
for f in f1 f2 f3 f4 f5 f6 f7; do ./frame.sh $f out-$f.png; done
python3 - "$A" <<'PY'
import sys, re
from PIL import Image
A = sys.argv[1]
for i, (name, size) in enumerate([('cover', (1600, 1000)), ('2-lanes', (1920, 1200)), ('3-tap-a-box', (1920, 1200)), ('4-at-a-glance', (1920, 1200)),
                                  ('5-scroll-back', (1920, 1200)), ('6-install', (1920, 1200)), ('7-bot-detail', (1920, 1200))], 1):
    Image.open(f'out-f{i}.png').convert('RGB').resize(size, Image.LANCZOS).save(f'{A}/{name}.webp', 'WEBP', quality=95, method=6)
svg = re.search(r'<svg id="icon".*?</svg>', open('compose.html').read(), re.S).group(0).replace(' id="icon"', '')
open('icon.svg', 'w').write(svg)
PY
rsvg-convert -w 512 -h 512 icon.svg -o "$A/icon.png"; rm icon.svg
ls -l "$A"
