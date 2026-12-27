# Open Kumbh — 3D Geospatial World Foundation

Independent open-source 3D world foundation for **Nashik & Trimbakeshwar**, built directly from **OpenStreetMap** (`ODbL 1.0`) and **Copernicus GLO-30 DEM** (`EPSG:32643 / UTM Zone 43N`).

> **Focus:** Pure map, terrain, roads, bridges/tunnels, rivers, railways, buildings, and verified alignment — NPCs and phone gameplay systems are intentionally set aside in `src/sim/` and `src/ui/phone.ts` until the city foundation is locked down.

## Run Locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`. Production build:

```bash
npm run build
```

Regenerate UTM 43N world chunks from `./Drive Data/` (read-only; never modifies originals):

```bash
python scripts/build_world_foundation.py
```

## Projection & Scaling (`WORLD_SCALE`)

- **Projection:** Exact Transverse Mercator `WGS84 (EPSG:4326) → UTM Zone 43N (EPSG:32643)` (`src/world/projection.ts` + `scripts/build_world_foundation.py`).
- **Local Origin:** Panchavati / Ramkund (`73.7935°E, 20.0072°N` → `E 373,792.34 m, N 2,212,732.741 m`).
- **Round-trip accuracy:** `0.000045 m` (`45 µm`) max error across 10 Nashik–Trimbak landmarks (`public/assets/world/alignment_report.json`).
- **Real directions & elevations preserved** while `WORLD_SCALE` compresses distances for fast Citilinc bus travel:
  - **Panchavati / Ramkund (`1:1`, `WORLD_SCALE = 1.0`):** `1.1 × 1.1 km`, usable road widths & extruded building proportions preserved (`254` roads, `19` bridges, `3` tunnels, `418` merged extruded buildings, `11` verified grade-separated crossings).
  - **Nashik ↔ Trimbakeshwar Overview (`43.1 × 21.5 km` real span):**
    - `1:5` (`WORLD_SCALE = 0.2`): Nashik Rd → Ramkund **`1.66 km`** (~2 min bus), Ramkund → Trimbak **`5.74 km`** (~6 min bus).
    - `1:10` (`WORLD_SCALE = 0.1`): Nashik Rd → Ramkund **`0.83 km`** (~1 min bus), Ramkund → Trimbak **`2.87 km`** (~3 min bus).

## Controls & Modes

- **Top-Down Inspection Mode:** Left-drag to pan, right-drag / Shift-drag / `Q`/`E` to rotate & tilt, scroll wheel to zoom. Live cursor readout displays **UTM 43N `E / N`**, **WGS84 `Lat / Lon`**, and **DEM elevation (m ASL)**.
- **3rd-Person Walking Mode:** `WASD` / Arrow keys to walk (`Shift` to sprint), drag to orbit, scroll to zoom. Uses Rapier capsule collision against extruded building footprints.
- **Layers & Separate 2027 Overlay:** Toggle Terrain, Roads, Bridges & Tunnels (`layer ≠ 0`), Buildings, Rivers & Water, Railways, Landmarks, UTM 43N Grid, and **Proposed 2027 (Separate)** reference markers (`Dwarka Phase II U-turns` noted as planned after Kumbh; no invented official alignments).
- **Verify Report:** Opens the live alignment verification report comparing WGS84, UTM 43N, local offsets, and crossing stats.

## Citilinc Express Bus Routes (`src/world/citilincBus.ts`)

Computed with Dijkstra shortest paths across the **67,037-node real OpenStreetMap road graph** (`scripts/build_bus_routes.py` → `public/assets/world/overview/citilinc_routes.json`, `14.4 KB`):

- **C1 (`Nashik Road ↔ Dwarka ↔ Shalimar ↔ Ramkund`):** `11.44 km` real road (`2.29 km` at `1:5`, `1.14 km` at `1:10`).
- **C2 (`Ramkund ↔ Shalimar ↔ Anjaneri ↔ Trimbakeshwar`):** `30.63 km` real road (`6.13 km` at `1:5`, `3.06 km` at `1:10`).
- **C3 (`Ramkund ↔ Tapovan`):** `2.54 km` real road (`0.51 km` at `1:5`, `0.25 km` at `1:10`).

Switch to **`Citilinc Bus`** view mode to ride the chase camera along real roads and Copernicus GLO-30 elevations with **`1× / 3× / 6×`** express speed, **Pause/Resume**, and **Reverse**.

## Attribution & Data Hygiene

See [ATTRIBUTIONS.md](./ATTRIBUTIONS.md). Private reference PDFs and raw GIS archives stay local inside gitignored `Drive Data/` and are never shipped (`public/assets/world/` is **`0.97 MB`** total).
