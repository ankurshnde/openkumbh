# Performance & Scalability Report

## 1. Large-Scale Data Management
- **Consolidated GeoParquet (`nashik_buildings.parquet`):** `23.8 MB` (ZSTD compressed) for `190,767` buildings.
- **Spatial Partitioning:** Divided into `1 km × 1 km` UTM Zone 43N tiles (`public/assets/world/nashik_city/chunks/tile_*.json`).
- **View-Dependent Streaming (`GeoWorld.updateStreaming`):**
  - Loads only tiles within `2,600 m` of the active camera target / walker (max `4` concurrent fetches).
  - Unloads and disposes Three.js geometries beyond `4,000 m`.
  - Terrain grid capped to `8 × 6` (`48` meshes) over the `321 × 241` Copernicus GLO-30 DEM heightmap (`309 KB` binary).
  - Per-type merged `BufferGeometry` buckets reduce draw calls per tile to ~`6–12` meshes instead of one mesh per building.

## 2. Build & QA Verification
- `python scripts/test_pipeline.py` validates schema, bounds, geometry validity, height provenance, coverage reports, and 3D tile integrity.
- `npm run build` (`tsc --noEmit && vite build`) verifies zero TypeScript errors and bundles production assets cleanly.
