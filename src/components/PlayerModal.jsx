import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Check,
  Gauge,
  List,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Sun,
  Tv,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { focusElement, getNativeBridge, isTvMode, pushBackHandler } from '../lib/tvNav.js';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const DEFAULT_NEXT_EP_COUNTDOWN_SEC = 8;

function clampCountdown(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_NEXT_EP_COUNTDOWN_SEC;
  return Math.min(30, Math.max(3, Math.round(num)));
}

function qualityTier(height = 0, width = 0) {
  const isLandscape = width >= height;
  if (height >= 2160 || (isLandscape && width >= 3800)) return 2160;
  if (height >= 1080 || (isLandscape && width >= 1900)) return 1080;
  if (height >= 720 || (isLandscape && width >= 1200)) return 720;
  if (height >= 480 || (isLandscape && width >= 800)) return 480;
  if (height >= 360 || (isLandscape && width >= 600)) return 360;
  return height || 0;
}

function labelForTier(tier) {
  if (tier >= 2160) return '4K';
  if (tier >= 1080) return '1080p Full HD';
  if (tier >= 720) return '720p HD';
  if (tier >= 480) return '480p';
  if (tier >= 360) return '360p';
  return tier > 0 ? `${tier}p` : 'Auto';
}

function parsePreferredTier(prefQuality) {
  const raw = String(prefQuality || '').trim().toLowerCase();
  if (!raw || raw === 'auto') return 0;
  const match = raw.match(/(\d{3,4})/);
  return match ? Number(match[1]) : 0;
}

function pickPreferredQualityOption(options = [], prefQuality = 'auto') {
  const targetTier = parsePreferredTier(prefQuality);
  if (!targetTier || !options.length) return null;
  const exact = options.find((opt) => opt.tier === targetTier);
  if (exact) return exact;
  const below = options.filter((opt) => opt.tier <= targetTier);
  if (below.length) return below[0];
  return options[options.length - 1];
}

function buildQualityOptions(levels = []) {
  const byTier = new Map();
  levels.forEach((lvl, index) => {
    const tier = qualityTier(lvl?.height || 0, lvl?.width || 0);
    if (!tier) return;
    const bitrate = lvl?.bitrate || 0;
    const prev = byTier.get(tier);
    if (!prev || bitrate > prev.bitrate) {
      byTier.set(tier, {
        index,
        tier,
        bitrate,
        label: labelForTier(tier),
      });
    }
  });
  return Array.from(byTier.values()).sort((a, b) => b.tier - a.tier);
}

function formatEpisodeLabel(season, episode, name = '') {
  const prefix = Number(season) === 0 ? `ESP E${episode}` : `T${season}:E${episode}`;
  return name ? `${prefix} · ${name}` : prefix;
}

