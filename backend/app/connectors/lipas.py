"""Live LIPAS v2 Finnish sports & recreation facilities connector (University of Jyväskylä, CC BY 4.0)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import httpx

from ..config import CACHE_DIR, HTTP_TIMEOUT, USER_AGENT

LIPAS_V2_URL = "https://api.lipas.fi/v2/sports-sites"

LIPAS_PRESET_TYPES: list[dict[str, Any]] = [
    {"code": 4110, "name": "Hiihto- ja laskettelukeskukset", "metric": "slopes-count", "unit": "rinnettä"},
    {"code": 3110, "name": "Uimahallit", "metric": None, "unit": "kohde"},
    {"code": 2520, "name": "Jäähallit", "metric": None, "unit": "kohde"},
    {"code": 1360, "name": "Golfkentät", "metric": None, "unit": "kohde"},
    {"code": 204, "name": "Laavut ja kodat", "metric": None, "unit": "kohde"},
    {"code": 202, "name": "Uimarannat", "metric": None, "unit": "kohde"},
    {"code": 1540, "name": "Yleisurheilukentät", "metric": None, "unit": "kohde"},
    {"code": 4310, "name": "Hyppyrimäet", "metric": None, "unit": "kohde"},
]


def _cache_file(key: str) -> Path:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"lipas_{digest}.json"


def _extract_lon_lat(item: dict[str, Any]) -> tuple[float, float] | None:
    geoms = item.get("location", {}).get("geometries", {}).get("features", [])
    for feat in geoms:
        g = feat.get("geometry") or {}
        gtype = g.get("type")
        coords = g.get("coordinates")
        if not coords:
            continue
        if gtype == "Point" and len(coords) >= 2:
            return float(coords[0]), float(coords[1])
        if gtype == "LineString" and coords:
            mid = coords[len(coords) // 2]
            return float(mid[0]), float(mid[1])
        if gtype == "Polygon" and coords and coords[0]:
            ring = coords[0]
            lon = sum(p[0] for p in ring) / len(ring)
            lat = sum(p[1] for p in ring) / len(ring)
            return float(lon), float(lat)
    return None


async def query_lipas_sites(
    type_code: int = 4110,
    search: str = "",
    limit: int = 120,
) -> dict[str, Any]:
    """Fetch live sports/recreation places from LIPAS v2 API."""
    cache_key = f"type:{type_code}:q:{search.strip().lower()}:lim:{limit}"
    cp = _cache_file(cache_key)

    if cp.exists():
        items = json.loads(cp.read_text(encoding="utf-8"))
    else:
        params: dict[str, Any] = {
            "type-codes": type_code,
            "page-size": min(limit, 100),
            "page": 1,
            "statuses": "active",
        }
        if search.strip():
            params["search-string"] = search.strip()

        items = []
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            for page in (1, 2):
                params["page"] = page
                resp = await client.get(LIPAS_V2_URL, params=params)
                resp.raise_for_status()
                body = resp.json()
                batch = body.get("items", [])
                items.extend(batch)
                if len(batch) < params["page-size"] or len(items) >= limit:
                    break
        cp.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")

    type_meta = next((t for t in LIPAS_PRESET_TYPES if t["code"] == type_code), None)
    points: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    for it in items:
        name = str(it.get("name", "")).strip()
        if not name or name.lower() in seen_names:
            continue
        lonlat = _extract_lon_lat(it)
        if not lonlat:
            continue
        lon, lat = lonlat
        if not (19.0 <= lon <= 32.0 and 59.4 <= lat <= 70.2):
            continue
        seen_names.add(name.lower())

        props = it.get("properties") or {}
        slopes = props.get("slopes-count")
        vertical = props.get("max-vertical-difference")
        lifts = props.get("lifts-count")

        val = float(slopes) if isinstance(slopes, (int, float)) and slopes > 0 else 1.0
        pt: dict[str, Any] = {
            "name": name,
            "lon": round(lon, 4),
            "lat": round(lat, 4),
            "value": val,
            "showLabel": val >= 10 or len(points) < 18,
        }
        if isinstance(vertical, (int, float)) and vertical > 0:
            pt["vertical"] = int(vertical)
        if isinstance(lifts, (int, float)) and lifts > 0:
            pt["lifts"] = int(lifts)
        points.append(pt)

    # Sort descending by size so largest venues win collision-filtered labels
    points.sort(key=lambda p: (p.get("value", 0), p.get("vertical", 0)), reverse=True)
    for idx, p in enumerate(points):
        if type_code == 4110:
            p["showLabel"] = idx < 18 or p.get("value", 0) >= 12
        else:
            p["showLabel"] = idx < 16

    return {
        "typeCode": type_code,
        "typeName": type_meta["name"] if type_meta else f"LIPAS-tyyppi {type_code}",
        "unit": type_meta["unit"] if type_meta else "kohde",
        "sizeMode": "proportional" if type_code == 4110 else "fixed",
        "count": len(points),
        "points": points,
        "attribution": "Jyväskylän yliopisto — LIPAS liikuntapaikkatietokanta (CC BY 4.0)",
        "live": True,
    }
