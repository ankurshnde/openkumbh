"""
Phase 3: Resumable city-wide geospatial data downloader for Nashik (NMC padded bbox).

Downloads and caches locally in geospatial-data/raw/ with manifest tracking:
  1. Provisional NMC boundary (from OSM Nashik Subdistrict + urban bbox)
  2. Overture Maps 2026-12-16.0 (buildings, building_part, segments, water, land_use, land_cover, infrastructure, places)
  3. OpenStreetMap Overpass tiled extracts (buildings with heights/levels/roofs, roads/bridges, landmarks, water/parks)
  4. Copernicus GLO-30 DEM (cropped to Nashik padded bbox)
  5. Microsoft Global ML Building Footprints (Nashik quadkeys, if available)

Usage:
    python scripts/download_data.py
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import requests
from shapely.geometry import box, mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "geospatial-data" / "raw"
PROC_DIR = ROOT / "geospatial-data" / "processed"
MANIFEST_PATH = RAW_DIR / "download_manifest.json"

OVERTURE_RELEASE = "2026-12-16.0"
BBOX = {"west": 73.650, "south": 19.900, "east": 73.920, "north": 20.100}

HEADERS = {
    "User-Agent": "OpenKumbh-DigitalTwin/1.0 (local research)",
    "Accept": "application/json",
}


def load_manifest() -> dict:
    if MANIFEST_PATH.exists():
        return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    return {"tasks": {}, "provenance": []}


def save_manifest(m: dict) -> None:
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text(json.dumps(m, indent=2), encoding="utf-8")


def record_provenance(m: dict, provider: str, dataset: str, version: str, license_name: str, attribution: str, path: str) -> None:
    existing = [p for p in m["provenance"] if p["dataset"] == dataset and p["path"] == path]
    if existing:
        return
    m["provenance"].append({
        "provider": provider,
        "dataset": dataset,
        "version": version,
        "download_date": datetime.now(timezone.utc).isoformat(),
        "license": license_name,
        "attribution": attribution,
        "coverage": f"{BBOX['west']},{BBOX['south']} to {BBOX['east']},{BBOX['north']}",
        "path": path,
    })


def download_overture(m: dict) -> None:
    out_dir = RAW_DIR / "overture"
    out_dir.mkdir(parents=True, exist_ok=True)

    queries = {
        "overture_buildings": f"""
            COPY (
                SELECT id, geometry, subtype, class, height, num_floors,
                       has_parts, is_underground, level, names, sources, version,
                       bbox.xmin AS xmin, bbox.ymin AS ymin, bbox.xmax AS xmax, bbox.ymax AS ymax
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=buildings/type=building/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_building_parts": f"""
            COPY (
                SELECT id, building_id, geometry, height, num_floors, level, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=buildings/type=building_part/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_segments": f"""
            COPY (
                SELECT id, geometry, subtype, class, subclass, names, road_surface, road_flags,
                       level_rules, speed_limits, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=transportation/type=segment/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_water": f"""
            COPY (
                SELECT id, geometry, subtype, class, names, level, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=base/type=water/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_land_use": f"""
            COPY (
                SELECT id, geometry, subtype, class, names, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=base/type=land_use/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_land_cover": f"""
            COPY (
                SELECT id, geometry, subtype, cartography, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=base/type=land_cover/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_infrastructure": f"""
            COPY (
                SELECT id, geometry, subtype, class, names, level, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=base/type=infrastructure/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
        "overture_places": f"""
            COPY (
                SELECT id, geometry, names, basic_category, taxonomy, confidence, sources, version
                FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=places/type=place/*.parquet', hive_partitioning=1)
                WHERE bbox.xmin <= {BBOX['east']} AND bbox.xmax >= {BBOX['west']}
                  AND bbox.ymin <= {BBOX['north']} AND bbox.ymax >= {BBOX['south']}
            ) TO '{{OUT}}' (FORMAT PARQUET, COMPRESSION ZSTD);
        """,
    }

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")

    for name, sql_tpl in queries.items():
        out_path = out_dir / f"{name}.parquet"
        if m["tasks"].get(name) == "done" and out_path.exists():
            print(f"[SKIP] {name} already downloaded ({out_path.stat().st_size:,} bytes)")
            continue
        print(f"[OVERTURE] Downloading {name}...")
        t0 = time.time()
        sql = sql_tpl.replace("{OUT}", str(out_path).replace("\\", "/"))
        try:
            con.execute(sql)
            cnt = con.execute(f"SELECT count(*) FROM read_parquet('{str(out_path).replace(chr(92), '/')}')").fetchone()[0]
            print(f"  -> {cnt:,} rows in {time.time() - t0:.1f}s ({out_path.stat().st_size:,} bytes)")
            m["tasks"][name] = "done"
            record_provenance(
                m,
                provider="Overture Maps Foundation",
                dataset=name,
                version=OVERTURE_RELEASE,
                license_name="CDLA-Permissive-2.0 / ODbL-1.0 (per source)",
                attribution="Overture Maps Foundation (https://overturemaps.org/)",
                path=str(out_path.relative_to(ROOT)),
            )
            save_manifest(m)
        except Exception as e:
            print(f"  [ERROR] {name}: {e}")
            m["tasks"][name] = f"error: {str(e)[:120]}"
            save_manifest(m)


def overpass_query(q: str, retries: int = 3) -> dict:
    for attempt in range(retries):
        try:
            r = requests.post(
                "https://overpass-api.de/api/interpreter",
                data={"data": q},
                headers=HEADERS,
                timeout=90,
            )
            if r.status_code == 200:
                return r.json()
            print(f"  Overpass HTTP {r.status_code}, retrying in {3 * (attempt + 1)}s...")
        except Exception as e:
            print(f"  Overpass exception: {e}, retrying...")
        time.sleep(3 * (attempt + 1))
    raise RuntimeError("Overpass query failed after retries")


def download_boundary(m: dict) -> None:
    out_raw = RAW_DIR / "boundaries" / "osm_nashik_subdistrict.json"
    out_proc = PROC_DIR / "boundaries" / "nmc_boundary.geojson"
    out_raw.parent.mkdir(parents=True, exist_ok=True)
    out_proc.parent.mkdir(parents=True, exist_ok=True)

    if m["tasks"].get("nmc_boundary") == "done" and out_proc.exists():
        print("[SKIP] nmc_boundary already exists")
        return

    print("[BOUNDARY] Fetching Nashik Subdistrict (rel 10345696) from Overpass...")
    q = "[out:json][timeout:60];relation(10345696);out geom;"
    data = overpass_query(q)
    out_raw.write_text(json.dumps(data), encoding="utf-8")

    # Assemble outer rings from relation members
    polys = []
    for el in data.get("elements", []):
        for mem in el.get("members", []):
            if mem.get("role") == "outer" and mem.get("geometry"):
                coords = [(pt["lon"], pt["lat"]) for pt in mem["geometry"]]
                if len(coords) >= 2:
                    polys.append(coords)

    # Stitch segments into closed rings
    from shapely.geometry import LineString
    from shapely.ops import polygonize
    lines = [LineString(c) for c in polys]
    merged = list(polygonize(lines))
    subdistrict_geom = unary_union(merged) if merged else box(BBOX["west"], BBOX["south"], BBOX["east"], BBOX["north"])
    padded_box = box(BBOX["west"], BBOX["south"], BBOX["east"], BBOX["north"])
    provisional = subdistrict_geom.intersection(padded_box)

    fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "name": "Nashik Municipal Corporation (Provisional Urban Extent)",
                    "status": "provisional",
                    "source": "Intersection of OSM Nashik Subdistrict (rel 10345696) with NMC urban padded bbox (73.650-73.920E, 19.900-20.100N)",
                    "note": "Official NMC GIS ward boundary polygon was not openly published; this provisional boundary clips rural taluka edges to the Nashik urban area.",
                },
                "geometry": mapping(provisional),
            }
        ],
    }
    out_proc.write_text(json.dumps(fc, indent=2), encoding="utf-8")
    print(f"  -> Saved provisional NMC boundary ({out_proc})")
    m["tasks"]["nmc_boundary"] = "done"
    record_provenance(
        m,
        provider="OpenStreetMap",
        dataset="osm_nashik_subdistrict_provisional_nmc",
        version="2026-12-28",
        license_name="ODbL-1.0",
        attribution="© OpenStreetMap contributors (ODbL 1.0)",
        path=str(out_proc.relative_to(ROOT)),
    )
    save_manifest(m)


def download_osm_extras(m: dict) -> None:
    out_dir = RAW_DIR / "osm"
    out_dir.mkdir(parents=True, exist_ok=True)
    bbox_str = f"{BBOX['south']},{BBOX['west']},{BBOX['north']},{BBOX['east']}"

    # 1. OSM Buildings with height/levels/roof/amenity tags (much smaller than all footprints)
    b_path = out_dir / "osm_tagged_buildings.json"
    if m["tasks"].get("osm_tagged_buildings") != "done" or not b_path.exists():
        print("[OSM] Fetching tagged buildings (height/levels/roof/amenity/name)...")
        q = f"""
        [out:json][timeout:90];
        (
          way["building"]["height"]({bbox_str});
          way["building"]["building:levels"]({bbox_str});
          way["building"]["roof:shape"]({bbox_str});
          way["building"]["roof:material"]({bbox_str});
          way["building"]["amenity"]({bbox_str});
          way["building"]["name"]({bbox_str});
          relation["building"]["height"]({bbox_str});
          relation["building"]["building:levels"]({bbox_str});
        );
        out body geom;
        """
        data = overpass_query(q)
        b_path.write_text(json.dumps(data), encoding="utf-8")
        print(f"  -> {len(data.get('elements', [])):,} tagged OSM building elements")
        m["tasks"]["osm_tagged_buildings"] = "done"
        record_provenance(m, "OpenStreetMap", "osm_tagged_buildings", "2026-12-28", "ODbL-1.0", "© OpenStreetMap contributors", str(b_path.relative_to(ROOT)))
        save_manifest(m)
    else:
        print("[SKIP] osm_tagged_buildings")

    # 2. OSM Landmarks (temples, hospitals, schools, gov, historic, tourism)
    l_path = out_dir / "osm_landmarks.json"
    if m["tasks"].get("osm_landmarks") != "done" or not l_path.exists():
        print("[OSM] Fetching landmarks & public facilities...")
        q = f"""
        [out:json][timeout:60];
        (
          nwr["amenity"~"place_of_worship|hospital|clinic|college|university|townhall|bus_station|police|fire_station"]({bbox_str});
          nwr["historic"]({bbox_str});
          nwr["tourism"~"attraction|museum|viewpoint"]({bbox_str});
          nwr["railway"="station"]({bbox_str});
        );
        out center tags;
        """
        data = overpass_query(q)
        l_path.write_text(json.dumps(data), encoding="utf-8")
        print(f"  -> {len(data.get('elements', [])):,} landmark elements")
        m["tasks"]["osm_landmarks"] = "done"
        record_provenance(m, "OpenStreetMap", "osm_landmarks", "2026-12-28", "ODbL-1.0", "© OpenStreetMap contributors", str(l_path.relative_to(ROOT)))
        save_manifest(m)
    else:
        print("[SKIP] osm_landmarks")


def download_copernicus_dem(m: dict) -> None:
    out_dir = RAW_DIR / "terrain"
    out_dir.mkdir(parents=True, exist_ok=True)
    tiles = [
        ("N19_00_E073_00", "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N19_00_E073_00_DEM/Copernicus_DSM_COG_10_N19_00_E073_00_DEM.tif"),
        ("N20_00_E073_00", "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N20_00_E073_00_DEM/Copernicus_DSM_COG_10_N20_00_E073_00_DEM.tif"),
    ]
    for name, url in tiles:
        dest = out_dir / f"Copernicus_DSM_COG_10_{name}_DEM.tif"
        key = f"dem_{name}"
        if m["tasks"].get(key) == "done" and dest.exists():
            print(f"[SKIP] {key} already exists")
            continue
        print(f"[DEM] Downloading {name}...")
        with requests.get(url, stream=True, timeout=120) as r:
            r.raise_for_status()
            with open(dest, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 256):
                    if chunk:
                        f.write(chunk)
        print(f"  -> {dest.stat().st_size:,} bytes")
        m["tasks"][key] = "done"
        record_provenance(
            m,
            provider="Copernicus / ESA",
            dataset=f"Copernicus GLO-30 DEM {name}",
            version="2021",
            license_name="Copernicus DEM Free Licence",
            attribution="Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018",
            path=str(dest.relative_to(ROOT)),
        )
        save_manifest(m)


def main() -> None:
    m = load_manifest()
    download_boundary(m)
    download_overture(m)
    download_osm_extras(m)
    download_copernicus_dem(m)
    print("\nPhase 3 download complete. Manifest:", MANIFEST_PATH)


if __name__ == "__main__":
    main()
