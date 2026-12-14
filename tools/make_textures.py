"""Original procedural textures (no third-party source). Output public/tex/*.webp"""
import numpy as np, pathlib
from PIL import Image, ImageDraw, ImageFilter
O = pathlib.Path(__file__).resolve().parents[1]/'public/tex'; O.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7); n = 512
def noise(beta, sz=n, hp=0):
    f = np.fft.fftfreq(sz)*sz; r = np.hypot(*np.meshgrid(f, f)); r[0, 0] = 1
    a = r**(-beta/2); a[r < hp] = 0; a[0, 0] = 0
    x = np.fft.ifft2(np.fft.fft2(rng.standard_normal((sz, sz)))*a).real; return x/x.std()
def save(rgb, f, q=86): Image.fromarray((np.clip(rgb, 0, 1)*255).astype(np.uint8)).save(O/f, quality=q, method=6)
def normal(h, k, f):
    dx = (np.roll(h, -1, 1)-np.roll(h, 1, 1))*k; dy = (np.roll(h, -1, 0)-np.roll(h, 1, 0))*k
    v = np.stack([-dx, dy, np.ones_like(h)], -1); v /= np.linalg.norm(v, axis=-1, keepdims=True); save(v*.5+.5, f, 90)
def col(c, l): return np.array(c)[None, None]*l[..., None]
Y, X = np.mgrid[0:n, 0:n]
# stucco: 2.5 m repeat
l = 1+.022*noise(2.4)+.018*noise(.6); save(col([.80, .715, .59], l), 'stucco.webp'); normal(noise(1.1, hp=12), .22, 'stucco_n.webp')
# mission tile: 2.4 m repeat, 8 barrels across, 6 courses
c, r = 8, 6; u = X/n*c; v = Y/n*r; row = np.floor(v).astype(int); cov = (u % 1); barrel = np.abs(cov-.5) < .34
h = np.where(barrel, np.sqrt(np.clip(1-((cov-.5)/.36)**2, 0, 1)), .12+.25*np.abs(np.abs(cov-.5)-.5)*-1); fv = v % 1; h = h*.8+fv*.35
tc = rng.uniform(-1, 1, (r, c, 3)); ci = np.floor(u).astype(int)
t = tc[row, ci]; base = np.stack([.55+.075*t[..., 0], .30+.05*t[..., 0]+.022*t[..., 1], .215+.035*t[..., 0]+.02*t[..., 2]], -1)
sh = np.where(barrel, .72+.4*h, .34)*(.62+.38*np.clip(fv*5, 0, 1)); sh = sh*(1+.07*noise(1.6)); save(base*sh[..., None]*1.02, 'tile.webp'); normal(h, 5.5, 'tile_n.webp')
# pavers: 2.4 m repeat, 4 x 8 running bond (0.6 x 0.3 m)
def pav(cx, cy, c0, var, jw):
    v = Y/n*cy; rw = np.floor(v).astype(int); u = X/n*cx+(rw % 2)*.5; ci = np.floor(u).astype(int) % cx
    t = rng.uniform(-1, 1, (cy, cx, 2))[rw, ci]; ex = np.minimum(u % 1, 1-u % 1)/cx; ey = np.minimum(v % 1, 1-v % 1)/cy
    j = np.clip(np.minimum(ex, ey)/jw, 0, 1)
    b = np.array(c0)*(1+var*t[..., :1]+.02*t[..., 1:]*np.array([1, 0, -1.5])); return b*(.62+.38*j)[..., None]*(1+.05*noise(.5)+.035*noise(2.2))[..., None]
save(pav(4, 8, [.53, .455, .37], .06, .0035), 'paver.webp')
# poured concrete 3 m repeat with score joints, asphalt, grass, mulch
j = np.minimum.reduce([X % 256, 256-X % 256, Y % 256, 256-Y % 256]); save(col([.66, .635, .585], (1+.028*noise(2.2)+.035*noise(.2))*(.7+.3*np.clip(j/2.2, 0, 1))), 'concrete.webp')
a = .375+.012*noise(2.4)+.045*noise(0.); save(np.stack([a, a*.995, a*.98], -1), 'asphalt.webp')
g = np.zeros((n, n)); im = Image.new('RGB', (n, n), (58, 78, 32)); d = ImageDraw.Draw(im)
for i in range(26000):
    x, y = rng.uniform(0, n, 2); an = rng.normal(-1.57, .7); L = rng.uniform(6, 15); k = i/26000*.55+.55; cc = np.array([88, 118, 44])*k*(1+rng.normal(0, .13, 3)*np.array([1.3, .6, 1]))
    for ox in (-n, 0, n):
        for oy in (-n, 0, n):
            if -20 < x+ox < n+20 and -20 < y+oy < n+20: d.line([(x+ox, y+oy), (x+ox+np.cos(an)*L, y+oy+np.sin(an)*L)], fill=tuple(int(max(0, min(255, q))) for q in cc), width=1)
