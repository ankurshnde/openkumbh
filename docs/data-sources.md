# Data Sources, Provenance & Licensing Register

All datasets used in the OpenKumbh Nashik 3D Digital Twin are stored locally in `geospatial-data/` and tracked in `geospatial-data/raw/download_manifest.json`.

| Dataset | Provider | Version | License | Attribution / Terms |
|---|---|---|---|---|
| **Overture Maps** (`buildings`, `building_part`, `segment`, `water`, `land_use`, `land_cover`, `infrastructure`, `place`) | Overture Maps Foundation | `2026-12-16.0` | CDLA-Permissive-2.0 / ODbL-1.0 (per underlying source) | Overture Maps Foundation (`https://overturemaps.org/`). Underlying building sources in Nashik include Google Open Buildings (`145,016`), Microsoft ML Buildings (`32,279`), and OpenStreetMap (`49,553`). |
| **OpenStreetMap** (`osm_tagged_buildings`, `osm_landmarks`, `osm_nashik_subdistrict`) | OpenStreetMap contributors | `2026-12-28` | **ODbL 1.0** | `© OpenStreetMap contributors (ODbL 1.0)`. Used for height/levels/roof/amenity enrichment, landmarks, and provisional subdistrict boundary. |
| **Copernicus GLO-30 DEM** (`N19_00_E073_00`, `N20_00_E073_00`) | European Union / ESA / DLR / Airbus | `2021` | Copernicus DEM Free Licence | `Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018`. |

## Boundary Provenance Note
An official Nashik Municipal Corporation (NMC) GIS ward boundary polygon was not openly available in DataMeet or OSM `admin_level=8`. Accordingly, `geospatial-data/processed/boundaries/nmc_boundary.geojson` is explicitly documented as a **provisional urban extent boundary** formed by intersecting OSM `Nashik Subdistrict (rel 10345696)` with the Nashik urban bounding box (`73.650–73.920°E, 19.900–20.100°N`).

## Height & Attribute Provenance
- `source_provided` (`36` buildings): Explicit `height` tag from Overture/OSM.
- `estimated_from_levels` (`9,767` buildings): Computed from `num_floors` / `building:levels` multiplied by building-type floor height.
- `estimated_heuristic` (`217,045` buildings): Transparently estimated from `building_type` + footprint area (`area_m2`); `source_height` remains `NULL` so estimated values are never presented as verified measurements.
