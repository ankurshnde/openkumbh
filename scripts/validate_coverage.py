"""
City-Wide Coverage Validation & Spatial Grid Report for Nashik Digital Twin.

Divides the provisional NMC boundary into 1 km x 1 km UTM Zone 43N grid cells and reports:
  - Total building count & count by source
  - Municipal area processed (km2) & building density per km2
  - Known vs levels-estimated vs heuristic height breakdown
  - Sparse / missing geographic regions inside NMC
  - Tile-level manifest + coverage_grid.json for frontend visualization

Usage:
    python scripts/validate_coverage.py
"""
from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import pyarrow.parquet as pq
from pyproj import Transformer
from shapely.geometry import box, shape
from shapely.ops import transform as shp_transform

ROOT = Path(__file__).resolve().parent.parent
PROC = ROOT / "geospatial-data" / "processed"
REPORTS = ROOT / "geospatial-data" / "reports"
WORLD_CITY = ROOT / "public" / "assets" / "world" / "nashik_city"

BOUNDARY_PATH = PROC / "boundaries" / "nmc_boundary.geojson"
BUILDINGS_PATH = PROC / "buildings" / "nashik_buildings.parquet"
PIPE_REPORT_PATH = REPORTS / "building_pipeline_report.json"

OUT_JSON = REPORTS / "city_coverage_report.json"
OUT_MD = REPORTS / "city_coverage_report.md"
OUT_GRID_JSON = WORLD_CITY / "coverage_grid.json"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
TO_WGS = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)

# Origin: Ramkund / Panchavati
ORIGIN_E, ORIGIN_N = TO_UTM.transform(73.7935, 20.0072)
TILE_SIZE_M = 1000.0


