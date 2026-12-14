"""Downloads public data for the area around the campus into data/cache/ctx (skips files already present).
NAIP aerial (USDA, public domain), 3DEP elevation (USGS, public domain), OpenStreetMap buildings (ODbL)."""
import urllib.request, urllib.parse, time
from geo import *
OUT = ROOT/'data/cache/ctx'; OUT.mkdir(parents=True, exist_ok=True)
UA = {'User-Agent': 'campus-map-research/0.1'}
NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?'
DEM = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?'
E0, N0 = utm_from_local.transform(0, 0)
def get(name, url, data=None):
    f = OUT/name
    if f.exists() and f.stat().st_size > 1000: return print('have', name)
    for k in range(4):
        try:
            b = urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=180).read()
            if len(b) < 1000: raise ValueError(b[:200])
            f.write_bytes(b); return print(name, len(b))
        except Exception as e: print(name, 'retry', e); time.sleep(8)
    raise SystemExit(f'could not download {name}')
def img(base, half, px, **kw):
    q = dict(bbox=f'{E0-half},{N0-half},{E0+half},{N0+half}', bboxSR=32610, imageSR=32610, size=f'{px},{px}', f='image', interpolation='RSP_BilinearInterpolation'); q.update(kw)
    return base+urllib.parse.urlencode(q)
if __name__ == '__main__':
    get('near_rgb.png', img(NAIP, 1900, 2400, format='png24', bandIds='0,1,2')); get('near_nir.png', img(NAIP, 1900, 2400, format='png24', bandIds='3,3,3'))
    get('far_rgb.png', img(NAIP, 8000, 2000, format='png24', bandIds='0,1,2'))
    get('near_dem.tif', img(DEM, 1900, 380, format='tiff', pixelType='F32')); get('far_dem.tif', img(DEM, 8000, 320, format='tiff', pixelType='F32'))
    lo0, la0 = to_wgs.transform(-1800, -1800); lo1, la1 = to_wgs.transform(1800, 1800)
    q = f'[out:json][timeout:120];way["building"]({la0},{lo0},{la1},{lo1});out tags geom;'
    get('osm_buildings.json', 'https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode())
