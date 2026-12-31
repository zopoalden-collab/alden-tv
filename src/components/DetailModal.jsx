import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Heart,
  Play,
  Plus,
  RotateCcw,
  Send,
  SkipForward,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { focusElement, isTvMode, pushBackHandler } from '../lib/tvNav.js';
import PosterCard from './PosterCard.jsx';

const PROGRESS_NEXT_THRESHOLD = 0.92;

function formatRuntime(mins) {
  const m = Number(mins || 0);
  if (m <= 0) return '';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

function getOrderedSeasons(seasons = []) {
  if (!Array.isArray(seasons)) return [];
  return [...seasons].sort((a, b) => {
    const sa = Number(a?.season_number ?? 0);
    const sb = Number(b?.season_number ?? 0);
    const aSpecial = sa < 1 ? 1 : 0;
    const bSpecial = sb < 1 ? 1 : 0;
    if (aSpecial !== bSpecial) return aSpecial - bSpecial;
    return sa - sb;
  });
}

function formatSeasonLabel(s) {
  const num = Number(s?.season_number ?? 0);
  if (num === 0) {
    const rawName = String(s?.name || '').trim();
    if (!rawName || /^specials$/i.test(rawName)) {
      return 'Especiales / OVAs';
    }
    return rawName;
  }
  return s?.name || `Temporada ${num}`;
}

function formatEpisodeCode(seasonNum, episodeNum) {
  const sn = Number(seasonNum ?? 1);
  const ep = Number(episodeNum ?? 1);
  if (sn === 0) return `ESP E${ep}`;
  return `T${sn}:E${ep}`;
}

function buildEpisodeTitle(seasonNum, ep) {
  const epNum = Number(ep?.episode_number ?? 1);
  const code = formatEpisodeCode(seasonNum, epNum);
  const name = String(ep?.name || '').trim();
  return name ? `${code} · ${name}` : code;
}

function findNextSeason(seasons, currentSeason) {
  const cur = Number(currentSeason ?? 1);
  if (cur < 1 || !Array.isArray(seasons)) return null;
  const candidates = seasons
    .filter((s) => Number(s?.season_number ?? 0) > cur && Number(s?.episode_count ?? 1) > 0)
    .sort((a, b) => Number(a.season_number) - Number(b.season_number));
  return candidates[0] || null;
}

function buildShareUrl(detail) {
  try {
    const origin = window.location.origin;
    if (origin && origin !== 'null' && /^https?:\/\//i.test(origin)) {
      const url = new URL('/', origin);
      url.searchParams.set('media', detail.media);
      url.searchParams.set('id', String(detail.id));
      return url.toString();
    }
  } catch {
    /* noop */
  }
  return `https://www.themoviedb.org/${detail.media}/${detail.id}`;
}

function copyTextFallback(text) {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function DetailModal({
  target,
  languages,
  defaultLang,
  onClose,
  onPlay,
  onSelectTitle,
  onWatchlistChange,
  onLikesChange,
}) {
  const playBtnRef = useRef(null);
  const tabsRef = useRef(null);
  const modalRef = useRef(null);
  const mountedRef = useRef(true);
  const activeDetailIdRef = useRef(null);
  const seasonCacheRef = useRef({});
  const inFlightSeasonsRef = useRef(new Set());

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lang, setLang] = useState(defaultLang || 'es-MX');
  const [season, setSeason] = useState(1);
  const [episodes, setEpisodes] = useState([]);
  const [seasonCache, setSeasonCache] = useState({});
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [activeTab, setActiveTab] = useState('similar');
  const [playingTrailer, setPlayingTrailer] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const ensureSeasonLoaded = useCallback(async (tvId, seasonNum) => {
    const key = `${tvId}:${seasonNum}`;
    if (Object.prototype.hasOwnProperty.call(seasonCacheRef.current, key)) {
      return seasonCacheRef.current[key];
    }
    if (inFlightSeasonsRef.current.has(key)) {
      return null;
    }
    inFlightSeasonsRef.current.add(key);
    try {
      const data = await api.season(tvId, seasonNum);
      const list = Array.isArray(data?.episodes) ? data.episodes : [];
      if (mountedRef.current && activeDetailIdRef.current === tvId) {
        seasonCacheRef.current[key] = list;
        setSeasonCache((prev) => (prev[key] === list ? prev : { ...prev, [key]: list }));
      }
      return list;
    } catch {
      if (mountedRef.current && activeDetailIdRef.current === tvId) {
        seasonCacheRef.current[key] = [];
        setSeasonCache((prev) => (prev[key] ? prev : { ...prev, [key]: [] }));
      }
      return [];
    } finally {
      inFlightSeasonsRef.current.delete(key);
    }
  }, []);

  useEffect(() => {
    const prevFocus = document.activeElement;
    return () => {
      if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
        try {
          prevFocus.focus({ preventScroll: true });
        } catch {
          /* noop */
        }
      }
    };
  }, []);

  useEffect(() => {
    const unregister = pushBackHandler(() => {
      if (document.querySelector('.nf-player')) {
        return false;
      }
      if (playingTrailer) {
        setPlayingTrailer(false);
        setTimeout(() => {
          if (playBtnRef.current) focusElement(playBtnRef.current, { scroll: false });
        }, 40);
        return true;
      }
      onClose();
      return true;
    });
    return unregister;
  }, [onClose, playingTrailer]);

  useEffect(() => {
    if (!loading && detail && (isTvMode() || document.documentElement.classList.contains('dpad-active'))) {
      setTimeout(() => {
        playBtnRef.current?.focus({ preventScroll: false });
      }, 40);
    }
  }, [loading, detail]);

  useEffect(() => {
    setLang(defaultLang || 'es-MX');
  }, [defaultLang]);

  useEffect(() => {
    let alive = true;
    activeDetailIdRef.current = null;
    seasonCacheRef.current = {};
    inFlightSeasonsRef.current = new Set();

    setLoading(true);
    setError('');
    setDetail(null);
    setEpisodes([]);
    setSeasonCache({});
    setPlayingTrailer(false);
    setCopied(false);

    if (modalRef.current) {
      modalRef.current.scrollTop = 0;
    }

    api
      .title(target.media, target.tmdb_id || target.id)
      .then((data) => {
        if (!alive) return;
        activeDetailIdRef.current = data.id;
        setDetail(data);
        if (data.media === 'tv' && data.seasons?.length) {
          const ordered = getOrderedSeasons(data.seasons);
          const hasSavedSeason =
            data.progress?.season !== undefined && data.progress?.season !== null;
          const savedSeason = hasSavedSeason ? Number(data.progress.season) : null;
          const hasSaved =
            savedSeason !== null &&
            ordered.some((s) => Number(s.season_number) === savedSeason);
          setSeason(hasSaved ? savedSeason : ordered[0].season_number ?? 1);
          setActiveTab('episodes');
        } else if (data.recommendations?.length) {
          setActiveTab('similar');
        } else if (data.trailer_key) {
          setActiveTab('trailers');
        } else {
          setActiveTab('cast');
        }
      })
      .catch((err) => {
        if (alive) setError(err.message || 'No se pudo cargar la ficha.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [target.media, target.tmdb_id, target.id]);

  useEffect(() => {
    if (!detail || detail.media !== 'tv') return;
    const key = `${detail.id}:${season}`;
    if (Object.prototype.hasOwnProperty.call(seasonCacheRef.current, key)) {
      setEpisodes(seasonCacheRef.current[key]);
      setLoadingSeason(false);
      return;
    }

    let alive = true;
    setLoadingSeason(true);
    ensureSeasonLoaded(detail.id, season).then((list) => {
      if (!alive || activeDetailIdRef.current !== detail.id) return;
      if (Array.isArray(list)) {
        setEpisodes(list);
      } else if (Object.prototype.hasOwnProperty.call(seasonCacheRef.current, key)) {
        setEpisodes(seasonCacheRef.current[key]);
      }
      setLoadingSeason(false);
    });
    return () => {
      alive = false;
    };
  }, [detail, ensureSeasonLoaded, season]);

  const orderedSeasons = useMemo(
    () => getOrderedSeasons(detail?.seasons || []),
    [detail?.seasons]
  );

  const hasProgress = Boolean(detail?.progress && Number(detail.progress.duration || 0) > 0);
  const progressPos = hasProgress ? Number(detail.progress.position || 0) : 0;
  const progressDur = hasProgress ? Number(detail.progress.duration || 0) : 0;
  const progressRatio = progressDur > 0 ? progressPos / progressDur : 0;
  const isCompleted = hasProgress && progressRatio >= PROGRESS_NEXT_THRESHOLD;
  const hasSavedSeasonVal =
    detail?.progress?.season !== undefined && detail?.progress?.season !== null;
  const progressSeason = hasSavedSeasonVal ? Number(detail.progress.season) : null;
  const progressEpisode = Number(detail?.progress?.episode || 0);

  useEffect(() => {
    if (!detail || detail.media !== 'tv' || !isCompleted || progressSeason === null) return;
    const curKey = `${detail.id}:${progressSeason}`;
    if (!Object.prototype.hasOwnProperty.call(seasonCacheRef.current, curKey)) {
      ensureSeasonLoaded(detail.id, progressSeason);
      return;
    }
    const eps = seasonCacheRef.current[curKey] || [];
    const hasLaterInSeason = eps.some((ep) => Number(ep.episode_number || 0) > progressEpisode);
    if (!hasLaterInSeason) {
      const nextSeasonMeta = findNextSeason(detail.seasons, progressSeason);
      if (nextSeasonMeta) {
        ensureSeasonLoaded(detail.id, nextSeasonMeta.season_number);
      }
    }
  }, [detail, ensureSeasonLoaded, isCompleted, progressEpisode, progressSeason, seasonCache]);

  const smartNextEpisode = useMemo(() => {
    if (!detail || detail.media !== 'tv' || !isCompleted || progressSeason === null || progressEpisode <= 0) {
      return null;
    }
    const curKey = `${detail.id}:${progressSeason}`;
    const curEps = seasonCache[curKey];

    if (Array.isArray(curEps) && curEps.length > 0) {
      const sorted = [...curEps].sort(
        (a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0)
      );
      const nextInSeason = sorted.find(
        (ep) => Number(ep.episode_number || 0) > progressEpisode
      );
      if (nextInSeason) {
        return {
          season: progressSeason,
          episode: Number(nextInSeason.episode_number),
          name: nextInSeason.name || '',
          episode_title: buildEpisodeTitle(progressSeason, nextInSeason),
          still_path: nextInSeason.still_path || '',
          episodes: sorted,
        };
      }

      const nextSeasonMeta = findNextSeason(detail.seasons, progressSeason);
      if (nextSeasonMeta) {
        const ns = Number(nextSeasonMeta.season_number);
        const nextEps = seasonCache[`${detail.id}:${ns}`];
        const firstEp =
          Array.isArray(nextEps) && nextEps.length > 0
            ? [...nextEps].sort((a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0))[0]
            : null;
        return {
          season: ns,
          episode: Number(firstEp?.episode_number || 1),
          name: firstEp?.name || '',
          episode_title: firstEp
            ? buildEpisodeTitle(ns, firstEp)
            : formatEpisodeCode(ns, 1),
          still_path: firstEp?.still_path || '',
          episodes: Array.isArray(nextEps) ? nextEps : [],
        };
      }
      return null;
    }

    const curSeasonMeta = (detail.seasons || []).find(
      (s) => Number(s.season_number) === progressSeason
    );
    if (curSeasonMeta && progressEpisode < Number(curSeasonMeta.episode_count || 0)) {
      const nextNum = progressEpisode + 1;
      return {
        season: progressSeason,
        episode: nextNum,
        name: '',
        episode_title: formatEpisodeCode(progressSeason, nextNum),
        still_path: '',
        episodes: [],
      };
    }

    const nextSeasonMeta = findNextSeason(detail.seasons, progressSeason);
    if (nextSeasonMeta) {
      const ns = Number(nextSeasonMeta.season_number);
      return {
        season: ns,
        episode: 1,
        name: '',
        episode_title: formatEpisodeCode(ns, 1),
        still_path: '',
        episodes: [],
      };
    }

    return null;
  }, [detail, isCompleted, progressEpisode, progressSeason, seasonCache]);

  const buildPlayPayload = ({ seasonNum, epNum, epObj = null, seasonEps = [], startAt = 0 }) => {
    const base = {
      media: detail.media,
      tmdb_id: detail.id,
      imdb_id: detail.imdb_id || '',
      title: detail.title,
      poster_path: detail.poster_path,
      backdrop_path: detail.backdrop_path,
      lang,
      startAt: Number(startAt || 0),
    };

    if (detail.media !== 'tv') {
      return {
        ...base,
        episode_title: '',
        season: 1,
        episode: 1,
      };
    }

    const sn = Number(seasonNum ?? 1);
    const num = Number(epNum ?? 1);
    const sorted = [...(Array.isArray(seasonEps) ? seasonEps : [])].sort(
      (a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0)
    );
    const currentEpObj =
      epObj || sorted.find((e) => Number(e.episode_number) === num) || null;
    const epTitle = currentEpObj
      ? buildEpisodeTitle(sn, currentEpObj)
      : formatEpisodeCode(sn, num);

    const nextInSeason = sorted.find(
      (e) => Number(e.episode_number || 0) > num
    );

    let nextEpisode = null;
    let nextSeasonFirstEpisode = null;

    if (nextInSeason) {
      nextEpisode = {
        season: sn,
        episode: Number(nextInSeason.episode_number),
        name: nextInSeason.name || '',
        episode_title: buildEpisodeTitle(sn, nextInSeason),
        still_path: nextInSeason.still_path || '',
      };
    } else {
      const nextSeasonMeta = findNextSeason(detail.seasons, sn);
      if (nextSeasonMeta) {
        const ns = Number(nextSeasonMeta.season_number);
        const cachedNext = seasonCacheRef.current[`${detail.id}:${ns}`];
        const firstNext =
          Array.isArray(cachedNext) && cachedNext.length > 0
            ? [...cachedNext].sort(
                (a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0)
              )[0]
            : null;
        nextSeasonFirstEpisode = {
          season: ns,
          episode: Number(firstNext?.episode_number || 1),
          name: firstNext?.name || '',
          episode_title: firstNext
            ? buildEpisodeTitle(ns, firstNext)
            : formatEpisodeCode(ns, 1),
          still_path: firstNext?.still_path || '',
          episodes: Array.isArray(cachedNext) ? cachedNext : [],
        };
      }
    }

    return {
      ...base,
      season: sn,
      episode: num,
      episode_title: epTitle,
      episodes: sorted,
      nextEpisode,
      nextSeasonFirstEpisode,
    };
  };
  const buildLibraryPayload = () => ({
    media: detail.media,
    tmdb_id: detail.id,
    title: detail.title,
    poster_path: detail.poster_path,
    backdrop_path: detail.backdrop_path,
    year: detail.year,
    vote_average: detail.vote_average,
  });

  const handleToggleWatchlist = async () => {
    if (!detail) return;
    const targetId = detail.id;
    try {
      const res = await api.toggleWatchlist(buildLibraryPayload());
      setDetail((prev) =>
        prev && prev.id === targetId ? { ...prev, in_watchlist: Boolean(res?.saved) } : prev
      );
      onWatchlistChange?.();
    } catch {
      /* noop */
    }
  };

  const handleToggleLike = async () => {
    if (!detail || typeof api.toggleLike !== 'function') return;
    const targetId = detail.id;
    try {
      const res = await api.toggleLike(buildLibraryPayload());
      const liked = Boolean(res?.saved ?? res?.liked);
      setDetail((prev) =>
        prev && prev.id === targetId ? { ...prev, in_likes: liked } : prev
      );
      if (onLikesChange) {
        onLikesChange();
      } else {
        onWatchlistChange?.();
      }
    } catch {
      /* noop */
    }
  };

  const handlePlayMain = () => {
    if (!detail) return;
    if (detail.media !== 'tv') {
      onPlay(
        buildPlayPayload({
          startAt: isCompleted ? 0 : progressPos,
        })
      );
      return;
    }

    if (smartNextEpisode) {
      const eps =
        smartNextEpisode.episodes?.length > 0
          ? smartNextEpisode.episodes
          : seasonCacheRef.current[`${detail.id}:${smartNextEpisode.season}`] || [];
      onPlay(
        buildPlayPayload({
          seasonNum: smartNextEpisode.season,
          epNum: smartNextEpisode.episode,
          epObj: {
            episode_number: smartNextEpisode.episode,
            name: smartNextEpisode.name,
            still_path: smartNextEpisode.still_path,
          },
          seasonEps: eps,
          startAt: 0,
        })
      );
      return;
    }

    const fallbackSeason = orderedSeasons[0]?.season_number ?? season ?? 1;
    const sn = hasSavedSeasonVal ? progressSeason : fallbackSeason;
    const ep = progressEpisode > 0 ? progressEpisode : 1;
    const cachedEps =
      seasonCacheRef.current[`${detail.id}:${sn}`] || (sn === season ? episodes : []);
    const startAt = isCompleted ? 0 : progressPos;

    onPlay(
      buildPlayPayload({
        seasonNum: sn,
        epNum: ep,
        seasonEps: cachedEps,
        startAt,
      })
    );
  };

  const handleBannerPlay = () => {
    if (!detail) return;
    if (detail.trailer_key) {
      setPlayingTrailer(true);
    } else {
      handlePlayMain();
    }
  };

  const handleOpenTrailer = () => {
    if (!detail?.trailer_key) return;
    setPlayingTrailer(true);
    if (modalRef.current) {
      modalRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleShare = async () => {
    if (!detail) return;
    const shareText = `${detail.title}${detail.year ? ` (${detail.year})` : ''}`;
    const shareUrl = buildShareUrl(detail);
    try {
      if (navigator.share) {
        await navigator.share({ title: detail.title, text: shareText, url: shareUrl });
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    const textToCopy = `${shareText} · ${shareUrl}`;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      ok = copyTextFallback(textToCopy);
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const jumpToCast = () => {
    setActiveTab('cast');
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const mediaLabel = detail?.is_anime ? 'Anime' : detail?.media === 'tv' ? 'Serie' : 'Película';
  const durationLabel =
    detail?.media === 'tv'
      ? detail.number_of_seasons > 0
        ? `${detail.number_of_seasons} ${detail.number_of_seasons === 1 ? 'temporada' : 'temporadas'}`
        : formatRuntime(detail.runtime)
      : formatRuntime(detail?.runtime);

  const castPreview = (detail?.cast || []).slice(0, 3).map((p) => p.name).filter(Boolean).join(', ');
  const hasMoreCast = (detail?.cast?.length || 0) > 3;

  const tabs = detail
    ? [
        ...(detail.media === 'tv' && orderedSeasons.length > 0
          ? [{ id: 'episodes', label: 'Episodios' }]
          : []),
        ...(detail.recommendations?.length > 0
          ? [{ id: 'similar', label: 'Más como esto' }]
          : []),
        ...(detail.trailer_key
          ? [{ id: 'trailers', label: 'Tráilers y más' }]
          : []),
        ...(detail.cast?.length > 0
          ? [{ id: 'cast', label: 'Reparto' }]
          : []),
      ]
    : [];

  let mainBtnLabel = 'Reproducir';
  let MainBtnIcon = Play;
  if (detail) {
    if (detail.media === 'tv') {
      if (smartNextEpisode) {
        mainBtnLabel = `Siguiente: ${formatEpisodeCode(
          smartNextEpisode.season,
          smartNextEpisode.episode
        )}`;
        MainBtnIcon = SkipForward;
      } else if (isCompleted && progressEpisode > 0) {
        mainBtnLabel = `Volver a ver ${formatEpisodeCode(
          progressSeason ?? season,
          progressEpisode
        )}`;
        MainBtnIcon = RotateCcw;
      } else if (progressPos > 30 && progressEpisode > 0) {
        mainBtnLabel = `Continuar ${formatEpisodeCode(
          progressSeason ?? season,
          progressEpisode
        )}`;
      }
    } else if (isCompleted) {
      mainBtnLabel = 'Volver a ver';
      MainBtnIcon = RotateCcw;
    } else if (progressPos > 30) {
      mainBtnLabel = 'Continuar viendo';
    }
  }

  return (
    <div className="modal-backdrop detail-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        ref={modalRef}
        className="modal-card detail-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="detail-floating-close">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Cerrar ficha"
          >
            <X size={18} />
          </button>
        </div>

        {loading && (
          <div style={{ padding: 96, display: 'flex', justifyContent: 'center' }}>
            <div className="spinner" />
          </div>
        )}

        {!loading && error && (
          <div style={{ padding: 64, textAlign: 'center', color: 'var(--ink-secondary)' }}>
            {error}
          </div>
        )}

        {!loading && detail && (
          <>
            <div className="detail-hero-media">
              {playingTrailer && detail.trailer_key ? (
                <>
                  <iframe
                    className="detail-trailer-iframe"
                    src={`https://www.youtube-nocookie.com/embed/${detail.trailer_key}?autoplay=1&rel=0&modestbranding=1`}
                    title={`Tráiler de ${detail.title}`}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                  />
                  <button
                    type="button"
                    className="detail-trailer-back"
                    onClick={() => setPlayingTrailer(false)}
                  >
                    Cerrar tráiler
                  </button>
                </>
              ) : (
                <>
                  {detail.backdrop_path || detail.poster_path ? (
                    <img
                      className="detail-hero-img"
                      src={detail.backdrop_path || detail.poster_path}
                      alt={detail.title}
                    />
                  ) : (
                    <div className="detail-hero-placeholder">{detail.title}</div>
                  )}
                  <div className="detail-hero-scrim" />
                  <button
                    type="button"
                    className="detail-hero-play"
                    onClick={handleBannerPlay}
                    aria-label={detail.trailer_key ? 'Ver tráiler' : `Reproducir ${detail.title}`}
                  >
                    <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                  </button>
                  {detail.trailer_key && (
                    <button
                      type="button"
                      className="detail-trailer-pill"
                      onClick={() => setPlayingTrailer(true)}
                    >
                      Tráiler
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="detail-body">
              <div className="detail-brand-kicker">
                <img src="/alden-mark.png" alt="" className="detail-kicker-mark" />
                <span>{mediaLabel}</span>
              </div>

              <h2 className="detail-title">{detail.title}</h2>

              <div className="detail-meta-row">
                {detail.year && <span>{detail.year}</span>}
                {detail.certification && <span className="detail-badge">{detail.certification}</span>}
                {durationLabel && <span>{durationLabel}</span>}
                <span className="detail-badge">HD</span>
                <span className="detail-badge">SUB</span>
                {detail.vote_average > 0 && (
                  <span className="detail-rating-text">★ {detail.vote_average.toFixed(1)}</span>
                )}
              </div>

              <div className="detail-primary-stack">
                <button
                  ref={playBtnRef}
                  type="button"
                  className="btn detail-btn-play"
                  onClick={handlePlayMain}
                >
                  <MainBtnIcon size={18} fill={MainBtnIcon === RotateCcw ? 'none' : 'currentColor'} />
                  {mainBtnLabel}
                </button>

                <label className="detail-audio-bar">
                  <Volume2 size={17} className="detail-audio-icon" />
                  <span className="detail-audio-label">Audio:</span>
                  <select
                    className="detail-audio-select"
                    value={lang}
                    onChange={(e) => setLang(e.target.value)}
                    aria-label="Idioma de audio"
                  >
                    {(languages || []).map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label_es || l.code}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} className="detail-audio-caret" />
                </label>
              </div>

              <p className="detail-overview">
                {detail.overview || 'Sin sinopsis disponible en español.'}
              </p>

              {(castPreview || detail.director) && (
                <div className="detail-credits">
                  {castPreview && (
                    <div className="detail-credit-line">
                      <span>Reparto: </span>
                      {castPreview}
                      {hasMoreCast && (
                        <>
                          {' '}
                          <button type="button" className="detail-cast-more" onClick={jumpToCast}>
                            … más
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {detail.director && (
                    <div className="detail-credit-line">
                      <span>{detail.media === 'tv' ? 'Creación: ' : 'Dirección: '}</span>
                      {detail.director}
                    </div>
                  )}
                </div>
              )}

              <div className="detail-actions-row">
                <button
                  type="button"
                  className={`detail-action-btn ${detail.in_watchlist ? 'active' : ''}`}
                  aria-pressed={Boolean(detail.in_watchlist)}
                  onClick={handleToggleWatchlist}
                >
                  {detail.in_watchlist ? <Check size={22} /> : <Plus size={22} />}
                  <span>Mi lista</span>
                </button>

                <button
                  type="button"
                  className={`detail-action-btn is-like ${detail.in_likes ? 'active' : ''}`}
                  aria-pressed={Boolean(detail.in_likes)}
                  onClick={handleToggleLike}
                >
                  <Heart size={22} fill={detail.in_likes ? 'currentColor' : 'none'} />
                  <span>Me gusta</span>
                </button>

                {detail.trailer_key && (
                  <button
                    type="button"
                    className="detail-action-btn"
                    onClick={handleOpenTrailer}
                  >
                    <Youtube size={22} />
                    <span>Tráiler</span>
                  </button>
                )}

                <button type="button" className="detail-action-btn" onClick={handleShare}>
                  {copied ? <Check size={21} /> : <Send size={20} />}
                  <span>{copied ? 'Copiado' : 'Compartir'}</span>
                </button>
              </div>

              {tabs.length > 0 && (
                <div className="detail-tabs-wrap" ref={tabsRef}>
                  <div className="detail-tabs" role="tablist" aria-label="Información del título">
                    {tabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === t.id}
                        className={`detail-tab ${activeTab === t.id ? 'active' : ''}`}
                        onClick={() => setActiveTab(t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="detail-tab-panel">
                    {activeTab === 'episodes' && detail.media === 'tv' && (
                      <section>
                        <div className="detail-season-head">
                          <select
                            className="detail-season-select"
                            value={season}
                            onChange={(e) => setSeason(Number(e.target.value))}
                            aria-label="Seleccionar temporada"
                          >
                            {orderedSeasons.map((s) => (
                              <option key={s.season_number} value={s.season_number}>
                                {formatSeasonLabel(s)} ({s.episode_count} ep.)
                              </option>
                            ))}
                          </select>
                        </div>

                        {loadingSeason ? (
                          <div style={{ padding: 32, display: 'flex', justifyContent: 'center' }}>
                            <div className="spinner" />
                          </div>
                        ) : episodes.length === 0 ? (
                          <div className="empty-state">
                            No hay episodios disponibles para esta temporada.
                          </div>
                        ) : (
                          <div className="detail-episodes-list">
                            {episodes.map((ep) => {
                              const thumb = ep.still_path || detail.backdrop_path || detail.poster_path;
                              const isCurrent =
                                hasSavedSeasonVal &&
                                progressEpisode > 0 &&
                                progressSeason === Number(season) &&
                                progressEpisode === Number(ep.episode_number);
                              const epDone = isCurrent && isCompleted;
                              const pct =
                                isCurrent && progressDur > 0
                                  ? epDone
                                    ? 100
                                    : Math.min(
                                        100,
                                        Math.max(4, Math.round((progressPos / progressDur) * 100))
                                      )
                                  : 0;
                              const epMeta = [
                                season === 0 ? `ESP · E${ep.episode_number}` : `E${ep.episode_number}`,
                                season === 0 ? '' : `T${season}`,
                                ep.runtime > 0 ? formatRuntime(ep.runtime) : '',
                                epDone ? 'Visto' : '',
                              ]
                                .filter(Boolean)
                                .join(' · ');

                              return (
                                <button
                                  key={ep.episode_number}
                                  type="button"
                                  className={`detail-episode-row ${isCurrent ? 'is-current' : ''}`}
                                  onClick={() =>
                                    onPlay(
                                      buildPlayPayload({
                                        seasonNum: season,
                                        epNum: ep.episode_number,
                                        epObj: ep,
                                        seasonEps: episodes,
                                        startAt: isCurrent && !epDone && progressPos > 30 ? progressPos : 0,
                                      })
                                    )
                                  }
                                >
                                  <div className="detail-ep-thumb">
                                    {thumb ? (
                                      <img
                                        src={thumb}
                                        alt={ep.name}
                                        loading="lazy"
                                        className={ep.still_path ? '' : 'is-fallback'}
                                      />
                                    ) : (
                                      <div className="detail-ep-placeholder">E{ep.episode_number}</div>
                                    )}
                                    <span className="detail-ep-play">
                                      <Play size={14} fill="currentColor" style={{ marginLeft: 1 }} />
                                    </span>
                                    {!ep.still_path && thumb && (
                                      <span className="detail-ep-num-chip">E{ep.episode_number}</span>
                                    )}
                                    {pct > 0 && (
                                      <span className="detail-ep-progress">
                                        <span style={{ width: `${pct}%` }} />
                                      </span>
                                    )}
                                  </div>

                                  <div className="detail-ep-info">
                                    <div className="detail-ep-title">
                                      {ep.name || `Episodio ${ep.episode_number}`}
                                    </div>
                                    <div className="detail-ep-meta">{epMeta}</div>
                                    {ep.overview && (
                                      <div className="detail-ep-desc">{ep.overview}</div>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {activeTab === 'similar' && detail.recommendations?.length > 0 && (
                      <div className="detail-similar-grid">
                        {detail.recommendations.slice(0, 12).map((rec) => (
                          <PosterCard
                            key={`${rec.media}-${rec.id}`}
                            item={rec}
                            compact
                            onOpen={onSelectTitle}
                          />
                        ))}
                      </div>
                    )}

                    {activeTab === 'trailers' && detail.trailer_key && (
                      <div className="detail-trailers-panel">
                        <button
                          type="button"
                          className="detail-trailer-card"
                          onClick={handleOpenTrailer}
                        >
                          <div className="detail-ep-thumb detail-trailer-thumb">
                            <img
                              src={`https://img.youtube.com/vi/${detail.trailer_key}/hqdefault.jpg`}
                              alt={`Tráiler de ${detail.title}`}
                              loading="lazy"
                            />
                            <span className="detail-ep-play">
                              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                            </span>
                          </div>
                          <div className="detail-ep-info">
                            <div className="detail-ep-title">Tráiler oficial · {detail.title}</div>
                            <div className="detail-ep-meta">Reproducir en la parte superior</div>
                          </div>
                        </button>
                        <a
                          className="btn btn-ghost btn-sm"
                          style={{ alignSelf: 'flex-start' }}
                          href={`https://www.youtube.com/watch?v=${detail.trailer_key}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Youtube size={16} />
                          Abrir en YouTube
                        </a>
                      </div>
                    )}

                    {activeTab === 'cast' && detail.cast?.length > 0 && (
                      <div className="detail-cast-grid">
                        {detail.cast.map((p) => (
                          <div key={p.id || p.name} className="cast-item">
                            {p.profile_path ? (
                              <img src={p.profile_path} alt={p.name} loading="lazy" />
                            ) : (
                              <div className="cast-avatar-fallback" />
                            )}
                            <div className="cast-name">{p.name}</div>
                            {p.character && <div className="cast-role">{p.character}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
