"""Draws the shoulder flags of the special forces skins: tools/blender/flags/<id>.png (128 x 80).
build_soldier.py --flag puts one on each upper arm.

  python tools/blender/flags.py
"""
import math, os
from PIL import Image, ImageDraw

W, H, K = 128, 80, 4 # drawn K times larger, then scaled down for smooth edges
w, h = W * K, H * K

def kz(d):
    gold = (254, 197, 12)
    d.rectangle([0, 0, w, h], fill=(0, 175, 202))
    cx, cy, r = w * 0.54, h * 0.40, h * 0.17
    for i in range(32): # rays
        a = i * math.tau / 32; b = 0.045
        d.polygon([(cx + math.cos(a - b) * r * 1.15, cy + math.sin(a - b) * r * 1.15), (cx + math.cos(a) * r * 1.6, cy + math.sin(a) * r * 1.6),
                   (cx + math.cos(a + b) * r * 1.15, cy + math.sin(a + b) * r * 1.15)], fill=gold)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=gold)
    # the eagle under the sun: two spread wings and a body
    y = cy + r * 2.25
    for s in (-1, 1):
        d.polygon([(cx, y - h * 0.03), (cx + s * w * 0.11, y - h * 0.10), (cx + s * w * 0.24, y - h * 0.06), (cx + s * w * 0.15, y + h * 0.01),
                   (cx + s * w * 0.07, y + h * 0.05), (cx, y + h * 0.09)], fill=gold)
    # the ornament along the hoist
    x0, x1 = w * 0.055, w * 0.145
    n = 9
    for i in range(n):
        y0, y1 = h * (0.06 + 0.88 * i / n), h * (0.06 + 0.88 * (i + 1) / n); m = (y0 + y1) / 2
        d.polygon([(x0, m), ((x0 + x1) / 2, y0), (x1, m), ((x0 + x1) / 2, y1)], outline=gold, width=K * 2)
        d.ellipse([(x0 + x1) / 2 - K * 1.5, m - K * 1.5, (x0 + x1) / 2 + K * 1.5, m + K * 1.5], fill=gold)

def us(d):
    for i in range(13):
        d.rectangle([0, h * i / 13, w, h * (i + 1) / 13 + 1], fill=(178, 34, 52) if i % 2 == 0 else (255, 255, 255))
    cw, ch = w * 0.42, h * 7 / 13
    d.rectangle([0, 0, cw, ch], fill=(60, 59, 110))
    for row in range(9):
        cols = 6 if row % 2 == 0 else 5
        for c in range(cols):
            x = cw * ((c + 0.5 + (0 if cols == 6 else 0.5)) / 6); y = ch * (row + 0.5) / 9; r = K * 1.35
            d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255))

def fr(d):
    for i, c in enumerate([(0, 85, 164), (255, 255, 255), (239, 65, 53)]):
        d.rectangle([w * i / 3, 0, w * (i + 1) / 3 + 1, h], fill=c)

def uk(d):
    red, white = (200, 16, 46), (255, 255, 255)
    d.rectangle([0, 0, w, h], fill=(1, 33, 105))
    for a, b in (((0, 0), (w, h)), ((0, h), (w, 0))):
        d.line([a, b], fill=white, width=int(h * 0.2)); d.line([a, b], fill=red, width=int(h * 0.07))
    d.rectangle([w / 2 - h * 0.17, 0, w / 2 + h * 0.17, h], fill=white); d.rectangle([0, h / 2 - h * 0.17, w, h / 2 + h * 0.17], fill=white)
    d.rectangle([w / 2 - h * 0.1, 0, w / 2 + h * 0.1, h], fill=red); d.rectangle([0, h / 2 - h * 0.1, w, h / 2 + h * 0.1], fill=red)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flags')
os.makedirs(out, exist_ok=True)
for name, draw in (('kz', kz), ('us', us), ('fr', fr), ('uk', uk)):
    im = Image.new('RGB', (w, h)); d = ImageDraw.Draw(im); draw(d)
    d.rectangle([0, 0, w - 1, h - 1], outline=(24, 26, 24), width=K * 3) # stitched edge of the patch
    im.resize((W, H), Image.LANCZOS).save(os.path.join(out, name + '.png'))
    print(name)
