"""Draws the app icons in public/icons/ from the arch mark used as the page's favicon (index.html), so every icon is original and
reproducible. python tools/make_icons.py"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'public' / 'icons'
TERRACOTTA, CREAM = (163, 74, 50, 255), (250, 246, 240, 255)


def arch(scale, ox, oy):
    """the favicon path M4 30V15a12 12 0 0 1 24 0v15h-6V16a6 6 0 0 0-12 0v14z on a 32-unit grid, as one polygon"""
    pts = [(4, 30), (4, 15)]
    pts += [(16 - 12 * math.cos(t), 15 - 12 * math.sin(t)) for t in [i * math.pi / 64 for i in range(65)]]
    pts += [(28, 30), (22, 30), (22, 16)]
    pts += [(16 + 6 * math.cos(t), 16 - 6 * math.sin(t)) for t in [i * math.pi / 64 for i in range(65)]]
    pts += [(10, 30)]
    return [(ox + x * scale, oy + y * scale) for x, y in pts]


def icon(px, mark, rounded, path):
    s = 4  # drawn at 4x and reduced, for smooth edges
    im = Image.new('RGBA', (px * s, px * s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if rounded: d.rounded_rectangle([0, 0, px * s - 1, px * s - 1], radius=px * s * 0.22, fill=TERRACOTTA)
    else: d.rectangle([0, 0, px * s, px * s], fill=TERRACOTTA)  # maskable: full bleed, the platform cuts the shape
    w = px * s * mark; sc = w / 24  # the arch spans x 4..28 and y 3..30 of its grid
    d.polygon(arch(sc, (px * s - w) / 2 - 4 * sc, (px * s - 27 * sc) / 2 - 3 * sc), fill=CREAM)
    im.resize((px, px), Image.LANCZOS).save(OUT / path, optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
icon(192, 0.56, True, 'icon-192.png')
icon(512, 0.56, True, 'icon-512.png')
icon(512, 0.42, False, 'maskable-512.png')  # inside the 80 % safe circle
icon(180, 0.52, False, 'apple-touch-icon.png')  # iOS rounds the corners itself
print('icons written to', OUT)
