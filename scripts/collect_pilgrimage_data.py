"""
Phase 8: Build the Central Pilgrimage Locations Dataset (Zone A, B, C) for Labels, Search, and Simulation.

Includes:
  - Nashik Panchavati & Godavari sites (Ramkund, Kalaram, Sita Gufa, Kapaleshwar, etc.)
  - Trimbakeshwar sacred sites (Jyotirlinga Temple, Kushavarta Tirth, Brahmagiri, Gangadwar, Nivruttinath Samadhi, Gautam Tirth)
  - Official Nashik Godavari Ghats Register + proposed Trimbakeshwar ghats (marked status='proposed')
  - All 13 officially recognised Akhadas (distinguishing office vs. Sadhugram camp zone)
  - Zone B transport nodes (Nashik Road Railway Station, Dwarka, CBS, Anjaneri, Trimbakeshwar Bus Depot)
  - OSM hospitals, police stations, parking, and public facilities across Zones A, B, C

Outputs:
  - geospatial-data/processed/pilgrimage/pilgrimage_locations.json
  - public/assets/world/nashik_city/pilgrimage_locations.json
"""
from __future__ import annotations

import json
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, shape

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "geospatial-data" / "raw"
PROC = ROOT / "geospatial-data" / "processed"
OUT_PROC = PROC / "pilgrimage" / "pilgrimage_locations.json"
OUT_WORLD = ROOT / "public" / "assets" / "world" / "nashik_city" / "pilgrimage_locations.json"

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
ORIGIN_E, ORIGIN_N = TO_UTM.transform(73.7935, 20.0072)


def wgs_to_local(lon: float, lat: float) -> tuple[float, float]:
    e, n = TO_UTM.transform(lon, lat)
    return round(e - ORIGIN_E, 1), round(-(n - ORIGIN_N), 1)


