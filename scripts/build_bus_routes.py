"""
Build real OpenStreetMap Citilinc bus route geometry (UTM 43N local metres)
between Nashik Road Station, Dwarka, Ramkund/Panchavati, Tapovan, Anjaneri,
and Trimbakeshwar Bus Depot using Dijkstra shortest paths over the real OSM road graph.

Reads ./Drive Data/ strictly read-only.
Outputs: public/assets/world/overview/citilinc_routes.json
"""
from __future__ import annotations

import heapq
import json
import math
import zipfile
from pathlib import Path

from build_world_foundation import simplify_line, to_local

ROOT = Path(__file__).resolve().parent.parent
DRIVE = ROOT / "Drive Data"
OUT_PATH = ROOT / "public" / "assets" / "world" / "overview" / "citilinc_routes.json"

ALLOWED_HW = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
}

SPEED_WEIGHT = {
    "motorway": 0.72,
    "trunk": 0.78,
    "primary": 0.85,
    "secondary": 0.95,
    "tertiary": 1.05,
    "motorway_link": 0.9,
    "trunk_link": 0.9,
    "primary_link": 0.95,
    "secondary_link": 1.0,
    "tertiary_link": 1.1,
    "unclassified": 1.35,
    "residential": 1.55,
}

# Canonical stops (WGS84 from OSM public_facility_points audit)
STOPS = {
    "nashik_road": {"name": "Nashik Road Station", "lon": 73.84208, "lat": 19.94806},
    "dwarka": {"name": "Dwarka Circle", "lon": 73.79718, "lat": 19.99372},
    "shalimar": {"name": "Shalimar / CBS", "lon": 73.78682, "lat": 20.00053},
    "ramkund": {"name": "Ramkund / Panchavati", "lon": 73.79249, "lat": 20.00726},
    "tapovan": {"name": "Tapovan Depot", "lon": 73.81439, "lat": 20.00827},
    "anjaneri": {"name": "Anjaneri", "lon": 73.58685, "lat": 19.94602},
    "trimbak": {"name": "Trimbakeshwar Bus Depot", "lon": 73.53635, "lat": 19.93815},
}


def build_graph(zf: zipfile.ZipFile) -> tuple[dict[tuple[int, int], list[tuple[tuple[int, int], float, float]]], dict[tuple[int, int], tuple[float, float]]]:
    roads = json.loads(zf.read("roads.geojson"))["features"]
    adj: dict[tuple[int, int], list[tuple[tuple[int, int], float, float]]] = {}
    node_pos: dict[tuple[int, int], tuple[float, float]] = {}

    def nid(x: float, z: float) -> tuple[int, int]:
        # Snap endpoints within ~2m grid to maintain topological junctions across OSM ways
        return (int(round(x / 2.0)), int(round(z / 2.0)))

    for f in roads:
        if f["geometry"]["type"] != "MultiLineString":
            continue
        hw = f["properties"].get("highway") or ""
        if hw not in ALLOWED_HW:
            continue
        wmult = SPEED_WEIGHT.get(hw, 1.3)
        for line in f["geometry"]["coordinates"]:
            pts = [to_local(c[0], c[1]) for c in line]
            for i in range(len(pts) - 1):
                x1, z1 = pts[i]
                x2, z2 = pts[i + 1]
                u = nid(x1, z1)
                v = nid(x2, z2)
                if u == v:
                    continue
                d = math.hypot(x2 - x1, z2 - z1)
                if d < 0.5:
                    continue
                node_pos.setdefault(u, (x1, z1))
                node_pos.setdefault(v, (x2, z2))
                w = d * wmult
                adj.setdefault(u, []).append((v, w, d))
                adj.setdefault(v, []).append((u, w, d))
    return adj, node_pos


def nearest_node(target: tuple[float, float], node_pos: dict[tuple[int, int], tuple[float, float]], adj: dict) -> tuple[int, int]:
    tx, tz = target
    best = None
    best_d = 1e18
    for u, (ux, uz) in node_pos.items():
        if len(adj.get(u, ())) < 1:
            continue
        d = (ux - tx) ** 2 + (uz - tz) ** 2
        if d < best_d:
            best_d = d
            best = u
    assert best is not None
    return best