def main() -> None:
    REPORTS.mkdir(parents=True, exist_ok=True)
    WORLD_CITY.mkdir(parents=True, exist_ok=True)

    b_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    boundary_wgs = shape(b_fc["features"][0]["geometry"])
    boundary_utm = shp_transform(TO_UTM.transform, boundary_wgs)
    nmc_area_km2 = boundary_utm.area / 1e6

    min_e, min_n, max_e, max_n = boundary_utm.bounds
    # Snap to 1 km grid around origin
    gx0 = int((min_e - ORIGIN_E) // TILE_SIZE_M)
    gx1 = int((max_e - ORIGIN_E) // TILE_SIZE_M)
    gz0 = int((ORIGIN_N - max_n) // TILE_SIZE_M)
    gz1 = int((ORIGIN_N - min_n) // TILE_SIZE_M)

    table = pq.read_table(
        BUILDINGS_PATH,
        columns=[
            "building_id",
            "source_name",
            "utm_easting",
            "utm_northing",
            "verification_status",
            "building_type",
        ],
    )
    e_col = table["utm_easting"].to_pylist()
    n_col = table["utm_northing"].to_pylist()
    src_col = table["source_name"].to_pylist()
    ver_col = table["verification_status"].to_pylist()
    type_col = table["building_type"].to_pylist()

    tile_stats: dict[tuple[int, int], dict] = {}
    for e, n, src, ver, btype in zip(e_col, n_col, src_col, ver_col, type_col):
        tx = int((e - ORIGIN_E) // TILE_SIZE_M)
        tz = int((ORIGIN_N - n) // TILE_SIZE_M)
        st = tile_stats.get((tx, tz))
        if st is None:
            st = {
                "count": 0,
                "sources": Counter(),
                "verifications": Counter(),
                "types": Counter(),
            }
            tile_stats[(tx, tz)] = st
        st["count"] += 1
        st["sources"][src] += 1
        st["verifications"][ver] += 1
        st["types"][btype] += 1

    now_iso = datetime.now(timezone.utc).isoformat()
    tiles = []
    status_counts = Counter()
    sparse_tiles = []
    missing_tiles = []

    for tx in range(gx0, gx1 + 1):
        for tz in range(gz0, gz1 + 1):
            x0 = tx * TILE_SIZE_M
            x1 = x0 + TILE_SIZE_M
            z0 = tz * TILE_SIZE_M
            z1 = z0 + TILE_SIZE_M
            e0 = ORIGIN_E + x0
            e1 = ORIGIN_E + x1
            n1 = ORIGIN_N - z0
            n0 = ORIGIN_N - z1
            cell_utm = box(e0, n0, e1, n1)
            inter_area = boundary_utm.intersection(cell_utm).area
            if inter_area < 50_000:  # < 5% of 1 km2
                continue

            w0, s0 = TO_WGS.transform(e0, n0)
            w1, s1 = TO_WGS.transform(e1, n1)
            st = tile_stats.get((tx, tz))
            cnt = st["count"] if st else 0
            eff_km2 = inter_area / 1e6
            density = cnt / max(eff_km2, 0.05)

            if cnt == 0:
                cov = "missing"
                missing_tiles.append(f"tile_{tx}_{tz}")
            elif density < 40:
                cov = "sparse"
                sparse_tiles.append(f"tile_{tx}_{tz}")
            elif density < 350:
                cov = "moderate"
            else:
                cov = "dense"
            status_counts[cov] += 1

            tiles.append({
                "tile_id": f"tile_{tx}_{tz}",
                "tx": tx,
                "tz": tz,
                "local_bounds_m": {"minX": x0, "maxX": x1, "minZ": z0, "maxZ": z1},
                "bbox_wgs84": [round(w0, 5), round(s0, 5), round(w1, 5), round(s1, 5)],
                "nmc_overlap_km2": round(eff_km2, 3),
                "building_count": cnt,
                "density_per_km2": round(density, 1),
                "coverage_status": cov,
                "sources": dict(st["sources"]) if st else {},
                "known_height_count": st["verifications"].get("source_provided", 0) if st else 0,
                "levels_estimated_count": st["verifications"].get("estimated_from_levels", 0) if st else 0,
                "heuristic_height_count": st["verifications"].get("estimated_heuristic", 0) if st else 0,
                "processing_status": "processed",
                "timestamp": now_iso,
            })

    total_b = len(e_col)
    pipe_rep = json.loads(PIPE_REPORT_PATH.read_text(encoding="utf-8")) if PIPE_REPORT_PATH.exists() else {}
    global_ver = Counter(ver_col)
    global_src = Counter(src_col)

    report = {
        "generated_at": now_iso,
        "boundary_status": "provisional (OSM Nashik Subdistrict clipped to urban bbox)",
        "nmc_area_km2": round(nmc_area_km2, 2),
        "total_buildings": total_b,
        "avg_density_per_km2": round(total_b / max(nmc_area_km2, 1.0), 1),
        "by_source": dict(global_src),
        "height_verification": {
            "source_provided": global_ver.get("source_provided", 0),
            "estimated_from_levels": global_ver.get("estimated_from_levels", 0),
            "estimated_heuristic": global_ver.get("estimated_heuristic", 0),
        },
        "geometry_qa": {
            "invalid_repaired": pipe_rep.get("invalid_repaired", 0),
            "invalid_dropped": pipe_rep.get("invalid_dropped", 0),
            "duplicate_ids_removed": pipe_rep.get("duplicate_ids_removed", 0),
            "duplicate_geometries_removed": pipe_rep.get("duplicate_geometries_removed", 0),
        },
        "grid_summary": {
            "tile_size_m": TILE_SIZE_M,
            "total_nmc_tiles": len(tiles),
            "coverage_status_counts": dict(status_counts),
            "missing_tile_ids": missing_tiles,
            "sparse_tile_ids": sparse_tiles,
        },
        "tiles": tiles,
    }

    OUT_JSON.write_text(json.dumps(report, indent=2), encoding="utf-8")
    OUT_GRID_JSON.write_text(json.dumps({
        "generated_at": now_iso,
        "nmc_area_km2": report["nmc_area_km2"],
        "total_buildings": total_b,
        "tile_size_m": TILE_SIZE_M,
        "tiles": [
            {
                "tile_id": t["tile_id"],
                "local_bounds_m": t["local_bounds_m"],
                "building_count": t["building_count"],
                "density_per_km2": t["density_per_km2"],
                "coverage_status": t["coverage_status"],
            }
            for t in tiles
        ],
    }), encoding="utf-8")

    md = [
        "# Nashik City-Wide Building Coverage Validation Report",
        "",
        f"- **Generated:** {now_iso}",
        f"- **Boundary:** {report['boundary_status']}",
        f"- **Municipal Area Processed:** `{report['nmc_area_km2']} km²`",
        f"- **Total Consolidated Buildings:** `{total_b:,}`",
        f"- **Average Building Density:** `{report['avg_density_per_km2']} buildings/km²`",
        "",
        "## Height Verification Breakdown",
        f"- **Source-provided (`high` confidence):** `{report['height_verification']['source_provided']:,}`",
        f"- **Estimated from floor count (`medium` confidence):** `{report['height_verification']['estimated_from_levels']:,}`",
        f"- **Estimated via type/footprint heuristic (`low` confidence):** `{report['height_verification']['estimated_heuristic']:,}`",
        "",
        "## Spatial Grid Summary (1 km × 1 km UTM 43N Tiles)",
        f"- **Total NMC Tiles:** `{len(tiles)}`",
        f"- **Dense (>=350/km²):** `{status_counts['dense']}`",
        f"- **Moderate (40–349/km²):** `{status_counts['moderate']}`",
        f"- **Sparse (<40/km²):** `{status_counts['sparse']}` (rural/hill fringes inside bbox)",
        f"- **Missing (0 buildings):** `{status_counts['missing']}`",
    ]
    OUT_MD.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"Coverage validation complete: {total_b:,} buildings across {len(tiles)} tiles ({nmc_area_km2:.2f} km2)")


if __name__ == "__main__":
    main()
