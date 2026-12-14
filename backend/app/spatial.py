"""Geospatial computation engine (GeoPandas / Shapely / PyProj) + Tilastokeskus 5km population grid WFS."""
from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import geopandas as gpd
import httpx
from pyproj import CRS, Transformer
from shapely.geometry import Point, mapping
from shapely.ops import transform

from .config import CACHE_DIR, STATFIN_WFS_BASE, USER_AGENT


def compute_metric_buffer_geojson(
    lon: float,
    lat: float,
    radius_km: float,
    segments: int = 72,
    label_azimuth_deg: float = 0.0,
) -> dict[str, Any]:
    """Compute an accurate metric buffer circle around (lon, lat) in local Azimuthal Equidistant CRS -> WGS84 GeoJSON."""
    local_crs = CRS.from_proj4(f"+proj=aeqd +lat_0={lat} +lon_0={lon} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs")
    to_wgs84_obj = Transformer.from_crs(local_crs, CRS.from_epsg(4326), always_xy=True)
    circle_m = Point(0, 0).buffer(radius_km * 1000.0, quad_segs=max(16, segments // 4))
    circle_wgs84 = transform(to_wgs84_obj.transform, circle_m)

    # Exact perimeter point for non-overlapping ring callout label (0° = North, 90° = East)
    rad = math.radians(label_azimuth_deg)
    lx_m = radius_km * 1000.0 * math.sin(rad)
    ly_m = radius_km * 1000.0 * math.cos(rad)
    label_lon, label_lat = to_wgs84_obj.transform(lx_m, ly_m)

    r_label = int(radius_km) if float(radius_km).is_integer() else round(radius_km, 1)
    return {
        "type": "Feature",
        "properties": {
            "center_lon": lon,
            "center_lat": lat,
            "radius_km": radius_km,
            "label": f"{r_label} km säde",
            "label_lon": round(float(label_lon), 5),
            "label_lat": round(float(label_lat), 5),
        },
        "geometry": mapping(circle_wgs84),
    }


def _population_grid_cache() -> Path:
    return CACHE_DIR / "vaestoruutu_2025_5km.geojson"


async def load_finland_population_grid_5km() -> gpd.GeoDataFrame:
    """Fetch & cache Tilastokeskus 5km x 5km population grid (2025) in EPSG:3067."""
    cache_file = _population_grid_cache()
    if cache_file.exists():
        return gpd.read_file(cache_file)

    url = f"{STATFIN_WFS_BASE}/vaestoruutu/wfs"
    params = {
        "service": "WFS",
        "version": "2.0.0",
        "request": "GetFeature",
        "typeNames": "vaestoruutu:vaki2025_5km",
        "outputFormat": "application/json",
        "srsName": "EPSG:3067",
    }
    async with httpx.AsyncClient(timeout=45.0, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.get(url, params=params)
        resp.raise_for_status()
        raw = resp.json()

    gdf = gpd.GeoDataFrame.from_features(raw["features"], crs="EPSG:3067")
    # Keep only essential population columns + centroids to make spatial queries instantaneous
    keep_cols = [c for c in gdf.columns if c in ("geometry", "vaesto", "miehet", "naiset", "ika_0_14", "ika_15_64", "ika_65_")]
    gdf = gdf[keep_cols].copy()
    gdf["geometry"] = gdf.geometry.centroid
    gdf.to_file(cache_file, driver="GeoJSON")
    return gdf


async def analyze_population_in_radius(
    lon: float,
    lat: float,
    radius_km: float,
    place_name: str = "Valittu piste",
) -> dict[str, Any]:
    """Intersect Tilastokeskus 5km population grid with a single metric radius around (lon, lat)."""
    multi = await analyze_population_in_radii(lon, lat, [radius_km], place_name=place_name)
    ring = multi["rings"][0]
    return {
        "placeName": place_name,
        "center": [lon, lat],
        "radiusKm": radius_km,
        "populationInside": ring["populationInside"],
        "finlandTotal": multi["finlandTotal"],
        "sharePercent": ring["sharePercent"],
        "gridCellsInside": ring["gridCellsInside"],
        "bufferGeojson": ring["bufferGeojson"],
        "densityPoints": multi["densityPoints"],
        "source": multi["source"],
        "live": multi["live"],
        **({"error": multi["error"]} if "error" in multi else {}),
    }


def _ring_azimuths(count: int) -> list[float]:
    """Staggered compass angles (degrees clockwise from North) so concentric ring labels never overlap."""
    if count <= 1:
        return [0.0]
    if count == 2:
        return [325.0, 22.0]
    if count == 3:
        # Smallest NW, middle NE, largest due North (crown of outer circle)
        return [312.0, 48.0, 0.0]
    if count == 4:
        return [310.0, 50.0, 230.0, 0.0]
    return [310.0, 50.0, 230.0, 130.0, 0.0][:count]


# Distinct Nordic editorial hues for concentric rings (smallest -> largest)
RING_COLORS = ["#B83B28", "#D97736", "#185A70", "#2E6F52", "#5C4B8A"]


async def analyze_population_in_radii(
    lon: float,
    lat: float,
    radii_km: list[float],
    place_name: str = "Valittu piste",
) -> dict[str, Any]:
    """Intersect Tilastokeskus 5km population grid with one or more concentric metric radii."""
    clean_radii = sorted({round(float(r), 1) for r in radii_km if 1 <= float(r) <= 3000})[:5]
    if not clean_radii:
        clean_radii = [100.0]

    azimuths = _ring_azimuths(len(clean_radii))
    max_radius = clean_radii[-1]

    try:
        gdf = await load_finland_population_grid_5km()
        to_tm35 = Transformer.from_crs("EPSG:4326", "EPSG:3067", always_xy=True)
        cx, cy = to_tm35.transform(lon, lat)
        center_tm35 = Point(cx, cy)

        gdf["vaesto"] = gdf["vaesto"].astype(float)
        finland_total = int(gdf["vaesto"].sum())

        # Compute exact distance from center once for all grid cells (vectorized, super fast)
        dists_m = gdf.geometry.distance(center_tm35)

        rings: list[dict[str, Any]] = []
        for idx, r_km in enumerate(clean_radii):
            inside = gdf[dists_m <= r_km * 1000.0]
            inside_total = int(inside["vaesto"].sum())
            share_pct = round((inside_total / finland_total) * 100.0, 1) if finland_total > 0 else 0.0
            color = RING_COLORS[idx % len(RING_COLORS)]
            buf = compute_metric_buffer_geojson(lon, lat, r_km, label_azimuth_deg=azimuths[idx])
            r_disp = int(r_km) if float(r_km).is_integer() else r_km
            pop_fmt = f"{inside_total:,}".replace(",", " ")
            buf["properties"]["population"] = inside_total
            buf["properties"]["share_percent"] = share_pct
            buf["properties"]["callout"] = f"{r_disp} km · {pop_fmt} as."
            rings.append(
                {
                    "radiusKm": r_disp,
                    "populationInside": inside_total,
                    "sharePercent": share_pct,
                    "gridCellsInside": int(len(inside)),
                    "color": color,
                    "bufferGeojson": buf,
                }
            )

        # Density points within the outermost radius
        outer_inside = gdf[dists_m <= max_radius * 1000.0].copy()
        outer_wgs = outer_inside.to_crs("EPSG:4326")
        min_cell = 150 if len(outer_wgs) > 400 else 25
        dense = outer_wgs[outer_wgs["vaesto"] >= min_cell].sort_values("vaesto", ascending=False).head(750)
        points = [
            {
                "lon": round(float(pt.x), 4),
                "lat": round(float(pt.y), 4),
                "value": int(val),
                "name": f"{int(val):,} as.".replace(",", " "),
            }
            for pt, val in zip(dense.geometry, dense["vaesto"])
        ]

        return {
            "placeName": place_name,
            "center": [lon, lat],
            "radiiKm": [r["radiusKm"] for r in rings],
            "finlandTotal": finland_total,
            "rings": rings,
            "densityPoints": points,
            "source": "Tilastokeskus — Väestöruutuaineisto 5 km × 5 km (2025, WFS, CC BY 4.0)",
            "live": True,
        }
    except Exception as exc:
        rings = []
        for idx, r_km in enumerate(clean_radii):
            r_disp = int(r_km) if float(r_km).is_integer() else r_km
            buf = compute_metric_buffer_geojson(lon, lat, r_km, label_azimuth_deg=azimuths[idx])
            rings.append(
                {
                    "radiusKm": r_disp,
                    "populationInside": None,
                    "sharePercent": None,
                    "gridCellsInside": 0,
                    "color": RING_COLORS[idx % len(RING_COLORS)],
                    "bufferGeojson": buf,
                }
            )
        return {
            "placeName": place_name,
            "center": [lon, lat],
            "radiiKm": [r["radiusKm"] for r in rings],
            "finlandTotal": None,
            "rings": rings,
            "densityPoints": [],
            "source": "Geodeettinen vyöhyke (väestöruutu-WFS ei tavoitettavissa)",
            "live": False,
            "error": str(exc),
        }

