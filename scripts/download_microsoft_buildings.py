"""
Phase 4: Download Microsoft Global ML Building Footprints for Nashik quadkeys
and clip to nashik_outer_ring_boundary.geojson.

Saves: geospatial-data/raw/microsoft-buildings/ms_nashik_buildings.parquet
"""
from __future__ import annotations

import csv
import gzip
import io
import json
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import requests
from shapely.geometry import shape
from shapely.prepared import prep
from shapely import to_wkb

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "geospatial-data" / "raw" / "microsoft-buildings"
BOUNDARY_PATH = ROOT / "geospatial-data" / "processed" / "boundaries" / "nashik_outer_ring_boundary.geojson"
OUT_PARQUET = OUT_DIR / "ms_nashik_buildings.parquet"

QUADKEYS = {"123301020", "123301021", "123301022", "123301023"}
LINKS_URL = "https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv"


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if OUT_PARQUET.exists():
        tbl = pq.read_table(OUT_PARQUET)
        print(f"[SKIP] {OUT_PARQUET} already exists ({tbl.num_rows:,} rows)")
        return

    b_fc = json.loads(BOUNDARY_PATH.read_text(encoding="utf-8"))
    b_geom = shape(b_fc["features"][0]["geometry"])
    b_prep = prep(b_geom)
    minx, miny, maxx, maxy = b_geom.bounds

    print("[MS] Fetching dataset-links.csv...")
    r = requests.get(LINKS_URL, timeout=60)
    r.raise_for_status()
    reader = csv.DictReader(io.StringIO(r.text))
    matches = [row for row in reader if row.get("QuadKey") in QUADKEYS and row.get("Location") == "India"]
    print(f"Found {len(matches)} matching India quadkeys: {[m['QuadKey'] for m in matches]}")

    records = []
    for row in matches:
        url = row["Url"]
        qk = row["QuadKey"]
        gz_path = OUT_DIR / f"ms_{qk}.geojsonl.gz"
        if not gz_path.exists():
            print(f"  Downloading {qk}...")
            for attempt in range(3):
                try:
                    with requests.get(url, stream=True, timeout=180) as resp:
                        resp.raise_for_status()
                        tmp_path = OUT_DIR / f"ms_{qk}.tmp"
                        with open(tmp_path, "wb") as f:
                            for chunk in resp.iter_content(chunk_size=1024 * 256):
                                if chunk:
                                    f.write(chunk)
                        tmp_path.replace(gz_path)
                    break
                except Exception as e:
                    print(f"    Retry {attempt + 1} for {qk}: {e}")
        with gzip.open(gz_path, "rb") as gz:
            for line in gz:
                feat = json.loads(line)
                g_dict = feat.get("geometry")
                if not g_dict:
                    continue
                coords = g_dict.get("coordinates", [[]])[0]
                if not coords:
                    continue
                lon0, lat0 = coords[0]
                if not (minx - 0.01 <= lon0 <= maxx + 0.01 and miny - 0.01 <= lat0 <= maxy + 0.01):
                    continue
                geom = shape(g_dict)
                if b_prep.intersects(geom):
                    props = feat.get("properties") or {}
                    records.append({
                        "quadkey": qk,
                        "wkb": to_wkb(geom),
                        "height": props.get("height"),
                        "confidence": props.get("confidence"),
                    })
        print(f"    -> cumulative inside ring road: {len(records):,}")

    tbl = pa.Table.from_pylist(records)
    pq.write_table(tbl, OUT_PARQUET, compression="zstd")
    print(f"Saved {len(records):,} Microsoft ML buildings to {OUT_PARQUET}")


if __name__ == "__main__":
    main()
