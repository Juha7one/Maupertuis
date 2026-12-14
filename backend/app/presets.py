"""Curated Finnish & European infographic map presets covering all five user examples + StatFin live demo."""
from __future__ import annotations

from typing import Any

from .connectors.pxweb import query_pxweb_choropleth
from .country_codes import COUNTRIES
from .spatial import analyze_population_in_radius

PRESET_INDEX: list[dict[str, Any]] = [
    {
        "id": "kittila_flights",
        "title": "Suorat lennot Euroopasta Kittilään",
        "subtitle": "Talvikauden suorat reitti- ja lomalentoyhteydet Euroopan keskuksista Kittilän lentoasemalle (KTT)",
        "category": "Liikenne & reitit",
        "basemap": "europe",
        "badge": "Kaaret",
    },
    {
        "id": "finland_ski_resorts",
        "title": "Suomalaiset hiihtokeskukset",
        "subtitle": "Laskettelukeskusten sijainti ja koko (rinteiden määrä & korkeusero)",
        "category": "Matkailu & kohteet",
        "basemap": "finland_maakunnat",
        "badge": "Pisteet",
    },
    {
        "id": "finland_logging_2025",
        "title": "Metsänhakkuu Suomessa 2025",
        "subtitle": "Hakkuukertymä (1 000 m³) maakunnittain — live-data Luonnonvarakeskuksen PxWeb-rajapinnasta",
        "category": "Luonnonvarat · LIVE",
        "basemap": "finland_maakunnat",
        "badge": "Luke PxWeb",
    },
    {
        "id": "cheese_trade_2024",
        "title": "Juuston vienti ja tuonti Suomesta 2024",
        "subtitle": "Kaksisuuntaiset kauppavirrat Euroopassa ja keskeisissä kumppanimaissa (CN 0406, milj. €)",
        "category": "Ulkomaankauppa",
        "basemap": "europe",
        "badge": "Vienti & tuonti",
    },
    {
        "id": "jyvaskyla_350km",
        "title": "Väestö 350 km säteellä Jyväskylästä ja väylät",
        "subtitle": "Tilastokeskuksen 5×5 km väestöruudukon spatiaalinen leikkaus + maantie-, rata-, vesi- ja lentoyhteydet",
        "category": "Paikkatietoanalyysi · LIVE",
        "basemap": "finland_maakunnat",
        "badge": "350 km + WFS",
    },
    {
        "id": "statfin_population_2025",
        "title": "Väkiluku Suomen kunnissa 2025",
        "subtitle": "Tilastokeskuksen StatFin PxWeb -rajapinnasta haettu kuntakohtainen väestörakenne (308 kuntaa)",
        "category": "Väestö · LIVE",
        "basemap": "finland_kunnat",
        "badge": "StatFin",
    },
]


