"""Geospatial computation engine (GeoPandas / Shapely / PyProj) + Tilastokeskus 5km population grid WFS."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import geopandas as gpd
import httpx
from pyproj import CRS, Transformer
from shapely.geometry import Point, mapping
from shapely.ops import transform

from .config import CACHE_DIR, HTTP_TIMEOUT, STATFIN_WFS_BASE, USER_AGENT


def compute_metric_buffer_geojson(lon: float, lat: float, radius_km: float, segments: int = 72) -> dict[str, Any]:
    """Compute an accurate metric buffer circle around (lon, lat) in local Azimuthal Equidistant CRS -> WGS84 GeoJSON."""
    local_crs = CRS.from_proj4(f"+proj=aeqd +lat_0={lat} +lon_0={lon} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs")
    to_wgs84 = Transformer.from_crs(local_crs, CRS.from_epsg(4326), always_xy=True).transform
    circle_m = Point(0, 0).buffer(radius_km * 1000.0, resolution=segments)
    circle_wgs84 = transform(to_wgs84, circle_m)
    return {
        "type": "Feature",
        "properties": {
            "center_lon": lon,
            "center_lat": lat,
            "radius_km": radius_km,
            "label": f"{int(radius_km)} km säde",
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
    """Intersect Tilastokeskus 5km population grid with a metric radius around (lon, lat)."""
    buffer_feature = compute_metric_buffer_geojson(lon, lat, radius_km)

    try:
        gdf = await load_finland_population_grid_5km()
        to_tm35 = Transformer.from_crs("EPSG:4326", "EPSG:3067", always_xy=True)
        cx, cy = to_tm35.transform(lon, lat)
        buffer_tm35 = Point(cx, cy).buffer(radius_km * 1000.0)

        # Ensure numeric population
        gdf["vaesto"] = gdf["vaesto"].astype(float)
        finland_total = int(gdf["vaesto"].sum())

        inside = gdf[gdf.geometry.within(buffer_tm35)].copy()
        inside_total = int(inside["vaesto"].sum())
        share_pct = round((inside_total / finland_total) * 100.0, 1) if finland_total > 0 else 0.0

        # Project centroids back to WGS84 and keep top populated grid cells for crisp SVG rendering
        inside_wgs = inside.to_crs("EPSG:4326")
        # Aggregate/filter: show populated cells with >= 250 residents (or top 650 cells) for super clean visual density
        dense = inside_wgs[inside_wgs["vaesto"] >= 150].sort_values("vaesto", ascending=False).head(750)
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
            "radiusKm": radius_km,
            "populationInside": inside_total,
            "finlandTotal": finland_total,
            "sharePercent": share_pct,
            "gridCellsInside": int(len(inside)),
            "bufferGeojson": buffer_feature,
            "densityPoints": points,
            "source": "Tilastokeskus — Väestöruutuaineisto 5 km × 5 km (2025, WFS, CC BY 4.0)",
            "live": True,
        }
    except Exception as exc:
        # Graceful fallback if offline
        return {
            "placeName": place_name,
            "center": [lon, lat],
            "radiusKm": radius_km,
            "populationInside": None,
            "finlandTotal": None,
            "sharePercent": None,
            "gridCellsInside": 0,
            "bufferGeojson": buffer_feature,
            "densityPoints": [],
            "source": "Geodeettinen vyöhyke (väestöruutu-WFS ei tavoitettavissa)",
            "live": False,
            "error": str(exc),
        }
