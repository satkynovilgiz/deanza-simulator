"""Rasters + OSM snapshot + overrides -> public/world/* (runtime manifest). Offline and deterministic."""
import json, math, collections
from PIL import Image, ImageDraw, ImageFilter
from shapely.geometry import Polygon, LineString, Point, box, MultiPolygon
from shapely.ops import unary_union
from shapely import affinity
from geo import *
OUT = ROOT/'public/world'; OUT.mkdir(parents=True, exist_ok=True)
R = np.load(ROOT/'data/cache/rasters.npz'); R = {k: R[k] for k in R}
SNAP = json.load(open(ROOT/'data/raw/osm_campus.json', encoding='utf8'))
OSM = SNAP['elements']; OV = json.load(open(ROOT/'data/overrides/overrides.json', encoding='utf8'))['features']
warn = []
def en(p): return from_wgs.transform(p['lon'], p['lat'])
def blur(a, r):
    """box blur, radius r cells"""
    if not r: return a
    for ax in (0, 1):
        pad = [(0, 0), (0, 0)]; pad[ax] = (r+1, r); c = np.cumsum(np.pad(a.astype(np.float64), pad, mode='edge'), ax); k = 2*r+1
        a = (np.take(c, range(k, c.shape[ax]), ax)-np.take(c, range(0, c.shape[ax]-k), ax))/k
    return a
def gblur(a, s):
    k = np.exp(-.5*(np.arange(-int(3*s+1), int(3*s+1)+1)/s)**2); k /= k.sum()
    pad = len(k)//2; b = np.pad(a.astype(np.float32), pad, mode='edge')
    b = np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 0, b)
    return np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 1, b).astype(np.float32)
def mask(geoms, fill=1):
    im = Image.new('L', (NX*2, NY*2)); d = ImageDraw.Draw(im)
    f = lambda c: [((x-W)/RES*2, (N-y)/RES*2) for x, y in c]
    for g in geoms:
        for p in (g.geoms if hasattr(g, 'geoms') else [g]):
            if p.is_empty or p.geom_type != 'Polygon': continue
            d.polygon(f(p.exterior.coords), fill=255)
            for h in p.interiors: d.polygon(f(h.coords), fill=0)
    return np.array(im.resize((NX, NY), Image.BOX)).astype(np.float32)/255
def samp(a, e, n):
    r, c = rc(e, n); return a[np.clip(r, 0, NY-1), np.clip(c, 0, NX-1)]
def inside(poly, step=.5):
    if poly.is_empty: return np.empty(0), np.empty(0)
    x0, y0, x1, y1 = poly.bounds
    e, n = np.meshgrid(np.arange(x0, x1, step)+step/2, np.arange(y0, y1, step)+step/2)
    from shapely import contains_xy
    m = contains_xy(poly, e, n); return e[m], n[m]