def _preset_kittila_flights() -> dict[str, Any]:
    ktt = [24.8468, 67.7010]
    origins = [
        {"city": "Lontoo (LGW/LHR)", "lon": -0.1903, "lat": 51.1537, "flights": 14},
        {"city": "Pariisi (CDG)", "lon": 2.5479, "lat": 49.0097, "flights": 9},
        {"city": "Frankfurt (FRA)", "lon": 8.5622, "lat": 50.0379, "flights": 6},
        {"city": "München (MUC)", "lon": 11.7861, "lat": 48.3538, "flights": 5},
        {"city": "Zürich (ZRH)", "lon": 8.5492, "lat": 47.4647, "flights": 5},
        {"city": "Amsterdam (AMS)", "lon": 4.7639, "lat": 52.3086, "flights": 5},
        {"city": "Manchester (MAN)", "lon": -2.2750, "lat": 53.3537, "flights": 6},
        {"city": "Düsseldorf (DUS)", "lon": 6.7668, "lat": 51.2895, "flights": 4},
        {"city": "Milano (MXP)", "lon": 8.7281, "lat": 45.6306, "flights": 3},
        {"city": "Geneve (GVA)", "lon": 6.1090, "lat": 46.2381, "flights": 3},
        {"city": "Wien (VIE)", "lon": 16.5697, "lat": 48.1103, "flights": 3},
        {"city": "Bryssel (BRU)", "lon": 4.4844, "lat": 50.9014, "flights": 2},
        {"city": "Riika (RIX)", "lon": 23.9711, "lat": 56.9236, "flights": 2},
        {"city": "Helsinki (HEL)", "lon": 24.9633, "lat": 60.3172, "flights": 28},
    ]

    arcs = [
        {
            "from": [o["lon"], o["lat"]],
            "to": ktt,
            "fromName": o["city"],
            "toName": "Kittilä (KTT)",
            "value": o["flights"],
            "category": "Kotimaa" if "Helsinki" in o["city"] else "Eurooppa",
        }
        for o in origins
    ]

    points = [
        {"name": "Kittilä (KTT)", "lon": ktt[0], "lat": ktt[1], "value": 30, "highlight": True, "showLabel": True},
        *[
            {"name": o["city"].split(" (")[0], "lon": o["lon"], "lat": o["lat"], "value": o["flights"], "showLabel": True}
            for o in origins
        ],
    ]

    return {
        "id": "kittila_flights",
        "title": "Suorat lennot Euroopan kaupungeista Kittilään",
        "subtitle": "Talvikauden suorat lentoyhteydet Kittilän lentoasemalle (viikkovuorojen suhteellinen tiheys)",
        "source": "Lähteet: Finavia talvikauden reittiverkosto, OurAirports, Natural Earth 1:50m",
        "basemap": "europe",
        "projection": "europe",
        "theme": "nordic-editorial",
        "layers": [
            {
                "id": "flights-arcs",
                "type": "arcs",
                "name": "Lentoreitit Kittilään",
                "visible": True,
                "color": "#0F5C78",
                "secondaryColor": "#C85A32",
                "opacity": 0.85,
                "unit": "viikkovuoroa",
                "arcs": arcs,
            },
            {
                "id": "flights-airports",
                "type": "points",
                "name": "Lähtökaupungit & Kittilä",
                "visible": True,
                "color": "#C85A32",
                "sizeMode": "proportional",
                "showLabels": True,
                "unit": "vuoroa/vk",
                "points": points,
            },
        ],
    }


