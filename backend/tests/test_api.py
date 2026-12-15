"""Automated tests for Maupertuis backend endpoints and geospatial engine."""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_basemaps():
    r = client.get("/api/basemaps")
    assert r.status_code == 200
    ids = {b["id"] for b in r.json()}
    assert {"finland_maakunnat", "finland_kunnat", "europe", "world"} <= ids

    for bid in ("finland_maakunnat", "finland_kunnat", "europe", "world"):
        rb = client.get(f"/api/basemaps/{bid}")
        assert rb.status_code == 200
        assert rb.json().get("type") == "Topology"


def test_static_presets():
    for pid in ("kittila_flights", "finland_ski_resorts", "cheese_trade_2024"):
        r = client.get(f"/api/presets/{pid}")
        assert r.status_code == 200
        body = r.json()
        assert body["id"] == pid
        assert len(body["layers"]) >= 1


def test_csv_upload_smart_join():
    csv_data = "kunta;arvo\nHelsinki;675000\nTampere;255000\nJyväskylä;148000\n"
    r = client.post(
        "/api/upload/parse",
        files={"file": ("kunnat.csv", csv_data.encode("utf-8"), "text/csv")},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["detectedType"] == "choropleth"
    assert body["suggestedBasemap"] == "finland_kunnat"
    assert body["matchedCount"] == 3


def test_metric_buffer_no_network():
    r = client.post(
        "/api/spatial/radius-analysis",
        json={"lon": 25.7473, "lat": 62.2426, "radiusKm": 350, "placeName": "Jyväskylä", "includePopulation": False},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["bufferGeojson"]["geometry"]["type"] == "Polygon"


def test_connector_catalogs():
    r1 = client.get("/api/uljas/products")
    assert r1.status_code == 200
    assert any(p["code"] == "0406" for p in r1.json())

    r2 = client.get("/api/lipas/types")
    assert r2.status_code == 200
    assert any(t["code"] == 4110 for t in r2.json())

    r3 = client.get("/api/prh/industries")
    assert r3.status_code == 200
    assert any(i["code"] == "11050" for i in r3.json())


def test_ai_status_and_builtin_edit():
    r_stat = client.get("/api/ai/status")
    assert r_stat.status_code == 200
    stat_body = r_stat.json()
    assert "gemini" in stat_body["defaultModels"]
    assert "ollama" in stat_body["defaultModels"]
    assert len(stat_body["suggestedModels"]["gemini"]) >= 3

    r_mod = client.get("/api/ai/models?provider=gemini")
    assert r_mod.status_code == 200
    assert len(r_mod.json()["models"]) >= 3

    sample_proj = {
        "id": "demo",
        "title": "Testi",
        "subtitle": "",
        "source": "",
        "basemap": "europe",
        "projection": "europe",
        "theme": "nordic-editorial",
        "layers": [
            {"id": "a1", "type": "arcs", "name": "Lennot", "visible": True, "arcCurvature": 0.35, "arcs": []}
        ],
    }
    r_gen = client.post(
        "/api/ai/generate",
        json={
            "prompt": "Käännä kaaret ylöspäin, lisää suuntanuolet ja vaihda teema Metsä & Kanto",
            "provider": "builtin",
            "currentProject": sample_proj,
        },
    )
    assert r_gen.status_code == 200
    body = r_gen.json()
    assert body["project"]["theme"] == "nordic-forest"
    assert body["project"]["layers"][0]["arcCurvature"] < 0
    assert body["project"]["layers"][0]["showArrows"] is True


def test_ai_negative_color_and_ski_profit_prompt():
    # 1. Exact user prompt in built-in mode should produce lipas_custom_metric with +/- values & negativeColor
    r = client.post(
        "/api/ai/generate",
        json={
            "prompt": "Hae Suomen hiihtokeskukset kartalle ja rakenna niiden pallukat liikevoiton perusteella. Jos liikevoitto on negatiivinen vaihda pallukan väri",
            "provider": "builtin",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["action"] == "lipas_custom_metric"
    layer = body["project"]["layers"][0]
    assert layer["type"] == "points"
    assert layer["sizeField"] == "Liikevoitto (t€)"
    assert layer["negativeColor"] == "#C0392B"
    vals = [p["metrics"]["Liikevoitto (t€)"] for p in layer["points"]]
    assert any(v > 0 for v in vals)
    assert any(v < 0 for v in vals)

    # 2. edit_current should also apply negativeColor on existing points layer
    pts_proj = {
        "id": "pts-demo",
        "title": "Testi",
        "subtitle": "",
        "source": "",
        "basemap": "finland_maakunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "layers": [
            {"id": "p1", "type": "points", "name": "Kohteet", "visible": True, "color": "#185A70", "points": []}
        ],
    }
    r2 = client.post(
        "/api/ai/generate",
        json={
            "prompt": "Jos arvo on negatiivinen vaihda pallukan väri",
            "provider": "builtin",
            "currentProject": pts_proj,
        },
    )
    assert r2.status_code == 200
    assert r2.json()["project"]["layers"][0]["negativeColor"] == "#C0392B"


def test_ai_multi_ring_muurame_with_roads():
    rh = client.get("/api/health")
    assert rh.status_code == 200
    assert rh.json().get("version") == "0.7.0"

    r = client.post(
        "/api/ai/generate",
        json={
            "prompt": (
                "Päivitetään nykyistä karttaa: lisätään Muurameen johtavat tiet sekä vaihdetaan "
                "väestötarkastelu kolmeen sädealueeseen (50/100/250 km) käyttäen oikeaa Tilastokeskuksen "
                "ruutuaineistoa. Haluan kolme ympyrää Muuramen ympärillä ja jokaiselle oman numeron jossa väestömäärä."
            ),
            "provider": "builtin",
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["action"] == "radius_population"
    proj = body["project"]
    rings = proj["analysisSummary"]["rings"]
    assert [ring["radiusKm"] for ring in rings] == [50, 100, 250]
    assert rings[0]["populationInside"] < rings[1]["populationInside"] < rings[2]["populationInside"]

    buffers = [l for l in proj["layers"] if l["type"] == "buffer"]
    assert len(buffers) == 3
    for buf in buffers:
        props = buf["geojson"]["properties"]
        assert "callout" in props and "as." in props["callout"]
        assert isinstance(props["label_lon"], float)
        assert isinstance(props["label_lat"], float)

    road_layers = [l for l in proj["layers"] if l["type"] == "lines"]
    assert len(road_layers) == 1
    assert len(road_layers[0]["geojson"]["features"]) >= 3


def test_ai_followup_append_ski_resorts_inside_buffers():
    # Step A: 4 rings (50/100/250/350 km) + Muurame roads
    r_a = client.post(
        "/api/ai/generate",
        json={
            "prompt": (
                "Lisää Muurameen johtavat tiet sekä vaihdetaan väestötarkastelu neljään sädealueeseen "
                "(50/100/250/350 km) käyttäen oikeaa Tilastokeskuksen ruutuaineistoa."
            ),
            "provider": "builtin",
        },
    )
    assert r_a.status_code == 200
    proj_a = r_a.json()["project"]
    assert [ring["radiusKm"] for ring in proj_a["analysisSummary"]["rings"]] == [50, 100, 250, 350]
    assert len([l for l in proj_a["layers"] if l["type"] == "buffer"]) == 4

    # Step B: follow-up additive prompt inside the circles
    r_b = client.post(
        "/api/ai/generate",
        json={
            "prompt": "Lisää ympyröiden sisälle myös hiihtokeskukset",
            "provider": "builtin",
            "currentProject": proj_a,
        },
    )
    assert r_b.status_code == 200
    body_b = r_b.json()
    proj_b = body_b["project"]
    # Existing 4 circles, roads, theme, and analysisSummary must be preserved
    assert proj_b["theme"] == "nordic-editorial"
    assert len([l for l in proj_b["layers"] if l["type"] == "buffer"]) == 4
    assert len([l for l in proj_b["layers"] if l["type"] == "lines"]) == 1
    assert len(proj_b["analysisSummary"]["rings"]) == 4
    # New ski resorts layer added & filtered strictly inside outer 350 km circle (< all 84 resorts)
    ski_layers = [l for l in proj_b["layers"] if l["id"] == "ai-lipas-pts-4110"]
    assert len(ski_layers) == 1
    assert ski_layers[0]["color"] == "#0B7285"
    ski_pts = ski_layers[0]["points"]
    assert 10 <= len(ski_pts) < 84
    assert "ympyröiden sisälle" in body_b["reply"]


def test_ai_single_combined_prompt_and_density_label_guard():
    blank_project = {
        "id": "custom-blank",
        "title": "Uusi kartta",
        "subtitle": "Lisää dataa Lähteet- tai Data-välilehdeltä ja muotoile Tyyli-näkymässä",
        "source": "Lähde: oma aineisto / avoin data",
        "basemap": "finland_maakunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "layers": [],
    }
    r = client.post(
        "/api/ai/generate",
        json={
            "prompt": (
                "Lisää Muurameen johtavat tiet sekä vaihdetaan väestötarkastelu neljään sädealueeseen "
                "(50/100/250/350 km) käyttäen oikeaa Tilastokeskuksen ruutuaineistoa. Haluan kolme ympyrää "
                "Muuramen ympärillä ja jokaiselle oman numeron jossa väestömäärä. "
                "Ja sitten tämän B:Lisää ympyröiden sisälle myös hiihtokeskukset"
            ),
            "provider": "builtin",
            "currentProject": blank_project,
        },
    )
    assert r.status_code == 200
    proj = r.json()["project"]
    assert "Lisää dataa" not in proj["subtitle"]
    assert [ring["radiusKm"] for ring in proj["analysisSummary"]["rings"]] == [50, 100, 250, 350]
    assert len([l for l in proj["layers"] if l["type"] == "buffer"]) == 4
    assert len([l for l in proj["layers"] if l["type"] == "lines"]) == 1
    ski_layers = [l for l in proj["layers"] if l["id"] == "ai-lipas-pts-4110"]
    assert len(ski_layers) == 1
    assert 10 <= len(ski_layers[0]["points"]) < 84
    density_layers = [l for l in proj["layers"] if l.get("sizeMode") == "density"]
    assert len(density_layers) == 1
    assert density_layers[0]["showLabels"] is False

    # Asking to show all labels must NEVER turn on labels on the 5x5km density grid layer
    r_lbl = client.post(
        "/api/ai/generate",
        json={
            "prompt": "Näytä kaikki nimet",
            "provider": "builtin",
            "currentProject": proj,
        },
    )
    assert r_lbl.status_code == 200
    proj2 = r_lbl.json()["project"]
    dens2 = [l for l in proj2["layers"] if l.get("sizeMode") == "density"][0]
    assert dens2["showLabels"] is False
    assert dens2.get("labelMode") != "all"




