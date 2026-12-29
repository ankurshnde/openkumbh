import duckdb, requests

headers = {"User-Agent": "OpenKumbh-DigitalTwin/1.0", "Accept": "application/json"}
q = """
[out:json][timeout:30];
(
  relation["boundary"="administrative"](19.90,73.50,19.96,73.56);
  nwr["name"~"Trimbak|Kushavarta",i](19.925,73.520,19.942,73.540);
);
out tags bb center;
"""
r = requests.post("https://overpass-api.de/api/interpreter", data={"data": q}, headers=headers, timeout=35)
print("Overpass status:", r.status_code)
for el in r.json().get("elements", []):
    t = el.get("tags", {})
    print(" ", el["type"], el["id"], t.get("name"), t.get("boundary") or t.get("building") or t.get("amenity"), el.get("bounds") or el.get("center"))

con = duckdb.connect()
con.execute("INSTALL spatial; LOAD spatial; INSTALL httpfs; LOAD httpfs;")
con.execute("SET s3_region='us-west-2';")
b_cnt = con.execute("""
    SELECT count(*) FROM read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/theme=buildings/type=building/*.parquet', hive_partitioning=1)
    WHERE bbox.xmin <= 73.56 AND bbox.xmax >= 73.50 AND bbox.ymin <= 19.96 AND bbox.ymax >= 19.90
""").fetchone()[0]
c_cnt = con.execute("""
    SELECT count(*) FROM read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/theme=buildings/type=building/*.parquet', hive_partitioning=1)
    WHERE bbox.xmin <= 73.85 AND bbox.xmax >= 73.50 AND bbox.ymin <= 19.98 AND bbox.ymax >= 19.90
""").fetchone()[0]
print(f"Overture Trimbakeshwar bbox buildings: {b_cnt:,}; Nashik-Trimbak corridor bbox buildings: {c_cnt:,}")
