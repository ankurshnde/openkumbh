"""
Phase 6: Generate City-Wide Tiled 3D Assets for Nashik Digital Twin.

Reads:
  - geospatial-data/raw/terrain/Copernicus_DSM_COG_10_N{19,20}_00_E073_00_DEM.tif
  - geospatial-data/processed/buildings/nashik_buildings.parquet
  - geospatial-data/processed/boundaries/nmc_boundary.geojson
  - geospatial-data/raw/overture/{overture_segments,overture_water,overture_land_use,overture_land_cover}.parquet
  - geospatial-data/raw/osm/osm_landmarks.json

Outputs (to public/assets/world/nashik_city/):
  - heightmap.bin (321 x 241 Float32 Copernicus GLO-30 DEM relative to Ramkund 567.7m)
  - backbone.json (city-wide arterial roads, bridges, Godavari water, landmarks, NMC boundary)
  - chunks/tile_<tx>_<tz>.json (1 km x 1 km streamable tiles with buildings, local roads, parks, landmarks)
  - manifest.json

Usage:
    python scripts/generate_3d.py
"""
from __future__ import annotations

import json
import math
import struct
import time
from collections import defaultdict
from pathlib import Path

import duckdb
import numpy as np
import pyarrow.parquet as pq
import tifffile
from pyproj import Transformer
from shapely import from_wkb
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "geospatial-data" / "raw"
PROC = ROOT / "geospatial-data" / "processed"
OUT_DIR = ROOT / "public" / "assets" / "world" / "nashik_city"
CHUNKS_DIR = OUT_DIR / "chunks"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
TO_WGS = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)

ORIGIN_LON = 73.7935
ORIGIN_LAT = 20.0072
ORIGIN_E, ORIGIN_N = TO_UTM.transform(ORIGIN_LON, ORIGIN_LAT)
BASE_ELEV_M = 567.7
TILE_SIZE_M = 1000.0


def wgs_to_local(lon: float, lat: float) -> tuple[float, float]:
    e, n = TO_UTM.transform(lon, lat)
    return round(e - ORIGIN_E, 1), round(-(n - ORIGIN_N), 1)


def coords_to_local(coords) -> list[list[float]]:
    return [[x, z] for x, z in (wgs_to_local(lon, lat) for lon, lat in coords)]


def extract_rings(geom) -> list[list[list[float]]]:
    rings: list[list[list[float]]] = []
    if geom is None or geom.is_empty:
        return rings
    g = geom.simplify(0.000003, preserve_topology=True)  # ~0.3 m
    if isinstance(g, Polygon):
        pts = coords_to_local(list(g.exterior.coords)[:-1])
        if len(pts) >= 3:
            rings.append(pts)
    elif isinstance(g, MultiPolygon):
        for poly in g.geoms:
            pts = coords_to_local(list(poly.exterior.coords)[:-1])
            if len(pts) >= 3:
                rings.append(pts)
    return rings


def extract_lines(geom) -> list[list[list[float]]]:
    lines: list[list[list[float]]] = []
    if geom is None or geom.is_empty:
        return lines
    g = geom.simplify(0.000005, preserve_topology=True)  # ~0.5 m
    if isinstance(g, LineString):
        pts = coords_to_local(list(g.coords))
        if len(pts) >= 2:
            lines.append(pts)
    elif isinstance(g, MultiLineString):
        for ln in g.geoms:
            pts = coords_to_local(list(ln.coords))
            if len(pts) >= 2:
                lines.append(pts)
    return lines


