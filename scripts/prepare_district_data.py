"""
Offline asset & geodata pipeline for Open Kumbh (Phase 1: Panchavati / Ramkund).

Reads read-only source files from ./Drive Data/ (never modifies them) and writes
optimized, chunked runtime assets to ./public/assets/.

Outputs:
  public/assets/data/district_manifest.json
  public/assets/data/chunks/chunk_<cx>_<cz>.json
  public/assets/data/panchavati_heightmap.bin  (float32 LE, local metres above base)
  public/assets/data/panchavati_heightmap.json
  public/assets/data/starter_sample.json
  public/assets/data/service-links.json
  public/assets/models/*.glb
  public/assets/sfx/*.wav
"""
from __future__ import annotations

import json
import math
import shutil
import struct
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DRIVE = ROOT / "Drive Data"
PUBLIC_ASSETS = ROOT / "public" / "assets"
DATA_OUT = PUBLIC_ASSETS / "data"
CHUNKS_OUT = DATA_OUT / "chunks"
MODELS_OUT = PUBLIC_ASSETS / "models"
SFX_OUT = PUBLIC_ASSETS / "sfx"

# Panchavati / Ramkund district origin (WGS84 / EPSG:4326)
ORIGIN_LON = 73.7935
ORIGIN_LAT = 20.0072
HALF_EXTENT_M = 400.0   # 800m x 800m playable/background district
CHUNK_SIZE_M = 200.0    # 4 x 4 = 16 spatial chunks (-2..1 in cx, cz)
EARTH_RADIUS_M = 6378137.0
COS_LAT = math.cos(math.radians(ORIGIN_LAT))

# Heightmap sampling grid covering [-450m, +450m]
HM_HALF_M = 450.0
HM_SAMPLES = 91  # 10m spacing


def lonlat_to_local(lon: float, lat: float) -> tuple[float, float]:
    """Convert WGS84 lon/lat to local Three.js metric coords (East=+X, North=-Z)."""
    x = math.radians(lon - ORIGIN_LON) * EARTH_RADIUS_M * COS_LAT
    z = -math.radians(lat - ORIGIN_LAT) * EARTH_RADIUS_M
    return round(x, 2), round(z, 2)


def local_to_lonlat(x: float, z: float) -> tuple[float, float]:
    lon = ORIGIN_LON + math.degrees(x / (EARTH_RADIUS_M * COS_LAT))
    lat = ORIGIN_LAT - math.degrees(z / EARTH_RADIUS_M)
    return lon, lat


def chunk_key(x: float, z: float) -> tuple[int, int]:
    cx = int(math.floor((x + HALF_EXTENT_M) / CHUNK_SIZE_M))
    cz = int(math.floor((z + HALF_EXTENT_M) / CHUNK_SIZE_M))
    n = int((2 * HALF_EXTENT_M) / CHUNK_SIZE_M)
    cx = max(0, min(n - 1, cx))
    cz = max(0, min(n - 1, cz))
    return cx, cz


def in_bounds(x: float, z: float, pad: float = 0.0) -> bool:
    lim = HALF_EXTENT_M + pad
    return -lim <= x <= lim and -lim <= z <= lim