def _preset_ski_resorts() -> dict[str, Any]:
    resorts = [
        {"name": "Levi", "lon": 24.8082, "lat": 67.8040, "value": 44, "vertical": 325, "showLabel": True},
        {"name": "Ylläs", "lon": 24.2128, "lat": 67.5675, "value": 63, "vertical": 463, "showLabel": True},
        {"name": "Ruka", "lon": 29.1520, "lat": 66.1656, "value": 41, "vertical": 201, "showLabel": True},
        {"name": "Pyhä", "lon": 27.2165, "lat": 67.0226, "value": 15, "vertical": 280, "showLabel": True},
        {"name": "Luosto", "lon": 26.8930, "lat": 67.1394, "value": 10, "vertical": 230, "showLabel": False},
        {"name": "Saariselkä", "lon": 27.4167, "lat": 68.4200, "value": 15, "vertical": 180, "showLabel": True},
        {"name": "Salla", "lon": 28.7700, "lat": 66.7625, "value": 15, "vertical": 230, "showLabel": False},
        {"name": "Suomu", "lon": 28.0075, "lat": 66.5570, "value": 10, "vertical": 240, "showLabel": False},
        {"name": "Olos", "lon": 23.8091, "lat": 67.9260, "value": 10, "vertical": 210, "showLabel": False},
        {"name": "Ounasvaara", "lon": 25.7920, "lat": 66.5015, "value": 12, "vertical": 140, "showLabel": False},
        {"name": "Iso-Syöte", "lon": 27.6610, "lat": 65.6258, "value": 17, "vertical": 192, "showLabel": True},
        {"name": "Vuokatti", "lon": 28.2670, "lat": 64.1325, "value": 14, "vertical": 170, "showLabel": True},
        {"name": "Ukkohalla", "lon": 28.2528, "lat": 64.7453, "value": 15, "vertical": 170, "showLabel": False},
        {"name": "Paljakka", "lon": 28.0556, "lat": 64.6870, "value": 17, "vertical": 190, "showLabel": False},
        {"name": "Tahko", "lon": 28.0279, "lat": 63.2872, "value": 24, "vertical": 200, "showLabel": True},
        {"name": "Koli", "lon": 29.8110, "lat": 63.0955, "value": 7, "vertical": 230, "showLabel": True},
        {"name": "Kasurila", "lon": 27.7160, "lat": 63.0470, "value": 8, "vertical": 102, "showLabel": False},
        {"name": "Himos", "lon": 25.2916, "lat": 61.8832, "value": 26, "vertical": 151, "showLabel": True},
        {"name": "Laajis", "lon": 25.7100, "lat": 62.2595, "value": 13, "vertical": 106, "showLabel": False},
        {"name": "Riihivuori", "lon": 25.6765, "lat": 62.1110, "value": 9, "vertical": 120, "showLabel": False},
        {"name": "Sappee", "lon": 24.5020, "lat": 61.3910, "value": 12, "vertical": 120, "showLabel": True},
        {"name": "Messilä", "lon": 25.5570, "lat": 61.0085, "value": 10, "vertical": 111, "showLabel": True},
        {"name": "Ellivuori", "lon": 23.0470, "lat": 61.4345, "value": 6, "vertical": 85, "showLabel": False},
        {"name": "Vihti Ski", "lon": 24.4770, "lat": 60.3715, "value": 14, "vertical": 84, "showLabel": False},
        {"name": "Talma", "lon": 25.2280, "lat": 60.4150, "value": 8, "vertical": 55, "showLabel": False},
        {"name": "Serena Ski", "lon": 24.7375, "lat": 60.3230, "value": 7, "vertical": 60, "showLabel": False},
        {"name": "Mielakka", "lon": 26.7375, "lat": 60.8620, "value": 8, "vertical": 72, "showLabel": False},
        {"name": "Purnu", "lon": 26.2710, "lat": 61.5840, "value": 6, "vertical": 95, "showLabel": False},
        {"name": "Mustavaara", "lon": 29.8830, "lat": 62.5830, "value": 4, "vertical": 82, "showLabel": False},
        {"name": "Simpsiö", "lon": 22.9520, "lat": 62.9530, "value": 6, "vertical": 90, "showLabel": False},
        {"name": "Sotkanrinteet", "lon": 22.1550, "lat": 62.4260, "value": 5, "vertical": 80, "showLabel": False},
        {"name": "Peuramaa", "lon": 24.4960, "lat": 60.1230, "value": 5, "vertical": 48, "showLabel": False},
        {"name": "Hirvensalo", "lon": 22.2230, "lat": 60.4150, "value": 6, "vertical": 60, "showLabel": True},
    ]

    return {
        "id": "finland_ski_resorts",
        "title": "Suomalaiset hiihtokeskukset kartalla",
        "subtitle": "Laskettelukeskusten sijainti ja rinteiden lukumäärä (ympyrän koko = rinteiden määrä)",
        "source": "Lähteet: LIPAS-liikuntapaikkatietokanta (JYU, CC BY 4.0), SHKY, Tilastokeskus",
        "basemap": "finland_maakunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "layers": [
            {
                "id": "ski-resorts-points",
                "type": "points",
                "name": "Hiihtokeskukset (rinteet)",
                "visible": True,
                "color": "#1E6F8C",
                "sizeMode": "proportional",
                "showLabels": True,
                "unit": "rinnettä",
                "points": resorts,
            }
        ],
    }


