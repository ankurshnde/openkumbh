# Phase 2: Overture Maps ZIP Dataset Inspection Report

- **Generated:** 2026-12-28T05:53:52.843007+00:00
- **Archive:** `overture-2026-12-16.0-73.787,20.003,73.800,20.011.zip` (1,041,181 bytes)
- **Overture Release:** `2026-12-16.0`
- **CRS:** WGS84 (`EPSG:4326` / OGC CRS84)

## 1. Geographic Coverage
- **ZIP Bounding Box:** `{'west': 73.78671149685013, 'south': 20.003339909924136, 'east': 73.79974815892834, 'north': 20.01072697547879}`
- **ZIP Area:** `1.121 km²` (Panchavati / Ramkund core only)
- **NMC Padded BBox Area:** `628.82 km²`
- **Coverage of Target City:** `0.18%` — **Does NOT cover the entire city.**

## 2. Available Layers
| Layer File | Features | Geometry Types | Invalid Geoms | Duplicate IDs | Sources |
|---|---:|---|---:|---:|---|
| `overture-2026-12-16.0-water-73.787,20.003,73.800,20.011.geojson` | 13 | Polygon:4, LineString:7, Point:2 | 0 | 0 | OpenStreetMap:13 |
| `overture-2026-12-16.0-land-73.787,20.003,73.800,20.011.geojson` | 74 | Polygon:6, Point:68 | 0 | 0 | OpenStreetMap:74 |
| `overture-2026-12-16.0-land_use-73.787,20.003,73.800,20.011.geojson` | 29 | MultiPolygon:3, Polygon:26 | 0 | 0 | OpenStreetMap:29 |
| `overture-2026-12-16.0-infrastructure-73.787,20.003,73.800,20.011.geojson` | 47 | Point:14, LineString:20, Polygon:13 | 0 | 0 | OpenStreetMap:47 |
| `overture-2026-12-16.0-land_cover-73.787,20.003,73.800,20.011.geojson` | 6 | Polygon:6 | 0 | 0 | ESA WorldCover:6 |
| `overture-2026-12-16.0-segment-73.787,20.003,73.800,20.011.geojson` | 438 | LineString:438 | 0 | 0 | OpenStreetMap:487, TomTom:75 |
| `overture-2026-12-16.0-building-73.787,20.003,73.800,20.011.geojson` | 2,584 | Polygon:2584 | 0 | 0 | OpenStreetMap:379, Google Open Buildings:1887, Microsoft ML Buildings:318 |
| `overture-2026-12-16.0-place-73.787,20.003,73.800,20.011.geojson` | 765 | Point:765 | 0 | 0 | meta:689, Overture:765, Foursquare:30, Microsoft:37, AllThePlaces:7, DAC:2 |
| `overture-2026-12-16.0-division-73.787,20.003,73.800,20.011.geojson` | 3 | Point:3 | 0 | 0 | OpenStreetMap:3 |

## 3. Building Dataset Quality & Missing Attributes
- **Total Building Footprints:** `2,584`
- **Exact Geometry Duplicates:** `0`
- **Buildings with `height`:** `0` (100.0% missing)
- **Buildings with `num_floors`:** `10` (99.61% missing)
- **Buildings with roof/facade attributes:** `0`
- **Buildings with `subtype`:** `51` — `{'commercial': 3, 'religious': 32, 'residential': 11, 'transportation': 1, 'civic': 1, 'outbuilding': 1, 'medical': 1, 'entertainment': 1}`
- **Buildings with `class`:** `18` — `{'retail': 2, 'residential': 11, 'parking': 1, 'shelter': 1, 'commercial': 1, 'roof': 1, 'hospital': 1}`
- **Buildings with `names`:** `33`

## 4. Required Additional Datasets
- Authoritative or provisional Nashik Municipal Corporation (NMC) boundary polygon
- City-wide Overture Maps buildings, segments, water, land, land_use, land_cover, infrastructure, places
- OpenStreetMap (OSM) full Nashik extract for building tags (levels, height, amenity, building), bridges, roads, temples, public facilities
- Google Open Buildings / Microsoft Global ML Building Footprints to fill sparse/missing peripheral wards
- Copernicus GLO-30 DEM covering full NMC extent (73.650-73.920E, 19.900-20.100N)
