# OpenKumbh — Phase 1 Project Audit (`docs/project_audit.md`)

## 1. Existing Project Architecture
- **Workspace:** `C:\Users\INTEL\Downloads\openkumbh-main\openkumbh-main`
- **Frontend Stack:** TypeScript (`^5.7.2`), Vite (`^6.0.3`), Three.js (`^0.170.0`), Rapier3D (`@dimforge/rapier3d-compat ^0.14.0`). No separate backend server; static assets and chunked JSON/binary files are served from `public/assets/world/`.
- **Entry Point:** `index.html` → `src/main.ts` → instantiates `MapExplorer` (`src/game/mapExplorer.ts`) and `MapHud` (`src/ui/mapHud.ts`).
- **Coordinate System:** Exact Transverse Mercator `WGS84 (EPSG:4326) ↔ UTM Zone 43N (EPSG:32643)` centered on Panchavati/Ramkund (`73.7935°E, 20.0072°N` → `E 373,792.34 m, N 2,212,732.741 m`), verified to `0.000045 m` max round-trip error (`public/assets/world/alignment_report.json`).

## 2. Existing Components & Features
- **3D Engine (`src/world/geoWorld.ts`):** Chunked Copernicus GLO-30 DEM terrain meshes, extruded/instanced buildings, road ribbons with bridge/tunnel layer elevation + instanced piers, waterways, railways, landmarks, UTM 43N grid, `Proposed 2027` separate reference layer, and streamed `nashik_city` `1 km × 1 km` tiles with click-to-inspect Building Inspector.
- **Navigation & Modes (`src/game/mapExplorer.ts`):** Top-Down Inspection (pan/rotate/tilt/zoom + live UTM 43N / WGS84 / DEM cursor readout), 3rd-Person Walking Mode (Rapier capsule collision), and Citilinc Bus Mode (`src/world/citilincBus.ts`, Dijkstra shortest-path routes `C1`, `C2`, `C3` in overview).
- **UI (`src/ui/mapHud.ts`, `src/ui/mapStyle.css`):** Dataset switcher (`Nashik City 3D`, `Panchavati 1:1`, `Trimbak Overview`), `WORLD_SCALE` selector (`1:10` to `1:1`), layer visibility toggles, landmark jump dropdown, Verify Alignment modal, and Building Inspector panel.
- **Legacy/Gameplay Modules (`src/game/engine.ts`, `src/sim/`, `src/ui/phone.ts`, `src/ui/hud.ts`):** Preserved untouched for future Kumbh simulation integration.

## 3. Existing Datasets
- **Provided Overture Maps ZIP (`geospatial-data/raw/overture/overture-2026-12-16.0-73.787,20.003,73.800,20.011.zip`):** `1.121 km²` Panchavati/Ramkund core (`2,584` buildings, `438` segments, `765` places, `74` land, `47` infrastructure, `29` land_use, `13` water, `6` land_cover, `3` divisions; `0` heights, `10` `num_floors`).
- **Pre-existing OpenKumbh World Assets (`public/assets/world/`):**
  - `district_panchavati` (`1.1 × 1.1 km`, `418` buildings, `254` roads, `19` bridges, `3` tunnels)
  - `overview` (`43.1 × 21.5 km`, `2,274` sampled building blocks, `1,729` roads, `270` bridges)
- **Local City-Wide Pipeline Cache (`geospatial-data/` & `public/assets/world/nashik_city/`):**
  - Provisional NMC-clipped Overture `2026-12-16.0` + OSM + Copernicus GLO-30 DEM (`226,848` buildings across `565.98 km²`, `628` 3D tiles).

## 4. Missing Components (for 66.15 km Outer Ring Road Digital Twin)
1. **66.15 km Nashik Outer Ring Road Boundary (`nashik_outer_ring_road_alignment.geojson`, `nashik_outer_ring_boundary.geojson`, `nashik_outer_ring_boundary_metadata.json`):** MSIDC/NMRDA does not publish an open GeoJSON/KML download; requires official alignment verification and documented gap/closure handling.
2. **GOBS (`gobs.org.in`):** Non-commercial dataset requiring manual form submission and approval (`gobs.aeee.in`).
3. **Standalone Google Open Buildings / Microsoft ML Footprints Audit:** Currently consumed via Overture's fused release (`145,016` Google + `32,279` Microsoft); direct Google Open Buildings S2 cells & Microsoft India quadkeys should be cross-checked against the 66.15 km ring-road polygon.
4. **Phase 7–10 Deliverables:** Formal `building_coverage.geojson`, `building_coverage_report.csv`, `building_source_comparison.csv`, `missing_building_areas.geojson`, `data_quality_report.md`, and final `docs/` validation/performance/licence reports.

## 5. Files to Modify vs. Keep Unchanged
- **Modify/Extend:** `scripts/` (new modular phase scripts for ring road verification, source cross-check, coverage CSV/GeoJSON outputs, and ring-road-clipped 3D tiles), `src/world/geoWorld.ts`, `src/game/mapExplorer.ts`, `src/ui/mapHud.ts`, `docs/`.
- **Keep Unchanged:** `src/game/engine.ts`, `src/sim/*`, `src/ui/phone.ts`, `src/ui/hud.ts`, `public/assets/world/district_panchavati/*`, `public/assets/world/overview/*`, and raw source files in `geospatial-data/raw/`.
