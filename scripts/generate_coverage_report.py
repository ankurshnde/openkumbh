"""
Phase 7: City-Wide Data Coverage Analysis for the 66.15 km Nashik Outer Ring Road Study Area.

Generates:
  - geospatial-data/reports/building_coverage.geojson
  - geospatial-data/reports/building_coverage_report.csv
  - geospatial-data/reports/building_source_comparison.csv
  - geospatial-data/reports/missing_building_areas.geojson
  - geospatial-data/reports/data_quality_report.md
  - geospatial-data/reports/city_coverage_report.json (summary for QA)
  - public/assets/world/nashik_city/coverage_grid.json (for 3D viewer)

Usage:
    python scripts/generate_coverage_report.py
"""
from __future__ import annotations

import csv
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import from_wkb
from shapely.geometry import box, mapping, shape
from shapely.ops import transform as shp_transform

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "geospatial-data" / "raw"
PROC = ROOT / "geospatial-data" / "processed"
REPORTS = ROOT / "geospatial-data" / "reports"
WORLD_CITY = ROOT / "public" / "assets" / "world" / "nashik_city"

BOUNDARY_PATH = PROC / "boundaries" / "unified_3zone_boundary.geojson"
BUILDINGS_PATH = PROC / "buildings" / "nashik_buildings.parquet"
PIPE_REPORT_PATH = REPORTS / "building_pipeline_report.json"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
TO_WGS = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
ORIGIN_E, ORIGIN_N = TO_UTM.transform(73.7935, 20.0072)
TILE_SIZE_M = 1000.0


