#!/usr/bin/env python3
"""
Alden — Servidor HTTP principal (API REST + proxy HLS + frontend estático).

Usa el motor de resolución de streams bajo licencia MIT (`streams/`) con una
arquitectura de servidor y frontend completamente propia de Alden.

Uso:
    python3 alden_server.py
"""
from __future__ import annotations

import gzip
import hashlib
import json
import mimetypes
import os
import re
import signal
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote, urlparse

from alden.config import DIST_DIR, ensure_data_dir, get_host, get_port, get_public_status, load_env_file

# Cargar `.env` antes de importar `streams` para que tome STREAM_SIGN_KEY, TMDB_API_KEY, etc.
load_env_file()
ensure_data_dir()

from alden import library, tmdb, tv  # noqa: E402
from streams import hls_local, playback_access, prefetch_stream, registry, resolve_stream, subtitles  # noqa: E402

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("image/png", ".png")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/vtt", ".vtt")

_GZIP_MIN_BYTES = 512
_STATIC_CACHE_MAX_ENTRIES = 64
_STATIC_CACHE_MAX_FILE_BYTES = 4 * 1024 * 1024
_STATIC_CACHE_MAX_TOTAL_BYTES = 16 * 1024 * 1024

_STATIC_ASSET_EXTS = (
    ".js",
    ".mjs",
    ".css",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".avif",
    ".gif",
    ".svg",
    ".ico",
    ".json",
    ".webmanifest",
    ".map",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".wasm",
    ".xml",
    ".txt",
    ".vtt",
    ".mp4",
    ".webm",
)

_COMPRESSIBLE_TYPES = frozenset(
    {
        "application/javascript",
        "application/json",
        "application/manifest+json",
        "application/wasm",
        "application/xml",
        "image/svg+xml",
    }
)

