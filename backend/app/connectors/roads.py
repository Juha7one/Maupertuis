"""Generalized Finnish national highway network (Valtatiet) for corridor & accessibility maps."""
from __future__ import annotations

from typing import Any

from pyproj import Transformer
from shapely.geometry import LineString, Point, mapping
from shapely.ops import nearest_points, transform

# Generalized real WGS84 corridors of Finland's main trunk roads (Valtatiet)
FINLAND_TRUNK_ROADS: list[dict[str, Any]] = [
    {
        "code": "VT 1",
        "name": "VT 1 (Helsinki–Salo–Turku)",
        "coords": [
            [24.9384, 60.1699], [24.6559, 60.2055], [24.0653, 60.2486],
            [23.1280, 60.3831], [22.2666, 60.4518],
        ],
    },
    {
        "code": "VT 2",
        "name": "VT 2 (Helsinki–Forssa–Huittinen–Pori)",
        "coords": [
            [24.6559, 60.2055], [24.2194, 60.5417], [23.6215, 60.8146],
            [22.6994, 61.1765], [21.7975, 61.4851],
        ],
    },
    {
        "code": "VT 3",
        "name": "VT 3 (Helsinki–Hämeenlinna–Tampere–Vaasa)",
        "coords": [
            [24.9384, 60.1699], [24.8586, 60.6306], [24.4643, 60.9959],
            [23.7610, 61.4978], [23.0761, 61.7878], [22.9993, 62.1815],
            [22.6956, 62.5782], [21.6165, 63.0951],
        ],
    },
    {
        "code": "VT 4",
        "name": "VT 4 / E75 (Helsinki–Lahti–Jyväskylä–Oulu–Rovaniemi)",
        "coords": [
            [24.9384, 60.1699], [25.3183, 60.6330], [25.6612, 60.9827],
            [26.0322, 61.2030], [25.8150, 61.6300], [25.7473, 62.2426],
            [25.7267, 62.6044], [25.8602, 63.0757], [25.9942, 63.6587],
            [25.5653, 64.1726], [25.4651, 65.0121], [24.5637, 65.7364],
            [25.7294, 66.5039], [26.5900, 67.4167],
        ],
    },
    {
        "code": "VT 5",
        "name": "VT 5 (Heinola–Mikkeli–Varkaus–Kuopio–Kajaani–Kuusamo)",
        "coords": [
            [26.0322, 61.2030], [26.8810, 61.4100], [27.2721, 61.6887],
            [27.8736, 62.3153], [27.6770, 62.8924], [27.1897, 63.5592],
            [27.7278, 64.2222], [28.9114, 64.8878], [29.1887, 65.9646],
        ],
    },
    {
        "code": "VT 6",
        "name": "VT 6 (Helsinki–Kouvola–Lappeenranta–Joensuu–Kajaani)",
        "coords": [
            [25.3183, 60.6330], [26.7042, 60.8679], [28.1887, 61.0587],
            [28.7744, 61.1930], [29.5122, 61.5536], [29.7636, 62.6010],
            [29.1394, 63.5422], [27.7278, 64.2222],
        ],
    },
    {
        "code": "VT 7",
        "name": "VT 7 / E18 (Helsinki–Porvoo–Kotka–Hamina)",
        "coords": [
            [24.9384, 60.1699], [25.6651, 60.3923], [26.2251, 60.4566],
            [26.9458, 60.4664], [27.1979, 60.5697], [27.8617, 60.5947],
        ],
    },
    {
        "code": "VT 8",
        "name": "VT 8 (Turku–Rauma–Pori–Vaasa–Kokkola–Oulu)",
        "coords": [
            [22.2666, 60.4518], [21.5113, 61.1272], [21.7975, 61.4851],
            [21.4547, 62.2738], [21.6165, 63.0951], [22.7052, 63.6749],
            [23.1307, 63.8385], [23.9491, 64.2602], [24.4793, 64.6844],
            [25.4651, 65.0121],
        ],
    },
    {
        "code": "VT 9",
        "name": "VT 9 / E63 (Turku–Loimaa–Tampere–Jämsä–Muurame–Jyväskylä–Kuopio–Joensuu)",
        "coords": [
            [22.2666, 60.4518], [23.0587, 60.8505], [23.7610, 61.4978],
            [24.3578, 61.6778], [25.1900, 61.8642], [25.5550, 62.0150],
            [25.6720, 62.1292], [25.7473, 62.2426], [26.2100, 62.3200],
            [26.7600, 62.4500], [27.1500, 62.6200], [27.6770, 62.8924],
            [28.6000, 62.7800], [29.7636, 62.6010],
        ],
    },
    {
        "code": "VT 10",
        "name": "VT 10 (Turku–Forssa–Hämeenlinna–Tuulos)",
        "coords": [
            [22.2666, 60.4518], [23.6215, 60.8146], [24.4643, 60.9959],
            [24.8325, 61.1450],
        ],
    },
    {
        "code": "VT 11",
        "name": "VT 11 (Tampere–Nokia–Pori)",
        "coords": [
            [23.7610, 61.4978], [23.5071, 61.4776], [22.8712, 61.4570],
            [21.7975, 61.4851],
        ],
    },
    {
        "code": "VT 12",
        "name": "VT 12 (Rauma–Tampere–Lahti–Kouvola)",
        "coords": [
            [21.5113, 61.1272], [22.6994, 61.1765], [23.7610, 61.4978],
            [24.8325, 61.1450], [25.6612, 60.9827], [26.7042, 60.8679],
        ],
    },
    {
        "code": "VT 13",
        "name": "VT 13 (Kokkola–Saarijärvi–Jyväskylä–Mikkeli–Lappeenranta)",
        "coords": [
            [23.1307, 63.8385], [23.7800, 63.4800], [24.6600, 63.0100],
            [25.2570, 62.7050], [25.7473, 62.2426], [26.5500, 62.0300],
            [27.2721, 61.6887], [27.7000, 61.3600], [28.1887, 61.0587],
        ],
    },
    {
        "code": "VT 14",
        "name": "VT 14 (Juva–Savonlinna–Parikkala)",
        "coords": [
            [27.8569, 61.8981], [28.8799, 61.8688], [29.5122, 61.5536],
        ],
    },
    {
        "code": "VT 15",
        "name": "VT 15 (Kotka–Kouvola–Mikkeli)",
        "coords": [
            [26.9458, 60.4664], [26.7042, 60.8679], [27.0300, 61.3200],
            [27.2721, 61.6887],
        ],
    },
    {
        "code": "VT 18",
        "name": "VT 18 (Vaasa–Seinäjoki–Ähtäri–Petäjävesi–Jyväskylä)",
        "coords": [
            [21.6165, 63.0951], [22.8403, 62.7903], [23.6200, 62.5800],
            [24.2200, 62.5500], [25.1835, 62.2569], [25.7473, 62.2426],
        ],
    },
    {
        "code": "VT 22",
        "name": "VT 22 (Oulu–Muhos–Kajaani)",
        "coords": [
            [25.4651, 65.0121], [26.0000, 64.8070], [26.8400, 64.5500],
            [27.7278, 64.2222],
        ],
    },
    {
        "code": "VT 23",
        "name": "VT 23 (Pori–Kankaanpää–Keuruu–Jyväskylä–Pieksämäki–Varkaus–Joensuu)",
        "coords": [
            [21.7975, 61.4851], [22.3950, 61.8040], [23.7600, 62.2400],
            [24.7069, 62.2558], [25.1835, 62.2569], [25.7473, 62.2426],
            [26.5500, 62.2700], [27.1636, 62.3002], [27.8736, 62.3153],
            [28.8800, 62.4500], [29.7636, 62.6010],
        ],
    },
    {
        "code": "VT 24",
        "name": "VT 24 (Lahti–Vääksy–Padasjoki–Jämsä)",
        "coords": [
            [25.6612, 60.9827], [25.5350, 61.1720], [25.2760, 61.3510],
            [25.1900, 61.8642],
        ],
    },
]