campus = next(Polygon([en(p) for p in e['geometry']]) for e in OSM if e['id'] == 260798721)
dtm = R['dtm'].copy(); DSMB = np.where(np.isnan(R['bmax']), -999, R['bmax'])
bmask = R['nb'] > 0
# ---------- buildings
B = []; used = set()
for el in OSM:
    t = el.get('tags', {})
    if 'building' not in t or 'geometry' not in el or t['building'] in ('carport',): continue
    poly = Polygon([en(p) for p in el['geometry']])
    if not poly.is_valid: poly = poly.buffer(0); warn.append(f"repaired polygon way/{el['id']}")
    if poly.geom_type != 'Polygon' or poly.area < 6 or not poly.centroid.within(campus.buffer(4)): continue
    fid = f"{el['type']}/{el['id']}"; ov = OV.get(fid, {}); used.add(fid)
    roofonly = t['building'] == 'roof'
    # registration against lidar building returns
    e, n = inside(poly); re, rn = inside(poly.buffer(3).difference(poly.buffer(.3)))
    best = None
    for dy in np.arange(-2, 2.1, .5):
        for dx in np.arange(-2, 2.1, .5):
            s = samp(bmask, e+dx, n+dy).mean() - samp(bmask, re+dx, rn+dy).mean() - .02*math.hypot(dx, dy)
            if best is None or s > best[0]: best = (s, dx, dy)
    cover = samp(bmask, e+best[1], n+best[2]).mean()
    if cover < .35: # not present in 2020 lidar (newer or a canopy)
        warn.append(f"{fid} {t.get('name','unnamed')}: lidar coverage {cover:.2f}; geometry from OSM only"); best = (0, 0, 0)
    poly = affinity.translate(poly, best[1], best[2]).simplify(.35)
    if not poly.exterior.is_ccw: poly = Polygon(list(poly.exterior.coords)[::-1])
    e, n = inside(poly); z = samp(DSMB, e, n); z = z[z > -900]
    ring = poly.buffer(2.5).difference(poly.buffer(.6)); ge, gn = inside(ring)
    g = samp(dtm, ge, gn); gok = samp(R['ng'], ge, gn) > 0; g = g[gok] if gok.sum() > 20 else g
    floor = float(np.percentile(g, 70)); low = float(np.percentile(g, 3))
    osm_h = t.get('height'); lid = len(z) > 30 and cover >= .35
    top = float(np.percentile(z, 60)) if lid else floor + (float(osm_h.split()[0]) if osm_h else 4.0)
    b = dict(id=fid, name=ov.get('name') or t.get('name', ''), ref=t.get('ref', ''), official=ov.get('official', t.get('name', '')),
             aliases=ov.get('aliases', []), style=ov.get('style', 'deanza'), landmark=ov.get('landmark'), note=ov.get('note'),
             floor=round(floor, 2), low=round(low, 2), top=round(top, 2), shift=[float(best[1]), float(best[2])],
             osmHeight=osm_h, conf=dict(position='measured' if lid else 'source-supported', height='measured' if lid else ('source-supported' if osm_h else 'estimated'),
             appearance='source-supported' if ov.get('landmark') else 'estimated', entrance='estimated' if not ov.get('landmark') else 'source-supported'))
    b['poly'] = poly
    if roofonly: b['style'] = 'canopy'
    # tile strip detection: does the roof climb from the eave inwards?
    c = np.array(poly.exterior.coords)[:-1]; mods = []
    if lid and b['style'] in ('deanza', 'modern') and poly.area > 60 and ov.get('roof') != 'hip':
        for i in range(len(c)):
            a, q = c[i], c[(i+1) % len(c)]; L = np.hypot(*(q-a))
            if L < 6: continue
            u = (q-a)/L; inn = np.array([-u[1], u[0]]); s = np.arange(1.5, L-1.5, .5)
            prof = []
            for d in np.arange(.5, 7, .5):
                v = samp(DSMB, a[0]+u[0]*s+inn[0]*d, a[1]+u[1]*s+inn[1]*d); v = v[v > -900]
                prof.append(np.median(v) if len(v) > len(s)*.4 else np.nan)
            prof = np.array(prof); p0 = np.nanmin(prof[:2]) if np.isfinite(prof[:2]).any() else np.nan
            if not np.isfinite(p0): continue
            pf = prof.copy(); ok_ = np.isfinite(pf); pf = np.interp(np.arange(len(pf)), np.where(ok_)[0], pf[ok_])
            inc = np.diff(pf); hi = pf[:13].max()
            if hi-p0 < .7: continue
            # the tile plane climbs gently (<0.45 m per half metre); a jump marks the parapet wall
            j = next((i_ for i_, v in enumerate(inc) if v > .45), None)
            if j is None: j = int(np.argmax(pf >= pf.max()-.08))
            if j < 3: continue
            slope = float(np.median(inc[:j]))/.5
            if not .15 < slope < 1.2: continue
            depth = float(np.clip(.5+.5*j+.25, 1.8, 6)); eave = float(p0-slope*.5)
            mods.append(dict(a=a, q=q, u=u, inn=inn, L=L, depth=depth, eave=eave, ridge=eave+slope*depth, par=float(pf[j:j+4].max())))
    # assemble core = footprint - strips. At un-notched corners, trim strips so the corner stays solid.
    pr = []
    for m in mods:
        s0, s1 = 0., m['L']
        for o in mods:
            if o is m: continue
            rect = Polygon([o['a'], o['q'], o['q']+o['inn']*o['depth'], o['a']+o['inn']*o['depth']])
            for s_, sign in ((.3, 1), (m['L']-.3, -1)):
                pt = m['a']+m['u']*s_+m['inn']*.3
                if rect.contains(Point(pt)):
                    if sign > 0: s0 = max(s0, o['depth'])
                    else: s1 = min(s1, m['L']-o['depth'])
        if s1-s0 < 3: continue
        a = m['a']+m['u']*s0; q = m['a']+m['u']*s1
        rect = Polygon([a, q, q+m['inn']*m['depth'], a+m['inn']*m['depth']]).intersection(poly.buffer(.05))
        pr.append((dict(a=[round(float(v), 2) for v in a], b=[round(float(v), 2) for v in q], d=round(float(m['depth']), 2), eave=round(m['eave'], 2), ridge=round(m['ridge'], 2), par=round(m['par'], 2)), rect))
    core = poly.difference(unary_union([r.buffer(.02, join_style=2) for _, r in pr])) if pr else poly
    core = core.buffer(-.1, join_style=2).buffer(.1, join_style=2).simplify(.12)
    cores = [p for p in (core.geoms if hasattr(core, 'geoms') else [core]) if p.geom_type == 'Polygon' and p.area > 2]
    b['modules'] = [m for m, _ in pr]
    if pr and lid:
        # make eaves consistent per building: snap to cluster medians
        ev = np.median([m['eave'] for m, _ in pr]); rd = np.median([m['ridge'] for m, _ in pr])
        for m, _ in pr:
            if abs(m['eave']-ev) < .45: m['eave'] = round(float(ev), 2)
            if abs(m['ridge']-rd) < .45: m['ridge'] = round(float(rd), 2)
        b['parapet'] = round(float(np.median([m['par'] for m, _ in pr])), 2)
        ce, cn = inside(unary_union([p for p in cores]).buffer(-1)); zz = samp(DSMB, ce, cn); zz = zz[zz > -900]
        if len(zz) > 20: b['top'] = round(float(np.percentile(zz, 45)), 2)
    b['cores'] = [[[round(x, 2), round(y, 2)] for x, y in list(p.exterior.coords)[:-1]] for p in cores]
    b['coreHoles'] = [[[[round(x, 2), round(y, 2)] for x, y in list(h.coords)[:-1]] for h in p.interiors] for p in cores]
    b['outline'] = [[round(x, 2), round(y, 2)] for x, y in c]
    # roof equipment
    units = []
    if lid and b['style'] != 'canopy' and ov.get('roof') != 'hip':
        rr, cc = rc(e, n); hm = np.zeros((NY, NX), bool)
        cm = mask([p.buffer(-.8) for p in cores]) > .6
        hm = cm & (DSMB > b['top']+.75)
        ys, xs = np.where(hm); seen = set(); SS = set(zip(ys, xs))
        for st in sorted(SS):
            if st in seen: continue
            q = [st]; seen.add(st); comp = []
            while q:
                y, x = q.pop(); comp.append((y, x))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    k = (y+dy, x+dx)
                    if k in SS and k not in seen: seen.add(k); q.append(k)
            if len(comp) < 8: continue
            cy, cx = np.array(comp).T; h = float(np.percentile(DSMB[cy, cx], 70)-b['top'])
            w, l = (np.ptp(cx)+1)*RES, (np.ptp(cy)+1)*RES
            if len(comp)*RES*RES/(w*l) < .35 or w*l > 400: continue
            units.append([round(W+RES*(cx.min()+cx.max()+1)/2, 2), round(N-RES*(cy.min()+cy.max()+1)/2, 2), round(float(w), 2), round(float(l), 2), round(min(h, 4.), 2)])
    b['units'] = units
    if ov.get('roof') == 'hip' or (ov.get('roof') != 'flat' and b['style'] == 'deanza' and not pr and lid and poly.area > 40 and np.percentile(z, 95)-np.percentile(z, 8) > 1.0):
        b['roof'] = 'hip'; b['eave'] = round(float(np.percentile(z, 4)), 2); b['ridge'] = round(float(np.percentile(z, 98)), 2)
    B.append(b)
