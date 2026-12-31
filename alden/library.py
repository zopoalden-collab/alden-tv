"""Persistencia local en SQLite para la biblioteca, perfil y ajustes de Alden."""
from __future__ import annotations

from contextlib import contextmanager
import json
import math
from pathlib import Path
import re
import sqlite3
import threading
import time
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple

from alden.config import ensure_data_dir, get_db_path

_LOCK = threading.Lock()
_INITIALIZED = False
_INIT_DB_PATH: Optional[str] = None

_ALLOWED_TABLES = frozenset({"watchlist", "likes"})
_PREF_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,47}$")
_HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
_MAX_PREF_KEYS = 50
_MAX_PREF_JSON_LEN = 2048

_DEFAULT_PREFERENCES: Dict[str, Any] = {
    "default_lang": "es-MX",
    "autoplay_next": True,
    "autoplay_countdown_sec": 8,
    "subtitle_lang": "es",
    "subtitles_enabled": False,
    "quality": "auto",
    "theme": "obsidian",
}

_DEFAULT_PROFILE: Dict[str, Any] = {
    "id": 1,
    "display_name": "Alden",
    "avatar_url": "",
    "avatar_color": "#e50914",
    "bio": "",
    "updated_at": 0,
}

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS watchlist (
    media TEXT NOT NULL,
    tmdb_id TEXT NOT NULL,
    title TEXT NOT NULL,
    poster_path TEXT DEFAULT '',
    backdrop_path TEXT DEFAULT '',
    year TEXT DEFAULT '',
    vote_average REAL DEFAULT 0,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (media, tmdb_id)
);

CREATE TABLE IF NOT EXISTS likes (
    media TEXT NOT NULL,
    tmdb_id TEXT NOT NULL,
    title TEXT NOT NULL,
    poster_path TEXT DEFAULT '',
    backdrop_path TEXT DEFAULT '',
    year TEXT DEFAULT '',
    vote_average REAL DEFAULT 0,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (media, tmdb_id)
);

CREATE TABLE IF NOT EXISTS watch_progress (
    media TEXT NOT NULL,
    tmdb_id TEXT NOT NULL,
    season INTEGER NOT NULL DEFAULT 0,
    episode INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    episode_title TEXT DEFAULT '',
    poster_path TEXT DEFAULT '',
    backdrop_path TEXT DEFAULT '',
    lang TEXT DEFAULT 'es-MX',
    position REAL NOT NULL DEFAULT 0,
    duration REAL NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (media, tmdb_id, season, episode)
);

CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    display_name TEXT NOT NULL DEFAULT 'Alden',
    avatar_url TEXT NOT NULL DEFAULT '',
    avatar_color TEXT NOT NULL DEFAULT '#e50914',
    bio TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_watchlist_added
    ON watchlist (added_at DESC);

CREATE INDEX IF NOT EXISTS idx_likes_added
    ON likes (added_at DESC);

