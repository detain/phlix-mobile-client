/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useSettingsStore.test.ts
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.

import fs from 'fs';
import path from 'path';
import { useSettingsStore } from '../useSettingsStore';
import { useDownloadStore } from '../../store/downloadStore';
import type { MediaItem } from '../../types/media';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('useSettingsStore', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    useSettingsStore.setState({
      defaultQuality: 'auto',
      autoplay: true,
      autoPlayNextEpisode: true,
      defaultSubtitleLanguage: 'en',
      defaultAudioLanguage: 'en',
      downloadQuality: 'high',
      downloadOverWifiOnly: true,
      downloadPath: '',
      theme: 'dark',
      enableNotifications: true,
      enableBiometricAuth: false,
      serverUrl: '',
      serverName: '',
      // S-data-04: the persist-failure notice is transient state — reset it
      // between tests like every other slot.
      error: null,
    });
  });

  describe('initial state', () => {
    it('has correct defaults', () => {
      const state = useSettingsStore.getState();
      expect(state.defaultQuality).toBe('auto');
      expect(state.autoplay).toBe(true);
      expect(state.autoPlayNextEpisode).toBe(true);
      expect(state.defaultSubtitleLanguage).toBe('en');
      expect(state.defaultAudioLanguage).toBe('en');
      expect(state.downloadQuality).toBe('high');
      expect(state.downloadOverWifiOnly).toBe(true);
      expect(state.downloadPath).toBe('');
      expect(state.theme).toBe('dark');
      expect(state.enableNotifications).toBe(true);
      expect(state.enableBiometricAuth).toBe(false);
      expect(state.serverUrl).toBe('');
      expect(state.serverName).toBe('');
    });
  });

  describe('playback setting setters (autosave)', () => {
    it('setDefaultQuality triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setDefaultQuality('1080p');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setAutoplay triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setAutoplay(false);
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setAutoPlayNextEpisode triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setAutoPlayNextEpisode(false);
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setDefaultSubtitleLanguage triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setDefaultSubtitleLanguage('es');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setDefaultAudioLanguage triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setDefaultAudioLanguage('es');
      expect(saveSpy).toHaveBeenCalled();
    });
  });

  describe('download setting setters (autosave)', () => {
    it('setDownloadQuality triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setDownloadQuality('low');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('the wifi-only setter EXISTS — M3 landed it back as a real gate (M-MOBILE-01 superseded)', () => {
      // The M-MOBILE-01 cure deleted the SETTER because nothing could read
      // network type. M3 (deferred lane) added netinfo and a live consumer,
      // so the setter is required again — its absence would be regression.
      expect(typeof useSettingsStore.getState().setDownloadOverWifiOnly).toBe('function');
    });

    it('the retired maxConcurrentDownloads knob stays OUT (S-data-05)', () => {
      // phlix-mobile-data-018: the setting + setter were dead state (no UI,
      // no production reader; DownloadService's constant is the cap). A write
      // path for an unreachable knob is the theater M-MOBILE-33 bans.
      const state = useSettingsStore.getState() as unknown as Record<string, unknown>;
      expect('maxConcurrentDownloads' in state).toBe(false);
      expect(state.setMaxConcurrentDownloads).toBeUndefined();
    });

    it('setDownloadPath triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setDownloadPath('/custom/path');
      expect(saveSpy).toHaveBeenCalled();
    });
  });

  describe('app setting setters (autosave)', () => {
    it('setTheme triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setTheme('light');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setEnableNotifications triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setEnableNotifications(false);
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setEnableBiometricAuth triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setEnableBiometricAuth(true);
      expect(saveSpy).toHaveBeenCalled();
    });
  });

  describe('server setting setters (autosave)', () => {
    it('setServerUrl triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setServerUrl('https://example.com');
      expect(saveSpy).toHaveBeenCalled();
    });

    it('setServerName triggers saveSettings', async () => {
      const saveSpy = jest.spyOn(useSettingsStore.getState(), 'saveSettings');
      useSettingsStore.getState().setServerName('My Server');
      expect(saveSpy).toHaveBeenCalled();
    });
  });

  describe('loadSettings', () => {
    it('loads settings from AsyncStorage', async () => {
      const savedSettings = {
        defaultQuality: '1080p',
        autoplay: false,
        theme: 'light' as const,
        serverUrl: 'https://myserver.com',
      };
      await AsyncStorage.setItem('phlix_settings', JSON.stringify(savedSettings));

      await useSettingsStore.getState().loadSettings();

      const state = useSettingsStore.getState();
      expect(state.defaultQuality).toBe('1080p');
      expect(state.autoplay).toBe(false);
      expect(state.theme).toBe('light');
      expect(state.serverUrl).toBe('https://myserver.com');
    });

    it('merges with defaults for missing keys', async () => {
      await AsyncStorage.setItem('phlix_settings', JSON.stringify({ theme: 'system' as const }));

      await useSettingsStore.getState().loadSettings();

      const state = useSettingsStore.getState();
      expect(state.theme).toBe('system');
      expect(state.defaultQuality).toBe('auto'); // default
      expect(state.autoplay).toBe(true); // default
    });

    it('handles missing stored data gracefully', async () => {
      // Ensure no data
      await AsyncStorage.removeItem('phlix_settings');

      // Should not throw
      await useSettingsStore.getState().loadSettings();

      // Should keep defaults
      const state = useSettingsStore.getState();
      expect(state.defaultQuality).toBe('auto');
    });

    it('handles corrupted JSON gracefully', async () => {
      await AsyncStorage.setItem('phlix_settings', 'not valid json {{{');

      // Should not throw
      await useSettingsStore.getState().loadSettings();

      // Should keep defaults
      expect(useSettingsStore.getState().defaultQuality).toBe('auto');
    });

    // M-MOBILE-31 — a tampered blob must not be able to poison the types the
    // API client relies on: `getServerRoot()` calls `.trim()` on serverUrl for
    // EVERY request, so a non-string surviving the restore took the whole
    // client down. Wrong-typed/unknown values fall back to defaults instead.
    it('drops wrong-typed and unknown fields on restore (M-MOBILE-31)', async () => {
      await AsyncStorage.setItem(
        'phlix_settings',
        JSON.stringify({
          serverUrl: { evil: true },
          autoplay: 'yes-please',
          defaultSubtitleLanguage: 42,
          theme: 'hot-pink',
          inventedKey: 'whatever',
          defaultQuality: '1080p',
        })
      );

      await useSettingsStore.getState().loadSettings();

      const state = useSettingsStore.getState();
      expect(state.serverUrl).toBe('');
      expect(state.autoplay).toBe(true);
      expect(state.defaultSubtitleLanguage).toBe('en');
      expect(state.theme).toBe('dark');
      expect((state as unknown as Record<string, unknown>).inventedKey).toBeUndefined();
      expect(state.defaultQuality).toBe('1080p'); // the one valid field survives
    });

    // S-data-05 (phlix-mobile-data-018) — storage-schema discipline: the key
    // left defaultSettings, so sanitizeSettings' unknown-key drop must purge
    // it from pre-retirement persisted blobs, and saveSettings must never
    // resurrect it. No migration code; the blob self-cleans.
    it('drops the retired maxConcurrentDownloads key from legacy blobs and never re-saves it', async () => {
      await AsyncStorage.setItem(
        'phlix_settings',
        JSON.stringify({ maxConcurrentDownloads: 7, theme: 'dark' as const }),
      );

      await useSettingsStore.getState().loadSettings();

      const state = useSettingsStore.getState() as unknown as Record<string, unknown>;
      expect(state.maxConcurrentDownloads).toBeUndefined();
      expect(state.theme).toBe('dark');

      await useSettingsStore.getState().saveSettings();
      const stored = JSON.parse((await AsyncStorage.getItem('phlix_settings'))!);
      expect(stored).not.toHaveProperty('maxConcurrentDownloads');
    });

    it('tolerates a non-object top-level blob (M-MOBILE-31)', async () => {
      await AsyncStorage.setItem('phlix_settings', JSON.stringify(['pwned']));

      await expect(useSettingsStore.getState().loadSettings()).resolves.toBeUndefined();
      expect(useSettingsStore.getState().serverUrl).toBe('');
    });

    // M-MOBILE-15: the autoPlayNextEpisode key is no longer inert (PlayerScreen
    // now reads it). Pin the persisted round-trip so a saved OFF survives a
    // reload, and confirm the load merge tolerates keys the store does not
    // know (forward-compat / other lanes' additions must never crash it).
    it('round-trips autoPlayNextEpisode=false through storage', async () => {
      await AsyncStorage.setItem('phlix_settings', JSON.stringify({ autoPlayNextEpisode: false }));

      await useSettingsStore.getState().loadSettings();

      expect(useSettingsStore.getState().autoPlayNextEpisode).toBe(false);
    });

    it('tolerates unknown persisted keys without throwing or losing defaults', async () => {
      await AsyncStorage.setItem(
        'phlix_settings',
        JSON.stringify({ some_future_key: 42, theme: 'dark' as const }),
      );

      await useSettingsStore.getState().loadSettings();

      const state = useSettingsStore.getState();
      expect(state.theme).toBe('dark'); // the known key applied
      expect(state.autoplay).toBe(true); // an untouched default still present
    });
  });

  describe('saveSettings', () => {
    it('persists current state to AsyncStorage', async () => {
      useSettingsStore.setState({
        defaultQuality: '4k',
        autoplay: false,
        theme: 'system',
      });

      await useSettingsStore.getState().saveSettings();

      const stored = await AsyncStorage.getItem('phlix_settings');
      const parsed = JSON.parse(stored!);
      expect(parsed.defaultQuality).toBe('4k');
      expect(parsed.autoplay).toBe(false);
      expect(parsed.theme).toBe('system');
    });

    it('handles AsyncStorage errors gracefully', async () => {
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('storage full'));

      // Should not throw
      await useSettingsStore.getState().saveSettings();

      // S-data-04 (phlix-mobile-data-023): "should not throw" was the ENTIRE
      // coverage — the failed write itself was invisible, so every autosave
      // setter reported success on data that never reached disk. A rejected
      // persist must surface in the store error slot, cause included.
      const error = useSettingsStore.getState().error;
      expect(error).toContain('Failed to save settings to device storage');
      expect(error).toContain('storage full');
    });

    it('a successful save retires a stale persist-failure notice (S-data-04)', async () => {
      useSettingsStore.setState({ error: 'Failed to save settings to device storage (earlier)' });

      await useSettingsStore.getState().saveSettings();

      // Disk and memory agree again — the notice must not haunt the slot.
      expect(useSettingsStore.getState().error).toBeNull();
    });

    it('the notice is transient state — never written into the persisted blob (S-data-04)', async () => {
      useSettingsStore.setState({ error: 'do not persist me', theme: 'light' });

      await useSettingsStore.getState().saveSettings();

      const stored = JSON.parse((await AsyncStorage.getItem('phlix_settings'))!);
      expect(stored).not.toHaveProperty('error');
      expect(stored.theme).toBe('light');
    });
  });

  describe('resetSettings', () => {
    it('resets to defaults and clears storage', async () => {
      useSettingsStore.setState({
        defaultQuality: '4k',
        theme: 'light',
        serverUrl: 'https://evil.com',
      });

      // S-data-04 (phlix-mobile-data-033): awaited now — the removal is PART
      // of the reset, not a side effect that may never settle.
      await useSettingsStore.getState().resetSettings();

      const state = useSettingsStore.getState();
      expect(state.defaultQuality).toBe('auto');
      expect(state.theme).toBe('dark');
      expect(state.serverUrl).toBe('');
      expect(state.error).toBeNull();

      const stored = await AsyncStorage.getItem('phlix_settings');
      expect(stored).toBeNull();
    });

    it('returns an awaitable promise — the floating-promise shape is gone (S-data-04)', () => {
      // Pre-cure, resetSettings returned void while firing an un-awaited,
      // uncaught removeItem: a rejection floated as an unhandled promise
      // rejection (RedBox in dev, silent data loss in prod). The signature
      // itself is the anti-regression pin: callers can never strand the
      // removal because they are handed the promise.
      const pending = useSettingsStore.getState().resetSettings();
      expect(pending).toBeInstanceOf(Promise);
      return pending;
    });

    it('catches a rejected removal into the error slot; the in-memory reset stands (S-data-04)', async () => {
      useSettingsStore.setState({ theme: 'light', error: null });
      (AsyncStorage.removeItem as jest.Mock).mockRejectedValueOnce(new Error('io failure'));

      // Awaiting must not reject — the catch lives inside (no unhandled
      // rejection, no caller-throw): the user's reset intent lands in memory
      // even though the disk clear failed.
      await useSettingsStore.getState().resetSettings();

      const state = useSettingsStore.getState();
      expect(state.theme).toBe('dark');
      expect(state.error).toContain('Failed to clear settings from device storage');
      expect(state.error).toContain('io failure');
    });

    it('a successful reset clears any earlier save-failure notice (S-data-04)', async () => {
      useSettingsStore.setState({ error: 'Failed to save settings to device storage (stale)' });

      await useSettingsStore.getState().resetSettings();

      expect(useSettingsStore.getState().error).toBeNull();
    });
  });

  // Review mobile__casualgamer #1 (MAJORS queue, M-MOBILE-01): five toggles
  // were settings theater. autoplay / autoPlayNextEpisode / biometric were
  // since genuinely consumed (cures under other rows — see fixlog); the
  // wifi-only toggle had ZERO consumers in the download lane and no network
  // type API exists in bare RN (no @react-native-community/netinfo in the
  // lock) — the honest minimal cure is to remove the lying toggle until a
  // real native connectivity gate ships. Push-label honesty: no FCM/APNs
  // registration exists anywhere; the toggle gates LOCAL notifications only
  // (real consumer landed with review mobile__crossfe M3 / M-MOBILE-06).
  describe('wifi-only toggle — M-MOBILE-01 theater, CURED REAL by M3 (deferred lane)', () => {
    it('a pre-M3 persisted blob carrying the key hydrates it (known boolean now)', async () => {
      // M-MOBILE-01 made this key UNKNOWN (dropped by sanitize). M3 re-added
      // it to defaultSettings, so an old blob's explicit boolean now passes
      // the type gate and is honored verbatim — including the OFF that was
      // theater when written. Key is not poison; it is law again.
      await AsyncStorage.setItem(
        'phlix_settings',
        JSON.stringify({ downloadOverWifiOnly: false, autoplay: false, theme: 'dark' })
      );
      await useSettingsStore.getState().loadSettings();
      const state = useSettingsStore.getState();
      expect(state.autoplay).toBe(false);
      expect(state.downloadOverWifiOnly).toBe(false);
    });

    it('the toggle is REAL: key + setter in the store, row in the UI, reader in the gate', () => {
      // Inverted M-MOBILE-01 permanent pin. The theater law ("an unwired
      // toggle must stay OUT") still holds as a principle — it just now
      // enforces the OPPOSITE direction: a wired toggle must stay IN.
      const screen = fs.readFileSync(
        path.resolve(__dirname, '../../screens/SettingsScreen.tsx'),
        'utf8'
      );
      const store = fs.readFileSync(
        path.resolve(__dirname, '../useSettingsStore.ts'),
        'utf8'
      );
      const downloader = fs.readFileSync(
        path.resolve(__dirname, '../../services/DownloadService.ts'),
        'utf8'
      );
      expect(screen).toContain('downloadOverWifiOnly');
      expect(store).toContain('downloadOverWifiOnly: true');
      // Anti-theater proof: the consumer exists and reads BOTH the setting
      // and the network probe — a switch nobody consumes is banned by law.
      expect(downloader).toContain('downloadOverWifiOnly');
      expect(downloader).toContain('isCellularNow');
    });

    it('the notifications row is honestly labeled — local notifee only, no push backend', () => {
      const screen = fs.readFileSync(
        path.resolve(__dirname, '../../screens/SettingsScreen.tsx'),
        'utf8'
      );
      // No push transport exists in this app (grep: no FCM/APNs registration)
      // — calling it "Push" lied. The row must stay, gating the real local
      // notifications lane wired by M-MOBILE-06.
      expect(screen).not.toContain('Push notifications');
      expect(screen).toContain("'Notifications',");
      expect(screen).toContain('value={enableNotifications}');
    });

    it('the OFF arm cancels the ongoing playback notification (review Minor 3)', () => {
      const screen = fs.readFileSync(
        path.resolve(__dirname, '../../screens/SettingsScreen.tsx'),
        'utf8'
      );
      // Pre-cure, flipping Notifications OFF mid-play left the pinned
      // "Now Playing" banner up: the player's update path early-returns on
      // the setting, so its dismiss arms never ran. The OFF intent itself
      // must cancel it. S-ui-22 re-anchored the window: the old inline
      // onValueChange body became the handleNotificationsToggle handler, so
      // the window is that whole handler (up to the next component-level
      // const declaration). The old '} else {' law keeps its meaning in the
      // early-return shape as `if (!next) {`: the OFF intent gates the arm,
      // and the cancel call rides inside that gate ahead of its early
      // `return;` — proving the cancel is OFF-only, never unconditional.
      const handler = screen.indexOf('const handleNotificationsToggle');
      expect(handler).toBeGreaterThan(-1);
      const arm = screen.slice(
        handler,
        screen.indexOf('\n  const ', handler + 1),
      );
      const gateAt = arm.indexOf('if (!next) {');
      expect(gateAt).toBeGreaterThanOrEqual(0);
      const offArm = arm.slice(gateAt, arm.indexOf('return;', gateAt));
      expect(offArm).toContain('setEnableNotifications(false);');
      expect(offArm).toContain('notificationService.cancelPlaybackNotification();');
    });
  });
});

