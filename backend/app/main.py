"""Maupertuis FastAPI backend: basemaps, PxWeb (StatFin/Luke), geospatial analysis, file uploads, and presets."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .basemaps import list_basemaps, load_basemap_topojson
from .config import APP_VERSION
from .connectors.ai_agent import check_ai_status, list_provider_models, run_ai_prompt
from .connectors.geocoder import geocode_place
from .connectors.lipas import LIPAS_PRESET_TYPES, query_lipas_sites
from .connectors.prh import POPULAR_TOL_CODES, search_prh_companies
from .connectors.pxweb import (
    CURATED_PXWEB_TABLES,
    PROVIDERS,
    browse_pxweb,
    get_pxweb_metadata,
    query_pxweb_choropleth,
    search_pxweb,
)
from .connectors.uljas import CURATED_CN4_PRODUCTS, query_uljas_trade
from .presets import PRESET_INDEX, load_preset
from .spatial import analyze_population_in_radii, analyze_population_in_radius, compute_metric_buffer_geojson
from .upload import parse_uploaded_file

app = FastAPI(
    title="Maupertuis API",
    description="Kartta-infograafien taustapalvelu: karttapohjat, StatFin/Luke PxWeb, Tulli Uljas, LIPAS, PRH/YTJ, paikkatietoanalyysi ja tiedostotuonti.",
    version=APP_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PxWebQueryRequest(BaseModel):
    provider: str = "statfin"
    path: str = ""
    customUrl: Optional[str] = None
    geoVar: Optional[str] = None
    basemap: str = "finland_maakunnat"
    selections: Optional[dict[str, list[str]]] = None
    rawQuery: Optional[dict[str, Any]] = None


class BufferRequest(BaseModel):
    lon: float
    lat: float
    radiusKm: float = 100.0
    radiiKm: Optional[list[float]] = None
    placeName: str = "Valittu piste"
    includePopulation: bool = True


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "maupertuis-backend", "version": APP_VERSION}


@app.get("/api/basemaps")
async def api_list_basemaps() -> list[dict[str, Any]]:
    return list_basemaps()


@app.get("/api/basemaps/{basemap_id}")
async def api_get_basemap(basemap_id: str) -> dict[str, Any]:
    try:
        return load_basemap_topojson(basemap_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/presets")
async def api_list_presets() -> list[dict[str, Any]]:
    return PRESET_INDEX


@app.get("/api/presets/{preset_id}")
async def api_get_preset(preset_id: str) -> dict[str, Any]:
    try:
        return await load_preset(preset_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Esimerkkikartan lataus epäonnistui: {exc}") from exc


@app.get("/api/pxweb/providers")
async def api_pxweb_providers() -> dict[str, Any]:
    return {"providers": PROVIDERS, "curated": CURATED_PXWEB_TABLES}


@app.get("/api/pxweb/browse")
async def api_pxweb_browse(
    provider: str = Query("statfin"),
    path: str = Query(""),
) -> list[dict[str, Any]]:
    try:
        return await browse_pxweb(provider, path)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"PxWeb-selaus epäonnistui: {exc}") from exc


@app.get("/api/pxweb/search")
async def api_pxweb_search(
    provider: str = Query("statfin"),
    q: str = Query(""),
) -> list[dict[str, Any]]:
    try:
        return await search_pxweb(provider, q)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"PxWeb-haku epäonnistui: {exc}") from exc


@app.get("/api/pxweb/metadata")
async def api_pxweb_metadata(
    provider: str = Query("statfin"),
    path: str = Query(""),
    customUrl: Optional[str] = Query(None),
) -> dict[str, Any]:
    try:
        return await get_pxweb_metadata(provider, path, customUrl)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Taulukon metatietojen haku epäonnistui: {exc}") from exc


@app.post("/api/pxweb/query")
async def api_pxweb_query(req: PxWebQueryRequest) -> dict[str, Any]:
    try:
        return await query_pxweb_choropleth(
            provider=req.provider,
            path=req.path,
            custom_url=req.customUrl,
            geo_var=req.geoVar,
            basemap=req.basemap,
            selections=req.selections,
            raw_query=req.rawQuery,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"PxWeb-kysely epäonnistui: {exc}") from exc


@app.get("/api/uljas/products")
async def api_uljas_products() -> list[dict[str, str]]:
    return CURATED_CN4_PRODUCTS


@app.get("/api/uljas/trade")
async def api_uljas_trade(
    cn: str = Query("0406"),
    year: int = Query(2024),
    scope: str = Query("europe"),
) -> dict[str, Any]:
    try:
        return await query_uljas_trade(cn_code=cn, year=year, scope=scope)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Tulli Uljas -kysely epäonnistui: {exc}") from exc


@app.get("/api/lipas/types")
async def api_lipas_types() -> list[dict[str, Any]]:
    return LIPAS_PRESET_TYPES


@app.get("/api/lipas/sites")
async def api_lipas_sites(
    typeCode: int = Query(4110),
    q: str = Query(""),
    limit: int = Query(120),
) -> dict[str, Any]:
    try:
        return await query_lipas_sites(type_code=typeCode, search=q, limit=min(limit, 200))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LIPAS-kysely epäonnistui: {exc}") from exc


@app.get("/api/prh/industries")
async def api_prh_industries() -> list[dict[str, str]]:
    return POPULAR_TOL_CODES


@app.get("/api/prh/companies")
async def api_prh_companies(
    name: str = Query(""),
    location: str = Query(""),
    tol: str = Query(""),
    form: str = Query(""),
) -> dict[str, Any]:
    try:
        return await search_prh_companies(
            name=name,
            location=location,
            main_business_line=tol,
            company_form=form,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"PRH/YTJ-kysely epäonnistui: {exc}") from exc


@app.get("/api/geocode")
async def api_geocode(
    q: str = Query(""),
    country: str = Query("fi"),
) -> list[dict[str, Any]]:
    try:
        return await geocode_place(query=q, country_codes=country)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Paikkahaku epäonnistui: {exc}") from exc


@app.post("/api/spatial/radius-analysis")
async def api_spatial_radius(req: BufferRequest) -> dict[str, Any]:
    if req.radiiKm and len(req.radiiKm) > 0:
        if any(r <= 0 or r > 3000 for r in req.radiiKm):
            raise HTTPException(status_code=400, detail="Säteiden tulee olla 1–3000 km.")
        if req.includePopulation:
            return await analyze_population_in_radii(req.lon, req.lat, req.radiiKm, req.placeName)
    if req.radiusKm <= 0 or req.radiusKm > 3000:
        raise HTTPException(status_code=400, detail="Säteen tulee olla 1–3000 km.")
    if req.includePopulation:
        return await analyze_population_in_radius(req.lon, req.lat, req.radiusKm, req.placeName)
    return {
        "placeName": req.placeName,
        "center": [req.lon, req.lat],
        "radiusKm": req.radiusKm,
        "bufferGeojson": compute_metric_buffer_geojson(req.lon, req.lat, req.radiusKm),
        "densityPoints": [],
        "live": True,
    }


@app.post("/api/upload/parse")
async def api_upload_parse(
    file: UploadFile = File(...),
    basemap: Optional[str] = Form(None),
) -> dict[str, Any]:
    content = await file.read()
    try:
        return parse_uploaded_file(file.filename or "data.csv", content, basemap_override=basemap or None)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Tiedoston luku epäonnistui: {exc}") from exc


class AiPromptRequest(BaseModel):
    prompt: str
    provider: str = "builtin"
    model: Optional[str] = None
    ollamaUrl: str = "http://127.0.0.1:11434"
    currentProject: Optional[dict[str, Any]] = None


@app.get("/api/ai/status")
async def api_ai_status(ollamaUrl: str = Query("http://127.0.0.1:11434")) -> dict[str, Any]:
    return await check_ai_status(ollama_url=ollamaUrl)


@app.get("/api/ai/models")
async def api_ai_models(
    provider: str = Query("gemini"),
    ollamaUrl: str = Query("http://127.0.0.1:11434"),
    x_ai_api_key: Optional[str] = Header(default=None, alias="X-AI-Api-Key"),
) -> dict[str, Any]:
    try:
        return await list_provider_models(
            provider=provider,
            api_key=x_ai_api_key,
            ollama_url=ollamaUrl,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Mallilistan haku epäonnistui: {exc}") from exc


@app.post("/api/ai/generate")
async def api_ai_generate(
    req: AiPromptRequest,
    x_ai_api_key: Optional[str] = Header(default=None, alias="X-AI-Api-Key"),
) -> dict[str, Any]:
    try:
        return await run_ai_prompt(
            prompt=req.prompt,
            provider=req.provider,
            model=req.model,
            api_key=x_ai_api_key,
            ollama_url=req.ollamaUrl,
            current_project=req.currentProject,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI-kartturin suoritus epäonnistui: {exc}") from exc


# Optionally serve built frontend bundle when running as a single-port server
_FRONTEND_DIST = __import__("pathlib").Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _FRONTEND_DIST.exists():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=str(_FRONTEND_DIST), html=True), name="frontend")
