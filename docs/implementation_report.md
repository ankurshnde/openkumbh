# OpenKumbh — Nashik 3D Digital Twin Implementation Report

## 1. Overview
OpenKumbh has been extended locally on Windows (`C:\Users\INTEL\Downloads\openkumbh-main\openkumbh-main`) into a city-scale **3D Digital Twin of Nashik** enclosed by the **66.15 km Nashik Outer Ring Road** (`258.90 km²` provisional corridor polygon), while preserving all existing `Panchavati 1:1`, `Trimbak Overview`, Walk, and Citilinc Bus features.

## 2. Pipeline Architecture (`scripts/`)
- `scripts/inspect_data.py`: Audits the provided Overture `2026-12-16.0` ZIP (`2,584` buildings in `1.121 km²`).
- `scripts/build_ring_road_boundary.py`: Constructs and validates the provisional 66.15 km Nashik Outer Ring Road alignment and closed polygon from MSIDC/NMRDA affected-village nodes.
- `scripts/download_data.py` & `scripts/download_microsoft_buildings.py`: Resumable local downloaders for Overture `2026-12-16.0`, OSM Overpass (`11,368` tagged buildings, `484` landmarks), Copernicus GLO-30 DEM (`N19_00_E073_00`, `N20_00_E073_00`), and Microsoft Global ML Building Footprints (`112,720` footprints across quadkeys `123301020`–`123301023`).
- `scripts/process_buildings.py`: Validates, clips to `nashik_outer_ring_boundary.geojson`, deduplicates across Overture + OSM + standalone Microsoft ML footprints, and enriches heights/levels/roof/facade attributes into `geospatial-data/processed/buildings/nashik_buildings.parquet` (**190,767** buildings).
- `scripts/generate_coverage_report.py`: Produces `building_coverage.geojson`, `building_coverage_report.csv`, `building_source_comparison.csv`, `missing_building_areas.geojson`, `data_quality_report.md`, and `coverage_grid.json`.
- `scripts/generate_3d.py`: Generates Copernicus DEM `heightmap.bin`, `backbone.json`, and `1 km × 1 km` streamable 3D tiles under `public/assets/world/nashik_city/`.
- `scripts/test_pipeline.py`: Automated QA suite verifying schema, geometry validity, bounds, height provenance, coverage reports, and 3D tile integrity.

## 3. Viewer Integration (`src/`)
- `GeoWorld` (`src/world/geoWorld.ts`): Added `nashik_city` streamed tile engine, type-differentiated LOD1/LOD2 building materials, LOD3 landmark structures (Kalaram Mandir, Ramkund Ghat steps), Parks & Green Spaces layer, City Coverage Grid overlay, and `pickBuildingAt()` raycast inspection.
- `MapExplorer` & `MapHud` (`src/game/mapExplorer.ts`, `src/ui/mapHud.ts`): Added `Nashik City 3D` mode, neighborhood jump targets, Building Inspector panel (showing height, floors, source, and estimated/measured status), Reset Camera, and Fullscreen toggle.