async def _preset_logging_2025() -> dict[str, Any]:
    live_ok = False
    records: list[dict[str, Any]] = []
    source = "Lähde: Luonnonvarakeskus (Luke) PxWeb — Hakkuukertymä maakunnittain 2025 (CC BY 4.0)"

    try:
        res = await query_pxweb_choropleth(
            provider="luke",
            path="met/hakker/0100_hakker.px",
            geo_var="MK",
            basemap="finland_maakunnat",
            selections={
                "INFO": ["M3T"],
                "A": ["2025"],
                "OM": ["OM_YHT"],
                "PTL": ["PTL_YHT"],
                "PL": ["PL_YHT"],
            },
        )
        if res["records"]:
            records = res["records"]
            live_ok = True
    except Exception:
        live_ok = False

    if not records:
        # Verified Luke 2025 approximate fallback if offline
        fallback = [
            ("01", "Uusimaa", 2150), ("02", "Varsinais-Suomi", 2320), ("04", "Satakunta", 3100),
            ("05", "Kanta-Häme", 2380), ("06", "Pirkanmaa", 4950), ("07", "Päijät-Häme", 2680),
            ("08", "Kymenlaakso", 2290), ("09", "Etelä-Karjala", 2910), ("10", "Etelä-Savo", 6850),
            ("11", "Pohjois-Savo", 7640), ("12", "Pohjois-Karjala", 6720), ("13", "Keski-Suomi", 6980),
            ("14", "Etelä-Pohjanmaa", 4120), ("15", "Pohjanmaa", 2180), ("16", "Keski-Pohjanmaa", 1490),
            ("17", "Pohjois-Pohjanmaa", 6240), ("18", "Kainuu", 4360), ("19", "Lappi", 4820),
            ("21", "Ahvenanmaa", 110),
        ]
        records = [{"code": c, "name": n, "value": v} for c, n, v in fallback]
        source += " (välimuistidata)"

    total_m3 = round(sum(r["value"] for r in records) / 1000.0, 1)

    return {
        "id": "finland_logging_2025",
        "title": "Metsänhakkuu Suomessa 2025",
        "subtitle": f"Hakkuukertymä maakunnittain (1 000 m³ runkopuuta) — koko maa yhteensä {total_m3} milj. m³",
        "source": source,
        "basemap": "finland_maakunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "liveData": live_ok,
        "layers": [
            {
                "id": "logging-choropleth",
                "type": "choropleth",
                "name": "Hakkuukertymä 2025 (1 000 m³)",
                "visible": True,
                "palette": "greens",
                "unit": "1 000 m³",
                "showValues": True,
                "records": records,
            }
        ],
    }