def shortest_path(
    start: tuple[int, int],
    goal: tuple[int, int],
    adj: dict[tuple[int, int], list[tuple[tuple[int, int], float, float]]],
    node_pos: dict[tuple[int, int], tuple[float, float]],
) -> tuple[list[tuple[float, float]], float]:
    dist = {start: 0.0}
    real_dist = {start: 0.0}
    prev: dict[tuple[int, int], tuple[int, int] | None] = {start: None}
    pq: list[tuple[float, tuple[int, int]]] = [(0.0, start)]

    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18):
            continue
        if u == goal:
            break
        for v, w, seg_m in adj.get(u, ()):
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd
                real_dist[v] = real_dist[u] + seg_m
                prev[v] = u
                heapq.heappush(pq, (nd, v))

    if goal not in prev:
        raise RuntimeError(f"No path found between {start} and {goal}")

    path = []
    cur: tuple[int, int] | None = goal
    while cur is not None:
        path.append(node_pos[cur])
        cur = prev[cur]
    path.reverse()
    return path, real_dist[goal]


def main() -> None:
    geo_zip = DRIVE / "01 - Geography & Terrain" / "openkumbh-basemap-geojson.zip"
    with zipfile.ZipFile(geo_zip) as zf:
        adj, node_pos = build_graph(zf)

    print(f"Road graph built: {len(node_pos)} nodes")

    # Snap stops to nearest connected road node
    snapped: dict[str, tuple[int, int]] = {}
    stop_records = {}
    for sid, info in STOPS.items():
        lx, lz = to_local(info["lon"], info["lat"])
        node = nearest_node((lx, lz), node_pos, adj)
        nx, nz = node_pos[node]
        snapped[sid] = node
        stop_records[sid] = {
            "id": sid,
            "name": info["name"],
            "x": round(nx, 1),
            "z": round(nz, 1),
            "snapErrorM": round(math.hypot(nx - lx, nz - lz), 1),
        }
        print(f"  Stop {sid:12s} snapped ({nx:.0f}, {nz:.0f})m err={stop_records[sid]['snapErrorM']}m")

    route_defs = [
        {
            "id": "C1",
            "name": "C1: Nashik Road ↔ Ramkund",
            "color": "#0d9488",
            "legs": ["nashik_road", "dwarka", "shalimar", "ramkund"],
        },
        {
            "id": "C2",
            "name": "C2: Ramkund ↔ Trimbakeshwar",
            "color": "#e11d48",
            "legs": ["ramkund", "shalimar", "anjaneri", "trimbak"],
        },
        {
            "id": "C3",
            "name": "C3: Ramkund ↔ Tapovan",
            "color": "#2563eb",
            "legs": ["ramkund", "tapovan"],
        },
    ]

    routes_out = []
    for rdef in route_defs:
        full_pts: list[tuple[float, float]] = []
        total_m = 0.0
        leg_stops = []
        for i in range(len(rdef["legs"]) - 1):
            a_id = rdef["legs"][i]
            b_id = rdef["legs"][i + 1]
            if i == 0:
                leg_stops.append({"stopId": a_id, "name": stop_records[a_id]["name"], "distM": 0.0, "x": stop_records[a_id]["x"], "z": stop_records[a_id]["z"]})
            pts, seg_m = shortest_path(snapped[a_id], snapped[b_id], adj, node_pos)
            total_m += seg_m
            if full_pts:
                full_pts.extend(pts[1:])
            else:
                full_pts.extend(pts)
            leg_stops.append({"stopId": b_id, "name": stop_records[b_id]["name"], "distM": round(total_m, 1), "x": stop_records[b_id]["x"], "z": stop_records[b_id]["z"]})

        simp = simplify_line(full_pts, 18.0)
        routes_out.append({
            "id": rdef["id"],
            "name": rdef["name"],
            "color": rdef["color"],
            "realLengthKm": round(total_m / 1000.0, 2),
            "stops": leg_stops,
            "points": simp,
        })
        print(f"  Route {rdef['id']}: {total_m/1000.0:.2f} km real road | {len(simp)} simplified pts")

    payload = {
        "source": "OpenStreetMap real road graph (Dijkstra shortest path, UTM 43N local metres)",
        "stops": list(stop_records.values()),
        "routes": routes_out,
    }
    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
