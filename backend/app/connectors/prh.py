"""Live PRH / YTJ Opendata v3 Finnish company registry connector (CC BY 4.0)."""
from __future__ import annotations

import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Any

import geopandas as gpd
import httpx

from ..basemaps import match_region
from ..config import CACHE_DIR, DATA_DIR, HTTP_TIMEOUT, USER_AGENT

PRH_YTJ_URL = "https://avoindata.prh.fi/opendata-ytj-api/v3/companies"

POPULAR_TOL_CODES: list[dict[str, str]] = [
    {"code": "62010", "name": "Ohjelmistojen suunnittelu ja valmistus"},
    {"code": "11050", "name": "Oluen valmistus (panimot)"},
    {"code": "56101", "name": "Ravintolat"},
    {"code": "41200", "name": "Asuin- ja muiden rakennusten rakentaminen"},
    {"code": "02200", "name": "Puunkorjuu"},
    {"code": "16100", "name": "Puun sahaus, höyläys ja kyllästys"},
    {"code": "10510", "name": "Meijerituotteiden ja juuston valmistus"},
    {"code": "72191", "name": "Tekninen tutkimus ja kehittäminen"},
]

_KUNTA_CENTROIDS: dict[str, tuple[float, float, str]] | None = None


def _get_kunta_centroids() -> dict[str, tuple[float, float, str]]:
    global _KUNTA_CENTROIDS
    if _KUNTA_CENTROIDS is not None:
        return _KUNTA_CENTROIDS
    gdf = gpd.read_file(DATA_DIR / "finland_kunnat.geojson")
    gdf_m = gdf.to_crs("EPSG:3067")
    pts = gdf_m.geometry.representative_point().to_crs("EPSG:4326")
    out: dict[str, tuple[float, float, str]] = {}
    for (_, row), pt in zip(gdf.iterrows(), pts):
        code = str(row.get("kunta", "")).strip()
        name = str(row.get("nimi", code)).strip()
        if code:
            out[code] = (round(float(pt.x), 4), round(float(pt.y), 4), name)
    _KUNTA_CENTROIDS = out
    return out


def _cache_file(key: str) -> Path:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"prh_{digest}.json"


def _extract_company_city(comp: dict[str, Any]) -> str | None:
    addresses = comp.get("addresses") or []
    # Prefer street address (type 1) or postal address (type 2) with postOffices
    for addr in addresses:
        post_offices = addr.get("postOffices") or []
        for po in post_offices:
            if po.get("languageCode") == "1" and po.get("city"):
                return str(po["city"]).strip()
        for po in post_offices:
            if po.get("city"):
                return str(po["city"]).strip()
    return None


def _extract_company_name(comp: dict[str, Any]) -> str:
    for n in comp.get("names") or []:
        if n.get("type") == "1" and not n.get("endDate"):
            return str(n.get("name", "")).strip()
    names = comp.get("names") or []
    return str(names[0].get("name", "")).strip() if names else comp.get("businessId", {}).get("value", "")


async def search_prh_companies(
    name: str = "",
    location: str = "",
    main_business_line: str = "",
    company_form: str = "",
    max_pages: int = 3,
) -> dict[str, Any]:
    """Query PRH YTJ API v3 and aggregate active companies by Finnish municipality."""
    params_base: dict[str, Any] = {}
    if name.strip():
        params_base["name"] = name.strip()
    if location.strip():
        params_base["location"] = location.strip()
    if main_business_line.strip():
        params_base["mainBusinessLine"] = main_business_line.strip()
    if company_form.strip():
        params_base["companyForm"] = company_form.strip().upper()

    if not params_base:
        raise ValueError("Anna vähintään yksi hakuehto (nimi, kunta tai toimialakoodi TOL).")

    cache_key = json.dumps(params_base, sort_keys=True) + f":p{max_pages}"
    cp = _cache_file(cache_key)

    if cp.exists():
        cached = json.loads(cp.read_text(encoding="utf-8"))
        total_results = cached["totalResults"]
        companies = cached["companies"]
    else:
        companies = []
        total_results = 0
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            for page in range(1, max_pages + 1):
                resp = await client.get(PRH_YTJ_URL, params={**params_base, "page": page})
                resp.raise_for_status()
                body = resp.json()
                total_results = int(body.get("totalResults", 0))
                batch = body.get("companies", [])
                companies.extend(batch)
                if len(batch) < 100 or len(companies) >= total_results:
                    break
        cp.write_text(
            json.dumps({"totalResults": total_results, "companies": companies}, ensure_ascii=False),
            encoding="utf-8",
        )

    counts: Counter[str] = Counter()
    names_by_kunta: dict[str, list[str]] = {}
    sample_companies: list[dict[str, str]] = []

    for comp in companies:
        if comp.get("endDate"):
            continue
        cname = _extract_company_name(comp)
        city_raw = _extract_company_city(comp)
        matched = match_region("finland_kunnat", city_raw) if city_raw else None
        if matched:
            k_code, k_name = matched
            counts[k_code] += 1
            names_by_kunta.setdefault(k_code, []).append(cname)
        if len(sample_companies) < 12:
            sample_companies.append({
                "name": cname,
                "businessId": str(comp.get("businessId", {}).get("value", "")),
                "city": city_raw or "",
            })

    centroids = _get_kunta_centroids()
    choropleth_records: list[dict[str, Any]] = []
    points: list[dict[str, Any]] = []

    for k_code, cnt in counts.most_common():
        if k_code not in centroids:
            continue
        lon, lat, k_name = centroids[k_code]
        choropleth_records.append({"code": k_code, "name": k_name, "value": float(cnt)})
        points.append({
            "name": k_name,
            "lon": lon,
            "lat": lat,
            "value": float(cnt),
            "showLabel": len(points) < 14,
        })

    query_label_parts = []
    if name.strip():
        query_label_parts.append(f'"{name.strip()}"')
    if main_business_line.strip():
        tol = next((t["name"] for t in POPULAR_TOL_CODES if t["code"] == main_business_line.strip()), f"TOL {main_business_line.strip()}")
        query_label_parts.append(tol)
    if location.strip():
        query_label_parts.append(location.strip())
    query_label = " · ".join(query_label_parts) or "Yrityshaku"

    return {
        "queryLabel": query_label,
        "totalResults": total_results,
        "sampledCount": len(companies),
        "matchedMunicipalities": len(choropleth_records),
        "choroplethRecords": choropleth_records,
        "points": points,
        "sampleCompanies": sample_companies,
        "attribution": "PRH / YTJ Avoin data API v3 (CC BY 4.0)",
        "live": True,
    }
