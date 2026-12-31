import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from './lib/api.js';
import {
  dispatchBackHandler,
  focusElement,
  focusMainContent,
  setNavActiveTab,
} from './lib/tvNav.js';
import TvSidebar from './components/TvSidebar.jsx';
import TvTopBar from './components/TvTopBar.jsx';
import TvSearchView from './components/TvSearchView.jsx';
import TvFocusBanner from './components/TvFocusBanner.jsx';
import HeroSpotlight from './components/HeroSpotlight.jsx';
import HomeSkeleton from './components/HomeSkeleton.jsx';
import QuickMenuModal from './components/QuickMenuModal.jsx';
import ClipsView from './components/ClipsView.jsx';
import PosterCard from './components/PosterCard.jsx';
import DetailModal from './components/DetailModal.jsx';
import PlayerModal from './components/PlayerModal.jsx';
import LiveTVView from './components/LiveTVView.jsx';
import LibraryView from './components/LibraryView.jsx';
import SettingsView from './components/SettingsView.jsx';

const VALID_TABS = new Set([
  'home',
  'new_popular',
  'movie',
  'tv',
  'anime',
  'asia',
  'clips',
  'live',
  'search',
  'profile',
  'library',
  'settings',
]);
const VALID_ASIA_TABS = new Set(['kdrama', 'cdrama']);
const VALID_SORTS = new Set([
  'popularity.desc',
  'vote_average.desc',
  'primary_release_date.desc',
]);
const VALID_THEMES = new Set(['obsidian', 'midnight', 'cinema']);

const DEFAULT_LANG_KEY = 'alden_default_lang';
const PREFS_STORAGE_KEY = 'alden_preferences';
const PROFILE_STORAGE_KEY = 'alden_profile';

const DEFAULT_PREFERENCES = {
  default_lang: 'es-MX',
  autoplay_next: true,
  autoplay_countdown_sec: 8,
  subtitle_lang: 'es',
  subtitles_enabled: false,
  quality: 'auto',
  theme: 'obsidian',
  fast_mode: false,
  dpad_sound: false,
};

const DEFAULT_PROFILE = {
  id: 1,
  display_name: 'Alden',
  avatar_url: '',
  avatar_color: '#e50914',
  bio: '',
  updated_at: 0,
};

function readStorageJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* noop */
  }
}

function isAbortError(err) {
  return err?.name === 'AbortError';
}

function readInitialRoute() {
  try {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const rawTab = params.get('tab') || '';
    const tab = VALID_TABS.has(rawTab) ? rawTab : 'home';
    const rawAsia = params.get('asia') || '';
    const asiaTab = VALID_ASIA_TABS.has(rawAsia) ? rawAsia : 'kdrama';
    const genre = params.get('genre') || '';
    const year = params.get('year') || '';
    const rawSort = params.get('sort') || '';
    const sortBy = VALID_SORTS.has(rawSort) ? rawSort : 'popularity.desc';
    const parsedPage = Number.parseInt(params.get('page') || '1', 10);
    const safePage = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const searchQuery = tab === 'search' ? params.get('q') || '' : '';

    let detailTarget = null;
    const pathMatch = url.pathname.match(/^\/title\/(movie|tv)\/(\d+)\/?$/i);
    if (pathMatch) {
      const media = pathMatch[1].toLowerCase();
      const id = Number(pathMatch[2]);
      if (Number.isFinite(id) && id > 0) {
        detailTarget = { media, id, tmdb_id: id };
      }
    } else {
      const qMedia = (params.get('media') || '').toLowerCase();
      const qId = Number(params.get('id') || 0);
      if ((qMedia === 'movie' || qMedia === 'tv') && Number.isFinite(qId) && qId > 0) {
        detailTarget = { media: qMedia, id: qId, tmdb_id: qId };
      }
    }

    return {
      tab,
      asiaTab,
      genre,
      year,
      sortBy,
      page: ['movie', 'tv', 'anime', 'asia'].includes(tab) ? safePage : 1,
      newPopularPage: tab === 'new_popular' ? safePage : 1,
      searchQuery,
      detailTarget,
    };
  } catch {
    return {
      tab: 'home',
      asiaTab: 'kdrama',
      genre: '',
      year: '',
      sortBy: 'popularity.desc',
      page: 1,
      newPopularPage: 1,
      searchQuery: '',
      detailTarget: null,
    };
  }
}

function readDefaultLang() {
  try {
    const direct = localStorage.getItem(DEFAULT_LANG_KEY);
    if (direct) return direct;
    const savedPrefs = readStorageJson(PREFS_STORAGE_KEY, DEFAULT_PREFERENCES);
    return savedPrefs.default_lang || 'es-MX';
  } catch {
    return 'es-MX';
  }
}