def build_heightmap() -> dict:
    terrain_zip = DRIVE / "01 - Geography & Terrain" / "openkumbh-terrain-engine.zip"
    with zipfile.ZipFile(terrain_zip) as zf:
        meta = json.loads(zf.read("heightmap.json"))
        raw = zf.read("heightmap-f32le.bin")

    w, h = meta["width"], meta["height"]
    gt = meta["geotransform"]
    nodata = meta["nodata"]

    def sample_raw(col_f: float, row_f: float) -> float:
        col0 = max(0, min(w - 1, int(math.floor(col_f))))
        row0 = max(0, min(h - 1, int(math.floor(row_f))))
        col1 = min(w - 1, col0 + 1)
        row1 = min(h - 1, row0 + 1)
        fx = max(0.0, min(1.0, col_f - col0))
        fy = max(0.0, min(1.0, row_f - row0))

        def get(c: int, r: int) -> float:
            v = struct.unpack_from("<f", raw, (r * w + c) * 4)[0]
            return v if v != nodata else 565.0

        v00 = get(col0, row0)
        v10 = get(col1, row0)
        v01 = get(col0, row1)
        v11 = get(col1, row1)
        v0 = v00 * (1 - fx) + v10 * fx
        v1 = v01 * (1 - fx) + v11 * fx
        return v0 * (1 - fy) + v1 * fy

    values: list[float] = []
    step = (2 * HM_HALF_M) / (HM_SAMPLES - 1)
    for rz in range(HM_SAMPLES):
        z_m = -HM_HALF_M + rz * step  # North (-Z) to South (+Z)
        for rx in range(HM_SAMPLES):
            x_m = -HM_HALF_M + rx * step  # West (-X) to East (+X)
            lon, lat = local_to_lonlat(x_m, z_m)
            col_f = (lon - gt[0]) / gt[1] - 0.5
            row_f = (lat - gt[3]) / gt[5] - 0.5
            values.append(sample_raw(col_f, row_f))

    # Light gentle smoothing (1 pass 3x3 box) because Copernicus GLO-30 is a DSM
    # containing rooftop spikes; this yields a smooth walkable ground base.
    smoothed = values[:]
    for rz in range(1, HM_SAMPLES - 1):
        for rx in range(1, HM_SAMPLES - 1):
            acc = 0.0
            for dz in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    wgt = 4.0 if (dx == 0 and dz == 0) else (2.0 if (dx == 0 or dz == 0) else 1.0)
                    acc += values[(rz + dz) * HM_SAMPLES + (rx + dx)] * wgt
            smoothed[rz * HM_SAMPLES + rx] = acc / 16.0

    # Anchor local Y=0 near Ramkund river bank elevation (~mean of center 9x9)
    center_vals = []
    c = HM_SAMPLES // 2
    for dz in range(-4, 5):
        for dx in range(-4, 5):
            center_vals.append(smoothed[(c + dz) * HM_SAMPLES + (c + dx)])
    base_elev = sorted(center_vals)[len(center_vals) // 4]  # slightly lower for plaza feel

    # Compress extreme DSM verticality gently (0.45x) so streets stay walkable and sloped nicely
    # while keeping raw source min/max documented.
    local_heights = [round((v - base_elev) * 0.45, 3) for v in smoothed]
    hm_bin = DATA_OUT / "panchavati_heightmap.bin"
    hm_bin.write_bytes(struct.pack(f"<{len(local_heights)}f", *local_heights))

    hm_meta = {
        "width": HM_SAMPLES,
        "height": HM_SAMPLES,
        "halfExtentM": HM_HALF_M,
        "originLon": ORIGIN_LON,
        "originLat": ORIGIN_LAT,
        "baseElevationM": round(base_elev, 2),
        "verticalScale": 0.45,
        "localMinY": min(local_heights),
        "localMaxY": max(local_heights),
        "sourceMinM": round(min(values), 2),
        "sourceMaxM": round(max(values), 2),
        "source": meta["source"],
        "attribution": meta["attribution"],
        "licence": meta["licence"],
        "notes": "Cropped, smoothed, and gently scaled Copernicus GLO-30 DSM for walkable browser gameplay. Not survey-grade.",
    }
    (DATA_OUT / "panchavati_heightmap.json").write_text(json.dumps(hm_meta, indent=2), encoding="utf-8")
    return hm_meta


def make_empty_chunk(cx: int, cz: int) -> dict:
    min_x = -HALF_EXTENT_M + cx * CHUNK_SIZE_M
    min_z = -HALF_EXTENT_M + cz * CHUNK_SIZE_M
    return {
        "id": f"chunk_{cx}_{cz}",
        "cx": cx,
        "cz": cz,
        "bounds": {
            "minX": min_x,
            "maxX": min_x + CHUNK_SIZE_M,
            "minZ": min_z,
            "maxZ": min_z + CHUNK_SIZE_M,
        },
        "roads": [],
        "buildings": [],
        "waterways": [],
        "landcover": [],
        "landmarks": [],
        "facilityAreas": [],
    }


def extract_chunks() -> dict:
    CHUNKS_OUT.mkdir(parents=True, exist_ok=True)
    n_grid = int((2 * HALF_EXTENT_M) / CHUNK_SIZE_M)
    chunks: dict[tuple[int, int], dict] = {
        (cx, cz): make_empty_chunk(cx, cz)
        for cz in range(n_grid)
        for cx in range(n_grid)
    }

    geo_zip = DRIVE / "01 - Geography & Terrain" / "openkumbh-basemap-geojson.zip"
    counts = {"roads": 0, "buildings": 0, "waterways": 0, "landcover": 0, "landmarks": 0, "facilityAreas": 0}

    with zipfile.ZipFile(geo_zip) as zf:
        # 1. Roads
        roads_fc = json.loads(zf.read("roads.geojson"))
        for f in roads_fc["features"]:
            geom = f["geometry"]
            if geom["type"] != "MultiLineString":
                continue
            props = f["properties"]
            hw = props.get("highway") or "residential"
            for line in geom["coordinates"]:
                pts = [lonlat_to_local(p[0], p[1]) for p in line]
                if not any(in_bounds(x, z, 20.0) for x, z in pts):
                    continue
                # Assign to chunk of midpoint
                mx = sum(p[0] for p in pts) / len(pts)
                mz = sum(p[1] for p in pts) / len(pts)
                key = chunk_key(mx, mz)
                # Simplify tiny close points (< 1.5m)
                simp = [pts[0]]
                for p in pts[1:]:
                    if math.hypot(p[0] - simp[-1][0], p[1] - simp[-1][1]) >= 1.5 or p is pts[-1]:
                        simp.append(p)
                if len(simp) < 2:
                    continue
                chunks[key]["roads"].append({
                    "id": props.get("osm_id"),
                    "name": props.get("name"),
                    "highway": hw,
                    "bridge": props.get("bridge") in ("yes", "1", "true"),
                    "points": [[x, z] for x, z in simp],
                })
                counts["roads"] += 1

        # 2. Buildings
        blds_fc = json.loads(zf.read("buildings.geojson"))
        for f in blds_fc["features"]:
            geom = f["geometry"]
            if geom["type"] != "MultiPolygon":
                continue
            ring_ll = geom["coordinates"][0][0]
            if len(ring_ll) < 4:
                continue
            ring = [lonlat_to_local(p[0], p[1]) for p in ring_ll[:-1]]
            cx_m = sum(p[0] for p in ring) / len(ring)
            cz_m = sum(p[1] for p in ring) / len(ring)
            if not in_bounds(cx_m, cz_m, 10.0):
                continue
            # Filter tiny degenerate slivers (< 4 m^2)
            area = abs(sum(
                ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1]
                for i in range(len(ring))
            )) * 0.5
            if area < 6.0:
                continue
            props = f["properties"]
            height = None
            raw_h = props.get("height")
            if raw_h:
                try:
                    height = float(str(raw_h).replace("m", "").strip())
                except ValueError:
                    height = None
            if height is None and props.get("levels"):
                try:
                    height = float(str(props["levels"]).strip()) * 3.1
                except ValueError:
                    height = None
            key = chunk_key(cx_m, cz_m)
            chunks[key]["buildings"].append({
                "id": props.get("osm_id") or props.get("osm_way_id"),
                "type": props.get("building") or "yes",
                "height": round(max(3.2, min(22.0, height)), 1) if height else None,
                "ring": [[x, z] for x, z in ring],
            })
            counts["buildings"] += 1

        # 3. Waterways
        wat_fc = json.loads(zf.read("waterways.geojson"))
        for f in wat_fc["features"]:
            geom = f["geometry"]
            if geom["type"] != "MultiLineString":
                continue
            props = f["properties"]
            for line in geom["coordinates"]:
                pts = [lonlat_to_local(p[0], p[1]) for p in line]
                if not any(in_bounds(x, z, 60.0) for x, z in pts):
                    continue
                mx = sum(p[0] for p in pts) / len(pts)
                mz = sum(p[1] for p in pts) / len(pts)
                key = chunk_key(mx, mz)
                chunks[key]["waterways"].append({
                    "id": props.get("osm_id"),
                    "name": props.get("name"),
                    "waterway": props.get("waterway"),
                    "points": [[x, z] for x, z in pts],
                })
                counts["waterways"] += 1

        # 4. Water & land cover polygons
        lc_fc = json.loads(zf.read("water_and_land_cover.geojson"))
        for f in lc_fc["features"]:
            geom = f["geometry"]
            if geom["type"] != "MultiPolygon":
                continue
            ring_ll = geom["coordinates"][0][0]
            ring = [lonlat_to_local(p[0], p[1]) for p in ring_ll[:-1]]
            if not any(in_bounds(x, z, 40.0) for x, z in ring):
                continue
            # Clamp huge polygons to keep runtime clean
            cx_m = sum(p[0] for p in ring) / len(ring)
            cz_m = sum(p[1] for p in ring) / len(ring)
            key = chunk_key(max(-HALF_EXTENT_M + 1, min(HALF_EXTENT_M - 1, cx_m)),
                            max(-HALF_EXTENT_M + 1, min(HALF_EXTENT_M - 1, cz_m)))
            props = f["properties"]
            kind = props.get("natural") or props.get("landuse") or props.get("leisure") or "other"
            if kind in ("water", "reservoir", "wood", "park", "grass", "grassland", "recreation_ground", "scrub", "farmland"):
                chunks[key]["landcover"].append({
                    "id": props.get("osm_id") or props.get("osm_way_id"),
                    "name": props.get("name"),
                    "kind": kind,
                    "ring": [[x, z] for x, z in ring],
                })
                counts["landcover"] += 1

        # 5. Landmark points
        pts_fc = json.loads(zf.read("public_facility_points.geojson"))
        for f in pts_fc["features"]:
            props = f["properties"]
            name = props.get("name")
            if not name:
                continue
            coord = f["geometry"]["coordinates"][0]
            x, z = lonlat_to_local(coord[0], coord[1])
            if not in_bounds(x, z, 0.0):
                continue
            key = chunk_key(x, z)
            cat = (
                props.get("amenity")
                or props.get("tourism")
                or props.get("historic")
                or props.get("place")
                or "landmark"
            )
            chunks[key]["landmarks"].append({
                "id": props.get("osm_id"),
                "name": name,
                "category": cat,
                "x": x,
                "z": z,
            })
            counts["landmarks"] += 1

        # 6. Facility areas (temples, markets, parking)
        fa_fc = json.loads(zf.read("public_facility_areas.geojson"))
        for f in fa_fc["features"]:
            geom = f["geometry"]
            if geom["type"] != "MultiPolygon":
                continue
            ring_ll = geom["coordinates"][0][0]
            ring = [lonlat_to_local(p[0], p[1]) for p in ring_ll[:-1]]
            cx_m = sum(p[0] for p in ring) / len(ring)
            cz_m = sum(p[1] for p in ring) / len(ring)
            if not in_bounds(cx_m, cz_m, 0.0):
                continue
            props = f["properties"]
            cat = (
                props.get("amenity")
                or props.get("tourism")
                or props.get("historic")
                or props.get("leisure")
                or "area"
            )
            key = chunk_key(cx_m, cz_m)
            chunks[key]["facilityAreas"].append({
                "id": props.get("osm_id") or props.get("osm_way_id"),
                "name": props.get("name"),
                "category": cat,
                "cx": round(cx_m, 2),
                "cz": round(cz_m, 2),
                "ring": [[x, z] for x, z in ring],
            })
            counts["facilityAreas"] += 1

    # Remove old chunk files first
    for old in CHUNKS_OUT.glob("chunk_*.json"):
        old.unlink()

    chunk_index = []
    for (cx, cz), data in sorted(chunks.items()):
        out_path = CHUNKS_OUT / f"chunk_{cx}_{cz}.json"
        out_path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        chunk_index.append({
            "id": data["id"],
            "cx": cx,
            "cz": cz,
            "bounds": data["bounds"],
            "file": f"assets/data/chunks/{out_path.name}",
            "counts": {
                "roads": len(data["roads"]),
                "buildings": len(data["buildings"]),
                "waterways": len(data["waterways"]),
                "landcover": len(data["landcover"]),
                "landmarks": len(data["landmarks"]),
                "facilityAreas": len(data["facilityAreas"]),
            },
        })

    return {"gridSize": n_grid, "chunkSizeM": CHUNK_SIZE_M, "chunks": chunk_index, "counts": counts}