for k in OV:
    if k not in used: warn.append(f'override {k} no longer matches any imported building')
allb = unary_union([b['poly'] for b in B])
# ---------- surfaces
bm = mask([b['poly'] for b in B])
WID = dict(footway=2.6, pedestrian=4, path=2, cycleway=2.5, steps=3, service=5.5, residential=9, tertiary=11, secondary=13, primary=15, motorway=15, motorway_link=8, track=3)
roads, paths, steps = [], [], []
for el in OSM:
    t = el.get('tags', {}); g = el.get('geometry'); h = t.get('highway')
    if not g or h not in WID: continue
    L = LineString([en(p) for p in g])
    if t.get('area') == 'yes' or (h == 'pedestrian' and L.is_ring): paths.append(Polygon(L.coords).buffer(0)); continue
    w = float(t['width'].split()[0]) if t.get('width', '').replace('.', '').isdigit() else WID[h]
    (paths if h in ('footway', 'pedestrian', 'path', 'cycleway', 'steps') else roads).append(L.buffer(w/2, cap_style=2))
    if h == 'steps': steps.append(dict(id=f"way/{el['id']}", pts=[[round(v, 2) for v in en(p)] for p in g], w=w, count=t.get('step_count')))
polys = collections.defaultdict(list)
for el in OSM:
    t = el.get('tags', {}); g = el.get('geometry')
    if not g or len(g) < 4: continue
    k = None
    if t.get('amenity') == 'parking' and 'building' not in t: k = 'parking'
    elif t.get('leisure') == 'pitch': k = 'court' if t.get('sport') in ('tennis', 'basketball', 'pickleball') else 'field'
    elif t.get('leisure') == 'track': k = 'track'
    elif t.get('leisure') == 'swimming_pool': k = 'pool'
    elif t.get('landuse') == 'grass': k = 'grass'
    if k: polys[k].append(Polygon([en(p) for p in g]).buffer(0))
