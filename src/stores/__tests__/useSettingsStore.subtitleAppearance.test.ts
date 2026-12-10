/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useSettingsStore.subtitleAppearance.test.ts
//
// S-mobile-once-14 (finding phlix-mobile-once-032): the subtitle appearance
// controls must be REAL persisted state — the store is the single owner
// (AsyncSettings blob), sanitizeSettings is the READ door (unknown types and
// off-vocabulary enum/hex/range values drop to defaults, house M-MOBILE-31
// doctrine), and the setter is the only write door. The Android bridge
// applies the payload (S-mobile-once-14b); iOS's honest divergence is pinned
// in NativeAudioSelectionBoundary.test.ts, not here.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettingsStore } from '../useSettingsStore';
import {
  DEFAULT_SUBTITLE_APPEARANCE,
  SUBTITLE_FONT_SIZE_OPTIONS,
  SUBTITLE_BACKGROUND_MODES,
} from '../../native/types';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const SETTINGS_KEY = 'phlix_settings';

function resetAppearanceState() {
  useSettingsStore.setState({
    ...DEFAULT_SUBTITLE_APPEARANCE,
    error: null,
  });
}

describe('useSettingsStore — subtitle appearance (S-mobile-once-14)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    resetAppearanceState();
  });

  it('defaults are the documented neutral appearance', () => {
    const state = useSettingsStore.getState();
    expect(state.subtitleFontSize).toBe('normal');
    expect(state.subtitleFontColor).toBe('#FFFFFF');
    expect(state.subtitleBackgroundMode).toBe('none');
    expect(state.subtitleOffset).toBe(0);
  });

  it('the setter writes live state AND reaches disk (no floating promise)', async () => {
    await useSettingsStore.getState().setSubtitleAppearance({
      subtitleFontSize: 'large',
      subtitleFontColor: '#FFE100',
      subtitleBackgroundMode: 'box',
      subtitleOffset: 0.12,
    });
    const state = useSettingsStore.getState();
    expect(state.subtitleFontSize).toBe('large');
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw as string);
    expect(persisted.subtitleFontSize).toBe('large');
    expect(persisted.subtitleFontColor).toBe('#FFE100');
    expect(persisted.subtitleBackgroundMode).toBe('box');
    expect(persisted.subtitleOffset).toBe(0.12);
  });

  it('partial patches keep the untouched fields', async () => {
    await useSettingsStore
      .getState()
      .setSubtitleAppearance({ subtitleFontSize: 'xlarge' });
    await useSettingsStore
      .getState()
      .setSubtitleAppearance({ subtitleBackgroundMode: 'shadow' });
    const state = useSettingsStore.getState();
    expect(state.subtitleFontSize).toBe('xlarge');
    expect(state.subtitleBackgroundMode).toBe('shadow');
    expect(state.subtitleFontColor).toBe('#FFFFFF');
    expect(state.subtitleOffset).toBe(0);
  });

  it('rehydration admits a well-formed persisted blob', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        subtitleFontSize: 'small',
        subtitleFontColor: '#7FE7FF',
        subtitleBackgroundMode: 'box',
        subtitleOffset: 0.06,
      })
    );
    await useSettingsStore.getState().loadSettings();
    const state = useSettingsStore.getState();
    expect(state.subtitleFontSize).toBe('small');
    expect(state.subtitleFontColor).toBe('#7FE7FF');
    expect(state.subtitleBackgroundMode).toBe('box');
    expect(state.subtitleOffset).toBe(0.06);
  });

  it('the READ door rejects off-vocabulary enums, malformed colors and out-of-range offsets', async () => {
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        subtitleFontSize: 'gigantic',
        subtitleFontColor: 'red',
        subtitleBackgroundMode: 'blur',
        subtitleOffset: 9001,
      })
    );
    await useSettingsStore.getState().loadSettings();
    const state = useSettingsStore.getState();
    expect(state.subtitleFontSize).toBe(
      DEFAULT_SUBTITLE_APPEARANCE.subtitleFontSize
    );
    expect(state.subtitleFontColor).toBe(
      DEFAULT_SUBTITLE_APPEARANCE.subtitleFontColor
    );
    expect(state.subtitleBackgroundMode).toBe(
      DEFAULT_SUBTITLE_APPEARANCE.subtitleBackgroundMode
    );
    expect(state.subtitleOffset).toBe(DEFAULT_SUBTITLE_APPEARANCE.subtitleOffset);
  });

  it('a non-finite persisted offset drops like the type check it failed', async () => {
    // JSON has no Infinity literal, so this arms through the setter door:
    // persist writes exactly what the store holds, sanitize is the door the
    // blob re-entry must not survive. Hand-craft the blob instead.
    await AsyncStorage.setItem(
      SETTINGS_KEY,
      '{"subtitleOffset":null,"subtitleFontSize":7}'
    );
    await useSettingsStore.getState().loadSettings();
    const state = useSettingsStore.getState();
    expect(state.subtitleOffset).toBe(0);
    expect(state.subtitleFontSize).toBe('normal');
  });

  it('the picker vocabulary is the single source: option values cover the enum type', () => {
    expect(SUBTITLE_FONT_SIZE_OPTIONS.map((o) => o.value)).toEqual([
      'small',
      'normal',
      'large',
      'xlarge',
    ]);
    expect([...SUBTITLE_BACKGROUND_MODES]).toEqual(['none', 'shadow', 'box']);
    // Fractions are strictly increasing — the label order must match the
    // rendered size order (a shuffled table would lie to the user).
    const fractions = SUBTITLE_FONT_SIZE_OPTIONS.map(
      (o) => o.textHeightFraction
    );
    expect([...fractions].sort((a, b) => a - b)).toEqual(fractions);
  });
});
