"""Live place geocoding via OpenStreetMap Nominatim for arbitrary radius centers and custom pins."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import httpx

from ..config import CACHE_DIR, HTTP_TIMEOUT, USER_AGENT

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"


def _cache_file(q: str) -> Path:
    digest = hashlib.sha256(q.lower().strip().encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"geo_{digest}.json"


async def geocode_place(query: str, country_codes: str = "fi") -> list[dict[str, Any]]:
    q = query.strip()
    if not q:
        return []
    cp = _cache_file(f"{q}:{country_codes}")
    if cp.exists():
        return json.loads(cp.read_text(encoding="utf-8"))

    params: dict[str, Any] = {
        "q": q,
        "format": "json",
        "limit": 5,
        "accept-language": "fi",
    }
    if country_codes:
        params["countrycodes"] = country_codes

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.get(NOMINATIM_URL, params=params)
        resp.raise_for_status()
        raw = resp.json()

    results = [
        {
            "name": str(item.get("name") or item.get("display_name", "").split(",")[0]).strip(),
            "displayName": str(item.get("display_name", "")),
            "lon": round(float(item["lon"]), 5),
            "lat": round(float(item["lat"]), 5),
        }
        for item in raw
        if "lon" in item and "lat" in item
    ]
    cp.write_text(json.dumps(results, ensure_ascii=False), encoding="utf-8")
    return results
