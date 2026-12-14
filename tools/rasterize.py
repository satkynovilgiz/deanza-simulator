"""lidar.npz + NAIP -> half-metre rasters in the local frame (data/cache/rasters.npz)"""
import numpy as np
from PIL import Image
from geo import *
d = np.load(ROOT/'data/cache/lidar.npz'); P = d['P']; o = d['origin']
c, M, r = utm_affine(); print('affine residual m', r)
en = np.c_[P[:, 0]+(o[0]-c[0]), P[:, 1]+(o[1]-c[1]), np.ones(len(P))]@M
z, inten, cl, rn, nr = P[:, 2], P[:, 3], P[:, 4], P[:, 5], P[:, 6]
row, col = rc(en[:, 0], en[:, 1]); ok = (row >= 0) & (row < NY) & (col >= 0) & (col < NX)
idx = row*NX+col
def mean(m, v):
    s = np.bincount(idx[m], v[m], NX*NY); n = np.bincount(idx[m], minlength=NX*NY)
    with np.errstate(all='ignore'): return (s/n).reshape(NY, NX).astype(np.float32), n.reshape(NY, NX)
def mx(m, v):
    a = np.full(NX*NY, -np.inf, np.float32); np.maximum.at(a, idx[m], v[m]); a[~np.isfinite(a)] = np.nan; return a.reshape(NY, NX)
def fill(a):
    """pyramid fill of nan cells"""
    if not np.isnan(a).any(): return a
    h, w = a.shape; p = np.pad(a, ((0, h % 2), (0, w % 2)), constant_values=np.nan)
    q = p.reshape(p.shape[0]//2, 2, p.shape[1]//2, 2).transpose(0, 2, 1, 3).reshape(p.shape[0]//2, -1, 4)
    import warnings; warnings.simplefilter('ignore')
    up = fill(np.nanmean(q, 2))
    b = np.array(Image.fromarray(up.astype(np.float32)).resize((p.shape[1], p.shape[0]), Image.BILINEAR))[:h, :w]
    return np.where(np.isnan(a), b, a)
g = ok & (cl == 2)
dtm, ng = mean(g, z); gi, _ = mean(g & (nr == 1), inten); gi2, _ = mean(g, inten)
dtm = fill(dtm)
bld, nb = mean(ok & (cl == 6), z); bmax = mx(ok & (cl == 6), z)
veg = mx(ok & ((cl == 5) | (cl == 4) | (cl == 3)), z); unc = mx(ok & (cl == 1) & (rn == 1), z)
e, n = np.meshgrid(W+RES*(np.arange(NX)+.5), N-RES*(np.arange(NY)+.5))
ux, uy = utm_from_local.transform(e.ravel(), n.ravel())
px = ((ux-583900)*2).astype(int); py = ((4131600-uy)*2).astype(int)
im = np.array(Image.open(ROOT/'data/cache/naip.png').convert('RGB')); ir = np.array(Image.open(ROOT/'data/cache/naip_nir.png').convert('L'))
print('naip px range', px.min(), px.max(), py.min(), py.max(), im.shape)
py = py.clip(0, im.shape[0]-1); px = px.clip(0, im.shape[1]-1)
np.savez_compressed(ROOT/'data/cache/rasters.npz', dtm=dtm, ng=ng, gi=gi, gi2=gi2, bld=bld, nb=nb, bmax=bmax, veg=veg, unc=unc,
  rgb=im[py, px].reshape(NY, NX, 3), nir=ir[py, px].reshape(NY, NX))
print('ground cells', (ng > 0).mean(), 'dtm', dtm.min(), dtm.max(), 'intensity', np.nanpercentile(gi, [1, 25, 50, 75, 99]))
