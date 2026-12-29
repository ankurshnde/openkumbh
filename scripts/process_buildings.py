"""
Phase 4 & 5: City-wide Nashik Building Processing, Deduplication, Normalization, and Height Enrichment.

Reads:
  - geospatial-data/processed/boundaries/nmc_boundary.geojson
  - geospatial-data/raw/overture/overture_buildings.parquet
  - geospatial-data/raw/overture/overture_building_parts.parquet
  - geospatial-data/raw/overture/overture_land_use.parquet
  - geospatial-data/raw/osm/osm_tagged_buildings.json

Outputs:
  - geospatial-data/processed/buildings/nashik_buildings.parquet
  - geospatial-data/processed/buildings/nashik_building_parts.parquet
  - geospatial-data/reports/building_pipeline_report.json

Usage:
    python scripts/process_buildings.py
"""
from __future__ import annotations

import json
import math
import re
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import from_wkb, to_wkb
from shapely.geometry import Polygon, shape
from shapely.strtree import STRtree
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "geospatial-data" / "raw"
PROC = ROOT / "geospatial-data" / "processed"
REPORTS = ROOT / "geospatial-data" / "reports"

BOUNDARY_PATH = PROC / "boundaries" / "unified_3zone_boundary.geojson"
OVERTURE_BLDG = RAW / "overture" / "overture_buildings.parquet"
TRIMBAK_BLDG = RAW / "overture" / "trimbak_buildings.parquet"
OVERTURE_PARTS = RAW / "overture" / "overture_building_parts.parquet"
OVERTURE_LANDUSE = RAW / "overture" / "overture_land_use.parquet"
OSM_BLDG_JSON = RAW / "osm" / "osm_tagged_buildings.json"
OSM_TRIMBAK_JSON = RAW / "osm" / "osm_trimbak_buildings.json"
MS_BLDG_PARQUET = RAW / "microsoft-buildings" / "ms_nashik_buildings.parquet"

OUT_PARQUET = PROC / "buildings" / "nashik_buildings.parquet"
OUT_PARTS = PROC / "buildings" / "nashik_building_parts.parquet"
OUT_REPORT = REPORTS / "building_pipeline_report.json"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)


def parse_float_m(val: str | float | int | None) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val) if math.isfinite(val) and val > 0 else None
    s = str(val).strip().lower()
    m = re.match(r"^([0-9]+(?:\.[0-9]+)?)\s*(?:m|meter|meters)?$", s)
    if m:
        v = float(m.group(1))
        return v if 1.0 <= v <= 300.0 else None
    return None


def parse_int_levels(val: str | float | int | None) -> int | None:
    if val is None:
        return None
    try:
        v = int(round(float(str(val).strip())))
        return v if 1 <= v <= 80 else None
    except Exception:
        return None


def classify_building(subtype: str | None, bclass: str | None, osm_btype: str | None, amenity: str | None, landuse: str | None, area_m2: float) -> tuple[str, str]:
    """Normalize building_type and building_subtype from Overture + OSM + land_use."""
    raw = (osm_btype or bclass or subtype or "").lower().strip()
    am = (amenity or "").lower().strip()
    lu = (landuse or "").lower().strip()

    if am in ("place_of_worship",) or raw in ("temple", "mosque", "church", "religious", "shrine"):
        return "religious", raw or am or "religious"
    if am in ("hospital", "clinic") or raw in ("hospital", "medical"):
        return "public", "medical"
    if am in ("school", "college", "university") or raw in ("school", "college", "university"):
        return "public", "education"
    if am in ("townhall", "police", "fire_station", "courthouse", "post_office") or raw in ("civic", "government", "public"):
        return "public", raw or am or "civic"
    if raw in ("industrial", "warehouse", "factory", "manufacture", "shed"):
        return "industrial", raw
    if raw in ("commercial", "retail", "office", "supermarket", "mall", "hotel", "kiosk"):
        return "commercial", raw
    if raw in ("apartments", "residential", "house", "detached", "semidetached_house", "terrace", "hut", "bungalow", "dormitory"):
        if raw == "apartments" or area_m2 >= 260.0:
            return "residential", "apartments"
        return "residential", raw if raw != "residential" else ("house" if area_m2 < 140 else "residential")
    if raw in ("transportation", "train_station", "bus_station", "parking"):
        return "transportation", raw

    # Fallback to land_use context
    if "industrial" in lu:
        return "industrial", "landuse_industrial"
    if "commercial" in lu or "retail" in lu:
        return "commercial", "landuse_commercial"
    if "residential" in lu:
        return "residential", "apartments" if area_m2 >= 280.0 else "house"
    if "institutional" in lu or "education" in lu or "medical" in lu or "civic" in lu:
        return "public", "landuse_public"

    # Footprint-only fallback
    if area_m2 >= 900.0:
        return "commercial", "large_footprint"
    if area_m2 >= 280.0:
        return "residential", "multi_unit_footprint"
    return "residential", "small_footprint"