# NAIP alignment to lidar vegetation (the orthophoto is offset from lidar/OSM)
ndvi = (R['nir'].astype(float)-R['rgb'][..., 0])/(R['nir'].astype(float)+R['rgb'][..., 0]+1)
vegh = np.nan_to_num(R['veg']-dtm); tall = (vegh > 3).astype(float)
bs = max(((np.corrcoef(np.roll(np.roll(ndvi, dy, 0), dx, 1)[300:1500:3, 300:1300:3].ravel(), tall[300:1500:3, 300:1300:3].ravel())[0, 1]), dx, dy) for dx in range(-12, 13) for dy in range(-12, 13))
print('orthophoto shift to lidar (m E,N):', bs[1]*RES, -bs[2]*RES, 'corr', round(bs[0], 3))
ndvi = np.roll(np.roll(ndvi, bs[2], 0), bs[1], 1); rgb = np.roll(np.roll(R['rgb'], bs[2], 0), bs[1], 1).astype(float)
gi = np.nan_to_num(R['gi2']); has = (gi > 0).astype(float)
def wavg(a, r): return blur(a*has, r)/np.maximum(blur(has, r), 1e-3)
gm = wavg(gi, 2); sd = np.sqrt(np.maximum(wavg(gi*gi, 2)-gm**2, 0))/np.maximum(gm, 1)
canopy = blur((vegh > 2.5).astype(float), 1) > .5
open_green = (~canopy) & ((gm > 3300) | (ndvi > np.percentile(ndvi, 60)) & (gm > 2600))
under_green = canopy & ((gm > 2900) | (sd > .42))
low_veg = (vegh > .25) & (vegh < 2.5)
green = np.maximum.reduce([open_green*1., under_green*1., low_veg*1.])
green = blur(green, 2); green = (blur((green > .5).astype(float), 1) > .5).astype(float)
pav = np.clip(mask(paths)*1.0, 0, 1); rd = mask(roads); pk = mask(polys['parking'])
# narrower path guarantee so imported routes stay paved
green = green*(1-np.maximum(pav, rd))
# drop tiny specks
lawn = green*((blur(np.where(canopy, 0, gm), 2) > 3600) | (mask(polys['grass']) > .5))
fld = mask(polys['field']); lawn = np.maximum(lawn, fld); green = np.maximum(green, fld)
asphalt = np.clip(rd+pk, 0, 1)
dark = (gm < 1500) & (~canopy) & (bm < .1) & (green < .5); dk = blur(dark.astype(float), 3) > .6
oc = ((~canopy) & (bm < .1) & (green < .5) & (gi > 0)).astype(float)     # open paved cells with a valid return
pm = blur(gm*oc, 5)/np.maximum(blur(oc, 5), 1e-3); pm = np.where(blur(oc, 5) > .03, pm, 1900)
walk = np.clip((2300-pm)/300, 0, 1)          # lidar reflectance separates aged asphalt walks from concrete
asphalt = np.maximum.reduce([asphalt*(1-green), dk*1., walk*(1-green)])
outside = 1-mask([campus.buffer(12)])
trk = np.clip(mask(polys['track'])-fld, 0, 1); crt = mask(polys['court']); pool = mask(polys['pool'])
bed = np.clip(green-lawn, 0, 1)
# main quad paver square: extents read off the lidar intensity image (hand-measured)
PV = box(-10.2, -9.6, 24.3, 19.6)
pv = mask([PV])
s = .9
c1 = np.stack([gblur(lawn, s), gblur(bed, s), gblur(asphalt, s)], -1); c2 = np.stack([gblur(np.maximum(trk, crt), .7), gblur(pv, .5), gblur(np.maximum.reduce([canopy*1.]), 3)], -1)
for a, f in ((c1, 'surf1'), (c2, 'surf2')): Image.fromarray((np.clip(a, 0, 1)*255).astype(np.uint8)).save(OUT/f'{f}.webp', quality=88, method=6)
# ---------- heightmap (1 m)
solid = (bm > .5)
H = gblur(dtm, .7)
for b in B:     # keep terrain just below the slab, which is its own geometry
    if b['style'] == 'canopy': continue
    m = mask([b['poly'].buffer(-.4)]) > .5; H[m] = np.minimum(b['low'], b['floor'])-.25