// S-data-04 (phlix-mobile-data-023) — the download lane's share of the
// persist-failure law. Lives here (not downloadStore.test.ts) under this
// step's file set; cross-module law pins from this file are established
// precedent (it already reads DownloadService.ts / SettingsScreen.tsx).
describe('downloadStore persist-failure law (S-data-04)', () => {
  const makeItem = (): MediaItem => ({
    id: 'media-persist-1',
    name: 'Persist Movie',
    type: 'movie',
    overview: 'A movie for the persist law',
    poster_url: 'https://example.com/poster.jpg',
    year: 2026,
    runtime: 6000,
    genres: ['Test'],
  });

  beforeEach(() => {
    useDownloadStore.setState({
      tasks: {},
      isLoading: false,
      error: null,
      totalStorageUsed: 0,
    });
  });

  it('a rejected persist sets the store error slot with the cause — console.error is no longer the only trace', async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('quota exceeded'));

    await useDownloadStore.getState().persistTasks();

    const error = useDownloadStore.getState().error;
    expect(error).toContain('Failed to save downloads to device storage');
    expect(error).toContain('quota exceeded');
  });

  it('addDownload still hands back its task id on a failed persist, but the slot tells the truth (no silent success)', async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));

    const taskId = await useDownloadStore.getState().addDownload(makeItem());

    // The void-ish caller contract is unchanged…
    expect(taskId).toMatch(/^dl_/);
    expect(useDownloadStore.getState().tasks[taskId]).toBeDefined();
    // …but "success" no longer implies durability: the failure is visible.
    const error = useDownloadStore.getState().error;
    expect(error).toContain('Failed to save downloads to device storage');
    expect(error).toContain('disk full');
  });

  it('a later successful persist retires the stale notice', async () => {
    useDownloadStore.setState({ error: 'Failed to save downloads to device storage (earlier)' });

    await useDownloadStore.getState().persistTasks();

    expect(useDownloadStore.getState().error).toBeNull();
  });
});

