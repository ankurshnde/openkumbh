"""
Phase 8: Automated QA & Validation Tests for Nashik 3D Digital Twin Pipeline.

Tests:
  1. Overture ZIP inspection report
  2. Consolidated building GeoParquet schema, bounds, validity, duplicate-free IDs, and height verification
  3. City-wide coverage grid & report
  4. 3D tile assets (manifest, Copernicus DEM heightmap, backbone, and streamed tile chunks)

Usage:
    python scripts/test_pipeline.py
"""
from __future__ import annotations

import json
import struct
from pathlib import Path

import pyarrow.parquet as pq
from shapely import from_wkb

ROOT = Path(__file__).resolve().parent.parent
REPORTS = ROOT / "geospatial-data" / "reports"
PROC_BLDG = ROOT / "geospatial-data" / "processed" / "buildings" / "nashik_buildings.parquet"
WORLD_CITY = ROOT / "public" / "assets" / "world" / "nashik_city"


def run_tests() -> None:
    # 1. Inspection report
    insp = json.loads((REPORTS / "overture_zip_inspection.json").read_text(encoding="utf-8"))
    assert insp["building_detail"]["total_buildings"] == 2584, "Unexpected Overture ZIP building count"
    assert insp["geographic_coverage"]["covers_entire_city"] is False

    # 2. Consolidated buildings Parquet
    tbl = pq.read_table(PROC_BLDG)
    required_cols = {
        "building_id", "source_id", "source_name", "wkb",
        "centroid_latitude", "centroid_longitude", "building_type",
        "building_subtype", "height_m", "building_levels", "roof_type",
        "roof_material", "facade_material", "source_height",
        "height_method", "height_confidence", "data_timestamp", "verification_status",
    }
    missing = required_cols - set(tbl.column_names)
    assert not missing, f"Missing schema columns: {missing}"

    n_rows = tbl.num_rows
    assert n_rows > 180_000, f"Expected >180k buildings inside 66.15 km Ring Road, got {n_rows}"

    # Verify Ring Road & Zone B/C boundary artifacts
    bdir = ROOT / "geospatial-data" / "processed" / "boundaries"
    for fname in (
        "nashik_outer_ring_road_alignment.geojson",
        "nashik_outer_ring_boundary.geojson",
        "nashik_outer_ring_boundary_metadata.json",
        "nashik_railway_station_to_trimbakeshwar_route.geojson",
        "nashik_trimbakeshwar_corridor_200m.geojson",
        "nashik_trimbakeshwar_corridor_metadata.json",
        "trimbakeshwar_study_boundary.geojson",
        "unified_3zone_boundary.geojson",
    ):
        assert (bdir / fname).exists(), f"Missing {fname}"
    assert (WORLD_CITY / "pilgrimage_locations.json").exists(), "Missing pilgrimage_locations.json"

    # Verify Phase 7 coverage artifacts
    for rname in (
        "building_coverage.geojson",
        "building_coverage_report.csv",
        "building_source_comparison.csv",
        "missing_building_areas.geojson",
        "data_quality_report.md",
    ):
        assert (REPORTS / rname).exists(), f"Missing {rname}"

    ids = tbl["building_id"].to_pylist()
    assert len(ids) == len(set(ids)), "Duplicate building_id found!"

    lats = tbl["centroid_latitude"].to_pylist()
    lons = tbl["centroid_longitude"].to_pylist()
    assert min(lats) >= 19.89 and max(lats) <= 20.11, "Latitudes out of Nashik-Trimbak range"
    assert min(lons) >= 73.49 and max(lons) <= 73.93, "Longitudes out of Nashik-Trimbak range"

    heights = tbl["height_m"].to_pylist()
    src_heights = tbl["source_height"].to_pylist()
    ver_statuses = tbl["verification_status"].to_pylist()
    for h, sh, vs in zip(heights[:5000], src_heights[:5000], ver_statuses[:5000]):
        assert 2.0 <= h <= 300.0, f"Invalid height_m: {h}"
        if vs == "source_provided":
            assert sh is not None
        else:
            assert sh is None, "Estimated height must not have source_height"

    # Sample geometry validity
    for wkb in tbl["wkb"].slice(0, 500).to_pylist():
        g = from_wkb(wkb)
        assert g.is_valid and not g.is_empty

    # 3. Coverage report & grid
    cov = json.loads((REPORTS / "city_coverage_report.json").read_text(encoding="utf-8"))
    assert cov["total_buildings"] == n_rows
    assert cov["grid_summary"]["total_nmc_tiles"] > 250
    assert (WORLD_CITY / "coverage_grid.json").exists()

    # 4. 3D City assets
    manifest = json.loads((WORLD_CITY / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["isStreamedCity"] is True
    assert manifest["counts"]["buildings"] == n_rows
    assert len(manifest["chunks"]) > 250

    hm_bytes = (WORLD_CITY / "heightmap.bin").read_bytes()
    expected_floats = manifest["heightmap"]["width"] * manifest["heightmap"]["height"]
    assert len(hm_bytes) == expected_floats * 4, "Heightmap byte size mismatch"
    sample_elev = struct.unpack("<f", hm_bytes[:4])[0]
    assert -100.0 < sample_elev < 1000.0

    bb = json.loads((WORLD_CITY / "backbone.json").read_text(encoding="utf-8"))
    assert len(bb["arterialRoads"]) > 1000
    assert len(bb["waterPolygons"]) + len(bb["waterways"]) > 50
    assert len(bb["landmarks"]) > 100

    # Sample a central tile (Panchavati tile_0_0 or nearby)
    sample_tile = next(c for c in manifest["chunks"] if c["counts"]["buildings"] > 100)
    tile_data = json.loads((ROOT / "public" / sample_tile["file"]).read_text(encoding="utf-8"))
    assert len(tile_data["buildings"]) == sample_tile["counts"]["buildings"]

    print(f"ALL QA TESTS PASSED: {n_rows:,} buildings, {len(manifest['chunks'])} 3D tiles, {len(bb['arterialRoads'])} arterial roads, {len(bb['landmarks'])} landmarks.")


if __name__ == "__main__":
    run_tests()
