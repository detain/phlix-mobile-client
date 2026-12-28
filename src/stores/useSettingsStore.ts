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
import {
  DEFAULT_SUBTITLE_APPEARANCE,
  SUBTITLE_FONT_SIZE_VALUES,
  SUBTITLE_BACKGROUND_MODES,
  SUBTITLE_COLOR_RE,
  SUBTITLE_OFFSET_MAX,
  type SubtitleAppearanceFields,
  type SubtitleBackgroundMode,
  type SubtitleFontSize,
} from '../native/types';
import { normalizeSubtitleDelaySeconds } from '../native/subtitleDelay';

interface SettingsState {
  // Playback settings
  defaultQuality: string;
  autoplay: boolean;
  autoPlayNextEpisode: boolean;
  // S-mnative-018 (finding mobile-native-019): the Home-button PiP parity
  // switch. iOS auto-enters picture-in-picture on background while Android's
  // onHostPause pauses — the owner ruling (n22, 2026-12-27) keeps the shipped
  // iOS posture as the DEFAULT (true) and hands viewers the choice (false =
  // pause on background, Android parity). Device-local like the subtitle
  // appearance slots: the /users/me/settings wire carries no PiP key and
  // inventing one breaches the contracts door. The Settings row renders on
  // iOS only (Android has no auto-enter-PiP API to gate — see types.ts).
  autoPictureInPicture: boolean;
  defaultSubtitleLanguage: string;
  defaultAudioLanguage: string;
  // S-mobile-once-14 (finding phlix-mobile-once-032): subtitle APPEARANCE —
  // device-local persisted style, forwarded to the live bridge arm
  // (setSubtitleStyle, S-mobile-once-14b — Android; the honest iOS divergence
  // is labeled in src/native/types.ts). Deliberately NOT server-mirrored
  // like the two language fields above: the /users/me/settings wire carries
  // no appearance keys, and inventing one breaches the contracts door.
  subtitleFontSize: SubtitleFontSize;
  subtitleFontColor: string;
  subtitleBackgroundMode: SubtitleBackgroundMode;
  subtitleOffset: number;
  // S-monce-049 (finding phlix-mobile-once-066): subtitle render DELAY in
  // seconds — the mobile twin of web's subtitleOffsetSeconds (S-ui-once-16):
  // positive = captions paint later than the audio, window ±10 s on a 0.1 s
  // grid (the law lives in src/native/subtitleDelay.ts, mirroring web's
  // captionRenderTime). Device-local like the four appearance fields above:
  // "syncs to the account default beside the language keys" needs a
  // /users/me/settings key the server whitelist does not carry, and
  // inventing one breaches the contracts door (the once-14 doctrine cited
  // verbatim above) — a PUT today would 200 and silently drop the value,
  // the exact theater class the estate deletes. The account half waits on a
  // server row; the wire envelope is unchanged here.
  subtitleDelaySeconds: number;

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
  // S-mnative-018: the PiP parity switch write door.
  setAutoPictureInPicture: (enabled: boolean) => void;
  setDefaultSubtitleLanguage: (language: string) => void;
  setDefaultAudioLanguage: (language: string) => void;
  // S-mobile-once-14: the single write door for the appearance fields —
  // patches a subset and persists through saveSettings itself. Awaitable
  // (unlike the sync void siblings) because the bridge-forwarding lane and
  // its tests must be able to observe the disk state.
  setSubtitleAppearance: (
    patch: Partial<Pick<SettingsState, SubtitleAppearanceFields>>,
  ) => Promise<void>;
  // S-monce-049 (finding phlix-mobile-once-066): the delay write door —
  // normalizes (clamp ±10 s, 0.1 s grid, non-finite → 0) at the setter, the
  // same write-door law setServerUrl applies: state can never hold an
  // off-scale delay, so the bridge and the row label always agree.
  setSubtitleDelaySeconds: (seconds: number) => void;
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
  // S-mdata-020 (phlix-mobile-data-038): the write door normalizes (default
  // https://, strip trailing slashes) and THROWS on non-http(s) writes — the
  // bad value never reaches state or the blob, so it cannot resurface as a
  // per-request failure later. '' clears to the client.ts default lane.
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
 * phlix-mobile-data-028 (S-mdata-020) — the ONE pending-write chain, on
 * downloadStore's writeChain law (src/store/downloadStore.ts:260-269): every
 * saveSettings() call takes its field snapshot synchronously at CALL time and
 * its AsyncStorage write runs at the back of this chain, so overlapping
 * fire-and-forget setters can never land an older blob after a newer one
 * (completion order equals snapshot order). Each link swallows its own errors
 * into the store `error` slot, so the chain never carries a rejected tail
 * that would wedge all later persists.
 */
let writeChain: Promise<void> = Promise.resolve();

/**
 * phlix-mobile-data-028 — the chain's revision counter, bumped synchronously
 * beside every queued save. Only the link still carrying the CURRENT revision
 * may report a verdict (clear or set the persist-error slot): once a newer
 * save is queued, an older write's agreement with disk is about a snapshot
 * the store has already moved past, so its success can no longer heal a newer
 * failure (nor its failure cry wolf about a write the newer one already
 * answered). The final verdict on the slot is always the LAST revision's.
 */
let saveRevision = 0;

/** A `<scheme>://` prefix on a server address (parse, never guess). */
const SERVER_URL_SCHEME_RE = /^([a-z][a-z0-9+.-]*):\/\//i;

/**
 * phlix-mobile-data-038 (S-mdata-020) — the serverUrl WRITE door, mirroring
 * sanitizeSettings's restore-door strictness on the other side of the
 * boundary. Before this, the setter persisted whatever it was handed: a bad
 * write survived until the NEXT request died inside getServerRoot() (playback
 * included) and kept dying on every one after it until the user retyped.
 * Now the setter is the last place a malformed address can die:
 * 1. '' stays '' — the default lane (client.ts tier fallthrough; LoginScreen
 *    MW-024's clear-write depends on it).
 * 2. Missing scheme → https:// — the audit-M6 law LoginScreen already applies
 *    at its own door: cleartext only by EXPLICIT opt-in, never by omission.
 * 3. A present but non-http(s) scheme is REJECTED, not silently re-prefixed
 *    (an `ftp://…` write is a mistake, not an https host).
 * 4. WHATWG parse must succeed with a non-empty hostname — spaces,
 *    out-of-range ports and empty authorities all die here.
 * 5. Trailing slashes are stripped at write time, so the blob holds exactly
 *    what resolveLoginRoot() would join anyway.
 * @throws on any write that cannot become a valid http(s) origin.
 */
function normalizeAndValidateServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return '';
  }
  const scheme = SERVER_URL_SCHEME_RE.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== 'http' && scheme !== 'https') {
    throw new Error(
      `setServerUrl: unsupported scheme "${scheme}://" — server URLs must be http:// or https://`,
    );
  }
  const withScheme = scheme === undefined ? `https://${trimmed}` : trimmed;
  try {
    if (new URL(withScheme).hostname === '') {
      throw new Error('empty host');
    }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `setServerUrl: "${trimmed}" is not a valid server URL (${reason})`,
    );
  }
  return withScheme.replace(/\/+$/, '');
}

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
    // S-mobile-once-14: the appearance fields ride the same whitelist door
    // as `theme` — enums are closed sets, colors are strict #RRGGBB, and the
    // offset is a bounded finite number (generic typeof passes NaN/Infinity).
    if (
      key === 'subtitleFontSize' &&
      !SUBTITLE_FONT_SIZE_VALUES.includes(value as string)
    ) {
      continue;
    }
    if (
      key === 'subtitleBackgroundMode' &&
      !(SUBTITLE_BACKGROUND_MODES as readonly string[]).includes(
        value as string,
      )
    ) {
      continue;
    }
    if (key === 'subtitleFontColor' && !SUBTITLE_COLOR_RE.test(value as string)) {
      continue;
    }
    if (
      key === 'subtitleOffset' &&
      (!Number.isFinite(value as number) ||
        (value as number) < 0 ||
        (value as number) > SUBTITLE_OFFSET_MAX)
    ) {
      continue;
    }
    // S-monce-049: the delay is the ONE persisted number whose restore door
    // NORMALIZES instead of dropping — web's reader law (usePreferencesStore
    // subtitleOffsetSeconds, S-ui-once-16): clamp ±10 s + 0.1 s quantize,
    // non-finite refuses to 0. A stored 999 MEANS "as late as the window
    // allows", not "corrupt, forget my setting"; the write door already
    // normalizes, so this only disciplines tampered/legacy blobs.
    if (key === 'subtitleDelaySeconds') {
      safe[key] = normalizeSubtitleDelaySeconds(value);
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
  // S-mnative-018: the shipped iOS posture is the default (true = auto-PiP),
  // so existing viewers see no behavior change; OFF is the Android-parity opt-in.
  autoPictureInPicture: true,
  defaultSubtitleLanguage: 'en',
  defaultAudioLanguage: 'en',
  // S-mobile-once-14: subtitle appearance slots (device-local; the sanitize
  // door whitelists enums/hex/bounded number, M-MOBILE-31 doctrine).
  subtitleFontSize: DEFAULT_SUBTITLE_APPEARANCE.subtitleFontSize,
  subtitleFontColor: DEFAULT_SUBTITLE_APPEARANCE.subtitleFontColor,
  subtitleBackgroundMode: DEFAULT_SUBTITLE_APPEARANCE.subtitleBackgroundMode,
  subtitleOffset: DEFAULT_SUBTITLE_APPEARANCE.subtitleOffset,
  // S-monce-049: the delay slot (device-local; web's neutral default too).
  subtitleDelaySeconds: 0,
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
  // S-mnative-018: plain boolean write door (typeof-gated by sanitizeSettings
  // on restore), persisted through the shared saveSettings path like every
  // other toggle.
  setAutoPictureInPicture: (enabled) => {
    set({ autoPictureInPicture: enabled });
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
  // S-mobile-once-14: the single appearance write door — patch a subset,
  // persist through the shared saveSettings path, surface persist failures
  // exactly like every other setter does (S-data-04 error slot).
  setSubtitleAppearance: async (patch) => {
    set({ ...patch });
    await get().saveSettings();
  },
  // S-monce-049: normalize at the door (interface docblock), then persist
  // through the shared saveSettings path like every other setter.
  setSubtitleDelaySeconds: (seconds) => {
    set({
      subtitleDelaySeconds: normalizeSubtitleDelaySeconds(seconds),
    });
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
    // phlix-mobile-data-038 (S-mdata-020): normalize + validate AT the setter,
    // mirroring sanitizeSettings's restore-door strictness on the write side.
    // A rejected write throws before `set` — the caller learns at set time
    // instead of every subsequent request dying inside getServerRoot().
    const next = normalizeAndValidateServerUrl(url);
    set({ serverUrl: next });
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
    // phlix-mobile-data-028 (S-mdata-020) — downloadStore's persistTasks law,
    // applied here: the snapshot is taken HERE, synchronously at call time
    // (exactly what the old body serialized before its first await), but the
    // write itself is appended to `writeChain` instead of racing every other
    // setter's write. The returned promise settles with THIS link, so the
    // awaited doors (setSubtitleAppearance, direct callers) still mean what
    // they always meant.
    const state = get();
    const settings = {
      defaultQuality: state.defaultQuality,
      autoplay: state.autoplay,
      autoPlayNextEpisode: state.autoPlayNextEpisode,
      // S-mnative-018: explicit persisted key (the saveSettings field list is
      // the write door — never a blob-wide spread).
      autoPictureInPicture: state.autoPictureInPicture,
      defaultSubtitleLanguage: state.defaultSubtitleLanguage,
      defaultAudioLanguage: state.defaultAudioLanguage,
      // S-mobile-once-14: appearance fields are explicit persisted keys —
      // the saveSettings field list is the write door (see the S-data-04
      // docblock above: never a blob-wide spread).
      subtitleFontSize: state.subtitleFontSize,
      subtitleFontColor: state.subtitleFontColor,
      subtitleBackgroundMode: state.subtitleBackgroundMode,
      subtitleOffset: state.subtitleOffset,
      // S-monce-049: explicit persisted key (same write-door law as the
      // appearance fields above — never a blob-wide spread).
      subtitleDelaySeconds: state.subtitleDelaySeconds,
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
    const payload = JSON.stringify(settings);
    const revision = ++saveRevision;
    const write = writeChain.then(async () => {
      // The chain serializes COMPLETION, so links already run oldest-first;
      // the revision gate is what makes "oldest" mean "current": once a newer
      // save (or a reset) has bumped the counter, this link's snapshot is
      // history and its verdict describes a divergence nobody holds any more.
      // Only the current revision may speak — heal or wound the slot. The
      // comparison runs at VERDICT time (after the write awaits), never from
      // a flag captured at link start: a reset or newer save queued while
      // this write is in flight must disarm it too (S-mdata-020 r1 minor —
      // a start-time flag described the world as it was when the link began,
      // so a reset landing mid-await let the older failure re-wound the slot
      // the reset had just cleared, contradicting the reset's comment).
      try {
        await AsyncStorage.setItem(SETTINGS_KEY, payload);
        if (revision === saveRevision) {
          // S-data-04 (phlix-mobile-data-023): a successful write means disk
          // and memory agree again, so retire any prior persist-failure
          // notice. S-mdata-020 narrowed it: only the LAST revision's
          // agreement is the truth the slot reports.
          if (get().error !== null) {
            set({ error: null });
          }
        }
      } catch (error) {
        // S-data-04 (phlix-mobile-data-023): console.error alone let every
        // autosave setter (setTheme, setServerUrl, …) report success on data
        // that never reached disk — a quota/IO failure silently lost settings
        // on the next kill. Surface it in the store `error` slot as well.
        console.error('Failed to save settings:', error);
        if (revision === saveRevision) {
          const reason = error instanceof Error ? error.message : String(error);
          set({ error: `Failed to save settings to device storage (${reason})` });
        }
      }
    });
    writeChain = write;
    return write;
  },

  resetSettings: async () => {
    // S-data-04 (phlix-mobile-data-033): the reset must reach disk. Await the
    // removal and catch a rejection into the store error slot — an un-awaited
    // removeItem floated as an unhandled rejection (RedBox in dev, silent in
    // prod). The in-memory reset still lands first so the UI reflects intent,
    // and it clears any earlier save-failure notice along with the blob.
    // phlix-mobile-data-028 (S-mdata-020): the reset is the NEWEST intent, so
    // it bumps the revision — any save still queued on the chain goes verdict-
    // silent (its success must not heal, and its failure must not re-wound,
    // the slot this reset just cleared) — and the removal rides the chain
    // BEHIND those pending writes, so an older blob can never land after the
    // clear it was supposed to erase.
    saveRevision += 1;
    set({
      ...defaultSettings,
      error: null,
      // S-mobile-once-38: a reset drops the live paint too — the blob it
      // just cleared can no longer supply the id the palette came from.
      themePalette: colors,
      serverThemeNote: null,
      serverThemeDark: true,
    });
    const removal = writeChain.then(async () => {
      try {
        await AsyncStorage.removeItem(SETTINGS_KEY);
      } catch (error) {
        console.error('Failed to clear settings:', error);
        const reason = error instanceof Error ? error.message : String(error);
        set({ error: `Failed to clear settings from device storage (${reason})` });
      }
    });
    writeChain = removal;
    return removal;
  },
}));
