# Maupertuis

Karttapohjainen infograafistudio selkeiden, painolaatuisten karttojen luomiseen Suomen, Euroopan ja maailman aineistoista.

## Ominaisuudet (Vaihe 1 & 2)

- **Vektoripohjainen karttamoottori (`D3-geo` + `SVG`):** Oikeat karttaprojektiot (Suomi TM35, Eurooppa LAEA, Equal Earth, Natural Earth, Mercator) ja kerroksellinen piirto (koropleetit, pisteet/kuplat, kaaret/lentoreitit, väyläviivat, geodeettiset sädevyöhykkeet).
- **Sisäänrakennetut karttapohjat:** Suomi maakunnat (19) ja kunnat (308) Tilastokeskuksen WFS-rajapinnasta (CC BY 4.0) sekä Eurooppa (1:50m) ja Maailma (1:110m) Natural Earthista.
- **Suomalaiset avoimen datan liittimet:**
  - **Tilastokeskus (StatFin / `stat.fi`) & Luonnonvarakeskus (Luke) PxWeb-haku:** vapaasanahaku, suora URL-tuonti ja automaattinen aluekoodien yhdistäminen.
  - **Paikkatietoanalyysi (GeoPandas / Shapely / PyProj):** metrimittainen sädevyöhyke + live-väestölaskenta Tilastokeskuksen 5×5 km väestöruutuaineistosta (`geo.stat.fi` WFS).
  - **Omat tiedostot:** CSV, Excel (`.xlsx`) ja GeoJSON automaattisella aluetunnistuksella.
- **Valmiit esimerkkikartat:**
  1. Suorat lennot Euroopan kaupungeista Kittilään
  2. Suomalaiset hiihtokeskukset kartalla
  3. Metsänhakkuu Suomessa 2025 (LIVE Luke PxWeb)
  4. Juuston vienti ja tuonti Suomesta 2024
  5. Väestö 350 km etäisyydellä Jyväskylästä + maantie-, rata-, vesi- ja lentoyhteydet (LIVE Tilastokeskus WFS)
  6. Suomen kuntien väkiluku 2025 (LIVE StatFin PxWeb)
- **Vienti:** Kerroksellinen **SVG**, 2× **PNG**, vektoripohjainen **PDF** sekä tallennettava projektitiedosto (`.maupertuis.json`).

## Käynnistys paikallisesti

### 1. Taustapalvelu (Python FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Käyttöliittymä (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Avaa selain osoitteessa `http://localhost:5173`.
