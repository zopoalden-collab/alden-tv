"""Configuración centralizada y carga de variables de entorno para Alden."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Dict

ROOT_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT_DIR / "data"
DIST_DIR = ROOT_DIR / "dist"

_ENV_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_TRUE_VALUES = {"1", "true", "yes", "on"}
_FALSE_VALUES = {"0", "false", "no", "off"}


def _env_bool(name: str, default: bool) -> bool:
    raw = (os.environ.get(name) or "").strip().lower()
    if raw in _TRUE_VALUES:
        return True
    if raw in _FALSE_VALUES:
        return False
    return default


def _parse_env_value(raw: str) -> str:
    value = raw.strip()
    if not value:
        return ""
    if value[0] in ('"', "'"):
        quote = value[0]
        if len(value) >= 2:
            end = value.find(quote, 1)
            if end != -1:
                trailing = value[end + 1 :].strip()
                if not trailing or trailing.startswith("#"):
                    return value[1:end]
        return value
    for idx, ch in enumerate(value):
        if ch == "#" and idx > 0 and value[idx - 1].isspace():
            return value[:idx].rstrip()
    return value


def load_env_file(path: Path | None = None) -> None:
    """Carga un archivo `.env` simple sin sobrescribir variables ya definidas."""
    env_path = path or (ROOT_DIR / ".env")
    if not env_path.is_file():
        return
    try:
        raw = env_path.read_text(encoding="utf-8-sig")
    except OSError:
        return
    for line in raw.splitlines():
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        if text.startswith("export "):
            text = text[7:].strip()
        key, raw_value = text.split("=", 1)
        key = key.strip()
        if not _ENV_KEY_RE.match(key):
            continue
        if key not in os.environ:
            os.environ[key] = _parse_env_value(raw_value)


def ensure_data_dir() -> None:
    """Crea el directorio de datos, la carpeta de SQLite y archivos base si no existen."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    db_path = get_db_path()
    if str(db_path) != ":memory:":
        db_parent = db_path.parent
        if db_parent and db_parent != DATA_DIR:
            db_parent.mkdir(parents=True, exist_ok=True)
    for filename in ("title_aliases.json", "manual_streams.json"):
        target = DATA_DIR / filename
        if not target.exists():
            target.write_text("{}\n", encoding="utf-8")


def get_host() -> str:
    return (os.environ.get("ALDEN_HOST") or "").strip() or "0.0.0.0"


def get_port() -> int:
    raw = (os.environ.get("PORT") or "").strip() or (os.environ.get("ALDEN_PORT") or "").strip()
    if not raw:
        return 8000
    try:
        port = int(raw)
    except ValueError:
        return 8000
    return port if 1 <= port <= 65535 else 8000


def get_db_path() -> Path:
    custom = (os.environ.get("ALDEN_DB") or "").strip()
    if not custom:
        return DATA_DIR / "alden.db"
    if custom == ":memory:":
        return Path(custom)
    return Path(custom).expanduser()


def get_tmdb_key() -> str:
    return (os.environ.get("TMDB_API_KEY") or os.environ.get("TMDB_KEY") or "").strip()


def get_opensubtitles_key() -> str:
    return (os.environ.get("OPENSUBTITLES_API_KEY") or "").strip()


def is_pluto_enabled() -> bool:
    return _env_bool("ALDEN_PLUTO_ENABLED", True)


def get_trust_proxy() -> bool:
    """Indica si deben aceptarse cabeceras X-Forwarded-* de un proxy HTTPS."""
    default = (os.environ.get("RENDER") or "").strip().lower() in _TRUE_VALUES
    return _env_bool("ALDEN_TRUST_PROXY", default)


def get_public_status() -> Dict[str, object]:
    return {
        "app": "Alden",
        "tmdb_configured": bool(get_tmdb_key()),
        "opensubtitles_configured": bool(get_opensubtitles_key()),
        "pluto_enabled": is_pluto_enabled(),
    }

