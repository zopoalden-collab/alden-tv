import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Save,
  Server,
  SlidersHorizontal,
  Smartphone,
  Tv,
  User,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getNativeBridge, isTvMode } from '../lib/tvNav.js';

const APK_RELEASES_URL = 'https://github.com/zopoalden-collab/alden-tv/releases/latest';
const PREFS_STORAGE_KEY = 'alden_preferences';
const PROFILE_STORAGE_KEY = 'alden_profile';
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const AVATAR_COLORS = [
  '#e50914',
  '#2563eb',
  '#7c3aed',
  '#0891b2',
  '#059669',
  '#d97706',
  '#db2777',
  '#52525b',
];

const COUNTDOWN_OPTIONS = [3, 5, 8, 10, 12, 15, 20, 30];

const SUBTITLE_LANG_OPTIONS = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'Inglés' },
  { code: 'pt', label: 'Portugués' },
  { code: 'fr', label: 'Francés' },
  { code: 'ja', label: 'Japonés' },
  { code: 'ko', label: 'Coreano' },
  { code: '', label: 'Sin preferencia' },
];

const QUALITY_OPTIONS = [
  { value: 'auto', label: 'Automática (recomendada)' },
  { value: '1080p', label: 'Full HD (1080p)' },
  { value: '720p', label: 'HD (720p)' },
  { value: '480p', label: 'Ahorro de datos (480p)' },
];

const THEME_OPTIONS = [
  { value: 'obsidian', label: 'Obsidiana' },
  { value: 'midnight', label: 'Medianoche' },
  { value: 'cinema', label: 'Cine oscuro' },
];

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

const ERROR_MESSAGES = {
  invalid_avatar_url: 'Usa una URL http(s):// o una ruta local que empiece por /.',
  invalid_avatar_color: 'Introduce un color hexadecimal válido (ej. #e50914).',
  preferences_not_supported: 'Actualiza alden/library.py para guardar ajustes en el servidor.',
  profile_not_supported: 'Actualiza alden/library.py para guardar el perfil en el servidor.',
};

const FIELD_STYLE = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: 10,
  border: '1px solid rgba(255, 255, 255, 0.14)',
  background: 'rgba(10, 10, 14, 0.65)',
  color: '#f6f2f2',
  fontSize: '0.9rem',
  fontFamily: 'inherit',
  outline: 'none',
};

const LABEL_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: '0.84rem',
  color: 'var(--ink-secondary)',
};

const TOGGLE_ROW_STYLE = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '10px 12px',
  borderRadius: 10,
  border: '1px solid rgba(255, 255, 255, 0.08)',
  background: 'rgba(255, 255, 255, 0.03)',
  fontSize: '0.88rem',
  cursor: 'pointer',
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

function toFullHex(color, fallback = '#e50914') {
  const raw = String(color || '').trim();
  if (!HEX_COLOR_RE.test(raw)) return fallback;
  if (raw.length === 4) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  }
  return raw.toLowerCase();
}

function isValidAvatarUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.length > 500) return false;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  return /^https?:\/\//i.test(val);
}

async function jsonRequest(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { ok: false, error: 'invalid_json' };
  }
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error || '';
    throw err;
  }
  return data;
}

function formatError(err, fallback) {
  const code = err?.code || err?.message || '';
  return ERROR_MESSAGES[code] || fallback;
}

function StatusBadge({ ok, okLabel, failLabel }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        color: ok ? 'var(--success)' : 'var(--accent-bright)',
        fontWeight: 600,
        fontSize: '0.88rem',
      }}
    >
      {ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
      {ok ? okLabel : failLabel}
    </span>
  );
}