h1 = H[1::2, 1::2]; h1 = np.pad(h1, ((0, 1), (0, 1)), mode='edge') # node (r,c) at e=W+1+c-.25.. resampled below
g_e, g_n = np.meshgrid(np.arange(W, E+1), np.arange(N, S-1, -1))
fr = (N-g_n)/RES-.5; fc = (g_e-W)/RES-.5; r0 = np.clip(np.floor(fr).astype(int), 0, NY-2); c0 = np.clip(np.floor(fc).astype(int), 0, NX-2)
tr = np.clip(fr-r0, 0, 1); tc = np.clip(fc-c0, 0, 1)
h1 = (H[r0, c0]*(1-tr)*(1-tc)+H[r0, c0+1]*(1-tr)*tc+H[r0+1, c0]*tr*(1-tc)+H[r0+1, c0+1]*tr*tc)
Z0 = 80.; q = np.round((h1-Z0)*100).astype(np.int32); dq = q.copy(); dq[:, 1:] = q[:, 1:]-q[:, :-1]; dq[1:, 0] = q[1:, 0]-q[:-1, 0]
dq.astype('<i2').tofile(OUT/'height.bin')
# ---------- trees
ch = np.where(bm > .5, np.where(vegh > 12, vegh, 0), vegh); ch[ch > 45] = 0
trees = []
sm = gblur(ch, 1.6)
from numpy.lib.stride_tricks import sliding_window_view
def localmax(a, r):
    p = np.pad(a, r, constant_values=-1); v = sliding_window_view(p, 2*r+1, axis=0).max(-1); return sliding_window_view(v, 2*r+1, axis=1).max(-1)