def extract_models_and_sfx() -> dict:
    MODELS_OUT.mkdir(parents=True, exist_ok=True)
    SFX_OUT.mkdir(parents=True, exist_ok=True)
    assets_dir = DRIVE / "03 - 3D Assets & Visual References"

    selections = {
        "OpenKumbh-Original-Procedural-Blockouts.zip": [
            "autorickshaw_placeholder.glb",
            "city_bus_placeholder.glb",
            "market_stall_placeholder.glb",
            "temporary_tent_placeholder.glb",
            "ghat_steps_module.glb",
            "generic_temple_massing.glb",
            "broadleaf_tree_placeholder.glb",
        ],
        "Buildings_and_Shops-CC0-GLB.zip": [
            "kenney-city-kit-commercial/low_detail_building_a.glb",
            "kenney-city-kit-commercial/low_detail_building_d.glb",
            "kenney-city-kit-commercial/detail_awning.glb",
            "kenney-city-kit-suburban/fence_low.glb",
        ],
        "Market_Props-CC0-GLB.zip": [
            "kenney-mini-market/display_fruit.glb",
            "kenney-mini-market/shopping_basket.glb",
            "kenney-furniture-kit/bench.glb",
            "kenney-furniture-kit/cardboard_box_closed.glb",
        ],
        "Street_Infrastructure-CC0-GLB.zip": [
            "kenney-city-kit-roads/construction_barrier.glb",
        ],
        "Vegetation_and_Terrain-CC0-GLB.zip": [
            "tree_oak.glb",
            "tree_palm.glb",
            "tree_default.glb",
            "plant_bush.glb",
            "rock_small_a.glb",
        ],
        "Vehicles-CC0-GLB.zip": [
            "kenney-car-kit/sedan.glb",
            "kenney-car-kit/van.glb",
        ],
        "Pedestrians-CC0-GLB.zip": [
            "quaternius-animatedmen/male_casual.glb",
            "quaternius-animatedmen/male_long_sleeve.glb",
            "quaternius-animatedmen/male_shirt.glb",
            "quaternius-animatedwomen/female_casual.glb",
            "quaternius-animatedwomen/female_dress.glb",
            "quaternius-animatedwomen/female_alternative.glb",
        ],
    }

    extracted_models = []
    for zip_name, members in selections.items():
        with zipfile.ZipFile(assets_dir / zip_name) as zf:
            for member in members:
                dest_name = Path(member).name
                dest = MODELS_OUT / dest_name
                dest.write_bytes(zf.read(member))
                extracted_models.append(dest_name)

    sfx_keep = [
        "river-placeholder.wav",
        "wind-placeholder.wav",
        "single-bell-strike.wav",
        "bird-chirps-placeholder.wav",
    ]
    extracted_sfx = []
    with zipfile.ZipFile(assets_dir / "Procedural-Ambient-SFX.zip") as zf:
        for name in sfx_keep:
            dest = SFX_OUT / name
            dest.write_bytes(zf.read(name))
            extracted_sfx.append(name)

    return {"models": sorted(extracted_models), "sfx": sorted(extracted_sfx)}