function formatRemainingSubtitle(item, pct, isFinished) {
  const hasSeason =
    item.media === 'tv' && item.season !== undefined && item.season !== null;
  const sn = Number(item.season ?? 0);
  const ep = Number(item.episode || 1);
  const epLabel = hasSeason ? (sn === 0 ? `ESP E${ep}` : `T${sn} E${ep}`) : '';
  if (isFinished) {
    return epLabel ? `${epLabel} · Visto` : 'Visto';
  }
  const remSec = Math.max(0, Number(item.duration || 0) - Number(item.position || 0));
  const remMin = Math.ceil(remSec / 60);
  if (remMin > 0 && Number(item.duration || 0) > 60) {
    return epLabel ? `Quedan ${remMin} min · ${epLabel}` : `Quedan ${remMin} min`;
  }
  return epLabel ? `${epLabel} · ${pct}% visto` : `${pct}% visto`;
}

const CatalogRow = memo(function CatalogRow({
  row,
  onOpen,
  onOpenLink,
  emitHeroPreview = false,
}) {
  const scrollerRef = useRef(null);
  const scrollRafRef = useRef(0);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const isTop10 = row.style === 'top10';
  const showTitles = Boolean(row.show_titles);
  const items = row.items || [];

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const nextPrev = el.scrollLeft > 8;
    const nextNext = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setCanPrev((p) => (p === nextPrev ? p : nextPrev));
    setCanNext((n) => (n === nextNext ? n : nextNext));
  }, []);

  const onScroll = useCallback(() => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      updateArrows();
    });
  }, [updateArrows]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const raf = requestAnimationFrame(updateArrows);
    window.addEventListener('resize', updateArrows);
    return () => {
      cancelAnimationFrame(raf);
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      window.removeEventListener('resize', updateArrows);
    };
  }, [items.length, updateArrows]);

  const scrollByPage = (dir) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.round(el.clientWidth * 0.78),
      behavior: 'auto',
    });
  };

  return (
    <section
      className={`catalog-row ${showTitles ? 'has-titles' : ''} ${isTop10 ? 'is-top10-row' : ''}`}
    >
      <div className="row-head">
        {row.link ? (
          <button
            type="button"
            className="row-title-btn"
            onClick={() => onOpenLink(row.link)}
          >
            <span>{row.title}</span>
            <ChevronRight size={20} strokeWidth={2.5} aria-hidden="true" />
          </button>
        ) : (
          <h2 className="row-title">{row.title}</h2>
        )}
      </div>

      <div className="row-scroller-wrap">
        <div
          ref={scrollerRef}
          className={`row-scroll ${isTop10 ? 'is-top10' : 'is-standard'}`}
          onScroll={onScroll}
        >
          {items.map((item, idx) => (
            <PosterCard
              key={`${row.id}-${item.media}-${item.id}`}
              item={item}
              compact
              numbered={isTop10}
              rank={isTop10 ? idx + 1 : 0}
              showTitle={showTitles}
              showBrandMark={!isTop10}
              rowId={String(row.id)}
              colIdx={idx}
              emitHeroPreview={emitHeroPreview}
              onOpen={onOpen}
            />
          ))}
        </div>

        {canPrev && (
          <button
            type="button"
            className="row-chevron is-prev"
            onClick={() => scrollByPage(-1)}
            aria-label={`Anterior en ${row.title}`}
            tabIndex={-1}
          >
            <ChevronLeft size={22} strokeWidth={2.4} />
          </button>
        )}

        {canNext && (
          <button
            type="button"
            className="row-chevron is-next"
            onClick={() => scrollByPage(1)}
            aria-label={`Ver más en ${row.title}`}
            tabIndex={-1}
          >
            <ChevronRight size={22} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </section>
  );
});

