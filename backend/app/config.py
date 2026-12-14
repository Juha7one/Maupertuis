"""Backend configuration and filesystem paths."""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
CACHE_DIR = DATA_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

STATFIN_API_BASE = "https://pxdata.stat.fi/PXWeb/api/v1/fi/StatFin"
LUKE_API_BASE = "https://statdb.luke.fi/PXWeb/api/v1/fi/LUKE"
STATFIN_WFS_BASE = "https://geo.stat.fi/geoserver"
LIPAS_API_BASE = "https://lipas.cc.jyu.fi/api"

HTTP_TIMEOUT = 25.0
USER_AGENT = "Maupertuis/0.1 (Finnish Cartographic Infographic Studio)"
