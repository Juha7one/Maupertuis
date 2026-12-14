"""Basemap catalog, TopoJSON serving, and region name/code normalization."""
from __future__ import annotations

import json
import re
from functools import lru_cache
from typing import Any

from .config import DATA_DIR
from .country_codes import COUNTRIES, normalize_country_id

BASEMAPS_META: dict[str, dict[str, Any]] = {
    "finland_maakunnat": {
        "id": "finland_maakunnat",
        "name": "Suomi — Maakunnat (19)",
        "level": "region",
        "file": "finland_maakunnat.topo.json",
        "geojson_file": "finland_maakunnat.geojson",
        "defaultProjection": "finland",
        "source": "Tilastokeskus (tilastointialueet 1:4 500 000, CC BY 4.0)",
        "codeProp": "maakunta",
        "nameProp": "nimi",
    },
    "finland_kunnat": {
        "id": "finland_kunnat",
        "name": "Suomi — Kunnat (308)",
        "level": "municipality",
        "file": "finland_kunnat.topo.json",
        "geojson_file": "finland_kunnat.geojson",
        "defaultProjection": "finland",
        "source": "Tilastokeskus (tilastointialueet 1:4 500 000, CC BY 4.0)",
        "codeProp": "kunta",
        "nameProp": "nimi",
    },
    "europe": {
        "id": "europe",
        "name": "Eurooppa — Valtiot",
        "level": "continent",
        "file": "world_50m.topo.json",
        "defaultProjection": "europe",
        "source": "Natural Earth 1:50m (Public Domain)",
        "codeProp": "id",
        "nameProp": "name",
    },
    "world": {
        "id": "world",
        "name": "Maailma — Valtiot",
        "level": "world",
        "file": "world_110m.topo.json",
        "defaultProjection": "equalEarth",
        "source": "Natural Earth 1:110m (Public Domain)",
        "codeProp": "id",
        "nameProp": "name",
    },
}


def list_basemaps() -> list[dict[str, Any]]:
    return [
        {
            "id": m["id"],
            "name": m["name"],
            "level": m["level"],
            "defaultProjection": m["defaultProjection"],
            "source": m["source"],
        }
        for m in BASEMAPS_META.values()
    ]


@lru_cache(maxsize=8)
def load_basemap_topojson(basemap_id: str) -> dict[str, Any]:
    meta = BASEMAPS_META.get(basemap_id)
    if not meta:
        raise KeyError(f"Tuntematon karttapohja: {basemap_id}")
    path = DATA_DIR / meta["file"]
    data = json.loads(path.read_text(encoding="utf-8"))

    # Ensure every geometry has standardized `_code` and `_name` in properties
    objects = data.get("objects", {})
    for obj in objects.values():
        geoms = obj.get("geometries", [])
        for g in geoms:
            props = g.setdefault("properties", {})
            if basemap_id in ("world", "europe"):
                raw_id = str(g.get("id", "")).zfill(3) if g.get("id") is not None else ""
                props["_code"] = raw_id
                cinfo = COUNTRIES.get(raw_id)
                props["_name"] = cinfo[2] if cinfo else props.get("name", raw_id)
                props["_name_en"] = props.get("name", raw_id)
                if cinfo:
                    props["_iso2"] = cinfo[0]
                    props["_iso3"] = cinfo[1]
            else:
                code_val = str(props.get(meta["codeProp"], "")).strip()
                name_val = str(props.get(meta["nameProp"], code_val)).strip()
                props["_code"] = code_val
                props["_name"] = name_val
    return data


@lru_cache(maxsize=8)
def build_region_lookup(basemap_id: str) -> dict[str, tuple[str, str]]:
    """Map normalized lowercase codes/names -> (canonical_code, canonical_name)."""
    if basemap_id in ("world", "europe"):
        lookup: dict[str, tuple[str, str]] = {}
        for num_id, (iso2, iso3, name_fi, name_en, _, _) in COUNTRIES.items():
            for alias in (num_id, str(int(num_id)), iso2, iso3, name_fi, name_en):
                lookup[alias.lower()] = (num_id, name_fi)
        return lookup

    topo = load_basemap_topojson(basemap_id)
    lookup = {}
    for obj in topo.get("objects", {}).values():
        for g in obj.get("geometries", []):
            props = g.get("properties", {})
            code = str(props.get("_code", "")).strip()
            name = str(props.get("_name", "")).strip()
            if not code:
                continue
            lookup[code.lower()] = (code, name)
            lookup[code.lstrip("0").lower() or "0"] = (code, name)
            if basemap_id == "finland_kunnat":
                lookup[f"ku{code}".lower()] = (code, name)
            elif basemap_id == "finland_maakunnat":
                lookup[f"mk{code}".lower()] = (code, name)
                lookup[f"maakunta {code}".lower()] = (code, name)
            if name:
                lookup[name.lower()] = (code, name)
                # Also strip Swedish / parenthetical suffixes if any
                clean_name = name.split(" - ")[0].strip().lower()
                lookup[clean_name] = (code, name)
            namn = str(props.get("namn", "")).strip()
            if namn:
                lookup[namn.lower()] = (code, name)
    return lookup


def match_region(basemap_id: str, raw_key: str) -> tuple[str, str] | None:
    """Match an arbitrary region string (e.g. 'KU091', '091', 'Helsinki', 'MK01 Uusimaa', 'DE') to (code, name)."""
    if not raw_key:
        return None
    s = str(raw_key).strip()
    if basemap_id in ("world", "europe"):
        cid = normalize_country_id(s)
        if cid and cid in COUNTRIES:
            return (cid, COUNTRIES[cid][2])
        return None

    lookup = build_region_lookup(basemap_id)
    low = s.lower()
    if low in lookup:
        return lookup[low]

    # Try stripping common PxWeb prefixes like "MK01 Uusimaa", "01 Uusimaa", "KU091 Helsinki"
    m = re.match(r"^(?:ku|mk)?(\d{2,3})\b\s*(.*)$", low)
    if m:
        num, rest = m.group(1), m.group(2).strip()
        if basemap_id == "finland_kunnat":
            padded = num.zfill(3)
            if padded in lookup:
                return lookup[padded]
        elif basemap_id == "finland_maakunnat":
            padded = num.zfill(2)
            if padded in lookup:
                return lookup[padded]
        if rest and rest in lookup:
            return lookup[rest]

    # Handle Luke forestry region aliases (e.g. "Ahvenanmaa - Åland", "Pohjois-Pohjanmaa")
    first_part = re.split(r"\s*[-–/]\s*", low)[0].strip()
    if first_part in lookup:
        return lookup[first_part]

    # Try matching inside string (e.g., "Uusimaa (MK01)")
    for k, val in lookup.items():
        if len(k) >= 4 and k in low:
            return val
    return None