export default function App() {
  const searchInputRef = useRef(null);
  const playReqIdRef = useRef(0);
  const libraryReqIdRef = useRef(0);
  const [initialRoute] = useState(() => readInitialRoute());

  const [tab, setTab] = useState(initialRoute.tab);
  const [asiaTab, setAsiaTab] = useState(initialRoute.asiaTab);
  const [health, setHealth] = useState(null);
  const [languages, setLanguages] = useState([]);
  const [defaultLang, setDefaultLang] = useState(() => readDefaultLang());
  const [preferences, setPreferences] = useState(() => ({
    ...readStorageJson(PREFS_STORAGE_KEY, DEFAULT_PREFERENCES),
    default_lang: readDefaultLang(),
  }));
  const [profile, setProfile] = useState(() =>
    readStorageJson(PROFILE_STORAGE_KEY, DEFAULT_PROFILE)
  );

  const [homeData, setHomeData] = useState(null);
  const [loadingHome, setLoadingHome] = useState(true);

  const [newPopularData, setNewPopularData] = useState({
    tmdb_configured: true,
    page: 1,
    total_pages: 1,
    results: [],
    rows: [],
  });
  const [newPopularPage, setNewPopularPage] = useState(initialRoute.newPopularPage);
  const [loadingNewPopular, setLoadingNewPopular] = useState(false);

  const [searchQuery, setSearchQuery] = useState(initialRoute.searchQuery);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [genres, setGenres] = useState([]);
  const [selectedGenre, setSelectedGenre] = useState(initialRoute.genre);
  const [selectedYear, setSelectedYear] = useState(initialRoute.year);
  const [sortBy, setSortBy] = useState(initialRoute.sortBy);
  const [page, setPage] = useState(initialRoute.page);
  const [discoverData, setDiscoverData] = useState({ results: [], total_pages: 1, page: 1 });
  const [loadingDiscover, setLoadingDiscover] = useState(false);

  const [library, setLibrary] = useState({ watchlist: [], likes: [], history: [] });
  const [detailTarget, setDetailTarget] = useState(initialRoute.detailTarget);
  const [playerSession, setPlayerSession] = useState(null);
  const [quickMenuState, setQuickMenuState] = useState(null);
  const liveChannelsRef = useRef([]);

  const refreshLibrary = useCallback(() => {
    const reqId = ++libraryReqIdRef.current;
    api
      .library()
      .then((res) => {
        if (reqId !== libraryReqIdRef.current || !res) return;
        setLibrary({
          watchlist: Array.isArray(res.watchlist) ? res.watchlist : [],
          likes: Array.isArray(res.likes) ? res.likes : [],
          history: Array.isArray(res.history) ? res.history : [],
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();

    api
      .health({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res) return;
        setHealth(res);
        setLanguages(Array.isArray(res.languages) ? res.languages : []);
      })
      .catch(() => {});

    refreshLibrary();

    api
      .home({ signal: controller.signal })
      .then((res) => {
        if (alive && res) setHomeData(res);
      })
      .catch((err) => {
        if (alive && !isAbortError(err)) {
          setHomeData({ tmdb_configured: false, rows: [] });
        }
      })
      .finally(() => {
        if (alive) setLoadingHome(false);
      });

    api
      .getPreferences({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res?.preferences) return;
        const merged = { ...DEFAULT_PREFERENCES, ...res.preferences };
        if (Number(res.updated_at || 0) > 0) {
          setPreferences(merged);
          writeStorageJson(PREFS_STORAGE_KEY, merged);
          if (merged.default_lang) {
            setDefaultLang(merged.default_lang);
          }
        } else {
          setPreferences((prev) => {
            const keepLang = { ...merged, default_lang: prev.default_lang || merged.default_lang };
            writeStorageJson(PREFS_STORAGE_KEY, keepLang);
            return keepLang;
          });
        }
      })
      .catch(() => {});

    api
      .getProfile({ signal: controller.signal })
      .then((res) => {
        if (!alive || !res?.profile) return;
        const merged = { ...DEFAULT_PROFILE, ...res.profile };
        setProfile(merged);
        writeStorageJson(PROFILE_STORAGE_KEY, merged);
      })
      .catch(() => {});

    return () => {
      alive = false;
      controller.abort();
    };
  }, [refreshLibrary]);

  useEffect(() => {
    try {
      localStorage.setItem(DEFAULT_LANG_KEY, defaultLang);
    } catch {
      /* noop */
    }
  }, [defaultLang]);

  useEffect(() => {
    try {
      const nextTheme = VALID_THEMES.has(preferences.theme) ? preferences.theme : 'obsidian';
      document.documentElement.dataset.theme = nextTheme;
      document.documentElement.dataset.fastMode = preferences.fast_mode ? 'on' : 'off';
      document.documentElement.dataset.tvSound = preferences.dpad_sound ? 'on' : 'off';
    } catch {
      /* noop */
    }
  }, [preferences.theme, preferences.fast_mode, preferences.dpad_sound]);

  useEffect(() => {
    setNavActiveTab(tab);
  }, [tab]);

  useEffect(() => {
    try {
      const params = new URLSearchParams();
      if (tab && tab !== 'home') {
        params.set('tab', tab);
      }
      if (tab === 'asia' && asiaTab !== 'kdrama') {
        params.set('asia', asiaTab);
      }
      if (['movie', 'tv', 'anime', 'asia'].includes(tab)) {
        if (selectedGenre && tab !== 'anime') params.set('genre', selectedGenre);
        if (selectedYear) params.set('year', selectedYear);
        if (sortBy && sortBy !== 'popularity.desc') params.set('sort', sortBy);
        if (page > 1) params.set('page', String(page));
      } else if (tab === 'new_popular' && newPopularPage > 1) {
        params.set('page', String(newPopularPage));
      } else if (tab === 'search' && searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      }
      if (detailTarget) {
        const media = detailTarget.media;
        const id = detailTarget.tmdb_id ?? detailTarget.id;
        if ((media === 'movie' || media === 'tv') && id) {
          params.set('media', media);
          params.set('id', String(id));
        }
      }
      const qs = params.toString();
      const nextUrl = qs ? `/?${qs}` : '/';
      const current = `${window.location.pathname}${window.location.search}`;
      if (current !== nextUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      /* noop */
    }
  }, [
    tab,
    asiaTab,
    selectedGenre,
    selectedYear,
    sortBy,
    page,
    newPopularPage,
    searchQuery,
    detailTarget,
  ]);

  useEffect(() => {
    const onPopState = () => {
      const next = readInitialRoute();
      setTab(next.tab);
      setAsiaTab(next.asiaTab);
      setSelectedGenre(next.genre);
      setSelectedYear(next.year);
      setSortBy(next.sortBy);
      setPage(next.page);
      setNewPopularPage(next.newPopularPage);
      setSearchQuery(next.searchQuery);
      setDetailTarget(next.detailTarget);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (tab === 'profile' || tab === 'library') {
      refreshLibrary();
    }
  }, [tab, refreshLibrary]);

  useEffect(() => {
    if (tab === 'search') {
      const timer = setTimeout(() => {
        const keyA = document.querySelector('.tv-kb-key[data-key="A"]');
        if (keyA) {
          focusElement(keyA, { scroll: false });
        }
      }, 60);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [tab]);

  const spotlights = useMemo(() => homeData?.spotlight || [], [homeData?.spotlight]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .search(q, 1, { signal: controller.signal })
        .then((res) => {
          if (alive) setSearchResults(Array.isArray(res?.results) ? res.results : []);
        })
        .catch((err) => {
          if (alive && !isAbortError(err)) setSearchResults([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 320);
    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  useEffect(() => {
    if (tab !== 'new_popular') return;
    let alive = true;
    const controller = new AbortController();
    setLoadingNewPopular(true);
    api
      .newPopular(newPopularPage, { signal: controller.signal })
      .then((res) => {
        if (alive && res) {
          setNewPopularData({
            tmdb_configured: res.tmdb_configured !== false,
            page: Number(res.page || newPopularPage),
            total_pages: Number(res.total_pages || 1),
            results: Array.isArray(res.results) ? res.results : [],
            rows: Array.isArray(res.rows) ? res.rows : [],
          });
        }
      })
      .catch((err) => {
        if (alive && !isAbortError(err)) {
          setNewPopularData({
            tmdb_configured: true,
            page: newPopularPage,
            total_pages: 1,
            results: [],
            rows: [],
          });
        }
      })
      .finally(() => {
        if (alive) setLoadingNewPopular(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [tab, newPopularPage]);

  useEffect(() => {
    if (!['movie', 'tv', 'anime', 'asia'].includes(tab)) return;
    let alive = true;
    const controller = new AbortController();
    const isAnime = tab === 'anime';
    const isAsia = tab === 'asia';
    const media = isAnime || isAsia ? 'tv' : tab;
    const isKdrama = isAsia && asiaTab === 'kdrama';
    const isCdrama = isAsia && asiaTab === 'cdrama';

    if (!isAnime) {
      api
        .genres(media, { signal: controller.signal })
        .then((res) => {
          if (!alive) return;
          const list = Array.isArray(res?.genres) ? res.genres : [];
          setGenres(isAsia ? list.filter((g) => String(g.id) !== '16') : list);
        })
        .catch((err) => {
          if (alive && !isAbortError(err)) setGenres([]);
        });
    } else {
      setGenres([]);
    }

    setLoadingDiscover(true);
    api
      .discover(
        {
          media,
          genre: isAnime ? '' : selectedGenre,
          year: selectedYear,
          sort: sortBy,
          page,
          anime: isAnime,
          originalLanguage: isKdrama ? 'ko' : '',
          originCountry: isCdrama ? 'CN|TW|HK' : '',
          withoutGenres: isAsia ? '16' : '',
        },
        { signal: controller.signal }
      )
      .then((res) => {
        if (alive && res) {
          setDiscoverData({
            results: Array.isArray(res.results) ? res.results : [],
            total_pages: Number(res.total_pages || 1),
            page: Number(res.page || page),
          });
        }
      })
      .catch((err) => {
        if (alive && !isAbortError(err)) {
          setDiscoverData({ results: [], total_pages: 1, page: 1 });
        }
      })
      .finally(() => {
        if (alive) setLoadingDiscover(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [tab, asiaTab, selectedGenre, selectedYear, sortBy, page]);

  const suggestedItems = useMemo(() => {
    const out = [];
    const seen = new Set();
    for (const row of homeData?.rows || []) {
      for (const item of row.items || []) {
        const key = `${item.media}:${item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
        if (out.length >= 18) return out;
      }
    }
    return out;
  }, [homeData]);

  const years = useMemo(
    () => Array.from({ length: 30 }, (_, i) => String(new Date().getFullYear() - i)),
    []
  );

  const handleDefaultLangChange = useCallback((nextLang) => {
    const code = String(nextLang || '').trim() || 'es-MX';
    setDefaultLang(code);
    setPreferences((prev) => {
      const updated = { ...prev, default_lang: code };
      writeStorageJson(PREFS_STORAGE_KEY, updated);
      return updated;
    });
  }, []);

  const handlePreferencesChange = useCallback((nextPrefs) => {
    if (!nextPrefs || typeof nextPrefs !== 'object') return;
    setPreferences((prev) => {
      const merged = { ...DEFAULT_PREFERENCES, ...prev, ...nextPrefs };
      writeStorageJson(PREFS_STORAGE_KEY, merged);
      return merged;
    });
  }, []);

  const handleProfileChange = useCallback((nextProfile) => {
    if (!nextProfile || typeof nextProfile !== 'object') return;
    setProfile((prev) => {
      const merged = { ...DEFAULT_PROFILE, ...prev, ...nextProfile };
      writeStorageJson(PROFILE_STORAGE_KEY, merged);
      return merged;
    });
  }, []);

  const openDirectPlayback = useCallback(
    async (item, options = {}) => {
      const reqId = ++playReqIdRef.current;
      const media = item?.media === 'tv' ? 'tv' : 'movie';
      const tmdbId = item?.tmdb_id ?? item?.id;
      if (!tmdbId) return;

      const rawSeason =
        options.season !== undefined && options.season !== null && options.season !== ''
          ? options.season
          : item?.season;
      const parsedSeason = Number(rawSeason);
      const sn =
        media === 'tv'
          ? rawSeason !== undefined &&
            rawSeason !== null &&
            rawSeason !== '' &&
            Number.isFinite(parsedSeason) &&
            parsedSeason >= 0
            ? parsedSeason
            : 1
          : 1;

      const rawEp =
        options.episode !== undefined && options.episode !== null && options.episode !== ''
          ? options.episode
          : item?.episode;
      const parsedEp = Number(rawEp);
      const ep = media === 'tv' ? (Number.isFinite(parsedEp) && parsedEp >= 1 ? parsedEp : 1) : 1;

      const lang = options.lang || item?.lang || defaultLang;
      const startAt = Number(options.startAt ?? 0) || 0;
      const epTitle =
        options.episode_title ??
        item?.episode_title ??
        (media === 'tv' ? (sn === 0 ? `ESP E${ep}` : `T${sn}:E${ep}`) : '');

      const baseSession = {
        media,
        tmdb_id: tmdbId,
        imdb_id: item?.imdb_id || '',
        title: item?.title || '',
        episode_title: epTitle,
        poster_path: item?.poster_path || '',
        backdrop_path: item?.backdrop_path || '',
        season: sn,
        episode: ep,
        lang,
        startAt,
      };

      if (media !== 'tv') {
        setPlayerSession(baseSession);
        return;
      }

      let episodes = [];
      try {
        const seasonData = await api.season(tmdbId, sn, { timeoutMs: 900 }).catch(() => null);
        if (Array.isArray(seasonData?.episodes)) {
          episodes = seasonData.episodes;
        }
      } catch {
        /* noop */
      }

      if (reqId !== playReqIdRef.current) return;
      const matched = episodes.find((e) => Number(e.episode_number) === ep);
      const formattedTitle =
        matched && matched.name
          ? `${sn === 0 ? `ESP E${ep}` : `T${sn}:E${ep}`} · ${matched.name}`
          : epTitle;

      setPlayerSession({
        ...baseSession,
        episode_title: formattedTitle,
        episodes,
      });
    },
    [defaultLang]
  );

  const handleResumeHistory = useCallback(
    (item) => {
      const pos = Number(item?.position || 0);
      const dur = Number(item?.duration || 0);
      const isFinished = dur > 0 && pos / dur >= 0.92;
      if (isFinished && item?.media === 'tv') {
        setDetailTarget(item);
        return;
      }
      openDirectPlayback(item, {
        season: item?.season,
        episode: item?.episode,
        episode_title: item?.episode_title || '',
        lang: item?.lang || defaultLang,
        startAt: isFinished ? 0 : pos,
      });
    },
    [defaultLang, openDirectPlayback]
  );

  const handleRemoveHistoryItem = useCallback(
    (item) => {
      const media = item?.media;
      const tmdbId = item?.tmdb_id ?? item?.id;
      if (!media || tmdbId === undefined || tmdbId === null || tmdbId === '') return;

      setLibrary((prev) => ({
        ...prev,
        history: (prev.history || []).filter(
          (h) => !(h.media === media && String(h.tmdb_id ?? h.id) === String(tmdbId))
        ),
      }));

      api
        .clearHistory(media, tmdbId)
        .then(() => refreshLibrary())
        .catch(() => refreshLibrary());
    },
    [refreshLibrary]
  );

  const handleNavigate = useCallback((nextTab) => {
    if (nextTab === 'search' && tab === 'search') {
      const keyA = document.querySelector('.tv-kb-key[data-key="A"]');
      if (keyA) focusElement(keyA, { scroll: false });
      return;
    }
    if (nextTab !== 'search') {
      setSearchQuery('');
    }
    setNavActiveTab(nextTab);
    setTab(nextTab);
    setSelectedGenre('');
    setSelectedYear('');
    setSortBy('popularity.desc');
    setPage(1);
    setNewPopularPage(1);
    window.scrollTo(0, 0);
    // Mover foco al contenido principal para que el riel lateral se contraiga suavemente
    setTimeout(() => focusMainContent({ preferRemembered: false }), 90);
  }, [tab]);

  const handleOpenRowLink = useCallback((link) => {
    if (!link?.tab) return;
    setSearchQuery('');
    setNavActiveTab(link.tab);
    setTab(link.tab);
    if (link.asiaTab) setAsiaTab(link.asiaTab);
    setSelectedGenre(link.genre || '');
    setSelectedYear('');
    setSortBy(link.sort || 'popularity.desc');
    setPage(1);
    setNewPopularPage(1);
    window.scrollTo(0, 0);
    setTimeout(() => focusMainContent({ preferRemembered: false }), 90);
  }, []);

  const handleOpenDetail = useCallback((t) => {
    setDetailTarget(t);
  }, []);

  const handleHeroPlay = useCallback(
    (heroItem) => {
      openDirectPlayback(heroItem, {
        season: 1,
        episode: 1,
        lang: defaultLang,
        startAt: 0,
      });
    },
    [defaultLang, openDirectPlayback]
  );

  const handleOpenLive = useCallback(() => {
    handleNavigate('live');
  }, [handleNavigate]);

  const handleOpenQuickMenu = useCallback((item, triggerEl) => {
    setQuickMenuState({ item, returnFocusEl: triggerEl || null });
  }, []);

  const handleCloseQuickMenu = useCallback(() => {
    setQuickMenuState(null);
  }, []);

  const handleClearHistory = useCallback(() => {
    setLibrary((prev) => ({ ...prev, history: [] }));
    api
      .clearHistory()
      .then(() => refreshLibrary())
      .catch(() => refreshLibrary());
  }, [refreshLibrary]);

  const handleChannelsChange = useCallback((list) => {
    if (Array.isArray(list)) {
      liveChannelsRef.current = list;
    }
  }, []);

  const buildLiveSession = useCallback((ch, list) => {
    const safeList = Array.isArray(list) ? list : liveChannelsRef.current || [];
    const idx = safeList.findIndex(
      (c) => String(c.source) === String(ch.source) && String(c.id) === String(ch.id)
    );
    const num = idx >= 0 ? idx + 1 : 1;
    const chLabel = `CH ${String(num).padStart(2, '0')}`;
    return {
      mode: 'live',
      tvSource: ch.source,
      tvId: ch.id,
      channelNumber: num,
      channelLabel: chLabel,
      channelLogo: ch.logo || '',
      channelGroup: ch.group || 'En vivo',
      channels: safeList,
      title: ch.name,
      episode_title: `${chLabel} · ${ch.group || 'TV'} · En vivo`,
      lang: 'es-MX',
    };
  }, []);

  const handlePlayChannel = useCallback(
    (ch, list) => {
      if (Array.isArray(list) && list.length > 0) {
        liveChannelsRef.current = list;
      }
      playReqIdRef.current += 1;
      setPlayerSession(buildLiveSession(ch, list));
    },
    [buildLiveSession]
  );

  const handleChannelStep = useCallback(
    (delta) => {
      if (!playerSession || playerSession.mode !== 'live') return false;
      const list = liveChannelsRef.current || playerSession.channels || [];
      if (list.length < 2) return false;
      const curIdx = list.findIndex(
        (c) =>
          String(c.source) === String(playerSession.tvSource) &&
          String(c.id) === String(playerSession.tvId)
      );
      const baseIdx = curIdx >= 0 ? curIdx : 0;
      const nextIdx = (baseIdx + delta + list.length) % list.length;
      const next = list[nextIdx];
      if (!next) return false;
      playReqIdRef.current += 1;
      setPlayerSession(buildLiveSession(next, list));
      return true;
    },
    [buildLiveSession, playerSession]
  );

  useEffect(() => {
    window.__aldenChannelStep = handleChannelStep;
    return () => {
      delete window.__aldenChannelStep;
    };
  }, [handleChannelStep]);

  const handlePlayFromClip = useCallback(
    (clip) => {
      openDirectPlayback(clip, {
        season: 1,
        episode: 1,
        lang: defaultLang,
        startAt: 0,
      });
    },
    [defaultLang, openDirectPlayback]
  );

  useEffect(() => {
    window.__aldenHandleBack = () => {
      // Primero delegar al stack LIFO (submenús de reproductor, tráiler, quick menu, bloqueo, etc.)
      if (dispatchBackHandler()) {
        return true;
      }
      if (playerSession) {
        playReqIdRef.current += 1;
        setPlayerSession(null);
        refreshLibrary();
        return true;
      }
      if (detailTarget) {
        setDetailTarget(null);
        return true;
      }
      if (tab === 'search' && searchQuery.trim()) {
        setSearchQuery('');
        return true;
      }
      if (tab !== 'home') {
        setNavActiveTab('home');
        setTab('home');
        setSearchQuery('');
        setSelectedGenre('');
        setSelectedYear('');
        setSortBy('popularity.desc');
        setPage(1);
        setNewPopularPage(1);
        window.scrollTo(0, 0);
        setTimeout(() => focusMainContent({ preferRemembered: true }), 90);
        return true;
      }
      return false;
    };
    return () => {
      delete window.__aldenHandleBack;
    };
  }, [playerSession, detailTarget, searchQuery, tab, refreshLibrary]);
  return (
    <div className="alden-tv-shell">
      <TvSidebar activeTab={tab} profile={profile} onNavigate={handleNavigate} />
      <TvTopBar activeTab={tab} />

      <main id="tv-main" className="alden-tv-main">
        {tab === 'search' ? (
          <TvSearchView
            searchInputRef={searchInputRef}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searching={searching}
            searchResults={searchResults}
            suggestedItems={suggestedItems}
            onOpenTitle={(t) => setDetailTarget(t)}
          />
        ) : tab === 'clips' ? (
          <ClipsView
            library={library}
            onOpenTitle={(t) => setDetailTarget(t)}
            onPlayTitle={handlePlayFromClip}
            onLibraryChange={refreshLibrary}
          />
        ) : tab === 'home' ? (
          loadingHome ? (
            <HomeSkeleton />
          ) : (
            <>
              <HeroSpotlight
                spotlights={spotlights}
                fallbackHero={homeData?.hero || null}
                active={tab === 'home'}
                paused={Boolean(detailTarget || playerSession || quickMenuState)}
                onPlay={handleHeroPlay}
                onOpenDetail={handleOpenDetail}
                onOpenLive={handleOpenLive}
              />

              <div className="rows-wrap">
                {library.history?.length > 0 && (
                  <section className="catalog-row is-continue-row">
                    <div className="row-head">
                      <h2 className="row-title">Continuar viendo</h2>
                    </div>
                    <div className="row-scroll is-continue">
                      {library.history.slice(0, 12).map((item, idx) => {
                        const pct =
                          item.duration > 0 ? Math.round((item.position / item.duration) * 100) : 0;
                        const isFinished = pct >= 92;
                        const subtitle = formatRemainingSubtitle(item, pct, isFinished);

                        return (
                          <PosterCard
                            key={`hist-${item.media}-${item.tmdb_id ?? item.id}-${item.season ?? 0}-${item.episode ?? 0}`}
                            item={item}
                            compact
                            landscape
                            progressPct={pct}
                            subtitle={subtitle}
                            rowId="continue"
                            colIdx={idx}
                            emitHeroPreview
                            actionLabel={
                              isFinished && item.media === 'tv'
                                ? `Abrir ${item.title}`
                                : `Reanudar ${item.title}`
                            }
                            onOpen={handleResumeHistory}
                            onQuickMenu={handleOpenQuickMenu}
                          />
                        );
                      })}
                    </div>
                  </section>
                )}

                {(homeData?.rows || []).length > 0 ? (
                  (homeData.rows || []).map((row) => (
                    <CatalogRow
                      key={row.id}
                      row={row}
                      emitHeroPreview
                      onOpen={handleOpenDetail}
                      onOpenLink={handleOpenRowLink}
                    />
                  ))
                ) : (
                  <div className="empty-state" style={{ margin: '48px 16px' }}>
                    No se pudo cargar el catálogo en este momento. Revisa tu conexión o la clave de TMDB en el servidor.
                  </div>
                )}
              </div>
            </>
          )
        ) : tab === 'new_popular' ? (
          <div className="page-pad has-top-pills">
            <div className="page-header">
              <div>
                <h1 className="page-title">Nuevo y popular</h1>
                <p className="page-subtitle">
                  Tendencias de la semana, estrenos recientes, series en emisión y próximos lanzamientos.
                </p>
              </div>
            </div>

            {loadingNewPopular ? (
              <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
                <div className="spinner" />
              </div>
            ) : newPopularPage === 1 && newPopularData.rows?.length > 0 ? (
              <div className="rows-wrap is-embedded">
                {newPopularData.rows.map((row) => (
                  <CatalogRow
                    key={row.id}
                    row={row}
                    onOpen={handleOpenDetail}
                    onOpenLink={handleOpenRowLink}
                  />
                ))}
              </div>
            ) : newPopularData.results?.length === 0 ? (
              <div className="empty-state">No se encontraron estrenos en esta página.</div>
            ) : (
              <div className="poster-grid">
                {newPopularData.results.map((item) => (
                  <PosterCard
                    key={`np-${item.media}-${item.id}`}
                    item={item}
                    onOpen={handleOpenDetail}
                  />
                ))}
              </div>
            )}

            {!loadingNewPopular && newPopularData.total_pages > 1 && (
              <div className="pagination">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={newPopularPage <= 1}
                  onClick={() => {
                    setNewPopularPage((p) => Math.max(1, p - 1));
                    window.scrollTo(0, 0);
                  }}
                >
                  <ChevronLeft size={16} />
                  Anterior
                </button>
                <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                  Página {newPopularPage} de {newPopularData.total_pages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={newPopularPage >= newPopularData.total_pages}
                  onClick={() => {
                    setNewPopularPage((p) => Math.min(newPopularData.total_pages, p + 1));
                    window.scrollTo(0, 0);
                  }}
                >
                  Siguiente
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        ) : ['movie', 'tv', 'anime', 'asia'].includes(tab) ? (
          <div className="page-pad has-top-pills">
            <div className="page-header">
              <div>
                <h1 className="page-title">
                  {tab === 'movie'
                    ? 'Películas'
                    : tab === 'tv'
                      ? 'Series'
                      : tab === 'anime'
                        ? 'Anime'
                        : 'Asia'}
                </h1>
                <p className="page-subtitle">
                  {tab === 'asia'
                    ? asiaTab === 'kdrama'
                      ? 'K-Drama · Series coreanas por género, año y popularidad.'
                      : 'C-Drama · Series chinas, taiwanesas y de Hong Kong por género, año y popularidad.'
                    : 'Explora por género, año u orden de popularidad.'}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <select
                  className="filter-select"
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrar por año"
                >
                  <option value="">Todos los años</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <select
                  className="filter-select"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Ordenar títulos"
                >
                  <option value="popularity.desc">Más populares</option>
                  <option value="vote_average.desc">Mejor valoradas</option>
                  <option value="primary_release_date.desc">Más recientes</option>
                </select>
              </div>
            </div>

            {tab === 'asia' && (
              <div className="filters-bar" role="tablist" aria-label="Categorías de Asia">
                <button
                  type="button"
                  role="tab"
                  aria-selected={asiaTab === 'kdrama'}
                  className={`chip ${asiaTab === 'kdrama' ? 'active' : ''}`}
                  onClick={() => {
                    setAsiaTab('kdrama');
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  K-Drama
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={asiaTab === 'cdrama'}
                  className={`chip ${asiaTab === 'cdrama' ? 'active' : ''}`}
                  onClick={() => {
                    setAsiaTab('cdrama');
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  C-Drama
                </button>
              </div>
            )}

            {genres.length > 0 && (
              <div className="filters-bar">
                <button
                  type="button"
                  className={`chip ${selectedGenre === '' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedGenre('');
                    setPage(1);
                  }}
                >
                  Todos
                </button>
                {genres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`chip ${String(selectedGenre) === String(g.id) ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedGenre(String(g.id));
                      setPage(1);
                    }}
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}

            {loadingDiscover ? (
              <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
                <div className="spinner" />
              </div>
            ) : discoverData.results?.length === 0 ? (
              <div className="empty-state">No se encontraron títulos con estos filtros.</div>
            ) : (
              <>
                <div className="poster-grid">
                  {(discoverData.results || []).map((item) => (
                    <PosterCard
                      key={`${item.media}-${item.id}`}
                      item={item}
                      onOpen={handleOpenDetail}
                    />
                  ))}
                </div>

                {discoverData.total_pages > 1 && (
                  <div className="pagination">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo(0, 0);
                      }}
                    >
                      <ChevronLeft size={16} />
                      Anterior
                    </button>
                    <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                      Página {page} de {discoverData.total_pages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page >= discoverData.total_pages}
                      onClick={() => {
                        setPage((p) => Math.min(discoverData.total_pages, p + 1));
                        window.scrollTo(0, 0);
                      }}
                    >
                      Siguiente
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : tab === 'live' ? (
          <LiveTVView
            onPlayChannel={handlePlayChannel}
            onChannelsChange={handleChannelsChange}
          />
        ) : tab === 'profile' || tab === 'library' ? (
          <LibraryView
            library={library}
            profile={profile}
            onOpenTitle={(t) => setDetailTarget(t)}
            onClearHistory={handleClearHistory}
            onNavigate={handleNavigate}
          />
        ) : (
          <SettingsView
            health={health}
            languages={languages}
            defaultLang={defaultLang}
            onDefaultLangChange={handleDefaultLangChange}
            onProfileChange={handleProfileChange}
            onPreferencesChange={handlePreferencesChange}
          />
        )}
      </main>

      <footer className="alden-tv-footer">
        <span>Alden TV · Edición Smart TV y Android TV</span>
        <span>
          Catálogo impulsado por la API de TMDB (sin afiliación). Motor de streams bajo licencia MIT.
        </span>
      </footer>

      <TvFocusBanner blocked={Boolean(detailTarget || playerSession || quickMenuState)} />

      {quickMenuState?.item && (
        <QuickMenuModal
          item={quickMenuState.item}
          returnFocusEl={quickMenuState.returnFocusEl}
          onClose={handleCloseQuickMenu}
          onPlay={handleResumeHistory}
          onInfo={handleOpenDetail}
          onRemove={handleRemoveHistoryItem}
        />
      )}

      {detailTarget && (
        <DetailModal
          target={detailTarget}
          languages={languages}
          defaultLang={defaultLang}
          onClose={() => setDetailTarget(null)}
          onSelectTitle={(next) => setDetailTarget(next)}
          onWatchlistChange={refreshLibrary}
          onLikesChange={refreshLibrary}
          onPlay={(session) => {
            playReqIdRef.current += 1;
            setDetailTarget(null);
            setPlayerSession(session);
          }}
        />
      )}

      {playerSession && (
        <PlayerModal
          session={playerSession}
          languages={languages}
          preferences={preferences}
          onChannelStep={handleChannelStep}
          onClose={() => {
            playReqIdRef.current += 1;
            setPlayerSession(null);
            refreshLibrary();
          }}
          onProgressSaved={refreshLibrary}
          onPlayNext={(nextSess) => {
            playReqIdRef.current += 1;
            setPlayerSession(nextSess);
            refreshLibrary();
          }}
        />
      )}
    </div>
  );
}