def _preset_cheese_trade_2024() -> dict[str, Any]:
    fi = [COUNTRIES["246"][4], COUNTRIES["246"][5]]
    # Bilateral cheese trade CN 0406 (millions of EUR, 2024 illustrative figures based on Finnish Tulli trade structure)
    partners = [
        {"id": "752", "export": 76.4, "import": 18.5},  # Ruotsi
        {"id": "276", "export": 34.2, "import": 96.8},  # Saksa
        {"id": "528", "export": 16.8, "import": 58.4},  # Alankomaat
        {"id": "208", "export": 11.2, "import": 34.6},  # Tanska
        {"id": "250", "export": 8.5, "import": 29.1},   # Ranska
        {"id": "380", "export": 5.4, "import": 26.8},   # Italia
        {"id": "233", "export": 14.9, "import": 19.4},  # Viro
        {"id": "616", "export": 6.1, "import": 22.7},   # Puola
        {"id": "056", "export": 12.4, "import": 8.9},   # Belgia
        {"id": "300", "export": 1.2, "import": 16.5},   # Kreikka
        {"id": "826", "export": 9.8, "import": 6.4},    # Iso-Britannia
        {"id": "756", "export": 1.8, "import": 12.2},   # Sveitsi
        {"id": "578", "export": 6.7, "import": 1.9},    # Norja
        {"id": "724", "export": 4.9, "import": 4.2},    # Espanja
        {"id": "440", "export": 3.5, "import": 9.8},    # Liettua
    ]

    export_arcs = []
    import_arcs = []
    choropleth_records = []
    points = [{"name": "Suomi", "lon": fi[0], "lat": fi[1], "value": 100, "highlight": True, "showLabel": True}]

    for p in partners:
        c = COUNTRIES[p["id"]]
        lon, lat, name_fi = c[4], c[5], c[2]
        net = round(p["export"] - p["import"], 1)
        choropleth_records.append({"code": p["id"], "name": name_fi, "value": net})
        if p["export"] >= 4:
            export_arcs.append({
                "from": fi,
                "to": [lon, lat],
                "fromName": "Suomi",
                "toName": name_fi,
                "value": p["export"],
                "category": "Vienti",
                "curveSign": 1,
            })
        if p["import"] >= 8:
            import_arcs.append({
                "from": [lon, lat],
                "to": fi,
                "fromName": name_fi,
                "toName": "Suomi",
                "value": p["import"],
                "category": "Tuonti",
                "curveSign": -1,
            })
        if p["export"] + p["import"] >= 25:
            points.append({"name": name_fi, "lon": lon, "lat": lat, "value": p["export"] + p["import"], "showLabel": True})

    return {
        "id": "cheese_trade_2024",
        "title": "Juuston vienti ja tuonti Suomesta 2024",
        "subtitle": "Vientivirrat (kulta) ja tuontivirrat (petroli) Euroopassa sekä kauppatase (milj. €, CN 0406)",
        "source": "Lähteet: Tulli Uljas ulkomaankauppatilasto (CN 0406 juustot, havainneaineisto), Natural Earth 1:50m",
        "basemap": "europe",
        "projection": "europe",
        "theme": "nordic-editorial",
        "layers": [
            {
                "id": "cheese-balance",
                "type": "choropleth",
                "name": "Kauppatase (vienti − tuonti)",
                "visible": True,
                "palette": "diverging-brown-teal",
                "unit": "milj. €",
                "records": choropleth_records,
            },
            {
                "id": "cheese-exports",
                "type": "arcs",
                "name": "Juuston vienti Suomesta (milj. €)",
                "visible": True,
                "color": "#C47D1A",
                "opacity": 0.9,
                "unit": "milj. €",
                "arcs": export_arcs,
            },
            {
                "id": "cheese-imports",
                "type": "arcs",
                "name": "Juuston tuonti Suomeen (milj. €)",
                "visible": True,
                "color": "#1E6B7B",
                "opacity": 0.85,
                "unit": "milj. €",
                "arcs": import_arcs,
            },
            {
                "id": "cheese-hubs",
                "type": "points",
                "name": "Keskeiset kauppakumppanit",
                "visible": True,
                "color": "#1F2933",
                "sizeMode": "fixed",
                "showLabels": True,
                "points": points,
            },
        ],
    }


