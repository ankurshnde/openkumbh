"""Probe Overture S3, OSM Overpass boundaries, and Copernicus DEM availability for Nashik."""
import json
import duckdb
import requests

print("--- 1. Probing Overture S3 division_area ---")
con = duckdb.connect()
con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
con.execute("SET s3_region='us-west-2';")

for rel in ["2026-12-16.0", "2026-11-18.0", "2026-01-21.0", "2025-12-17.0"]:
    try:
        rows = con.execute(f"""
            SELECT id, subtype, names.primary AS name, class,
                   bbox.xmin, bbox.ymin, bbox.xmax, bbox.ymax
            FROM read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=divisions/type=division_area/*.parquet', hive_partitioning=1)
            WHERE bbox.xmin <= 73.92 AND bbox.xmax >= 73.65
              AND bbox.ymin <= 20.10 AND bbox.ymax >= 19.90
        """).fetchall()
        print(f"Release {rel} SUCCESS: {len(rows)} division_area rows")
        for r in rows:
            print(" ", r)
        break
    except Exception as e:
        print(f"Release {rel} failed: {str(e)[:150]}")

print("\n--- 2. Probing OSM Overpass for Nashik boundaries ---")
q = """
[out:json][timeout:30];
(
  relation["boundary"="administrative"]["name"~"Nashik|नाशिक",i](19.85,73.60,20.15,73.95);
);
out tags bb;
"""
try:
    r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, timeout=35)
    print("Overpass status:", r.status_code)
    if r.ok:
        for el in r.json().get("elements", []):
            print(" ", el.get("id"), el.get("tags"), el.get("bounds"))
except Exception as e:
    print("Overpass err:", e)

print("\n--- 3. Probing Copernicus GLO-30 DEM on AWS S3 (no-sign-request) ---")
for tile in [
    "Copernicus_DSM_COG_10_N19_00_E073_00_DEM/Copernicus_DSM_COG_10_N19_00_E073_00_DEM.tif",
    "Copernicus_DSM_COG_10_N20_00_E073_00_DEM/Copernicus_DSM_COG_10_N20_00_E073_00_DEM.tif",
]:
    url = f"https://copernicus-dem-30m.s3.amazonaws.com/{tile}"
    resp = requests.head(url, timeout=15)
    print(tile, "->", resp.status_code, resp.headers.get("Content-Length"))
