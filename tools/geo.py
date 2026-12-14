"""Shared local frame. One unit = 1 m, +X east, +Y up, -Z north.
Python works in (e, n) = (X, -Z). Projection: transverse Mercator centred on ORIGIN, k=1."""
import pathlib, numpy as np
from pyproj import Transformer, CRS
ROOT = pathlib.Path(__file__).resolve().parents[1]
LAT0, LON0 = 37.3203, -122.0460
PROJ = f'+proj=tmerc +lat_0={LAT0} +lon_0={LON0} +k=1 +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs'
LOCAL = CRS.from_proj4(PROJ)
from_wgs = Transformer.from_crs(4326, LOCAL, always_xy=True)
to_wgs = Transformer.from_crs(LOCAL, 4326, always_xy=True)
utm_from_local = Transformer.from_crs(LOCAL, 32610, always_xy=True)
# World window (local metres): west, south, east, north
W, S, E, N = -360, -560, 450, 340
RES = 0.5
NX, NY = int((E-W)/RES), int((N-S)/RES)   # rasters are row 0 = north
def utm_affine():
    """affine (UTM -> local) fitted over the window; max residual is printed by callers"""
    g = np.array([(e, n) for e in (W, 0, E) for n in (S, 0, N)], float)
    u = np.stack(utm_from_local.transform(g[:, 0], g[:, 1]), 1)
    c = u.mean(0); A = np.c_[u-c, np.ones(len(u))]
    M, *_ = np.linalg.lstsq(A, g, rcond=None)
    return c, M, np.abs(A@M-g).max()
def rc(e, n): return ((N-np.asarray(n))/RES).astype(int), ((np.asarray(e)-W)/RES).astype(int)
