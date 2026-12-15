"""AI Cartographer: multi-provider (Gemini, Ollama, OpenAI, Claude, built-in) natural-language map generator & editor."""
from __future__ import annotations

import json
import os
import re
from typing import Any, Optional

import httpx
from shapely.geometry import Point as ShapelyPoint, shape as shapely_shape
from shapely.ops import unary_union

from ..config import HTTP_TIMEOUT, USER_AGENT
from ..presets import load_preset
from ..spatial import analyze_population_in_radii, analyze_population_in_radius
from .geocoder import geocode_place
from .lipas import LIPAS_PRESET_TYPES, query_lipas_sites
from .prh import POPULAR_TOL_CODES, search_prh_companies
from .roads import get_roads_leading_to
from .uljas import CURATED_CN4_PRODUCTS, query_uljas_trade

DEFAULT_MODELS: dict[str, str] = {
    "gemini": "gemini-3.8-flash",
    "ollama": "qwen3:8b",
    "openai": "gpt-5.4-mini",
    "anthropic": "claude-sonnet-4-6",
    "builtin": "local-rules",
}

SUGGESTED_MODELS: dict[str, list[str]] = {
    "gemini": [
        "gemini-3.8-flash",
        "gemini-4-hydrogen",
        "gemini-4-argon",
        "gemini-4-carbon",
        "gemini-3.6-flash",
        "gemini-3.1-flash-lite",
    ],
    "openai": [
        "gpt-5.4-mini",
        "gpt-5-mini",
        "gpt-5-nano",
        "gpt-6.2-sol",
        "gpt-6.3-astra",
        "gpt-5.5",
    ],
    "anthropic": [
        "claude-sonnet-4-6",
        "claude-sonnet-5",
        "claude-haiku-4-5",
        "claude-opus-4-8",
    ],
    "ollama": [
        "qwen3:8b",
        "gemma3:4b",
        "llama3.2",
        "qwen2.5:7b",
    ],
    "builtin": ["local-rules"],
}

ENV_KEY_NAMES: dict[str, str] = {
    "gemini": "GEMINI_API_KEY",
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
}

SYSTEM_PROMPT = """Olet Maupertuis-kartta-infograafistudion AI-kartturi.
Tehtäväsi on kääntää käyttäjän suomen- tai englanninkielinen pyyntö tarkaksi JSON-toimintasuunnitelmaksi.
ÄLÄ koskaan keksi virallisia tilastoja, jos oikea viranomaisrajapinta on käytettävissä! Käytä aina työkaluja.

Palauta AINOASTAAN validi JSON-objekti tässä muodossa:
{
  "reply": "Lyhyt ystävällinen suomenkielinen selitys mitä tehtiin.",
  "action": "tulli_uljas | lipas | prh | radius_population | preset | custom_points | custom_routes | edit_current",
  "params": { ... },
  "style": {
    "theme": "nordic-editorial | scandi-minimal | nordic-forest | warm-terracotta | midnight-slate | print-mono",
    "harmonizeLayers": true,
    "title": "...",
    "subtitle": "...",
    "basemap": "finland_maakunnat | finland_kunnat | europe | world",
    "projection": "finland | europe | equalEarth | naturalEarth | mercator",
    "aspectRatio": "16:9 | 4:3 | 4:5 | 1:1",
    "showGraticule": false,
    "arcCurvature": -0.35,
    "flipArcs": false,
    "arcWidthMode": "proportional | fixed",
    "arcMaxWidth": 6,
    "showArrows": true,
    "pointSizeField": "value | vertical | lifts",
    "pointScale": 1.2,
    "labelMode": "none | auto | all",
    "labelFontSize": 11,
    "palette": "greens | blues | terracotta | warm-amber | diverging-brown-teal | diverging-red-blue | viridis | greys",
    "layerColor": "#185A70",
    "negativeColor": "#C0392B"
  }
}

TÄRKEÄÄ KERROSTEN LISÄÄMISESTÄ JA MONIVAIHEISISTA PYYNNÖISTÄ:
- Jos käyttäjä pyytää SAMASSA viestissä useita eri aineistoja (esim. sädeympyrät + tiet JA niiden sisälle hiihtokeskukset), palauta "actions"-taulukko, joka suoritetaan peräkkäin:
  {
    "reply": "Lyhyt selitys...",
    "actions": [
      { "action": "radius_population", "params": { "placeName": "Muurame", "radiiKm": [50, 100, 250, 350], "includeRoads": true } },
      { "action": "lipas", "params": { "typeCode": 4110, "appendToCurrent": true, "filterInsideBuffer": true } }
    ],
    "style": { ... }
  }
- Jos käyttäjä pyytää LISÄÄMÄÄN uuden aineiston parhaillaan auki olevan kartan päälle (esim. "Lisää ympyröiden sisälle myös hiihtokeskukset"), ÄLÄ käytä pelkkää "edit_current"-toimintoa! Käytä oikeaa datatoimintoa ("lipas", "prh", "custom_points", "custom_routes") ja aseta params-kenttään:
  - "appendToCurrent": true  (säilyttää nykyisen kartan ympyrät, tiet ja kerrokset ja lisää uuden kerroksen niiden päälle!)
  - "filterInsideBuffer": true  (jos käyttäjä pyytää kohteet nykyisten sädeympyröiden sisälle, suodattaa pisteet tarkasti ympyröiden sisään!)

Käytettävissä olevat toiminnot (action + params):
1. "tulli_uljas": Suomen ulkomaankauppa tuoteryhmittäin (Tulli Uljas API, aito viranomaisdata).
   params: { "cn": "0406", "year": 2024, "scope": "europe" | "world" }
   Esimerkkejä CN4-koodeista: 0406=juusto, 4407=sahatavara, 4802=paperi, 0901=kahvi, 2203=olut, 8703=henkilöautot, 0302=kala, 8517=puhelimet/verkkolaitteet, 7219=teräs, 2710=polttoaineet.
2. "lipas": Suomen liikunta- ja ulkoilupaikat (LIPAS v2 API, aito data — sijainti, rinteet, hissit, korkeusero).
   params: { "typeCode": 4110, "search": "", "appendToCurrent": false, "filterInsideBuffer": false }
   Tyyppikoodit: 4110=hiihtokeskukset, 3110=uimahallit, 2520=jäähallit, 1360=golfkentät, 204=laavut/kodat, 202=uimarannat, 1540=yleisurheilukentät, 4310=hyppyrimäet.
3. "prh": Suomalaiset yritykset (PRH/YTJ API v3, aito data — nimi, Y-tunnus, kunta, toimiala; EI tilinpäätöslukuja!).
   params: { "tol": "11050", "name": "", "location": "", "mode": "choropleth" | "points", "appendToCurrent": false, "filterInsideBuffer": false }
   TOL-esimerkkejä: 11050=panimot, 62010=ohjelmistot, 56101=ravintolat, 10510=meijerit/juusto, 16100=sahat, 02200=puunkorjuu, 41200=rakentaminen.
4. "radius_population": Yksi tai useampi samankeskinen metrimittainen säde + oikea 5x5 km väestöruutulaskenta (Tilastokeskus WFS) ja jokaiselle ympyrälle oma väestönumero, sekä valinnaisesti kohteeseen johtavat päämaantiet (Valtatiet).
   params: { "placeName": "Muurame", "radiiKm": [50, 100, 250], "includeRoads": true }
   (Yksittäiselle säteelle käy myös "radiusKm": 200 tai "radiiKm": [200]. Aseta "includeRoads": true aina kun käyttäjä pyytää kohteeseen johtavia teitä, maanteitä tai väyliä!)
5. "preset": Valmiit rikkaat esimerkit.
   params: { "presetId": "kittila_flights | finland_ski_resorts | finland_logging_2025 | cheese_trade_2024 | jyvaskyla_350km | statfin_population_2025" }
6. "custom_points": Jos aiheelle tai pyydetylle mittarille EI ole ilmaista rajapintaa (esim. yritysten/hiihtokeskusten LIIKEVOITTO, tulos, liikevaihto, kävijämäärä, suurimmat järvet, satamat), käytä tätä! Listaa kohteet ja arvot (myös negatiiviset luvut sallittu!); taustapalvelu geokoodaa ne automaattisesti. Aseta tarvittaessa style.layerColor (esim. "#1F6344") ja style.negativeColor (esim. "#C0392B"), ja kerro reply-tekstissä selkeästi, että ilmaisista rajapinnoista ei löydy tilinpäätöslukuja joten luvut ovat arvioita/luonnos, jota käyttäjä voi muokata Data-välilehdellä.
   params: { "title": "...", "subtitle": "...", "basemap": "finland_maakunnat | europe | world", "unit": "t€", "appendToCurrent": false, "filterInsideBuffer": false, "points": [{"name": "Levi", "placeQuery": "Levi, Kittilä, Finland", "value": 4200}, {"name": "Esimerkki", "placeQuery": "...", "value": -150}] }
7. "custom_routes": Reitti- tai lentokartta (esim. lennot Rovaniemelle tai laivareitit); taustapalvelu geokoodaa lähtö- ja kohdepaikat!
   params: { "title": "...", "subtitle": "...", "basemap": "europe | world | finland_maakunnat", "unit": "vuoroa/vk", "appendToCurrent": false, "routes": [{"fromName": "Lontoo", "fromQuery": "London, UK", "toName": "Rovaniemi", "toQuery": "Rovaniemi, Finland", "value": 10}] }
8. "edit_current": Muokkaa VAIN parhaillaan auki olevan kartan tyyliä, kaarevuutta, nuolia, nimiä, teemaa, kuplan mittaria, negatiivisten arvojen väriä tai otsikoita (käytä "style"-kenttää!).

Jätä "style"-kenttään vain ne avaimet, joita pyyntö koskee. Jos käyttäjä pyytää kaartamaan viivoja ylöspäin, aseta arcCurvature negatiiviseksi (esim. -0.35), alaspäin positiiviseksi (0.35) tai suoraksi (0). Jos käyttäjä pyytää negatiivisille arvoille eri värin, aseta style.negativeColor (esim. "#C0392B") ja style.layerColor (esim. "#1F6344").
"""


