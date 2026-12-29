# Geographical Validation Report

## 1. Study Area Boundary (66.15 km Nashik Outer Ring Road)
- **Alignment & Boundary Files:** `geospatial-data/processed/boundaries/nashik_outer_ring_road_alignment.geojson`, `nashik_outer_ring_boundary.geojson`, `nashik_outer_ring_boundary_metadata.json`.
- **Source & Status:** Provisional corridor constructed from official MSIDC / NMRDA affected-village nodes (Vilholi, Ambe Bahula, Belgaon Dhaga, Govardhan, Gangapur, Mhasrul, Adgaon, Vinchur Gawali, Eklahare, Jakhori, Palse, Chehedi). Official vector KML/GeoJSON is not publicly published by MSIDC/NMRDA.
- **Calculated vs. Reported Length:** `61.15 km` (calculated closed polygon perimeter in `EPSG:32643`) vs. `66.15 km` (reported alignment length, `-5.00 km` difference due to highway interchange curves not modeled in village-centroid chords).
- **Enclosed Area & Closure:** `258.90 km²`, `is_closed_ring = true`, `is_valid_polygon = true`.

## 2. Coordinate Reference System & Alignment
- **Source CRS:** `EPSG:4326` (WGS84)
- **Projected CRS:** `EPSG:32643` (WGS84 / UTM Zone 43N)
- **Local Origin (Ramkund / Panchavati):** `73.7935°E, 20.0072°N` (`E 373,792.34 m, N 2,212,732.741 m`), max round-trip error `0.000045 m`.

## 3. Building & Coverage Validation
- **Total Consolidated Buildings:** `190,767` inside `258.90 km²` (`285` `1 km × 1 km` tiles).
- **Invalid / Degenerate Geometries Dropped:** `9` (`< 4 m²` or invalid).
- **Height Provenance:** `36` source-provided (`is_estimated = false`), `9,746` derived from floor counts (`is_estimated = true`), `180,985` estimated via type/area heuristic (`is_estimated = true`, `source_height = null`).
