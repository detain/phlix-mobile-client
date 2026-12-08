/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useSettingsStore.ts
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../theme/tokens';
import type { MobilePalette } from '../theme/serverTheme';

interface SettingsState {
  // Playback settings
  defaultQuality: string;
  autoplay: boolean;
  autoPlayNextEpisode: boolean;
  defaultSubtitleLanguage: string;
  defaultAudioLanguage: string;

  // Download settings
  downloadQuality: string;
  // S-data-05 (finding phlix-mobile-data-018): the former
  // `maxConcurrentDownloads` key + setter are RETIRED. Zero production
  // readers, zero UI callers — download concurrency has ONE source of truth,
  // the documented MAX_CONCURRENT_DOWNLOADS constant in DownloadService.
  // Same doctrine as showAdultContent above (M-MOBILE-33 "make it real or
  // remove it"): a knob no surface can reach is theater either way. Legacy
  // persisted blobs self-clean via sanitizeSettings' unknown-key drop.
  downloadPath: string;
  // M3 (deferred lane): the gate the removed theater key promised, now REAL —
  // netinfo is in the lock and DownloadService.processQueue() refuses to
  // start a download on a cellular connection while this is on.
  downloadOverWifiOnly: boolean;

  // App settings
  theme: 'dark' | 'light' | 'system';
  // S-mobile-once-38 (finding phlix-mobile-once-038): the SERVER-side theme
  // id (GET /themes vocabulary: built-in id or enabled plugin slug), stored
  // at /users/me/settings and mirrored here so the picker row survives a
  // restart before the first server read. This is NOT the legacy `theme`
  // field above (that is the local 'dark'|'light'|'system' preference the
  // web era left behind; its zero-readers status is a separate owned row,
  // not this step's invention). The mirror is device-global like serverUrl.
  serverTheme: string;
  // M-MOBILE-89 (review mobile__exploiter Minor 5, M-MOBILE-33 theater-switch
  // doctrine "make it real or remove it"): `showAdultContent` was persisted,
  // type-validated and read by NOTHING — zero UI, zero consumers, and actual
  // content restriction already lives server-side via per-profile
  // content_rating (ParentalControlsScreen). Removed rather than wired to a
  // client-side filter the server contract does not model; persisted blobs
  // self-clean via sanitizeSettings' unknown-key drop.
  enableNotifications: boolean;
  enableBiometricAuth: boolean;

  // Server settings
  serverUrl: string;
  serverName: string;

  // S-data-04 (phlix-mobile-data-023/-033): the persist-failure slot — the
  // settings mirror of downloadStore's `error`. NOT part of defaultSettings
  // on purpose: saveSettings persists an explicit field list and
  // sanitizeSettings whitelists against defaultSettings keys, so a transient
  // notice can never be written to, or resurrected from, the blob.
  error: string | null;

  // S-mobile-once-38: the LIVE resolved theme slots — same transient law as
  // `error` above (declared outside defaultSettings, never blob-persisted):
  // the palette is DERIVED state (theme id + gallery + package tokens), and
  // resurrecting a painted palette from a stale blob would render a theme
  // the server no longer authorises. themePalette starts at the tokens.ts
  // literals so the app paints correctly before any theme read lands.
  themePalette: MobilePalette;
  /** One-line disclosure when the stored theme cannot render (null = none). */
  serverThemeNote: string | null;
  /** Dark posture of the live palette (status-bar / chrome gates). */
  serverThemeDark: boolean;

  // Actions
  setDefaultQuality: (quality: string) => void;
  setAutoplay: (autoplay: boolean) => void;
  setAutoPlayNextEpisode: (autoplay: boolean) => void;
  setDefaultSubtitleLanguage: (language: string) => void;
  setDefaultAudioLanguage: (language: string) => void;
  setDownloadQuality: (quality: string) => void;
  setDownloadPath: (path: string) => void;
  setDownloadOverWifiOnly: (enabled: boolean) => void;
  setTheme: (theme: 'dark' | 'light' | 'system') => void;
  // S-mobile-once-38: writes the resolved theme state in ONE update (id +
  // live slots) and persists the id mirror. Never call per-slot — a torn
  // half-applied palette is exactly the artifact law this action exists to
  // prevent.
  setServerThemeState: (next: {
    serverTheme: string;
    themePalette: MobilePalette;
    serverThemeNote: string | null;
    serverThemeDark: boolean;
  }) => void;
  // S-mobile-once-38: sign-out door — drop the LIVE paint back to the boot
  // defaults so the next account never inherits the previous one's theme,
  // while the serverTheme id mirror (device-global, like serverUrl) stays.
  resetServerThemeLive: () => void;
  setEnableNotifications: (enable: boolean) => void;
  setEnableBiometricAuth: (enable: boolean) => void;
  setServerUrl: (url: string) => void;
  setServerName: (name: string) => void;
  loadSettings: () => Promise<void>;
  saveSettings: () => Promise<void>;
  // S-data-04 (phlix-mobile-data-033): returns the awaited removal — the
  // fire-and-forget void shape was the floating-promise bug itself.
  resetSettings: () => Promise<void>;
}