async def check_ai_status(ollama_url: str = "http://127.0.0.1:11434") -> dict[str, Any]:
    """Return available server-side API keys (boolean only!) and live Ollama status + installed models."""
    server_keys = {
        provider: bool(os.getenv(env_var))
        for provider, env_var in ENV_KEY_NAMES.items()
    }

    ollama_online = False
    ollama_models: list[str] = []
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            r = await client.get(f"{ollama_url.rstrip('/')}/api/tags")
            if r.status_code == 200:
                data = r.json()
                ollama_models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
                ollama_online = True
    except Exception:
        ollama_online = False

    return {
        "defaultModels": DEFAULT_MODELS,
        "suggestedModels": SUGGESTED_MODELS,
        "serverKeys": server_keys,
        "ollama": {
            "online": ollama_online,
            "url": ollama_url,
            "models": ollama_models,
        },
    }


async def list_provider_models(
    provider: str,
    api_key: Optional[str] = None,
    ollama_url: str = "http://127.0.0.1:11434",
) -> dict[str, Any]:
    """Dynamically fetch live model IDs available to the user's API key (or local Ollama)."""
    prov = provider.strip().lower()
    if prov == "builtin":
        return {"provider": prov, "live": True, "models": ["local-rules"]}

    if prov == "ollama":
        async with httpx.AsyncClient(timeout=6.0) as client:
            r = await client.get(f"{ollama_url.rstrip('/')}/api/tags")
            r.raise_for_status()
            models = [m.get("name", "") for m in r.json().get("models", []) if m.get("name")]
        return {"provider": prov, "live": True, "models": models}

    eff_key = (api_key or "").strip() or (os.getenv(ENV_KEY_NAMES[prov]) if prov in ENV_KEY_NAMES else "")
    if not eff_key:
        return {"provider": prov, "live": False, "models": SUGGESTED_MODELS.get(prov, [])}

    async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": USER_AGENT}) as client:
        if prov == "gemini":
            r = await client.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                headers={"x-goog-api-key": eff_key},
                params={"pageSize": 100},
            )
            r.raise_for_status()
            raw = r.json().get("models", [])
            models = [
                str(m.get("name", "")).removeprefix("models/")
                for m in raw
                if "generateContent" in (m.get("supportedGenerationMethods") or [])
                and "gemini" in str(m.get("name", "")).lower()
                and not any(skip in str(m.get("name", "")).lower() for skip in ("embedding", "imagen", "veo", "tts", "audio"))
            ]
            # Sort newest generation first
            models.sort(reverse=True)
            return {"provider": prov, "live": True, "models": models[:30]}

        if prov == "openai":
            r = await client.get(
                "https://api.openai.com/v1/models",
                headers={"Authorization": f"Bearer {eff_key}"},
            )
            r.raise_for_status()
            raw = r.json().get("data", [])
            raw.sort(key=lambda m: m.get("created", 0), reverse=True)
            models = [
                str(m.get("id", ""))
                for m in raw
                if re.match(r"^(gpt-|o[1-9]|chatgpt-)", str(m.get("id", "")))
                and not any(skip in str(m.get("id", "")).lower() for skip in ("realtime", "audio", "transcribe", "tts", "image", "search", "instruct"))
            ]
            return {"provider": prov, "live": True, "models": models[:30]}

        if prov == "anthropic":
            r = await client.get(
                "https://api.anthropic.com/v1/models",
                headers={"x-api-key": eff_key, "anthropic-version": "2023-06-01"},
                params={"limit": 50},
            )
            r.raise_for_status()
            raw = r.json().get("data", [])
            models = [str(m.get("id", "")) for m in raw if m.get("id")]
            return {"provider": prov, "live": True, "models": models[:30]}

    return {"provider": prov, "live": False, "models": SUGGESTED_MODELS.get(prov, [])}


def _extract_json_block(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    # Strip markdown fences if present
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", cleaned, flags=re.S)
        if m:
            return json.loads(m.group(0))
        raise ValueError("Tekoäly ei palauttanut jäsenneltävää JSON-suunnitelmaa.")


def _summarize_current_project(current_project: Optional[dict[str, Any]]) -> str:
    if not current_project:
        return "Ei auki olevaa karttaa."
    layers_desc = [
        f"- {l.get('name')} (id={l.get('id')}, type={l.get('type')}, sizeField={l.get('sizeField', 'value')}, arcCurvature={l.get('arcCurvature')})"
        for l in current_project.get("layers", [])
    ]
    summary = current_project.get("analysisSummary") or {}
    ring_note = ""
    if summary.get("placeName"):
        rings = summary.get("rings") or []
        if rings:
            r_list = "/".join(str(r.get("radiusKm")) for r in rings)
            ring_note = f"\nAktiiviset sädeympyrät: {summary.get('placeName')} ({r_list} km) — voit lisätä kohteita niiden sisälle parametrilla appendToCurrent: true, filterInsideBuffer: true."
        elif summary.get("radiusKm"):
            ring_note = f"\nAktiivinen sädeympyrä: {summary.get('placeName')} ({summary.get('radiusKm')} km) — voit lisätä kohteita sen sisälle parametrilla appendToCurrent: true, filterInsideBuffer: true."
    return (
        f"Nykyinen kartta:\n"
        f"Otsikko: {current_project.get('title')}\n"
        f"Karttapohja: {current_project.get('basemap')}, Projektio: {current_project.get('projection')}, Teema: {current_project.get('theme')}"
        f"{ring_note}\n"
        f"Kerrokset:\n" + ("\n".join(layers_desc) if layers_desc else "(tyhjä)")
    )


async def _call_gemini(prompt: str, context: str, api_key: str, model: str) -> dict[str, Any]:
    clean_model = model.removeprefix("models/")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [
            {"role": "user", "parts": [{"text": f"{context}\n\nKäyttäjän pyyntö: {prompt}"}]}
        ],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }
    async with httpx.AsyncClient(
        timeout=45.0,
        headers={"x-goog-api-key": api_key, "User-Agent": USER_AGENT},
    ) as client:
        resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            raise ValueError(f"Gemini API virhe ({resp.status_code}): {resp.text[:240]}")
        data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    return _extract_json_block(text)


async def _call_ollama(prompt: str, context: str, ollama_url: str, model: str) -> dict[str, Any]:
    url = f"{ollama_url.rstrip('/')}/api/chat"
    payload = {
        "model": model,
        "stream": False,
        "format": "json",
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{context}\n\nKäyttäjän pyyntö: {prompt}"},
        ],
        "options": {"temperature": 0.2},
    }
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            raise ValueError(f"Ollama virhe ({resp.status_code}): {resp.text[:240]}")
        data = resp.json()
    text = data.get("message", {}).get("content", "")
    return _extract_json_block(text)


async def _call_openai(prompt: str, context: str, api_key: str, model: str) -> dict[str, Any]:
    url = "https://api.openai.com/v1/chat/completions"
    payload: dict[str, Any] = {
        "model": model,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{context}\n\nKäyttäjän pyyntö: {prompt}"},
        ],
    }
    # Newer GPT-5/GPT-6 and o-series reasoning models reject custom temperature values
    if not re.match(r"^(gpt-5|gpt-6|o[1-9])", model.lower()):
        payload["temperature"] = 0.2

    async with httpx.AsyncClient(
        timeout=45.0,
        headers={"Authorization": f"Bearer {api_key}", "User-Agent": USER_AGENT},
    ) as client:
        resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            raise ValueError(f"OpenAI API virhe ({resp.status_code}): {resp.text[:240]}")
        data = resp.json()
    text = data["choices"][0]["message"]["content"]
    return _extract_json_block(text)


async def _call_anthropic(prompt: str, context: str, api_key: str, model: str) -> dict[str, Any]:
    url = "https://api.anthropic.com/v1/messages"
    payload = {
        "model": model,
        "max_tokens": 2048,
        "temperature": 0.2,
        "system": SYSTEM_PROMPT,
        "messages": [
            {"role": "user", "content": f"{context}\n\nKäyttäjän pyyntö: {prompt}"}
        ],
    }
    async with httpx.AsyncClient(
        timeout=40.0,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "User-Agent": USER_AGENT,
        },
    ) as client:
        resp = await client.post(url, json=payload)
        if resp.status_code >= 400:
            raise ValueError(f"Claude API virhe ({resp.status_code}): {resp.text[:220]}")
        data = resp.json()
    text = data["content"][0]["text"]
    return _extract_json_block(text)


def _extract_radii_from_text(text: str) -> list[int]:
    """Extract one or more radius values in km (e.g. '50/100/250 km', '50, 100 ja 250 km', '200 km')."""
    low = text.lower()
    found: list[int] = []

    # Group pattern like "50/100/250 km" or "50, 100 ja 250 km"
    for grp in re.findall(r"(\d{1,4}(?:\s*(?:[/,]|ja|and)\s*\d{1,4})*)\s*km\b", low):
        for num in re.findall(r"\d{1,4}", grp):
            v = int(num)
            if 5 <= v <= 3000:
                found.append(v)

    # Also catch standalone "50 km ... 100 km ... 250 km"
    for num in re.findall(r"\b(\d{1,4})\s*km\b", low):
        v = int(num)
        if 5 <= v <= 3000:
            found.append(v)

    return sorted(set(found))[:5]


