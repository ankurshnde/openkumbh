"""
Phase 2: Check OSM Overpass and Overture segments for the 66.15 km Nashik Outer Ring Road alignment.
"""
import json
import duckdb
import requests

headers = {"User-Agent": "OpenKumbh-DigitalTwin/1.0", "Accept": "application/json"}
q = """
[out:json][timeout:45];
(
  way["highway"~"proposed|construction|trunk|primary"]["name"~"Ring Road|Parikrama|Outer Ring",i](19.85,73.60,20.15,73.98);
  way["highway"="proposed"](19.85,73.60,20.15,73.98);
  relation["name"~"Ring Road|Parikrama",i](19.85,73.60,20.15,73.98);
);
out tags bb;
"""
try:
    r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=headers, timeout=50)
    print("Overpass status:", r.status_code)
    els = r.json().get("elements", []) if r.ok else []
    print(f"Found {len(els)} OSM elements:")
    for el in els[:25]:
        print(" ", el["type"], el["id"], el.get("tags", {}).get("name"), el.get("tags", {}).get("highway"), el.get("bounds"))
except Exception as e:
    print("Overpass error:", e)

print("\n--- Checking local Overture segments for Ring Road / Parikrama ---")
con = duckdb.connect()
rows = con.execute("""
    SELECT id, subtype, class, names.primary AS name
    FROM read_parquet('geospatial-data/raw/overture/overture_segments.parquet')
    WHERE names.primary ILIKE '%ring road%' OR names.primary ILIKE '%parikrama%'
""").fetchall()
print(f"Found {len(rows)} Overture segments:")
for row in rows[:20]:
    print(" ", row)