pk_ = (sm == localmax(sm, 3)) & (sm > 2.0)
cand = sorted(((sm[y, x], y, x) for y, x in zip(*np.where(pk_))), reverse=True)
kept = []; grid = collections.defaultdict(list)
for h, y, x in cand:
    top = ch[max(0, y-2):y+3, max(0, x-2):x+3].max(); e_, n_ = W+RES*(x+.5), N-RES*(y+.5)
    sep = 1.3+top*.13 if top > 16 else 1.6+top*.26
    gx, gy = int(e_//8), int(n_//8)
    if any((e_-a)**2+(n_-b)**2 < max(sep, s_*.9)**2 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b, s_ in grid[gx+i, gy+j]): continue
    if not campus.buffer(25).contains(Point(e_, n_)): continue
    rr = 1
    while rr < 16:
        an = np.linspace(0, 2*np.pi, 12, endpoint=False); yy = np.clip((y+rr*np.sin(an)).astype(int), 0, NY-1); xx = np.clip((x+rr*np.cos(an)).astype(int), 0, NX-1)
        if np.median(ch[yy, xx]) < top*.42: break
        rr += 1
    rad = max(.9, min(rr*RES, sep*1.15 if top <= 16 else sep*1.25))
    nd = float(ndvi[y, x]); g_ = rgb[max(0, y-2):y+3, max(0, x-2):x+3].mean((0, 1))
    slim = top/(2*rad)
    kind = 0 if (top > 17 and slim > 1.9) or (top > 22) else 1 if top > 5 else 2
    if bm[y, x] > .5 and allb.buffer(-1).contains(Point(e_, n_)):
        # crown overhanging a roof: move trunk to the nearest outside point
        continue
    grid[gx, gy].append((e_, n_, sep)); trees.append([round(e_, 1), round(n_, 1), round(float(top), 1), round(float(rad), 1), kind])
# ---------- nav graph + props
nodes = {}; edges = []
for el in OSM:
    t = el.get('tags', {}); h = t.get('highway'); g = el.get('geometry')
    if not g or h not in ('footway', 'pedestrian', 'path', 'cycleway', 'steps', 'service'): continue
    if t.get('access') in ('no', 'private') or t.get('foot') == 'no': continue
    pts = [en(p) for p in g]
    for i, (nid, p) in enumerate(zip(el['nodes'], pts)):
        nodes[nid] = p
        if i:
            a, b_ = pts[i-1], p; mid = Point((a[0]+b_[0])/2, (a[1]+b_[1])/2)
            if not mid.within(campus.buffer(40)): continue
            seg = LineString([a, b_])
            edges.append([el['nodes'][i-1], nid, round(seg.length, 2), h == 'steps', h == 'service', t.get('wheelchair'), seg])
inner = unary_union([b['poly'].buffer(-.6) for b in B if b['style'] != 'canopy'])
from shapely.prepared import prep
pi = prep(inner); bad = [x for x in edges if pi.intersects(x[6]) and x[6].intersection(inner).length > .5]
edges = [x for x in edges if x not in bad]; warn.append(f'{len(bad)} path edges crossing building footprints removed from navigation')
ids = {}; NV = []
def nid(k):
    if k not in ids: ids[k] = len(NV); NV.append([round(v, 2) for v in nodes[k]])
    return ids[k]
EV = [[nid(a), nid(b_), L, (1 if st else 0)+(2 if sv else 0)+(4 if wc == 'yes' else 8 if wc == 'no' else 0)] for a, b_, L, st, sv, wc, _ in edges]
props = []
for el in OSM:
    t = el.get('tags', {}); k = t.get('amenity') or t.get('leisure') or t.get('highway') or t.get('barrier') or t.get('man_made')
    if el['type'] != 'node' or k not in ('bench', 'waste_basket', 'picnic_table', 'bicycle_parking', 'street_lamp', 'bollard', 'bus_stop', 'flagpole', 'drinking_water', 'vending_machine'): continue
    p = en(el); pt = Point(p)
    if pt.within(campus) and not allb.buffer(-.1).contains(pt): props.append([k, round(p[0], 2), round(p[1], 2), float(t['direction']) if t.get('direction', '').replace('.', '').isdigit() else None, f"node/{el['id']}"])
fences = []
for el in OSM:
    t = el.get('tags', {})
    if t.get('barrier') in ('fence', 'wall', 'hedge') and el.get('geometry'):
        L = LineString([en(p) for p in el['geometry']])
        if L.intersects(campus): fences.append([t['barrier'], [[round(v, 2) for v in p] for p in L.coords]])
def ll(k): return [[[round(x, 2), round(y, 2)] for x, y in p.exterior.coords[:-1]] for p in polys[k] if p.geom_type == 'Polygon' and p.intersects(campus)]
man = dict(version=1, snapshot=SNAP['osm3s']['timestamp_osm_base'], origin=dict(lat=LAT0, lon=LON0), projection=PROJ, window=dict(w=W, s=S, e=E, n=N),
  height=dict(cols=E-W+1, rows=N-S+1, z0=Z0, scale=.01), campus=[[round(x, 2), round(y, 2)] for x, y in campus.simplify(.5).exterior.coords[:-1]],
  buildings=[{k: v for k, v in b.items() if k != 'poly'} for b in B], trees=trees, nav=dict(nodes=NV, edges=EV), props=props, steps=steps, fences=fences,
  pools=ll('pool'), courts=ll('court'), fields=ll('field'), tracks=ll('track'), parking=ll('parking'),
  roads=[[el['tags'].get('name', ''), WID[el['tags']['highway']], [[round(v, 1) for v in en(p)] for p in el['geometry']]] for el in OSM if el.get('geometry') and el.get('tags', {}).get('highway') in ('service', 'residential', 'tertiary', 'secondary', 'primary', 'motorway', 'motorway_link')])
(OUT/'campus.json').write_text(json.dumps(man, separators=(',', ':')), encoding='utf8')
inv = [dict(id=b['id'], name=b['name'], source=f"https://www.openstreetmap.org/{b['id']}", retrieved='2026-12-13', confidence=b['conf'], osmHeight=b['osmHeight'],
       lidarRoofAboveFloor=round(b['top']-b['floor'], 2), registrationShiftM=b['shift'], discrepancy=b['note']) for b in B]
(ROOT/'docs/feature-inventory.json').write_text(json.dumps(inv, indent=1), encoding='utf8')
(ROOT/'docs/import-warnings.txt').write_text('\n'.join(warn), encoding='utf8')
import os
print('buildings', len(B), 'modules', sum(len(b['modules']) for b in B), 'hip', [b['name'] for b in B if b.get('roof') == 'hip'])
print('trees', collections.Counter(t[4] for t in trees), 'nav', len(NV), len(EV), 'props', collections.Counter(p[0] for p in props), 'steps', len(steps))
for f in OUT.iterdir(): print(f.name, os.path.getsize(f))
print('\n'.join(warn))
for b in B:
    if b['landmark'] or b['ref'] in ('L1', 'S1', 'FOR', 'ATC'): print(b['name'], 'floor', b['floor'], 'low', b['low'], 'top', b['top'], 'shift', b['shift'], 'cores', len(b['cores']), [(m['d'], round(m['eave']-b['floor'], 1), round(m['ridge']-b['floor'], 1), round(m['par']-b['floor'], 1), round(math.dist(m['a'], m['b']), 1)) for m in b['modules']])
vis = np.stack([lawn*60+asphalt*70+90+trk*120, lawn*130+asphalt*70+90+bed*20, asphalt*70+90-bed*60+pv*-60], -1).clip(0, 255).astype(np.uint8); im = Image.fromarray(vis); d = ImageDraw.Draw(im)
P_ = lambda x, y: ((x-W)/RES, (N-y)/RES)
for b in B:
    d.polygon([P_(*p) for p in b['outline']], fill=(150, 60, 40))
    for c_ in b['cores']: d.polygon([P_(*p) for p in c_], fill=(225, 220, 205))
    for u in b['units']: d.rectangle([P_(u[0]-u[2]/2, u[1]+u[3]/2), P_(u[0]+u[2]/2, u[1]-u[3]/2)], fill=(90, 90, 100))
for t in trees:
    x, y = P_(t[0], t[1]); r = t[3]/RES; d.ellipse([x-r, y-r, x+r, y+r], outline=((0, 90, 30), (60, 220, 60), (230, 230, 0))[t[4]])
im.save(ROOT/'data/cache/vis.png'); im.crop((400, 350, 1080, 1030)).resize((1360, 1360)).save(ROOT/'data/cache/visc.png')
