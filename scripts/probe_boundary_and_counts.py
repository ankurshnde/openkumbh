"""Find NMC boundary in OSM Overpass / open sources and count Overture buildings in Nashik."""
import duckdb
import requests

headers = {
    "User-Agent": "OpenKumbh-DigitalTwin/1.0 (local research)",
    "Accept": "application/json",
}

print("--- 1. Overpass administrative boundaries in Nashik bbox ---")
q = '[out:json][timeout:45];(relation["boundary"="administrative"](19.90,73.65,20.10,73.92););out tags bb;'
try:
    r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=headers, timeout=50)
    print("Overpass status:", r.status_code)
    if r.ok:
        for el in r.json().get("elements", []):
            t = el.get("tags", {})
            print(f"  rel {el['id']}: admin_level={t.get('admin_level')} name={t.get('name')} en={t.get('name:en')} type={t.get('boundary')} bb={el.get('bounds')}")
except Exception as e:
    print("Overpass err:", e)

print("\n--- 2. DuckDB Overture 2026-12-16.0 building count in padded Nashik bbox ---")
con = duckdb.connect()
con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
con.execute("SET s3_region='us-west-2';")
cnt, with_h, with_f = con.execute("""
    SELECT count(*),
           count(height) FILTER (WHERE height IS NOT NULL),
           count(num_floors) FILTER (WHERE num_floors IS NOT NULL)
    FROM read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/theme=buildings/type=building/*.parquet', hive_partitioning=1)
    WHERE bbox.xmin <= 73.920 AND bbox.xmax >= 73.650
      AND bbox.ymin <= 20.100 AND bbox.ymax >= 19.900
""").fetchone()
print(f"Overture buildings in Nashik padded bbox: total={cnt:,}, with_height={with_h:,}, with_num_floors={with_f:,}")
