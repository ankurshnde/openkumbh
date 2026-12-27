# Open Kumbh — Phase 1 (Panchavati & Ramkund)

An independent, open-source, low-poly **3D browser open-world game** set in Nashik & Trimbakeshwar, built with **TypeScript, Vite, Three.js, and Rapier physics**.

> **Important:** This is a fictional simulation prototype, not a live navigation, crowd-safety, or government-endorsed service. All purchases use **virtual INR only**.

## Run Locally

Requires Node.js 18+ (tested with Node 26 LTS) and Python 3.9+ (only needed if re-running the offline asset prep script).

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (e.g. `http://127.0.0.1:5173/`).

To produce a production build:

```bash
npm run build
npm run preview
```

To regenerate the optimized Panchavati/Ramkund runtime assets from `./Drive Data/` (read-only; never modifies source files):

```bash
npm run prepare-data
```

## Controls

- **Desktop:** `WASD` / Arrow keys to walk, `Shift` to jog, mouse drag to orbit camera, scroll wheel to zoom, `E` to interact/collect, `P` to toggle the in-game phone, `Tab` to cycle scenarios.
- **Mobile / Touch:** Left virtual joystick to move, drag right side to look, tap **Interact** or **Phone** buttons.

## Phase 1 Gameplay Loop (Single-Thali Consistency)

1. Start on the **Panchavati / Ramkund** plaza overlooking the Godavari riverfront.
2. Open the **Phone (`P`) → KumbhDoot** and ask `"Where can I get a thali?"` (or tap the quick **Thali** chip). Follow the golden beacon arrow east to **Annapurna Ghat Kitchen (Fictional)** — seeded with **exactly 1 Vegetarian Thali** (`sku_nashik_road_0011`, overriding `starter_sample.json`'s 72 for Phase 1 testing).
3. Switch to **Kumbh Bazaar** inside the phone, buy the thali using **virtual INR (`₹95`)**. Stock immediately drops to **SOLD OUT (`0 left`)** in both the phone and on the 3D stall badge.
4. Walk to the stall and press **`E`** (or tap **Interact**) to collect your order. It enters your satchel, the stall badge updates, and duplicate collection attempts are rejected.
5. State autosaves to `localStorage`; click **`↺`** in the HUD to reset deterministically.

## Scenarios

- **Existing:** Real OSM-derived Panchavati/Ramkund roads, buildings, Godavari/Ram Kund water polygons, and Copernicus GLO-30 heightmap.
- **2027 Projected:** Adds illustrative reference markers from the project register (no invented official alignments). Explicitly notes that **Dwarka Phase II U-turns are planned after Kumbh**.
- **Festival Sim:** Adds fictional temporary tents, queue barriers, active pilgrim/vendor NPCs, and mock phone commerce.

## Project Structure

- `scripts/prepare_district_data.py` — Offline extractor creating the 2.72 MB chunked runtime bundle in `public/assets/`.
- `src/sim/` — `SimulationStore`, `starter_sample.json` district binding, and pilgrim FSM (`npcSystem.ts`).
- `src/world/` — Heightmap terrain, `4×4` chunk streaming + Rapier colliders, GLB props/landmarks, ambient Web Audio SFX.
- `src/game/` — Three.js engine, camera, kinematic player controller, and unified desktop/touch input.
- `src/ui/` — HUD + minimap, in-game Smartphone (KumbhDoot / Kumbh Bazaar / Orders / verified external links), touch joystick, styles.
- `ATTRIBUTIONS.md` — Full ODbL, Copernicus WorldDEM-30, CC0 model, and private-reference exclusion documentation.

## Limitations

- Phase 1 covers one walkable district (Panchavati/Ramkund, `±400 m` chunked grid); Tapovan, Dwarka, Nashik Road, and Trimbakeshwar are future phases.
- Pedestrian GLBs are static meshes using procedural bob/sway walk cycles.
- Government approval PDFs, DigiDoot/KumbhDoot reference PDFs, and full GIS archives remain local inside gitignored `Drive Data/` and are never shipped to players.
