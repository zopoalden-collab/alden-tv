const JSON_HEADERS = { 'Content-Type': 'application/json' };
const DEFAULT_TIMEOUT_MS = 20000;
const CATALOG_TIMEOUT_MS = 30000;
const STREAM_TIMEOUT_MS = 60000;

async function request(url, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal: externalSignal,
    headers,
    ...fetchOptions
  } = options;

  const controller = new AbortController();
  let timedOut = false;
  let timer = null;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  let res;
  let text;
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(headers || {}) },
      ...fetchOptions,
      signal: controller.signal,
    });
    text = await res.text();
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error('La solicitud tardó demasiado. Intenta de nuevo.');
      timeoutErr.name = 'TimeoutError';
      timeoutErr.code = 'timeout';
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }

  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { ok: false, error: 'invalid_json', raw: text.slice(0, 200) };
  }

  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error || '';
    err.payload = data;
    throw err;
  }

  return data;
}

function normalizeSeasonOrEpisode(value, fallback = 1) {
  if (value === undefined || value === null || value === '') return String(fallback);
  return String(value);
}

export const api = {
  health: (options) => request('/api/health', options),
  home: (options) => request('/api/home', { timeoutMs: CATALOG_TIMEOUT_MS, ...options }),
  newPopular: (page = 1, options) =>
    request(`/api/new-popular?page=${encodeURIComponent(page)}`, {
      timeoutMs: CATALOG_TIMEOUT_MS,
      ...options,
    }),
  clips: (page = 1, media = '', options) => {
    const qs = new URLSearchParams({ page: String(page ?? 1) });
    if (media) qs.set('media', String(media));
    return request(`/api/clips?${qs.toString()}`, {
      timeoutMs: CATALOG_TIMEOUT_MS,
      ...options,
    });
  },
  genres: (media = 'movie', options) =>
    request(`/api/genres?media=${encodeURIComponent(media)}`, options),
  discover: (
    {
      media = 'movie',
      genre = '',
      year = '',
      sort = 'popularity.desc',
      page = 1,
      anime = false,
      originalLanguage = '',
      originCountry = '',
      withoutGenres = '',
    } = {},
    options
  ) => {
    const qs = new URLSearchParams({
      media: String(media || 'movie'),
      sort: String(sort || 'popularity.desc'),
      page: String(page ?? 1),
      anime: anime ? '1' : '0',
    });
    if (genre !== '' && genre !== null && genre !== undefined) qs.set('genre', String(genre));
    if (year !== '' && year !== null && year !== undefined) qs.set('year', String(year));
    if (originalLanguage) qs.set('original_language', String(originalLanguage));
    if (originCountry) qs.set('origin_country', String(originCountry));
    if (withoutGenres) qs.set('without_genres', String(withoutGenres));
    return request(`/api/discover?${qs.toString()}`, {
      timeoutMs: CATALOG_TIMEOUT_MS,
      ...options,
    });
  },
  search: (q, page = 1, options) =>
    request(
      `/api/search?q=${encodeURIComponent(q ?? '')}&page=${encodeURIComponent(page ?? 1)}`,
      options
    ),
  title: (media, id, options) =>
    request(`/api/title/${encodeURIComponent(media)}/${encodeURIComponent(id)}`, options),
  season: (tvId, season, options) =>
    request(`/api/tv/${encodeURIComponent(tvId)}/season/${encodeURIComponent(season)}`, options),
  languages: (options) => request('/api/languages', options),
  providers: (options) => request('/api/providers', options),
  stream: (
    {
      media,
      id,
      lang = 'es-MX',
      season = 1,
      episode = 1,
      imdbId = '',
      fresh = false,
      exclude = [],
    },
    options
  ) => {
    const qs = new URLSearchParams({
      media: String(media || 'movie'),
      id: String(id),
      lang: String(lang || 'es-MX'),
      season: normalizeSeasonOrEpisode(season, 1),
      episode: normalizeSeasonOrEpisode(episode, 1),
    });
    if (imdbId) qs.set('imdb_id', String(imdbId));
    if (fresh) qs.set('fresh', '1');
    if (Array.isArray(exclude) && exclude.length) qs.set('exclude', exclude.join(','));
    return request(`/api/stream?${qs.toString()}`, {
      timeoutMs: STREAM_TIMEOUT_MS,
      ...options,
    });
  },
  prefetchStream: (
    { media = 'movie', id, tmdbId, lang = 'es-MX', season = 1, episode = 1 } = {},
    options
  ) => {
    const resolvedId = tmdbId ?? id;
    return request('/api/stream/prefetch', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        media,
        tmdb_id: resolvedId !== undefined && resolvedId !== null ? String(resolvedId) : '',
        lang,
        season: season === undefined || season === null || season === '' ? 1 : Number(season),
        episode: episode === undefined || episode === null || episode === '' ? 1 : Number(episode),
      }),
      ...options,
    });
  },
  subs: ({ tmdbId, imdbId = '', media = 'movie', season, episode, langs = 'es,en' }, options) => {
    const qs = new URLSearchParams({
      tmdb_id: String(tmdbId),
      media: String(media || 'movie'),
      langs: String(langs || 'es,en'),
    });
    if (imdbId) qs.set('imdb_id', String(imdbId));
    if (season !== undefined && season !== null && season !== '') {
      qs.set('season', String(season));
    }
    if (episode !== undefined && episode !== null && episode !== '') {
      qs.set('episode', String(episode));
    }
    return request(`/api/subs?${qs.toString()}`, options);
  },
  tvChannels: (refresh = false, options) =>
    request(`/api/tv/channels${refresh ? '?refresh=1' : ''}`, {
      timeoutMs: CATALOG_TIMEOUT_MS,
      ...options,
    }),
  tvResolve: (source, id, options) =>
    request(
      `/api/tv/resolve?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`,
      { timeoutMs: CATALOG_TIMEOUT_MS, ...options }
    ),
  library: (options) => request('/api/library', options),
  likes: (options) => request('/api/library/likes', options),
  toggleWatchlist: (item, options) =>
    request('/api/library/watchlist', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
      ...options,
    }),
  toggleLike: (item, options) =>
    request('/api/library/likes', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
      ...options,
    }),
  saveProgress: (item, options) =>
    request('/api/library/progress', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
      ...options,
    }),
  clearHistory: (media = '', tmdbId = '', options) => {
    const qs = new URLSearchParams();
    const cleanMedia = String(media || '').trim();
    const cleanId = tmdbId !== '' && tmdbId !== null && tmdbId !== undefined ? String(tmdbId).trim() : '';
    if (cleanMedia) qs.set('media', cleanMedia);
    if (cleanId) qs.set('tmdb_id', cleanId);
    return request(`/api/library/history${qs.toString() ? `?${qs.toString()}` : ''}`, {
      method: 'DELETE',
      ...options,
    });
  },
  getPreferences: (options) => request('/api/preferences', options),
  savePreferences: (patch, options) =>
    request('/api/preferences', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch || {}),
      ...options,
    }),
  getProfile: (options) => request('/api/profile', options),
  saveProfile: (profile, options) =>
    request('/api/profile', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(profile || {}),
      ...options,
    }),
};