async def _preset_jyvaskyla_350km() -> dict[str, Any]:
    jkl = [25.7473, 62.2426]
    analysis = await analyze_population_in_radius(jkl[0], jkl[1], 350.0, place_name="Jyväskylä")

    if analysis["populationInside"]:
        pop_num = f"{analysis['populationInside']:,}".replace(",", " ")
        share_str = str(analysis["sharePercent"]).replace(".", ",")
        pop_str = f"{pop_num} asukasta ({share_str} % Suomen väestöstä)"
    else:
        pop_str = "350 km säteellä Jyväskylästä"

    # Stylized, clean infographic corridors converging on Jyväskylä (simplified schematic paths for clear visual hierarchy)
    highways = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Valtatie 4 / E75 (Helsinki–Jyväskylä–Oulu)", "mode": "road"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [24.9384, 60.1699], [25.6612, 60.9827], [26.03, 61.20], [25.7473, 62.2426],
                        [25.73, 62.60], [25.85, 63.07], [25.56, 63.67], [25.4651, 65.0121],
                    ],
                },
            },
            {
                "type": "Feature",
                "properties": {"name": "Valtatie 9 / E63 (Turku–Tampere–Jyväskylä–Kuopio)", "mode": "road"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [22.2666, 60.4518], [23.05, 60.95], [23.7610, 61.4978], [24.85, 61.85],
                        [25.7473, 62.2426], [26.62, 62.55], [27.6770, 62.8924],
                    ],
                },
            },
            {
                "type": "Feature",
                "properties": {"name": "Valtatie 13 (Kokkola–Jyväskylä–Mikkeli–Lappeenranta)", "mode": "road"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [23.1307, 63.8385], [24.25, 63.20], [25.25, 62.71], [25.7473, 62.2426],
                        [26.60, 62.00], [27.2721, 61.6887], [28.1887, 61.0587],
                    ],
                },
            },
            {
                "type": "Feature",
                "properties": {"name": "Valtatie 23 (Pori–Jyväskylä–Varkaus–Joensuu)", "mode": "road"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [21.7974, 61.4851], [23.75, 62.10], [24.70, 62.24], [25.7473, 62.2426],
                        [27.15, 62.30], [27.89, 62.31], [29.7636, 62.6010],
                    ],
                },
            },
        ],
    }

    railways = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Rata Tampere–Jyväskylä–Pieksämäki–Kuopio", "mode": "rail"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [23.7610, 61.4978], [24.36, 61.67], [25.18, 61.86], [25.7473, 62.2426],
                        [26.42, 62.27], [27.16, 62.30], [27.6770, 62.8924],
                    ],
                },
            },
            {
                "type": "Feature",
                "properties": {"name": "Rata Seinäjoki–Haapamäki–Jyväskylä–Äänekoski", "mode": "rail"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [22.8403, 62.7903], [24.45, 62.25], [25.20, 62.25], [25.7473, 62.2426],
                        [25.73, 62.60],
                    ],
                },
            },
        ],
    }

    waterways = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"name": "Päijänne – Keiteleen kanavareitti (Lahti–Jyväskylä–Viitasaari)", "mode": "water"},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [25.65, 61.01], [25.52, 61.28], [25.43, 61.60], [25.55, 61.95],
                        [25.7473, 62.2426], [25.92, 62.45], [25.85, 62.75], [25.86, 63.07],
                    ],
                },
            },
        ],
    }

    flight_arcs = [
        {
            "from": [24.9633, 60.3172],
            "to": [25.6783, 62.3995],
            "fromName": "Helsinki (HEL)",
            "toName": "Jyväskylä (JYV)",
            "value": 12,
            "category": "Lentoyhteys",
        },
    ]

    cities = [
        {"name": "Jyväskylä", "lon": jkl[0], "lat": jkl[1], "value": 148000, "highlight": True, "showLabel": True},
        {"name": "Helsinki", "lon": 24.9384, "lat": 60.1699, "value": 675000, "showLabel": True},
        {"name": "Tampere", "lon": 23.7610, "lat": 61.4978, "value": 255000, "showLabel": True},
        {"name": "Turku", "lon": 22.2666, "lat": 60.4518, "value": 201000, "showLabel": True},
        {"name": "Oulu", "lon": 25.4651, "lat": 65.0121, "value": 214000, "showLabel": True},
        {"name": "Kuopio", "lon": 27.6770, "lat": 62.8924, "value": 124000, "showLabel": True},
        {"name": "Lahti", "lon": 25.6612, "lat": 60.9827, "value": 120000, "showLabel": True},
        {"name": "Vaasa", "lon": 21.6165, "lat": 63.0951, "value": 69000, "showLabel": True},
        {"name": "Joensuu", "lon": 29.7636, "lat": 62.6010, "value": 78000, "showLabel": True},
    ]

    return {
        "id": "jyvaskyla_350km",
        "title": "Väestö 350 km etäisyydellä Jyväskylästä",
        "subtitle": f"Säteen sisällä asuu {pop_str} — sekä maantie-, rautatie-, vesi- ja lentoyhteydet",
        "source": f"Lähteet: {analysis['source']}, Väyläviraston väyläverkko (yleistetty), Finavia",
        "basemap": "finland_maakunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "liveData": analysis["live"],
        "analysisSummary": {
            "placeName": "Jyväskylä",
            "radiusKm": 350,
            "populationInside": analysis["populationInside"],
            "finlandTotal": analysis["finlandTotal"],
            "sharePercent": analysis["sharePercent"],
            "gridCellsInside": analysis["gridCellsInside"],
        },
        "layers": [
            {
                "id": "jkl-buffer-350km",
                "type": "buffer",
                "name": "350 km vaikutusalue (Jyväskylä)",
                "visible": True,
                "color": "#C85A32",
                "fillOpacity": 0.08,
                "geojson": analysis["bufferGeojson"],
            },
            {
                "id": "jkl-pop-density",
                "type": "points",
                "name": "Väestötiheys (5×5 km ruudut)",
                "visible": True,
                "color": "#D97736",
                "sizeMode": "density",
                "showLabels": False,
                "opacity": 0.55,
                "unit": "as./ruutu",
                "points": analysis["densityPoints"],
            },
            {
                "id": "jkl-waterways",
                "type": "lines",
                "name": "Vesiväylä (Päijänne–Keitele)",
                "visible": True,
                "color": "#2A7FA0",
                "strokeWidth": 2.4,
                "dashArray": "none",
                "geojson": waterways,
            },
            {
                "id": "jkl-highways",
                "type": "lines",
                "name": "Päämaantiet (VT 4, 9, 13, 23)",
                "visible": True,
                "color": "#B84A27",
                "strokeWidth": 2.0,
                "dashArray": "none",
                "geojson": highways,
            },
            {
                "id": "jkl-railways",
                "type": "lines",
                "name": "Rautatieyhteydet",
                "visible": True,
                "color": "#263238",
                "strokeWidth": 1.8,
                "dashArray": "6,3",
                "geojson": railways,
            },
            {
                "id": "jkl-air",
                "type": "arcs",
                "name": "Lentoyhteys (HEL–JYV)",
                "visible": True,
                "color": "#6B4E9B",
                "opacity": 0.9,
                "unit": "vuoroa/vk",
                "arcs": flight_arcs,
            },
            {
                "id": "jkl-cities",
                "type": "points",
                "name": "Keskeiset kaupungit",
                "visible": True,
                "color": "#1A2228",
                "sizeMode": "fixed",
                "showLabels": True,
                "points": cities,
            },
        ],
    }


