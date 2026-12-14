"""Fetch only the campus portion of the USGS 2020 lidar survey (public domain) from the
public EPT mirror. Output: data/cache/lidar.npz in UTM 10N metres (EPSG:26910).
Re-run is offline once the node files are cached in data/cache/ept."""
import json, math, sys, pathlib, urllib.request, time
from concurrent.futures import ThreadPoolExecutor
import io, numpy as np, laspy
from pyproj import Transformer
ROOT = pathlib.Path(__file__).resolve().parents[1]
C = ROOT/'data/cache/ept'; C.mkdir(parents=True, exist_ok=True)
BASE = 'https://usgs-lidar-public.s3.us-west-2.amazonaws.com/CA_SantaClaraCounty_2020/'
UTM = (584000, 4130190, 584960, 4131240)

def get(path):
    f = C/path.replace('/', '_')
    if f.exists(): return f.read_bytes()
    for i in range(5):
        try:
            b = urllib.request.urlopen(urllib.request.Request(BASE+path, headers={'User-Agent': 'campus-map-research/0.1'}), timeout=90).read()
            t = f.with_suffix('.part'); t.write_bytes(b); t.replace(f); return b
        except Exception as e:
            err = e; time.sleep(2**i)
    raise err

meta = json.loads(get('ept.json'))
print({k: meta[k] for k in ('bounds', 'span', 'dataType', 'points')}, meta['srs'].get('horizontal'), meta['srs'].get('vertical'))
T = Transformer.from_crs(26910, 3857, always_xy=True)
xs, ys = T.transform([UTM[0], UTM[2], UTM[0], UTM[2]], [UTM[1], UTM[1], UTM[3], UTM[3]])
box = (min(xs), min(ys), max(xs), max(ys))
B = meta['bounds']; W = B[3]-B[0]
def hit(k):
    d, x, y, z = map(int, k.split('-')); s = W/2**d
    return B[0]+x*s < box[2] and B[0]+(x+1)*s > box[0] and B[1]+y*s < box[3] and B[1]+(y+1)*s > box[1]
nodes = {}
def walk(k):
    for kk, n in json.loads(get(f'ept-hierarchy/{k}.json')).items():
        if not hit(kk): continue
        if n == -1: walk(kk)
        elif n > 0: nodes[kk] = n
walk('0-0-0-0')
maxd = int(sys.argv[1]) if len(sys.argv) > 1 else 99
sel = [k for k in nodes if int(k.split('-')[0]) <= maxd]
import collections
print('nodes by depth', sorted(collections.Counter(int(k.split('-')[0]) for k in nodes).items()), 'selected', len(sel), 'points', sum(nodes[k] for k in sel), flush=True)
with ThreadPoolExecutor(12) as ex: list(ex.map(lambda k: len(get(f'ept-data/{k}.laz')), sel))
Ti = Transformer.from_crs(3857, 26910, always_xy=True)
out = []
for k in sel:
    l = laspy.read(io.BytesIO(get(f'ept-data/{k}.laz')))
    x, y = np.asarray(l.x), np.asarray(l.y)
    m = (x > box[0]) & (x < box[2]) & (y > box[1]) & (y < box[3])
    if not m.any(): continue
    x, y = Ti.transform(x[m], y[m])
    out.append(np.stack([x-UTM[0], y-UTM[1], np.asarray(l.z)[m], np.asarray(l.intensity)[m], np.asarray(l.classification)[m], np.asarray(l.return_number)[m], np.asarray(l.number_of_returns)[m]], 1).astype(np.float32))
P = np.concatenate(out)
print(P.shape, 'classes', np.unique(P[:, 4], return_counts=True), 'z', np.percentile(P[:, 2], [0, 1, 50, 99, 100]))
np.savez_compressed(ROOT/'data/cache/lidar.npz', P=P, origin=np.array(UTM))