def _wants_roads_from_text(text: str) -> bool:
    low = text.lower()
    return bool(re.search(r"\b(tie|tiet|tietä|teitä|maantie\w*|valtatie\w*|väylä\w*|roads?|highways?)\b", low))


def _normalize_finnish_place(word: str) -> str:
    """Strip common Finnish locative/genitive suffixes from a place name while preserving stem vowels."""
    w = word.strip(".,;:!?()\"'")
    # Illative double vowel + n (Muurameen -> Muurame, Jyväskylään -> Jyväskylä, Ouluun -> Oulu, Helsinkiin -> Helsinki)
    m_ill = re.match(r"^(.+?)([aeiouyäö])\2n$", w, flags=re.I)
    if m_ill and len(m_ill.group(1)) >= 2:
        return m_ill.group(1) + m_ill.group(2)
    # Inessive/elative/adessive/ablative/allative
    for suf in ("sta", "stä", "ssa", "ssä", "lla", "llä", "lta", "ltä", "lle", "ksi"):
        if w.lower().endswith(suf) and len(w) > len(suf) + 2:
            return w[: -len(suf)]
    # Genitive -n (Muuramen -> Muurame, Oulun -> Oulu), avoid stripping words ending naturally in -nen? No city ends in -nen except Kauniainen
    if w.lower().endswith("n") and not w.lower().endswith("nen") and len(w) > 4:
        return w[:-1]
    return w


def _extract_finnish_place_name(prompt: str) -> str:
    low = prompt.lower()
    city_map = {
        "muurame": "Muurame",
        "tampere": "Tampere",
        "helsin": "Helsinki",
        "jyväskyl": "Jyväskylä",
        "oulu": "Oulu",
        "turu": "Turku",
        "kuopio": "Kuopio",
        "rovaniem": "Rovaniemi",
        "vaasa": "Vaasa",
        "joensuu": "Joensuu",
        "laht": "Lahti",
        "pori": "Pori",
        "lappeenran": "Lappeenranta",
        "kajaani": "Kajaani",
        "seinäjo": "Seinäjoki",
        "mikkeli": "Mikkeli",
        "kotka": "Kotka",
        "kokkola": "Kokkola",
        "kemi": "Kemi",
        "hämeenlinn": "Hämeenlinna",
        "kouvol": "Kouvola",
        "savonlinn": "Savonlinna",
        "porvoo": "Porvoo",
        "rauma": "Rauma",
        "salo": "Salo",
    }
    for stem, cname in city_map.items():
        if stem in low:
            return cname

    stopwords = {
        "laske", "näytä", "tee", "luo", "hae", "päivitetään", "lisätään", "vaihdetaan",
        "haluan", "kuinka", "väestö", "suomen", "suomi", "tilastokeskuksen", "tilastokeskus",
        "luke", "tulli", "lipas", "euroopan", "maailman", "jos", "rakenna", "muokkaa",
    }
    cap = re.findall(r"\b([A-ZÅÄÖ][a-zåäö\-]{2,})\b", prompt)
    for c in reversed(cap):
        if c.lower() not in stopwords:
            return _normalize_finnish_place(c)
    return "Jyväskylä"


def _has_buffer_layers(current_project: Optional[dict[str, Any]]) -> bool:
    if not current_project:
        return False
    return any(
        l.get("visible", True) and l.get("type") == "buffer" and l.get("geojson")
        for l in current_project.get("layers", [])
    )


def _wants_append_to_current(text: str, current_project: Optional[dict[str, Any]]) -> bool:
    if not current_project or not current_project.get("layers"):
        return False
    low = text.lower()
    # Explicit replacement phrases disable append
    if any(k in low for k in ("uusi kartta", "korvaa kartta", "tyhjennä", "aloita alusta")):
        return False
    return any(
        k in low
        for k in (
            "lisää",
            "lisätään",
            "myös",
            "päälle",
            "nykyiseen",
            "tähän karttaan",
            "sama kartta",
            "ympyröiden sisäll",
            "ympyrän sisäll",
            "säteen sisäll",
            "säteiden sisäll",
            "mukana",
            "mukaan",
            "add ",
            "also",
            "overlay",
            "on top",
        )
    )


def _wants_filter_inside_buffer(text: str, current_project: Optional[dict[str, Any]]) -> bool:
    if not _has_buffer_layers(current_project):
        return False
    low = text.lower()
    return any(
        k in low
        for k in (
            "ympyröiden sisäll",
            "ympyrän sisäll",
            "ympyröihin",
            "ympyrään",
            "ympyröiden alue",
            "säteen sisäll",
            "säteiden sisäll",
            "sisälle",
            "sisään",
            "sisällä",
            "inside the circle",
            "inside the ring",
            "within the radius",
        )
    )


def _filter_points_inside_buffers(
    points: list[dict[str, Any]],
    current_project: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[tuple[int, int]]]:
    """Spatially filter WGS84 point dicts to those inside the current project's visible buffer circles."""
    buf_polys: list[tuple[int, Any]] = []
    for layer in current_project.get("layers", []):
        if not layer.get("visible", True) or layer.get("type") != "buffer":
            continue
        gj = layer.get("geojson")
        if not isinstance(gj, dict):
            continue
        geom = gj.get("geometry") if gj.get("type") == "Feature" else gj
        if not geom:
            continue
        try:
            poly = shapely_shape(geom)
            r_km = int(round(float((gj.get("properties") or {}).get("radius_km") or 0)))
            buf_polys.append((r_km, poly))
        except Exception:
            continue

    if not buf_polys:
        return points, []

    buf_polys.sort(key=lambda item: item[0])
    outer_poly = unary_union([poly for _, poly in buf_polys])

    kept: list[dict[str, Any]] = []
    ring_counts_map: dict[int, int] = {r: 0 for r, _ in buf_polys if r > 0}
    for pt in points:
        try:
            sp = ShapelyPoint(float(pt["lon"]), float(pt["lat"]))
        except (KeyError, TypeError, ValueError):
            continue
        if outer_poly.contains(sp):
            kept.append(pt)
            for r_km, poly in buf_polys:
                if r_km > 0 and poly.contains(sp):
                    ring_counts_map[r_km] += 1

    ring_counts = sorted(ring_counts_map.items(), key=lambda x: x[0])
    return kept, ring_counts


def _merge_layers_into_project(
    current_project: dict[str, Any],
    new_layers: list[dict[str, Any]],
    attribution: str = "",
    filter_inside_buffer: bool = False,
) -> tuple[dict[str, Any], list[tuple[int, int]], int, int]:
    """Append new data layers onto an existing MapProject without wiping out circles, roads, or KPI summaries."""
    proj = json.loads(json.dumps(current_project))
    ring_counts: list[tuple[int, int]] = []
    total_before = 0
    total_after = 0

    processed_layers: list[dict[str, Any]] = []
    for lyr in new_layers:
        cloned = json.loads(json.dumps(lyr))
        if cloned.get("type") == "points" and isinstance(cloned.get("points"), list):
            pts = cloned["points"]
            total_before += len(pts)
            if filter_inside_buffer and _has_buffer_layers(proj):
                pts, r_counts = _filter_points_inside_buffers(pts, proj)
                cloned["points"] = pts
                if r_counts:
                    ring_counts = r_counts
                # Refresh layer display count in parentheses if present
                base_name = re.sub(r"\s*\(\d+\)\s*$", "", str(cloned.get("name") or "Kohteet"))
                cloned["name"] = f"{base_name} ({len(pts)})"
                # Give overlaid points a crisp contrasting color on warm population-ring maps
                if cloned.get("color") in (None, "#185A70", "#C45A32"):
                    cloned["color"] = "#0B7285"
            total_after += len(cloned["points"])
        processed_layers.append(cloned)

    new_ids = {l.get("id") for l in processed_layers}
    existing = [l for l in proj.get("layers", []) if l.get("id") not in new_ids]

    # Insert new layers right before any highlighted center pin (e.g. Muurame) so center pin stays crisp on top
    center_idx = next(
        (i for i, l in enumerate(existing) if str(l.get("id", "")).endswith("-center")),
        len(existing),
    )
    proj["layers"] = existing[:center_idx] + processed_layers + existing[center_idx:]

    if attribution:
        cur_src = str(proj.get("source") or "").strip()
        if attribution.lower() not in cur_src.lower():
            proj["source"] = f"{cur_src}, {attribution}" if cur_src else f"Lähde: {attribution}"

    return proj, ring_counts, total_before, total_after


def _extract_radius_step(prompt: str) -> Optional[dict[str, Any]]:
    low = prompt.lower()
    radii_found = _extract_radii_from_text(prompt)
    if not radii_found:
        return None
    if not any(k in low for k in ("säte", "säde", "etäis", "ympär", "ympyr", "väestö", "asukas", "asuu", "ruutu")):
        return None
    place = _extract_finnish_place_name(prompt)
    include_roads = _wants_roads_from_text(prompt)
    return {
        "action": "radius_population",
        "params": {
            "placeName": place,
            "radiiKm": radii_found,
            "radiusKm": radii_found[-1],
            "includeRoads": include_roads,
        },
    }