def main() -> None:
    REPORTS.mkdir(parents=True, exist_ok=True)
    WORLD_CITY.mkdir(parents=True, exist_ok=True)

    b_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    boundary_wgs = shape(b_fc["features"][0]["geometry"])
    boundary_utm = shp_transform(TO_UTM.transform, boundary_wgs)
    study_area_km2 = boundary_utm.area / 1e6

    min_e, min_n, max_e, max_n = boundary_utm.bounds
    gx0 = int((min_e - ORIGIN_E) // TILE_SIZE_M)
    gx1 = int((max_e - ORIGIN_E) // TILE_SIZE_M)
    gz0 = int((ORIGIN_N - max_n) // TILE_SIZE_M)
    gz1 = int((ORIGIN_N - min_n) // TILE_SIZE_M)

    tbl = pq.read_table(
        BUILDINGS_PATH,
        columns=[
            "building_id", "source_name", "utm_easting", "utm_northing",
            "levels", "height_source", "height_confidence", "is_estimated", "verification_status",
        ],
    )
    d = tbl.to_pydict()
    n_total = len(d["building_id"])

    # Road & water counts per tile
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    road_tiles = Counter()
    for (wkb,) in con.execute(f"SELECT ST_AsWKB(geometry) FROM read_parquet('{str(RAW / 'overture' / 'overture_segments.parquet').replace(chr(92), '/')}')").fetchall():
        g = from_wkb(bytes(wkb))
        if boundary_wgs.intersects(g):
            c = g.centroid
            e, n = TO_UTM.transform(c.x, c.y)
            road_tiles[(int((e - ORIGIN_E) // TILE_SIZE_M), int((ORIGIN_N - n) // TILE_SIZE_M))] += 1

    water_tiles = Counter()
    for (wkb,) in con.execute(f"SELECT ST_AsWKB(geometry) FROM read_parquet('{str(RAW / 'overture' / 'overture_water.parquet').replace(chr(92), '/')}')").fetchall():
        g = from_wkb(bytes(wkb))
        if boundary_wgs.intersects(g):
            c = g.centroid
            e, n = TO_UTM.transform(c.x, c.y)
            water_tiles[(int((e - ORIGIN_E) // TILE_SIZE_M), int((ORIGIN_N - n) // TILE_SIZE_M))] += 1

    tile_stats: dict[tuple[int, int], dict] = {}
    for i in range(n_total):
        tx = int((d["utm_easting"][i] - ORIGIN_E) // TILE_SIZE_M)
        tz = int((ORIGIN_N - d["utm_northing"][i]) // TILE_SIZE_M)
        st = tile_stats.get((tx, tz))
        if st is None:
            st = {"count": 0, "sources": Counter(), "known_h": 0, "known_lvl": 0, "est_h": 0}
            tile_stats[(tx, tz)] = st
        st["count"] += 1
        st["sources"][d["source_name"][i]] += 1
        if not d["is_estimated"][i]:
            st["known_h"] += 1
        else:
            st["est_h"] += 1
        if d["levels"][i] is not None and d["verification_status"][i] in ("source_provided", "estimated_from_levels"):
            st["known_lvl"] += 1

    now_iso = datetime.now(timezone.utc).isoformat()
    cov_features = []
    missing_features = []
    csv_rows = []
    viewer_tiles = []
    status_counts = Counter()

    for tx in range(gx0, gx1 + 1):
        for tz in range(gz0, gz1 + 1):
            x0, x1 = tx * TILE_SIZE_M, (tx + 1) * TILE_SIZE_M
            z0, z1 = tz * TILE_SIZE_M, (tz + 1) * TILE_SIZE_M
            e0, e1 = ORIGIN_E + x0, ORIGIN_E + x1
            n1, n0 = ORIGIN_N - z0, ORIGIN_N - z1
            cell_utm = box(e0, n0, e1, n1)
            inter_area = boundary_utm.intersection(cell_utm).area
            if inter_area < 50_000:
                continue

            w0, s0 = TO_WGS.transform(e0, n0)
            w1, s1 = TO_WGS.transform(e1, n1)
            cell_wgs = box(w0, s0, w1, s1)
            st = tile_stats.get((tx, tz))
            cnt = st["count"] if st else 0
            eff_km2 = inter_area / 1e6
            density = cnt / max(eff_km2, 0.05)

            if cnt == 0:
                cov = "missing"
            elif density < 40:
                cov = "sparse"
            elif density < 350:
                cov = "moderate"
            else:
                cov = "dense"
            status_counts[cov] += 1

            tid = f"tile_{tx}_{tz}"
            rcnt = road_tiles.get((tx, tz), 0)
            wcnt = water_tiles.get((tx, tz), 0)
            known_h = st["known_h"] if st else 0
            known_lvl = st["known_lvl"] if st else 0
            est_h = st["est_h"] if st else 0
            top_src = st["sources"].most_common(1)[0][0] if st and st["sources"] else "none"

            props = {
                "tile_id": tid,
                "study_area_km2": round(eff_km2, 3),
                "building_count": cnt,
                "density_per_km2": round(density, 1),
                "coverage_status": cov,
                "known_height_count": known_h,
                "known_levels_count": known_lvl,
                "estimated_height_count": est_h,
                "road_segments": rcnt,
                "water_features": wcnt,
                "primary_source": top_src,
            }
            feat = {"type": "Feature", "properties": props, "geometry": mapping(cell_wgs)}
            cov_features.append(feat)
            if cov in ("missing", "sparse"):
                missing_features.append(feat)

            csv_rows.append(props)
            viewer_tiles.append({
                "tile_id": tid,
                "local_bounds_m": {"minX": x0, "maxX": x1, "minZ": z0, "maxZ": z1},
                "building_count": cnt,
                "density_per_km2": round(density, 1),
                "coverage_status": cov,
            })

    (REPORTS / "building_coverage.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": cov_features}), encoding="utf-8"
    )
    (REPORTS / "missing_building_areas.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": missing_features}), encoding="utf-8"
    )

    with open(REPORTS / "building_coverage_report.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(csv_rows[0].keys()))
        writer.writeheader()
        writer.writerows(csv_rows)

    src_counts = Counter(d["source_name"])
    with open(REPORTS / "building_source_comparison.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["source_name", "building_count", "share_pct"])
        for sname, scnt in src_counts.most_common():
            writer.writerow([sname, scnt, round(100.0 * scnt / max(n_total, 1), 2)])

    pipe_rep = json.loads(PIPE_REPORT_PATH.read_text(encoding="utf-8")) if PIPE_REPORT_PATH.exists() else {}
    ver_counts = Counter(d["verification_status"])

    (REPORTS / "city_coverage_report.json").write_text(
        json.dumps({
            "generated_at": now_iso,
            "boundary_status": "provisional 66.15 km Nashik Outer Ring Road polygon",
            "nmc_area_km2": round(study_area_km2, 2),
            "total_buildings": n_total,
            "avg_density_per_km2": round(n_total / max(study_area_km2, 1.0), 1),
            "by_source": dict(src_counts),
            "height_verification": dict(ver_counts),
            "geometry_qa": {
                "invalid_repaired": pipe_rep.get("invalid_repaired", 0),
                "invalid_dropped": pipe_rep.get("invalid_dropped", 0),
                "duplicate_ids_removed": pipe_rep.get("duplicate_ids_removed", 0),
                "duplicate_geometries_removed": pipe_rep.get("duplicate_geometries_removed", 0),
            },
            "grid_summary": {
                "tile_size_m": TILE_SIZE_M,
                "total_nmc_tiles": len(csv_rows),
                "coverage_status_counts": dict(status_counts),
            },
        }, indent=2),
        encoding="utf-8",
    )

    (WORLD_CITY / "coverage_grid.json").write_text(
        json.dumps({
            "generated_at": now_iso,
            "nmc_area_km2": round(study_area_km2, 2),
            "total_buildings": n_total,
            "tile_size_m": TILE_SIZE_M,
            "tiles": viewer_tiles,
        }),
        encoding="utf-8",
    )

    md = [
        "# Nashik Outer Ring Road (66.15 km) — Data Quality & Coverage Report",
        "",
        f"- **Generated:** {now_iso}",
        f"- **Enclosed Study Area:** `{study_area_km2:.2f} km²` (provisional 66.15 km Ring Road polygon)",
        f"- **Total Consolidated Buildings:** `{n_total:,}` (`{n_total / max(study_area_km2, 1):.1f} buildings/km²`)",
        f"- **Duplicate Geometries Removed:** `{pipe_rep.get('duplicate_geometries_removed', 0):,}`",
        "",
        "## Source Contributions",
    ]
    for sname, scnt in src_counts.most_common():
        md.append(f"- **{sname}:** `{scnt:,}` ({100.0 * scnt / max(n_total, 1):.2f}%)")
    md.extend([
        "",
        "## Height & Floor Provenance",
        f"- **Verified / Source-provided:** `{ver_counts.get('source_provided', 0):,}`",
        f"- **Estimated from floor count (`levels`):** `{ver_counts.get('estimated_from_levels', 0):,}`",
        f"- **Estimated via heuristic (`type_area_heuristic`):** `{ver_counts.get('estimated_heuristic', 0):,}`",
        "",
        "## Spatial Grid Summary (1 km × 1 km UTM 43N Tiles)",
        f"- **Total Tiles Intersecting Study Area:** `{len(csv_rows)}`",
        f"- **Dense (>=350/km²):** `{status_counts['dense']}`",
        f"- **Moderate (40–349/km²):** `{status_counts['moderate']}`",
        f"- **Sparse (<40/km²):** `{status_counts['sparse']}`",
        f"- **Missing (0 buildings):** `{status_counts['missing']}`",
    ])
    (REPORTS / "data_quality_report.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"Generated all Phase 7 coverage reports ({n_total:,} buildings across {len(csv_rows)} tiles, {study_area_km2:.2f} km2)")


if __name__ == "__main__":
    main()