def estimate_height(
    source_height: float | None,
    levels: int | None,
    btype: str,
    bsubtype: str,
    area_m2: float,
    seed: int,
) -> tuple[float, int | None, str, str, str]:
    """
    Returns: (height_m, building_levels, height_method, height_confidence, verification_status)
    Never labels an estimated height as source_provided.
    """
    if source_height is not None and 1.5 <= source_height <= 250.0:
        est_lvl = levels or max(1, round(source_height / 3.2))
        return round(source_height, 2), est_lvl, "source_provided", "high", "source_provided"

    if levels is not None and 1 <= levels <= 80:
        floor_h = 3.1
        parapet = 0.6
        if btype == "commercial":
            floor_h, parapet = 3.6, 0.8
        elif btype == "industrial":
            floor_h, parapet = 4.5, 0.8
        elif btype in ("public", "religious", "transportation"):
            floor_h, parapet = 3.8, 1.0
        h = levels * floor_h + parapet
        return round(h, 2), levels, f"levels_x_{floor_h}m", "medium", "estimated_from_levels"

    # Transparent heuristic based on building_type + footprint area
    jitter = ((seed % 7) - 3) * 0.25  # deterministic subtle variation, not random coordinates
    if btype == "religious":
        h = 10.5 + (2.5 if area_m2 > 200 else 0.0) + jitter
        lvl = 2
    elif btype == "industrial":
        h = 7.8 + (2.0 if area_m2 > 600 else 0.0) + jitter
        lvl = 1 if area_m2 < 500 else 2
    elif btype == "commercial":
        if area_m2 > 800:
            h, lvl = 15.2 + jitter, 4
        elif area_m2 > 250:
            h, lvl = 11.4 + jitter, 3
        else:
            h, lvl = 7.8 + jitter, 2
    elif btype == "public":
        h = (12.0 if area_m2 > 400 else 8.2) + jitter
        lvl = 3 if area_m2 > 400 else 2
    else:  # residential
        if bsubtype == "apartments" or area_m2 >= 320:
            lvl = 4 if area_m2 < 550 else 5
            h = lvl * 3.1 + 0.6 + jitter
        elif area_m2 >= 160:
            lvl = 2 + (seed % 2)
            h = lvl * 3.1 + 0.5 + jitter
        elif area_m2 >= 70:
            lvl = 1 + (seed % 2)
            h = lvl * 3.0 + 0.5 + jitter
        else:
            lvl = 1
            h = 3.6 + (seed % 3) * 0.35

    return round(max(2.8, h), 2), lvl, "type_area_heuristic", "low", "estimated_heuristic"


def default_roof_and_facade(btype: str, bsubtype: str, area_m2: float, seed: int) -> tuple[str, str, str]:
    if btype == "religious":
        return "domed", "stone_tiles", "stone_plaster"
    if btype == "industrial":
        return "gabled", "corrugated_metal", "metal_clad"
    if btype == "commercial":
        return "flat", "concrete", "glass_concrete" if area_m2 > 350 else "stucco_storefront"
    if btype == "public":
        return "flat", "concrete", "brick_plaster"
    # residential
    if bsubtype == "apartments" or area_m2 >= 260:
        return "flat", "concrete", "painted_plaster"
    roof = "hipped" if (seed % 4 == 0 and area_m2 < 140) else "flat"
    rmat = "clay_tiles" if roof == "hipped" else "concrete"
    return roof, rmat, "stucco_plaster"