def build_heightmap(min_x: float, max_x: float, min_z: float, max_z: float) -> dict:
    print("[1/5] Building Copernicus GLO-30 DEM heightmap...")
    dem_n19 = tifffile.imread(RAW / "terrain" / "Copernicus_DSM_COG_10_N19_00_E073_00_DEM.tif")
    dem_n20 = tifffile.imread(RAW / "terrain" / "Copernicus_DSM_COG_10_N20_00_E073_00_DEM.tif")
    h19, w19 = dem_n19.shape
    h20, w20 = dem_n20.shape

    width, height = 421, 241
    arr = np.zeros((height, width), dtype=np.float32)

    for r in range(height):
        lz = min_z + (r / (height - 1)) * (max_z - min_z)
        northing = ORIGIN_N - lz
        for c in range(width):
            lx = min_x + (c / (width - 1)) * (max_x - min_x)
            easting = ORIGIN_E + lx
            lon, lat = TO_WGS.transform(easting, northing)
            if lat >= 20.0:
                px = int(np.clip((lon - 73.0) * (w20 - 1), 0, w20 - 1))
                py = int(np.clip((21.0 - lat) * (h20 - 1), 0, h20 - 1))
                elev = float(dem_n20[py, px])
            else:
                px = int(np.clip((lon - 73.0) * (w19 - 1), 0, w19 - 1))
                py = int(np.clip((20.0 - lat) * (h19 - 1), 0, h19 - 1))
                elev = float(dem_n19[py, px])
            if not math.isfinite(elev) or elev < 100.0:
                elev = BASE_ELEV_M
            arr[r, c] = elev - BASE_ELEV_M

    hm_path = OUT_DIR / "heightmap.bin"
    hm_path.write_bytes(arr.tobytes())
    src_min = round(float(arr.min()) + BASE_ELEV_M, 2)
    src_max = round(float(arr.max()) + BASE_ELEV_M, 2)
    print(f"  -> Saved {hm_path.name} ({width}x{height}, {src_min}m - {src_max}m ASL)")
    return {
        "width": width,
        "height": height,
        "minX": min_x,
        "maxX": max_x,
        "minZ": min_z,
        "maxZ": max_z,
        "baseElevationM": BASE_ELEV_M,
        "sourceMinM": src_min,
        "sourceMaxM": src_max,
        "verticalExaggeration": 1.15,
        "file": "assets/world/nashik_city/heightmap.bin",
    }


