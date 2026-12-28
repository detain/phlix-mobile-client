/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useSettingsStore.subtitleDelay.test.ts
//
// S-monce-049 (finding phlix-mobile-once-066): the delay slot's persistence
// law — device-local like the four appearance fields, normalized at BOTH
// doors (the setter and the blob restore, web's reader discipline), and
// carried as an explicit key in the saveSettings field list.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettingsStore } from '../useSettingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const SETTINGS_KEY = 'phlix_settings';

describe('useSettingsStore — subtitle delay slot (S-monce-049)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    useSettingsStore.setState({ subtitleDelaySeconds: 0, error: null });
  });

  it('defaults to 0 (the neutral web value)', () => {
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(0);
  });

  it('the setter normalizes at the door and persists through saveSettings', async () => {
    useSettingsStore.getState().setSubtitleDelaySeconds(9001);
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(10);

    useSettingsStore.getState().setSubtitleDelaySeconds(-0.049999);
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(-0);

    // The setter is the sync void family (like setTheme): its persist rides
    // the S-mdata-020 writeChain — flush through the awaited door before
    // reading disk.
    await useSettingsStore.getState().saveSettings();
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    // JSON.stringify(-0) is "0" — the blob carries the neutral zero.
    expect(JSON.parse(raw as string).subtitleDelaySeconds).toBe(0);
  });

  it('a signed value survives the round trip (the acceptance scenario: −2 s)', async () => {
    useSettingsStore.getState().setSubtitleDelaySeconds(-2);
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(-2);
    await useSettingsStore.getState().saveSettings();

    useSettingsStore.setState({ subtitleDelaySeconds: 0 });
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(-2);
  });

  it('the restore door normalizes a tampered blob instead of dropping it', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ subtitleDelaySeconds: 999 }),
    );
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(10);

    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ subtitleDelaySeconds: 1.234 }),
    );
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(1.2);
  });

  it('a non-number blob value falls back to the default (generic typeof door)', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ subtitleDelaySeconds: 'soon' }),
    );
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(0);

    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ subtitleDelaySeconds: null }),
    );
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(0);
  });

  it('resetSettings returns the delay to neutral on disk and in memory', async () => {
    useSettingsStore.getState().setSubtitleDelaySeconds(3.5);
    await useSettingsStore.getState().resetSettings();
    expect(useSettingsStore.getState().subtitleDelaySeconds).toBe(0);
    expect(await AsyncStorage.getItem(SETTINGS_KEY)).toBeNull();
  });
});