export default function SettingsView({
  health,
  languages,
  defaultLang,
  onDefaultLangChange,
  onProfileChange,
  onPreferencesChange,
}) {
  const mountedRef = useRef(true);
  const prefsFeedbackTimerRef = useRef(null);
  const profileFeedbackTimerRef = useRef(null);

  const defaultLangRef = useRef(defaultLang);
  const onDefaultLangChangeRef = useRef(onDefaultLangChange);
  const onProfileChangeRef = useRef(onProfileChange);
  const onPreferencesChangeRef = useRef(onPreferencesChange);

  useEffect(() => {
    defaultLangRef.current = defaultLang;
    onDefaultLangChangeRef.current = onDefaultLangChange;
    onProfileChangeRef.current = onProfileChange;
    onPreferencesChangeRef.current = onPreferencesChange;
  }, [defaultLang, onDefaultLangChange, onProfileChange, onPreferencesChange]);

  const [providers, setProviders] = useState(null);

  const [prefs, setPrefs] = useState(() => ({
    ...readStorageJson(PREFS_STORAGE_KEY, DEFAULT_PREFERENCES),
    ...(defaultLang ? { default_lang: defaultLang } : {}),
  }));
  const [prefsSupported, setPrefsSupported] = useState(
    health?.preferences_supported !== false
  );
  const [prefsStatus, setPrefsStatus] = useState({ state: 'idle', message: '' });

  const [savedProfile, setSavedProfile] = useState(() =>
    readStorageJson(PROFILE_STORAGE_KEY, DEFAULT_PROFILE)
  );
  const [profileDraft, setProfileDraft] = useState(() =>
    readStorageJson(PROFILE_STORAGE_KEY, DEFAULT_PROFILE)
  );
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [profileSupported, setProfileSupported] = useState(
    health?.profile_supported !== false
  );
  const [profileStatus, setProfileStatus] = useState({ state: 'idle', message: '' });

  const bridge = getNativeBridge();
  const isTv = isTvMode();
  let appVersion = '';
  let serverUrl = typeof window !== 'undefined' ? window.location.origin : '';
  if (bridge) {
    try {
      appVersion = bridge.getAppVersion?.() || '';
      serverUrl = bridge.getServerUrl?.() || serverUrl;
    } catch {
      /* noop */
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(prefsFeedbackTimerRef.current);
      clearTimeout(profileFeedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (health?.preferences_supported !== undefined) {
      setPrefsSupported(Boolean(health.preferences_supported));
    }
    if (health?.profile_supported !== undefined) {
      setProfileSupported(Boolean(health.profile_supported));
    }
  }, [health?.preferences_supported, health?.profile_supported]);

  useEffect(() => {
    let alive = true;
    api
      .providers()
      .then((res) => {
        if (alive) setProviders(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;

    const loadPreferences =
      typeof api.getPreferences === 'function'
        ? api.getPreferences()
        : jsonRequest('/api/preferences');

    loadPreferences
      .then((res) => {
        if (!alive || !res?.preferences) return;
        const merged = { ...DEFAULT_PREFERENCES, ...res.preferences };
        setPrefsSupported(true);
        setPrefs(merged);
        writeStorageJson(PREFS_STORAGE_KEY, merged);
        onPreferencesChangeRef.current?.(merged);
        if (
          Number(res.updated_at || 0) > 0 &&
          merged.default_lang &&
          merged.default_lang !== defaultLangRef.current
        ) {
          onDefaultLangChangeRef.current?.(merged.default_lang);
        }
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 501) setPrefsSupported(false);
      });

    const loadProfile =
      typeof api.getProfile === 'function'
        ? api.getProfile()
        : jsonRequest('/api/profile');

    loadProfile
      .then((res) => {
        if (!alive || !res?.profile) return;
        const prof = { ...DEFAULT_PROFILE, ...res.profile };
        setProfileSupported(true);
        setSavedProfile(prof);
        setProfileDraft(prof);
        setAvatarLoadError(false);
        writeStorageJson(PROFILE_STORAGE_KEY, prof);
        onProfileChangeRef.current?.(prof);
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 501) setProfileSupported(false);
      });

    return () => {
      alive = false;
    };
  }, []);

  const flashPrefsStatus = useCallback((state, message, autoClearMs = 0) => {
    clearTimeout(prefsFeedbackTimerRef.current);
    setPrefsStatus({ state, message });
    if (autoClearMs > 0) {
      prefsFeedbackTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setPrefsStatus({ state: 'idle', message: '' });
      }, autoClearMs);
    }
  }, []);

  const flashProfileStatus = useCallback((state, message, autoClearMs = 0) => {
    clearTimeout(profileFeedbackTimerRef.current);
    setProfileStatus({ state, message });
    if (autoClearMs > 0) {
      profileFeedbackTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setProfileStatus({ state: 'idle', message: '' });
      }, autoClearMs);
    }
  }, []);
  const handlePrefChange = useCallback(
    async (patch) => {
      const nextPrefs = { ...prefs, ...patch };
      setPrefs(nextPrefs);
      writeStorageJson(PREFS_STORAGE_KEY, nextPrefs);
      onPreferencesChangeRef.current?.(nextPrefs);

      if (!prefsSupported) {
        flashPrefsStatus('saved', 'Guardado en este dispositivo', 2200);
        return;
      }

      flashPrefsStatus('saving', 'Guardando…');
      try {
        const req =
          typeof api.savePreferences === 'function'
            ? api.savePreferences(patch)
            : jsonRequest('/api/preferences', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
              });
        const res = await req;
        if (!mountedRef.current) return;
        if (res?.preferences) {
          const synced = { ...DEFAULT_PREFERENCES, ...res.preferences };
          setPrefs(synced);
          writeStorageJson(PREFS_STORAGE_KEY, synced);
          onPreferencesChangeRef.current?.(synced);
        }
        flashPrefsStatus('saved', 'Sincronizado', 2200);
      } catch (err) {
        if (!mountedRef.current) return;
        if (err?.status === 501) {
          setPrefsSupported(false);
          flashPrefsStatus('saved', 'Guardado en este dispositivo', 2600);
          return;
        }
        flashPrefsStatus(
          'error',
          formatError(err, 'No se pudo sincronizar con el servidor.')
        );
      }
    },
    [flashPrefsStatus, prefs, prefsSupported]
  );

  const handleSelectDefaultLang = (code) => {
    onDefaultLangChange?.(code);
    handlePrefChange({ default_lang: code });
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const displayName = String(profileDraft.display_name || '').trim().slice(0, 60) || 'Alden';
    const avatarUrl = String(profileDraft.avatar_url || '').trim();
    const avatarColor = toFullHex(profileDraft.avatar_color);
    const bio = String(profileDraft.bio || '').trim().slice(0, 240);

    if (!isValidAvatarUrl(avatarUrl)) {
      flashProfileStatus('error', ERROR_MESSAGES.invalid_avatar_url);
      return;
    }

    const payload = {
      display_name: displayName,
      avatar_url: avatarUrl,
      avatar_color: avatarColor,
      bio,
    };

    if (!profileSupported) {
      const localProf = { ...savedProfile, ...payload, updated_at: Math.floor(Date.now() / 1000) };
      setSavedProfile(localProf);
      setProfileDraft(localProf);
      writeStorageJson(PROFILE_STORAGE_KEY, localProf);
      onProfileChangeRef.current?.(localProf);
      flashProfileStatus('saved', 'Guardado en este dispositivo', 2600);
      return;
    }

    flashProfileStatus('saving', 'Guardando perfil…');
    try {
      const req =
        typeof api.saveProfile === 'function'
          ? api.saveProfile(payload)
          : jsonRequest('/api/profile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
      const res = await req;
      if (!mountedRef.current) return;
      const synced = { ...DEFAULT_PROFILE, ...(res?.profile || payload) };
      setSavedProfile(synced);
      setProfileDraft(synced);
      setAvatarLoadError(false);
      writeStorageJson(PROFILE_STORAGE_KEY, synced);
      onProfileChangeRef.current?.(synced);
      flashProfileStatus('saved', 'Perfil guardado', 2400);
    } catch (err) {
      if (!mountedRef.current) return;
      if (err?.status === 501) {
        setProfileSupported(false);
        const localProf = { ...savedProfile, ...payload, updated_at: Math.floor(Date.now() / 1000) };
        setSavedProfile(localProf);
        setProfileDraft(localProf);
        writeStorageJson(PROFILE_STORAGE_KEY, localProf);
        onProfileChangeRef.current?.(localProf);
        flashProfileStatus('saved', 'Guardado en este dispositivo', 2600);
        return;
      }
      flashProfileStatus('error', formatError(err, 'No se pudo guardar el perfil.'));
    }
  };

  const profileDirty = useMemo(() => {
    const draftName = String(profileDraft.display_name || '').trim() || 'Alden';
    const savedName = String(savedProfile.display_name || '').trim() || 'Alden';
    return (
      draftName !== savedName ||
      String(profileDraft.avatar_url || '').trim() !== String(savedProfile.avatar_url || '').trim() ||
      toFullHex(profileDraft.avatar_color) !== toFullHex(savedProfile.avatar_color) ||
      String(profileDraft.bio || '').trim() !== String(savedProfile.bio || '').trim()
    );
  }, [profileDraft, savedProfile]);

  const activeLang = defaultLang || prefs.default_lang || 'es-MX';
  const avatarUrlTrim = String(profileDraft.avatar_url || '').trim();
  const showAvatarImage = Boolean(avatarUrlTrim) && isValidAvatarUrl(avatarUrlTrim) && !avatarLoadError;
  const avatarInitial = (String(profileDraft.display_name || '').trim() || 'A')[0].toUpperCase();
  const safeAvatarColor = toFullHex(profileDraft.avatar_color);
  const serverSyncOk = prefsSupported && profileSupported;

  return (
    <div className="page-pad">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ajustes y motor</h1>
          <p className="page-subtitle">
            Perfil, preferencias de reproducción, estado del servidor de Alden, app móvil/TV y proveedores.
          </p>
        </div>
      </div>

      <div className="settings-grid">
        <form className="settings-panel" onSubmit={handleSaveProfile}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <User size={18} color="var(--accent-bright)" />
            Perfil
          </h3>

          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: safeAvatarColor,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '1.3rem',
                overflow: 'hidden',
                flexShrink: 0,
                border: '2px solid rgba(255, 255, 255, 0.16)',
              }}
            >
              {showAvatarImage ? (
                <img
                  src={avatarUrlTrim}
                  alt={profileDraft.display_name || 'Perfil'}
                  onError={() => setAvatarLoadError(true)}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <span>{avatarInitial}</span>
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: '0.96rem' }}>
                {String(profileDraft.display_name || '').trim() || 'Alden'}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                {profileSupported ? 'Sincronizado en SQLite' : 'Guardado local en este dispositivo'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={LABEL_STYLE}>
              <span>Nombre visible</span>
              <input
                type="text"
                maxLength={60}
                value={profileDraft.display_name}
                onChange={(e) =>
                  setProfileDraft((prev) => ({ ...prev, display_name: e.target.value }))
                }
                placeholder="Alden"
                style={FIELD_STYLE}
              />
            </label>

            <label style={LABEL_STYLE}>
              <span>Biografía corta (opcional)</span>
              <textarea
                rows={2}
                maxLength={240}
                value={profileDraft.bio}
                onChange={(e) => setProfileDraft((prev) => ({ ...prev, bio: e.target.value }))}
                placeholder="Qué estás viendo o tus géneros favoritos..."
                style={{ ...FIELD_STYLE, resize: 'vertical', minHeight: 62 }}
              />
            </label>

            <label style={LABEL_STYLE}>
              <span>URL de avatar (opcional)</span>
              <input
                type="url"
                maxLength={500}
                value={profileDraft.avatar_url}
                onChange={(e) => {
                  setAvatarLoadError(false);
                  setProfileDraft((prev) => ({ ...prev, avatar_url: e.target.value }));
                }}
                placeholder="https://... o /avatar.png"
                style={FIELD_STYLE}
              />
            </label>

            <div style={LABEL_STYLE}>
              <span>Color del avatar</span>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                {AVATAR_COLORS.map((hex) => {
                  const active = safeAvatarColor === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setProfileDraft((prev) => ({ ...prev, avatar_color: hex }))}
                      aria-label={`Color ${hex}`}
                      aria-pressed={active}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        border: active ? '2px solid #fff' : '1px solid rgba(255,255,255,0.2)',
                        background: hex,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fff',
                        padding: 0,
                      }}
                    >
                      {active ? <Check size={14} strokeWidth={3} /> : null}
                    </button>
                  );
                })}
                <input
                  type="color"
                  aria-label="Color personalizado"
                  value={safeAvatarColor}
                  onChange={(e) =>
                    setProfileDraft((prev) => ({ ...prev, avatar_color: e.target.value }))
                  }
                  style={{
                    width: 34,
                    height: 28,
                    padding: 0,
                    border: '1px solid rgba(255,255,255,0.2)',
                    borderRadius: 6,
                    background: 'transparent',
                    cursor: 'pointer',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4, flexWrap: 'wrap' }}>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={profileStatus.state === 'saving' || (!profileDirty && profileStatus.state !== 'error')}
              >
                <Save size={14} />
                {profileStatus.state === 'saving' ? 'Guardando…' : 'Guardar perfil'}
              </button>
              {profileStatus.message && (
                <span
                  style={{
                    fontSize: '0.82rem',
                    color:
                      profileStatus.state === 'error'
                        ? 'var(--accent-bright)'
                        : profileStatus.state === 'saved'
                          ? 'var(--success)'
                          : 'var(--ink-secondary)',
                  }}
                >
                  {profileStatus.message}
                </span>
              )}
            </div>
          </div>
        </form>

        <div className="settings-panel">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={18} color="var(--accent-bright)" />
            Reproducción y subtítulos
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={TOGGLE_ROW_STYLE}>
              <span>Autoplay del siguiente episodio</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.autoplay_next)}
                onChange={(e) => handlePrefChange({ autoplay_next: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: 'var(--accent-bright)' }}
              />
            </label>

            <label style={LABEL_STYLE}>
              <span>Cuenta regresiva de autoplay</span>
              <select
                className="filter-select"
                style={{ width: '100%' }}
                value={String(prefs.autoplay_countdown_sec ?? 8)}
                onChange={(e) =>
                  handlePrefChange({ autoplay_countdown_sec: Number(e.target.value) })
                }
              >
                {COUNTDOWN_OPTIONS.map((sec) => (
                  <option key={sec} value={String(sec)}>
                    {sec} segundos
                  </option>
                ))}
              </select>
            </label>

            <label style={TOGGLE_ROW_STYLE}>
              <span>Activar subtítulos por defecto</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.subtitles_enabled)}
                onChange={(e) => handlePrefChange({ subtitles_enabled: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: 'var(--accent-bright)' }}
              />
            </label>

            <label style={LABEL_STYLE}>
              <span>Idioma preferido de subtítulos</span>
              <select
                className="filter-select"
                style={{ width: '100%' }}
                value={prefs.subtitle_lang ?? 'es'}
                onChange={(e) => handlePrefChange({ subtitle_lang: e.target.value })}
              >
                {SUBTITLE_LANG_OPTIONS.map((opt) => (
                  <option key={opt.code || 'none'} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label style={LABEL_STYLE}>
              <span>Calidad preferida</span>
              <select
                className="filter-select"
                style={{ width: '100%' }}
                value={prefs.quality || 'auto'}
                onChange={(e) => handlePrefChange({ quality: e.target.value })}
              >
                {QUALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <div style={LABEL_STYLE}>
              <span>Tema guardado</span>
              <div className="lang-picker">
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`chip ${(prefs.theme || 'obsidian') === opt.value ? 'active' : ''}`}
                    onClick={() => handlePrefChange({ theme: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label style={TOGGLE_ROW_STYLE}>
              <span>Modo TV Box rápido (menos animaciones)</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.fast_mode)}
                onChange={(e) => handlePrefChange({ fast_mode: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: 'var(--accent-bright)' }}
              />
            </label>

            <label style={TOGGLE_ROW_STYLE}>
              <span>Sonido sutil al mover el control</span>
              <input
                type="checkbox"
                checked={Boolean(prefs.dpad_sound)}
                onChange={(e) => handlePrefChange({ dpad_sound: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: 'var(--accent-bright)' }}
              />
            </label>

            {prefsStatus.message && (
              <div
                style={{
                  fontSize: '0.82rem',
                  color:
                    prefsStatus.state === 'error'
                      ? 'var(--accent-bright)'
                      : prefsStatus.state === 'saved'
                        ? 'var(--success)'
                        : 'var(--ink-secondary)',
                }}
              >
                {prefsStatus.message}
              </div>
            )}
          </div>
        </div>

        <div className="settings-panel">
          <h3>Estado del sistema</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
            <div>
              Servidor Python: <strong>{health?.python || '—'}</strong>
            </div>
            <div>
              Catálogo TMDB:{' '}
              <StatusBadge
                ok={Boolean(health?.tmdb_configured)}
                okLabel="Conectado"
                failLabel="Falta TMDB_API_KEY en .env"
              />
            </div>
            <div>
              OpenSubtitles:{' '}
              <StatusBadge
                ok={Boolean(health?.opensubtitles_configured)}
                okLabel="Activo"
                failLabel="Opcional (no configurado)"
              />
            </div>
            <div>
              Sincronización SQLite:{' '}
              <StatusBadge
                ok={serverSyncOk}
                okLabel="Activa"
                failLabel="Solo respaldo local"
              />
            </div>
            <div>
              Proveedores registrados:{' '}
              <strong>{providers?.count ?? health?.provider_count ?? 0}</strong>
            </div>
          </div>
        </div>

        <div className="settings-panel">
          <h3>Idioma de audio predeterminado</h3>
          <p style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)', marginTop: 0 }}>
            Alden separa cada idioma en su propia cadena de proveedores sin mezclar audios.
          </p>
          <div className="lang-picker">
            {(languages || []).map((l) => (
              <button
                key={l.code}
                type="button"
                className={`chip ${activeLang === l.code ? 'active' : ''}`}
                onClick={() => handleSelectDefaultLang(l.code)}
              >
                {l.label_es || l.code}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-panel">
          <h3>Alden TV · Aplicación</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-secondary)' }}>
              {isTv ? (
                <Tv size={16} color="var(--accent-bright)" />
              ) : (
                <Smartphone size={16} color="var(--accent-bright)" />
              )}
              <span>
                {bridge
                  ? `Alden TV ${appVersion ? `v${appVersion}` : ''} · Modo Android TV`
                  : 'Alden TV · Interfaz 10-foot para control remoto'}
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
              Servidor: {serverUrl}
            </div>
            <div className="hero-buttons" style={{ marginTop: 6 }}>
              {bridge?.openServerSettings ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => bridge.openServerSettings()}
                >
                  <Server size={14} />
                  Cambiar servidor
                </button>
              ) : (
                <a
                  className="btn btn-primary btn-sm"
                  href={APK_RELEASES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download size={14} />
                  Descargar APK Alden TV
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      {providers?.chains && (
        <div className="settings-panel">
          <h3>
            Cadenas de proveedores activas (<code>streams/registry.py</code>)
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 14 }}>
            {Object.entries(providers.chains).map(([langCode, list]) => (
              <div key={langCode}>
                <strong style={{ color: 'var(--accent-bright)' }}>
                  {langCode} ({list.length})
                </strong>
                <div className="provider-pills">
                  {list.map((name) => (
                    <span key={`${langCode}-${name}`} className="provider-pill">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

