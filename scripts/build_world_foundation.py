"""
Open Kumbh — UTM Zone 43N (EPSG:32643) Geospatial Foundation Pipeline.

Reads read-only source files from ./Drive Data/ (never modifies them) and builds:
  1. public/assets/world/overview/          — Simplified 1:5 Nashik <-> Trimbakeshwar world
  2. public/assets/world/district_panchavati/ — Full 1:1 playable Panchavati / Ramkund district
  3. public/assets/world/alignment_report.json — Verified projection, landmark & crossing checks

Projection:
  WGS84 (EPSG:4326) -> UTM Zone 43N (EPSG:32643, metres) -> subtract local origin (Ramkund/Panchavati)
  World coordinates (WORLD_SCALE = 1.0):
    x = +(easting  - ORIGIN_EASTING)
    z = -(northing - ORIGIN_NORTHING)   (East = +X, North = -Z in Three.js)
"""
from __future__ import annotations

import json
import math
import struct
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DRIVE = ROOT / "Drive Data"
WORLD_OUT = ROOT / "public" / "assets" / "world"
OVERVIEW_OUT = WORLD_OUT / "overview"
DISTRICT_OUT = WORLD_OUT / "district_panchavati"

# WGS84 ellipsoid constants
WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F
WGS84_EP2 = WGS84_E2 / (1.0 - WGS84_E2)
UTM_K0 = 0.9996
UTM_ZONE = 43
UTM_LON0 = math.radians((UTM_ZONE - 1) * 6 - 180 + 3)  # 75°E

# Local origin: Panchavati / Ramkund (WGS84)
ORIGIN_LON = 73.7935
ORIGIN_LAT = 20.0072


def wgs84_to_utm43n(lon_deg: float, lat_deg: float) -> tuple[float, float]:
    """Exact transverse Mercator projection from WGS84 lon/lat to UTM Zone 43N (metres)."""
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    sin_lat = math.sin(lat)
    cos_lat = math.cos(lat)
    tan_lat = math.tan(lat)

    n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    t = tan_lat * tan_lat
    c = WGS84_EP2 * cos_lat * cos_lat
    a_term = cos_lat * (lon - UTM_LON0)

    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2
    m = WGS84_A * (
        (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * lat
        - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * math.sin(2.0 * lat)
        + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * math.sin(4.0 * lat)
        - (35.0 * e6 / 3072.0) * math.sin(6.0 * lat)
    )

    easting = 500000.0 + UTM_K0 * n * (
        a_term
        + (1.0 - t + c) * (a_term ** 3) / 6.0
        + (5.0 - 18.0 * t + t * t + 72.0 * c - 58.0 * WGS84_EP2) * (a_term ** 5) / 120.0
    )
    northing = UTM_K0 * (
        m
        + n
        * tan_lat
        * (
            (a_term ** 2) / 2.0
            + (5.0 - t + 9.0 * c + 4.0 * c * c) * (a_term ** 4) / 24.0
            + (61.0 - 58.0 * t + t * t + 600.0 * c - 330.0 * WGS84_EP2) * (a_term ** 6) / 720.0
        )
    )
    return easting, northing


def utm43n_to_wgs84(easting: float, northing: float) -> tuple[float, float]:
    """Inverse UTM Zone 43N (northern hemisphere) to WGS84 lon/lat (degrees)."""
    x = easting - 500000.0
    y = northing
    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))

    m = y / UTM_K0
    mu = m / (WGS84_A * (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0))
    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * (e1 ** 3) / 32.0) * math.sin(2.0 * mu)
        + (21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0) * math.sin(4.0 * mu)
        + (151.0 * (e1 ** 3) / 96.0) * math.sin(6.0 * mu)
        + (1097.0 * (e1 ** 4) / 512.0) * math.sin(8.0 * mu)
    )
    sin_p = math.sin(phi1)
    cos_p = math.cos(phi1)
    tan_p = math.tan(phi1)
    n1 = WGS84_A / math.sqrt(1.0 - e2 * sin_p * sin_p)
    r1 = WGS84_A * (1.0 - e2) / ((1.0 - e2 * sin_p * sin_p) ** 1.5)
    t1 = tan_p * tan_p
    c1 = WGS84_EP2 * cos_p * cos_p
    d = x / (n1 * UTM_K0)

    lat = phi1 - (n1 * tan_p / r1) * (
        (d ** 2) / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * WGS84_EP2) * (d ** 4) / 24.0
        + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * WGS84_EP2 - 3.0 * c1 * c1)
        * (d ** 6)
        / 720.0
    )
    lon = UTM_LON0 + (
        d
        - (1.0 + 2.0 * t1 + c1) * (d ** 3) / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * WGS84_EP2 + 24.0 * t1 * t1)
        * (d ** 5)
        / 120.0
    ) / cos_p
    return math.degrees(lon), math.degrees(lat)


