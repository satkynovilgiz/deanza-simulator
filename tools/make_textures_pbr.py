"""Phase 5 physically based maps, all original and procedural (no third-party source). Output public/tex/*.webp

Two kinds of output:
  1. normal (_n) and roughness (_r) maps derived from the existing albedo textures made by make_textures.py, so joints, cracks and grain
     line up exactly with the colour. Roughness is stored in the green channel, as three.js reads it.
  2. new surfaces with their own albedo, normal and roughness: brick, stone, timber, brushed aluminium, rubber.
Real-world size of one repeat is fixed per texture and listed in src/world/pbr.ts. Run with .venv\\Scripts\\python tools\\make_textures_pbr.py
"""
import numpy as np, pathlib
from PIL import Image, ImageFilter
O = pathlib.Path(__file__).resolve().parents[1] / 'public/tex'
rng = np.random.default_rng(55); n = 512
Y, X = np.mgrid[0:n, 0:n]


def noise(beta, sz=n, hp=0):
    f = np.fft.fftfreq(sz) * sz; r = np.hypot(*np.meshgrid(f, f)); r[0, 0] = 1
    a = r ** (-beta / 2); a[r < hp] = 0; a[0, 0] = 0
    x = np.fft.ifft2(np.fft.fft2(rng.standard_normal((sz, sz))) * a).real; return x / x.std()


def save(rgb, f, q=86): Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(O / f, quality=q, method=6)


def normal(h, k, f):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    v = np.stack([-dx, dy, np.ones_like(h)], -1); v /= np.linalg.norm(v, axis=-1, keepdims=True); save(v * .5 + .5, f, 90)


def rough(r, f): save(np.stack([r, r, r], -1), f, 84)


def lum(f):
    a = np.asarray(Image.open(O / f).convert('RGB').resize((n, n), Image.LANCZOS)).astype(float) / 255
    return a @ np.array([.3, .59, .11])


def tile_blur(h, r):
    """wrap-around blur so maps stay seamless"""
    big = np.tile(h, (3, 3)); im = Image.fromarray(((big - big.min()) / (np.ptp(big) + 1e-9) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return np.asarray(im).astype(float)[n:2 * n, n:2 * n] / 255


# 1. maps for existing surfaces: height from the albedo's lightness (joints and cracks are darker, so lower)
for name, k, r0, r1, blur in [('concrete', 2.2, .82, .97, 1.2), ('asphalt', 1.6, .78, .95, .8), ('paver', 3.0, .74, .93, 1.0), ('stucco', 1.4, .86, .98, 1.5), ('bark', 4.0, .8, .97, 1.0)]:
    h = tile_blur(lum(f'{name}.webp'), blur)
    if not (O / f'{name}_n.webp').exists(): normal(h, k, f'{name}_n.webp')
    # rougher in joints and worn grain, smoother where traffic and weather polish the surface
    rv = r0 + (r1 - r0) * np.clip((1 - h) * 1.4 - .2 + .12 * noise(1.5), 0, 1); rough(rv, f'{name}_r.webp')

# 2. new surfaces
# brick: 2.4 m x 1.2 m repeat would be stretched; one repeat is 1.2 m square, 20 courses of 60 mm brick + 10 mm joint, running bond, 6 per course
cy, cx = 16, 6; v = Y / n * cy; row = np.floor(v).astype(int); u = X / n * cx + (row % 2) * .5; ci = np.floor(u).astype(int) % cx
t = rng.uniform(-1, 1, (cy, cx, 3))[row, ci]; ex = np.minimum(u % 1, 1 - u % 1) / cx; ey = np.minimum(v % 1, 1 - v % 1) / cy
jt = np.clip(np.minimum(ex * 1.0, ey) / .0045, 0, 1)
base = np.stack([.52 + .07 * t[..., 0], .27 + .04 * t[..., 0] + .02 * t[..., 1], .2 + .03 * t[..., 0] + .02 * t[..., 2]], -1) * (1 + .06 * noise(1.8))[..., None]
mortar = np.array([.62, .6, .56]) * (1 + .04 * noise(.6))[..., None]
save(np.where(jt[..., None] > .5, base, mortar) * (.85 + .15 * jt)[..., None], 'brick.webp'); hb = jt * .8 + .05 * noise(1.6); normal(hb, 3.2, 'brick_n.webp'); rough(np.where(jt > .5, .82, .95) + .03 * noise(1.2), 'brick_r.webp')

# stone: irregular ashlar, 2 m repeat
cells = rng.uniform(0, n, (60, 2)); d = np.full((n, n), 1e9); d2 = np.full((n, n), 1e9); idx = np.zeros((n, n), int)
for i, (px, py) in enumerate(cells):
    for ox in (-n, 0, n):
        for oy in (-n, 0, n):
            dd = np.hypot(X - px - ox, (Y - py - oy) * 1.6)
            m = dd < d; d2 = np.where(m, d, np.minimum(d2, dd)); idx = np.where(m, i, idx); d = np.where(m, dd, d)
edge = np.clip((d2 - d) / 5, 0, 1); tone = rng.uniform(-1, 1, (60, 3))[idx]
save(np.stack([.6 + .06 * tone[..., 0], .57 + .05 * tone[..., 0], .52 + .05 * tone[..., 1]], -1) * (.8 + .2 * edge)[..., None] * (1 + .07 * noise(2.0))[..., None], 'stone.webp')
normal(edge * .9 + .12 * noise(2.2), 2.6, 'stone_n.webp'); rough(.78 + .15 * (1 - edge) + .04 * noise(1.4), 'stone_r.webp')

# timber: boards 140 mm wide along v, 1 m repeat
bw = n / 7; board = np.floor(X / bw).astype(int); tb = rng.uniform(-1, 1, (8, 2))[board]
grain = np.sin((Y / n * 2 * np.pi * 3 + tb[..., :1][..., 0] * 3) + 2.5 * noise(2.8) * .4 + X / bw * 6) * .5 + .5
gap = np.clip(np.minimum(X % bw, bw - X % bw) / 2.5, 0, 1)
save(np.stack([.46 + .05 * tb[..., 0], .31 + .04 * tb[..., 0], .2 + .02 * tb[..., 1]], -1) * (.82 + .18 * grain)[..., None] * (.55 + .45 * gap)[..., None], 'timber.webp')
normal(gap * .6 + grain * .15, 2.5, 'timber_n.webp'); rough(.62 + .2 * grain * gap + .1 * (1 - gap), 'timber_r.webp')

# brushed aluminium: streaks along u, 0.5 m repeat; mostly roughness detail
st = tile_blur(rng.standard_normal((n, n)), .6); st = np.array(Image.fromarray(((st - st.min()) / np.ptp(st) * 255).astype(np.uint8)).resize((n, 4)).resize((n, n), Image.BILINEAR)).astype(float) / 255
a = .74 + .05 * (st - .5) + .015 * noise(2.5); save(np.stack([a, a * 1.005, a * 1.02], -1), 'aluminium.webp'); rough(.32 + .12 * st, 'aluminium_r.webp')

# rubber: tyre sidewall / mat, 0.5 m repeat, near-black and matt
r = .07 + .012 * noise(2.2) + .006 * noise(.4); save(np.stack([r, r, r * 1.04], -1), 'rubber.webp'); rough(.88 + .06 * noise(1.5) * .3, 'rubber_r.webp')

import os
print({f.name: os.path.getsize(f) for f in sorted(O.iterdir()) if any(k in f.name for k in ('_r', 'brick', 'stone', 'timber', 'alumin', 'rubber', 'concrete_n', 'asphalt_n', 'paver_n', 'bark_n'))})
