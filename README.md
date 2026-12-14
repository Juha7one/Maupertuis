# Maupertuis

Karttapohjainen infograafistudio selkeiden, painolaatuisten karttojen luomiseen Suomen, Euroopan ja maailman aineistoista.

## Ominaisuudet (Vaihe 1 & 2)

- **Vektoripohjainen karttamoottori (`D3-geo` + `SVG`):** Oikeat karttaprojektiot (Suomi TM35, Eurooppa LAEA, Equal Earth, Natural Earth, Mercator) ja kerroksellinen piirto (koropleetit, pisteet/kuplat, kaaret/lentoreitit, väyläviivat, geodeettiset sädevyöhykkeet).
- **Sisäänrakennetut karttapohjat:** Suomi maakunnat (19) ja kunnat (308) Tilastokeskuksen WFS-rajapinnasta (CC BY 4.0) sekä Eurooppa (1:50m) ja Maailma (1:110m) Natural Earthista.
- **Suomalaiset avoimen datan liittimet:**
  - **Tilastokeskus (StatFin / `stat.fi`) & Luonnonvarakeskus (Luke) PxWeb-haku:** vapaasanahaku, suora URL-tuonti ja automaattinen aluekoodien yhdistäminen.
  - **Tulli Uljas API:** minkä tahansa tuotteen (CN-tullinimike, esim. `0406` juusto, `4407` sahatavara, `0901` kahvi) vienti ja tuonti maittain Euroopassa tai maailmassa.
  - **LIPAS v2 API (JYU):** live-haku Suomen liikunta- ja ulkoilupaikoista (84 laskettelukeskusta, uimahallit, jäähallit, golfkentät, laavut jne.).
  - **PRH / YTJ Avoin data v3:** yrityshaku toimialan (TOL), nimen tai kunnan mukaan kuntavärityksenä tai kuplakarttana.
  - **Paikkatietoanalyysi (GeoPandas / Shapely / PyProj + OSM Nominatim):** hae mikä tahansa suomalainen paikkakunta, piirrä metrimittainen säde ja laske väestö Tilastokeskuksen 5×5 km väestöruuduista (`geo.stat.fi` WFS).
  - **Omat tiedostot:** CSV, Excel (`.xlsx`) ja GeoJSON automaattisella aluetunnistuksella.
- **AI-kartturi (luonnollisen kielen karttageneraattori & muokkain):** Luo uusia karttoja tai muokkaa auki olevaa karttaa suomeksi (esim. *"Laske väestö 200 km säteellä Tampereesta"*, *"Kahvin vienti ja tuonti 2024"*, *"Käännä kaaret ylöspäin ja lisää nuolet"*). Tukee **Google Geminiä**, **paikallista Ollamaa**, **OpenAI:ta**, **Anthropic Claudea** sekä **ilman API-avainta toimivaa pikamoodia**. Käyttäjäkohtainen API-avain pysyy vain selaimessa (`X-AI-Api-Key`-otsikko, ei tallennu palvelimelle), ja paikallisessa käytössä myös ympäristömuuttujat (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) toimivat.
- **Dataeditori & grafiikkasäätimet:** `+ Uusi` tyhjä kartta, taulukkoeditori omille sarakkeille ja Excel-liittämiselle, kaarien kaarevuus/kääntö/paksuus/nuolenkärjet, kuplien muuttujavalinta ja kokoasteikko sekä kartalla vapaasti raahattavat nimet.
- **Väriteemat & muotoilu:** 6 esivalittua kartografista väriteemaa (*Pohjoismainen toimitus*, *Skandinaavinen minimalisti*, *Metsä & Kanto*, *Terrakotta & Hiekka*, *Tumma esitys*, *Painokelpoinen MV*), teeman automaattinen kerrosharmonisointi, omat pohjavärivalitsimet (tausta, meri, maa, rajat, teksti, korostus) sekä 8 palettia + oma 2-värinen liukuväri.
- **Valmiit esimerkkikartat:**
  1. Suorat lennot Euroopan kaupungeista Kittilään
  2. Suomalaiset hiihtokeskukset kartalla (LIVE LIPAS v2)
  3. Metsänhakkuu Suomessa 2025 (LIVE Luke PxWeb)
  4. Juuston vienti ja tuonti Suomesta 2024 (LIVE Tulli Uljas CN 0406)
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