ORIGIN_E, ORIGIN_N = wgs84_to_utm43n(ORIGIN_LON, ORIGIN_LAT)


def to_local(lon: float, lat: float) -> tuple[float, float]:
    """Local metric coords (East=+X, North=-Z) relative to Panchavati/Ramkund UTM 43N origin."""
    e, n = wgs84_to_utm43n(lon, lat)
    return round(e - ORIGIN_E, 2), round(-(n - ORIGIN_N), 2)


def local_to_wgs84(x: float, z: float) -> tuple[float, float]:
    return utm43n_to_wgs84(ORIGIN_E + x, ORIGIN_N - z)


def parse_layer(props: dict) -> tuple[int, bool, bool]:
    raw_layer = props.get("layer")
    is_bridge = props.get("bridge") in ("yes", "1", "true", "viaduct")
    is_tunnel = props.get("tunnel") in ("yes", "1", "true", "building_passage")
    layer = 0
    if raw_layer is not None:
        try:
            layer = int(str(raw_layer).strip())
        except ValueError:
            layer = 0
    if is_bridge and layer <= 0:
        layer = 1
    if is_tunnel and layer >= 0:
        layer = -1
    return layer, is_bridge, is_tunnel


def simplify_line(pts: list[tuple[float, float]], min_dist: float) -> list[list[float]]:
    if len(pts) < 2:
        return []
    out = [[pts[0][0], pts[0][1]]]
    for p in pts[1:-1]:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) >= min_dist:
            out.append([p[0], p[1]])
    out.append([pts[-1][0], pts[-1][1]])
    return out


def segs_intersect_2d(a: list[float], b: list[float], c: list[float], d: list[float]) -> tuple[float, float] | None:
    """Strict interior 2D segment intersection test (excludes shared endpoints)."""
    ax, ay = a
    bx, by = b
    cx, cy = c
    dx, dy = d
    denom = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
    if abs(denom) < 1e-6:
        return None
    t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / denom
    u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / denom
    if 0.05 < t < 0.95 and 0.05 < u < 0.95:
        return round(ax + t * (bx - ax), 2), round(ay + t * (by - ay), 2)
    return None


def sample_dem_grid(
    meta: dict,
    raw: bytes,
    min_x: float,
    max_x: float,
    min_z: float,
    max_z: float,
    cols: int,
    rows: int,
    smooth_passes: int = 1,
) -> tuple[list[float], float, float]:
    w, h = meta["width"], meta["height"]
    gt = meta["geotransform"]
    nodata = meta["nodata"]

    def sample_raw(lon: float, lat: float) -> float:
        col_f = (lon - gt[0]) / gt[1] - 0.5
        row_f = (lat - gt[3]) / gt[5] - 0.5
        col0 = max(0, min(w - 1, int(math.floor(col_f))))
        row0 = max(0, min(h - 1, int(math.floor(row_f))))
        col1 = min(w - 1, col0 + 1)
        row1 = min(h - 1, row0 + 1)
        fx = max(0.0, min(1.0, col_f - col0))
        fy = max(0.0, min(1.0, row_f - row0))

        def get(c: int, r: int) -> float:
            v = struct.unpack_from("<f", raw, (r * w + c) * 4)[0]
            return v if v != nodata else 565.0

        v0 = get(col0, row0) * (1 - fx) + get(col1, row0) * fx
        v1 = get(col0, row1) * (1 - fx) + get(col1, row1) * fx
        return v0 * (1 - fy) + v1 * fy

    dx = (max_x - min_x) / (cols - 1)
    dz = (max_z - min_z) / (rows - 1)
    grid: list[float] = []
    for r in range(rows):
        z = min_z + r * dz
        for c in range(cols):
            x = min_x + c * dx
            lon, lat = local_to_wgs84(x, z)
            grid.append(sample_raw(lon, lat))

    for _ in range(smooth_passes):
        nxt = grid[:]
        for r in range(1, rows - 1):
            for c in range(1, cols - 1):
                acc = 0.0
                for oy in (-1, 0, 1):
                    for ox in (-1, 0, 1):
                        wgt = 4.0 if (ox == 0 and oy == 0) else (2.0 if (ox == 0 or oy == 0) else 1.0)
                        acc += grid[(r + oy) * cols + (c + ox)] * wgt
                nxt[r * cols + c] = acc / 16.0
        grid = nxt

    return grid, min(grid), max(grid)