CREATE INDEX IF NOT EXISTS idx_watch_progress_updated
    ON watch_progress (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_watch_progress_title
    ON watch_progress (media, tmdb_id, updated_at DESC);
"""


def _norm_media(value: Any) -> str:
    low = str(value or "").strip().lower()
    if low in ("tv", "serie", "series", "anime"):
        return "tv"
    return "movie"


def _norm_tmdb_id(value: Any) -> str:
    tid = str(value or "").strip()
    if not tid.isdigit():
        raise ValueError("invalid_tmdb_id")
    return tid


def _safe_int(val: Any, default: int = 0, lo: int = 0, hi: int = 999999) -> int:
    try:
        num = int(float(val))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, num))


def _safe_float(
    val: Any,
    default: float = 0.0,
    lo: float = 0.0,
    hi: Optional[float] = None,
) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(num):
        return default
    if num < lo:
        num = lo
    if hi is not None and num > hi:
        num = hi
    return num


def _to_bool(val: Any, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return bool(val)
    if isinstance(val, str):
        low = val.strip().lower()
        if low in ("1", "true", "yes", "on", "si", "sí"):
            return True
        if low in ("0", "false", "no", "off", ""):
            return False
    return default


def _sanitize_pref_value(key: str, val: Any) -> Any:
    if key == "default_lang":
        cleaned = str(val or "").strip()[:16]
        return cleaned or _DEFAULT_PREFERENCES["default_lang"]
    if key == "subtitle_lang":
        return str(val or "").strip()[:16]
    if key in ("autoplay_next", "subtitles_enabled"):
        return _to_bool(val, _DEFAULT_PREFERENCES[key])
    if key == "autoplay_countdown_sec":
        return _safe_int(val, default=_DEFAULT_PREFERENCES["autoplay_countdown_sec"], lo=3, hi=30)
    if key == "quality":
        cleaned = str(val or "").strip().lower()[:24]
        return cleaned or _DEFAULT_PREFERENCES["quality"]
    if key == "theme":
        cleaned = str(val or "").strip().lower()[:32]
        return cleaned or _DEFAULT_PREFERENCES["theme"]

    encoded = json.dumps(val, ensure_ascii=False)
    if len(encoded) > _MAX_PREF_JSON_LEN:
        raise ValueError(f"preference_value_too_large:{key}")
    return json.loads(encoded)


def _sanitize_avatar_url(val: Any) -> str:
    raw = str(val or "").strip()
    if not raw:
        return ""
    if len(raw) > 500:
        raise ValueError("invalid_avatar_url")
    if raw.startswith("/") and not raw.startswith("//"):
        return raw
    low = raw.lower()
    if low.startswith("https://") or low.startswith("http://"):
        return raw
    raise ValueError("invalid_avatar_url")


def _sanitize_avatar_color(val: Any) -> str:
    raw = str(val or "").strip()
    if not raw:
        return _DEFAULT_PROFILE["avatar_color"]
    if _HEX_COLOR_RE.fullmatch(raw):
        return raw.lower()
    raise ValueError("invalid_avatar_color")


def init_db() -> None:
    global _INITIALIZED, _INIT_DB_PATH
    db_path = Path(get_db_path()).resolve()
    db_key = str(db_path)
    if _INITIALIZED and _INIT_DB_PATH == db_key and db_path.is_file():
        return

    with _LOCK:
        db_path = Path(get_db_path()).resolve()
        db_key = str(db_path)
        if _INITIALIZED and _INIT_DB_PATH == db_key and db_path.is_file():
            return
        ensure_data_dir()
        conn = sqlite3.connect(db_key, timeout=10, check_same_thread=False)
        try:
            conn.execute("PRAGMA busy_timeout=10000")
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.executescript(_SCHEMA_SQL)
            conn.commit()
        finally:
            conn.close()
        _INIT_DB_PATH = db_key
        _INITIALIZED = True


@contextmanager
def _open_conn(*, write: bool = False) -> Iterator[sqlite3.Connection]:
    init_db()
    conn = sqlite3.connect(str(get_db_path()), timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=10000")
    conn.execute("PRAGMA synchronous=NORMAL")
    try:
        yield conn
        if write:
            conn.commit()
    except BaseException:
        if write:
            try:
                conn.rollback()
            except sqlite3.Error:
                pass
        raise
    finally:
        conn.close()


def _list_saved(conn: sqlite3.Connection, table: str, limit: int = 200) -> List[Dict[str, Any]]:
    if table not in _ALLOWED_TABLES:
        raise ValueError("invalid_table")
    safe_limit = _safe_int(limit, default=200, lo=1, hi=500)
    rows = conn.execute(
        f"""
        SELECT media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at
        FROM {table}
        ORDER BY added_at DESC
        LIMIT ?
        """,
        (safe_limit,),
    ).fetchall()
    return [dict(r) for r in rows]


def _is_saved(table: str, media: str, tmdb_id: str) -> bool:
    if table not in _ALLOWED_TABLES:
        raise ValueError("invalid_table")
    norm_media = _norm_media(media)
    tid = str(tmdb_id or "").strip()
    if not tid.isdigit():
        return False
    with _open_conn() as conn:
        row = conn.execute(
            f"SELECT 1 FROM {table} WHERE media = ? AND tmdb_id = ?",
            (norm_media, tid),
        ).fetchone()
    return row is not None


def _toggle_saved(table: str, item: Dict[str, Any], *, include_liked: bool = False) -> Dict[str, Any]:
    if table not in _ALLOWED_TABLES:
        raise ValueError("invalid_table")
    if not isinstance(item, dict):
        raise ValueError("invalid_payload")
    media = _norm_media(item.get("media"))
    tmdb_id = _norm_tmdb_id(item.get("tmdb_id") or item.get("id"))
    action = str(item.get("action") or "toggle").strip().lower()

    with _LOCK, _open_conn(write=True) as conn:
        exists = (
            conn.execute(
                f"SELECT 1 FROM {table} WHERE media = ? AND tmdb_id = ?",
                (media, tmdb_id),
            ).fetchone()
            is not None
        )
        if action == "remove" or (action == "toggle" and exists):
            conn.execute(f"DELETE FROM {table} WHERE media = ? AND tmdb_id = ?", (media, tmdb_id))
            out: Dict[str, Any] = {"saved": False, "media": media, "tmdb_id": tmdb_id}
            if include_liked:
                out["liked"] = False
            return out

        conn.execute(
            f"""
            INSERT INTO {table} (media, tmdb_id, title, poster_path, backdrop_path, year, vote_average, added_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(media, tmdb_id) DO UPDATE SET
                title = excluded.title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                year = excluded.year,
                vote_average = excluded.vote_average,
                added_at = excluded.added_at
            """,
            (
                media,
                tmdb_id,
                str(item.get("title") or "Sin título").strip()[:200] or "Sin título",
                str(item.get("poster_path") or "").strip()[:300],
                str(item.get("backdrop_path") or "").strip()[:300],
                str(item.get("year") or "").strip()[:12],
                _safe_float(item.get("vote_average"), default=0.0, lo=0.0, hi=10.0),
                int(time.time()),
            ),
        )
        out = {"saved": True, "media": media, "tmdb_id": tmdb_id}
        if include_liked:
            out["liked"] = True
        return out


def list_watchlist(limit: int = 200) -> List[Dict[str, Any]]:
    with _open_conn() as conn:
        return _list_saved(conn, "watchlist", limit=limit)


def is_in_watchlist(media: str, tmdb_id: str) -> bool:
    return _is_saved("watchlist", media, tmdb_id)


def toggle_watchlist(item: Dict[str, Any]) -> Dict[str, Any]:
    return _toggle_saved("watchlist", item, include_liked=False)


def list_likes(limit: int = 200) -> List[Dict[str, Any]]:
    with _open_conn() as conn:
        return _list_saved(conn, "likes", limit=limit)


def is_liked(media: str, tmdb_id: str) -> bool:
    return _is_saved("likes", media, tmdb_id)


def toggle_like(item: Dict[str, Any]) -> Dict[str, Any]:
    return _toggle_saved("likes", item, include_liked=True)


def save_progress(item: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(item, dict):
        raise ValueError("invalid_payload")
    media = _norm_media(item.get("media"))
    tmdb_id = _norm_tmdb_id(item.get("tmdb_id") or item.get("id"))
    season = _safe_int(item.get("season"), default=0, lo=0, hi=999) if media == "tv" else 0
    episode = _safe_int(item.get("episode"), default=0, lo=0, hi=9999) if media == "tv" else 0
    duration = _safe_float(item.get("duration"), default=0.0, lo=0.0, hi=864000.0)
    position = _safe_float(item.get("position"), default=0.0, lo=0.0, hi=864000.0)
    if duration > 0 and position > duration:
        position = duration

    now = int(time.time())
    if position <= 0.0 and duration <= 0.0:
        return {"ok": True, "skipped": True, "updated_at": now}

    with _LOCK, _open_conn(write=True) as conn:
        conn.execute(
            """
            INSERT INTO watch_progress
                (media, tmdb_id, season, episode, title, episode_title, poster_path, backdrop_path, lang, position, duration, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(media, tmdb_id, season, episode) DO UPDATE SET
                title = excluded.title,
                episode_title = excluded.episode_title,
                poster_path = excluded.poster_path,
                backdrop_path = excluded.backdrop_path,
                lang = excluded.lang,
                position = excluded.position,
                duration = excluded.duration,
                updated_at = excluded.updated_at
            """,
            (
                media,
                tmdb_id,
                season,
                episode,
                str(item.get("title") or "Sin título").strip()[:200] or "Sin título",
                str(item.get("episode_title") or "").strip()[:200],
                str(item.get("poster_path") or "").strip()[:300],
                str(item.get("backdrop_path") or "").strip()[:300],
                str(item.get("lang") or "es-MX").strip()[:16] or "es-MX",
                position,
                duration,
                now,
            ),
        )
    return {"ok": True, "updated_at": now}


def get_progress(
    media: str,
    tmdb_id: str,
    season: Optional[int] = None,
    episode: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    norm_media = _norm_media(media)
    tid = str(tmdb_id or "").strip()
    if not tid.isdigit():
        return None

    with _open_conn() as conn:
        if norm_media == "tv" and (
            season is None or (int(season) == 0 and int(episode or 0) == 0)
        ):
            row = conn.execute(
                """
                SELECT media, tmdb_id, season, episode, title, episode_title,
                       poster_path, backdrop_path, lang, position, duration, updated_at
                FROM watch_progress
                WHERE media = ? AND tmdb_id = ?
                ORDER BY updated_at DESC, season DESC, episode DESC
                LIMIT 1
                """,
                (norm_media, tid),
            ).fetchone()
        else:
            sn = _safe_int(season, default=0, lo=0, hi=999) if norm_media == "tv" else 0
            ep = _safe_int(episode, default=0, lo=0, hi=9999) if norm_media == "tv" else 0
            row = conn.execute(
                """
                SELECT media, tmdb_id, season, episode, title, episode_title,
                       poster_path, backdrop_path, lang, position, duration, updated_at
                FROM watch_progress
                WHERE media = ? AND tmdb_id = ? AND season = ? AND episode = ?
                """,
                (norm_media, tid, sn, ep),
            ).fetchone()
    return dict(row) if row else None


def _list_history_conn(
    conn: sqlite3.Connection,
    limit: int = 60,
    dedupe: bool = True,
) -> List[Dict[str, Any]]:
    safe_limit = _safe_int(limit, default=60, lo=1, hi=200)
    if not dedupe:
        rows = conn.execute(
            """
            SELECT media, tmdb_id, season, episode, title, episode_title,
                   poster_path, backdrop_path, lang, position, duration, updated_at
            FROM watch_progress
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (safe_limit,),
        ).fetchall()
        return [dict(r) for r in rows]

    try:
        rows = conn.execute(
            """
            SELECT media, tmdb_id, season, episode, title, episode_title,
                   poster_path, backdrop_path, lang, position, duration, updated_at
            FROM (
                SELECT media, tmdb_id, season, episode, title, episode_title,
                       poster_path, backdrop_path, lang, position, duration, updated_at,
                       ROW_NUMBER() OVER (
                           PARTITION BY media, tmdb_id
                           ORDER BY updated_at DESC, season DESC, episode DESC
                       ) AS rn
                FROM watch_progress
            )
            WHERE rn = 1
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (safe_limit,),
        ).fetchall()
        return [dict(r) for r in rows]
    except sqlite3.OperationalError:
        out: List[Dict[str, Any]] = []
        seen: Set[Tuple[str, str]] = set()
        cursor = conn.execute(
            """
            SELECT media, tmdb_id, season, episode, title, episode_title,
                   poster_path, backdrop_path, lang, position, duration, updated_at
            FROM watch_progress
            ORDER BY updated_at DESC, season DESC, episode DESC
            """
        )
        for row in cursor:
            key = (row["media"], row["tmdb_id"])
            if key in seen:
                continue
            seen.add(key)
            out.append(dict(row))
            if len(out) >= safe_limit:
                break
        return out


def list_history(limit: int = 60, *, dedupe: bool = True) -> List[Dict[str, Any]]:
    with _open_conn() as conn:
        return _list_history_conn(conn, limit=limit, dedupe=dedupe)


def clear_history(media: str = "", tmdb_id: str = "") -> None:
    media_clean = str(media or "").strip()
    tid_clean = str(tmdb_id or "").strip()
    if bool(media_clean) != bool(tid_clean):
        raise ValueError("media_and_tmdb_id_required")

    with _LOCK, _open_conn(write=True) as conn:
        if media_clean and tid_clean:
            conn.execute(
                "DELETE FROM watch_progress WHERE media = ? AND tmdb_id = ?",
                (_norm_media(media_clean), _norm_tmdb_id(tid_clean)),
            )
        else:
            conn.execute("DELETE FROM watch_progress")


def _read_preferences_conn(conn: sqlite3.Connection) -> Tuple[Dict[str, Any], int]:
    merged = dict(_DEFAULT_PREFERENCES)
    latest_ts = 0
    rows = conn.execute("SELECT key, value_json, updated_at FROM preferences").fetchall()
    for row in rows:
        key = row["key"]
        try:
            val = json.loads(row["value_json"])
        except (TypeError, json.JSONDecodeError):
            continue
        merged[key] = val
        ts = int(row["updated_at"] or 0)
        if ts > latest_ts:
            latest_ts = ts
    return merged, latest_ts


def get_preferences() -> Dict[str, Any]:
    with _open_conn() as conn:
        prefs, updated_at = _read_preferences_conn(conn)
    return {"ok": True, "preferences": prefs, "updated_at": updated_at}


def save_preferences(payload: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("invalid_payload")
    raw_updates = payload.get("preferences") if isinstance(payload.get("preferences"), dict) else payload
    now = int(time.time())

    with _LOCK, _open_conn(write=True) as conn:
        existing_rows = conn.execute("SELECT key FROM preferences").fetchall()
        existing_keys = {r["key"] for r in existing_rows}

        to_upsert: List[Tuple[str, str, int]] = []
        for raw_key, raw_val in raw_updates.items():
            key = str(raw_key or "").strip()
            if key in ("ok", "updated_at", "preferences"):
                continue
            if not _PREF_KEY_RE.fullmatch(key):
                raise ValueError(f"invalid_preference_key:{key}")
            sanitized = _sanitize_pref_value(key, raw_val)
            encoded = json.dumps(sanitized, ensure_ascii=False)
            if len(encoded) > _MAX_PREF_JSON_LEN:
                raise ValueError(f"preference_value_too_large:{key}")
            to_upsert.append((key, encoded, now))
            existing_keys.add(key)

        if len(existing_keys) > _MAX_PREF_KEYS:
            raise ValueError("too_many_preferences")

        if to_upsert:
            conn.executemany(
                """
                INSERT INTO preferences (key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value_json = excluded.value_json,
                    updated_at = excluded.updated_at
                """,
                to_upsert,
            )

        prefs, updated_at = _read_preferences_conn(conn)
    return {"ok": True, "preferences": prefs, "updated_at": updated_at}


def _read_profile_conn(conn: sqlite3.Connection) -> Dict[str, Any]:
    row = conn.execute(
        """
        SELECT id, display_name, avatar_url, avatar_color, bio, updated_at
        FROM profile
        WHERE id = 1
        """
    ).fetchone()
    if not row:
        return dict(_DEFAULT_PROFILE)
    return {
        "id": 1,
        "display_name": str(row["display_name"] or _DEFAULT_PROFILE["display_name"]),
        "avatar_url": str(row["avatar_url"] or ""),
        "avatar_color": str(row["avatar_color"] or _DEFAULT_PROFILE["avatar_color"]),
        "bio": str(row["bio"] or ""),
        "updated_at": int(row["updated_at"] or 0),
    }


def get_profile() -> Dict[str, Any]:
    with _open_conn() as conn:
        prof = _read_profile_conn(conn)
    return {"ok": True, "profile": prof}


def save_profile(payload: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("invalid_payload")
    raw = payload.get("profile") if isinstance(payload.get("profile"), dict) else payload
    now = int(time.time())

    with _LOCK, _open_conn(write=True) as conn:
        current = _read_profile_conn(conn)
        display_name = (
            (str(raw.get("display_name") or "").strip()[:60] or _DEFAULT_PROFILE["display_name"])
            if "display_name" in raw
            else current["display_name"]
        )
        avatar_url = (
            _sanitize_avatar_url(raw.get("avatar_url"))
            if "avatar_url" in raw
            else current["avatar_url"]
        )
        avatar_color = (
            _sanitize_avatar_color(raw.get("avatar_color"))
            if "avatar_color" in raw
            else current["avatar_color"]
        )
        bio = (
            str(raw.get("bio") or "").strip()[:240]
            if "bio" in raw
            else current["bio"]
        )

        conn.execute(
            """
            INSERT INTO profile (id, display_name, avatar_url, avatar_color, bio, updated_at)
            VALUES (1, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                avatar_url = excluded.avatar_url,
                avatar_color = excluded.avatar_color,
                bio = excluded.bio,
                updated_at = excluded.updated_at
            """,
            (display_name, avatar_url, avatar_color, bio, now),
        )
        prof = _read_profile_conn(conn)
    return {"ok": True, "profile": prof}


def library_snapshot() -> Dict[str, Any]:
    with _open_conn() as conn:
        return {
            "watchlist": _list_saved(conn, "watchlist", limit=200),
            "likes": _list_saved(conn, "likes", limit=200),
            "history": _list_history_conn(conn, limit=60, dedupe=True),
        }

