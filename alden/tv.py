"""Agregador de canales de TV en vivo usando los proveedores MIT de streams/."""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse

from streams import pluto_tv, tvenvivo, tvplus_provider

logger = logging.getLogger(__name__)

MAX_CHANNELS = 400


def _extract_payload(snap: Any) -> Optional[Dict[str, Any]]:
    if isinstance(snap, dict):
        return snap
    if isinstance(snap, (tuple, list)) and len(snap) >= 2 and isinstance(snap[1], dict):
        return snap[1]
    return None


def _is_http_url(raw: Any) -> bool:
    if not isinstance(raw, str):
        return False
    value = raw.strip()
    if not value:
        return False
    try:
        parsed = urlparse(value)
    except ValueError:
        return False
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _is_allowed_pluto_url(raw: str) -> bool:
    try:
        parsed = urlparse(raw.strip())
    except ValueError:
        return False
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    if parsed.username or parsed.password:
        return False
    host = parsed.hostname.lower().rstrip(".")
    return host == "pluto.tv" or host.endswith(".pluto.tv")


def _iter_pluto_items(payload: Dict[str, Any]) -> List[Tuple[str, Dict[str, Any]]]:
    items: List[Tuple[str, Dict[str, Any]]] = []
    for cat in payload.get("categories") or payload.get("groups") or []:
        if not isinstance(cat, dict):
            continue
        cat_label = str(cat.get("label") or cat.get("name") or "General").strip() or "General"
        for ch in cat.get("channels") or []:
            if isinstance(ch, dict):
                items.append((cat_label, ch))
    for ch in payload.get("channels") or []:
        if isinstance(ch, dict):
            group = str(ch.get("group") or ch.get("category") or "General").strip() or "General"
            items.append((group, ch))
    return items


def list_channels(force_refresh: bool = False) -> Dict[str, Any]:
    """Devuelve canales públicos de Pluto TV, TVEnVivo y TV Plus."""
    channels: List[Dict[str, Any]] = []
    seen: Set[Tuple[str, str]] = set()
    errors: List[str] = []

    def add_channel(entry: Dict[str, Any]) -> None:
        key = (entry["source"], entry["id"])
        if not entry["id"] or key in seen:
            return
        seen.add(key)
        channels.append(entry)

    pluto_enabled = False
    try:
        pluto_enabled = bool(pluto_tv.enabled())
    except Exception as exc:
        logger.warning("Pluto TV enabled check failed: %s", exc)

    if pluto_enabled:
        try:
            pluto_tv.refresh_catalog()
            pluto_payload = _extract_payload(pluto_tv.catalog_snapshot())
            if pluto_payload:
                for cat_label, ch in _iter_pluto_items(pluto_payload):
                    cid = str(ch.get("id") or ch.get("slug") or "").strip()
                    if not cid:
                        continue
                    add_channel(
                        {
                            "id": cid,
                            "source": "pluto",
                            "name": str(ch.get("name") or "Canal").strip() or "Canal",
                            "logo": str(ch.get("logo") or "").strip(),
                            "group": cat_label,
                            "country": str(ch.get("country") or "").strip(),
                            "url": str(ch.get("url") or "").strip(),
                        }
                    )
        except Exception as exc:
            logger.warning("Pluto TV catalog failed: %s", exc)
            errors.append("pluto")

    try:
        tve_payload = _extract_payload(tvenvivo.catalog_snapshot())
        if force_refresh:
            refreshed = _extract_payload(tvenvivo.catalog())
            if refreshed and (refreshed.get("channels") or not tve_payload):
                tve_payload = refreshed
        for ch in (tve_payload or {}).get("channels") or []:
            if not isinstance(ch, dict):
                continue
            slug = str(ch.get("slug") or ch.get("id") or "").strip()
            if not slug:
                continue
            add_channel(
                {
                    "id": slug,
                    "source": "tvenvivo",
                    "name": str(ch.get("name") or slug).strip() or slug,
                    "logo": str(ch.get("logo") or "").strip(),
                    "group": str(ch.get("group") or "TV en vivo").strip() or "TV en vivo",
                    "country": str(ch.get("country") or "").strip(),
                }
            )
    except Exception as exc:
        logger.warning("TVEnVivo catalog failed: %s", exc)
        errors.append("tvenvivo")

    try:
        tvp_payload = _extract_payload(tvplus_provider.catalog_snapshot())
        if force_refresh:
            tvplus_provider.refresh_catalog()
            refreshed = _extract_payload(tvplus_provider.catalog_snapshot())
            if refreshed and (refreshed.get("channels") or not tvp_payload):
                tvp_payload = refreshed
        for ch in (tvp_payload or {}).get("channels") or []:
            if not isinstance(ch, dict):
                continue
            slug = str(ch.get("slug") or ch.get("id") or "").strip()
            if not slug:
                continue
            add_channel(
                {
                    "id": slug,
                    "source": "tvplus",
                    "name": str(ch.get("name") or slug).strip() or slug,
                    "logo": str(ch.get("logo") or "").strip(),
                    "group": str(ch.get("group") or "TV Plus").strip() or "TV Plus",
                    "country": str(ch.get("country") or "").strip(),
                }
            )
    except Exception as exc:
        logger.warning("TV Plus catalog failed: %s", exc)
        errors.append("tvplus")

    visible = channels[:MAX_CHANNELS]
    groups = sorted({c["group"] for c in visible if c.get("group")})
    source_counts: Dict[str, int] = {}
    for ch in visible:
        src = ch["source"]
        source_counts[src] = source_counts.get(src, 0) + 1

    result: Dict[str, Any] = {
        "ok": True,
        "count": len(visible),
        "total_count": len(channels),
        "truncated": len(channels) > MAX_CHANNELS,
        "groups": groups,
        "channels": visible,
        "sources": source_counts,
        "loading": len(visible) == 0 and pluto_enabled,
    }
    if errors:
        result["errors"] = errors
    return result


