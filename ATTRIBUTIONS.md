# Open Kumbh — Sources, Licences & Attribution

This repository contains the Phase 1 vertical slice of **Open Kumbh**, an independent open-source 3D browser game set in Nashik & Trimbakeshwar. No government endorsement, real-time navigation, or live commerce integration is claimed.

## Data & Asset Attribution

| Layer | Source | Licence / Terms | Notes |
|---|---|---|---|
| Basemap (`district_manifest.json`, `chunks/*.json`) | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors via Geofabrik Western Zone snapshot (`2026-12-26`) | **ODbL 1.0** | Extracted around Panchavati/Ramkund (`73.7935°E, 20.0072°N`, `±400 m`). Keep separable from MIT code. |
| Terrain heightmap (`panchavati_heightmap.*`) | Copernicus GLO-30 Public (2021 release) | Copernicus DEM Free Licence | Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. DOI: `https://doi.org/10.5270/ESA-c5d3d65`. |
| Low-poly 3D props, vehicles, buildings, vegetation | Kenney (`car-kit`, `city-kit-commercial`, `city-kit-suburban`, `city-kit-roads`, `mini-market`, `furniture-kit`, `nature-kit`) | **CC0 1.0** | Sourced via verified CC0 manifest in `Drive Data/03 - 3D Assets & Visual References/`. |
| Pedestrian avatars | Quaternius (`animatedmen`, `animatedwomen`) | **CC0 1.0** | Static GLB meshes; procedural bob/sway walk cycle applied in Three.js. |
| Original procedural blockouts & ambient SFX | Open Kumbh project originals | Project licence (see LICENSE note) | Auto-rickshaw, bus, market stall, temporary tent, ghat steps, generic temple massing, broadleaf tree, procedural WAV ambience. |
| Synthetic simulation data (`starter_sample.json`) | Open Kumbh synthetic generator (`seed=202701`) | Original fictional fixture | All people, vendors, inventory, prices (virtual INR), facilities, FAQs, and events are fictional. |

## Excluded Private Reference Materials

The following materials remain local in `Drive Data/` (gitignored) and are **not** bundled or pushed to GitHub:
- NTKMA & Divisional Commissioner approval PDFs and Interim June 2026 Kumbh Mela Plan (`permission_required` / reference only).
- `DigiDoot_WhitePaper_reference.pdf` and `KumbhDoot_Proposal_reference.pdf` (reference only).
- Full 50,026-building GeoJSON/GeoPackage, full 17,850-record synthetic dump, raw GeoTIFF, and Wikimedia high-res photos.

## Known Data Limitations

- **Dwarka interchange & Phase II U-turns**: Reference notes indicate MSIDCL's Dwarka Circle interchange was ~80% complete as of Nov 26, 2026 (targets Jan/Feb 2027, unverified), and **Phase II U-turns are planned after Kumbh**. No unverified geometry is invented in the game.
- **Scenarios**: `existing`, `planned_2027` (illustrative status markers only — no fabricated alignments), and `festival_simulation` (fictional temporary tents/stalls/NPCs) are strictly separated per `scenario-contract.json`.
- **Single-thali gameplay seed**: For Phase 1's purchase-and-collection loop, vendor `vendor_nashik_road_0003` (`sku_nashik_road_0011`, Vegetarian Thali) is intentionally seeded to initial stock `1` (overriding `starter_sample.json`'s `72`).
