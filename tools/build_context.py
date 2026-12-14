"""data/cache/ctx -> public/context: draped imagery, terrain, neighbourhood buildings and trees.
Also measures campus roof colours from the aerial and writes data/overrides/roofs.json."""
import json
from PIL import Image, ImageDraw, ImageFilter
from shapely.geometry import Polygon, Point
from shapely.prepared import prep
from geo import *
C = ROOT/'data/cache/ctx'; OUT = ROOT/'public/context'; OUT.mkdir(parents=True, exist_ok=True)
E0, N0 = utm_from_local.transform(0, 0); Z = 92.
man = json.loads((ROOT/'public/world/campus.json').read_text(encoding='utf8')); campus = Polygon(man['campus']).buffer(0)
SH = (2.0, 0.5)     # orthophoto sits this far west/south of the lidar frame (tools/build_world.py measures it)
def grade(a):
    """undo the flat, hazy tone of the source: per-channel black point, shared white point, mild saturation"""
    a = a.astype(float)/255; lo = np.array([.115, .14, .15]); a = np.clip((a-lo)/(.97-lo), 0, 1)**1.0
    g = a.mean(-1, keepdims=True); return np.clip(g+(a-g)*1.12, 0, 1)
def sample(im, half, e, n, order=1):
    """bilinear sample of a UTM raster at local metres"""
    ux, uy = utm_from_local.transform(np.ravel(e)-SH[0]*(im.ndim == 3), np.ravel(n)-SH[1]*(im.ndim == 3)); s = im.shape[0]/(2*half)
    x = (ux-E0+half)*s-.5; y = (N0+half-uy)*s-.5; x = np.clip(x, 0, im.shape[1]-1.001); y = np.clip(y, 0, im.shape[0]-1.001)
    x0, y0 = x.astype(int), y.astype(int); tx, ty = x-x0, y-y0
    if im.ndim == 3: tx, ty = tx[:, None], ty[:, None]
    r = (im[y0, x0]*(1-tx)+im[y0, x0+1]*tx)*(1-ty)+(im[y0+1, x0]*(1-tx)+im[y0+1, x0+1]*tx)*ty
    return r.reshape(np.shape(e)+im.shape[2:])
def grid(half, n, centre=False):
    a = -half+2*half*((np.arange(n)+.5)/n if centre else np.arange(n)/(n-1)); return np.meshgrid(a, a[::-1])
L = lambda f: np.array(Image.open(C/f))
nrgb, nnir, frgb = L('near_rgb.png')[..., :3].astype(float), L('near_nir.png').astype(float), L('far_rgb.png')[..., :3].astype(float); nnir = nnir[..., 0] if nnir.ndim == 3 else nnir
nd, fd = L('near_dem.tif').astype(float), L('far_dem.tif').astype(float)
HN, HF = 1800, 7600
e, n = grid(HN, 2048, True); near = grade(sample(nrgb, 1900, e, n))
e2, n2 = grid(HF, 1024, True); far = grade(sample(frgb, 8000, e2, n2))
ov = (np.abs(e2) < HN) & (np.abs(n2) < HN); far = np.clip((far-far[ov].mean(0))*(near.std((0, 1))*.75/far[ov].std(0)).clip(.8, 1.4)+near.mean((0, 1)), 0, 1)   # the coarse mosaic is darker
w = np.clip((HN-np.maximum(np.abs(e), np.abs(n)))/220, 0, 1)[..., None]; c = (e+HF)/(2*HF)*1024-.5, (HF-n)/(2*HF)*1024-.5
ci, ri = c[0].astype(int), c[1].astype(int); tx, ty = (c[0]-ci)[..., None], (c[1]-ri)[..., None]; up = (far[ri, ci]*(1-tx)+far[ri, ci+1]*tx)*(1-ty)+(far[ri+1, ci]*(1-tx)+far[ri+1, ci+1]*tx)*ty
Image.fromarray(((near*w+up*(1-w))*255).astype(np.uint8)).save(OUT/'near.webp', quality=72, method=6)   # sharp tile melts into the coarse one at its rim
Image.fromarray((far*255).astype(np.uint8)).save(OUT/'far.webp', quality=66, method=6)
dem = {}
for k, src, half, step, sh in (('near', nd, HN, 10, 1900), ('far', fd, HF, 100, 8000)):
    m = 2*half//step+1; a, b = grid(half, m); dem[k] = sample(src, sh, a, b)-Z; np.round(dem[k]*10).astype('<i2').tofile(OUT/f'{k}.bin')