def _detect_overlay_step(prompt: str) -> Optional[dict[str, Any]]:
    low = prompt.lower()
    lipas_keywords = [
        (("hiihtokesku", "laskettelu"), 4110),
        (("uimahall",), 3110),
        (("jäähall",), 2520),
        (("golf",), 1360),
        (("laavu", "kota", "kodat"), 204),
        (("uimaranta", "uimaranna"), 202),
        (("yleisurheilu",), 1540),
        (("hyppyrimä",), 4310),
    ]
    for kws, tcode in lipas_keywords:
        if any(k in low for k in kws):
            return {
                "action": "lipas",
                "params": {
                    "typeCode": tcode,
                    "search": "",
                    "appendToCurrent": True,
                    "filterInsideBuffer": True,
                },
            }
    prh_keywords = [
        (("panimo", "oluen valmistus"), "11050"),
        (("ohjelmisto", "it-yritys", "softa"), "62010"),
        (("ravintola",), "56101"),
        (("meijeri",), "10510"),
        (("saha", "sahateollisuus"), "16100"),
        (("puunkorjuu",), "02200"),
        (("rakennusyrity", "rakentamin"), "41200"),
    ]
    for kws, tol in prh_keywords:
        if any(k in low for k in kws):
            return {
                "action": "prh",
                "params": {
                    "tol": tol,
                    "name": "",
                    "location": "",
                    "mode": "points",
                    "appendToCurrent": True,
                    "filterInsideBuffer": True,
                },
            }
    return None


