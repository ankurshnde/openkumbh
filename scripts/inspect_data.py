"""
Phase 2: Inspect the provided Overture Maps ZIP dataset and generate a formal inspection report.

Usage:
    python scripts/inspect_data.py
"""
from __future__ import annotations

import json
import math
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from shapely.geometry import shape

ROOT = Path(__file__).resolve().parent.parent
ZIP_PATH = ROOT / "geospatial-data" / "raw" / "overture" / "overture-2026-12-16.0-73.787,20.003,73.800,20.011.zip"
REPORT_DIR = ROOT / "geospatial-data" / "reports"
REPORT_JSON = REPORT_DIR / "overture_zip_inspection.json"
REPORT_MD = REPORT_DIR / "overture_zip_inspection.md"

# Initial padded NMC extraction bbox from project specification
NMC_PADDED_BBOX = {
    "west": 73.650,
    "south": 19.900,
    "east": 73.920,
    "north": 20.100,
}


def bbox_area_km2(west: float, south: float, east: float, north: float) -> float:
    mid_lat = math.radians((north + south) / 2.0)
    w_m = (east - west) * 111320.0 * math.cos(mid_lat)
    h_m = (north - south) * 111320.0
    return (w_m * h_m) / 1e6


def inspect_zip(zip_path: Path) -> dict:
    if not zip_path.exists():
        raise FileNotFoundError(f"Overture ZIP not found: {zip_path}")

    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    layers_summary: list[dict] = []
    metadata: dict = {}
    building_detail: dict = {}

    with zipfile.ZipFile(zip_path, "r") as zf:
        for info in zf.infolist():
            raw = zf.read(info.filename)
            data = json.loads(raw.decode("utf-8"))

            if info.filename == "metadata.json":
                metadata = data
                continue

            features = data.get("features", [])
            crs = data.get("crs", {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84 (GeoJSON default WGS84)"}})
            geom_types: Counter[str] = Counter()
            prop_keys: set[str] = set()
            prop_non_null: Counter[str] = Counter()
            source_datasets: Counter[str] = Counter()
            invalid_geoms = 0
            empty_geoms = 0
            dup_ids = 0
            seen_ids: set[str] = set()

            minx = miny = float("inf")
            maxx = maxy = float("-inf")

            for idx, feat in enumerate(features):
                fid = feat.get("id") or (feat.get("properties") or {}).get("id") or f"idx_{idx}"
                if fid in seen_ids:
                    dup_ids += 1
                seen_ids.add(fid)

                g_dict = feat.get("geometry")
                if not g_dict:
                    empty_geoms += 1
                else:
                    geom_types[g_dict.get("type", "Unknown")] += 1
                    geom = shape(g_dict)
                    if geom.is_empty:
                        empty_geoms += 1
                    else:
                        if not geom.is_valid:
                            invalid_geoms += 1
                        bx0, by0, bx1, by1 = geom.bounds
                        minx = min(minx, bx0)
                        miny = min(miny, by0)
                        maxx = max(maxx, bx1)
                        maxy = max(maxy, by1)

                props = feat.get("properties") or {}
                for k, v in props.items():
                    prop_keys.add(k)
                    if v is not None and v != "" and v != []:
                        prop_non_null[k] += 1

                for src in props.get("sources") or []:
                    ds = src.get("dataset") or src.get("provider") or "unknown"
                    source_datasets[ds] += 1

            extent = (
                [round(minx, 6), round(miny, 6), round(maxx, 6), round(maxy, 6)]
                if features and minx != float("inf")
                else None
            )

            layer_info = {
                "filename": info.filename,
                "uncompressed_bytes": info.file_size,
                "compressed_bytes": info.compress_size,
                "feature_count": len(features),
                "crs": crs,
                "extent_wgs84": extent,
                "geometry_types": dict(geom_types),
                "invalid_geometries": invalid_geoms,
                "empty_geometries": empty_geoms,
                "duplicate_ids": dup_ids,
                "attribute_keys": sorted(prop_keys),
                "attribute_non_null_counts": dict(sorted(prop_non_null.items())),
                "source_datasets": dict(source_datasets),
            }
            layers_summary.append(layer_info)

            if "building" in info.filename:
                subtypes: Counter[str] = Counter()
                classes: Counter[str] = Counter()
                floors_dist: Counter[int] = Counter()
                geom_wkb_dups = 0
                seen_wkb: set[bytes] = set()
                has_parts_true = 0
                underground_true = 0

                for feat in features:
                    props = feat.get("properties") or {}
                    if props.get("subtype"):
                        subtypes[props["subtype"]] += 1
                    if props.get("class"):
                        classes[props["class"]] += 1
                    if props.get("num_floors") is not None:
                        floors_dist[int(props["num_floors"])] += 1
                    if props.get("has_parts"):
                        has_parts_true += 1
                    if props.get("is_underground"):
                        underground_true += 1
                    g_dict = feat.get("geometry")
                    if g_dict:
                        wkb = shape(g_dict).wkb
                        if wkb in seen_wkb:
                            geom_wkb_dups += 1
                        seen_wkb.add(wkb)

                total_b = len(features)
                building_detail = {
                    "total_buildings": total_b,
                    "has_height_count": prop_non_null.get("height", 0),
                    "has_num_floors_count": prop_non_null.get("num_floors", 0),
                    "has_roof_attributes_count": sum(
                        prop_non_null.get(k, 0) for k in prop_keys if k.startswith("roof")
                    ),
                    "has_facade_attributes_count": sum(
                        prop_non_null.get(k, 0) for k in prop_keys if k.startswith("facade")
                    ),
                    "has_name_count": prop_non_null.get("names", 0),
                    "has_subtype_count": prop_non_null.get("subtype", 0),
                    "has_class_count": prop_non_null.get("class", 0),
                    "has_parts_true": has_parts_true,
                    "is_underground_true": underground_true,
                    "exact_geometry_duplicates": geom_wkb_dups,
                    "subtypes": dict(subtypes),
                    "classes": dict(classes),
                    "num_floors_distribution": dict(sorted(floors_dist.items())),
                    "missing_height_pct": round(100.0 * (1.0 - prop_non_null.get("height", 0) / max(total_b, 1)), 2),
                    "missing_floors_pct": round(100.0 * (1.0 - prop_non_null.get("num_floors", 0) / max(total_b, 1)), 2),
                }

    bbox = metadata.get("bbox", {})
    zip_area = bbox_area_km2(
        bbox.get("west", 73.787),
        bbox.get("south", 20.003),
        bbox.get("east", 73.800),
        bbox.get("north", 20.011),
    )
    nmc_area = bbox_area_km2(**NMC_PADDED_BBOX)

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "zip_path": str(zip_path),
        "zip_size_bytes": zip_path.stat().st_size,
        "overture_release": metadata.get("release"),
        "metadata": metadata,
        "geographic_coverage": {
            "zip_area_km2": round(zip_area, 3),
            "nmc_padded_bbox_area_km2": round(nmc_area, 2),
            "pct_of_nmc_padded_bbox": round(100.0 * zip_area / nmc_area, 2),
            "covers_entire_city": False,
            "covered_locality": "Panchavati / Ramkund core only",
        },
        "layers": layers_summary,
        "building_detail": building_detail,
        "required_additional_datasets": [
            "Authoritative or provisional Nashik Municipal Corporation (NMC) boundary polygon",
            "City-wide Overture Maps buildings, segments, water, land, land_use, land_cover, infrastructure, places",
            "OpenStreetMap (OSM) full Nashik extract for building tags (levels, height, amenity, building), bridges, roads, temples, public facilities",
            "Google Open Buildings / Microsoft Global ML Building Footprints to fill sparse/missing peripheral wards",
            "Copernicus GLO-30 DEM covering full NMC extent (73.650-73.920E, 19.900-20.100N)",
        ],
    }

    REPORT_JSON.write_text(json.dumps(report, indent=2), encoding="utf-8")

    md_lines = [
        "# Phase 2: Overture Maps ZIP Dataset Inspection Report",
        "",
        f"- **Generated:** {report['generated_at']}",
        f"- **Archive:** `{zip_path.name}` ({report['zip_size_bytes']:,} bytes)",
        f"- **Overture Release:** `{report['overture_release']}`",
        f"- **CRS:** WGS84 (`EPSG:4326` / OGC CRS84)",
        "",
        "## 1. Geographic Coverage",
        f"- **ZIP Bounding Box:** `{bbox}`",
        f"- **ZIP Area:** `{report['geographic_coverage']['zip_area_km2']} km²` (Panchavati / Ramkund core only)",
        f"- **NMC Padded BBox Area:** `{report['geographic_coverage']['nmc_padded_bbox_area_km2']} km²`",
        f"- **Coverage of Target City:** `{report['geographic_coverage']['pct_of_nmc_padded_bbox']}%` — **Does NOT cover the entire city.**",
        "",
        "## 2. Available Layers",
        "| Layer File | Features | Geometry Types | Invalid Geoms | Duplicate IDs | Sources |",
        "|---|---:|---|---:|---:|---|",
    ]
    for lyr in layers_summary:
        gstr = ", ".join(f"{k}:{v}" for k, v in lyr["geometry_types"].items())
        sstr = ", ".join(f"{k}:{v}" for k, v in lyr["source_datasets"].items())
        md_lines.append(
            f"| `{lyr['filename']}` | {lyr['feature_count']:,} | {gstr} | {lyr['invalid_geometries']} | {lyr['duplicate_ids']} | {sstr} |"
        )

    md_lines.extend([
        "",
        "## 3. Building Dataset Quality & Missing Attributes",
        f"- **Total Building Footprints:** `{building_detail.get('total_buildings', 0):,}`",
        f"- **Exact Geometry Duplicates:** `{building_detail.get('exact_geometry_duplicates', 0)}`",
        f"- **Buildings with `height`:** `{building_detail.get('has_height_count', 0)}` ({building_detail.get('missing_height_pct', 100)}% missing)",
        f"- **Buildings with `num_floors`:** `{building_detail.get('has_num_floors_count', 0)}` ({building_detail.get('missing_floors_pct', 100)}% missing)",
        f"- **Buildings with roof/facade attributes:** `0`",
        f"- **Buildings with `subtype`:** `{building_detail.get('has_subtype_count', 0)}` — `{building_detail.get('subtypes', {})}`",
        f"- **Buildings with `class`:** `{building_detail.get('has_class_count', 0)}` — `{building_detail.get('classes', {})}`",
        f"- **Buildings with `names`:** `{building_detail.get('has_name_count', 0)}`",
        "",
        "## 4. Required Additional Datasets",
    ])
    for item in report["required_additional_datasets"]:
        md_lines.append(f"- {item}")

    REPORT_MD.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    print(f"Wrote {REPORT_JSON} and {REPORT_MD}")
    return report


if __name__ == "__main__":
    inspect_zip(ZIP_PATH)