function formatTime(rawSeconds) {
  const total = Math.max(0, Math.floor(Number(rawSeconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${mins}:${pad(secs)}`;
}

function getSessionKey(s) {
  if (!s) return '';
  if (s.mode === 'live') return `live:${s.tvSource || ''}:${s.tvId || ''}`;
  return `${s.media || ''}:${s.tmdb_id ?? s.id ?? ''}:${s.season ?? 0}:${s.episode ?? 0}:${s.startAt || 0}`;
}

function resolveNextEpisode(activeSession) {
  if (!activeSession || activeSession.mode === 'live' || activeSession.media !== 'tv') {
    return null;
  }

  const currentSeason = Number(activeSession.season ?? 1);
  const currentEpisode = Number(activeSession.episode ?? 1);

  if (activeSession.nextEpisode && activeSession.nextEpisode.episode) {
    const ne = activeSession.nextEpisode;
    const ns = Number(ne.season ?? currentSeason);
    const num = Number(ne.episode);
    const epTitle = ne.episode_title || formatEpisodeLabel(ns, num, ne.name || '');
    return {
      ...activeSession,
      season: ns,
      episode: num,
      episode_title: epTitle,
      still_path: ne.still_path || '',
      startAt: 0,
      nextEpisode: ne.nextEpisode || null,
    };
  }

  const list = Array.isArray(activeSession.episodes) ? activeSession.episodes : [];
  if (list.length > 0) {
    const sorted = [...list].sort(
      (a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0)
    );
    const next = sorted.find((ep) => Number(ep.episode_number || 0) > currentEpisode);
    if (next) {
      const ns = Number(next.season_number ?? currentSeason);
      const num = Number(next.episode_number);
      const epTitle = formatEpisodeLabel(ns, num, next.name || '');
      return {
        ...activeSession,
        season: ns,
        episode: num,
        episode_title: epTitle,
        still_path: next.still_path || '',
        startAt: 0,
        nextEpisode: null,
      };
    }
  }

  if (activeSession.nextSeasonFirstEpisode && activeSession.nextSeasonFirstEpisode.episode) {
    const nf = activeSession.nextSeasonFirstEpisode;
    const ns = Number(nf.season ?? currentSeason + 1);
    const num = Number(nf.episode || 1);
    const epTitle = nf.episode_title || formatEpisodeLabel(ns, num, nf.name || '');
    return {
      ...activeSession,
      season: ns,
      episode: num,
      episode_title: epTitle,
      still_path: nf.still_path || '',
      episodes: Array.isArray(nf.episodes) ? nf.episodes : [],
      startAt: 0,
      nextEpisode: null,
      nextSeasonFirstEpisode: null,
    };
  }

  return null;
}

function SkipIcon({ direction = 'back' }) {
  const isForward = direction === 'forward';
  return (
    <svg
      className="nf-skip-svg"
      width="38"
      height="38"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {isForward ? (
        <>
          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
        </>
      ) : (
        <>
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
        </>
      )}
      <text
        x="12"
        y="15.1"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="7.4"
        fontWeight="800"
        fontFamily="var(--font-sans)"
      >
        10
      </text>
    </svg>
  );
}

export default function PlayerModal({
  session,
  languages,
  preferences,
  onClose,
  onProgressSaved,
  onPlayNext,
  onChannelStep,
}) {
  const autoplayEnabled = preferences?.autoplay_next !== false;
  const autoplayCountdownSec = clampCountdown(preferences?.autoplay_countdown_sec);
  const subsEnabledPref = Boolean(preferences?.subtitles_enabled);
  const subLangPref = String(preferences?.subtitle_lang || '').trim().toLowerCase();
  const preferredQuality = String(preferences?.quality || 'auto').trim().toLowerCase();

  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const playBtnRef = useRef(null);
  const nextPlayBtnRef = useRef(null);
  const scrubberRef = useRef(null);
  const brightnessTrackRef = useRef(null);
  const sheetTriggerRef = useRef(null);
  const liveOsdTimerRef = useRef(null);
  const lastTimeUiRef = useRef(-1);
  const lastBufUiRef = useRef(-1);
  const tvModeActive = isTvMode();

  const [activeSession, setActiveSession] = useState(session);
  const lastSessionKeyRef = useRef(getSessionKey(session));
  const streamReqIdRef = useRef(0);

  const lastSavedRef = useRef(0);
  const lastSavedPosRef = useRef(-1);
  const latestProgressRef = useRef(null);
  const resumeTimeRef = useRef(Number(session.startAt || 0));
  const hudTimerRef = useRef(null);
  const hideControlsTimerRef = useRef(null);
  const lastTapRef = useRef({ time: 0, side: '' });
  const seekFlashTimerRef = useRef(null);
  const lockPillTimerRef = useRef(null);
  const brightnessDragRef = useRef(false);

  const [lang, setLang] = useState(session.lang || preferences?.default_lang || 'es-MX');
  const [loading, setLoading] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState('');
  const [sources, setSources] = useState([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [embeds, setEmbeds] = useState([]);
  const [useEmbed, setUseEmbed] = useState(false);
  const [excluded, setExcluded] = useState([]);
  const [subsList, setSubsList] = useState([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [activeSubUrl, setActiveSubUrl] = useState('');

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [scrubTime, setScrubTime] = useState(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [brightness, setBrightness] = useState(1);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [locked, setLocked] = useState(false);
  const [lockPromptVisible, setLockPromptVisible] = useState(false);
  const [openSheet, setOpenSheet] = useState(''); // '' | 'audio' | 'speed' | 'channels'
  const [hudText, setHudText] = useState('');
  const [seekFlash, setSeekFlash] = useState(''); // '' | 'left' | 'right'
  const [liveOsdVisible, setLiveOsdVisible] = useState(false);

  const [qualityLevels, setQualityLevels] = useState([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [activeTier, setActiveTier] = useState(0);

  const [nextCountdown, setNextCountdown] = useState(null);
  const [autoNextCancelled, setAutoNextCancelled] = useState(false);

  const playbackRateRef = useRef(playbackRate);
  const isMutedRef = useRef(isMuted);
  const preferredQualityRef = useRef(preferredQuality);
  const subsPrefRef = useRef({ enabled: subsEnabledPref, lang: subLangPref });

  useEffect(() => {
    playbackRateRef.current = playbackRate;
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    isMutedRef.current = isMuted;
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  useEffect(() => {
    preferredQualityRef.current = preferredQuality;
  }, [preferredQuality]);

  useEffect(() => {
    subsPrefRef.current = { enabled: subsEnabledPref, lang: subLangPref };
  }, [subsEnabledPref, subLangPref]);

  const incomingKey = getSessionKey(session);
  useEffect(() => {
    if (!session || incomingKey === lastSessionKeyRef.current) return;
    lastSessionKeyRef.current = incomingKey;
    setActiveSession(session);
    setLang(session.lang || preferences?.default_lang || 'es-MX');
    setExcluded([]);
    setNextCountdown(null);
    setAutoNextCancelled(false);
    resumeTimeRef.current = Number(session.startAt || 0);
    lastSavedRef.current = 0;
    lastSavedPosRef.current = -1;
    latestProgressRef.current = null;
  }, [incomingKey, preferences?.default_lang, session]);

  const isLive = activeSession.mode === 'live';
  const sessionMedia = activeSession.media;
  const sessionTmdbId = activeSession.tmdb_id;
  const sessionSeason = activeSession.season ?? 1;
  const sessionEpisode = activeSession.episode ?? 1;
  const sessionImdbId = activeSession.imdb_id || '';
  const sessionTvSource = activeSession.tvSource;
  const sessionTvId = activeSession.tvId;

  const nextEpisode = useMemo(() => resolveNextEpisode(activeSession), [activeSession]);

  const showHud = useCallback((text) => {
    setHudText(text);
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
    hudTimerRef.current = setTimeout(() => setHudText(''), 1100);
  }, []);

  const flashSeek = useCallback((side) => {
    setSeekFlash(side);
    if (seekFlashTimerRef.current) clearTimeout(seekFlashTimerRef.current);
    seekFlashTimerRef.current = setTimeout(() => setSeekFlash(''), 520);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(
    (delay = 3400) => {
      clearHideTimer();
      if (!isPlaying || openSheet || scrubTime !== null || loading || error || useEmbed) {
        return;
      }
      hideControlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, delay);
    },
    [clearHideTimer, error, isPlaying, loading, openSheet, scrubTime, useEmbed]
  );

  const revealControls = useCallback(
    (delay = 3400) => {
      setControlsVisible(true);
      scheduleHideControls(delay);
    },
    [scheduleHideControls]
  );

  useEffect(() => {
    if (isPlaying && !openSheet && scrubTime === null && !loading && !error && !useEmbed) {
      scheduleHideControls(3400);
    } else {
      clearHideTimer();
      if (!isPlaying || loading || error) {
        setControlsVisible(true);
      }
    }
    return clearHideTimer;
  }, [
    clearHideTimer,
    error,
    isPlaying,
    loading,
    openSheet,
    scheduleHideControls,
    scrubTime,
    useEmbed,
  ]);

  const destroyHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  const syncVideoQuality = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const tier = qualityTier(video.videoHeight || 0, video.videoWidth || 0);
    if (tier > 0) {
      setActiveTier((prev) => (prev === tier ? prev : tier));
    }
  }, []);

  const buildProgressPayload = useCallback(
    (pos, dur) => ({
      media: sessionMedia,
      tmdb_id: sessionTmdbId,
      season: activeSession.season ?? 0,
      episode: activeSession.episode ?? 0,
      title: activeSession.title,
      episode_title: activeSession.episode_title || '',
      poster_path: activeSession.poster_path || '',
      backdrop_path: activeSession.backdrop_path || '',
      lang,
      position: pos,
      duration: dur,
    }),
    [
      activeSession.backdrop_path,
      activeSession.episode,
      activeSession.episode_title,
      activeSession.poster_path,
      activeSession.season,
      activeSession.title,
      lang,
      sessionMedia,
      sessionTmdbId,
    ]
  );

  const persistProgress = useCallback(
    (force = false) => {
      if (isLive || !videoRef.current) return;
      const now = Date.now();
      if (!force && now - lastSavedRef.current < 10000) return;
      const pos = videoRef.current.currentTime || 0;
      const dur = videoRef.current.duration || 0;
      if (pos < 5 || !dur) return;
      if (force && Math.abs(pos - lastSavedPosRef.current) < 0.5) return;
      lastSavedRef.current = now;
      lastSavedPosRef.current = pos;
      const payload = buildProgressPayload(pos, dur);
      latestProgressRef.current = { pos, payload };
      api
        .saveProgress(payload)
        .then(() => onProgressSaved?.())
        .catch(() => {});
    },
    [buildProgressPayload, isLive, onProgressSaved]
  );

  const handleClose = useCallback(() => {
    persistProgress(true);
    onClose();
  }, [onClose, persistProgress]);

  const rememberCurrentTime = useCallback(() => {
    const cur = videoRef.current?.currentTime || 0;
    if (!isLive && cur > 10) {
      resumeTimeRef.current = cur;
    }
  }, [isLive]);

  const handlePlayNext = useCallback(() => {
    if (!nextEpisode) return;
    persistProgress(true);
    setNextCountdown(null);
    setAutoNextCancelled(false);
    setOpenSheet('');
    setExcluded([]);
    resumeTimeRef.current = 0;
    lastSavedRef.current = 0;
    lastSavedPosRef.current = -1;
    latestProgressRef.current = null;
    const nextWithLang = { ...nextEpisode, lang, startAt: 0 };
    lastSessionKeyRef.current = getSessionKey(nextWithLang);
    setActiveSession(nextWithLang);
    onPlayNext?.(nextWithLang);
  }, [lang, nextEpisode, onPlayNext, persistProgress]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      handlePlayNext();
      return;
    }
    const timer = setTimeout(() => {
      setNextCountdown((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [handlePlayNext, nextCountdown]);

  useEffect(() => {
    if (nextCountdown !== null && isTvMode()) {
      setTimeout(() => {
        nextPlayBtnRef.current?.focus({ preventScroll: true });
      }, 60);
    }
  }, [nextCountdown]);

  const loadStream = useCallback(
    async (reqLang, nextExclude = [], fresh = false) => {
      const reqId = ++streamReqIdRef.current;
      setLoading(true);
      setBuffering(false);
      setError('');
      setUseEmbed(false);
      setSources([]);
      setEmbeds([]);
      setActiveIdx(0);
      setQualityLevels([]);
      setSelectedQuality(-1);
      setActiveTier(0);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setIsPlaying(false);
      setNextCountdown(null);
      destroyHls();

      try {
        if (isLive) {
          const res = await api.tvResolve(sessionTvSource, sessionTvId);
          if (reqId !== streamReqIdRef.current) return;
          if (!res.ok || !res.url) {
            throw new Error('Este canal no está disponible en este momento.');
          }
          setProvider(sessionTvSource?.toUpperCase() || 'TV');
          setSources([{ label: 'Señal en vivo', url: res.url, type: 'hls' }]);
          return;
        }

        const res = await api.stream({
          media: sessionMedia,
          id: sessionTmdbId,
          lang: reqLang,
          season: sessionSeason,
          episode: sessionEpisode,
          imdbId: sessionImdbId,
          fresh,
          exclude: nextExclude,
        });
        if (reqId !== streamReqIdRef.current) return;

        setProvider(res.provider || '');
        setEmbeds(res.embeds || []);
        if (res.ok && res.sources?.length) {
          setSources(res.sources);
        } else {
          setError(res.message || 'No se encontraron fuentes directas para este idioma.');
        }
      } catch (err) {
        if (reqId !== streamReqIdRef.current) return;
        setError(err.message || 'Error al buscar fuentes de video.');
      } finally {
        if (reqId === streamReqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [
      destroyHls,
      isLive,
      sessionEpisode,
      sessionImdbId,
      sessionMedia,
      sessionSeason,
      sessionTmdbId,
      sessionTvId,
      sessionTvSource,
    ]
  );

  useEffect(() => {
    loadStream(lang, []);
  }, [lang, loadStream]);

  const loadSubs = useCallback(() => {
    setSubsList([]);
    setActiveSubUrl('');
    if (isLive) return;
    setSubsLoading(true);
    const prefLang = subsPrefRef.current.lang;
    const reqLangs = Array.from(new Set(['es', 'en', ...(prefLang ? [prefLang] : [])])).join(',');

    api
      .subs({
        tmdbId: sessionTmdbId,
        imdbId: sessionImdbId,
        media: sessionMedia,
        season: sessionMedia === 'tv' ? sessionSeason : undefined,
        episode: sessionMedia === 'tv' ? sessionEpisode : undefined,
        langs: reqLangs,
      })
      .then((res) => {
        if (!res?.ok || !Array.isArray(res.subs)) return;
        const list = res.subs.slice(0, 12);
        setSubsList(list);
        if (subsPrefRef.current.enabled && list.length > 0) {
          const targetLang = subsPrefRef.current.lang;
          const match = targetLang
            ? list.find((s) =>
                String(s.language || '').toLowerCase().startsWith(targetLang)
              )
            : list[0];
          const chosen = match || list[0];
          if (chosen?.file_id) {
            setActiveSubUrl(`/api/subs/download?file_id=${chosen.file_id}`);
          }
        }
      })
      .catch(() => {})
      .finally(() => setSubsLoading(false));
  }, [isLive, sessionEpisode, sessionImdbId, sessionMedia, sessionSeason, sessionTmdbId]);

  useEffect(() => {
    loadSubs();
  }, [loadSubs]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      video.textTracks[i].mode = activeSubUrl ? 'showing' : 'hidden';
    }
  }, [activeSubUrl, sources, activeIdx]);

  useEffect(() => {
    const video = videoRef.current;
    const src = sources[activeIdx];
    if (!video || !src || useEmbed) {
      setQualityLevels([]);
      setSelectedQuality(-1);
      setActiveTier(0);
      return;
    }

    setQualityLevels([]);
    setSelectedQuality(-1);
    setActiveTier(0);
    setBuffering(true);
    destroyHls();

    const url = src.url;
    const isHls = src.type === 'hls' || /\.m3u8/i.test(url) || url.includes('/api/hls');

    const failOver = () => {
      rememberCurrentTime();
      if (activeIdx + 1 < sources.length) {
        setActiveIdx((i) => i + 1);
      } else {
        setBuffering(false);
        setError('La fuente falló al reproducir. Prueba con otro servidor o idioma.');
      }
    };

    const seekStart = () => {
      const target = resumeTimeRef.current;
      if (!isLive && target > 10 && video.duration > target + 8) {
        try {
          video.currentTime = target;
          setCurrentTime(target);
        } catch {
          /* noop */
        }
        resumeTimeRef.current = 0;
      }
      video.playbackRate = playbackRateRef.current;
      video.muted = isMutedRef.current;
    };

    let onMeta = null;
    let onErr = null;

    if (isHls && Hls.isSupported() && src.type !== 'mp4') {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: isLive,
        backBufferLength: 18,
        maxBufferLength: 18,
        maxMaxBufferLength: 30,
        startFragPrefetch: true,
        manifestLoadingTimeOut: 7000,
        levelLoadingTimeOut: 7000,
        fragLoadingTimeOut: 9000,
        manifestLoadingMaxRetry: 2,
        fragLoadingMaxRetry: 3,
        capLevelToPlayerSize: Boolean(preferences?.fast_mode),
        startLevel: -1,
        abrEwmaDefaultEstimate: 1800000,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const options = buildQualityOptions(hls.levels || []);
        setQualityLevels(options);
        const preferred = pickPreferredQualityOption(options, preferredQualityRef.current);
        if (preferred) {
          hls.currentLevel = preferred.index;
          setSelectedQuality(preferred.index);
          setActiveTier(preferred.tier);
        } else if (options.length === 1) {
          setActiveTier(options[0].tier);
        } else if (hls.currentLevel >= 0 && hls.levels?.[hls.currentLevel]) {
          const cur = hls.levels[hls.currentLevel];
          const tier = qualityTier(cur.height || 0, cur.width || 0);
          if (tier > 0) setActiveTier(tier);
        }
        seekStart();
        video.play().catch(() => {
          setBuffering(false);
        });
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const lvl = hls.levels?.[data.level];
        if (lvl) {
          const tier = qualityTier(lvl.height || 0, lvl.width || 0);
          if (tier > 0) setActiveTier(tier);
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            failOver();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            failOver();
          }
        }
      });
    } else {
      video.src = url;
      onMeta = () => {
        seekStart();
        syncVideoQuality();
        if (Number.isFinite(video.duration) && video.duration > 0) {
          setDuration(video.duration);
        }
      };
      onErr = failOver;
      video.addEventListener('loadedmetadata', onMeta, { once: true });
      video.addEventListener('error', onErr, { once: true });
      video.play().catch(() => {
        setBuffering(false);
      });
    }

    return () => {
      if (onMeta) video.removeEventListener('loadedmetadata', onMeta);
      if (onErr) video.removeEventListener('error', onErr);
      destroyHls();
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        /* noop */
      }
    };
  }, [activeIdx, destroyHls, isLive, rememberCurrentTime, sources, syncVideoQuality, useEmbed]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const bridge = getNativeBridge();
    try {
      bridge?.setPlayerActive?.(true);
    } catch {
      /* noop */
    }
    return () => {
      if (!isLive && latestProgressRef.current) {
        const { pos, payload } = latestProgressRef.current;
        if (pos >= 5 && payload?.duration > 0 && Math.abs(pos - lastSavedPosRef.current) > 1.5) {
          lastSavedPosRef.current = pos;
          api.saveProgress(payload).catch(() => {});
        }
      }
      document.body.style.overflow = prevOverflow;
      clearHideTimer();
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (seekFlashTimerRef.current) clearTimeout(seekFlashTimerRef.current);
      if (lockPillTimerRef.current) clearTimeout(lockPillTimerRef.current);
      if (liveOsdTimerRef.current) clearTimeout(liveOsdTimerRef.current);
      try {
        bridge?.setPlayerActive?.(false);
        bridge?.toggleLandscape?.(false);
      } catch {
        /* noop */
      }
    };
  }, [clearHideTimer, isLive]);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      setIsFullscreen(fs);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current || videoRef.current;
    if (!el) return;
    const bridge = getNativeBridge();
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch(() => {});
      try {
        bridge?.toggleLandscape?.(false);
      } catch {
        /* noop */
      }
    } else {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        req.call(el).catch(() => {
          const vReq = videoRef.current?.requestFullscreen || videoRef.current?.webkitEnterFullscreen;
          if (vReq) vReq.call(videoRef.current);
        });
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
      try {
        bridge?.toggleLandscape?.(true);
      } catch {
        /* noop */
      }
    }
    revealControls();
  }, [revealControls]);

  const triggerLiveOsd = useCallback(() => {
    if (!isLive) return;
    setLiveOsdVisible(true);
    if (liveOsdTimerRef.current) clearTimeout(liveOsdTimerRef.current);
    liveOsdTimerRef.current = setTimeout(() => {
      setLiveOsdVisible(false);
    }, 3200);
  }, [isLive]);

  useEffect(() => {
    if (isLive) {
      triggerLiveOsd();
    } else {
      setLiveOsdVisible(false);
    }
  }, [isLive, sessionTvSource, sessionTvId, triggerLiveOsd]);

  const openSheetPanel = useCallback((name, triggerEl = null) => {
    if (triggerEl) sheetTriggerRef.current = triggerEl;
    else if (document.activeElement && document.activeElement !== document.body) {
      sheetTriggerRef.current = document.activeElement;
    }
    setOpenSheet(name);
  }, []);

  const closeSheetPanel = useCallback(() => {
    const prev = sheetTriggerRef.current;
    sheetTriggerRef.current = null;
    setOpenSheet('');
    revealControls();
    setTimeout(() => {
      if (prev && prev.isConnected) {
        focusElement(prev, { scroll: false });
      } else if (playBtnRef.current) {
        focusElement(playBtnRef.current, { scroll: false });
      }
    }, 35);
  }, [revealControls]);

  useEffect(() => {
    if (!openSheet) return undefined;
    const timer = setTimeout(() => {
      const sheet = document.querySelector('.nf-sheet-backdrop');
      if (!sheet) return;
      const activeOpt =
        sheet.querySelector('.nf-option-btn.active:not([disabled])') ||
        sheet.querySelector('.nf-speed-btn.active:not([disabled])') ||
        sheet.querySelector('.nf-option-btn:not([disabled]), .nf-speed-btn:not([disabled]), .nf-sheet-close:not([disabled])');
      if (activeOpt) {
        focusElement(activeOpt, { scroll: true });
      }
    }, 40);
    return () => clearTimeout(timer);
  }, [openSheet]);

  const handleMediaAction = useCallback(
    (action, stepSec = 10) => {
      const video = videoRef.current;
      if (!video || useEmbed) return;
      if (action === 'toggle') {
        if (video.paused) {
          video.play().catch(() => {});
          showHud('Reproduciendo');
        } else {
          video.pause();
          showHud('En pausa');
          setControlsVisible(true);
        }
      } else if (action === 'play') {
        video.play().catch(() => {});
        showHud('Reproduciendo');
      } else if (action === 'pause') {
        video.pause();
        showHud('En pausa');
        setControlsVisible(true);
      } else if (action === 'rw' && !isLive) {
        const next = Math.max(0, (video.currentTime || 0) - stepSec);
        video.currentTime = next;
        lastTimeUiRef.current = Math.floor(next);
        setCurrentTime(next);
        flashSeek('left');
        showHud(`-${stepSec} s · ${formatTime(next)}`);
      } else if (action === 'ff' && !isLive) {
        const raw = (video.currentTime || 0) + stepSec;
        const next = video.duration ? Math.min(video.duration, raw) : raw;
        video.currentTime = next;
        lastTimeUiRef.current = Math.floor(next);
        setCurrentTime(next);
        flashSeek('right');
        showHud(`+${stepSec} s · ${formatTime(next)}`);
      } else if (action === 'ch_prev' && isLive && typeof onChannelStep === 'function') {
        onChannelStep(-1);
        triggerLiveOsd();
      } else if (action === 'ch_next' && isLive && typeof onChannelStep === 'function') {
        onChannelStep(1);
        triggerLiveOsd();
      }
    },
    [flashSeek, isLive, onChannelStep, showHud, triggerLiveOsd, useEmbed]
  );

  useEffect(() => {
    window.__aldenMediaKey = handleMediaAction;
    return () => {
      delete window.__aldenMediaKey;
    };
  }, [handleMediaAction]);

  useEffect(() => {
    if (!loading && !error && !useEmbed && isTvMode()) {
      setControlsVisible(true);
      setTimeout(() => {
        if (playBtnRef.current) focusElement(playBtnRef.current, { scroll: false });
      }, 60);
    }
  }, [loading, error, useEmbed]);

  // Restaurar foco al botón Play cuando los controles vuelven a mostrarse
  useEffect(() => {
    if (controlsVisible && !openSheet && !locked && !loading && !error && !useEmbed) {
      const active = document.activeElement;
      const overlay = document.querySelector('.nf-overlay');
      if (!active || active === document.body || !overlay?.contains(active)) {
        setTimeout(() => {
          if (playBtnRef.current && !openSheet) {
            focusElement(playBtnRef.current, { scroll: false });
          }
        }, 30);
      }
    }
  }, [controlsVisible, openSheet, locked, loading, error, useEmbed]);

  // Stack LIFO para botón Atrás en Android TV y Escape en PC
  useEffect(() => {
    const unregister = pushBackHandler(() => {
      if (nextCountdown !== null) {
        setAutoNextCancelled(true);
        setNextCountdown(null);
        revealControls();
        return true;
      }
      if (openSheet) {
        closeSheetPanel();
        return true;
      }
      if (locked) {
        setLocked(false);
        revealControls();
        return true;
      }
      handleClose();
      return true;
    });
    return unregister;
  }, [closeSheetPanel, handleClose, locked, nextCountdown, openSheet, revealControls]);

  useEffect(() => {
    const onKey = (e) => {
      if (openSheet || locked) return;
      if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => {
          showHud(!prev ? 'Silenciado' : 'Con sonido');
          return !prev;
        });
        revealControls();
        return;
      }
      if (useEmbed) return;
      const tag = document.activeElement?.tagName;
      const isInteractive = tag === 'BUTTON' || tag === 'SELECT' || tag === 'INPUT';
      const step = e.repeat ? 30 : 10;

      if ((e.key === ' ' || (e.key === 'Enter' && (!isInteractive || !controlsVisible))) && !loading) {
        e.preventDefault();
        if (isLive && !controlsVisible) {
          openSheetPanel('channels');
          return;
        }
        handleMediaAction('toggle');
        revealControls();
      } else if (e.key === 'ArrowLeft' && !isLive && (!isInteractive || !controlsVisible)) {
        e.preventDefault();
        handleMediaAction('rw', step);
        revealControls();
      } else if (e.key === 'ArrowRight' && !isLive && (!isInteractive || !controlsVisible)) {
        e.preventDefault();
        handleMediaAction('ff', step);
        revealControls();
      } else if (isLive && !controlsVisible && e.key === 'ArrowUp' && typeof onChannelStep === 'function') {
        e.preventDefault();
        onChannelStep(-1);
        triggerLiveOsd();
      } else if (isLive && !controlsVisible && e.key === 'ArrowDown' && typeof onChannelStep === 'function') {
        e.preventDefault();
        onChannelStep(1);
        triggerLiveOsd();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        revealControls();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    controlsVisible,
    handleMediaAction,
    isLive,
    loading,
    locked,
    onChannelStep,
    openSheet,
    openSheetPanel,
    revealControls,
    showHud,
    toggleFullscreen,
    triggerLiveOsd,
    useEmbed,
  ]);

  const handleStageTap = (e) => {
    if (openSheet) {
      setOpenSheet('');
      revealControls();
      return;
    }

    if (locked) {
      setLockPromptVisible(true);
      if (lockPillTimerRef.current) clearTimeout(lockPillTimerRef.current);
      lockPillTimerRef.current = setTimeout(() => setLockPromptVisible(false), 2600);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const side = relX < 0.34 ? 'left' : relX > 0.66 ? 'right' : 'center';
    const now = Date.now();

    if (
      !isLive &&
      !useEmbed &&
      side !== 'center' &&
      lastTapRef.current.side === side &&
      now - lastTapRef.current.time < 290
    ) {
      lastTapRef.current = { time: 0, side: '' };
      handleMediaAction(side === 'left' ? 'rw' : 'ff');
      revealControls();
      return;
    }

    lastTapRef.current = { time: now, side };
    if (controlsVisible && isPlaying) {
      clearHideTimer();
      setControlsVisible(false);
    } else {
      revealControls();
    }
  };

  const updateBrightnessFromClientY = useCallback((clientY) => {
    const track = brightnessTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (!rect.height) return;
    const ratio = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const next = 0.25 + ratio * 1.0;
    setBrightness(next);
  }, []);

  const handleBrightnessDown = (e) => {
    e.stopPropagation();
    brightnessDragRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateBrightnessFromClientY(e.clientY);
    revealControls(4200);
  };

  const handleBrightnessMove = (e) => {
    if (!brightnessDragRef.current) return;
    e.stopPropagation();
    updateBrightnessFromClientY(e.clientY);
  };

  const handleBrightnessUp = (e) => {
    if (!brightnessDragRef.current) return;
    e.stopPropagation();
    brightnessDragRef.current = false;
    revealControls(3200);
  };

  const computeScrubTime = useCallback(
    (clientX) => {
      const bar = scrubberRef.current;
      if (!bar || !duration) return 0;
      const rect = bar.getBoundingClientRect();
      if (!rect.width) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * duration;
    },
    [duration]
  );

  const handleScrubDown = (e) => {
    if (isLive || !duration) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    clearHideTimer();
    setScrubTime(computeScrubTime(e.clientX));
  };

  const handleScrubMove = (e) => {
    if (scrubTime === null) return;
    e.stopPropagation();
    setScrubTime(computeScrubTime(e.clientX));
  };

  const handleScrubUp = (e) => {
    if (scrubTime === null) return;
    e.stopPropagation();
    const target = computeScrubTime(e.clientX);
    if (videoRef.current) {
      videoRef.current.currentTime = target;
    }
    setCurrentTime(target);
    setScrubTime(null);
    revealControls(3000);
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const pos = video.currentTime || 0;
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const wholeSec = Math.floor(pos);
    if (scrubTime === null && wholeSec !== lastTimeUiRef.current) {
      lastTimeUiRef.current = wholeSec;
      setCurrentTime(pos);
    }
    if (dur > 0) {
      setDuration((prev) => (Math.abs(prev - dur) >= 0.5 ? dur : prev));
      if (!isLive && pos >= 5) {
        latestProgressRef.current = { pos, payload: buildProgressPayload(pos, dur) };
      }
    }
    if (video.buffered?.length) {
      try {
        const end = video.buffered.end(video.buffered.length - 1);
        if (Math.abs(end - lastBufUiRef.current) >= 2) {
          lastBufUiRef.current = end;
          setBufferedEnd(end);
        }
      } catch {
        /* noop */
      }
    }
    persistProgress(false);
  };

  const handleBufferProgress = () => {
    const video = videoRef.current;
    if (!video?.buffered?.length) return;
    try {
      const end = video.buffered.end(video.buffered.length - 1);
      if (Math.abs(end - lastBufUiRef.current) >= 2) {
        lastBufUiRef.current = end;
        setBufferedEnd(end);
      }
    } catch {
      /* noop */
    }
  };

  const handleQualityChange = (nextLevel) => {
    setSelectedQuality(nextLevel);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = nextLevel;
    }
    if (nextLevel === -1) {
      showHud('Calidad: Auto');
    } else {
      const match = qualityLevels.find((q) => q.index === nextLevel);
      showHud(`Calidad: ${match ? match.label : 'Manual'}`);
    }
    setOpenSheet('');
    revealControls();
  };

  const handleNextProvider = () => {
    rememberCurrentTime();
    const nextEx = provider ? [...excluded, provider] : excluded;
    setExcluded(nextEx);
    setOpenSheet('');
    loadStream(lang, nextEx, true);
  };

  const handleSwitchLanguage = (code) => {
    if (code === lang) {
      setOpenSheet('');
      return;
    }
    rememberCurrentTime();
    setExcluded([]);
    setOpenSheet('');
    setLang(code);
  };

  const handleSelectSource = (idx) => {
    rememberCurrentTime();
    setUseEmbed(false);
    setActiveIdx(idx);
    setOpenSheet('');
    revealControls();
  };

  const activeTime = scrubTime !== null ? scrubTime : currentTime;
  const progressPct = duration > 0 ? Math.min(100, (activeTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const remainingTime = duration > 0 ? Math.max(0, duration - activeTime) : 0;
  const brightnessPct = Math.round(((brightness - 0.25) / 1.0) * 100);
  const currentLangLabel =
    languages?.find((l) => l.code === lang)?.label_es || lang;

  const showOverlay = !locked && (controlsVisible || loading || Boolean(error) || Boolean(openSheet));

  return (
    <div
      ref={stageRef}
      className="nf-player"
      role="dialog"
      aria-modal="true"
      aria-label="Reproductor Alden"
    >
      {useEmbed && embeds[0] ? (
        <iframe
          className="nf-iframe"
          src={embeds[0]}
          allowFullScreen
          allow="autoplay; fullscreen; encrypted-media"
          title={activeSession.title}
        />
      ) : (
        <video
          ref={videoRef}
          className="nf-video"
          style={brightness !== 1 ? { filter: `brightness(${brightness})` } : undefined}
          playsInline
          preload="auto"
          crossOrigin="anonymous"
          tabIndex={-1}
          onLoadedMetadata={(e) => {
            syncVideoQuality();
            const v = e.currentTarget;
            if (Number.isFinite(v.duration) && v.duration > 0) {
              setDuration(v.duration);
            }
          }}
          onTimeUpdate={handleTimeUpdate}
          onProgress={handleBufferProgress}
          onPlay={() => {
            setIsPlaying(true);
            setBuffering(false);
            setNextCountdown(null);
          }}
          onPlaying={() => {
            setIsPlaying(true);
            setBuffering(false);
          }}
          onPause={() => {
            setIsPlaying(false);
            setControlsVisible(true);
          }}
          onWaiting={() => setBuffering(true)}
          onCanPlay={() => setBuffering(false)}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            persistProgress(true);
            if (autoplayEnabled && nextEpisode && !autoNextCancelled) {
              setNextCountdown(autoplayCountdownSec);
            }
          }}
        >
          {activeSubUrl && (
            <track
              key={activeSubUrl}
              kind="subtitles"
              src={activeSubUrl}
              default
              label="Subtítulos"
            />
          )}
        </video>
      )}

      {/* Zona táctil para mostrar/ocultar controles y doble toque ±10s */}
      {!useEmbed && (
        <div className="nf-tap-layer" onClick={handleStageTap} aria-hidden="true" />
      )}

      {/* Destello visual al adelantar/retroceder */}
      {seekFlash && (
        <div className={`nf-seek-flash ${seekFlash}`} aria-hidden="true">
          <SkipIcon direction={seekFlash === 'left' ? 'back' : 'forward'} />
          <span>{seekFlash === 'left' ? '-10s' : '+10s'}</span>
        </div>
      )}

      {/* HUD rápido (velocidad, silencio, calidad) */}
      {hudText && <div className="nf-hud">{hudText}</div>}

      {/* OSD de zapping estilo decodificador en TV en vivo */}
      {isLive && liveOsdVisible && !controlsVisible && !openSheet && (
        <div className="tv-live-osd" role="status" aria-live="polite">
          <div className="tv-live-osd-num">
            {activeSession.channelLabel || `CH ${String(activeSession.channelNumber || 1).padStart(2, '0')}`}
          </div>
          {activeSession.channelLogo ? (
            <img
              className="tv-live-osd-logo"
              src={activeSession.channelLogo}
              alt=""
              decoding="async"
            />
          ) : (
            <div className="tv-live-osd-logo is-fallback">
              <Tv size={22} />
            </div>
          )}
          <div className="tv-live-osd-info">
            <div className="tv-live-osd-name">{activeSession.title}</div>
            <div className="tv-live-osd-meta">
              <span className="tv-live-dot" />
              {activeSession.channelGroup || 'En vivo'} · CH− / CH+ · OK Lista
            </div>
          </div>
        </div>
      )}

      {/* Barra mínima flotante cuando se usa reproductor alternativo (iframe) */}
      {useEmbed && (
        <div className="nf-embed-bar">
          <button
            type="button"
            className="nf-icon-btn nf-embed-pill"
            onClick={handleClose}
            aria-label="Regresar"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="nf-embed-actions">
            {nextEpisode && (
              <button
                type="button"
                className="nf-embed-pill-btn"
                onClick={handlePlayNext}
              >
                <SkipForward size={15} />
                <span>Siguiente</span>
              </button>
            )}
            <button
              type="button"
              className="nf-embed-pill-btn"
              onClick={(e) => openSheetPanel('audio', e.currentTarget)}
            >
              <SlidersHorizontal size={15} />
              <span>Audio y servidores</span>
            </button>
            <button
              type="button"
              className="nf-icon-btn nf-embed-pill"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            >
              {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          </div>
        </div>
      )}

      {/* Overlay estilo Netflix (video directo) */}
      {!useEmbed && (
        <div
          className={`nf-overlay ${showOverlay ? 'is-visible' : ''}`}
          inert={!showOverlay}
          aria-hidden={!showOverlay}
          onClick={handleStageTap}
        >
          <div className="nf-topbar" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="nf-icon-btn"
              onClick={handleClose}
              aria-label="Regresar"
            >
              <ArrowLeft size={22} />
            </button>

            <div className="nf-title-group">
              <div className="nf-title">{activeSession.title}</div>
              <div className="nf-subtitle">
                {isLive && <span className="nf-live-pill">EN VIVO</span>}
                {activeSession.episode_title || (isLive ? 'Transmisión en directo' : '')}
                {provider ? ` · ${provider}` : ''}
              </div>
            </div>

            <div className="nf-top-actions">
              <button
                type="button"
                className="nf-icon-btn"
                onClick={() => {
                  setIsMuted((prev) => {
                    showHud(!prev ? 'Silenciado' : 'Con sonido');
                    return !prev;
                  });
                  revealControls();
                }}
                aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
              >
                {isMuted ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>

              {!tvModeActive && !loading && !error && (
                <button
                  type="button"
                  className="nf-icon-btn"
                  onClick={() => {
                    setOpenSheet('');
                    setLocked(true);
                    setLockPromptVisible(true);
                    if (lockPillTimerRef.current) clearTimeout(lockPillTimerRef.current);
                    lockPillTimerRef.current = setTimeout(() => setLockPromptVisible(false), 2000);
                  }}
                  aria-label="Bloquear controles"
                  title="Bloquear pantalla"
                >
                  <Lock size={19} />
                </button>
              )}

              <button
                type="button"
                className="nf-icon-btn"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                title="Pantalla completa"
              >
                {isFullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
              </button>
            </div>
          </div>

          {!loading && !error && (
            <>
              {/* Barra vertical de brillo solo para pantallas táctiles */}
              {!tvModeActive && (
                <div
                  className="nf-brightness"
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Ajustar brillo"
                >
                  <Sun size={16} className="nf-brightness-icon" />
                  <div
                    ref={brightnessTrackRef}
                    className="nf-brightness-track"
                    onPointerDown={handleBrightnessDown}
                    onPointerMove={handleBrightnessMove}
                    onPointerUp={handleBrightnessUp}
                    onPointerCancel={handleBrightnessUp}
                  >
                    <div
                      className="nf-brightness-fill"
                      style={{ height: `${Math.min(100, Math.max(0, brightnessPct))}%` }}
                    />
                    <div
                      className="nf-brightness-thumb"
                      style={{ bottom: `${Math.min(100, Math.max(0, brightnessPct))}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Controles centrales: -10s | Play/Pausa | +10s */}
              <div className="nf-center-controls" onClick={(e) => e.stopPropagation()}>
                {!isLive && (
                  <button
                    type="button"
                    className="nf-seek-btn"
                    onClick={() => {
                      handleMediaAction('rw');
                      revealControls();
                    }}
                    aria-label="Retroceder 10 segundos"
                  >
                    <SkipIcon direction="back" />
                  </button>
                )}

                <button
                  ref={playBtnRef}
                  type="button"
                  className="nf-play-btn"
                  onClick={() => {
                    handleMediaAction('toggle');
                    revealControls();
                  }}
                  aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                >
                  {buffering ? (
                    <div className="nf-play-spinner" />
                  ) : isPlaying ? (
                    <Pause size={34} fill="currentColor" strokeWidth={1.6} />
                  ) : (
                    <Play size={34} fill="currentColor" strokeWidth={1.6} style={{ marginLeft: 4 }} />
                  )}
                </button>

                {!isLive && (
                  <button
                    type="button"
                    className="nf-seek-btn"
                    onClick={() => {
                      handleMediaAction('ff');
                      revealControls();
                    }}
                    aria-label="Adelantar 10 segundos"
                  >
                    <SkipIcon direction="forward" />
                  </button>
                )}
              </div>
            </>
          )}

          {/* Barra inferior: progreso + Velocidad + Siguiente + Audio y servidores */}
          <div className="nf-bottom" onClick={(e) => e.stopPropagation()}>
            {!isLive && !loading && !error && (
              <div className="nf-scrubber-row">
                <div
                  ref={scrubberRef}
                  className={`nf-scrubber ${scrubTime !== null ? 'is-scrubbing' : ''}`}
                  tabIndex={0}
                  onPointerDown={handleScrubDown}
                  onPointerMove={handleScrubMove}
                  onPointerUp={handleScrubUp}
                  onPointerCancel={handleScrubUp}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      handleMediaAction('rw', e.repeat ? 30 : 10);
                      revealControls();
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      handleMediaAction('ff', e.repeat ? 30 : 10);
                      revealControls();
                    }
                  }}
                  role="slider"
                  aria-label="Progreso del video"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration || 0)}
                  aria-valuenow={Math.round(activeTime || 0)}
                >
                  <div className="nf-scrubber-track">
                    <div
                      className="nf-scrubber-buffered"
                      style={{ width: `${bufferedPct}%` }}
                    />
                    <div
                      className="nf-scrubber-fill"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div
                    className="nf-scrubber-thumb"
                    style={{ left: `${progressPct}%` }}
                  />
                  {scrubTime !== null && (
                    <div
                      className="nf-scrub-tooltip"
                      style={{ left: `${Math.min(92, Math.max(8, progressPct))}%` }}
                    >
                      {formatTime(scrubTime)} / {formatTime(duration)}
                    </div>
                  )}
                </div>

                <span className="nf-time-remaining">
                  {duration > 0 ? formatTime(remainingTime) : '0:00'}
                </span>
              </div>
            )}

            <div className="nf-bottom-actions">
              {isLive && typeof onChannelStep === 'function' && (
                <div className="tv-zap-bar" role="group" aria-label="Cambiar canal">
                  <button
                    type="button"
                    className="tv-zap-btn"
                    onClick={() => {
                      onChannelStep(-1);
                      triggerLiveOsd();
                    }}
                    aria-label="Canal anterior"
                  >
                    CH −
                  </button>
                  <button
                    type="button"
                    className="tv-zap-btn"
                    onClick={() => {
                      onChannelStep(1);
                      triggerLiveOsd();
                    }}
                    aria-label="Siguiente canal"
                  >
                    CH +
                  </button>
                </div>
              )}

              {isLive && Array.isArray(activeSession.channels) && activeSession.channels.length > 0 && (
                <button
                  type="button"
                  className={`nf-action-btn ${openSheet === 'channels' ? 'active' : ''}`}
                  onClick={(e) =>
                    openSheet === 'channels'
                      ? closeSheetPanel()
                      : openSheetPanel('channels', e.currentTarget)
                  }
                >
                  <List size={18} />
                  <span>Canales</span>
                </button>
              )}

              {!isLive && (
                <button
                  type="button"
                  className={`nf-action-btn ${openSheet === 'speed' ? 'active' : ''}`}
                  onClick={(e) =>
                    openSheet === 'speed'
                      ? closeSheetPanel()
                      : openSheetPanel('speed', e.currentTarget)
                  }
                >
                  <Gauge size={18} />
                  <span>Velocidad ({playbackRate}x)</span>
                </button>
              )}

              {nextEpisode && (
                <button
                  type="button"
                  className="nf-action-btn"
                  onClick={handlePlayNext}
                  aria-label="Siguiente episodio"
                >
                  <SkipForward size={18} />
                  <span>Siguiente</span>
                </button>
              )}

              <button
                type="button"
                className={`nf-action-btn ${openSheet === 'audio' ? 'active' : ''}`}
                onClick={(e) =>
                  openSheet === 'audio'
                    ? closeSheetPanel()
                    : openSheetPanel('audio', e.currentTarget)
                }
              >
                <SlidersHorizontal size={18} />
                <span>Audio y servidores</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tarjeta flotante de autoplay "Siguiente episodio" */}
      {nextCountdown !== null && nextEpisode && !loading && !error && (
        <div
          role="status"
          aria-live="polite"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            right: 20,
            bottom: useEmbed ? 20 : 102,
            zIndex: 45,
            width: 'min(330px, calc(100vw - 40px))',
            background: 'rgba(16, 16, 20, 0.96)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: 14,
            padding: '14px 16px',
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.72)',
            color: '#fff',
          }}
        >
          <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.7)', marginBottom: 4 }}>
            Siguiente episodio en {nextCountdown}s
          </div>
          <div
            style={{
              fontSize: '0.96rem',
              fontWeight: 700,
              marginBottom: 10,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {nextEpisode.episode_title ||
              formatEpisodeLabel(nextEpisode.season, nextEpisode.episode)}
          </div>
          <div
            style={{
              width: '100%',
              height: 4,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.18)',
              overflow: 'hidden',
              marginBottom: 12,
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, Math.max(0, ((autoplayCountdownSec - nextCountdown) / autoplayCountdownSec) * 100))}%`,
                background: 'var(--accent-bright, #e50914)',
                transition: 'width 0.9s linear',
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              ref={nextPlayBtnRef}
              type="button"
              onClick={handlePlayNext}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '8px 12px',
                borderRadius: 999,
                border: 'none',
                background: 'var(--accent-bright, #e50914)',
                color: '#fff',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Play size={15} fill="currentColor" />
              <span>Reproducir ahora</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoNextCancelled(true);
                setNextCountdown(null);
                revealControls();
              }}
              style={{
                padding: '8px 14px',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.22)',
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Pantalla bloqueada */}
      {locked && !useEmbed && (
        <div
          className="nf-lock-overlay"
          onClick={() => {
            setLockPromptVisible(true);
            if (lockPillTimerRef.current) clearTimeout(lockPillTimerRef.current);
            lockPillTimerRef.current = setTimeout(() => setLockPromptVisible(false), 2600);
          }}
        >
          {lockPromptVisible && (
            <button
              type="button"
              className="nf-unlock-btn"
              onClick={(e) => {
                e.stopPropagation();
                setLocked(false);
                setLockPromptVisible(false);
                revealControls();
              }}
            >
              <Unlock size={18} />
              <span>Toca para desbloquear</span>
            </button>
          )}
        </div>
      )}

      {/* Spinner inicial de búsqueda de stream */}
      {loading && (
        <div className="nf-status-screen">
          <div className="spinner" />
          <div className="nf-status-msg">
            {isLive
              ? 'Conectando señal en vivo…'
              : `Cargando servidor en ${currentLangLabel}…`}
          </div>
        </div>
      )}

      {/* Error si no encontró stream */}
      {!loading && error && !useEmbed && (
        <div className="nf-status-screen">
          <div className="nf-status-msg nf-status-error">{error}</div>
          <div className="nf-status-actions">
            {!isLive && (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleNextProvider}>
                <RefreshCw size={14} />
                Probar otro servidor
              </button>
            )}
            {embeds.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setUseEmbed(true)}
              >
                Reproductor alternativo
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setOpenSheet('audio')}
            >
              Audio y servidores
            </button>
          </div>
        </div>
      )}

      {/* Lista lateral rápida de canales en TV en vivo */}
      {isLive && openSheet === 'channels' && Array.isArray(activeSession.channels) && (
        <div
          className="nf-sheet-backdrop is-drawer"
          onClick={closeSheetPanel}
        >
          <div
            className="nf-sheet tv-channel-drawer"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="nf-sheet-head">
              <div>
                <h3>Canales en vivo</h3>
                <div className="nf-sheet-sub">
                  {activeSession.channels.length} disponibles
                </div>
              </div>
              <button
                type="button"
                className="nf-sheet-close"
                onClick={closeSheetPanel}
                aria-label="Cerrar lista de canales"
              >
                <X size={18} />
              </button>
            </div>
            <div className="tv-channel-drawer-list">
              {activeSession.channels.map((ch, idx) => {
                const isCurrent =
                  String(ch.source) === String(activeSession.tvSource) &&
                  String(ch.id) === String(activeSession.tvId);
                return (
                  <button
                    key={`${ch.source}-${ch.id}`}
                    type="button"
                    className={`nf-option-btn tv-drawer-ch ${isCurrent ? 'active' : ''}`}
                    onClick={() => {
                      const num = idx + 1;
                      const chLabel = `CH ${String(num).padStart(2, '0')}`;
                      const nextSess = {
                        ...activeSession,
                        tvSource: ch.source,
                        tvId: ch.id,
                        channelNumber: num,
                        channelLabel: chLabel,
                        channelLogo: ch.logo || '',
                        channelGroup: ch.group || 'En vivo',
                        title: ch.name,
                        episode_title: `${chLabel} · ${ch.group || 'TV'} · En vivo`,
                      };
                      lastSessionKeyRef.current = getSessionKey(nextSess);
                      setActiveSession(nextSess);
                      onPlayNext?.(nextSess);
                      closeSheetPanel();
                      triggerLiveOsd();
                    }}
                  >
                    <span className="tv-drawer-ch-num">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    {ch.logo ? (
                      <img
                        className="tv-drawer-ch-logo"
                        src={ch.logo}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <Tv size={16} />
                    )}
                    <span className="tv-drawer-ch-meta">
                      <span className="tv-drawer-ch-name">{ch.name}</span>
                      <span className="tv-drawer-ch-group">{ch.group || 'TV'}</span>
                    </span>
                    {isCurrent && <Check size={16} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Panel flotante de Velocidad */}
      {openSheet === 'speed' && (
        <div
          className="nf-sheet-backdrop"
          onClick={closeSheetPanel}
        >
          <div className="nf-sheet nf-sheet-compact" onClick={(e) => e.stopPropagation()}>
            <div className="nf-sheet-head">
              <h3>Velocidad de reproducción</h3>
              <button
                type="button"
                className="nf-sheet-close"
                onClick={closeSheetPanel}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="nf-speed-grid">
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className={`nf-speed-btn ${playbackRate === rate ? 'active' : ''}`}
                  onClick={() => {
                    setPlaybackRate(rate);
                    showHud(`Velocidad: ${rate}x`);
                    closeSheetPanel();
                  }}
                >
                  {rate === 1 ? '1x (Normal)' : `${rate}x`}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Panel flotante de Audio, Servidores, Calidad y Subtítulos */}
      {openSheet === 'audio' && (
        <div
          className="nf-sheet-backdrop"
          onClick={closeSheetPanel}
        >
          <div className="nf-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="nf-sheet-head">
              <div>
                <h3>Audio y servidores</h3>
                {provider && <div className="nf-sheet-sub">Fuente actual: {provider}</div>}
              </div>
              <button
                type="button"
                className="nf-sheet-close"
                onClick={closeSheetPanel}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>

            <div className="nf-sheet-body">
              <div className="nf-sheet-cols">
                {!isLive && (
                  <div className="nf-sheet-section">
                    <div className="nf-sheet-label">Audio (idioma)</div>
                    <div className="nf-sheet-options">
                      {(languages || []).map((l) => {
                        const active = lang === l.code;
                        return (
                          <button
                            key={l.code}
                            type="button"
                            className={`nf-option-btn ${active ? 'active' : ''}`}
                            onClick={() => handleSwitchLanguage(l.code)}
                          >
                            <span>{l.label_es || l.code}</span>
                            {active && <Check size={16} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="nf-sheet-section">
                  <div className="nf-sheet-label">Servidores y calidad</div>
                  <div className="nf-sheet-options">
                    {sources.map((src, idx) => {
                      const active = !useEmbed && idx === activeIdx;
                      return (
                        <button
                          key={src.url}
                          type="button"
                          className={`nf-option-btn ${active ? 'active' : ''}`}
                          onClick={() => handleSelectSource(idx)}
                        >
                          <span>{src.label || `Servidor ${idx + 1}`}</span>
                          {active && <Check size={16} />}
                        </button>
                      );
                    })}

                    {embeds.length > 0 && (
                      <button
                        type="button"
                        className={`nf-option-btn ${useEmbed ? 'active' : ''}`}
                        onClick={() => {
                          setUseEmbed(true);
                          setOpenSheet('');
                        }}
                      >
                        <span>Reproductor alternativo (embed)</span>
                        {useEmbed && <Check size={16} />}
                      </button>
                    )}

                    {!isLive && (
                      <button
                        type="button"
                        className="nf-option-btn nf-option-action"
                        onClick={handleNextProvider}
                      >
                        <span>Probar otro proveedor</span>
                        <RefreshCw size={15} />
                      </button>
                    )}
                  </div>

                  {!useEmbed && qualityLevels.length > 1 && (
                    <div className="nf-sheet-subsection">
                      <div className="nf-sheet-label">Calidad</div>
                      <div className="nf-sheet-pills">
                        <button
                          type="button"
                          className={`nf-pill-btn ${selectedQuality === -1 ? 'active' : ''}`}
                          onClick={() => handleQualityChange(-1)}
                        >
                          {activeTier > 0 ? `Auto (${labelForTier(activeTier)})` : 'Auto'}
                        </button>
                        {qualityLevels.map((q) => (
                          <button
                            key={q.index}
                            type="button"
                            className={`nf-pill-btn ${selectedQuality === q.index ? 'active' : ''}`}
                            onClick={() => handleQualityChange(q.index)}
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!useEmbed && qualityLevels.length <= 1 && activeTier > 0 && (
                    <div className="nf-sheet-meta">
                      Calidad detectada: <strong>{labelForTier(activeTier)}</strong>
                    </div>
                  )}
                </div>

                {!isLive && (
                  <div className="nf-sheet-section">
                    <div className="nf-sheet-label">
                      <Subtitles size={14} />
                      Subtítulos
                    </div>
                    <div className="nf-sheet-options">
                      {subsLoading ? (
                        <div className="nf-sheet-meta">Buscando subtítulos…</div>
                      ) : subsList.length === 0 ? (
                        <button
                          type="button"
                          className="nf-option-btn nf-option-action"
                          onClick={loadSubs}
                        >
                          <span>Sin subtítulos (Reintentar)</span>
                          <RefreshCw size={15} />
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className={`nf-option-btn ${activeSubUrl === '' ? 'active' : ''}`}
                            onClick={() => {
                              setActiveSubUrl('');
                              showHud('Subtítulos desactivados');
                              setOpenSheet('');
                              revealControls();
                            }}
                          >
                            <span>Desactivados</span>
                            {activeSubUrl === '' && <Check size={16} />}
                          </button>
                          {subsList.map((s) => {
                            const subUrl = `/api/subs/download?file_id=${s.file_id}`;
                            const active = activeSubUrl === subUrl;
                            return (
                              <button
                                key={s.file_id}
                                type="button"
                                className={`nf-option-btn ${active ? 'active' : ''}`}
                                onClick={() => {
                                  setActiveSubUrl(subUrl);
                                  showHud(`Subtítulos: ${s.label || s.language}`);
                                  setOpenSheet('');
                                  revealControls();
                                }}
                              >
                                <span>{s.label || s.language}</span>
                                {active && <Check size={16} />}
                              </button>
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

