"""Live Finnish Customs (Tulli) Uljas international trade connector (CC BY 4.0)."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

import httpx

from ..config import CACHE_DIR, HTTP_TIMEOUT, USER_AGENT
from ..country_codes import COUNTRIES, normalize_country_id

ULJAS_API_URL = "https://uljas.tulli.fi/uljas/graph/api.aspx"

CURATED_CN4_PRODUCTS: list[dict[str, str]] = [
    {"code": "0406", "name": "Juusto ja juustoaine"},
    {"code": "4407", "name": "Sahatavara"},
    {"code": "4802", "name": "Päällystämätön paperi ja kartonki"},
    {"code": "0901", "name": "Kahvi"},
    {"code": "2203", "name": "Olut"},
    {"code": "8703", "name": "Henkilöautot"},
    {"code": "0302", "name": "Tuore tai jäähdytetty kala"},
    {"code": "8517", "name": "Puhelimet ja tietoliikennelaitteet"},
    {"code": "7219", "name": "Ruostumaton teräs (levyt)"},
    {"code": "2710", "name": "Öljytuotteet ja polttoaineet"},
]


def _cache_file(key: str) -> Path:
    digest = hashlib.sha256(key.encode("utf-8")).hexdigest()[:20]
    return CACHE_DIR / f"uljas_{digest}.json"


async def query_uljas_trade(
    cn_code: str = "0406",
    year: int = 2024,
    scope: str = "europe",
) -> dict[str, Any]:
    """Query Finnish Customs Uljas API for exports & imports by partner country for a CN4 (or CN2) product."""
    clean_cn = re.sub(r"[^0-9]", "", cn_code.strip())
    if len(clean_cn) not in (2, 4, 6):
        raise ValueError("Anna 2-, 4- tai 6-numeroinen CN-tullinimike (esim. 0406).")

    cn_dim = f"Tavaraluokitus CN{len(clean_cn)}"
    # Historical cube ULJAS_CN2 has full years up to 2024; ULJAS_CN has 2025+
    ifile = (
        "/DATABASE/01 ULKOMAANKAUPPATILASTOT/01 CN/ULJAS_CN2"
        if year <= 2024
        else "/DATABASE/01 ULKOMAANKAUPPATILASTOT/01 CN/ULJAS_CN"
    )

    cache_key = f"{ifile}:{cn_dim}:{clean_cn}:{year}"
    cp = _cache_file(cache_key)
    if cp.exists():
        raw_rows = json.loads(cp.read_text(encoding="utf-8"))
    else:
        params = {
            "lang": "fi",
            "atype": "data",
            "konv": "json",
            "ifile": ifile,
            cn_dim: clean_cn,
            "Maa": "=ALL*",
            "Vuosi": str(year),
            "Suunta": "=ALL*",
            "Indikaattorit": "V1",
        }
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(ULJAS_API_URL, params=params)
            resp.raise_for_status()
            text = resp.text.lstrip("\ufeff").strip()
            raw_rows = json.loads(text)
        cp.write_text(json.dumps(raw_rows, ensure_ascii=False), encoding="utf-8")

    product_label = clean_cn
    total_export_eur = 0.0
    total_import_eur = 0.0
    by_country: dict[str, dict[str, float]] = {}

    for row in raw_rows:
        keys = row.get("keys", [])
        vals = row.get("vals", [])
        if len(keys) < 4 or not vals or vals[0] is None:
            continue
        val_eur = float(vals[0])
        if val_eur <= 0:
            continue

        # Extract clean editorial product label (trim long legal customs clauses after ';')
        if product_label == clean_cn and keys[0]:
            cleaned_prod = re.sub(r"^\d+\s*\([^)]*\)\s*", "", str(keys[0])).strip()
            cleaned_prod = cleaned_prod.split(";")[0].strip().rstrip(",")
            if len(cleaned_prod) > 46:
                cleaned_prod = cleaned_prod[:45].rsplit(" ", 1)[0].rstrip(",")
            if cleaned_prod:
                product_label = f"{clean_cn} {cleaned_prod}"

        country_str = str(keys[1])
        flow_str = str(keys[3]).lower()
        iso2_match = re.match(r"^([A-Z]{2})\b", country_str)
        if not iso2_match:
            continue
        iso2 = iso2_match.group(1)

        is_export = "vienti" in flow_str
        is_import = "tuonti alkuperä" in flow_str
        if not is_export and not is_import:
            continue

        if iso2 == "AA":
            if is_export:
                total_export_eur = val_eur
            elif is_import:
                total_import_eur = val_eur
            continue

        num_id = normalize_country_id(iso2)
        if not num_id or num_id == "246" or num_id not in COUNTRIES:
            continue

        entry = by_country.setdefault(num_id, {"export": 0.0, "import": 0.0})
        if is_export:
            entry["export"] += val_eur
        elif is_import:
            entry["import"] += val_eur

    # Europe bounding filter when scope == 'europe'
    fi = [COUNTRIES["246"][4], COUNTRIES["246"][5]]
    export_arcs: list[dict[str, Any]] = []
    import_arcs: list[dict[str, Any]] = []
    choropleth_records: list[dict[str, Any]] = []
    partner_totals: list[tuple[float, str, float, float]] = []

    for num_id, flow in by_country.items():
        iso2, _, name_fi, _, lon, lat = COUNTRIES[num_id]
        exp_m = round(flow["export"] / 1e6, 2)
        imp_m = round(flow["import"] / 1e6, 2)
        net_m = round(exp_m - imp_m, 2)
        choropleth_records.append({"code": num_id, "name": name_fi, "value": net_m})

        in_scope = scope == "world" or (-14 <= lon <= 42 and 34 <= lat <= 72)
        if not in_scope:
            continue

        partner_totals.append((exp_m + imp_m, name_fi, lon, lat))
        if exp_m >= 0.3:
            export_arcs.append({
                "from": fi,
                "to": [lon, lat],
                "fromName": "Suomi",
                "toName": name_fi,
                "value": exp_m,
                "category": "Vienti",
                "curveSign": 1,
            })
        if imp_m >= 0.3:
            import_arcs.append({
                "from": [lon, lat],
                "to": fi,
                "fromName": name_fi,
                "toName": "Suomi",
                "value": imp_m,
                "category": "Tuonti",
                "curveSign": -1,
            })

    # Keep top 14 export and top 14 import arcs for clean editorial readability
    export_arcs.sort(key=lambda a: a["value"], reverse=True)
    import_arcs.sort(key=lambda a: a["value"], reverse=True)
    export_arcs = export_arcs[:14]
    import_arcs = import_arcs[:14]

    partner_totals.sort(key=lambda t: t[0], reverse=True)
    points = [
        {"name": "Suomi", "lon": fi[0], "lat": fi[1], "value": 100, "highlight": True, "showLabel": True}
    ]
    for total_m, name_fi, lon, lat in partner_totals[:12]:
        points.append({"name": name_fi, "lon": lon, "lat": lat, "value": round(total_m, 1), "showLabel": True})

    return {
        "cnCode": clean_cn,
        "productLabel": product_label,
        "year": year,
        "scope": scope,
        "totalExportMEur": round(total_export_eur / 1e6, 1),
        "totalImportMEur": round(total_import_eur / 1e6, 1),
        "partnerCount": len(by_country),
        "choroplethRecords": choropleth_records,
        "exportArcs": export_arcs,
        "importArcs": import_arcs,
        "points": points,
        "attribution": f"Tulli — Uljas ulkomaankauppatilasto (CN {clean_cn}, {year}, CC BY 4.0)",
        "live": True,
    }
