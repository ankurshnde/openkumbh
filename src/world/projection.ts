/**
 * Exact WGS84 (EPSG:4326) <-> UTM Zone 43N (EPSG:32643) projection
 * and configurable WORLD_SCALE / district-vs-corridor scaling contract.
 *
 * Matches scripts/build_world_foundation.py identically.
 */

const WGS84_A = 6378137.0;
const WGS84_F = 1.0 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
const WGS84_EP2 = WGS84_E2 / (1.0 - WGS84_E2);
const UTM_K0 = 0.9996;
const UTM_ZONE = 43;
const UTM_LON0 = (((UTM_ZONE - 1) * 6 - 180 + 3) * Math.PI) / 180; // 75°E

/** Canonical local origin: Panchavati / Ramkund (WGS84). */
export const ORIGIN_WGS84 = { lon: 73.7935, lat: 20.0072 };

/**
 * Default configurable world scale factor.
 * - Playable districts (e.g. Panchavati/Ramkund): WORLD_SCALE = 1.0 (1:1 real metres, usable road widths & building proportions).
 * - Corridor overview (Nashik <-> Trimbakeshwar): WORLD_SCALE = 0.2 (1:5 overview scale).
 */
export const DEFAULT_WORLD_SCALE = {
  district_panchavati: 1.0,
  nashik_trimbakeshwar_overview: 0.2,
  nashik_city: 1.0,
} as const;

/**
 * Playable district vs. inter-city corridor scaling contract.
 * Connecting routes can be shortened by changing corridorRouteScale while keeping
 * roadWidthScale and buildingProportionScale locked near 1.0 in playable districts.
 */
export interface ScaleConfig {
  worldScale: number;
  roadWidthScale: number;
  buildingHeightScale: number;
  verticalExaggeration: number;
  bridgeDeckStepM: number;
  tunnelDeckStepM: number;
}

export function wgs84ToUtm43N(lonDeg: number, latDeg: number): { easting: number; northing: number } {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = WGS84_EP2 * cosLat * cosLat;
  const A = cosLat * (lon - UTM_LON0);

  const e2 = WGS84_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M =
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat));

  const easting =
    500000 +
    UTM_K0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * A ** 5) / 120);
  const northing =
    UTM_K0 *
    (M +
      N *
        tanLat *
        (A ** 2 / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * A ** 6) / 720));

  return { easting, northing };
}

export function utm43NToWgs84(easting: number, northing: number): { lon: number; lat: number } {
  const x = easting - 500000;
  const y = northing;
  const e2 = WGS84_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  const M = y / UTM_K0;
  const mu = M / (WGS84_A * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sinP = Math.sin(phi1);
  const cosP = Math.cos(phi1);
  const tanP = Math.tan(phi1);
  const N1 = WGS84_A / Math.sqrt(1 - e2 * sinP * sinP);
  const R1 = (WGS84_A * (1 - e2)) / (1 - e2 * sinP * sinP) ** 1.5;
  const T1 = tanP * tanP;
  const C1 = WGS84_EP2 * cosP * cosP;
  const D = x / (N1 * UTM_K0);

  const lat =
    phi1 -
    ((N1 * tanP) / R1) *
      (D ** 2 / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * WGS84_EP2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * WGS84_EP2 - 3 * C1 * C1) * D ** 6) / 720);

  const lon =
    UTM_LON0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * WGS84_EP2 + 24 * T1 * T1) * D ** 5) / 120) /
      cosP;

  return { lon: (lon * 180) / Math.PI, lat: (lat * 180) / Math.PI };
}

export const ORIGIN_UTM43N = wgs84ToUtm43N(ORIGIN_WGS84.lon, ORIGIN_WGS84.lat);

/** Convert Three.js world (x, z) back to real UTM 43N Easting / Northing metres. */
export function worldToUtm43N(worldX: number, worldZ: number, worldScale: number): { easting: number; northing: number } {
  const localX = worldX / worldScale;
  const localZ = worldZ / worldScale;
  return {
    easting: ORIGIN_UTM43N.easting + localX,
    northing: ORIGIN_UTM43N.northing - localZ,
  };
}

/** Convert Three.js world (x, z) back to WGS84 lon/lat degrees. */
export function worldToWgs84(worldX: number, worldZ: number, worldScale: number): { lon: number; lat: number } {
  const u = worldToUtm43N(worldX, worldZ, worldScale);
  return utm43NToWgs84(u.easting, u.northing);
}

/** Convert local unscaled UTM-offset metres to Three.js world units. */
export function localToWorld(localX: number, localZ: number, worldScale: number): { x: number; z: number } {
  return { x: localX * worldScale, z: localZ * worldScale };
}