save(np.asarray(im)/255*(1+.05*noise(2))[..., None], 'grass.webp')
im = Image.new('RGB', (n, n), (62, 46, 33)); d = ImageDraw.Draw(im)
for i in range(9000):
    x, y = rng.uniform(0, n, 2); an = rng.uniform(0, 3.14); L = rng.uniform(3, 14); k = i/9000*.6+.5; cc = (np.array([118, 92, 66]) if rng.random() < .8 else np.array([134, 112, 62]))*k*(1+rng.normal(0, .1, 3))
    for ox in (-n, 0, n):
        for oy in (-n, 0, n):
            if -20 < x+ox < n+20 and -20 < y+oy < n+20: d.line([(x+ox, y+oy), (x+ox+np.cos(an)*L, y+oy+np.sin(an)*L)], fill=tuple(int(max(0, min(255, q))) for q in cc), width=int(rng.integers(1, 4)))
save(np.asarray(im)/255, 'mulch.webp')
# dark stained wood fascia with vertical balusters: 1.2 m x 0.8 m
w = np.zeros((256, 384, 3)); yy, xx = np.mgrid[0:256, 0:384]; w[:] = [.085, .05, .04]
sl = (xx % 64 > 14); wood = np.array([.30, .165, .125])*(1+.12*noise(1.2)[:256, :384])[..., None]; w = np.where(sl[..., None], wood, w); rail = (yy < 44) | (yy > 218); w = np.where(rail[..., None], wood*1.1, w); w[40:46] *= .5; w[216:220] *= .5; save(w, 'slats.webp')
# bark
b = .5+.16*noise(1.4)+.12*np.sin(X/n*2*np.pi*14+1.6*noise(2.6)); save(np.stack([b*.86, b*.72, b*.6], -1), 'bark.webp')
# leaf cluster cards (RGBA)
def leafcard(f, cols, count, size, lobed):
    S = 1024; im = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(im)
    for i in range(count):
        rr = S*.43*np.sqrt(rng.random()); an = rng.uniform(0, 6.283); x, y = S/2+rr*np.cos(an), S/2+rr*np.sin(an); a0 = rng.uniform(0, 6.283); s = size*rng.uniform(.7, 1.25); k = .55+.5*i/count
        p = []
        for q in range(30):
            th = q/30*6.283; rad = (.62+.38*np.cos(5*th/1.)**1) if lobed else (.45+.55*abs(np.cos(th/1.)))*(.55 if True else 1)
            p.append((x+s*rad*np.cos(th+a0), y+s*rad*np.sin(th+a0)))
        c = np.array(cols[rng.integers(len(cols))])*k*(1+rng.normal(0, .06, 3)); d.polygon(p, fill=tuple(int(max(0, min(255, v))) for v in c)+(255,))
        d.line([(x, y), (x+s*.8*np.cos(a0), y+s*.8*np.sin(a0))], fill=tuple(int(min(255, v*1.15)) for v in c)+(255,), width=2)
    im = im.resize((512, 512), Image.LANCZOS); a = np.asarray(im).astype(float); bg = np.array(cols).mean(0)*.75; al = a[..., 3:]/255; a[..., :3] = np.where(al > .02, a[..., :3], bg); Image.fromarray(a.astype(np.uint8)).save(O/f, quality=85, method=6, exact=True)
leafcard('leaf_broad.webp', [(118, 148, 58), (98, 132, 48), (136, 158, 70), (86, 118, 44)], 250, 58, True)
leafcard('leaf_small.webp', [(84, 118, 46), (70, 104, 42), (104, 132, 56)], 520, 40, False)
S = 1024; im = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(im); C = [(58, 86, 46), (48, 74, 42), (72, 98, 52)]
def twig(x, y, an, L, dep):
    ex, ey = x+np.cos(an)*L, y+np.sin(an)*L; d.line([(x, y), (ex, ey)], fill=(78, 60, 42, 255), width=max(2, 7-2*dep))
    m = int(L/7)
    for i in range(m):
        t = i/m; px, py = x+(ex-x)*t, y+(ey-y)*t
        for sg in (-1, 1):
            a = an+sg*rng.uniform(.6, 1.1); l = (30 if dep else 24)*(1-.5*t)*rng.uniform(.8, 1.2); c = np.array(C[rng.integers(3)])*rng.uniform(.7, 1.25); d.line([(px, py), (px+np.cos(a)*l, py+np.sin(a)*l)], fill=tuple(int(v) for v in c)+(255,), width=5)
    if dep < 1:
        for i in range(1, 11):
            t = i/11.5; px, py = x+(ex-x)*t, y+(ey-y)*t
            for sg in (-1, 1): twig(px, py, an+sg*rng.uniform(.65, .95), L*.46*(1.05-t*.85), dep+1)
twig(20, S/2, 0, S-60, 0); im = im.resize((512, 512), Image.LANCZOS); a = np.asarray(im).astype(float); al = a[..., 3:]/255; a[..., :3] = np.where(al > .02, a[..., :3], [50, 74, 42]); Image.fromarray(a.astype(np.uint8)).save(O/'needle.webp', quality=85, method=6, exact=True)
import os; print({f.name: os.path.getsize(f) for f in O.iterdir()}, sum(os.path.getsize(f) for f in O.iterdir()))
t = Image.new('RGB', (2048, 1536), (120, 150, 190))
for i, f in enumerate(sorted(O.iterdir())):
    q = Image.open(f).convert('RGBA').resize((512, 384)); t.paste(q, (i % 4*512, i//4*384), q)
t.save(O.parents[1]/'data/cache/tex.png')