def load_osm_tagged() -> tuple[dict[str, dict], list[dict]]:
    """Returns (by_way_id_map, list_of_osm_features_with_geom)."""
    elements = []
    for p in (OSM_BLDG_JSON, OSM_TRIMBAK_JSON):
        if p.exists():
            elements.extend(json.loads(p.read_text(encoding="utf-8")).get("elements", []))
    by_id: dict[str, dict] = {}
    feats: list[dict] = []
    for el in elements:
        tags = el.get("tags") or {}
        if el.get("type") == "way" and el.get("geometry"):
            coords = [(p["lon"], p["lat"]) for p in el["geometry"]]
            if len(coords) >= 3:
                if coords[0] != coords[-1]:
                    coords.append(coords[0])
                geom = Polygon(coords)
                if not geom.is_valid:
                    geom = make_valid(geom)
                if not geom.is_empty and geom.geom_type in ("Polygon", "MultiPolygon"):
                    rec = {
                        "osm_id": f"w{el['id']}",
                        "geom": geom,
                        "height": parse_float_m(tags.get("height")),
                        "levels": parse_int_levels(tags.get("building:levels")),
                        "building": tags.get("building"),
                        "amenity": tags.get("amenity"),
                        "roof_shape": tags.get("roof:shape"),
                        "roof_material": tags.get("roof:material"),
                        "facade_material": tags.get("building:material"),
                        "name": tags.get("name"),
                    }
                    by_id[rec["osm_id"]] = rec
                    feats.append(rec)
    return by_id, feats


