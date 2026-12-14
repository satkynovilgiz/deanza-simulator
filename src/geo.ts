/** Geographic frame. One unit = 1 m, +X east, +Y up, -Z north.
 *  Transverse Mercator on WGS84 centred on ORIGIN with k = 1 (matches tools/geo.py). */
export const ORIGIN = { lat: 37.3203, lon: -122.046 };
/** World Y = 0 corresponds to this NAVD88 elevation in metres. */
export const DATUM = 92;
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), EP2 = E2 / (1 - E2);
const D = Math.PI / 180;
function arc(phi: number) {
  const e4 = E2 * E2, e6 = e4 * E2;
  return A * ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi)
    + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi));
}
const M0 = arc(ORIGIN.lat * D);
/** lon/lat degrees -> [east, north] metres */
export function toLocal(lon: number, lat: number): [number, number] {
  const p = lat * D, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, C = EP2 * c * c;
  const nu = A / Math.sqrt(1 - E2 * s * s), a = (lon - ORIGIN.lon) * D * c;
  return [nu * (a + ((1 - t + C) * a ** 3) / 6), arc(p) - M0 + nu * Math.tan(p) * (a * a / 2 + ((5 - t + 9 * C + 4 * C * C) * a ** 4) / 24)];
}
/** [east, north] -> [lon, lat] by Newton iteration on the forward projection */
export function toLonLat(e: number, n: number): [number, number] {
  let lat = ORIGIN.lat + n / 111000, lon = ORIGIN.lon + e / (111320 * Math.cos(ORIGIN.lat * D));
  for (let i = 0; i < 6; i++) {
    const [x, y] = toLocal(lon, lat);
    lat += (n - y) / 111000; lon += (e - x) / (111320 * Math.cos(lat * D));
  }
  return [lon, lat];
}
/** Sun direction (unit vector towards the sun, world axes) for a UTC date at the campus origin. */
export function sunDirection(date: Date): [number, number, number] {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * D, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, ob = (23.439 - 3.6e-7 * d) * D;
  const ra = Math.atan2(Math.cos(ob) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(ob) * Math.sin(L));
  const ha = (280.46061837 + 360.98564736629 * d + ORIGIN.lon) * D - ra, la = ORIGIN.lat * D;
  const up = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
  const east = -Math.cos(dec) * Math.sin(ha), north = Math.cos(la) * Math.sin(dec) - Math.sin(la) * Math.cos(dec) * Math.cos(ha);
  return [east, up, -north];
}