def resolve_channel(source: str, channel_id: str) -> Optional[Tuple[str, str]]:
    """Resuelve (url, referer) para reproducir un canal a través de /api/hls."""
    src = (source or "").strip().lower()
    cid = (channel_id or "").strip()
    if not cid:
        return None

    if src == "pluto":
        if cid.startswith(("http://", "https://")):
            if _is_allowed_pluto_url(cid):
                return cid, "https://pluto.tv/"
            return None
        try:
            payload = _extract_payload(pluto_tv.catalog_snapshot())
            if not payload and pluto_tv.enabled():
                pluto_tv.refresh_catalog()
                payload = _extract_payload(pluto_tv.catalog_snapshot())
            if payload:
                for _, ch in _iter_pluto_items(payload):
                    if cid in (
                        str(ch.get("id") or "").strip(),
                        str(ch.get("slug") or "").strip(),
                    ):
                        raw_url = str(ch.get("url") or "").strip()
                        if not raw_url:
                            continue
                        try:
                            stitched = pluto_tv.stitch_url(raw_url)
                        except Exception:
                            stitched = None
                        final_url = str(stitched or raw_url).strip()
                        if _is_http_url(final_url):
                            return final_url, "https://pluto.tv/"
        except Exception as exc:
            logger.warning("Pluto TV resolve failed for %s: %s", cid, exc)
        return None

    if src == "tvenvivo":
        try:
            res = tvenvivo.resolve(cid)
        except Exception as exc:
            logger.warning("TVEnVivo resolve failed for %s: %s", cid, exc)
            return None
        if isinstance(res, dict):
            url = str(res.get("url") or "").strip()
            if _is_http_url(url):
                return url, str(res.get("referer") or "https://tvenvivo.org/").strip()
        return None

    if src == "tvplus":
        try:
            res = tvplus_provider.resolve(cid)
        except Exception as exc:
            logger.warning("TV Plus resolve failed for %s: %s", cid, exc)
            return None
        if isinstance(res, dict):
            url = str(res.get("url") or "").strip()
            if _is_http_url(url):
                return url, str(res.get("referer") or "").strip()
        return None

    return None