def main() -> None:
    t0 = time.time()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CHUNKS_DIR.mkdir(parents=True, exist_ok=True)

    # Boundary & bounds (Unified 3-Zone: Nashik Ring Road + 400m Corridor + Trimbakeshwar)
    b_fc = json.loads((PROC / "boundaries" / "unified_3zone_boundary.geojson").read_text(encoding="utf-8"))
    boundary_geom = shape(b_fc["features"][0]["geometry"])
    b_rings = extract_rings(boundary_geom)
    zone_a_fc = json.loads((PROC / "boundaries" / "nashik_outer_ring_boundary.geojson").read_text(encoding="utf-8"))
    zone_a_rings = extract_rings(shape(zone_a_fc["features"][0]["geometry"]))
    zone_c_fc = json.loads((PROC / "boundaries" / "trimbakeshwar_study_boundary.geojson").read_text(encoding="utf-8"))
    zone_c_rings = extract_rings(shape(zone_c_fc["features"][0]["geometry"]))
    route_fc = json.loads((PROC / "boundaries" / "nashik_railway_station_to_trimbakeshwar_route.geojson").read_text(encoding="utf-8"))
    pilgrimage_route_pts = extract_lines(shape(route_fc["features"][0]["geometry"]))[0]
    corr_fc = json.loads((PROC / "boundaries" / "nashik_trimbakeshwar_corridor_200m.geojson").read_text(encoding="utf-8"))
    corridor_rings = extract_rings(shape(corr_fc["features"][0]["geometry"]))
    for old_f in CHUNKS_DIR.glob("tile_*.json"):
        old_f.unlink()

    # Compute local bounds from boundary
    all_x = [p[0] for ring in b_rings for p in ring]
    all_z = [p[1] for ring in b_rings for p in ring]
    min_x = math.floor(min(all_x) / TILE_SIZE_M) * TILE_SIZE_M
    max_x = math.ceil(max(all_x) / TILE_SIZE_M) * TILE_SIZE_M
    min_z = math.floor(min(all_z) / TILE_SIZE_M) * TILE_SIZE_M
    max_z = math.ceil(max(all_z) / TILE_SIZE_M) * TILE_SIZE_M

    hm_meta = build_heightmap(min_x, max_x, min_z, max_z)

    tiles_data: dict[tuple[int, int], dict] = defaultdict(
        lambda: {"buildings": [], "roads": [], "waterways": [], "landcover": [], "landmarks": [], "railways": []}
    )

    # 2. Buildings from consolidated Parquet
    print("[2/5] Tiling 226k+ consolidated buildings...")
    btbl = pq.read_table(
        PROC / "buildings" / "nashik_buildings.parquet",
        columns=[
            "building_id", "source_name", "wkb", "utm_easting", "utm_northing",
            "building_type", "building_subtype", "height_m", "building_levels",
            "roof_type", "roof_material", "facade_material", "verification_status", "name",
        ],
    )
    b_cols = btbl.to_pydict()
    total_b = len(b_cols["building_id"])
    for i in range(total_b):
        lx = b_cols["utm_easting"][i] - ORIGIN_E
        lz = -(b_cols["utm_northing"][i] - ORIGIN_N)
        tx = int(lx // TILE_SIZE_M)
        tz = int(lz // TILE_SIZE_M)
        geom = from_wkb(b_cols["wkb"][i])
        rings = extract_rings(geom)
        if not rings:
            continue
        tiles_data[(tx, tz)]["buildings"].append({
            "id": b_cols["building_id"][i],
            "n": b_cols["name"][i],
            "t": b_cols["building_type"][i],
            "st": b_cols["building_subtype"][i],
            "h": b_cols["height_m"][i],
            "lvl": b_cols["building_levels"][i],
            "rt": b_cols["roof_type"][i],
            "rm": b_cols["roof_material"][i],
            "fm": b_cols["facade_material"][i],
            "vs": b_cols["verification_status"][i],
            "src": b_cols["source_name"][i],
            "ring": rings[0],
        })
    print(f"  -> Tiled {total_b:,} buildings into {len(tiles_data)} tiles")

    # 3. Roads & Railways from Overture segments
    print("[3/5] Processing Overture roads, bridges & railways...")
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    seg_rows = con.execute(f"""
        SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, names, road_flags, level_rules
        FROM read_parquet('{str(RAW / "overture" / "overture_segments.parquet").replace(chr(92), "/")}')
    """).fetchall()
    trimbak_seg = RAW / "overture" / "trimbak_segments.parquet"
    if trimbak_seg.exists():
        seen_sids = {r[0] for r in seg_rows}
        for r in con.execute(f"SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, names, road_flags, level_rules FROM read_parquet('{str(trimbak_seg).replace(chr(92), '/')}')").fetchall():
            if r[0] not in seen_sids:
                seg_rows.append(r)

    backbone_roads = []
    backbone_rails = []
    road_count = 0
    bridge_count = 0
    rail_count = 0

    for sid, wkb, subtype, sclass, names, rflags, lrules in seg_rows:
        geom = from_wkb(bytes(wkb))
        if not boundary_geom.intersects(geom):
            continue
        lines = extract_lines(geom)
        if not lines:
            continue
        rname = names.get("primary") if isinstance(names, dict) else None
        if subtype == "rail":
            rail_count += 1
            for pts in lines:
                backbone_rails.append({"id": sid, "name": rname, "points": pts})
            continue

        hw = sclass or "unclassified"
        is_bridge = False
        is_tunnel = False
        layer = 0
        if rflags:
            for rf in rflags:
                vals = rf.get("values") or []
                if "is_bridge" in vals:
                    is_bridge = True
                    layer = 1
                if "is_tunnel" in vals:
                    is_tunnel = True
                    layer = -1
        if lrules:
            for lr in lrules:
                if lr.get("value") is not None:
                    layer = int(lr["value"])
                    if layer > 0:
                        is_bridge = True
                    elif layer < 0:
                        is_tunnel = True

        if is_bridge:
            bridge_count += 1
        road_count += 1

        for pts in lines:
            rec = {
                "id": sid,
                "name": rname,
                "highway": hw,
                "layer": layer,
                "bridge": is_bridge,
                "tunnel": is_tunnel,
                "points": pts,
            }
            if hw in ("motorway", "trunk", "primary", "secondary") or is_bridge or is_tunnel:
                backbone_roads.append(rec)
            # Assign to tile of midpoint
            mid = pts[len(pts) // 2]
            tx = int(mid[0] // TILE_SIZE_M)
            tz = int(mid[1] // TILE_SIZE_M)
            tiles_data[(tx, tz)]["roads"].append(rec)

    print(f"  -> {road_count:,} roads ({bridge_count} bridges), {rail_count} railways, {len(backbone_roads)} backbone arterials")

    # 4. Water, Land Use & Land Cover
    print("[4/5] Processing water bodies, Godavari river & green spaces...")
    backbone_water_lines = []
    backbone_water_polys = []
    w_rows = con.execute(f"""
        SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, names
        FROM read_parquet('{str(RAW / "overture" / "overture_water.parquet").replace(chr(92), "/")}')
    """).fetchall()
    trimbak_w = RAW / "overture" / "trimbak_water.parquet"
    if trimbak_w.exists():
        seen_wids = {r[0] for r in w_rows}
        for r in con.execute(f"SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, names FROM read_parquet('{str(trimbak_w).replace(chr(92), '/')}')").fetchall():
            if r[0] not in seen_wids:
                w_rows.append(r)
    for wid, wkb, sub, wcls, names in w_rows:
        geom = from_wkb(bytes(wkb))
        if not boundary_geom.intersects(geom):
            continue
        wname = names.get("primary") if isinstance(names, dict) else None
        if geom.geom_type in ("Polygon", "MultiPolygon"):
            for ring in extract_rings(geom):
                rec = {"id": wid, "name": wname, "kind": "water", "ring": ring}
                backbone_water_polys.append(rec)
        elif geom.geom_type in ("LineString", "MultiLineString"):
            for pts in extract_lines(geom):
                rec = {"id": wid, "name": wname, "waterway": wcls or sub or "river", "points": pts}
                backbone_water_lines.append(rec)

    # Green spaces / land cover
    lc_rows = con.execute(f"""
        SELECT id, ST_AsWKB(geometry) AS wkb, subtype
        FROM read_parquet('{str(RAW / "overture" / "overture_land_cover.parquet").replace(chr(92), "/")}')
        WHERE subtype IN ('forest', 'grass', 'shrub', 'wetland')
    """).fetchall()
    lu_rows = con.execute(f"""
        SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, names
        FROM read_parquet('{str(RAW / "overture" / "overture_land_use.parquet").replace(chr(92), "/")}')
        WHERE subtype IN ('park', 'recreation', 'agriculture', 'protected')
           OR class IN ('park', 'garden', 'playground', 'recreation_ground', 'forest', 'grass', 'meadow')
    """).fetchall()

    green_count = 0
    for gid, wkb, sub, *rest in (*[(r[0], r[1], r[2]) for r in lc_rows], *[(r[0], r[1], r[3] or r[2]) for r in lu_rows]):
        geom = from_wkb(bytes(wkb))
        if not boundary_geom.intersects(geom):
            continue
        for ring in extract_rings(geom):
            cx = sum(p[0] for p in ring) / len(ring)
            cz = sum(p[1] for p in ring) / len(ring)
            tx, tz = int(cx // TILE_SIZE_M), int(cz // TILE_SIZE_M)
            tiles_data[(tx, tz)]["landcover"].append({"id": gid, "name": None, "kind": sub or "park", "ring": ring})
            green_count += 1

    # 5. Landmarks
    print("[5/5] Processing Nashik landmarks & writing chunks...")
    osm_lm = json.loads((RAW / "osm" / "osm_landmarks.json").read_text(encoding="utf-8"))
    landmarks = []
    seen_lm = set()
    for el in osm_lm.get("elements", []):
        tags = el.get("tags") or {}
        name = tags.get("name:en") or tags.get("name")
        if not name:
            continue
        lat = el.get("lat") or (el.get("center") or {}).get("lat")
        lon = el.get("lon") or (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        lx, lz = wgs_to_local(lon, lat)
        key = (name, round(lx / 40), round(lz / 40))
        if key in seen_lm:
            continue
        seen_lm.add(key)
        cat = tags.get("amenity") or tags.get("historic") or tags.get("tourism") or tags.get("railway") or "landmark"
        lm = {"id": f"lm_{el['id']}", "name": name, "category": cat, "x": lx, "z": lz}
        landmarks.append(lm)
        tx, tz = int(lx // TILE_SIZE_M), int(lz // TILE_SIZE_M)
        tiles_data[(tx, tz)]["landmarks"].append(lm)

    # Write backbone.json
    backbone = {
        "boundaryRings": zone_a_rings + zone_c_rings,
        "corridorBufferRings": corridor_rings,
        "pilgrimageRoute": pilgrimage_route_pts,
        "arterialRoads": backbone_roads,
        "railways": backbone_rails,
        "waterways": backbone_water_lines,
        "waterPolygons": backbone_water_polys,
        "landmarks": landmarks,
    }
    (OUT_DIR / "backbone.json").write_text(json.dumps(backbone), encoding="utf-8")

    # Write spatial tile chunks
    chunk_entries = []
    for (tx, tz), cdata in sorted(tiles_data.items()):
        if not (cdata["buildings"] or cdata["roads"] or cdata["landcover"]):
            continue
        cid = f"tile_{tx}_{tz}"
        cfile = f"assets/world/nashik_city/chunks/{cid}.json"
        payload = {
            "id": cid,
            "cx": tx,
            "cz": tz,
            "bounds": {
                "minX": tx * TILE_SIZE_M,
                "maxX": (tx + 1) * TILE_SIZE_M,
                "minZ": tz * TILE_SIZE_M,
                "maxZ": (tz + 1) * TILE_SIZE_M,
            },
            "buildings": cdata["buildings"],
            "roads": cdata["roads"],
            "waterways": cdata["waterways"],
            "landcover": cdata["landcover"],
            "landmarks": cdata["landmarks"],
            "railways": [],
        }
        (CHUNKS_DIR / f"{cid}.json").write_text(json.dumps(payload), encoding="utf-8")
        chunk_entries.append({
            "id": cid,
            "cx": tx,
            "cz": tz,
            "bounds": payload["bounds"],
            "file": cfile,
            "counts": {
                "buildings": len(cdata["buildings"]),
                "roads": len(cdata["roads"]),
                "landcover": len(cdata["landcover"]),
                "landmarks": len(cdata["landmarks"]),
            },
        })

    manifest = {
        "id": "nashik_city",
        "label": "Nashik City Digital Twin (Full NMC)",
        "defaultWorldScale": 1.0,
        "isStreamedCity": True,
        "tileSizeM": TILE_SIZE_M,
        "bounds": {"minX": min_x, "maxX": max_x, "minZ": min_z, "maxZ": max_z},
        "gridCols": int((max_x - min_x) // TILE_SIZE_M),
        "gridRows": int((max_z - min_z) // TILE_SIZE_M),
        "counts": {
            "buildings": total_b,
            "roads": road_count,
            "bridges": bridge_count,
            "waterways": len(backbone_water_lines) + len(backbone_water_polys),
            "landcover": green_count,
            "landmarks": len(landmarks),
            "railways": rail_count,
            "tiles": len(chunk_entries),
        },
        "heightmap": hm_meta,
        "backboneFile": "assets/world/nashik_city/backbone.json",
        "coverageFile": "assets/world/nashik_city/coverage_grid.json",
        "chunks": chunk_entries,
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Done in {time.time() - t0:.1f}s! Generated {len(chunk_entries)} city tiles in {OUT_DIR}")


if __name__ == "__main__":
    main()
