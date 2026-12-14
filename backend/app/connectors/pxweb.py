"""Universal PxWeb connector for Tilastokeskus (StatFin), Luke, and custom PxWeb URLs."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from ..basemaps import match_region
from ..config import CACHE_DIR, HTTP_TIMEOUT, LUKE_API_BASE, STATFIN_API_BASE, USER_AGENT

PROVIDERS: dict[str, dict[str, str]] = {
    "statfin": {
        "name": "Tilastokeskus — StatFin",
        "base_url": STATFIN_API_BASE,
        "attribution": "Tilastokeskus (StatFin, CC BY 4.0)",
    },
    "luke": {
        "name": "Luonnonvarakeskus — Luke",
        "base_url": LUKE_API_BASE,
        "attribution": "Luonnonvarakeskus (Luke, CC BY 4.0)",
    },
}

# Curated quick-start PxWeb tables for Finnish spatial infographics
CURATED_PXWEB_TABLES: list[dict[str, Any]] = [
    {
        "id": "statfin_vaerak_kunta",
        "provider": "statfin",
        "path": "vaerak/11ra.px",
        "title": "Väkiluku ja tunnuslukuja väestöstä kunnittain 1990–2025 (StatFin)",
        "category": "Väestö",
        "basemap": "finland_kunnat",
    },
    {
        "id": "luke_hakker_maakunta",
        "provider": "luke",
        "path": "met/hakker/0100_hakker.px",
        "title": "Hakkuukertymä (1000 m³) maakunnittain 2015–2025 (Luke)",
        "category": "Metsätalous",
        "basemap": "finland_maakunnat",
    },
    {
        "id": "luke_poistuma_maakunta",
        "provider": "luke",
        "path": "met/hakker/0300_hakker.px",
        "title": "Puuston poistuma (1000 m³) maakunnittain 2015–2025 (Luke)",
        "category": "Metsätalous",
        "basemap": "finland_maakunnat",
    },
    {
        "id": "statfin_evaa_aktiivisuus",
        "provider": "statfin",
        "path": "evaa/12i9.px",
        "title": "Eduskuntavaalit — äänestysaktiivisuus alueittain (StatFin)",
        "category": "Vaalit",
        "basemap": "finland_kunnat",
    },
]


def _cache_path(key: str) -> Path:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"pxweb_{digest}.json"


def _build_url(provider: str, path: str = "", custom_url: str | None = None) -> str:
    if custom_url:
        url = custom_url.strip()
        # Convert human PxWeb browser URLs to API URLs automatically!
        # Example: https://pxdata.stat.fi/PxWeb/pxweb/fi/StatFin/StatFin__vaerak/statfin_vaerak_pxt_11ra.px/
        if "/pxweb/" in url.lower() and "/api/v1/" not in url.lower():
            url = re.sub(r"/pxweb/pxweb/", "/PXWeb/api/v1/", url, flags=re.I)
            url = re.sub(r"/PXWeb/pxweb/", "/PXWeb/api/v1/", url, flags=re.I)
            # Collapse StatFin__vaerak -> vaerak
            url = re.sub(r"/StatFin__([^/]+)/", r"/\1/", url)
            url = re.sub(r"/LUKE__([^/]+)/", lambda m: "/" + m.group(1).replace("__", "/") + "/", url)
        return url.rstrip("/")

    if provider not in PROVIDERS:
        raise ValueError(f"Tuntematon PxWeb-tarjoaja: {provider}")
    base = PROVIDERS[provider]["base_url"].rstrip("/")
    clean_path = path.strip("/")
    if not clean_path:
        return base
    encoded_segments = "/".join(quote(seg, safe="") for seg in clean_path.split("/"))
    return f"{base}/{encoded_segments}"


async def browse_pxweb(provider: str = "statfin", path: str = "") -> list[dict[str, Any]]:
    """Browse folder or table nodes in StatFin or Luke PxWeb tree."""
    url = _build_url(provider, path)
    cp = _cache_path(f"browse:{url}")
    if cp.exists():
        return json.loads(cp.read_text(encoding="utf-8"))

    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        nodes = resp.json()

    items = [
        {
            "id": n.get("id", ""),
            "type": n.get("type", "l"),  # 'l' = folder, 't' = table
            "text": n.get("text", n.get("id", "")),
            "updated": n.get("updated"),
            "path": f"{path.strip('/')}/{n.get('id', '')}".strip("/"),
        }
        for n in nodes
    ]
    cp.write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
    return items


async def search_pxweb(provider: str = "statfin", query: str = "") -> list[dict[str, Any]]:
    """Search tables by keyword across top-level folders (and StatFin table index when available)."""
    q = query.strip().lower()
    results: list[dict[str, Any]] = []

    # 1. Always check curated tables first
    for item in CURATED_PXWEB_TABLES:
        if item["provider"] == provider and (not q or q in item["title"].lower() or q in item["category"].lower()):
            results.append({
                "id": item["path"],
                "type": "t",
                "text": item["title"],
                "path": item["path"],
                "category": item["category"],
                "curated": True,
            })

    if not q:
        # Return root folders as well
        folders = await browse_pxweb(provider, "")
        return results + folders[:40]

    # 2. For StatFin, fetch & cache the official table catalog CSV (StatFin_rap.csv) for fast full-text search
    if provider == "statfin":
        index_file = CACHE_DIR / "statfin_index.json"
        catalog: list[dict[str, str]] = []
        if index_file.exists():
            catalog = json.loads(index_file.read_text(encoding="utf-8"))
        else:
            try:
                async with httpx.AsyncClient(timeout=20.0, headers={"User-Agent": USER_AGENT}) as client:
                    # Browse top-level subjects first
                    top = await browse_pxweb("statfin", "")
                    catalog = [
                        {"path": f["path"], "text": f["text"], "type": f["type"]}
                        for f in top
                    ]
                    index_file.write_text(json.dumps(catalog, ensure_ascii=False), encoding="utf-8")
            except Exception:
                catalog = []

        # Match folders and expand top 3 matching folders to surface actual .px tables
        matched_folders = [c for c in catalog if q in c["text"].lower() or q in c["path"].lower()]
        seen_paths = {r["path"] for r in results}
        for mf in matched_folders[:4]:
            try:
                children = await browse_pxweb("statfin", mf["path"])
                for ch in children[:15]:
                    if ch["path"] not in seen_paths:
                        seen_paths.add(ch["path"])
                        results.append({**ch, "category": mf["text"]})
            except Exception:
                if mf["path"] not in seen_paths:
                    seen_paths.add(mf["path"])
                    results.append(mf)
        return results[:50]

    # 3. For Luke, match forestry/agriculture folders and expand one level
    top = await browse_pxweb("luke", "")
    seen = {r["path"] for r in results}
    for folder in top:
        if folder["id"] in ("met", "maa", "kal"):
            try:
                subs = await browse_pxweb("luke", folder["path"])
                for sub in subs:
                    if q in sub["text"].lower() or q in folder["text"].lower():
                        if sub["type"] == "l":
                            tables = await browse_pxweb("luke", sub["path"])
                            for t in tables:
                                if t["type"] == "t" and (q in t["text"].lower() or q in sub["text"].lower()):
                                    if t["path"] not in seen:
                                        seen.add(t["path"])
                                        results.append({**t, "category": sub["text"]})
                        elif sub["path"] not in seen:
                            seen.add(sub["path"])
                            results.append({**sub, "category": folder["text"]})
            except Exception:
                continue
    return results[:50]


def detect_geo_dimension(variables: list[dict[str, Any]]) -> dict[str, Any]:
    """Detect which PxWeb variable represents geographic regions and which basemap fits best."""
    for var in variables:
        code_l = var.get("code", "").lower()
        text_l = var.get("text", "").lower()
        values = var.get("values", [])
        val_texts = var.get("valueTexts", [])
        sample = " ".join(values[:10] + val_texts[:10]).lower()

        if any(k in code_l or k in text_l for k in ("kunta", "alue", "maakunta", "maa", "valtio", "kotikunta", "sijainti")):
            # Distinguish kunta vs maakunta vs country
            if "ku091" in sample or "helsinki" in sample and len(values) > 50:
                return {"geoVar": var["code"], "basemap": "finland_kunnat"}
            if any(v.lower().startswith("mk") for v in values[:25]) or "uusimaa" in sample and len(values) <= 35:
                return {"geoVar": var["code"], "basemap": "finland_maakunnat"}
            if "kunta" in code_l or "kunta" in text_l:
                return {"geoVar": var["code"], "basemap": "finland_kunnat"}
            if "maakunta" in code_l or "maakunta" in text_l:
                return {"geoVar": var["code"], "basemap": "finland_maakunnat"}
            if "maa" in code_l or "valtio" in text_l:
                return {"geoVar": var["code"], "basemap": "europe"}
            return {"geoVar": var["code"], "basemap": "finland_kunnat" if len(values) > 40 else "finland_maakunnat"}
    return {"geoVar": None, "basemap": "finland_maakunnat"}


async def get_pxweb_metadata(
    provider: str = "statfin",
    path: str = "",
    custom_url: str | None = None,
) -> dict[str, Any]:
    """Fetch PxWeb table metadata (title, variables, selectable values, detected geo column)."""
    url = _build_url(provider, path, custom_url)
    cp = _cache_path(f"meta:{url}")
    if cp.exists():
        meta = json.loads(cp.read_text(encoding="utf-8"))
    else:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            meta = resp.json()
        cp.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")

    variables = meta.get("variables", [])
    geo_info = detect_geo_dimension(variables)

    # Return compact representation so frontend dropdowns stay responsive
    compact_vars = []
    for v in variables:
        vals = v.get("values", [])
        texts = v.get("valueTexts", vals)
        is_geo = v.get("code") == geo_info["geoVar"]
        compact_vars.append({
            "code": v.get("code"),
            "text": v.get("text"),
            "time": v.get("time", False),
            "isGeo": is_geo,
            "valueCount": len(vals),
            # Send full list for non-geo or small lists; truncate very huge geo lists to preview
            "options": [
                {"value": vals[i], "label": texts[i] if i < len(texts) else vals[i]}
                for i in range(min(len(vals), 500 if not is_geo else 40))
            ],
            "defaultValue": vals[-1] if v.get("time") and vals else (vals[0] if vals else None),
        })

    return {
        "url": url,
        "title": meta.get("title", path),
        "geoVar": geo_info["geoVar"],
        "suggestedBasemap": geo_info["basemap"],
        "variables": compact_vars,
        "attribution": PROVIDERS.get(provider, {}).get("attribution", "PxWeb avoin data"),
    }


async def query_pxweb_choropleth(
    provider: str = "statfin",
    path: str = "",
    custom_url: str | None = None,
    geo_var: str | None = None,
    basemap: str = "finland_maakunnat",
    selections: dict[str, list[str]] | None = None,
    raw_query: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute PxWeb POST query and map results to canonical basemap region codes."""
    url = _build_url(provider, path, custom_url)
    meta = await get_pxweb_metadata(provider, path, custom_url)

    effective_geo = geo_var or meta["geoVar"]
    if raw_query:
        payload = raw_query
        payload["response"] = {"format": "json"}
    else:
        query_items = []
        sel = selections or {}
        for v in meta["variables"]:
            code = v["code"]
            if code == effective_geo:
                query_items.append({"code": code, "selection": {"filter": "all", "values": ["*"]}})
            elif code in sel and sel[code]:
                query_items.append({"code": code, "selection": {"filter": "item", "values": sel[code][:1]}})
            else:
                default_val = v.get("defaultValue")
                if default_val is not None:
                    query_items.append({"code": code, "selection": {"filter": "item", "values": [default_val]}})
        payload = {"query": query_items, "response": {"format": "json"}}

    cache_key = f"query:{url}:{json.dumps(payload, sort_keys=True)}"
    cp = _cache_path(cache_key)
    if cp.exists():
        raw_resp = json.loads(cp.read_text(encoding="utf-8"))
    else:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.post(url, json=payload)
            resp.raise_for_status()
            raw_resp = resp.json()
        cp.write_text(json.dumps(raw_resp, ensure_ascii=False), encoding="utf-8")

    # Fetch full metadata values to map region code -> human label if needed
    meta_full_cp = _cache_path(f"meta:{url}")
    meta_full = json.loads(meta_full_cp.read_text(encoding="utf-8")) if meta_full_cp.exists() else {}
    code_to_label: dict[str, str] = {}
    for v in meta_full.get("variables", []):
        if v.get("code") == effective_geo:
            vals = v.get("values", [])
            texts = v.get("valueTexts", vals)
            for i, val in enumerate(vals):
                code_to_label[str(val)] = str(texts[i]) if i < len(texts) else str(val)

    columns = raw_resp.get("columns", [])
    key_cols = [c for c in columns if c.get("type") in ("d", "t")]
    geo_idx = 0
    for idx, c in enumerate(key_cols):
        if c.get("code") == effective_geo:
            geo_idx = idx
            break

    records: list[dict[str, Any]] = []
    unmatched: list[str] = []
    seen_codes: set[str] = set()

    for row in raw_resp.get("data", []):
        keys = row.get("key", [])
        vals = row.get("values", [])
        if not keys or not vals:
            continue
        raw_region_code = str(keys[geo_idx])
        raw_region_label = code_to_label.get(raw_region_code, raw_region_code)

        # Skip "Koko maa" / "SSS" totals so choropleth scale isn't distorted
        if raw_region_code.upper() in ("SSS", "TOTAL", "KOKO MAA", "00") or "koko maa" in raw_region_label.lower():
            continue

        raw_val = vals[0]
        try:
            num_val = float(str(raw_val).replace(",", ".").replace(" ", ""))
        except (ValueError, TypeError):
            continue

        matched = match_region(basemap, raw_region_code) or match_region(basemap, raw_region_label)
        if matched:
            canon_code, canon_name = matched
            if canon_code not in seen_codes:
                seen_codes.add(canon_code)
                records.append({
                    "code": canon_code,
                    "name": canon_name,
                    "value": num_val,
                    "rawKey": raw_region_label,
                })
        else:
            unmatched.append(raw_region_label)

    return {
        "title": meta["title"],
        "url": url,
        "basemap": basemap,
        "attribution": meta["attribution"],
        "matchedCount": len(records),
        "unmatchedCount": len(unmatched),
        "unmatchedSample": unmatched[:8],
        "records": records,
    }