# Verified canonical pilgrimage locations, ghats, and 13 Akhadas
CANONICAL_LOCATIONS = [
    # --- Major Space-Level Anchors (minZoomLevel = 1) ---
    ("nashik_road_station", "Nashik Road Railway Station", "transport", "B", 1, 73.84208, 19.94806, "existing", "Origin of the Nashik–Trimbakeshwar Kumbh pilgrimage corridor."),
    ("trimbakeshwar_jyotirlinga", "Trimbakeshwar Jyotirlinga Temple", "temple", "C", 1, 73.53075, 19.93221, "existing", "18th-century Peshwa-era Hemadpanthi black-basalt Jyotirlinga temple (east-facing)."),
    ("ramkund", "Ramkund / Ramtirth", "ghat", "A", 1, 73.79249, 20.00726, "existing", "Sacred Godavari bathing tank & epicenter of Nashik Kumbh Mela."),
    ("panchavati_kalaram", "Kalaram Mandir", "temple", "A", 1, 73.79530, 20.00710, "existing", "Historic black-stone Rama temple in Panchavati."),
    ("tapovan_sadhugram", "Tapovan Sadhugram", "sadhugram", "A", 1, 73.81439, 20.00827, "existing", "Primary Akhada & Sadhu camp zone in Nashik."),
    ("kushavarta_tirth", "Kushavarta Tirth", "ghat", "C", 1, 73.52905, 19.93290, "existing", "Sacred stepped kund in Trimbakeshwar where Godavari re-emerges."),
    ("brahmagiri_hills", "Brahmagiri Hills", "hill", "C", 1, 73.51656, 19.92809, "existing", "Sacred Sahyadri massif and source origin of the Godavari River."),
    ("gangadwar", "Gangadwar", "temple", "C", 1, 73.51980, 19.92780, "existing", "Sacred hillside shrine on Brahmagiri ascent."),
    ("dwarka_circle", "Dwarka Circle", "transport", "A", 1, 73.79718, 19.99372, "existing", "Major NH-3 / NH-60 junction along the pilgrimage corridor."),
    ("godavari_river", "Godavari River", "river", "A", 1, 73.78850, 20.00680, "existing", "Primary sacred river flowing from Brahmagiri through Trimbakeshwar and Nashik."),

    # --- Nashik Panchavati & Godavari Temples (minZoomLevel = 2) ---
    ("goda_ghat", "Goda Ghat", "ghat", "A", 2, 73.79210, 20.00690, "existing", "Main ceremonial ghat along Ramkund."),
    ("ganga_ghat", "Ganga Ghat", "ghat", "A", 2, 73.79160, 20.00650, "existing", "Godavari riverfront ghat adjacent to Ramkund."),
    ("sita_gufa", "Sita Gufa", "temple", "A", 2, 73.79616, 20.00772, "existing", "Sacred cave shrine in Panchavati."),
    ("kapaleshwar", "Kapaleshwar Mahadev Temple", "temple", "A", 2, 73.79310, 20.00790, "existing", "Historic Shiva temple overlooking Ramkund."),
    ("naroshankar", "Naroshankar Temple", "temple", "A", 2, 73.79180, 20.00755, "existing", "18th-century Maratha riverside temple with famous bell."),
    ("sundar_narayan", "Sundar Narayan Temple", "temple", "A", 2, 73.78970, 20.00610, "existing", "Historic Vishnu temple near Ahilyabai Holkar Bridge."),
    ("ganga_godavari", "Ganga Godavari Temple", "temple", "A", 2, 73.79265, 20.00740, "existing", "Riverside shrine at Ramkund."),
    ("triveni_sangam", "Triveni Sangam (Godavari-Kapila)", "ghat", "A", 2, 73.81240, 20.00590, "existing", "Confluence of Godavari and Kapila rivers near Tapovan."),
    ("tapovan", "Tapovan", "sadhugram", "A", 2, 73.81280, 20.00650, "existing", "Sacred grove and Kumbh Mela Sadhugram area."),

    # --- Trimbakeshwar & Corridor Landmarks (minZoomLevel = 2) ---
    ("nivruttinath_samadhi", "Nivruttinath Maharaj Samadhi", "temple", "C", 2, 73.53280, 19.93490, "existing", "Samadhi shrine of Sant Nivruttinath in Trimbakeshwar."),
    ("gautam_tirth", "Gautam Tirth", "ghat", "C", 2, 73.52480, 19.93550, "existing", "Sacred tirth pond in Trimbakeshwar."),
    ("trimbak_sadhugram", "Trimbakeshwar Sadhugram", "sadhugram", "C", 2, 73.53650, 19.93650, "existing", "Designated Sadhu camp zone in Trimbakeshwar."),
    ("trimbak_bus_depot", "Trimbakeshwar Bus Depot", "transport", "C", 2, 73.53620, 19.93410, "existing", "Main pilgrim bus terminal for Trimbakeshwar."),
    ("anjaneri_corridor", "Anjaneri (Corridor Junction)", "hill", "B", 2, 73.57147, 19.92193, "existing", "Major pilgrimage landmark along the Nashik–Trimbakeshwar highway."),
    ("shalimar_cbs", "Shalimar / CBS Nashik", "transport", "A", 2, 73.78682, 20.00053, "existing", "Central Bus Stand & urban corridor hub."),

    # --- Official Nashik Godavari Ghats Register (minZoomLevel = 2) ---
    ("ghat_anandvalli", "Anandvalli Ghats", "ghat", "A", 2, 73.74950, 20.01720, "existing", "Godavari Ghat Register: upstream Anandvalli riverfront."),
    ("ghat_gandhi_talao", "Gandhi Talao Ghats", "ghat", "A", 2, 73.78780, 20.00560, "existing", "Godavari Ghat Register: Gandhi Talao riverfront."),
    ("ghat_june_bhaji", "June Bhaji Patangan Ghats", "ghat", "A", 3, 73.79050, 20.00630, "existing", "Godavari Ghat Register: Old Vegetable Market riverfront."),
    ("ghat_rokdoba", "Rokdoba Maidan Ghat", "ghat", "A", 3, 73.79110, 20.00670, "existing", "Godavari Ghat Register."),
    ("ghat_mhasoba", "Mhasoba Patangan Ghats", "ghat", "A", 3, 73.79390, 20.00680, "existing", "Godavari Ghat Register."),
    ("ghat_gauri", "Gauri Patangan Ghat", "ghat", "A", 3, 73.79450, 20.00640, "existing", "Godavari Ghat Register."),
    ("ghat_talkuteshwar", "Talkuteshwar Ghats", "ghat", "A", 3, 73.79620, 20.00580, "existing", "Godavari Ghat Register."),
    ("ghat_lakshminarayan", "Lakshminarayan Ghat", "ghat", "A", 3, 73.79880, 20.00520, "existing", "Godavari Ghat Register."),
    ("ghat_kapila_sangam", "Kapila Sangam Ghat", "ghat", "A", 2, 73.81180, 20.00550, "existing", "Godavari Ghat Register: Tapovan Kapila confluence."),
    ("ghat_takli_sangam", "Takli Sangam Ghat", "ghat", "A", 2, 73.82250, 19.99980, "existing", "Godavari Ghat Register: Takli confluence."),
    ("ghat_nandur_dasak", "Nandur Dasak Ghat", "ghat", "A", 2, 73.84120, 19.99120, "existing", "Godavari Ghat Register."),
    ("ghat_dasak", "Dasak Ghat", "ghat", "A", 2, 73.85400, 19.98550, "existing", "Godavari Ghat Register: downstream Dasak riverfront."),
    ("ghat_trimbak_proposed", "Trimbakeshwar New Ghats (Proposed)", "ghat", "C", 2, 73.53150, 19.93340, "proposed", "Proposed Trimbakeshwar ghat infrastructure (unverified final alignment)."),

    # --- All 13 Officially Recognised Akhadas (minZoomLevel = 2) ---
    # Shaiva / Sanyasi Akhadas (Trimbakeshwar Shahi Snan tradition; Sadhugram camps separate from offices)
    ("akhada_juna", "Shri Panch Dashnam Juna Akhada", "akhada", "C", 2, 73.53420, 19.93510, "existing", "Trimbakeshwar Akhada office/base; Kumbh camp allocated separately in Sadhugram."),
    ("akhada_avahan", "Shri Panch Dashnam Avahan Akhada", "akhada", "C", 2, 73.53350, 19.93440, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    ("akhada_agni", "Shri Panch Agni Akhada", "akhada", "C", 2, 73.53480, 19.93400, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    ("akhada_niranjani", "Shri Panchayati Akhada Niranjani", "akhada", "C", 2, 73.53210, 19.93380, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    ("akhada_anand", "Shri Taponidhi Anand Akhada", "akhada", "C", 2, 73.53180, 19.93450, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    ("akhada_mahanirvani", "Shri Panchayati Akhada Mahanirvani", "akhada", "C", 2, 73.53310, 19.93320, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    ("akhada_atal", "Shri Shambhu Panch Atal Akhada", "akhada", "C", 2, 73.53250, 19.93300, "existing", "Trimbakeshwar Akhada base; Kumbh camp in Sadhugram."),
    # Udasin & Nirmal Akhadas
    ("akhada_bada_udasin", "Shri Panchayati Akhada Bada Udasin", "akhada", "A", 2, 73.81350, 20.00760, "existing", "Nashik Sadhugram/Panchavati Akhada zone."),
    ("akhada_naya_udasin", "Shri Panchayati Akhada Naya Udasin", "akhada", "A", 2, 73.81480, 20.00720, "existing", "Nashik Sadhugram/Panchavati Akhada zone."),
    ("akhada_nirmal", "Shri Panchayati Nirmal Akhada", "akhada", "A", 2, 73.81540, 20.00810, "existing", "Nashik Sadhugram Akhada zone."),
    # Vaishnava (Bairagi) Ani Akhadas (Tapovan Sadhugram, Nashik)
    ("akhada_nirmohi_ani", "Shri Panch Nirmohi Ani Akhada", "akhada", "A", 2, 73.81380, 20.00880, "existing", "Vaishnava Ani Akhada camp zone at Tapovan Sadhugram."),
    ("akhada_digambar_ani", "Shri Panch Digambar Ani Akhada", "akhada", "A", 2, 73.81460, 20.00910, "existing", "Vaishnava Ani Akhada camp zone at Tapovan Sadhugram."),
    ("akhada_nirvani_ani", "Shri Panch Nirvani Ani Akhada", "akhada", "A", 2, 73.81520, 20.00870, "existing", "Vaishnava Ani Akhada camp zone at Tapovan Sadhugram."),
]


def main() -> None:
    OUT_PROC.parent.mkdir(parents=True, exist_ok=True)
    OUT_WORLD.parent.mkdir(parents=True, exist_ok=True)

    locations = []
    seen_ids = set()
    for lid, name, cat, zone, min_zoom, lon, lat, status, desc in CANONICAL_LOCATIONS:
        lx, lz = wgs_to_local(lon, lat)
        locations.append({
            "id": lid,
            "name": name,
            "category": cat,
            "zone": zone,
            "minZoomLevel": min_zoom,
            "lon": lon,
            "lat": lat,
            "localX": lx,
            "localZ": lz,
            "status": status,
            "description": desc,
            "source": "OpenKumbh Verified Pilgrimage & Ghat Register",
        })
        seen_ids.add(lid)

    # Append OSM hospitals, police, parking, temples inside unified 3-zone boundary
    u_fc = json.loads((PROC / "boundaries" / "unified_3zone_boundary.geojson").read_text(encoding="utf-8"))
    u_geom = shape(u_fc["features"][0]["geometry"])
    osm_lm_path = RAW / "osm" / "osm_landmarks.json"
    if osm_lm_path.exists():
        osm_data = json.loads(osm_lm_path.read_text(encoding="utf-8"))
        for el in osm_data.get("elements", []):
            tags = el.get("tags") or {}
            name = tags.get("name:en") or tags.get("name")
            if not name:
                continue
            lat = el.get("lat") or (el.get("center") or {}).get("lat")
            lon = el.get("lon") or (el.get("center") or {}).get("lon")
            if lat is None or lon is None:
                continue
            if not u_geom.contains(Point(lon, lat)):
                continue
            am = (tags.get("amenity") or "").lower()
            cat = "facility"
            if am in ("hospital", "clinic"):
                cat = "hospital"
            elif am == "police":
                cat = "police"
            elif am == "parking":
                cat = "parking"
            elif am == "place_of_worship":
                cat = "temple"
            elif am == "bus_station" or tags.get("railway") == "station":
                cat = "transport"

            lid = f"osm_{el['id']}"
            if lid in seen_ids:
                continue
            seen_ids.add(lid)
            lx, lz = wgs_to_local(lon, lat)
            locations.append({
                "id": lid,
                "name": name,
                "category": cat,
                "zone": "A",
                "minZoomLevel": 3,
                "lon": round(lon, 6),
                "lat": round(lat, 6),
                "localX": lx,
                "localZ": lz,
                "status": "existing",
                "description": f"OSM {am or tags.get('historic') or tags.get('tourism') or 'facility'}",
                "source": "OpenStreetMap (ODbL 1.0)",
            })

    payload = {"total": len(locations), "locations": locations}
    OUT_PROC.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    OUT_WORLD.write_text(json.dumps(payload), encoding="utf-8")
    print(f"Saved {len(locations)} central pilgrimage & facility locations to {OUT_WORLD}")


if __name__ == "__main__":
    main()