MAJOR_FINNISH_CITIES: list[dict[str, Any]] = [
    {"name": "Helsinki", "lon": 24.9384, "lat": 60.1699, "value": 675000},
    {"name": "Tampere", "lon": 23.7610, "lat": 61.4978, "value": 255000},
    {"name": "Oulu", "lon": 25.4651, "lat": 65.0121, "value": 214000},
    {"name": "Turku", "lon": 22.2666, "lat": 60.4518, "value": 201000},
    {"name": "Jyväskylä", "lon": 25.7473, "lat": 62.2426, "value": 148000},
    {"name": "Kuopio", "lon": 27.6770, "lat": 62.8924, "value": 124000},
    {"name": "Lahti", "lon": 25.6612, "lat": 60.9827, "value": 120000},
    {"name": "Pori", "lon": 21.7975, "lat": 61.4851, "value": 83000},
    {"name": "Joensuu", "lon": 29.7636, "lat": 62.6010, "value": 78000},
    {"name": "Lappeenranta", "lon": 28.1887, "lat": 61.0587, "value": 73000},
    {"name": "Vaasa", "lon": 21.6165, "lat": 63.0951, "value": 69000},
    {"name": "Seinäjoki", "lon": 22.8403, "lat": 62.7903, "value": 66000},
    {"name": "Rovaniemi", "lon": 25.7294, "lat": 66.5039, "value": 65000},
    {"name": "Mikkeli", "lon": 27.2721, "lat": 61.6887, "value": 52000},
    {"name": "Kokkola", "lon": 23.1307, "lat": 63.8385, "value": 48000},
    {"name": "Kajaani", "lon": 27.7278, "lat": 64.2222, "value": 36000},
]