const SETTINGS_KEY = 'phlix_settings';

/** Whitelist for the typed `theme` union — the generic scalar check below is
 * not enough for it (every string is `typeof 'dark'`). M-MOBILE-31. */
const THEME_VALUES: readonly string[] = ['dark', 'light', 'system'];

/**
 * Keep only persisted keys that exist in `defaultSettings` AND carry a value
 * of the same primitive type (`theme` additionally whitelisted). Returns a
 * partial that is always safe to spread over the defaults.
 */
function sanitizeSettings(parsed: unknown): Partial<typeof defaultSettings> {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {};
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const fallback = (defaultSettings as Record<string, unknown>)[key];
    if (fallback === undefined || typeof value !== typeof fallback) {
      continue;
    }
    if (key === 'theme' && !THEME_VALUES.includes(value as string)) {
      continue;
    }
    safe[key] = value;
  }
  return safe as Partial<typeof defaultSettings>;
}

const defaultSettings = {
  defaultQuality: 'auto',
  autoplay: true,
  autoPlayNextEpisode: true,
  defaultSubtitleLanguage: 'en',
  defaultAudioLanguage: 'en',
  downloadQuality: 'high',
  // The former "Download over Wi-Fi only" key was REMOVED here (review
  // mobile__casualgamer #1, MAJORS queue M-MOBILE-01): zero consumers in the
  // download lane, and bare RN exposes no network-type API (no netinfo in
  // the lock). A gate needs a native connectivity module — separate feature
  // decision, not a lying toggle. Old persisted blobs simply lose the key at
  // sanitizeSettings (unknown-key drop, no migration).
  // M3 (deferred lane): the key is BACK as `downloadOverWifiOnly`, now REAL —
  // @react-native-community/netinfo is in the lock and DownloadService
  // .processQueue() consults utils/networkState before every start; queued
  // tasks wait and auto-start when the connection leaves cellular.
  downloadOverWifiOnly: true,
  downloadPath: '',
  theme: 'dark' as const,
  // S-mobile-once-38: server theme id mirror ('' = never chosen). A plain
  // string by design: sanitizeSettings' type check is the door, and an
  // unknown id is HONEST data (the resolver renders its disclosure note),
  // unlike the typed `theme` union above which whitelists via THEME_VALUES.
  serverTheme: '',
  enableNotifications: true,
  enableBiometricAuth: false,
  serverUrl: '',
  serverName: '',
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...defaultSettings,
  // S-data-04: declared here, deliberately NOT inside defaultSettings — see
  // the interface docblock (blob must never carry or revive the notice).
  error: null,
  // S-mobile-once-38: same transient law as `error` — live paint slots,
  // seeded to the boot defaults until a theme read lands.
  themePalette: colors,
  serverThemeNote: null,
  serverThemeDark: true,

  setDefaultQuality: (quality) => {
    set({ defaultQuality: quality });
    get().saveSettings();
  },
  setAutoplay: (autoplay) => {
    set({ autoplay });
    get().saveSettings();
  },
  setAutoPlayNextEpisode: (autoplay) => {
    set({ autoPlayNextEpisode: autoplay });
    get().saveSettings();
  },
  setDefaultSubtitleLanguage: (language) => {
    set({ defaultSubtitleLanguage: language });
    get().saveSettings();
  },
  setDefaultAudioLanguage: (language) => {
    set({ defaultAudioLanguage: language });
    get().saveSettings();
  },
  setDownloadQuality: (quality) => {
    set({ downloadQuality: quality });
    get().saveSettings();
  },
  setDownloadPath: (path) => {
    set({ downloadPath: path });
    get().saveSettings();
  },
  setDownloadOverWifiOnly: (enabled) => {
    set({ downloadOverWifiOnly: enabled });
    get().saveSettings();
    // The queue kick lives in DownloadService's store subscription (an
    // import here would circle back through DownloadService → settings).
  },
  setTheme: (theme) => {
    set({ theme });
    get().saveSettings();
  },
  setServerThemeState: (next) => {
    // ONE update for id + live slots (interface docblock), then persist the
    // id mirror; saveSettings' explicit list carries serverTheme and
    // deliberately omits the transient slots.
    set({
      serverTheme: next.serverTheme,
      themePalette: next.themePalette,
      serverThemeNote: next.serverThemeNote,
      serverThemeDark: next.serverThemeDark,
    });
    get().saveSettings();
  },
  resetServerThemeLive: () => {
    set({ themePalette: colors, serverThemeNote: null, serverThemeDark: true });
  },
  setEnableNotifications: (enable) => {
    set({ enableNotifications: enable });
    get().saveSettings();
  },
  setEnableBiometricAuth: (enable) => {
    set({ enableBiometricAuth: enable });
    get().saveSettings();
  },
  setServerUrl: (url) => {
    set({ serverUrl: url });
    get().saveSettings();
  },
  setServerName: (name) => {
    set({ serverName: name });
    get().saveSettings();
  },

  loadSettings: async () => {
    try {
      const data = await AsyncStorage.getItem(SETTINGS_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        // M-MOBILE-31 — shape-validate every persisted field before it can
        // reach state: a tampered/corrupted blob carrying e.g. a non-string
        // `serverUrl` used to survive the blind `{...defaultSettings, ...parsed}`
        // merge and throw inside `getServerRoot()` on EVERY subsequent API call
        // (parse-not-validate at the persistence boundary, same doctrine as the
        // WS wire parsers). Unknown keys and wrong-typed values fall back to
        // their defaults.
        set({ ...defaultSettings, ...sanitizeSettings(parsed) });
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  },

  saveSettings: async () => {
    try {
      const state = get();
      const settings = {
        defaultQuality: state.defaultQuality,
        autoplay: state.autoplay,
        autoPlayNextEpisode: state.autoPlayNextEpisode,
        defaultSubtitleLanguage: state.defaultSubtitleLanguage,
        defaultAudioLanguage: state.defaultAudioLanguage,
        downloadQuality: state.downloadQuality,
        downloadOverWifiOnly: state.downloadOverWifiOnly,
        downloadPath: state.downloadPath,
        theme: state.theme,
        // S-mobile-once-38: id mirror only — the resolved palette/note are
        // derived transient state (see the slots' interface docblock).
        serverTheme: state.serverTheme,
        enableNotifications: state.enableNotifications,
        enableBiometricAuth: state.enableBiometricAuth,
        serverUrl: state.serverUrl,
        serverName: state.serverName,
      };
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      // S-data-04 (phlix-mobile-data-023): a successful write means disk and
      // memory agree again, so retire any prior persist-failure notice.
      if (get().error !== null) {
        set({ error: null });
      }
    } catch (error) {
      // S-data-04 (phlix-mobile-data-023): console.error alone let every
      // autosave setter (setTheme, setServerUrl, …) report success on data
      // that never reached disk — a quota/IO failure silently lost settings
      // on the next kill. Surface it in the store `error` slot as well.
      console.error('Failed to save settings:', error);
      const reason = error instanceof Error ? error.message : String(error);
      set({ error: `Failed to save settings to device storage (${reason})` });
    }
  },

  resetSettings: async () => {
    // S-data-04 (phlix-mobile-data-033): the reset must reach disk. Await the
    // removal and catch a rejection into the store error slot — an un-awaited
    // removeItem floated as an unhandled rejection (RedBox in dev, silent in
    // prod). The in-memory reset still lands first so the UI reflects intent,
    // and it clears any earlier save-failure notice along with the blob.
    set({
      ...defaultSettings,
      error: null,
      // S-mobile-once-38: a reset drops the live paint too — the blob it
      // just cleared can no longer supply the id the palette came from.
      themePalette: colors,
      serverThemeNote: null,
      serverThemeDark: true,
    });
    try {
      await AsyncStorage.removeItem(SETTINGS_KEY);
    } catch (error) {
      console.error('Failed to clear settings:', error);
      const reason = error instanceof Error ? error.message : String(error);
      set({ error: `Failed to clear settings from device storage (${reason})` });
    }
  },
}));