def ground(e, n): return sample(nd, 1900, np.atleast_1d(e), np.atleast_1d(n))-Z
# ---- neighbourhood buildings (footprints mapped, heights assumed unless tagged)
rows = []; taken = {b['id'] for b in man['buildings']}; rr = grade(nrgb)
occ = Image.new('L', (3600, 3600)); dr = ImageDraw.Draw(occ)
for w in json.loads((C/'osm_buildings.json').read_text(encoding='utf8'))['elements']:
    g = [from_wgs.transform(p['lon'], p['lat']) for p in w['geometry']]
    if f"way/{w['id']}" in taken or len(g) < 4: continue
    p = Polygon(g).buffer(0)
    if p.is_empty or p.geom_type != 'Polygon' or p.area < 25 or p.intersects(campus) or max(abs(v) for q in g for v in q) > HN-15: continue
    s = p.simplify(.5); q = list(s.exterior.coords)[:-1]
    if Polygon(q).exterior.is_ccw is False: q = q[::-1]
    t = w.get('tags', {}); tag = t.get('height') or (str(float(t['building:levels'])*3.3) if t.get('building:levels', '').replace('.', '').isdigit() else None)
    try: h = float(str(tag).split()[0]); known = 1
    except Exception: h = 4.2 if p.area < 420 else 6.5 if p.area < 1500 else 8.5; known = 0
    c = p.representative_point(); inner = p.buffer(-1.5); pts = np.array([(x, y) for x in np.linspace(p.bounds[0], p.bounds[2], 7) for y in np.linspace(p.bounds[1], p.bounds[3], 7)])
    ins = np.array([a for a in pts if inner.contains(Point(a))] or [(c.x, c.y)]); col = np.median(sample(rr, 1900, ins[:, 0], ins[:, 1]), 0)
    rows.append([int(round(ground(c.x, c.y)[0]*10)), int(round(h*10)), int(col[0]*255) << 16 | int(col[1]*255) << 8 | int(col[2]*255), [int(round(v*10)) for a in q for v in a]])
    dr.polygon([(x+1800, 1800-y) for x, y in g], fill=255)
(OUT/'buildings.json').write_text(json.dumps(dict(source='OpenStreetMap contributors, ODbL', unit='decimetres', rows=rows), separators=(',', ':')))
# ---- trees: green in near infrared and dark in visible light; a position hint, not a survey
e1, n1 = grid(HN, 1800, True); rgb = sample(nrgb, 1900, e1, n1); nir = sample(nnir[..., None].repeat(1, -1), 1900, e1, n1)[..., 0]
nv = (nir-rgb[..., 0])/(nir+rgb[..., 0]+1); lum = rgb.mean(-1); cut = np.percentile(nv, 70); score = np.clip((nv-cut)/(np.percentile(nv, 97)-cut), 0, 1)*np.clip((118-lum)/45, 0, 1)
blr = np.array(Image.fromarray((score*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1))).astype(float)/255
oc = np.array(occ.resize((1800, 1800))) > 100; blr[oc] = 0
used = np.zeros((1800, 1800), bool); T = []; rnd = np.random.default_rng(7)
W0, S0, E1, N1 = (man['window'][k] for k in 'wsen')
cutd = np.percentile(lum, 12); ys, xs = np.where(blr > .30); o = np.argsort(-blr[ys, xs]+rnd.random(len(xs))*.15)
for k in o:
    y, x = ys[k], xs[k]; ex, ny = e1[y, x], n1[y, x]
    if rnd.random() < (max(abs(ex), abs(ny))-1500)/300 or used[y, x] or (W0 < ex < E1 and S0 < ny < N1): continue     # the campus window has surveyed trees
    far = max(abs(ex), abs(ny)) > 1100; r = int(2+rnd.random()*2+far*1.5); used[max(0, y-r):y+r+1, max(0, x-r):x+r+1] = True
    dark = lum[y, x] < cutd; T += [int(ex*10), int(ny*10), int(((9+rnd.random()*8) if dark else 5+rnd.random()*5)*10), int(dark)]
np.array(T, '<i2').tofile(OUT/'trees.bin')
# ---- campus roof colours: median of the aerial well inside each mapped roof
roofs = {}; raw = np.clip((nrgb/255-np.array([.175, .205, .215]))/(.86-np.array([.175, .205, .215])), 0, 1)
for b in man['buildings']:
    c = [Polygon(q).buffer(0) for q in b['cores']] or [Polygon(b['outline']).buffer(0)]; pts = []
    for p in c:
        q = p.buffer(-1.5) if not p.buffer(-1.5).is_empty else p; pq = prep(q); x0, y0, x1, y1 = q.bounds
        pts += [(x, y) for x in np.arange(x0, x1, 1.2) for y in np.arange(y0, y1, 1.2) if pq.contains(Point(x, y))]
    if len(pts) < 6: continue
    a = np.array(pts); v = sample(raw, 1900, a[:, 0], a[:, 1]); l = v.mean(1); v = v[l >= np.percentile(l, 35)]   # drop tree and parapet shadow
    m = np.median(v, 0)
    if m.mean() < .4 or m[1] > m[0]*1.06 and m[1] > m[2]*1.06: continue        # roof hidden by tree canopy
    roofs[b['id']] = '#%02x%02x%02x' % tuple(int(t*255) for t in m)
(ROOT/'data/overrides/roofs.json').write_text(json.dumps(roofs, indent=0), encoding='utf8')
print(len(rows), 'buildings', len(T)//4, 'trees', len(roofs), 'roof colours'); print({f.name: f.stat().st_size for f in OUT.iterdir()})
