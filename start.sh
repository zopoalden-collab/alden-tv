#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  if [ -f .env.example ]; then
    cp .env.example .env
    echo "[Alden] Se creó .env desde .env.example. Añade tu TMDB_API_KEY antes de explorar el catálogo."
  else
    echo "[Alden] Aviso: no se encontró .env ni .env.example. Configura TMDB_API_KEY en el entorno." >&2
  fi
fi

PYTHON_BIN=""
if [ -x ".venv/bin/python" ]; then
  PYTHON_BIN=".venv/bin/python"
elif [ -x "venv/bin/python" ]; then
  PYTHON_BIN="venv/bin/python"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
elif command -v python >/dev/null 2>&1 && python -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' >/dev/null 2>&1; then
  PYTHON_BIN="python"
fi

if [ -z "$PYTHON_BIN" ]; then
  echo "[Alden] Error: se requiere Python 3.9 o superior." >&2
  exit 1
fi

if [ ! -f dist/index.html ] || [ "${ALDEN_REBUILD:-0}" = "1" ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo "[Alden] Error: falta dist/index.html y no se encontró npm (Node.js 20+) para compilar el frontend." >&2
    exit 1
  fi
  if [ ! -d node_modules ]; then
    echo "[Alden] Instalando dependencias del frontend..."
    if [ -f package-lock.json ]; then
      npm ci --no-audit --no-fund
    else
      npm install --no-audit --no-fund
    fi
  fi
  echo "[Alden] Compilando frontend..."
  npm run build
fi

"$PYTHON_BIN" -m compileall -q alden_server.py alden streams

PORT_DISPLAY="$("$PYTHON_BIN" - <<'PY'
import os
import re
from pathlib import Path

env = {}
env_file = Path(".env")
if env_file.is_file():
    try:
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            if s.startswith("export "):
                s = s[7:].strip()
            k, v = s.split("=", 1)
            k, v = k.strip(), v.strip()
            if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", k):
                continue
            if v and v[0] in ("'", '"'):
                end = v.find(v[0], 1)
                if end != -1:
                    trailing = v[end + 1 :].strip()
                    if not trailing or trailing.startswith("#"):
                        v = v[1:end]
            else:
                for idx, ch in enumerate(v):
                    if ch == "#" and idx > 0 and v[idx - 1].isspace():
                        v = v[:idx].rstrip()
                        break
            env[k] = v
    except OSError:
        pass

raw = (
    os.environ.get("PORT", "").strip()
    or os.environ.get("ALDEN_PORT", "").strip()
    or env.get("PORT", "").strip()
    or env.get("ALDEN_PORT", "").strip()
    or "8000"
)
print(raw if raw.isdigit() and 1 <= int(raw) <= 65535 else "8000")
PY
)"

echo "[Alden] Iniciando servidor en http://localhost:${PORT_DISPLAY} ..."
exec "$PYTHON_BIN" alden_server.py