def main() -> None:
    t0 = time.time()
    PROC.mkdir(parents=True, exist_ok=True)
    OUT_PARQUET.parent.mkdir(parents=True, exist_ok=True)
    REPORTS.mkdir(parents=True, exist_ok=True)

    # 1. Load provisional NMC boundary
    b_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    boundary_geom = shape(b_fc["features"][0]["geometry"])
    if not boundary_geom.is_valid:
        boundary_geom = make_valid(boundary_geom)

    # 2. Load OSM tagged buildings for enrichment
    osm_by_id, osm_feats = load_osm_tagged()
    print(f"Loaded {len(osm_feats):,} OSM tagged building polygons")
    osm_geoms = [f["geom"] for f in osm_feats]
    osm_tree = STRtree(osm_geoms) if osm_geoms else None

    # 3. Load Overture land_use for context join
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    lu_rows = con.execute(f"""
        SELECT ST_AsWKB(geometry) AS wkb, subtype, class
        FROM read_parquet('{str(OVERTURE_LANDUSE).replace(chr(92), '/')}')
    """).fetchall()
    lu_geoms = []
    lu_labels = []
    for wkb, sub, cls in lu_rows:
        g = from_wkb(bytes(wkb))
        if not g.is_valid:
            g = make_valid(g)
        if not g.is_empty:
            lu_geoms.append(g)
            lu_labels.append(cls or sub or "")
    lu_tree = STRtree(lu_geoms) if lu_geoms else None
    print(f"Loaded {len(lu_geoms):,} land_use polygons")

    # 4. Load Overture buildings (Zone A + Zone B/C)
    rows = con.execute(f"""
        SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, height, num_floors,
               has_parts, is_underground, names, sources, version
        FROM read_parquet('{str(OVERTURE_BLDG).replace(chr(92), '/')}')
    """).fetchall()
    if TRIMBAK_BLDG.exists():
        rows.extend(con.execute(f"""
            SELECT id, ST_AsWKB(geometry) AS wkb, subtype, class, height, num_floors,
                   has_parts, is_underground, names, sources, version
            FROM read_parquet('{str(TRIMBAK_BLDG).replace(chr(92), '/')}')
        """).fetchall())
    print(f"Loaded {len(rows):,} raw Overture buildings (Zone A + B/C)")

    now_iso = datetime.now(timezone.utc).isoformat()
    seen_ids: set[str] = set()
    invalid_repaired = 0
    invalid_dropped = 0
    outside_boundary = 0
    dup_id_count = 0
    dup_geom_count = 0
    osm_matched_count = 0

    # Spatial grid for fast near-duplicate detection (approx ~50m cells in degrees)
    grid_buckets: dict[tuple[int, int], list[tuple[object, float]]] = {}

    records = []
    matched_osm_ids: set[str] = set()

    for row in rows:
        bid, wkb, subtype, bclass, ov_height, ov_floors, has_parts, is_ug, names, sources, version = row
        if bid in seen_ids:
            dup_id_count += 1
            continue
        seen_ids.add(bid)

        geom = from_wkb(bytes(wkb))
        if geom.is_empty:
            invalid_dropped += 1
            continue
        if not geom.is_valid:
            geom = make_valid(geom)
            invalid_repaired += 1
            if geom.is_empty or geom.geom_type not in ("Polygon", "MultiPolygon"):
                invalid_dropped += 1
                continue

        if not boundary_geom.intersects(geom):
            outside_boundary += 1
            continue

        # Compute UTM area & centroid
        cx, cy = geom.centroid.x, geom.centroid.y
        ux, uy = TO_UTM.transform(cx, cy)
        # Approximate area_m2 accurately from degree area at Nashik latitude
        area_m2 = geom.area * (111320.0 * math.cos(math.radians(cy))) * 111320.0
        if area_m2 < 4.0:
            invalid_dropped += 1
            continue

        # Duplicate overlap check in 0.0005 deg (~55m) grid cell
        gx, gy = int(cx / 0.0005), int(cy / 0.0005)
        is_dup = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for prev_g, prev_area in grid_buckets.get((gx + dx, gy + dy), ()):
                    if abs(prev_area - area_m2) / max(prev_area, area_m2) < 0.45:
                        inter = prev_g.intersection(geom).area
                        if inter / min(prev_g.area, geom.area) > 0.65:
                            is_dup = True
                            break
                if is_dup:
                    break
            if is_dup:
                break
        if is_dup:
            dup_geom_count += 1
            continue
        grid_buckets.setdefault((gx, gy), []).append((geom, geom.area))

        # Source extraction
        src_id = bid
        src_name = "overture"
        if sources:
            s0 = sources[0]
            ds = s0.get("dataset") or s0.get("provider") or "overture"
            src_name = f"overture:{ds}"
            if s0.get("record_id"):
                src_id = str(s0["record_id"])

        # Match OSM tagged building by record_id or spatial overlap
        osm_rec = None
        rid_clean = src_id.split("@")[0] if "@" in src_id else src_id
        if rid_clean in osm_by_id:
            osm_rec = osm_by_id[rid_clean]
        elif osm_tree is not None:
            for cand_idx in osm_tree.query(geom):
                cand = osm_feats[cand_idx]
                if cand["geom"].intersects(geom):
                    inter = cand["geom"].intersection(geom).area
                    if inter / min(cand["geom"].area, geom.area) > 0.50:
                        osm_rec = cand
                        break

        if osm_rec:
            osm_matched_count += 1
            matched_osm_ids.add(osm_rec["osm_id"])

        # Land use lookup
        lu_label = None
        if lu_tree is not None:
            for l_idx in lu_tree.query(geom.centroid):
                if lu_geoms[l_idx].contains(geom.centroid):
                    lu_label = lu_labels[l_idx]
                    break

        src_h = parse_float_m(ov_height)
        if src_h is None and osm_rec:
            src_h = osm_rec["height"]

        lvl = parse_int_levels(ov_floors)
        if lvl is None and osm_rec:
            lvl = osm_rec["levels"]

        btype, bsubtype = classify_building(
            subtype,
            bclass,
            osm_rec["building"] if osm_rec else None,
            osm_rec["amenity"] if osm_rec else None,
            lu_label,
            area_m2,
        )

        seed = abs(hash(bid)) % 100000
        h_m, final_lvl, h_method, h_conf, v_status = estimate_height(src_h, lvl, btype, bsubtype, area_m2, seed)
        def_roof, def_rmat, def_fmat = default_roof_and_facade(btype, bsubtype, area_m2, seed)

        roof_type = (osm_rec["roof_shape"] if osm_rec and osm_rec["roof_shape"] else def_roof)
        roof_mat = (osm_rec["roof_material"] if osm_rec and osm_rec["roof_material"] else def_rmat)
        facade_mat = (osm_rec["facade_material"] if osm_rec and osm_rec["facade_material"] else def_fmat)

        bname = None
        if names and isinstance(names, dict) and names.get("primary"):
            bname = names["primary"]
        elif osm_rec and osm_rec["name"]:
            bname = osm_rec["name"]

        roof_h = 1.6 if roof_type in ("domed", "hipped", "gabled") else 0.0
        is_est = v_status != "source_provided"
        conf_score = 0.95 if "OpenStreetMap" in src_name else 0.85

        records.append({
            "building_id": bid,
            "source_id": src_id,
            "source_name": src_name + ("+osm_tags" if osm_rec else ""),
            "wkb": to_wkb(geom),
            "centroid_latitude": round(cy, 7),
            "centroid_longitude": round(cx, 7),
            "utm_easting": round(ux, 2),
            "utm_northing": round(uy, 2),
            "area_m2": round(area_m2, 2),
            "building_type": btype,
            "building_subtype": bsubtype,
            "building_name": bname,
            "height_m": h_m,
            "levels": final_lvl,
            "building_levels": final_lvl,
            "roof_height_m": roof_h,
            "roof_type": roof_type,
            "roof_material": roof_mat,
            "facade_material": facade_mat,
            "source_height": src_h,
            "height_source": h_method,
            "height_method": h_method,
            "height_confidence": h_conf,
            "confidence": conf_score,
            "is_estimated": is_est,
            "data_timestamp": now_iso,
            "last_updated": now_iso,
            "verification_status": v_status,
            "name": bname,
            "has_parts": bool(has_parts),
        })

    # Add any OSM tagged buildings not matched to Overture
    osm_added = 0
    for osm_rec in osm_feats:
        if osm_rec["osm_id"] in matched_osm_ids:
            continue
        geom = osm_rec["geom"]
        if not boundary_geom.intersects(geom):
            continue
        cx, cy = geom.centroid.x, geom.centroid.y
        ux, uy = TO_UTM.transform(cx, cy)
        area_m2 = geom.area * (111320.0 * math.cos(math.radians(cy))) * 111320.0
        if area_m2 < 4.0:
            continue
        btype, bsubtype = classify_building(None, None, osm_rec["building"], osm_rec["amenity"], None, area_m2)
        seed = abs(hash(osm_rec["osm_id"])) % 100000
        h_m, final_lvl, h_method, h_conf, v_status = estimate_height(
            osm_rec["height"], osm_rec["levels"], btype, bsubtype, area_m2, seed
        )
        def_roof, def_rmat, def_fmat = default_roof_and_facade(btype, bsubtype, area_m2, seed)
        records.append({
            "building_id": f"osm_{osm_rec['osm_id']}",
            "source_id": osm_rec["osm_id"],
            "source_name": "osm_overpass",
            "wkb": to_wkb(geom),
            "centroid_latitude": round(cy, 7),
            "centroid_longitude": round(cx, 7),
            "utm_easting": round(ux, 2),
            "utm_northing": round(uy, 2),
            "area_m2": round(area_m2, 2),
            "building_type": btype,
            "building_subtype": bsubtype,
            "building_name": osm_rec["name"],
            "height_m": h_m,
            "levels": final_lvl,
            "building_levels": final_lvl,
            "roof_height_m": 1.6 if (osm_rec["roof_shape"] or def_roof) in ("domed", "hipped", "gabled") else 0.0,
            "roof_type": osm_rec["roof_shape"] or def_roof,
            "roof_material": osm_rec["roof_material"] or def_rmat,
            "facade_material": osm_rec["facade_material"] or def_fmat,
            "source_height": osm_rec["height"],
            "height_source": h_method,
            "height_method": h_method,
            "height_confidence": h_conf,
            "confidence": 0.95,
            "is_estimated": v_status != "source_provided",
            "data_timestamp": now_iso,
            "last_updated": now_iso,
            "verification_status": v_status,
            "name": osm_rec["name"],
            "has_parts": False,
        })
        osm_added += 1

    # Add standalone Microsoft ML buildings not overlapping existing records
    ms_added = 0
    if MS_BLDG_PARQUET.exists():
        ms_tbl = pq.read_table(MS_BLDG_PARQUET)
        ms_dict = ms_tbl.to_pydict()
        for idx_ms in range(len(ms_dict.get("wkb", []))):
            geom = from_wkb(ms_dict["wkb"][idx_ms])
            if geom.is_empty or not geom.is_valid:
                continue
            cx, cy = geom.centroid.x, geom.centroid.y
            gx, gy = int(cx / 0.0005), int(cy / 0.0005)
            overlaps = False
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for prev_g, _ in grid_buckets.get((gx + dx, gy + dy), ()):
                        if prev_g.intersects(geom) and prev_g.intersection(geom).area / min(prev_g.area, geom.area) > 0.35:
                            overlaps = True
                            break
                    if overlaps:
                        break
                if overlaps:
                    break
            if overlaps:
                continue
            area_m2 = geom.area * (111320.0 * math.cos(math.radians(cy))) * 111320.0
            if area_m2 < 4.0:
                continue
            ux, uy = TO_UTM.transform(cx, cy)
            ms_h = parse_float_m(ms_dict["height"][idx_ms]) if "height" in ms_dict else None
            btype, bsubtype = classify_building(None, None, None, None, None, area_m2)
            seed = idx_ms + 777
            h_m, final_lvl, h_method, h_conf, v_status = estimate_height(ms_h, None, btype, bsubtype, area_m2, seed)
            def_roof, def_rmat, def_fmat = default_roof_and_facade(btype, bsubtype, area_m2, seed)
            grid_buckets.setdefault((gx, gy), []).append((geom, geom.area))
            records.append({
                "building_id": f"ms_{ms_dict['quadkey'][idx_ms]}_{idx_ms}",
                "source_id": f"ms_{ms_dict['quadkey'][idx_ms]}_{idx_ms}",
                "source_name": "microsoft_ml_standalone",
                "wkb": to_wkb(geom),
                "centroid_latitude": round(cy, 7),
                "centroid_longitude": round(cx, 7),
                "utm_easting": round(ux, 2),
                "utm_northing": round(uy, 2),
                "area_m2": round(area_m2, 2),
                "building_type": btype,
                "building_subtype": bsubtype,
                "building_name": None,
                "height_m": h_m,
                "levels": final_lvl,
                "building_levels": final_lvl,
                "roof_height_m": 1.6 if def_roof in ("domed", "hipped", "gabled") else 0.0,
                "roof_type": def_roof,
                "roof_material": def_rmat,
                "facade_material": def_fmat,
                "source_height": ms_h,
                "height_source": h_method,
                "height_method": h_method,
                "height_confidence": h_conf,
                "confidence": float(ms_dict["confidence"][idx_ms] or 0.8),
                "is_estimated": v_status != "source_provided",
                "data_timestamp": now_iso,
                "last_updated": now_iso,
                "verification_status": v_status,
                "name": None,
                "has_parts": False,
            })
            ms_added += 1

    # Write consolidated GeoParquet
    table = pa.Table.from_pylist(records)
    pq.write_table(table, OUT_PARQUET, compression="zstd")

    # Preserve building parts separately
    if OVERTURE_PARTS.exists():
        con.execute(f"COPY (SELECT * FROM read_parquet('{str(OVERTURE_PARTS).replace(chr(92), '/')}')) TO '{str(OUT_PARTS).replace(chr(92), '/')}' (FORMAT PARQUET, COMPRESSION ZSTD)")

    # Summary stats
    by_source = Counter(r["source_name"] for r in records)
    by_type = Counter(r["building_type"] for r in records)
    by_status = Counter(r["verification_status"] for r in records)

    report = {
        "generated_at": now_iso,
        "elapsed_s": round(time.time() - t0, 2),
        "input_overture_count": len(rows),
        "input_osm_tagged_count": len(osm_feats),
        "osm_matched_to_overture": osm_matched_count,
        "osm_added_new": osm_added,
        "outside_provisional_nmc_boundary": outside_boundary,
        "invalid_repaired": invalid_repaired,
        "invalid_dropped": invalid_dropped,
        "duplicate_ids_removed": dup_id_count,
        "duplicate_geometries_removed": dup_geom_count,
        "final_consolidated_buildings": len(records),
        "by_source": dict(by_source),
        "by_building_type": dict(by_type),
        "by_verification_status": dict(by_status),
        "output_parquet": str(OUT_PARQUET.relative_to(ROOT)),
        "output_size_bytes": OUT_PARQUET.stat().st_size,
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