_SECURITY_HEADERS: Tuple[Tuple[str, str], ...] = (
    ("X-Content-Type-Options", "nosniff"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
)

_STATIC_CACHE: Dict[str, Tuple[int, int, bytes, Optional[bytes], str]] = {}
_STATIC_CACHE_BYTES = 0
_STATIC_CACHE_LOCK = threading.Lock()


class PayloadTooLargeError(ValueError):
    """El cuerpo HTTP excede el máximo permitido."""


class AldenHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _parse_query(raw_query: str) -> Dict[str, str]:
    parsed = parse_qs(raw_query, keep_blank_values=True)
    return {k: v[0] for k, v in parsed.items() if v}


def _safe_int(val: Any, default: int = 1, lo: int = 0, hi: int = 9999) -> int:
    try:
        return max(lo, min(hi, int(val)))
    except (TypeError, ValueError):
        return default


def _optional_int(val: Any, lo: int = 0, hi: int = 9999) -> Optional[int]:
    if val is None:
        return None
    raw = str(val).strip()
    if not raw:
        return None
    try:
        return max(lo, min(hi, int(raw)))
    except (TypeError, ValueError):
        return None


def _is_compressible_type(content_type: str) -> bool:
    base = (content_type or "").split(";", 1)[0].strip().lower()
    return base.startswith("text/") or base in _COMPRESSIBLE_TYPES


def _looks_like_static_asset(rel: str) -> bool:
    low = rel.lower()
    if low.startswith("assets/"):
        return True
    name = low.rsplit("/", 1)[-1]
    return name.endswith(_STATIC_ASSET_EXTS)


def _strip_weak_etag(tag: str) -> str:
    t = tag.strip()
    if t.startswith("W/"):
        t = t[2:].strip()
    return t


def _read_static_cached(
    target: Path,
    st: os.stat_result,
    ctype: str,
) -> Tuple[bytes, Optional[bytes], str]:
    global _STATIC_CACHE_BYTES

    key = str(target)
    etag = f'W/"{st.st_size:x}-{st.st_mtime_ns:x}"'
    compressible = _is_compressible_type(ctype)

    with _STATIC_CACHE_LOCK:
        cached = _STATIC_CACHE.get(key)
        if cached and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
            return cached[2], cached[3], cached[4]

    raw = target.read_bytes()
    gz: Optional[bytes] = None
    if compressible and len(raw) >= _GZIP_MIN_BYTES:
        compressed = gzip.compress(raw, compresslevel=6)
        if len(compressed) < len(raw):
            gz = compressed

    entry_size = len(raw) + (len(gz) if gz is not None else 0)
    if entry_size <= _STATIC_CACHE_MAX_FILE_BYTES:
        with _STATIC_CACHE_LOCK:
            old = _STATIC_CACHE.pop(key, None)
            if old is not None:
                _STATIC_CACHE_BYTES -= len(old[2]) + (len(old[3]) if old[3] is not None else 0)

            while (
                len(_STATIC_CACHE) >= _STATIC_CACHE_MAX_ENTRIES
                or _STATIC_CACHE_BYTES + entry_size > _STATIC_CACHE_MAX_TOTAL_BYTES
            ) and _STATIC_CACHE:
                oldest_key, oldest_val = _STATIC_CACHE.popitem(last=False) if hasattr(_STATIC_CACHE, "popitem") and False else next(iter(_STATIC_CACHE.items()))
                _STATIC_CACHE.pop(oldest_key, None)
                _STATIC_CACHE_BYTES -= len(oldest_val[2]) + (len(oldest_val[3]) if oldest_val[3] is not None else 0)

            _STATIC_CACHE[key] = (st.st_mtime_ns, st.st_size, raw, gz, etag)
            _STATIC_CACHE_BYTES += entry_size

    return raw, gz, etag


def _extract_media_cookie(headers: Dict[str, str], ip: str, origin: str, secure: bool) -> Tuple[Dict[str, str], Optional[str]]:
    """Asegura que exista la cookie `alden_media` para emitir permisos de /api/hls."""
    normalized: Dict[str, str] = {}
    for k, v in headers.items():
        if k.lower() == "cookie":
            normalized["Cookie"] = f"{normalized.get('Cookie', '')}; {v}".strip("; ")
        else:
            normalized[k] = v
    browser = playback_access.browser_id(normalized, ip=ip)
    if browser:
        return normalized, None
    _, resp_headers = playback_access.bootstrap(normalized, ip=ip, secure=secure, origin=origin)
    set_cookie = (resp_headers or {}).get("Set-Cookie")
    if not set_cookie:
        return normalized, None
    cookie_pair = set_cookie.split(";", 1)[0]
    existing = normalized.get("Cookie") or ""
    normalized["Cookie"] = f"{existing}; {cookie_pair}".strip("; ")
    return normalized, set_cookie


class AldenHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Alden/1.1"

    # ── Utilidades requeridas por streams.hls_local / playback_access ──
    def _client_ip(self) -> str:
        forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        trust_proxy = (os.environ.get("ALDEN_TRUST_PROXY") or "0").strip().lower() in ("1", "true", "yes", "on")
        if forwarded and (self._direct_local() or trust_proxy):
            return forwarded
        return (self.client_address[0] if self.client_address else "127.0.0.1")

    def _direct_local(self) -> bool:
        ip = self.client_address[0] if self.client_address else ""
        return ip in ("127.0.0.1", "::1", "")

    def _local_preview(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0].lower().strip("[]")
        return host in ("localhost", "127.0.0.1", "::1")

    def _is_secure(self) -> bool:
        proto = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        if proto == "https":
            return True
        origin = (self.headers.get("Origin") or "").strip().lower()
        return origin.startswith("https://")

    def _media_origin(self, *, allow_native: bool = True) -> str:
        origin = playback_access.request_origin(self.headers.get("Origin") or "")
        if origin:
            return origin
        ref_origin = playback_access.request_origin(self.headers.get("Referer") or "", referer=True)
        if ref_origin:
            return ref_origin
        host = (self.headers.get("Host") or f"localhost:{get_port()}").strip()
        scheme = (self.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        if scheme not in ("http", "https"):
            scheme = "http"
        return f"{scheme}://{host}"

    def _ip_ban_reject(self) -> bool:
        return False

    def send_rate_limited(self, retry: int = 2) -> None:
        self._send_json({"ok": False, "error": "rate_limited"}, status=429, extra_headers={"Retry-After": str(retry)})

    def log_message(self, fmt: str, *args: Any) -> None:
        path = getattr(self, "path", "")
        if path.startswith("/api/hls?"):
            return  # Evitar inundar la consola con segmentos HLS.
        sys.stderr.write(f"[alden] {self.address_string()} - {fmt % args}\n")

    # ── Helpers de respuesta HTTP ──────────────────────────────────────
    def _accepts_gzip(self) -> bool:
        enc = (self.headers.get("Accept-Encoding") or "").lower()
        if "gzip" not in enc:
            return False
        for part in enc.split(","):
            tokens = [t.strip() for t in part.split(";")]
            if tokens[0] == "gzip":
                for param in tokens[1:]:
                    if param.startswith("q="):
                        try:
                            return float(param[2:].strip()) > 0
                        except ValueError:
                            return True
                return True
        return False

    def _etag_matches(self, etag: str) -> bool:
        inm = (self.headers.get("If-None-Match") or "").strip()
        if not inm:
            return False
        if inm == "*":
            return True
        target = _strip_weak_etag(etag)
        for candidate in inm.split(","):
            cand = candidate.strip()
            if cand == etag or _strip_weak_etag(cand) == target:
                return True
        return False

    def _write_security_headers(self) -> None:
        for k, v in _SECURITY_HEADERS:
            self.send_header(k, v)

    def _send_not_modified(self, etag: str, cache_control: str) -> None:
        try:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_control)
            self.send_header("Vary", "Accept-Encoding")
            self._write_security_headers()
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError):
            return

    def _send_bytes(
        self,
        raw: bytes,
        *,
        content_type: str,
        status: int = 200,
        cache_control: str = "no-store",
        etag: Optional[str] = None,
        extra_headers: Optional[Dict[str, str]] = None,
        precompressed_gz: Optional[bytes] = None,
        allow_gzip: bool = True,
    ) -> None:
        body = raw
        use_gzip = False
        vary_encoding = False

        if allow_gzip and _is_compressible_type(content_type) and len(raw) >= _GZIP_MIN_BYTES:
            vary_encoding = True
            if self._accepts_gzip():
                gz = precompressed_gz
                if gz is None:
                    candidate = gzip.compress(raw, compresslevel=5)
                    if len(candidate) < len(raw):
                        gz = candidate
                if gz is not None:
                    body = gz
                    use_gzip = True

        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache_control)
            if etag:
                self.send_header("ETag", etag)
            if vary_encoding:
                self.send_header("Vary", "Accept-Encoding")
            if use_gzip:
                self.send_header("Content-Encoding", "gzip")
            self._write_security_headers()
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            if not getattr(self, "_head_only", False) and body:
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _send_json(
        self,
        payload: Any,
        status: int = 200,
        extra_headers: Optional[Dict[str, str]] = None,
        *,
        cache_etag: bool = False,
        cache_control: Optional[str] = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        cc = cache_control
        etag: Optional[str] = None

        use_etag = (
            cache_etag
            and status == 200
            and not (isinstance(payload, dict) and payload.get("tmdb_configured") is False)
        )
        if use_etag:
            etag = f'W/"{hashlib.blake2b(body, digest_size=12).hexdigest()}"'
            cc = cc or "no-cache"
            if self._etag_matches(etag):
                return self._send_not_modified(etag, cc)
        else:
            cc = cc or "no-store"

        self._send_bytes(
            body,
            content_type="application/json; charset=utf-8",
            status=status,
            cache_control=cc,
            etag=etag,
            extra_headers=extra_headers,
        )

    def _read_json(self, max_bytes: int = 65536) -> Dict[str, Any]:
        raw_len = (self.headers.get("Content-Length") or "").strip()
        if not raw_len:
            return {}
        try:
            length = int(raw_len)
        except ValueError:
            raise ValueError("invalid_content_length")
        if length <= 0:
            return {}
        if length > max_bytes:
            raise PayloadTooLargeError("payload_too_large")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("invalid_json") from exc
        if not isinstance(data, dict):
            raise ValueError("invalid_json_object")
        return data

    def _serve_static(self, req_path: str) -> None:
        if not DIST_DIR.is_dir():
            html = (
                "<!doctype html><html lang='es'><head><meta charset='utf-8'><title>Alden</title></head>"
                "<body style='background:#0f0e0d;color:#f4efe6;font-family:system-ui;padding:3rem'>"
                "<h1>Alden Backend activo</h1>"
                "<p>Compila el frontend con <code>npm install && npm run build</code> o arranca "
                "<code>npm run dev</code> en otra terminal.</p></body></html>"
            ).encode("utf-8")
            return self._send_bytes(
                html,
                content_type="text/html; charset=utf-8",
                cache_control="no-store",
            )

        dist_root = DIST_DIR.resolve()
        rel = unquote(req_path).lstrip("/")
        target = (dist_root / rel).resolve()
        try:
            target.relative_to(dist_root)
        except ValueError:
            return self._send_json({"ok": False, "error": "forbidden"}, status=403)

        if not rel:
            target = dist_root / "index.html"
        elif not target.is_file():
            if _looks_like_static_asset(rel):
                return self._send_json({"ok": False, "error": "not_found"}, status=404)
            target = dist_root / "index.html"

        if not target.is_file():
            return self._send_json({"ok": False, "error": "index_missing"}, status=404)

        try:
            st = target.stat()
        except OSError:
            return self._send_json({"ok": False, "error": "not_found"}, status=404)

        ctype, _ = mimetypes.guess_type(str(target))
        content_type = ctype or "application/octet-stream"
        if content_type.startswith("text/") or content_type in ("application/javascript", "application/json", "application/manifest+json"):
            content_type = f"{content_type}; charset=utf-8"

        posix_path = target.as_posix()
        if "/assets/" in posix_path:
            cache_control = "public, max-age=31536000, immutable"
        elif target.name == "index.html":
            cache_control = "no-cache"
        else:
            cache_control = "public, max-age=3600"

        etag = f'W/"{st.st_size:x}-{st.st_mtime_ns:x}"'
        if self._etag_matches(etag):
            return self._send_not_modified(etag, cache_control)

        raw, gz, etag = _read_static_cached(target, st, content_type)
        self._send_bytes(
            raw,
            content_type=content_type,
            cache_control=cache_control,
            etag=etag,
            precompressed_gz=gz,
        )

    # ── Enrutamiento ──────────────────────────────────────────────────
    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, If-None-Match")
        self._write_security_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self) -> None:
        self._head_only = True
        try:
            self.do_GET()
        finally:
            self._head_only = False

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = _parse_query(parsed.query)

        try:
            if path == "/api/hls":
                if getattr(self, "_head_only", False):
                    return self._send_bytes(
                        b"",
                        content_type="text/plain; charset=utf-8",
                        status=405,
                        allow_gzip=False,
                    )
                return hls_local.handle_hls(self, query)

            if path == "/api/health":
                return self._handle_health()

            if path == "/api/home":
                return self._send_json(tmdb.get_home(), cache_etag=True)

            if path == "/api/new-popular":
                return self._send_json(
                    tmdb.get_new_popular(page=_safe_int(query.get("page"), 1, 1, 20)),
                    cache_etag=True,
                )

            if path == "/api/clips":
                return self._send_json(
                    tmdb.get_clips(
                        page=_safe_int(query.get("page"), 1, 1, 20),
                        media=query.get("media", ""),
                    ),
                    cache_etag=True,
                )

            if path == "/api/genres":
                return self._send_json(
                    {"genres": tmdb.get_genres(query.get("media", "movie"))},
                    cache_etag=True,
                )

            if path == "/api/discover":
                return self._send_json(
                    tmdb.discover(
                        media=query.get("media", "movie"),
                        genre=query.get("genre", ""),
                        year=query.get("year", ""),
                        sort=query.get("sort", "popularity.desc"),
                        page=_safe_int(query.get("page"), 1, 1, 500),
                        anime=query.get("anime", "0") in ("1", "true", "yes"),
                        original_language=query.get("original_language", "").strip(),
                        origin_country=query.get("origin_country", "").strip(),
                        without_genres=query.get("without_genres", "").strip(),
                    ),
                    cache_etag=True,
                )

            if path == "/api/search":
                return self._send_json(
                    tmdb.search(query.get("q", ""), page=_safe_int(query.get("page"), 1, 1, 20))
                )

            m_title = re.fullmatch(r"/api/title/(movie|tv)/([0-9]+)", path)
            if m_title:
                media, tid = m_title.groups()
                detail = tmdb.get_title_details(media, tid)
                liked = bool(library.is_liked(media, tid)) if hasattr(library, "is_liked") else False
                detail["in_watchlist"] = bool(library.is_in_watchlist(media, tid))
                detail["in_likes"] = liked
                detail["liked"] = liked
                detail["progress"] = library.get_progress(media, tid)
                return self._send_json(detail)

            m_season = re.fullmatch(r"/api/tv/([0-9]+)/season/([0-9]+)", path)
            if m_season:
                tid, sn = m_season.groups()
                return self._send_json(tmdb.get_season_episodes(tid, int(sn)), cache_etag=True)

            if path == "/api/languages":
                return self._send_json({"languages": list(registry.AUDIO_LANGS)}, cache_etag=True)

            if path == "/api/providers":
                return self._handle_providers()

            if path == "/api/stream":
                return self._handle_stream(query)

            if path == "/api/subs":
                return self._handle_subs_search(query)

            if path == "/api/subs/download":
                return self._handle_subs_download(query)

            if path == "/api/tv/channels":
                refresh = query.get("refresh", "0") in ("1", "true")
                return self._send_json(tv.list_channels(force_refresh=refresh))

            if path == "/api/tv/resolve":
                return self._handle_tv_resolve(query)

            if path == "/api/library":
                return self._send_json(library.library_snapshot())

            if path == "/api/library/likes":
                likes = library.list_likes() if hasattr(library, "list_likes") else []
                return self._send_json({"likes": likes})

            if path == "/api/preferences":
                if hasattr(library, "get_preferences"):
                    return self._send_json(library.get_preferences())
                return self._send_json({"ok": False, "error": "preferences_not_supported"}, status=501)

            if path == "/api/profile":
                if hasattr(library, "get_profile"):
                    return self._send_json(library.get_profile())
                return self._send_json({"ok": False, "error": "profile_not_supported"}, status=501)

            if path.startswith("/api/"):
                return self._send_json({"ok": False, "error": "not_found"}, status=404)

            return self._serve_static(parsed.path)
        except RuntimeError as exc:
            if str(exc) == "missing_tmdb_api_key":
                return self._send_json(
                    {
                        "ok": False,
                        "tmdb_configured": False,
                        "error": "missing_tmdb_api_key",
                        "message": "Configura TMDB_API_KEY en tu archivo .env para consultar el catálogo.",
                    },
                    status=503,
                )
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )
        except ValueError as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    def _handle_write(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        try:
            body = self._read_json()

            if path == "/api/preferences":
                if hasattr(library, "save_preferences"):
                    return self._send_json(library.save_preferences(body))
                return self._send_json({"ok": False, "error": "preferences_not_supported"}, status=501)

            if path == "/api/profile":
                if hasattr(library, "save_profile"):
                    return self._send_json(library.save_profile(body))
                return self._send_json({"ok": False, "error": "profile_not_supported"}, status=501)

            if method != "POST":
                return self._send_json({"ok": False, "error": "not_found"}, status=404)

            if path == "/api/stream/prefetch":
                media = str(body.get("media") or "movie")
                tid = str(body.get("tmdb_id") or body.get("id") or "")
                lang = str(body.get("lang") or "es-MX")
                season = _safe_int(body.get("season"), 1, 0, 200)
                episode = _safe_int(body.get("episode"), 1, 1, 2000)
                if tid.isdigit():
                    prefetch_stream(media=media, tmdb_id=tid, lang=lang, season=season, episode=episode)
                return self._send_json({"ok": True})

            if path == "/api/library/watchlist":
                return self._send_json(library.toggle_watchlist(body))

            if path == "/api/library/likes":
                if hasattr(library, "toggle_like"):
                    return self._send_json(library.toggle_like(body))
                return self._send_json({"ok": False, "error": "likes_not_supported"}, status=501)

            if path == "/api/library/progress":
                return self._send_json(library.save_progress(body))

            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        except PayloadTooLargeError as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=413)
        except ValueError as exc:
            return self._send_json({"ok": False, "error": str(exc)}, status=400)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    def do_POST(self) -> None:
        self._handle_write("POST")

    def do_PUT(self) -> None:
        self._handle_write("PUT")

    def do_PATCH(self) -> None:
        self._handle_write("PATCH")

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query = _parse_query(parsed.query)
        try:
            if path == "/api/library/history":
                media = query.get("media", "").strip().lower()
                tmdb_id = query.get("tmdb_id", "").strip()
                if media and media not in ("movie", "tv"):
                    return self._send_json({"ok": False, "error": "invalid_media"}, status=400)
                if tmdb_id and not tmdb_id.isdigit():
                    return self._send_json({"ok": False, "error": "invalid_tmdb_id"}, status=400)
                if bool(media) != bool(tmdb_id):
                    return self._send_json({"ok": False, "error": "media_and_tmdb_id_required"}, status=400)
                library.clear_history(media, tmdb_id)
                return self._send_json({"ok": True})
            return self._send_json({"ok": False, "error": "not_found"}, status=404)
        except Exception as exc:
            traceback.print_exc()
            return self._send_json(
                {
                    "ok": False,
                    "error": "internal_error",
                    "message": f"{type(exc).__name__}: {exc}",
                },
                status=500,
            )

    # ── Handlers especializados ───────────────────────────────────────
    def _handle_health(self) -> None:
        chains = {code: list(registry.CHAINS.get(code) or []) for code in registry.CHAINS}
        all_providers = sorted({p for lst in chains.values() for p in lst})
        status = {
            "ok": True,
            **get_public_status(),
            "python": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
            "languages": list(registry.AUDIO_LANGS),
            "provider_count": len(all_providers),
            "preferences_supported": hasattr(library, "get_preferences"),
            "profile_supported": hasattr(library, "get_profile"),
        }
        self._send_json(status)

    def _handle_providers(self) -> None:
        chains = {k: list(v) for k, v in registry.CHAINS.items()}
        unique = sorted({p for lst in chains.values() for p in lst})
        self._send_json(
            {
                "ok": True,
                "count": len(unique),
                "providers": unique,
                "chains": chains,
                "languages": list(registry.AUDIO_LANGS),
                "skipped": list(getattr(registry, "SKIPPED", [])),
            },
            cache_etag=True,
        )

    def _handle_stream(self, query: Dict[str, str]) -> None:
        tid = (query.get("id") or query.get("tmdb_id") or "").strip()
        if not tid.isdigit():
            return self._send_json({"ok": False, "error": "invalid_tmdb_id"}, status=400)
        media = "tv" if (query.get("media") or "").lower() in ("tv", "serie", "series", "anime") else "movie"
        lang = (query.get("lang") or "es-MX").strip()
        season = _safe_int(query.get("season"), 1, 0, 200)
        episode = _safe_int(query.get("episode"), 1, 1, 2000)
        imdb_id = (query.get("imdb_id") or "").strip() or None
        skip_cache = query.get("fresh", "0") in ("1", "true")
        exclude_raw = (query.get("exclude") or "").strip()
        exclude = [x.strip() for x in exclude_raw.split(",") if x.strip()] if exclude_raw else None

        res = resolve_stream(
            media=media,
            tmdb_id=tid,
            lang=lang,
            season=season,
            episode=episode,
            imdb_id=imdb_id,
            skip_cache=skip_cache,
            exclude=exclude,
        )

        raw_streams: List[Dict[str, Any]] = res.get("streams") or []
        extra_headers: Dict[str, str] = {}
        playback_sources: List[Dict[str, Any]] = []

        if raw_streams:
            grant_sources = []
            for item in raw_streams:
                url = item.get("url") or ""
                ref = item.get("ref") or ""
                src_headers = item.get("headers")
                if src_headers:
                    grant_sources.append((url, ref, src_headers))
                else:
                    grant_sources.append((url, ref))

            origin = self._media_origin()
            ip = self._client_ip()
            secure = self._is_secure()
            req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
            if set_cookie:
                extra_headers["Set-Cookie"] = set_cookie

            grant = playback_access.issue(req_headers, "vod", ip=ip, origin=origin, sources=grant_sources)
            for idx, item in enumerate(raw_streams):
                proxied = playback_access.root_url(grant, idx) if grant else (item.get("proxy_url") or "")
                playback_sources.append(
                    {
                        "label": f"Servidor {idx + 1}" + (f" · {item['audio']}" if item.get("audio") else ""),
                        "url": proxied or item.get("url"),
                        "direct_url": item.get("url") if item.get("direct") else None,
                        "type": item.get("type") or "hls",
                        "direct": bool(item.get("direct")),
                        "audio": item.get("audio"),
                    }
                )

        response = {
            "ok": bool(playback_sources),
            "provider": res.get("provider"),
            "lang": res.get("lang") or lang,
            "requested_lang": res.get("requested_lang") or lang,
            "stream_type": res.get("stream_type"),
            "sources": playback_sources,
            "embeds": res.get("embeds") or [],
            "lang_fallback": bool(res.get("lang_fallback")),
            "sibling_es": bool(res.get("sibling_es")),
            "tried": res.get("tried") or [],
            "cached": bool(res.get("cached")),
            "error": res.get("error"),
            "message": res.get("message"),
        }
        self._send_json(response, extra_headers=extra_headers)

    def _handle_subs_search(self, query: Dict[str, str]) -> None:
        tid = (query.get("tmdb_id") or query.get("id") or "").strip() or None
        imdb_id = (query.get("imdb_id") or "").strip() or None
        media = query.get("media", "movie")
        season = _optional_int(query.get("season"), 0, 200)
        episode = _optional_int(query.get("episode"), 0, 2000)
        langs = query.get("langs", "es,en")
        res = subtitles.search_subs(
            tmdb_id=tid,
            imdb_id=imdb_id,
            media=media,
            season=season,
            episode=episode,
            languages=langs,
        )
        self._send_json(res)

    def _handle_subs_download(self, query: Dict[str, str]) -> None:
        fid = _safe_int(query.get("file_id"), 0, 0, 10**12)
        if not fid:
            return self._send_json({"ok": False, "error": "missing_file_id"}, status=400)
        res = subtitles.download_sub(fid)
        if not res.get("ok"):
            return self._send_json(res, status=400)
        vtt = (res.get("vtt") or "").encode("utf-8")
        self._send_bytes(
            vtt,
            content_type="text/vtt; charset=utf-8",
            cache_control="private, max-age=3600",
        )

    def _handle_tv_resolve(self, query: Dict[str, str]) -> None:
        source = query.get("source", "")
        cid = query.get("id", "")
        resolved = tv.resolve_channel(source, cid)
        if not resolved:
            return self._send_json({"ok": False, "error": "channel_unavailable"}, status=404)
        url, ref = resolved
        origin = self._media_origin()
        ip = self._client_ip()
        secure = self._is_secure()
        req_headers, set_cookie = _extract_media_cookie(dict(self.headers.items()), ip, origin, secure)
        extra_headers = {"Set-Cookie": set_cookie} if set_cookie else {}
        grant = playback_access.issue(req_headers, "live", ip=ip, origin=origin, sources=[(url, ref)])
        stream_url = playback_access.root_url(grant, 0) if grant else url
        self._send_json({"ok": True, "url": stream_url, "type": "hls"}, extra_headers=extra_headers)


def main() -> None:
    host = get_host()
    port = get_port()
    library.init_db()
    server = AldenHTTPServer((host, port), AldenHandler)

    def _request_shutdown(_signum: int, _frame: Any) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    try:
        signal.signal(signal.SIGTERM, _request_shutdown)
    except (AttributeError, ValueError):
        pass

    print(f"Alden escuchando en http://{host}:{port}", flush=True)
    if not get_public_status()["tmdb_configured"]:
        print("[aviso] TMDB_API_KEY no configurada en .env (añádela para cargar el catálogo).", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDeteniendo Alden...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