def _builtin_parse_prompt(
    prompt: str,
    current_project: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Zero-key Finnish natural-language parser covering open-data tools and style/graphic edits."""
    low = prompt.lower().strip()
    style: dict[str, Any] = {}

    # Detect theme keywords (use word boundaries for short tokens like 'yö' / 'mv' so 'myös' never matches!)
    if re.search(r"\b(tumma\w*|yö|yöteema\w*|yötila\w*|dark|midnight)\b", low):
        style["theme"] = "midnight-slate"
        style["harmonizeLayers"] = True
    elif any(k in low for k in ("metsä", "luonto", "kanto", "vihreä teema", "forest")):
        style["theme"] = "nordic-forest"
        style["harmonizeLayers"] = True
    elif any(k in low for k in ("terrakotta", "hiekka", "lämmin teema")):
        style["theme"] = "warm-terracotta"
        style["harmonizeLayers"] = True
    elif re.search(r"\b(mustavalko\w*|mv|painokelpoi\w*|print)\b", low):
        style["theme"] = "print-mono"
        style["harmonizeLayers"] = True
    elif any(k in low for k in ("minimalist", "skandinaavi", "valkoinen teema")):
        style["theme"] = "scandi-minimal"
        style["harmonizeLayers"] = True
    elif "toimitus" in low:
        style["theme"] = "nordic-editorial"
        style["harmonizeLayers"] = True

    # Detect graphic edit directives
    if any(k in low for k in ("ylöspäin", "ylös", "pohjoiseen")):
        style["arcCurvature"] = -0.38
    elif any(k in low for k in ("alaspäin", "alas", "etelään")):
        style["arcCurvature"] = 0.38
    elif any(k in low for k in ("suora viiva", "suoriksi", "suorat viivat")):
        style["arcCurvature"] = 0.0
    elif any(k in low for k in ("käännä kaar", "käännä viiv")):
        style["flipArcs"] = True

    if any(k in low for k in ("nuol", "suunta")):
        style["showArrows"] = "piilota" not in low and "pois" not in low

    if any(k in low for k in ("kaikki nimet", "näytä nimet", "näytä hiihtokeskusten nimet")):
        style["labelMode"] = "all"
    elif any(k in low for k in ("piilota nimet", "ilman nimiä")):
        style["labelMode"] = "none"

    if "korkeusero" in low:
        style["pointSizeField"] = "vertical"
    elif "hissi" in low:
        style["pointSizeField"] = "lifts"

    if any(k in low for k in ("paksumma", "paksut viivat")):
        style["arcMaxWidth"] = 9.0
    elif any(k in low for k in ("ohuemma", "ohuet viivat")):
        style["arcMaxWidth"] = 3.0

    # 1. Radius + population analysis (supports compound prompts like "50/100/250/350 km Muurame + tiet + hiihtokeskukset"!)
    rad_step = _extract_radius_step(prompt)
    if rad_step:
        p = rad_step["params"]
        radii_str = " / ".join(f"{r}" for r in p["radiiKm"])
        roads_note = " sekä johtavat päämaantiet" if p["includeRoads"] else ""
        overlay_step = _detect_overlay_step(prompt)
        if overlay_step:
            return {
                "reply": f"Lasketaan väestö säteillä {radii_str} km ({p['placeName']}){roads_note} ja lisätään pyydetyt kohteet ympyröiden sisälle.",
                "actions": [rad_step, overlay_step],
                "style": style,
            }
        return {
            "reply": f"Lasketaan väestö säteillä {radii_str} km paikasta {p['placeName']} (Tilastokeskus 5×5 km väestöruudukko){roads_note}.",
            "action": "radius_population",
            "params": p,
            "style": style,
        }

    # 2. Tulli Uljas international trade
    if any(k in low for k in ("vienti", "tuonti", "ulkomaankauppa", "kauppa", "uljas")):
        year_m = re.search(r"\b(201\d|202[0-4])\b", low)
        year = int(year_m.group(1)) if year_m else 2024
        scope = "world" if any(k in low for k in ("maailma", "glob", "world")) else "europe"
        cn = "0406"
        cn_match = re.search(r"\bcn\s*(\d{2,6})\b", low)
        if cn_match:
            cn = cn_match.group(1)
        else:
            product_keywords = [
                ("kahvi", "0901"),
                ("juusto", "0406"),
                ("sahatavara", "4407"),
                ("puu", "4407"),
                ("paperi", "4802"),
                ("kartonki", "4802"),
                ("olut", "2203"),
                ("kalja", "2203"),
                ("auto", "8703"),
                ("kala", "0302"),
                ("lohi", "0302"),
                ("puhelin", "8517"),
                ("teräs", "7219"),
                ("öljy", "2710"),
                ("polttoaine", "2710"),
            ]
            for kw, code in product_keywords:
                if kw in low:
                    cn = code
                    break
        return {
            "reply": f"Haetaan Tullin Uljas -rajapinnasta tuoteryhmän CN {cn} vienti ja tuonti ({year}).",
            "action": "tulli_uljas",
            "params": {"cn": cn, "year": year, "scope": scope},
            "style": style,
        }

    if any(k in low for k in ("negatiiv", "tappio", "miinus")):
        style["negativeColor"] = "#C0392B"
        if "layerColor" not in style:
            style["layerColor"] = "#1F6344"

    # Detect ski resorts + non-open financial/business metric (liikevoitto, liikevaihto, tulos, kävijämäärä)
    metric_match = None
    for kw, label, unit in (
        ("liikevoitto", "Liikevoitto (t€)", "t€"),
        ("tulos", "Tulos (t€)", "t€"),
        ("liikevaihto", "Liikevaihto (M€)", "M€"),
        ("kävijä", "Kävijämäärä", "kävijää"),
    ):
        if kw in low:
            metric_match = (label, unit)
            break

    if metric_match and any(k in low for k in ("hiihtokesku", "laskettelu")):
        m_label, m_unit = metric_match
        return {
            "reply": (
                f"Ilmaisissa avoimissa rajapinnoissa (LIPAS, PRH/YTJ) ei julkaista yritysten {m_label.lower()}-lukuja. "
                f"Hain hiihtokeskusten oikeat sijainnit LIPAS-rajapinnasta ja loin valmiin '{m_label}'-sarakkeen "
                f"havainnearvoilla (vihreä ≥ 0, punainen < 0). Voit syöttää tai liittää tarkat tilinpäätösluvut "
                f"suoraan Excelistä Data-välilehdellä!"
            ),
            "action": "lipas_custom_metric",
            "params": {
                "typeCode": 4110,
                "metricName": m_label,
                "unit": m_unit,
                "signed": m_unit == "t€",
            },
            "style": {
                "layerColor": "#1F6344",
                "negativeColor": "#C0392B",
                **style,
            },
        }

    append_mode = _wants_append_to_current(prompt, current_project)
    filter_buf = _wants_filter_inside_buffer(prompt, current_project)

    # 3. LIPAS sports & recreation
    lipas_keywords = [
        (("hiihtokesku", "laskettelu"), 4110, "Hiihto- ja laskettelukeskukset"),
        (("uimahall",), 3110, "Uimahallit"),
        (("jäähall",), 2520, "Jäähallit"),
        (("golf",), 1360, "Golfkentät"),
        (("laavu", "kota", "kodat"), 204, "Laavut ja kodat"),
        (("uimaranta", "uimaranna"), 202, "Uimarannat"),
        (("yleisurheilu",), 1540, "Yleisurheilukentät"),
        (("hyppyrimä",), 4310, "Hyppyrimäet"),
    ]
    for kws, tcode, label in lipas_keywords:
        if any(k in low for k in kws) and (append_mode or (not style.get("pointSizeField") and not style.get("labelMode"))):
            return {
                "reply": (
                    f"Lisätään nykyiseen karttaan LIPAS-tietokannasta: {label}."
                    if append_mode
                    else f"Haetaan LIPAS-tietokannasta: {label}."
                ),
                "action": "lipas",
                "params": {
                    "typeCode": tcode,
                    "search": "",
                    "appendToCurrent": append_mode,
                    "filterInsideBuffer": filter_buf,
                },
                "style": style,
            }

    # 4. PRH / YTJ companies
    prh_keywords = [
        (("panimo", "oluen valmistus"), "11050"),
        (("ohjelmisto", "it-yritys", "softa"), "62010"),
        (("ravintola",), "56101"),
        (("meijeri",), "10510"),
        (("saha", "sahateollisuus"), "16100"),
        (("puunkorjuu",), "02200"),
        (("rakennusyrity", "rakentamin"), "41200"),
    ]
    for kws, tol in prh_keywords:
        if any(k in low for k in kws):
            mode = "points" if (append_mode or "kupla" in low or "piste" in low) else "choropleth"
            return {
                "reply": (
                    f"Lisätään nykyiseen karttaan PRH/YTJ-rekisterin toimialan TOL {tol} yritykset."
                    if append_mode
                    else f"Haetaan PRH/YTJ-rekisteristä toimialan TOL {tol} yritykset."
                ),
                "action": "prh",
                "params": {
                    "tol": tol,
                    "name": "",
                    "location": "",
                    "mode": mode,
                    "appendToCurrent": append_mode,
                    "filterInsideBuffer": filter_buf,
                },
                "style": style,
            }

    # 4b. Adding roads onto an already-open radius map (e.g. "Lisää vielä tiet tähän karttaan")
    if append_mode and _wants_roads_from_text(prompt) and current_project and current_project.get("analysisSummary"):
        summary = current_project["analysisSummary"]
        place = str(summary.get("placeName") or _extract_finnish_place_name(prompt))
        max_r = float(summary.get("radiusKm") or 250)
        return {
            "reply": f"Lisätään nykyiseen karttaan paikkakuntaan {place} johtavat päämaantiet.",
            "action": "add_roads",
            "params": {"placeName": place, "maxRadiusKm": max_r},
            "style": style,
        }

    # 5. Built-in presets by topic
    if any(k in low for k in ("hakkuu", "metsänhakkuu")):
        return {
            "reply": "Avataan vuoden 2025 metsänhakkuukartta (Luke PxWeb).",
            "action": "preset",
            "params": {"presetId": "finland_logging_2025"},
            "style": style,
        }
    if any(k in low for k in ("kittilä", "lentoreit", "suorat lennot")):
        return {
            "reply": "Avataan suorat lennot Euroopasta Kittilään.",
            "action": "preset",
            "params": {"presetId": "kittila_flights"},
            "style": style,
        }
    if any(k in low for k in ("väkiluku", "kuntien väestö")):
        return {
            "reply": "Haetaan Suomen kuntien väkiluku 2025 (Tilastokeskus StatFin).",
            "action": "preset",
            "params": {"presetId": "statfin_population_2025"},
            "style": style,
        }

    # 6. Pure style/edit request on current map
    if style:
        return {
            "reply": "Päivitettiin auki olevan kartan ulkoasu ja grafiikka-asetukset.",
            "action": "edit_current",
            "params": {},
            "style": style,
        }

    return {
        "reply": (
            "En tunnistanut pyyntöä pikamoodissa. Kokeile esim. '200 km säteellä Tampereesta', "
            "'kahvin vienti ja tuonti 2024', 'Suomen uimahallit', 'Suomen panimot' tai valitse "
            "asetuksista Gemini / paikallinen Ollama täyttä tekoälyä varten!"
        ),
        "action": "edit_current",
        "params": {},
        "style": {},
    }


def _apply_style_patch(project: dict[str, Any], style: dict[str, Any]) -> dict[str, Any]:
    if not style:
        return project
    proj = json.loads(json.dumps(project))
    for field in ("title", "subtitle", "source", "basemap", "projection", "aspectRatio", "showGraticule"):
        if style.get(field) is not None:
            proj[field] = style[field]

    if style.get("theme"):
        proj["theme"] = style["theme"]

    for layer in proj.get("layers", []):
        ltype = layer.get("type")
        if ltype == "arcs":
            if style.get("flipArcs"):
                curr = layer.get("arcCurvature")
                if curr is None:
                    curr = 0.35
                layer["arcCurvature"] = -curr if curr != 0 else -0.35
            if style.get("arcCurvature") is not None:
                layer["arcCurvature"] = float(style["arcCurvature"])
            if style.get("arcWidthMode"):
                layer["arcWidthMode"] = style["arcWidthMode"]
            if style.get("arcMaxWidth") is not None:
                layer["arcMaxWidth"] = float(style["arcMaxWidth"])
            if style.get("showArrows") is not None:
                layer["showArrows"] = bool(style["showArrows"])
            if style.get("layerColor"):
                layer["color"] = style["layerColor"]

        elif ltype == "points":
            is_density = layer.get("sizeMode") == "density"
            if style.get("pointSizeField") and not is_density:
                layer["sizeField"] = style["pointSizeField"]
                layer["sizeMode"] = "proportional"
            if style.get("pointScale") is not None and not is_density:
                layer["pointScale"] = float(style["pointScale"])
            if style.get("labelMode") and not is_density:
                layer["labelMode"] = style["labelMode"]
                layer["showLabels"] = style["labelMode"] != "none"
            if style.get("labelFontSize") is not None and not is_density:
                layer["labelFontSize"] = float(style["labelFontSize"])
            if style.get("layerColor") and not is_density:
                layer["color"] = style["layerColor"]
            if style.get("negativeColor") and not is_density:
                layer["negativeColor"] = style["negativeColor"]

        elif ltype == "choropleth":
            if style.get("palette"):
                layer["palette"] = style["palette"]

    return proj


async def execute_ai_plan(
    plan: dict[str, Any],
    current_project: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Execute a single-step or multi-step structured AI plan using verified real open-data connectors."""
    # Multi-step pipeline: execute each action sequentially, feeding each step's project into the next
    raw_actions = plan.get("actions")
    if isinstance(raw_actions, list) and len(raw_actions) > 0:
        working_project = current_project
        all_steps: list[str] = []
        replies: list[str] = []
        last_action = "multi"
        for idx, sub in enumerate(raw_actions[:4]):
            if not isinstance(sub, dict):
                continue
            sub_plan = {
                "action": sub.get("action", "edit_current"),
                "params": dict(sub.get("params") or {}),
                "style": dict(sub.get("style") or {}),
                "reply": sub.get("reply") or "",
            }
            # Subsequent steps automatically append onto the project produced by earlier steps
            if idx > 0 and sub_plan["action"] in ("lipas", "lipas_custom_metric", "prh", "custom_points", "custom_routes"):
                sub_plan["params"].setdefault("appendToCurrent", True)
            sub_res = await execute_ai_plan(sub_plan, current_project=working_project)
            if sub_res.get("project") is not None:
                working_project = sub_res["project"]
            all_steps.extend(sub_res.get("steps") or [])
            if sub_res.get("reply"):
                replies.append(str(sub_res["reply"]))
            last_action = str(sub_res.get("action") or last_action)

        top_style = plan.get("style") or {}
        if working_project is not None and top_style:
            eff_style = dict(top_style)
            eff_style.pop("layerColor", None)
            if eff_style:
                working_project = _apply_style_patch(working_project, eff_style)
                if eff_style.get("theme"):
                    all_steps.append(f"Teema: {eff_style['theme']}")

        combined_reply = " ".join(r for r in replies if r) or str(plan.get("reply") or "Kartta päivitetty.")
        return {
            "reply": combined_reply,
            "action": last_action,
            "steps": all_steps,
            "harmonizeLayers": bool(top_style.get("harmonizeLayers")),
            "project": working_project,
        }

    # Treat blank "Uusi" project (0 layers) as non-appendable so placeholder subtitles are not preserved
    has_existing_layers = bool(current_project and current_project.get("layers"))
    effective_current = current_project if has_existing_layers else None

    action = str(plan.get("action", "edit_current")).strip()
    params = dict(plan.get("params") or {})
    if not has_existing_layers:
        params["appendToCurrent"] = False
    style = plan.get("style") or {}
    reply = str(plan.get("reply") or "Kartta päivitetty.")
    steps_done: list[str] = []

    project: Optional[dict[str, Any]] = None
    current_project = effective_current

    if action == "tulli_uljas":
        cn = str(params.get("cn") or "0406")
        year = int(params.get("year") or 2024)
        scope = "world" if str(params.get("scope", "europe")).lower() == "world" else "europe"
        res = await query_uljas_trade(cn_code=cn, year=year, scope=scope)
        exp_str = str(res["totalExportMEur"]).replace(".", ",")
        imp_str = str(res["totalImportMEur"]).replace(".", ",")
        bm = "world" if scope == "world" else "europe"
        project = {
            "id": f"ai-uljas-{res['cnCode']}-{year}",
            "title": f"{res['productLabel']} — vienti ja tuonti {year}",
            "subtitle": f"Vienti {exp_str} milj. € (kulta) ja tuonti {imp_str} milj. € (petroli) — Tulli Uljas",
            "source": f"Lähteet: {res['attribution']}, Natural Earth",
            "basemap": bm,
            "projection": "equalEarth" if scope == "world" else "europe",
            "theme": "nordic-editorial",
            "liveData": True,
            "layers": [
                {
                    "id": "ai-uljas-bal",
                    "type": "choropleth",
                    "name": "Kauppatase (vienti − tuonti)",
                    "visible": True,
                    "palette": "diverging-brown-teal",
                    "unit": "milj. €",
                    "records": res["choroplethRecords"],
                },
                {
                    "id": "ai-uljas-exp",
                    "type": "arcs",
                    "name": "Vienti Suomesta (milj. €)",
                    "visible": True,
                    "color": "#C47D1A",
                    "opacity": 0.9,
                    "arcCurvature": 0.35,
                    "arcWidthMode": "proportional",
                    "arcMaxWidth": 5.5,
                    "unit": "milj. €",
                    "arcs": res["exportArcs"],
                },
                {
                    "id": "ai-uljas-imp",
                    "type": "arcs",
                    "name": "Tuonti Suomeen (milj. €)",
                    "visible": True,
                    "color": "#1E6B7B",
                    "opacity": 0.85,
                    "arcCurvature": -0.35,
                    "arcWidthMode": "proportional",
                    "arcMaxWidth": 5.5,
                    "unit": "milj. €",
                    "arcs": res["importArcs"],
                },
                {
                    "id": "ai-uljas-hubs",
                    "type": "points",
                    "name": "Keskeiset kauppakumppanit",
                    "visible": True,
                    "color": "#1F2933",
                    "sizeMode": "fixed",
                    "showLabels": True,
                    "points": res["points"],
                },
            ],
        }
        steps_done.append(f"Tulli Uljas CN {res['cnCode']} ({year}): {res['partnerCount']} maata")

    elif action == "lipas_custom_metric":
        tcode = int(params.get("typeCode") or 4110)
        metric_name = str(params.get("metricName") or "Liikevoitto (t€)")
        unit = str(params.get("unit") or "t€")
        signed = bool(params.get("signed", True))
        res = await query_lipas_sites(type_code=tcode, search="", limit=120)

        # Attach illustrative editable custom metric (mix of positive & negative values for visual demo; user edits in Data tab)
        demo_profit_hints = {
            "levi": 4800,
            "ruka": 3600,
            "ylläs": 2100,
            "himos": 1450,
            "tahko": 680,
            "pyhä": 920,
            "saariselkä": 420,
            "vuokatti": 540,
            "iso-syöte": 310,
            "sappee": 490,
            "messilä": 180,
            "salla": -140,
            "suomu": -380,
            "koli": -220,
            "ellivuori": -110,
            "paljakka": -260,
            "ukkohalla": -190,
            "vihti": 210,
            "talma": 290,
            "laajis": -95,
            "riihivuori": -160,
        }
        pts = []
        for idx, pt in enumerate(res["points"]):
            name_l = pt["name"].lower()
            val = None
            for stem, hval in demo_profit_hints.items():
                if stem in name_l:
                    val = float(hval if signed else abs(hval))
                    break
            if val is None:
                # Small illustrative values for remaining sites so every site has an editable cell
                base = max(20.0, float(pt.get("value", 3)) * 25.0)
                val = -base if (signed and idx % 3 == 2) else base
            pts.append({
                **pt,
                "metrics": {**(pt.get("metrics") or {}), metric_name: round(val, 1)},
            })

        project = {
            "id": f"ai-lipas-metric-{tcode}",
            "title": f"Suomen hiihtokeskukset — {metric_name}",
            "subtitle": f"Sijainnit LIPAS-rajapinnasta · {metric_name}: havainnearvot (vihreä ≥ 0, punainen < 0) — muokkaa Data-välilehdellä",
            "source": "Lähteet: LIPAS v2 API (sijainnit, CC BY 4.0) · Talousluvut havainne-esimerkki (syötä omat luvut Data-välilehdellä)",
            "basemap": "finland_maakunnat",
            "projection": "finland",
            "theme": "nordic-editorial",
            "liveData": True,
            "layers": [
                {
                    "id": f"ai-lipas-metric-pts-{tcode}",
                    "type": "points",
                    "name": f"Hiihtokeskukset ({metric_name})",
                    "visible": True,
                    "color": "#1F6344",
                    "negativeColor": "#C0392B",
                    "sizeMode": "proportional",
                    "sizeField": metric_name,
                    "showLabels": True,
                    "labelMode": "auto",
                    "unit": unit,
                    "points": pts,
                }
            ],
        }
        steps_done.append(f"LIPAS v2: {len(pts)} hiihtokeskusta")
        steps_done.append(f"Sarake '{metric_name}' + negatiivisten korostusväri")

    elif action == "lipas":
        tcode = int(params.get("typeCode") or 4110)
        search = str(params.get("search") or "")
        append_cur = bool(params.get("appendToCurrent")) and current_project is not None
        filter_buf = bool(params.get("filterInsideBuffer"))
        res = await query_lipas_sites(type_code=tcode, search=search, limit=120)
        short_type = "Hiihtokeskukset" if tcode == 4110 else res["typeName"]
        new_layer = {
            "id": f"ai-lipas-pts-{tcode}",
            "type": "points",
            "name": f"{short_type} ({res['count']})",
            "visible": True,
            "color": "#0B7285" if append_cur else "#185A70",
            "sizeMode": res["sizeMode"],
            "pointScale": 0.85 if append_cur else 1.0,
            "showLabels": True,
            "labelMode": "auto",
            "unit": res["unit"],
            "points": res["points"],
        }
        if append_cur and current_project is not None:
            project, ring_counts, before_n, after_n = _merge_layers_into_project(
                current_project,
                [new_layer],
                attribution=res["attribution"],
                filter_inside_buffer=filter_buf,
            )
            if filter_buf and ring_counts:
                rc_str = " · ".join(f"{r} km: {c} kpl" for r, c in ring_counts)
                reply = (
                    f"Lisätty {after_n} kohdetta ({res['typeName']}, LIPAS v2) ympyröiden sisälle "
                    f"({rc_str}). Nykyiset sädeympyrät ja tiet säilytettiin."
                )
                steps_done.append(f"LIPAS v2: {after_n}/{before_n} kohdetta ympyröiden sisällä")
            else:
                reply = f"Lisätty kerros '{new_layer['name']}' (LIPAS v2) nykyisen kartan päälle."
                steps_done.append(f"LIPAS v2: +{after_n} kohdetta ({res['typeName']})")
        else:
            project = {
                "id": f"ai-lipas-{tcode}",
                "title": f"{res['typeName']} Suomessa",
                "subtitle": f"LIPAS-tietokannasta haetut {res['count']} aktiivista kohdetta",
                "source": f"Lähteet: {res['attribution']}, Tilastokeskus",
                "basemap": "finland_maakunnat",
                "projection": "finland",
                "theme": "nordic-editorial",
                "liveData": True,
                "layers": [new_layer],
            }
            steps_done.append(f"LIPAS v2: {res['count']} kohdetta ({res['typeName']})")

    elif action == "prh":
        tol = str(params.get("tol") or "")
        name = str(params.get("name") or "")
        location = str(params.get("location") or "")
        append_cur = bool(params.get("appendToCurrent")) and current_project is not None
        filter_buf = bool(params.get("filterInsideBuffer"))
        mode = "points" if (append_cur or str(params.get("mode", "choropleth")) == "points") else "choropleth"
        res = await search_prh_companies(name=name, location=location, main_business_line=tol)
        layers = (
            [
                {
                    "id": "ai-prh-choro",
                    "type": "choropleth",
                    "name": f"Yritykset kunnittain ({res['queryLabel']})",
                    "visible": True,
                    "palette": "terracotta",
                    "scaleType": "log" if res["matchedMunicipalities"] > 25 else "linear",
                    "unit": "yritystä",
                    "records": res["choroplethRecords"],
                }
            ]
            if mode == "choropleth"
            else [
                {
                    "id": "ai-prh-pts",
                    "type": "points",
                    "name": f"Yritykset ({res['queryLabel']})",
                    "visible": True,
                    "color": "#0B7285" if append_cur else "#C45A32",
                    "sizeMode": "proportional",
                    "showLabels": True,
                    "unit": "yritystä",
                    "points": res["points"],
                }
            ]
        )
        if append_cur and current_project is not None:
            project, ring_counts, before_n, after_n = _merge_layers_into_project(
                current_project,
                layers,
                attribution=res["attribution"],
                filter_inside_buffer=filter_buf,
            )
            if filter_buf and ring_counts:
                rc_str = " · ".join(f"{r} km: {c} kuntaa" for r, c in ring_counts)
                reply = f"Lisätty PRH/YTJ-yrityskeskittymät ({res['queryLabel']}) ympyröiden sisälle ({rc_str})."
            else:
                reply = f"Lisätty PRH/YTJ-yritykset ({res['queryLabel']}) nykyisen kartan päälle."
            steps_done.append(f"PRH/YTJ: +{after_n} pistettä ({res['queryLabel']})")
        else:
            project = {
                "id": "ai-prh",
                "title": f"Yritykset Suomessa — {res['queryLabel']}",
                "subtitle": f"PRH/YTJ: {res['totalResults']:,} yritystä (kartalla {res['sampledCount']} yritystä, {res['matchedMunicipalities']} kuntaa)".replace(",", " "),
                "source": f"Lähteet: {res['attribution']}, Tilastokeskus",
                "basemap": "finland_kunnat",
                "projection": "finland",
                "theme": "nordic-editorial",
                "liveData": True,
                "layers": layers,
            }
            steps_done.append(f"PRH/YTJ: {res['sampledCount']} yritystä, {res['matchedMunicipalities']} kuntaa")

    elif action == "add_roads" and current_project is not None:
        place_name = str(params.get("placeName") or (current_project.get("analysisSummary") or {}).get("placeName") or "Jyväskylä")
        max_r = float(params.get("maxRadiusKm") or (current_project.get("analysisSummary") or {}).get("radiusKm") or 250)
        hits = await geocode_place(place_name, country_codes="fi")
        if not hits:
            raise ValueError(f"Paikkaa '{place_name}' ei löytynyt geokoodauksella.")
        lon, lat = hits[0]["lon"], hits[0]["lat"]
        clean_name = hits[0]["name"] or place_name
        road_data = get_roads_leading_to(lon, lat, clean_name, max_radius_km=max_r)
        road_layer = {
            "id": "ai-radius-roads",
            "type": "lines",
            "name": road_data["layerName"],
            "visible": True,
            "color": "#2C3E50",
            "strokeWidth": 2.0,
            "dashArray": "none",
            "opacity": 0.88,
            "geojson": road_data["geojson"],
        }
        project, _, _, _ = _merge_layers_into_project(
            current_project,
            [road_layer],
            attribution=road_data["attribution"],
            filter_inside_buffer=False,
        )
        reply = f"Lisätty nykyiseen karttaan paikkakuntaan {clean_name} johtavat {road_data['layerName']}."
        steps_done.append(road_data["layerName"])

    elif action == "radius_population":
        place_name = str(params.get("placeName") or "Jyväskylä")
        include_roads = bool(params.get("includeRoads", False))

        # Parse single or multiple radii cleanly (supports list[number], "50/100/250", or single radiusKm)
        raw_radii = params.get("radiiKm")
        radii_list: list[float] = []
        if isinstance(raw_radii, list):
            for v in raw_radii:
                try:
                    fv = float(v)
                    if 1 <= fv <= 3000:
                        radii_list.append(fv)
                except (TypeError, ValueError):
                    pass
        elif isinstance(raw_radii, str):
            radii_list = [float(x) for x in _extract_radii_from_text(raw_radii + " km")]
        if not radii_list:
            radii_list = [float(params.get("radiusKm") or 200)]
        radii_list = sorted(set(radii_list))[:5]

        hits = await geocode_place(place_name, country_codes="fi")
        if not hits:
            raise ValueError(f"Paikkaa '{place_name}' ei löytynyt geokoodauksella.")
        lon, lat = hits[0]["lon"], hits[0]["lat"]
        clean_name = hits[0]["name"] or place_name

        res = await analyze_population_in_radii(lon, lat, radii_list, place_name=clean_name)
        rings = res["rings"]
        outer_ring = rings[-1]
        max_r = outer_ring["radiusKm"]
        radii_label = " / ".join(f"{r['radiusKm']}" for r in rings)

        # Build concentric buffer layers (largest first so inner rings render cleanly on top)
        layers: list[dict[str, Any]] = []
        dash_styles = ["7,4", "5,3", "none"]
        for rev_idx, ring in enumerate(reversed(rings)):
            r_km = ring["radiusKm"]
            pop_i = ring["populationInside"]
            pop_txt = f"{pop_i:,} as.".replace(",", " ") if pop_i is not None else "–"
            # Slightly richer fill opacity for inner rings, crisp distinct dash patterns
            is_innermost = rev_idx == len(rings) - 1
            dash = "none" if (len(rings) > 1 and is_innermost) else dash_styles[min(rev_idx, len(dash_styles) - 1)]
            fill_op = round(0.045 + rev_idx * 0.03, 3)
            layers.append(
                {
                    "id": f"ai-radius-buffer-{int(r_km)}",
                    "type": "buffer",
                    "name": f"{r_km} km ({pop_txt})",
                    "visible": True,
                    "color": ring["color"],
                    "fillOpacity": fill_op,
                    "strokeWidth": 2.2 if is_innermost else 1.9,
                    "dashArray": dash,
                    "geojson": ring["bufferGeojson"],
                }
            )

        layers.append(
            {
                "id": "ai-radius-density",
                "type": "points",
                "name": "Väestötiheys (5×5 km ruudut)",
                "visible": True,
                "color": "#D97736",
                "sizeMode": "density",
                "showLabels": False,
                "opacity": 0.45,
                "unit": "as./ruutu",
                "points": res["densityPoints"],
            }
        )

        source_parts = [res["source"]]
        if include_roads:
            road_data = get_roads_leading_to(lon, lat, clean_name, max_radius_km=float(max_r))
            layers.append(
                {
                    "id": "ai-radius-roads",
                    "type": "lines",
                    "name": road_data["layerName"],
                    "visible": True,
                    "color": "#2C3E50",
                    "strokeWidth": 2.0,
                    "dashArray": "none",
                    "opacity": 0.88,
                    "geojson": road_data["geojson"],
                }
            )
            if road_data["nearbyCities"]:
                layers.append(
                    {
                        "id": "ai-radius-cities",
                        "type": "points",
                        "name": "Keskeiset kaupungit",
                        "visible": True,
                        "color": "#475569",
                        "sizeMode": "fixed",
                        "showLabels": True,
                        "labelMode": "auto",
                        "labelFontSize": 9.5,
                        "points": road_data["nearbyCities"],
                    }
                )
            source_parts.append(road_data["attribution"])
            steps_done.append(f"{road_data['layerName']}")

        layers.append(
            {
                "id": "ai-radius-center",
                "type": "points",
                "name": clean_name,
                "visible": True,
                "color": "#B83B28",
                "sizeMode": "fixed",
                "showLabels": True,
                "labelMode": "all",
                "points": [{"name": clean_name, "lon": lon, "lat": lat, "value": 1, "highlight": True, "showLabel": True}],
            }
        )

        # Build clear Finnish summary & subtitle
        ring_summaries = []
        for r in rings:
            p_num = f"{r['populationInside']:,}".replace(",", " ") if r["populationInside"] is not None else "–"
            s_str = str(r["sharePercent"]).replace(".", ",") if r["sharePercent"] is not None else "–"
            ring_summaries.append(f"{r['radiusKm']} km: {p_num} as. ({s_str} %)")
            steps_done.append(f"{r['radiusKm']} km säde: {p_num} as. ({s_str} %)")

        if len(rings) > 1:
            default_title = f"{clean_name} — väestö {radii_label} km säteillä"
            default_sub = " · ".join(ring_summaries)
            if include_roads:
                default_title = f"{clean_name} — väestö ({radii_label} km) ja johtavat tiet"
            reply = (
                f"Laskettu oikea väestö Tilastokeskuksen 5×5 km ruutuaineistosta ({clean_name}): "
                + "; ".join(ring_summaries)
                + (" sekä lisätty johtavat päämaantiet." if include_roads else ".")
            )
        else:
            pop_num = f"{outer_ring['populationInside']:,}".replace(",", " ") if outer_ring["populationInside"] else "–"
            share_str = str(outer_ring["sharePercent"]).replace(".", ",") if outer_ring["sharePercent"] is not None else "–"
            default_title = f"Väestö {max_r} km säteellä ({clean_name})"
            default_sub = f"Säteen sisällä asuu {pop_num} asukasta ({share_str} % Suomen väestöstä)"

        project = {
            "id": f"ai-radius-{clean_name.lower()}-{'-'.join(str(r['radiusKm']) for r in rings)}",
            "title": default_title,
            "subtitle": default_sub,
            "source": f"Lähteet: {', '.join(source_parts)}",
            "basemap": "finland_maakunnat",
            "projection": "finland",
            "theme": "nordic-editorial",
            "liveData": res["live"],
            "analysisSummary": {
                "placeName": clean_name,
                "radiusKm": outer_ring["radiusKm"],
                "populationInside": outer_ring["populationInside"],
                "finlandTotal": res["finlandTotal"],
                "sharePercent": outer_ring["sharePercent"],
                "gridCellsInside": outer_ring["gridCellsInside"],
                "rings": [
                    {
                        "radiusKm": r["radiusKm"],
                        "populationInside": r["populationInside"],
                        "sharePercent": r["sharePercent"],
                        "gridCellsInside": r["gridCellsInside"],
                        "color": r["color"],
                    }
                    for r in rings
                ],
            },
            "layers": layers,
        }

    elif action == "preset":
        pid = str(params.get("presetId") or "jyvaskyla_350km")
        project = await load_preset(pid)
        steps_done.append(f"Ladattu karttapohja: {pid}")

    elif action == "custom_points":
        bm = str(params.get("basemap") or "finland_maakunnat")
        country_hint = "fi" if bm.startswith("finland") else ""
        pts = []
        has_neg = False
        for item in (params.get("points") or [])[:30]:
            q = str(item.get("placeQuery") or item.get("name") or "")
            if not q:
                continue
            hits = await geocode_place(q, country_codes=country_hint)
            if hits:
                raw_v = item.get("value")
                val = float(raw_v) if raw_v is not None else 0.0
                if val < 0:
                    has_neg = True
                pts.append({
                    "name": str(item.get("name") or hits[0]["name"]),
                    "lon": hits[0]["lon"],
                    "lat": hits[0]["lat"],
                    "value": val,
                    "showLabel": True,
                })
        neg_color = style.get("negativeColor") or ("#C0392B" if has_neg else None)
        pos_color = style.get("layerColor") or ("#1F6344" if has_neg else "#0B7285")
        pts_layer = {
            "id": "ai-pts",
            "type": "points",
            "name": str(params.get("title") or "Kohteet")[:36],
            "visible": True,
            "color": pos_color,
            "negativeColor": neg_color,
            "sizeMode": "proportional",
            "showLabels": True,
            "unit": str(params.get("unit") or ""),
            "points": pts,
        }
        append_cur = bool(params.get("appendToCurrent")) and current_project is not None
        filter_buf = bool(params.get("filterInsideBuffer"))
        if append_cur and current_project is not None:
            project, _, _, after_n = _merge_layers_into_project(
                current_project,
                [pts_layer],
                attribution="OSM Nominatim",
                filter_inside_buffer=filter_buf,
            )
            steps_done.append(f"Lisätty {after_n} kohdetta nykyisen kartan päälle")
        else:
            project = {
                "id": "ai-custom-points",
                "title": str(params.get("title") or "Tekoälyn luoma pistekartta"),
                "subtitle": str(params.get("subtitle") or "Alustava aineisto — tarkista ja muokkaa Data-välilehdellä"),
                "source": "Lähde: Tekoälyn koostama luonnos (tarkista Data-välilehdellä), OSM Nominatim",
                "basemap": bm,
                "projection": "finland" if bm.startswith("finland") else ("europe" if bm == "europe" else "equalEarth"),
                "theme": "nordic-editorial",
                "layers": [pts_layer],
            }
            steps_done.append(f"Geokoodattu {len(pts)} kohdetta (OSM Nominatim)")
        if neg_color:
            steps_done.append("Negatiivisten arvojen korostusväri käytössä")

    elif action == "custom_routes":
        bm = str(params.get("basemap") or "europe")
        country_hint = "fi" if bm.startswith("finland") else ""
        arcs = []
        pts_map: dict[str, dict[str, Any]] = {}
        for item in (params.get("routes") or [])[:20]:
            fq = str(item.get("fromQuery") or item.get("fromName") or "")
            tq = str(item.get("toQuery") or item.get("toName") or "")
            if not fq or not tq:
                continue
            fh = await geocode_place(fq, country_codes=country_hint)
            th = await geocode_place(tq, country_codes=country_hint)
            if fh and th:
                fn = str(item.get("fromName") or fh[0]["name"])
                tn = str(item.get("toName") or th[0]["name"])
                val = float(item.get("value") or 1)
                arcs.append({
                    "from": [fh[0]["lon"], fh[0]["lat"]],
                    "to": [th[0]["lon"], th[0]["lat"]],
                    "fromName": fn,
                    "toName": tn,
                    "value": val,
                })
                pts_map.setdefault(fn, {"name": fn, "lon": fh[0]["lon"], "lat": fh[0]["lat"], "value": val, "showLabel": True})
                pts_map.setdefault(tn, {"name": tn, "lon": th[0]["lon"], "lat": th[0]["lat"], "value": val, "highlight": True, "showLabel": True})
        route_layers = [
            {
                "id": "ai-arcs",
                "type": "arcs",
                "name": "Reitit",
                "visible": True,
                "color": "#0F5C78",
                "opacity": 0.88,
                "arcCurvature": -0.32,
                "arcWidthMode": "proportional",
                "arcMaxWidth": 5.5,
                "showArrows": True,
                "unit": str(params.get("unit") or ""),
                "arcs": arcs,
            },
            {
                "id": "ai-route-pts",
                "type": "points",
                "name": "Kaupungit",
                "visible": True,
                "color": "#C85A32",
                "sizeMode": "fixed",
                "showLabels": True,
                "points": list(pts_map.values()),
            },
        ]
        append_cur = bool(params.get("appendToCurrent")) and current_project is not None
        if append_cur and current_project is not None:
            project, _, _, _ = _merge_layers_into_project(
                current_project,
                [route_layers[0]],
                attribution="OSM Nominatim",
                filter_inside_buffer=False,
            )
            steps_done.append(f"Lisätty {len(arcs)} reittiä nykyisen kartan päälle")
        else:
            project = {
                "id": "ai-custom-routes",
                "title": str(params.get("title") or "Tekoälyn luoma reittikartta"),
                "subtitle": str(params.get("subtitle") or "Alustava aineisto — tarkista ja muokkaa Data-välilehdellä"),
                "source": "Lähde: Tekoälyn koostama luonnos (tarkista Data-välilehdellä), OSM Nominatim",
                "basemap": bm,
                "projection": "finland" if bm.startswith("finland") else ("europe" if bm == "europe" else "equalEarth"),
                "theme": "nordic-editorial",
                "layers": route_layers,
            }
            steps_done.append(f"Geokoodattu {len(arcs)} reittiä (OSM Nominatim)")

    else:
        # edit_current
        if current_project:
            project = current_project
            if style:
                steps_done.append("Muokattu nykyisen kartan asetuksia")

    if project is not None and style:
        # When appending a new data layer onto an existing map, avoid recoloring unrelated existing layers unless user explicitly changed theme/style
        eff_style = dict(style)
        if params.get("appendToCurrent"):
            eff_style.pop("layerColor", None)
        if eff_style:
            project = _apply_style_patch(project, eff_style)
            if eff_style.get("theme"):
                steps_done.append(f"Teema: {eff_style['theme']}")

    return {
        "reply": reply,
        "action": action,
        "steps": steps_done,
        "harmonizeLayers": bool(style.get("harmonizeLayers")),
        "project": project,
    }


async def run_ai_prompt(
    prompt: str,
    provider: str = "builtin",
    model: Optional[str] = None,
    api_key: Optional[str] = None,
    ollama_url: str = "http://127.0.0.1:11434",
    current_project: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Plan and execute a user's map prompt using the selected AI provider."""
    clean_prompt = prompt.strip()
    if not clean_prompt:
        raise ValueError("Kirjoita pyyntö kartan luomiseksi tai muokkaamiseksi.")

    prov = provider.strip().lower()
    eff_model = (model or "").strip() or DEFAULT_MODELS.get(prov, "gemini-3.8-flash")
    context = _summarize_current_project(current_project)

    # Resolve user-supplied key first (BYOK), then optional local server env fallback
    eff_key = (api_key or "").strip() or (os.getenv(ENV_KEY_NAMES[prov]) if prov in ENV_KEY_NAMES else "")

    if prov == "gemini":
        if not eff_key:
            raise ValueError("Gemini vaatii API-avaimen (syötä oma avain asetuksiin tai aseta GEMINI_API_KEY).")
        plan = await _call_gemini(clean_prompt, context, eff_key, eff_model)
    elif prov == "ollama":
        plan = await _call_ollama(clean_prompt, context, ollama_url, eff_model)
    elif prov == "openai":
        if not eff_key:
            raise ValueError("OpenAI vaatii API-avaimen (syötä oma avain asetuksiin tai aseta OPENAI_API_KEY).")
        plan = await _call_openai(clean_prompt, context, eff_key, eff_model)
    elif prov == "anthropic":
        if not eff_key:
            raise ValueError("Claude vaatii API-avaimen (syötä oma avain asetuksiin tai aseta ANTHROPIC_API_KEY).")
        plan = await _call_anthropic(clean_prompt, context, eff_key, eff_model)
    else:
        plan = _builtin_parse_prompt(clean_prompt, current_project=current_project)

    # Normalize single-action vs multi-action plan for uniform safety-net enrichment across all AI providers
    has_multi = isinstance(plan.get("actions"), list) and len(plan["actions"]) > 0
    step_list: list[dict[str, Any]] = (
        [dict(s) for s in plan["actions"] if isinstance(s, dict)]
        if has_multi
        else [{"action": plan.get("action", "edit_current"), "params": dict(plan.get("params") or {})}]
    )

    # Safety-net 1: if a cloud LLM emitted edit_current for a concrete data request, rescue via built-in tool matcher
    if len(step_list) == 1 and step_list[0].get("action") == "edit_current":
        fallback_plan = _builtin_parse_prompt(clean_prompt, current_project=current_project)
        if isinstance(fallback_plan.get("actions"), list) and fallback_plan["actions"]:
            step_list = [dict(s) for s in fallback_plan["actions"]]
            plan["style"] = {**(fallback_plan.get("style") or {}), **(plan.get("style") or {})}
        elif fallback_plan.get("action") != "edit_current":
            step_list = [{"action": fallback_plan["action"], "params": dict(fallback_plan.get("params") or {})}]
            plan["style"] = {**(fallback_plan.get("style") or {}), **(plan.get("style") or {})}

    # Safety-net 2: compound prompt rescue (e.g. user requested BOTH Muurame 50/100/250/350 km + roads AND ski resorts in one prompt, but cloud LLM only emitted 'lipas' or only 'radius_population')
    prompt_rad_step = _extract_radius_step(clean_prompt)
    prompt_ov_step = _detect_overlay_step(clean_prompt)
    if prompt_rad_step and not any(s.get("action") == "radius_population" for s in step_list):
        step_list.insert(0, prompt_rad_step)
    if prompt_rad_step and prompt_ov_step and not any(s.get("action") == prompt_ov_step["action"] for s in step_list):
        step_list.append(prompt_ov_step)

    # Safety-net 3: enrich each step's params (multi-radii, roads, additive overlay, buffer filtering)
    prompt_radii = _extract_radii_from_text(clean_prompt)
    wants_roads = _wants_roads_from_text(clean_prompt)
    has_prior_radius = any(s.get("action") == "radius_population" for s in step_list)
    for idx, step in enumerate(step_list):
        act = step.get("action")
        p_params = step.setdefault("params", {})
        if act == "radius_population":
            if len(prompt_radii) > 1 and (not isinstance(p_params.get("radiiKm"), list) or len(p_params.get("radiiKm", [])) < 2):
                p_params["radiiKm"] = prompt_radii
            if wants_roads and p_params.get("includeRoads") is not False:
                p_params["includeRoads"] = True
        elif act in ("lipas", "lipas_custom_metric", "prh", "custom_points", "custom_routes"):
            if idx > 0 and has_prior_radius:
                p_params["appendToCurrent"] = True
                if p_params.get("filterInsideBuffer") is not False:
                    p_params["filterInsideBuffer"] = True
            elif current_project and current_project.get("layers"):
                if _wants_filter_inside_buffer(clean_prompt, current_project):
                    if p_params.get("filterInsideBuffer") is not False:
                        p_params["filterInsideBuffer"] = True
                    if p_params.get("appendToCurrent") is not False:
                        p_params["appendToCurrent"] = True
                elif _wants_append_to_current(clean_prompt, current_project):
                    if p_params.get("appendToCurrent") is not False:
                        p_params["appendToCurrent"] = True

    if len(step_list) > 1:
        plan = {
            "reply": plan.get("reply") or "",
            "actions": step_list,
            "style": plan.get("style") or {},
        }
    else:
        plan = {
            "reply": plan.get("reply") or "",
            "action": step_list[0].get("action", "edit_current"),
            "params": step_list[0].get("params") or {},
            "style": plan.get("style") or {},
        }

    result = await execute_ai_plan(plan, current_project=current_project)
    result["providerUsed"] = prov
    result["modelUsed"] = eff_model
    return result