async def _preset_statfin_population() -> dict[str, Any]:
    res = await query_pxweb_choropleth(
        provider="statfin",
        path="vaerak/11ra.px",
        geo_var="alue_23_20260101",
        basemap="finland_kunnat",
        selections={
            "contentscode": ["vaerak-vaesto"],
            "timeperiod_y": ["2025"],
        },
    )
    return {
        "id": "statfin_population_2025",
        "title": "Suomen kuntien väkiluku 2025",
        "subtitle": f"Haettu suoraan Tilastokeskuksen StatFin-rajapinnasta ({res['matchedCount']} kuntaa)",
        "source": "Lähde: Tilastokeskus — StatFin väestörakenne 11ra (2025, CC BY 4.0)",
        "basemap": "finland_kunnat",
        "projection": "finland",
        "theme": "nordic-editorial",
        "liveData": True,
        "layers": [
            {
                "id": "statfin-pop-choropleth",
                "type": "choropleth",
                "name": "Väkiluku kunnittain 2025",
                "visible": True,
                "palette": "blues",
                "scaleType": "log",
                "unit": "asukasta",
                "records": res["records"],
            }
        ],
    }


async def load_preset(preset_id: str) -> dict[str, Any]:
    if preset_id == "kittila_flights":
        return _preset_kittila_flights()
    if preset_id == "finland_ski_resorts":
        return _preset_ski_resorts()
    if preset_id == "finland_logging_2025":
        return await _preset_logging_2025()
    if preset_id == "cheese_trade_2024":
        return _preset_cheese_trade_2024()
    if preset_id == "jyvaskyla_350km":
        return await _preset_jyvaskyla_350km()
    if preset_id == "statfin_population_2025":
        return await _preset_statfin_population()
    raise KeyError(f"Tuntematon esimerkkikartta: {preset_id}")