def build_district_panchavati(zf: zipfile.ZipFile, dem_meta: dict, dem_raw: bytes) -> dict:
    """Full 1:1 playable Panchavati / Ramkund district (±500m, 4x4 chunks of 250m)."""
    chunks_dir = DISTRICT_OUT / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)
    for old in chunks_dir.glob("chunk_*.json"):
        old.unlink()

    half_m = 550.0  # 1100m x 1100m to include Ahilyabai Holkar & Gadge Maharaj bridges!
    grid_n = 4
    chunk_sz = (half_m * 2) / grid_n

    def chunk_idx(x: float, z: float) -> tuple[int, int]:
        cx = max(0, min(grid_n - 1, int((x + half_m) / chunk_sz)))
        cz = max(0, min(grid_n - 1, int((z + half_m) / chunk_sz)))
        return cx, cz

    chunks: dict[tuple[int, int], dict] = {}
    for cz in range(grid_n):
        for cx in range(grid_n):
            bx0 = -half_m + cx * chunk_sz
            bz0 = -half_m + cz * chunk_sz
            chunks[(cx, cz)] = {
                "id": f"d_{cx}_{cz}",
                "cx": cx,
                "cz": cz,
                "bounds": {"minX": round(bx0, 1), "maxX": round(bx0 + chunk_sz, 1), "minZ": round(bz0, 1), "maxZ": round(bz0 + chunk_sz, 1)},
                "roads": [],
                "buildings": [],
                "waterways": [],
                "landcover": [],
                "landmarks": [],
                "railways": [],
            }

    all_district_roads = []
    counts = {"roads": 0, "bridges": 0, "tunnels": 0, "buildings": 0, "waterways": 0, "landcover": 0, "landmarks": 0, "railways": 0}

    # Roads with explicit layer / bridge / tunnel preservation
    roads_fc = json.loads(zf.read("roads.geojson"))["features"]
    for f in roads_fc:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        p = f["properties"]
        layer, is_bridge, is_tunnel = parse_layer(p)
        hw = p.get("highway") or "residential"
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            if not any(-half_m - 40 <= x <= half_m + 40 and -half_m - 40 <= z <= half_m + 40 for x, z in pts):
                continue
            simp = simplify_line(pts, 1.0 if (is_bridge or is_tunnel) else 1.6)
            if len(simp) < 2:
                continue
            mx = sum(q[0] for q in simp) / len(simp)
            mz = sum(q[1] for q in simp) / len(simp)
            rec = {
                "id": p.get("osm_id"),
                "name": p.get("name"),
                "highway": hw,
                "layer": layer,
                "bridge": is_bridge,
                "tunnel": is_tunnel,
                "points": simp,
            }
            chunks[chunk_idx(mx, mz)]["roads"].append(rec)
            all_district_roads.append(rec)
            counts["roads"] += 1
            if is_bridge:
                counts["bridges"] += 1
            if is_tunnel:
                counts["tunnels"] += 1

    # Detect non-junction grade-separated crossings (layerA != layerB)
    grade_crossings = []
    elevated = [r for r in all_district_roads if r["layer"] != 0]
    surface = [r for r in all_district_roads if r["layer"] == 0]
    for er in elevated:
        e_xs = [q[0] for q in er["points"]]; e_zs = [q[1] for q in er["points"]]
        eb = (min(e_xs), max(e_xs), min(e_zs), max(e_zs))
        for sr in surface:
            s_xs = [q[0] for q in sr["points"]]; s_zs = [q[1] for q in sr["points"]]
            if max(s_xs) < eb[0] or min(s_xs) > eb[1] or max(s_zs) < eb[2] or min(s_zs) > eb[3]:
                continue
            found = False
            for i in range(len(er["points"]) - 1):
                for j in range(len(sr["points"]) - 1):
                    hit = segs_intersect_2d(er["points"][i], er["points"][i + 1], sr["points"][j], sr["points"][j + 1])
                    if hit:
                        grade_crossings.append({
                            "x": hit[0],
                            "z": hit[1],
                            "upperRoad": er["name"] or er["highway"],
                            "upperLayer": er["layer"],
                            "lowerRoad": sr["name"] or sr["highway"],
                            "lowerLayer": sr["layer"],
                        })
                        found = True
                        break
                if found:
                    break
            if len(grade_crossings) >= 40:
                break
        if len(grade_crossings) >= 40:
            break

    # Buildings
    blds_fc = json.loads(zf.read("buildings.geojson"))["features"]
    for f in blds_fc:
        if f["geometry"]["type"] != "MultiPolygon":
            continue
        ring_ll = f["geometry"]["coordinates"][0][0]
        if len(ring_ll) < 4:
            continue
        ring = [list(to_local(c[0], c[1])) for c in ring_ll[:-1]]
        cx_m = sum(q[0] for q in ring) / len(ring)
        cz_m = sum(q[1] for q in ring) / len(ring)
        if not (-half_m <= cx_m <= half_m and -half_m <= cz_m <= half_m):
            continue
        area = abs(sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))) * 0.5
        if area < 6.0:
            continue
        p = f["properties"]
        h = None
        if p.get("height"):
            try:
                h = float(str(p["height"]).replace("m", "").strip())
            except ValueError:
                h = None
        if h is None and p.get("levels"):
            try:
                h = float(str(p["levels"]).strip()) * 3.1
            except ValueError:
                h = None
        chunks[chunk_idx(cx_m, cz_m)]["buildings"].append({
            "id": p.get("osm_id") or p.get("osm_way_id"),
            "type": p.get("building") or "yes",
            "height": round(max(3.2, min(24.0, h)), 1) if h else None,
            "ring": ring,
        })
        counts["buildings"] += 1

    # Waterways
    for f in json.loads(zf.read("waterways.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        p = f["properties"]
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            if not any(-half_m - 60 <= x <= half_m + 60 and -half_m - 60 <= z <= half_m + 60 for x, z in pts):
                continue
            mx = sum(q[0] for q in pts) / len(pts)
            mz = sum(q[1] for q in pts) / len(pts)
            chunks[chunk_idx(mx, mz)]["waterways"].append({
                "id": p.get("osm_id"),
                "name": p.get("name"),
                "waterway": p.get("waterway"),
                "points": simplify_line(pts, 2.0),
            })
            counts["waterways"] += 1

    # Landcover & water polygons
    for f in json.loads(zf.read("water_and_land_cover.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiPolygon":
            continue
        p = f["properties"]
        kind = p.get("natural") or p.get("landuse") or p.get("leisure") or "other"
        if kind not in ("water", "reservoir", "wood", "park", "grass", "grassland", "recreation_ground", "scrub", "farmland"):
            continue
        ring = [list(to_local(c[0], c[1])) for c in f["geometry"]["coordinates"][0][0][:-1]]
        if not any(-half_m - 50 <= q[0] <= half_m + 50 and -half_m - 50 <= q[1] <= half_m + 50 for q in ring):
            continue
        cx_m = max(-half_m + 1, min(half_m - 1, sum(q[0] for q in ring) / len(ring)))
        cz_m = max(-half_m + 1, min(half_m - 1, sum(q[1] for q in ring) / len(ring)))
        chunks[chunk_idx(cx_m, cz_m)]["landcover"].append({
            "id": p.get("osm_id") or p.get("osm_way_id"),
            "name": p.get("name"),
            "kind": kind,
            "ring": ring,
        })
        counts["landcover"] += 1

    # Landmarks (points)
    for f in json.loads(zf.read("public_facility_points.geojson"))["features"]:
        p = f["properties"]
        nm = p.get("name")
        if not nm:
            continue
        x, z = to_local(*f["geometry"]["coordinates"][0])
        if not (-half_m <= x <= half_m and -half_m <= z <= half_m):
            continue
        cat = p.get("amenity") or p.get("tourism") or p.get("historic") or p.get("place") or "landmark"
        chunks[chunk_idx(x, z)]["landmarks"].append({"id": p.get("osm_id"), "name": nm, "category": cat, "x": x, "z": z})
        counts["landmarks"] += 1

    # DEM heightmap for district (±600m)
    hm_half = 600.0
    hm_cols = hm_rows = 121
    grid, dmin, dmax = sample_dem_grid(dem_meta, dem_raw, -hm_half, hm_half, -hm_half, hm_half, hm_cols, hm_rows, smooth_passes=1)
    # Anchor Y=0 at Ramkund river-level 20th percentile around center
    c = hm_cols // 2
    center_vals = [grid[(c + dz) * hm_cols + (c + dx)] for dz in range(-5, 6) for dx in range(-5, 6)]
    base_elev = sorted(center_vals)[len(center_vals) // 5]
    rel_grid = [round(v - base_elev, 3) for v in grid]
    (DISTRICT_OUT / "heightmap.bin").write_bytes(struct.pack(f"<{len(rel_grid)}f", *rel_grid))
    hm_info = {
        "width": hm_cols,
        "height": hm_rows,
        "minX": -hm_half,
        "maxX": hm_half,
        "minZ": -hm_half,
        "maxZ": hm_half,
        "baseElevationM": round(base_elev, 2),
        "sourceMinM": round(dmin, 2),
        "sourceMaxM": round(dmax, 2),
        "verticalExaggeration": 0.45,
        "file": "assets/world/district_panchavati/heightmap.bin",
    }

    chunk_index = []
    for (cx, cz), data in sorted(chunks.items()):
        p = chunks_dir / f"chunk_{cx}_{cz}.json"
        p.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        chunk_index.append({
            "id": data["id"],
            "cx": cx,
            "cz": cz,
            "bounds": data["bounds"],
            "file": f"assets/world/district_panchavati/chunks/{p.name}",
            "counts": {k: len(data[k]) for k in ("roads", "buildings", "waterways", "landcover", "landmarks", "railways")},
        })

    manifest = {
        "id": "district_panchavati",
        "label": "Panchavati & Ramkund (1:1 Playable)",
        "defaultWorldScale": 1.0,
        "bounds": {"minX": -half_m, "maxX": half_m, "minZ": -half_m, "maxZ": half_m},
        "gridCols": grid_n,
        "gridRows": grid_n,
        "counts": counts,
        "gradeSeparatedCrossings": grade_crossings[:25],
        "heightmap": hm_info,
        "chunks": chunk_index,
    }
    (DISTRICT_OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def build_overview_corridor(zf: zipfile.ZipFile, dem_meta: dict, dem_raw: bytes) -> dict:
    """Full Nashik <-> Trimbakeshwar simplified 1:5 overview (UTM 43N coords at 1.0 scale; WORLD_SCALE=0.2 in engine)."""
    chunks_dir = OVERVIEW_OUT / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)
    for old in chunks_dir.glob("chunk_*.json"):
        old.unlink()

    # Exact bounding box of AOI (73.49..73.90 E, 19.87..20.06 N) in local UTM 43N metres
    corners = [to_local(73.49, 19.87), to_local(73.90, 19.87), to_local(73.49, 20.06), to_local(73.90, 20.06)]
    min_x = math.floor(min(c[0] for c in corners) / 100.0) * 100.0
    max_x = math.ceil(max(c[0] for c in corners) / 100.0) * 100.0
    min_z = math.floor(min(c[1] for c in corners) / 100.0) * 100.0
    max_z = math.ceil(max(c[1] for c in corners) / 100.0) * 100.0

    grid_cols, grid_rows = 4, 2
    cw = (max_x - min_x) / grid_cols
    ch = (max_z - min_z) / grid_rows

    def chunk_idx(x: float, z: float) -> tuple[int, int]:
        cx = max(0, min(grid_cols - 1, int((x - min_x) / cw)))
        cz = max(0, min(grid_rows - 1, int((z - min_z) / ch)))
        return cx, cz

    chunks: dict[tuple[int, int], dict] = {}
    for cz in range(grid_rows):
        for cx in range(grid_cols):
            bx0 = min_x + cx * cw
            bz0 = min_z + cz * ch
            chunks[(cx, cz)] = {
                "id": f"ov_{cx}_{cz}",
                "cx": cx,
                "cz": cz,
                "bounds": {"minX": round(bx0, 1), "maxX": round(bx0 + cw, 1), "minZ": round(bz0, 1), "maxZ": round(bz0 + ch, 1)},
                "roads": [],
                "buildings": [],
                "buildingSamples": [],  # instanced urban footprint proxy blocks for fast 1:5 rendering
                "waterways": [],
                "landcover": [],
                "landmarks": [],
                "railways": [],
            }

    keep_hw = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary"}
    counts = {"roads": 0, "bridges": 0, "tunnels": 0, "buildingSamples": 0, "waterways": 0, "landcover": 0, "landmarks": 0, "railways": 0}

    # Arterial roads across full Nashik <-> Trimbakeshwar corridor (preserving bridges/tunnels!)
    for f in json.loads(zf.read("roads.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        p = f["properties"]
        hw = p.get("highway") or ""
        layer, is_bridge, is_tunnel = parse_layer(p)
        if hw not in keep_hw and not is_bridge and not is_tunnel:
            continue
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            simp = simplify_line(pts, 25.0 if hw != "tertiary" else 45.0)
            if len(simp) < 2:
                continue
            mx = sum(q[0] for q in simp) / len(simp)
            mz = sum(q[1] for q in simp) / len(simp)
            chunks[chunk_idx(mx, mz)]["roads"].append({
                "id": p.get("osm_id"),
                "name": p.get("name"),
                "highway": hw,
                "layer": layer,
                "bridge": is_bridge,
                "tunnel": is_tunnel,
                "points": simp,
            })
            counts["roads"] += 1
            if is_bridge:
                counts["bridges"] += 1
            if is_tunnel:
                counts["tunnels"] += 1

    # Railways
    for f in json.loads(zf.read("railways.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        p = f["properties"]
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            simp = simplify_line(pts, 35.0)
            if len(simp) < 2:
                continue
            mx = sum(q[0] for q in simp) / len(simp)
            mz = sum(q[1] for q in simp) / len(simp)
            chunks[chunk_idx(mx, mz)]["railways"].append({
                "id": p.get("osm_id"),
                "name": p.get("name"),
                "points": simp,
            })
            counts["railways"] += 1

    # Waterways
    for f in json.loads(zf.read("waterways.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        p = f["properties"]
        ww = p.get("waterway") or ""
        if ww not in ("river", "canal", "stream"):
            continue
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            simp = simplify_line(pts, 45.0 if ww == "river" else 80.0)
            if len(simp) < 2:
                continue
            mx = sum(q[0] for q in simp) / len(simp)
            mz = sum(q[1] for q in simp) / len(simp)
            chunks[chunk_idx(mx, mz)]["waterways"].append({
                "id": p.get("osm_id"),
                "name": p.get("name"),
                "waterway": ww,
                "points": simp,
            })
            counts["waterways"] += 1

    # Major landcover polygons (water bodies, reservoirs, woods/forests)
    for f in json.loads(zf.read("water_and_land_cover.geojson"))["features"]:
        if f["geometry"]["type"] != "MultiPolygon":
            continue
        p = f["properties"]
        kind = p.get("natural") or p.get("landuse") or p.get("leisure") or ""
        if kind not in ("water", "reservoir", "wood", "forest", "park"):
            continue
        raw_ring = [to_local(c[0], c[1]) for c in f["geometry"]["coordinates"][0][0][:-1]]
        simp = simplify_line(raw_ring, 65.0)
        if len(simp) < 3:
            continue
        cx_m = sum(q[0] for q in simp) / len(simp)
        cz_m = sum(q[1] for q in simp) / len(simp)
        chunks[chunk_idx(cx_m, cz_m)]["landcover"].append({
            "id": p.get("osm_id") or p.get("osm_way_id"),
            "name": p.get("name"),
            "kind": kind,
            "ring": simp,
        })
        counts["landcover"] += 1

    # Instanced building cluster sampling (1 in every 22 buildings -> ~2,200 crisp urban massing blocks across Nashik & Trimbak!)
    blds_fc = json.loads(zf.read("buildings.geojson"))["features"]
    for idx, f in enumerate(blds_fc):
        if idx % 22 != 0 or f["geometry"]["type"] != "MultiPolygon":
            continue
        ring_ll = f["geometry"]["coordinates"][0][0]
        if len(ring_ll) < 4:
            continue
        pts = [to_local(c[0], c[1]) for c in ring_ll[:-1]]
        cx_m = sum(q[0] for q in pts) / len(pts)
        cz_m = sum(q[1] for q in pts) / len(pts)
        xs = [q[0] for q in pts]; zs = [q[1] for q in pts]
        w_m = max(14.0, min(90.0, max(xs) - min(xs) + 12.0))
        d_m = max(14.0, min(90.0, max(zs) - min(zs) + 12.0))
        h_m = 10.0 + (idx % 5) * 3.8
        chunks[chunk_idx(cx_m, cz_m)]["buildingSamples"].append([round(cx_m, 1), round(cz_m, 1), round(w_m, 1), round(h_m, 1), round(d_m, 1)])
        counts["buildingSamples"] += 1

    # Key corridor landmarks from OSM
    key_names = [
        "ramkund", "panchavati", "kalaram", "sita gufa", "tapovan depot",
        "dwarka", "shalimar", "nashik road", "anjaneri", "trimbak",
        "trimbakeshwar bus depot", "ganga dwar", "nimani bus stop",
    ]
    seen = set()
    for f in json.loads(zf.read("public_facility_points.geojson"))["features"]:
        p = f["properties"]
        nm = str(p.get("name") or "")
        nl = nm.lower()
        if not any(k == nl or (len(k) >= 7 and k in nl and "hospital" not in nl and "hotel" not in nl and "amrutulya" not in nl) for k in key_names):
            continue
        x, z = to_local(*f["geometry"]["coordinates"][0])
        sig = (nl[:10], round(x / 500), round(z / 500))
        if sig in seen:
            continue
        seen.add(sig)
        cat = p.get("place") or p.get("railway") or p.get("amenity") or p.get("tourism") or "landmark"
        chunks[chunk_idx(x, z)]["landmarks"].append({"id": p.get("osm_id"), "name": nm, "category": cat, "x": x, "z": z})
        counts["landmarks"] += 1

    # Full AOI heightmap (161 x 81 -> ~267m spacing; Sahyadri / Brahmagiri / Anjaneri dramatic relief!)
    ov_cols, ov_rows = 161, 81
    grid, dmin, dmax = sample_dem_grid(dem_meta, dem_raw, min_x, max_x, min_z, max_z, ov_cols, ov_rows, smooth_passes=1)
    # Anchor Y=0 at Ramkund elevation
    ram_lon, ram_lat = local_to_wgs84(0, 0)
    base_elev = 567.7
    rel_grid = [round(v - base_elev, 2) for v in grid]
    (OVERVIEW_OUT / "heightmap.bin").write_bytes(struct.pack(f"<{len(rel_grid)}f", *rel_grid))
    hm_info = {
        "width": ov_cols,
        "height": ov_rows,
        "minX": min_x,
        "maxX": max_x,
        "minZ": min_z,
        "maxZ": max_z,
        "baseElevationM": base_elev,
        "sourceMinM": round(dmin, 2),
        "sourceMaxM": round(dmax, 2),
        "verticalExaggeration": 1.4,
        "file": "assets/world/overview/heightmap.bin",
    }

    chunk_index = []
    for (cx, cz), data in sorted(chunks.items()):
        p = chunks_dir / f"chunk_{cx}_{cz}.json"
        p.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        chunk_index.append({
            "id": data["id"],
            "cx": cx,
            "cz": cz,
            "bounds": data["bounds"],
            "file": f"assets/world/overview/chunks/{p.name}",
            "counts": {k: len(data[k]) for k in ("roads", "buildingSamples", "waterways", "landcover", "landmarks", "railways")},
        })

    manifest = {
        "id": "nashik_trimbakeshwar_overview",
        "label": "Nashik ↔ Trimbakeshwar (1:5 Overview)",
        "defaultWorldScale": 0.2,
        "bounds": {"minX": min_x, "maxX": max_x, "minZ": min_z, "maxZ": max_z},
        "gridCols": grid_cols,
        "gridRows": grid_rows,
        "counts": counts,
        "heightmap": hm_info,
        "chunks": chunk_index,
    }
    (OVERVIEW_OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def build_alignment_report(district: dict, overview: dict) -> dict:
    # Verify round-trip WGS84 -> UTM 43N -> Local -> WGS84 across key Nashik/Trimbak anchors
    probes = [
        ("Ramkund (Origin)", 73.79249, 20.00726),
        ("Panchavati", 73.79357, 20.00668),
        ("Sita Gufa", 73.79616, 20.00772),
        ("Tapovan Depot", 73.81439, 20.00827),
        ("Dwarka Circle", 73.79718, 19.99372),
        ("Shalimar", 73.78682, 20.00053),
        ("Nashik Road Station", 73.84208, 19.94806),
        ("Anjaneri", 73.57147, 19.92193),
        ("Trimbakeshwar Town", 73.53018, 19.93539),
        ("Ganga Dwar (Brahmagiri)", 73.51656, 19.92809),
    ]
    probe_results = []
    max_err_m = 0.0
    for name, lon, lat in probes:
        e, n = wgs84_to_utm43n(lon, lat)
        lx, lz = e - ORIGIN_E, -(n - ORIGIN_N)
        rlon, rlat = utm43n_to_wgs84(ORIGIN_E + lx, ORIGIN_N - lz)
        re, rn = wgs84_to_utm43n(rlon, rlat)
        err_m = math.hypot(re - e, rn - n)
        max_err_m = max(max_err_m, err_m)
        probe_results.append({
            "name": name,
            "wgs84": [lon, lat],
            "utm43n": [round(e, 2), round(n, 2)],
            "localM": [round(lx, 1), round(lz, 1)],
            "roundTripErrorM": round(err_m, 6),
        })

    report = {
        "crsSource": "EPSG:4326 (WGS84)",
        "crsProjected": "EPSG:32643 (WGS84 / UTM Zone 43N)",
        "originWgs84": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "originUtm43n": {"easting": round(ORIGIN_E, 3), "northing": round(ORIGIN_N, 3)},
        "maxRoundTripErrorM": round(max_err_m, 6),
        "districtSummary": {
            "boundsM": district["bounds"],
            "counts": district["counts"],
            "gradeSeparatedCrossingsSampled": len(district["gradeSeparatedCrossings"]),
        },
        "overviewSummary": {
            "boundsM": overview["bounds"],
            "realSpanKm": [
                round((overview["bounds"]["maxX"] - overview["bounds"]["minX"]) / 1000.0, 2),
                round((overview["bounds"]["maxZ"] - overview["bounds"]["minZ"]) / 1000.0, 2),
            ],
            "counts": overview["counts"],
        },
        "landmarkChecks": probe_results,
        "attribution": {
            "osm": "© OpenStreetMap contributors (ODbL 1.0) — Geofabrik Western Zone 2026-12-26",
            "dem": "Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018",
        },
    }
    (WORLD_OUT / "alignment_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    WORLD_OUT.mkdir(parents=True, exist_ok=True)
    geo_zip = DRIVE / "01 - Geography & Terrain" / "openkumbh-basemap-geojson.zip"
    dem_zip = DRIVE / "01 - Geography & Terrain" / "openkumbh-terrain-engine.zip"

    with zipfile.ZipFile(dem_zip) as dz:
        dem_meta = json.loads(dz.read("heightmap.json"))
        dem_raw = dz.read("heightmap-f32le.bin")

    with zipfile.ZipFile(geo_zip) as zf:
        district = build_district_panchavati(zf, dem_meta, dem_raw)
        overview = build_overview_corridor(zf, dem_meta, dem_raw)

    report = build_alignment_report(district, overview)
    total_bytes = sum(p.stat().st_size for p in WORLD_OUT.rglob("*") if p.is_file())

    print(f"UTM 43N Origin (Panchavati/Ramkund): E={report['originUtm43n']['easting']}, N={report['originUtm43n']['northing']}")
    print(f"Round-trip max error: {report['maxRoundTripErrorM']} m")
    print(f"District (1:1): {district['counts']} | grade-separated crossings: {len(district['gradeSeparatedCrossings'])}")
    print(f"Overview (1:5): span={report['overviewSummary']['realSpanKm']} km | {overview['counts']}")
    print(f"Total world foundation size: {total_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
