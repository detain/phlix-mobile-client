/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/useSettingsStore.ts
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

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
    set({ ...defaultSettings, error: null });
    try {
      await AsyncStorage.removeItem(SETTINGS_KEY);
    } catch (error) {
      console.error('Failed to clear settings:', error);
      const reason = error instanceof Error ? error.message : String(error);
      set({ error: `Failed to clear settings from device storage (${reason})` });
    }
  },
}));
