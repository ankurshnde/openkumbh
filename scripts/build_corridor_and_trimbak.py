"""
Phases 3, 4 & 5:
  - Build Zone B: Nashik Road Railway Station -> Trimbakeshwar Jyotirlinga Temple route
    using real OSM Dijkstra road geometry + exact 200m left/right (400m total) UTM 43N buffer.
  - Build Zone C: Complete Trimbakeshwar & Brahmagiri pilgrimage region boundary.
  - Build Unified 3-Zone study boundary (Zone A + Zone B + Zone C).

Outputs in geospatial-data/processed/boundaries/:
  - nashik_railway_station_to_trimbakeshwar_route.geojson
  - nashik_trimbakeshwar_corridor_200m.geojson
  - nashik_trimbakeshwar_corridor_metadata.json
  - trimbakeshwar_study_boundary.geojson
  - unified_3zone_boundary.geojson
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import requests
from pyproj import Transformer
from shapely.geometry import LineString, Polygon, box, mapping, shape
from shapely.ops import polygonize, transform as shp_transform, unary_union

ROOT = Path(__file__).resolve().parent.parent
BOUND_DIR = ROOT / "geospatial-data" / "processed" / "boundaries"
CITILINC_PATH = ROOT / "public" / "assets" / "world" / "overview" / "citilinc_routes.json"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
TO_WGS = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)

ORIGIN_E, ORIGIN_N = TO_UTM.transform(73.7935, 20.0072)


def local_to_wgs(lx: float, lz: float) -> tuple[float, float]:
    e = ORIGIN_E + lx
    n = ORIGIN_N - lz
    lon, lat = TO_WGS.transform(e, n)
    return round(lon, 6), round(lat, 6)


def main() -> None:
    BOUND_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).isoformat()

    # 1. Build Zone B route from real OSM Dijkstra geometry (citilinc_routes.json C1 + C2)
    cit = json.loads(CITILINC_PATH.read_text(encoding="utf-8"))
    routes_by_id = {r["id"]: r for r in cit["routes"]}
    c1_pts = routes_by_id["C1"]["points"]  # Nashik Rd -> Dwarka -> Shalimar -> Ramkund
    c2_pts = routes_by_id["C2"]["points"]  # Ramkund -> Shalimar -> Anjaneri -> Trimbakeshwar Bus Depot

    # Stitch at Shalimar / CBS (-710.43, 731.44) so route goes directly Nashik Rd -> Dwarka -> Shalimar -> Anjaneri -> Trimbak
    shalimar_idx_c1 = next(i for i, p in enumerate(c1_pts) if abs(p[0] - (-710.43)) < 1.0 and abs(p[1] - 731.44) < 1.0)
    shalimar_idx_c2 = next(i for i, p in enumerate(c2_pts) if abs(p[0] - (-710.43)) < 1.0 and abs(p[1] - 731.44) < 1.0)

    stitched_local = c1_pts[: shalimar_idx_c1 + 1] + c2_pts[shalimar_idx_c2 + 1 :]
    # Extend final ~550 m from Trimbakeshwar Bus Depot to Trimbakeshwar Jyotirlinga Temple East Entrance (73.53075, 19.93221)
    temple_e, temple_n = TO_UTM.transform(73.53075, 19.93221)
    temple_lx, temple_lz = round(temple_e - ORIGIN_E, 2), round(-(temple_n - ORIGIN_N), 2)
    stitched_local.append([temple_lx, temple_lz])

    wgs_coords = [local_to_wgs(px, pz) for px, pz in stitched_local]
    route_wgs = LineString(wgs_coords)
    route_utm = shp_transform(TO_UTM.transform, route_wgs)
    route_len_km = route_utm.length / 1000.0

    # 200m left + 200m right buffer in UTM Zone 43N
    corridor_utm = route_utm.buffer(200.0, cap_style="round", join_style="round")
    corridor_wgs = shp_transform(TO_WGS.transform, corridor_utm)
    corridor_area_km2 = corridor_utm.area / 1e6

    route_fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "name": "Nashik Road Railway Station to Trimbakeshwar Jyotirlinga Temple Pilgrimage Route",
                    "origin": "Nashik Road Railway Station (73.84208E, 19.94806N)",
                    "destination": "Trimbakeshwar Jyotirlinga Temple (73.53075E, 19.93221N)",
                    "length_km": round(route_len_km, 2),
                    "source": "OpenStreetMap real road graph (Dijkstra shortest path via Dwarka, Shalimar, Trimbak Rd, Anjaneri)",
                    "retrieval_date": now_iso,
                },
                "geometry": mapping(route_wgs),
            }
        ],
    }

    corridor_fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "name": "Nashik-Trimbakeshwar Pilgrimage Corridor (200m Left / 200m Right = 400m Total)",
                    "buffer_m_each_side": 200.0,
                    "total_width_m": 400.0,
                    "area_km2": round(corridor_area_km2, 2),
                },
                "geometry": mapping(corridor_wgs),
            }
        ],
    }

    corridor_meta = {
        "source": "OpenStreetMap real road graph (Dijkstra shortest path) + UTM Zone 43N metric buffer",
        "retrieval_date": now_iso,
        "coordinate_reference_system": "EPSG:4326 (stored) / EPSG:32643 (200m buffer & length calculation)",
        "route_length_km": round(route_len_km, 2),
        "buffer_left_m": 200.0,
        "buffer_right_m": 200.0,
        "corridor_area_km2": round(corridor_area_km2, 2),
        "origin": {"name": "Nashik Road Railway Station", "lon": 73.84208, "lat": 19.94806},
        "destination": {"name": "Trimbakeshwar Jyotirlinga Temple", "lon": 73.53075, "lat": 19.93221},
    }

    (BOUND_DIR / "nashik_railway_station_to_trimbakeshwar_route.geojson").write_text(json.dumps(route_fc, indent=2), encoding="utf-8")
    (BOUND_DIR / "nashik_trimbakeshwar_corridor_200m.geojson").write_text(json.dumps(corridor_fc, indent=2), encoding="utf-8")
    (BOUND_DIR / "nashik_trimbakeshwar_corridor_metadata.json").write_text(json.dumps(corridor_meta, indent=2), encoding="utf-8")
    print(f"Zone B Corridor: length={route_len_km:.2f} km, 200m buffer area={corridor_area_km2:.2f} km2")

    # 2. Build Zone C: Complete Trimbakeshwar & Brahmagiri Pilgrimage Basin
    print("Fetching Trimbakeshwar Subdistrict (rel 10345697) for Zone C...")
    r = requests.post(
        "https://overpass-api.de/api/interpreter",
        data={"data": "[out:json][timeout:60];relation(10345697);out geom;"},
        headers={"User-Agent": "OpenKumbh-DigitalTwin/1.0", "Accept": "application/json"},
        timeout=65,
    )
    trimbak_basin = box(73.495, 19.900, 73.565, 19.960)
    if r.ok:
        lines = []
        for el in r.json().get("elements", []):
            for mem in el.get("members", []):
                if mem.get("role") == "outer" and mem.get("geometry"):
                    c = [(pt["lon"], pt["lat"]) for pt in mem["geometry"]]
                    if len(c) >= 2:
                        lines.append(LineString(c))
        merged = list(polygonize(lines))
        if merged:
            sub_poly = unary_union(merged)
            zone_c_wgs = sub_poly.intersection(trimbak_basin)
        else:
            zone_c_wgs = trimbak_basin
    else:
        zone_c_wgs = trimbak_basin

    zone_c_utm = shp_transform(TO_UTM.transform, zone_c_wgs)
    zone_c_area = zone_c_utm.area / 1e6
    (BOUND_DIR / "trimbakeshwar_study_boundary.geojson").write_text(
        json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {
                    "name": "Trimbakeshwar & Brahmagiri Pilgrimage Region (Zone C)",
                    "source": "OSM Trimbakeshwar Subdistrict (rel 10345697) clipped to Trimbakeshwar-Brahmagiri basin (73.495-73.565E, 19.900-19.960N)",
                    "area_km2": round(zone_c_area, 2),
                },
                "geometry": mapping(zone_c_wgs),
            }],
        }, indent=2),
        encoding="utf-8",
    )
    print(f"Zone C Trimbakeshwar: area={zone_c_area:.2f} km2")

    # 3. Unified 3-Zone Boundary (Zone A + Zone B + Zone C)
    zone_a_fc = json.loads((BOUND_DIR / "nashik_outer_ring_boundary.geojson").read_text(encoding="utf-8"))
    zone_a_wgs = shape(zone_a_fc["features"][0]["geometry"])
    unified_wgs = unary_union([zone_a_wgs, corridor_wgs, zone_c_wgs])
    unified_utm = shp_transform(TO_UTM.transform, unified_wgs)
    (BOUND_DIR / "unified_3zone_boundary.geojson").write_text(
        json.dumps({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {
                    "name": "OpenKumbh Unified 3-Zone Study Area (Nashik Ring Road + 400m Corridor + Trimbakeshwar)",
                    "total_area_km2": round(unified_utm.area / 1e6, 2),
                },
                "geometry": mapping(unified_wgs),
            }],
        }, indent=2),
        encoding="utf-8",
    )
    print(f"Unified 3-Zone Study Area: {unified_utm.area / 1e6:.2f} km2")


if __name__ == "__main__":
    main()