// S-mdata-020 (phlix-mobile-data-028 + phlix-mobile-data-038) — the settings
// write side: ONE revision-chained save, and a strict setServerUrl door.
describe('useSettingsStore revision-chained save + URL door (S-mdata-020)', () => {
  // Drain the module-level writeChain: every link is a promise chain, so one
  // macrotask turn runs only after the whole pending microtask queue has.
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    useSettingsStore.setState({ theme: 'dark', serverUrl: '', serverName: '', error: null });
  });

  describe('write chain (mobile-data-028)', () => {
    it('overlapping saves serialize: the second write only starts after the first lands, in snapshot order', async () => {
      const setItem = AsyncStorage.setItem as jest.Mock;
      const started: string[] = [];
      let releaseFirst: () => void = () => {};
      const first = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      setItem
        .mockImplementationOnce((_key: string, val: string) => {
          started.push(JSON.parse(val).theme);
          return first;
        })
        .mockImplementationOnce((_key: string, val: string) => {
          started.push(JSON.parse(val).theme);
          return Promise.resolve();
        });

      useSettingsStore.getState().setTheme('light'); // rev N — hangs in flight
      useSettingsStore.getState().setTheme('system'); // rev N+1 — must WAIT

      await flush(); // let the chain's first link reach its write
      // Pre-cure both AsyncStorage writes raced; chained, only the first has
      // even been called while it is pending.
      expect(started).toEqual(['light']);

      releaseFirst();
      await flush();

      // Completion order equals snapshot order; the LAST write to reach disk
      // is the newer snapshot (the mocked links bypass the mock store, so the
      // payload order itself is the proof).
      expect(started).toEqual(['light', 'system']);
      expect(setItem).toHaveBeenCalledTimes(2);
      expect(JSON.parse(setItem.mock.calls[1][1]).theme).toBe('system');
    });

    it("an older write's success cannot heal a newer write's failure", async () => {
      const setItem = AsyncStorage.setItem as jest.Mock;
      let releaseOlder: () => void = () => {};
      const older = new Promise<void>((resolve) => {
        releaseOlder = resolve;
      });
      setItem
        .mockImplementationOnce(() => older) // rev N: slow, will SUCCEED
        .mockImplementationOnce(() => Promise.reject(new Error('newer write failed'))); // rev N+1: fails

      useSettingsStore.getState().setTheme('light'); // rev N
      useSettingsStore.getState().setTheme('system'); // rev N+1

      releaseOlder();
      await flush();

      // Pre-cure, the older success resolved AFTER the newer failure and its
      // unconditional "disk and memory agree" clear reported the divergence
      // as healed. Chained + revision-gated, the verdict is the last
      // revision's: the failure stands.
      const error = useSettingsStore.getState().error;
      expect(error).toContain('Failed to save settings to device storage');
      expect(error).toContain('newer write failed');
    });

    it('concurrent saves end with a single verdict matching the last revision (healed)', async () => {
      const setItem = AsyncStorage.setItem as jest.Mock;
      setItem
        .mockImplementationOnce(() => Promise.reject(new Error('older write failed'))) // rev N fails
        .mockImplementationOnce(() => Promise.resolve()); // rev N+1 succeeds

      useSettingsStore.getState().setTheme('light');
      useSettingsStore.getState().setTheme('system');
      await flush();

      // The older failure may transiently speak, but the LAST revision
      // healed: exactly one verdict remains, and it is the current one.
      expect(useSettingsStore.getState().error).toBeNull();
      expect(setItem).toHaveBeenCalledTimes(2);
    });

    it('a reset disarms an in-flight older save', async () => {
      const setItem = AsyncStorage.setItem as jest.Mock;
      let rejectOlder: (err: Error) => void = () => {};
      setItem.mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectOlder = reject;
          }),
      );

      useSettingsStore.getState().setTheme('light'); // rev N in flight
      const reset = useSettingsStore.getState().resetSettings(); // newest intent
      await flush(); // the link has now called setItem and handed us its rejecter
      rejectOlder(new Error('stale write failed'));
      await reset;

      // The stale failure lands AFTER the reset cleared the slot and the
      // blob — revision-gated, it must not re-wound the notice, and the
      // removal rode the chain behind it so disk stays cleared.
      expect(useSettingsStore.getState().error).toBeNull();
      expect(await AsyncStorage.getItem('phlix_settings')).toBeNull();
    });

    it('a reset landing INSIDE an in-flight save disarms that link too (verdict-time gate)', async () => {
      const setItem = AsyncStorage.setItem as jest.Mock;
      let rejectInFlight: (err: Error) => void = () => {};
      setItem.mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectInFlight = reject;
          }),
      );

      useSettingsStore.getState().setTheme('light'); // rev N queued
      await flush(); // rev N has STARTED: it is parked inside its own write

      // The reset lands in the await window — after the link began, before it
      // can answer. r1 (minor): a revision flag captured at link start is
      // already stale by verdict time here, so the older failure re-wounds the
      // slot this reset just cleared.
      const reset = useSettingsStore.getState().resetSettings();
      rejectInFlight(new Error('stale write failed'));
      await reset;

      expect(useSettingsStore.getState().error).toBeNull();
      expect(await AsyncStorage.getItem('phlix_settings')).toBeNull();
    });
  });

  describe('setServerUrl write door (mobile-data-038)', () => {
    it('defaults the scheme to https and strips trailing slashes at the setter', () => {
      useSettingsStore.getState().setServerUrl('  my.server.test  ');
      expect(useSettingsStore.getState().serverUrl).toBe('https://my.server.test');

      useSettingsStore.getState().setServerUrl('https://my.server.test:8096///');
      expect(useSettingsStore.getState().serverUrl).toBe('https://my.server.test:8096');
    });

    it('honours the explicit cleartext opt-in and persists the normalized value', async () => {
      // Audit-M6 law: http:// typed by hand stays http:// — never silently
      // upgraded; what the setter stores is what the blob carries.
      useSettingsStore.getState().setServerUrl('http://lan.test:8096');
      expect(useSettingsStore.getState().serverUrl).toBe('http://lan.test:8096');

      await flush();
      const stored = JSON.parse((await AsyncStorage.getItem('phlix_settings'))!);
      expect(stored.serverUrl).toBe('http://lan.test:8096');
    });

    it("the blank write stays the default lane (client.ts tiers aren't shadowed)", () => {
      useSettingsStore.getState().setServerUrl('https://x.test');
      useSettingsStore.getState().setServerUrl('');
      expect(useSettingsStore.getState().serverUrl).toBe('');
    });

    it('rejects non-URL writes at set time — state untouched, nothing persisted', () => {
      useSettingsStore.getState().setServerUrl('https://good.test');
      const setItem = AsyncStorage.setItem as jest.Mock;
      const callsBefore = setItem.mock.calls.length;

      // Foreign scheme: rejected, not silently re-prefixed.
      expect(() => useSettingsStore.getState().setServerUrl('ftp://nope.test')).toThrow(
        /unsupported scheme/,
      );
      // Unparseable (spaces) / empty-authority: rejected at the setter.
      expect(() => useSettingsStore.getState().setServerUrl('not a url at all')).toThrow(
        /not a valid server URL/,
      );
      expect(() => useSettingsStore.getState().setServerUrl('https://')).toThrow(
        /not a valid server URL/,
      );

      // The last good value stands — the bad writes never reached state…
      expect(useSettingsStore.getState().serverUrl).toBe('https://good.test');
      // …nor fired a save (the rejection is at the door, not per-request later).
      expect(setItem.mock.calls.length).toBe(callsBefore);
    });
  });
});
