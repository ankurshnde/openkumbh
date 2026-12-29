# OpenKumbh — Nashik 3D Digital Twin Progress & Execution Guide

## Completed Phases
- **Phase 1 (Repository Inspection):** Inspected existing Three.js + TypeScript + Vite + Rapier3D architecture (`MapExplorer`, `GeoWorld`, `MapHud`, `projection.ts`).
- **Phase 2 (Overture ZIP Inspection):** Analyzed `overture-2026-12-16.0-73.787,20.003,73.800,20.011.zip` (`2,584` buildings over `1.121 km²` in Panchavati/Ramkund). Report saved to `geospatial-data/reports/overture_zip_inspection.md`.
- **Phase 3 (Data Collection):** Downloaded city-wide Overture `2026-12-16.0` layers, OSM tagged buildings (`11,368`) & landmarks (`484`), provisional NMC boundary, and Copernicus GLO-30 DEM tiles.
- **Phase 4 & 5 (Building Pipeline & Enrichment):** Consolidated **226,848** validated buildings in `geospatial-data/processed/buildings/nashik_buildings.parquet` (fusing Google Open Buildings, Microsoft ML Buildings, and OpenStreetMap), clipped to the provisional NMC boundary, with transparent height/floor estimation and provenance.
- **Phase 6 (3D City Generation & Coverage Validation):** Generated `628` streamable `1 km × 1 km` 3D tiles (`public/assets/world/nashik_city/`), Copernicus GLO-30 DEM heightmap (`321×241`, `533.5m–966.38m ASL`), city-wide arterial/bridge/Godavari backbone, LOD3 landmarks, and `city_coverage_report.md` (`565.98 km²`, `609` NMC tiles).
- **Phase 7 & 8 (Frontend Integration & QA):** Added `Nashik City 3D` mode with view-dependent tile streaming, type-differentiated LOD1/LOD2 buildings, LOD3 landmarks, Green Spaces & Coverage Grid layers, and click-to-inspect Building Inspector panel.

## Local Execution Instructions (PowerShell)
```powershell
cd C:\Users\INTEL\Downloads\openkumbh-main\openkumbh-main

# 1. Run QA tests on the geospatial & 3D pipeline
python scripts/test_pipeline.py

# 2. Build & type-check the frontend
npm run build

# 3. Start the local dev server
npm run dev
```
Open `http://127.0.0.1:5173/` in your browser.
