"""Country code and Finnish/English name normalization for Natural Earth / world-atlas TopoJSON."""
from __future__ import annotations

# Mapping ISO-3166-1 numeric (used as `id` in world-atlas TopoJSON) -> (iso2, iso3, name_fi, name_en, centroid_lon, centroid_lat)
COUNTRIES: dict[str, tuple[str, str, str, str, float, float]] = {
    "246": ("FI", "FIN", "Suomi", "Finland", 26.0, 64.5),
    "752": ("SE", "SWE", "Ruotsi", "Sweden", 16.0, 62.5),
    "578": ("NO", "NOR", "Norja", "Norway", 9.0, 61.5),
    "208": ("DK", "DNK", "Tanska", "Denmark", 9.5, 56.1),
    "233": ("EE", "EST", "Viro", "Estonia", 25.0, 58.7),
    "428": ("LV", "LVA", "Latvia", "Latvia", 24.6, 56.9),
    "440": ("LT", "LTU", "Liettua", "Lithuania", 23.9, 55.2),
    "276": ("DE", "DEU", "Saksa", "Germany", 10.4, 51.1),
    "528": ("NL", "NLD", "Alankomaat", "Netherlands", 5.3, 52.2),
    "056": ("BE", "BEL", "Belgia", "Belgium", 4.5, 50.6),
    "250": ("FR", "FRA", "Ranska", "France", 2.3, 46.6),
    "826": ("GB", "GBR", "Iso-Britannia", "United Kingdom", -2.2, 54.0),
    "372": ("IE", "IRL", "Irlanti", "Ireland", -8.0, 53.3),
    "724": ("ES", "ESP", "Espanja", "Spain", -3.7, 40.3),
    "620": ("PT", "PRT", "Portugali", "Portugal", -8.0, 39.6),
    "380": ("IT", "ITA", "Italia", "Italy", 12.6, 42.8),
    "756": ("CH", "CHE", "Sveitsi", "Switzerland", 8.2, 46.8),
    "040": ("AT", "AUT", "Itävalta", "Austria", 14.1, 47.6),
    "616": ("PL", "POL", "Puola", "Poland", 19.1, 52.1),
    "203": ("CZ", "CZE", "Tšekki", "Czechia", 15.5, 49.8),
    "703": ("SK", "SVK", "Slovakia", "Slovakia", 19.5, 48.7),
    "348": ("HU", "HUN", "Unkari", "Hungary", 19.5, 47.2),
    "642": ("RO", "ROU", "Romania", "Romania", 25.0, 45.9),
    "100": ("BG", "BGR", "Bulgaria", "Bulgaria", 25.5, 42.7),
    "300": ("GR", "GRC", "Kreikka", "Greece", 22.9, 39.1),
    "191": ("HR", "HRV", "Kroatia", "Croatia", 16.0, 45.1),
    "705": ("SI", "SVN", "Slovenia", "Slovenia", 14.9, 46.1),
    "352": ("IS", "ISL", "Islanti", "Iceland", -18.5, 64.9),
    "442": ("LU", "LUX", "Luxemburg", "Luxembourg", 6.1, 49.8),
    "804": ("UA", "UKR", "Ukraina", "Ukraine", 31.2, 49.0),
    "643": ("RU", "RUS", "Venäjä", "Russia", 42.0, 58.0),
    "792": ("TR", "TUR", "Turkki", "Turkey", 35.2, 39.0),
    "840": ("US", "USA", "Yhdysvallat", "United States of America", -98.5, 39.8),
    "124": ("CA", "CAN", "Kanada", "Canada", -106.3, 56.1),
    "392": ("JP", "JPN", "Japani", "Japan", 138.2, 36.2),
    "156": ("CN", "CHN", "Kiina", "China", 104.1, 35.8),
    "410": ("KR", "KOR", "Etelä-Korea", "South Korea", 127.8, 36.4),
    "036": ("AU", "AUS", "Australia", "Australia", 133.8, -25.3),
    "076": ("BR", "BRA", "Brasilia", "Brazil", -51.9, -14.2),
    "356": ("IN", "IND", "Intia", "India", 78.9, 20.6),
    "682": ("SA", "SAU", "Saudi-Arabia", "Saudi Arabia", 45.1, 23.9),
    "784": ("AE", "ARE", "Arabiemiraatit", "United Arab Emirates", 53.8, 23.4),
    "196": ("CY", "CYP", "Kypros", "Cyprus", 33.4, 35.1),
}

# Build reverse lookup table
_LOOKUP: dict[str, str] = {}
for num_id, (iso2, iso3, name_fi, name_en, _, _) in COUNTRIES.items():
    for key in (num_id, str(int(num_id)), iso2, iso3, name_fi, name_en):
        _LOOKUP[key.strip().lower()] = num_id

# Extra aliases
_ALIASES = {
    "hollanti": "528",
    "uk": "826",
    "britannia": "826",
    "united kingdom": "826",
    "usa": "840",
    "united states": "840",
    "czech republic": "203",
    "tsekki": "203",
    "itavalta": "040",
    "venaja": "643",
}
_LOOKUP.update(_ALIASES)


def normalize_country_id(raw: str) -> str | None:
    """Return 3-digit ISO numeric string matching world-atlas TopoJSON feature id."""
    if not raw:
        return None
    key = str(raw).strip().lower()
    return _LOOKUP.get(key)


def get_country_info(num_id: str) -> dict | None:
    padded = str(num_id).zfill(3)
    entry = COUNTRIES.get(padded)
    if not entry:
        return None
    iso2, iso3, name_fi, name_en, lon, lat = entry
    return {
        "id": padded,
        "iso2": iso2,
        "iso3": iso3,
        "name_fi": name_fi,
        "name_en": name_en,
        "lon": lon,
        "lat": lat,
    }
