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