def copy_runtime_json() -> None:
    shutil.copy2(DRIVE / "04 - Simulation Data" / "starter_sample.json", DATA_OUT / "starter_sample.json")
    shutil.copy2(DRIVE / "05 - Digital Services & Integrations" / "service-links.json", DATA_OUT / "service-links.json")


def main() -> None:
    DATA_OUT.mkdir(parents=True, exist_ok=True)
    hm_meta = build_heightmap()
    chunk_info = extract_chunks()
    asset_info = extract_models_and_sfx()
    copy_runtime_json()

    manifest = {
        "districtId": "panchavati_ramkund",
        "label": "Panchavati & Ramkund (Nashik)",
        "crsSource": "EPSG:4326",
        "projection": "local_metric_east_x_north_negz",
        "originLon": ORIGIN_LON,
        "originLat": ORIGIN_LAT,
        "halfExtentM": HALF_EXTENT_M,
        "gridSize": chunk_info["gridSize"],
        "chunkSizeM": chunk_info["chunkSizeM"],
        "counts": chunk_info["counts"],
        "heightmap": {
            "metaFile": "assets/data/panchavati_heightmap.json",
            "binFile": "assets/data/panchavati_heightmap.bin",
            "baseElevationM": hm_meta["baseElevationM"],
            "verticalScale": hm_meta["verticalScale"],
        },
        "chunks": chunk_info["chunks"],
        "assets": asset_info,
        "attribution": {
            "osm": "© OpenStreetMap contributors (ODbL 1.0) — Geofabrik Western Zone snapshot 2026-12-26",
            "dem": "Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018",
            "models": "Kenney & Quaternius (CC0 1.0) plus original Open Kumbh procedural blockouts",
            "simulation": "100% synthetic fictional data (starter_sample.json, seed 202701). Virtual INR only.",
        },
    }
    (DATA_OUT / "district_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Report total runtime size
    total_bytes = sum(p.stat().st_size for p in PUBLIC_ASSETS.rglob("*") if p.is_file())
    print(f"Prepared Panchavati/Ramkund runtime assets in {PUBLIC_ASSETS}")
    print(f"  Chunks: {len(chunk_info['chunks'])} | Counts: {chunk_info['counts']}")
    print(f"  Models: {len(asset_info['models'])} | SFX: {len(asset_info['sfx'])}")
    print(f"  Total runtime asset size: {total_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
