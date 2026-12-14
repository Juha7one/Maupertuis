"""CSV, TSV, Excel (.xlsx), and GeoJSON file parser with automatic geographic column detection."""
from __future__ import annotations

import io
import json
from typing import Any

import pandas as pd

from .basemaps import match_region


def _detect_columns(df: pd.DataFrame) -> dict[str, Any]:
    cols = list(df.columns)
    lower_map = {str(c).strip().lower(): str(c) for c in cols}

    lat_col = next((lower_map[k] for k in ("lat", "latitude", "y", "leveysaste") if k in lower_map), None)
    lon_col = next((lower_map[k] for k in ("lon", "lng", "long", "longitude", "x", "pituusaste") if k in lower_map), None)

    from_lat = next((lower_map[k] for k in ("from_lat", "origin_lat", "src_lat") if k in lower_map), None)
    from_lon = next((lower_map[k] for k in ("from_lon", "from_lng", "origin_lon", "src_lon") if k in lower_map), None)
    to_lat = next((lower_map[k] for k in ("to_lat", "dest_lat", "dst_lat") if k in lower_map), None)
    to_lon = next((lower_map[k] for k in ("to_lon", "to_lng", "dest_lon", "dst_lon") if k in lower_map), None)

    region_col = next(
        (
            lower_map[k]
            for k in ("kunta", "kuntakoodi", "maakunta", "alue", "maa", "country", "iso", "iso2", "iso3", "code", "region", "nimi", "name")
            if k in lower_map
        ),
        cols[0] if cols else None,
    )

    numeric_cols = [
        str(c)
        for c in cols
        if str(c) not in (lat_col, lon_col, from_lat, from_lon, to_lat, to_lon)
        and pd.to_numeric(df[c].astype(str).str.replace(",", ".").str.replace(" ", ""), errors="coerce").notna().sum()
        >= max(1, len(df) * 0.5)
    ]

    if from_lat and from_lon and to_lat and to_lon:
        detected_type = "arcs"
    elif lat_col and lon_col:
        detected_type = "points"
    else:
        detected_type = "choropleth"

    # Guess basemap by testing sample values in region_col
    suggested_basemap = "finland_maakunnat"
    if region_col and detected_type == "choropleth":
        sample_vals = [str(v) for v in df[region_col].dropna().head(25).tolist()]
        best_hits = 0
        for bm in ("finland_kunnat", "finland_maakunnat", "europe", "world"):
            hits = sum(1 for s in sample_vals if match_region(bm, s) is not None)
            if hits > best_hits:
                best_hits = hits
                suggested_basemap = bm

    return {
        "detectedType": detected_type,
        "suggestedBasemap": suggested_basemap,
        "columns": [str(c) for c in cols],
        "numericColumns": numeric_cols,
        "regionCol": region_col,
        "valueCol": numeric_cols[0] if numeric_cols else None,
        "latCol": lat_col,
        "lonCol": lon_col,
        "fromLatCol": from_lat,
        "fromLonCol": from_lon,
        "toLatCol": to_lat,
        "toLonCol": to_lon,
    }


def _to_float(val: Any) -> float | None:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return None
    try:
        return float(str(val).replace(",", ".").replace(" ", ""))
    except (ValueError, TypeError):
        return None


def parse_uploaded_file(filename: str, content: bytes, basemap_override: str | None = None) -> dict[str, Any]:
    """Parse CSV, TSV, XLSX, or GeoJSON into Maupertuis layer-ready payload."""
    lower_name = filename.lower()

    if lower_name.endswith(".geojson") or lower_name.endswith(".json"):
        data = json.loads(content.decode("utf-8"))
        if data.get("type") == "FeatureCollection":
            return {
                "filename": filename,
                "detectedType": "geojson",
                "featureCount": len(data.get("features", [])),
                "geojson": data,
            }
        raise ValueError("JSON-tiedoston tulee olla GeoJSON FeatureCollection.")

    if lower_name.endswith(".xlsx") or lower_name.endswith(".xls"):
        df = pd.read_excel(io.BytesIO(content))
    else:
        text = content.decode("utf-8-sig", errors="replace")
        # Auto-detect delimiter (semicolon is very common in Finnish CSV exports!)
        first_line = text.splitlines()[0] if text.splitlines() else ""
        sep = ";" if first_line.count(";") > first_line.count(",") else ("\t" if "\t" in first_line else ",")
        df = pd.read_csv(io.StringIO(text), sep=sep)

    df = df.dropna(how="all")
    info = _detect_columns(df)
    basemap = basemap_override or info["suggestedBasemap"]

    result: dict[str, Any] = {
        "filename": filename,
        "rowCount": int(len(df)),
        **info,
        "basemap": basemap,
        "preview": df.head(5).fillna("").to_dict(orient="records"),
    }

    if info["detectedType"] == "points":
        pts = []
        name_col = next((c for c in info["columns"] if c.lower() in ("nimi", "name", "label", "kaupunki", "city", "kohde")), info["regionCol"])
        val_col = info["valueCol"]
        for _, row in df.iterrows():
            lat = _to_float(row[info["latCol"]])
            lon = _to_float(row[info["lonCol"]])
            if lat is None or lon is None:
                continue
            pts.append({
                "name": str(row[name_col]) if name_col else "",
                "lat": lat,
                "lon": lon,
                "value": _to_float(row[val_col]) if val_col else 1.0,
            })
        result["points"] = pts

    elif info["detectedType"] == "arcs":
        arcs = []
        val_col = info["valueCol"]
        for _, row in df.iterrows():
            fl, flo = _to_float(row[info["fromLatCol"]]), _to_float(row[info["fromLonCol"]])
            tl, tlo = _to_float(row[info["toLatCol"]]), _to_float(row[info["toLonCol"]])
            if None in (fl, flo, tl, tlo):
                continue
            arcs.append({
                "from": [flo, fl],
                "to": [tlo, tl],
                "fromName": str(row.get("from_name", row.get("origin", ""))),
                "toName": str(row.get("to_name", row.get("dest", ""))),
                "value": _to_float(row[val_col]) if val_col else 1.0,
            })
        result["arcs"] = arcs

    else:
        records = []
        unmatched = []
        rcol = info["regionCol"]
        vcol = info["valueCol"]
        if rcol and vcol:
            for _, row in df.iterrows():
                raw_key = str(row[rcol]).strip()
                val = _to_float(row[vcol])
                if not raw_key or val is None:
                    continue
                matched = match_region(basemap, raw_key)
                if matched:
                    records.append({"code": matched[0], "name": matched[1], "value": val})
                else:
                    unmatched.append(raw_key)
        result["records"] = records
        result["matchedCount"] = len(records)
        result["unmatchedSample"] = unmatched[:8]

    return result