def get_roads_leading_to(
    lon: float,
    lat: float,
    place_name: str,
    max_radius_km: float = 250.0,
) -> dict[str, Any]:
    """Select and clip Finland's main trunk roads (Valtatiet) serving a given location."""
    to_tm35 = Transformer.from_crs("EPSG:4326", "EPSG:3067", always_xy=True).transform
    to_wgs84 = Transformer.from_crs("EPSG:3067", "EPSG:4326", always_xy=True).transform

    cx, cy = to_tm35(lon, lat)
    center_pt = Point(cx, cy)
    clip_radius_m = max(120_000.0, min(max_radius_km * 1180.0, 520_000.0))
    clip_poly = center_pt.buffer(clip_radius_m)

    scored: list[tuple[float, dict[str, Any], LineString]] = []
    for road in FINLAND_TRUNK_ROADS:
        line_wgs = LineString(road["coords"])
        line_tm35 = transform(to_tm35, line_wgs)
        dist_m = float(center_pt.distance(line_tm35))
        scored.append((dist_m, road, line_tm35))

    scored.sort(key=lambda item: item[0])

    # Include all trunk roads within 26 km (e.g. Muurame gets VT 9 directly + VT 4, 13, 18, 23 via Jyväskylä + VT 24 nearby)
    selected = [item for item in scored if item[0] <= 26_000.0]
    if len(selected) < 3:
        selected = scored[:4]
    selected = selected[:6]

    features: list[dict[str, Any]] = []
    road_codes: list[str] = []

    closest_dist_m, _, closest_line_tm35 = selected[0]
    if closest_dist_m > 2_500.0:
        _, snap_pt = nearest_points(center_pt, closest_line_tm35)
        feeder_wgs = transform(to_wgs84, LineString([center_pt, snap_pt]))
        features.append(
            {
                "type": "Feature",
                "properties": {"name": f"Yhteystie — {place_name}", "mode": "road"},
                "geometry": mapping(feeder_wgs),
            }
        )

    for _, road, line_tm35 in selected:
        clipped_tm35 = line_tm35.intersection(clip_poly)
        if clipped_tm35.is_empty:
            continue
        clipped_wgs = transform(to_wgs84, clipped_tm35)
        features.append(
            {
                "type": "Feature",
                "properties": {"name": road["name"], "code": road["code"], "mode": "road"},
                "geometry": mapping(clipped_wgs),
            }
        )
        road_codes.append(road["code"].replace("VT ", ""))

    # Nearby major cities within outer ring (+ slight margin), excluding very close duplicates (<22 km) to prevent label clash
    nearby_cities: list[dict[str, Any]] = []
    for city in MAJOR_FINNISH_CITIES:
        if city["name"].lower() == place_name.lower():
            continue
        mx, my = to_tm35(city["lon"], city["lat"])
        d_km = center_pt.distance(Point(mx, my)) / 1000.0
        if 22.0 <= d_km <= max(max_radius_km * 1.12, 160.0):
            nearby_cities.append(
                {
                    "name": city["name"],
                    "lon": city["lon"],
                    "lat": city["lat"],
                    "value": city["value"],
                    "showLabel": True,
                }
            )

    codes_str = ", ".join(road_codes[:5])
    layer_name = f"Päämaantiet (VT {codes_str})" if codes_str else f"Johtavat tiet ({place_name})"

    return {
        "geojson": {"type": "FeatureCollection", "features": features},
        "roadCodes": road_codes,
        "layerName": layer_name,
        "nearbyCities": nearby_cities[:8],
        "attribution": "Väyläviraston pääväyläverkko (yleistetty)",
    }
