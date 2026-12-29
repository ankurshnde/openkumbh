"""
Download Overture 2026-12-16.0 & OSM data for Zone B (Corridor West) + Zone C (Trimbakeshwar/Brahmagiri)
covering 73.495-73.685E, 19.895-19.970N (without re-downloading Zone A).
"""
from __future__ import annotations

import json
from pathlib import Path

import duckdb
import requests

ROOT = Path(__file__).resolve().parent.parent
RAW_OV = ROOT / "geospatial-data" / "raw" / "overture"
RAW_OSM = ROOT / "geospatial-data" / "raw" / "osm"
REL = "2026-12-16.0"
WB = {"west": 73.495, "south": 19.895, "east": 73.685, "north": 19.970}


def main() -> None:
    RAW_OV.mkdir(parents=True, exist_ok=True)
    RAW_OSM.mkdir(parents=True, exist_ok=True)

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")

    queries = {
        "trimbak_buildings": f"""
            SELECT id, geometry, subtype, class, height, num_floors, has_parts, is_underground, level, names, sources, version
            FROM read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=buildings/type=building/*.parquet', hive_partitioning=1)
            WHERE bbox.xmin <= {WB['east']} AND bbox.xmax >= {WB['west']}
              AND bbox.ymin <= {WB['north']} AND bbox.ymax >= {WB['south']}
        """,
        "trimbak_segments": f"""
            SELECT id, geometry, subtype, class, subclass, names, road_surface, road_flags, level_rules, sources, version
            FROM read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=transportation/type=segment/*.parquet', hive_partitioning=1)
            WHERE bbox.xmin <= {WB['east']} AND bbox.xmax >= {WB['west']}
              AND bbox.ymin <= {WB['north']} AND bbox.ymax >= {WB['south']}
        """,
        "trimbak_water": f"""
            SELECT id, geometry, subtype, class, names, level, sources, version
            FROM read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=base/type=water/*.parquet', hive_partitioning=1)
            WHERE bbox.xmin <= {WB['east']} AND bbox.xmax >= {WB['west']}
              AND bbox.ymin <= {WB['north']} AND bbox.ymax >= {WB['south']}
        """,
        "trimbak_land_cover": f"""
            SELECT id, geometry, subtype, cartography, sources, version
            FROM read_parquet('s3://overturemaps-us-west-2/release/{REL}/theme=base/type=land_cover/*.parquet', hive_partitioning=1)
            WHERE bbox.xmin <= {WB['east']} AND bbox.xmax >= {WB['west']}
              AND bbox.ymin <= {WB['north']} AND bbox.ymax >= {WB['south']}
        """,
    }

    for name, sql in queries.items():
        out = RAW_OV / f"{name}.parquet"
        if out.exists():
            print(f"[SKIP] {name}")
            continue
        print(f"[OVERTURE] Downloading {name}...")
        con.execute(f"COPY ({sql}) TO '{str(out).replace(chr(92), '/')}' (FORMAT PARQUET, COMPRESSION ZSTD);")
        cnt = con.execute(f"SELECT count(*) FROM read_parquet('{str(out).replace(chr(92), '/')}')").fetchone()[0]
        print(f"  -> {cnt:,} rows")

    osm_out = RAW_OSM / "osm_trimbak_buildings.json"
    if not osm_out.exists():
        print("[OSM] Downloading Trimbakeshwar & Corridor tagged buildings...")
        q = f"""
        [out:json][timeout:60];
        (
          way["building"]["height"]({WB['south']},{WB['west']},{WB['north']},{WB['east']});
          way["building"]["building:levels"]({WB['south']},{WB['west']},{WB['north']},{WB['east']});
          way["building"]["amenity"]({WB['south']},{WB['west']},{WB['north']},{WB['east']});
          way["building"]["name"]({WB['south']},{WB['west']},{WB['north']},{WB['east']});
        );
        out body geom;
        """
        r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers={"User-Agent": "OpenKumbh/1.0", "Accept": "application/json"}, timeout=65)
        r.raise_for_status()
        osm_out.write_text(r.text, encoding="utf-8")
        print(f"  -> {len(r.json().get('elements', [])):,} OSM elements")


if __name__ == "__main__":
    main()
