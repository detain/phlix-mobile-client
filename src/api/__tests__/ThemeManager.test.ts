/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/ThemeManager.test.ts
//
// S-mobile-once-38 (finding phlix-mobile-once-038): the theme door's API
// half. The store is the REAL useSettingsStore (AsyncStorage is the official
// jest mock from jest.setup.js) so these pins also prove setServerThemeState
// persists the id mirror and NEVER the transient render bundle.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { themeManager } from '../ThemeManager';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { colors } from '../../theme/tokens';
import { builtInPalette } from '../../theme/serverTheme';

jest.mock('../client', () => ({
  __esModule: true,
  default: { get: jest.fn(), put: jest.fn() },
}));

jest.mock('../UserManager', () => ({
  userManager: { getSettings: jest.fn(), updateSettings: jest.fn() },
}));

import { userManager } from '../UserManager';

const client = jest.requireMock('../client').default as {
  get: jest.Mock;
  put: jest.Mock;
};
const users = userManager as unknown as {
  getSettings: jest.Mock;
  updateSettings: jest.Mock;
};

function pluginTheme(overrides: Record<string, unknown> = {}) {
  return {
    id: 'acme-night',
    name: 'Acme Night',
    dark: true,
    extends: 'nocturne',
    tokens: { '--bg': '#101010' },
    source: 'phlix-plugin-acme-night-theme',
    builtIn: false,
    ...overrides,
  };
}

beforeEach(async () => {
  jest.clearAllMocks();
  await useSettingsStore.getState().resetSettings();
});

describe('listThemes — never rejects', () => {
  it('unwraps the {themes:[…]} envelope', async () => {
    client.get.mockResolvedValue({ themes: [pluginTheme()] });
    await expect(themeManager.listThemes()).resolves.toEqual([
      expect.objectContaining({ id: 'acme-night' }),
    ]);
    expect(client.get).toHaveBeenCalledWith('/themes');
  });

  it('a malformed body degrades to an empty gallery', async () => {
    client.get.mockResolvedValue({ themes: 'nope' });
    await expect(themeManager.listThemes()).resolves.toEqual([]);
  });

  it('a rejection (hub 404 / offline) degrades to an empty gallery', async () => {
    client.get.mockRejectedValue(new Error('404'));
    await expect(themeManager.listThemes()).resolves.toEqual([]);
  });
});

describe('getEffectiveThemeId', () => {
  it('mirrors the whitelisted string key', async () => {
    users.getSettings.mockResolvedValue({ theme: 'daylight' });
    await expect(themeManager.getEffectiveThemeId()).resolves.toBe('daylight');
  });

  it('non-string / absent theme reads as empty', async () => {
    users.getSettings.mockResolvedValue({ theme: 42 });
    await expect(themeManager.getEffectiveThemeId()).resolves.toBe('');
    users.getSettings.mockResolvedValue({});
    await expect(themeManager.getEffectiveThemeId()).resolves.toBe('');
  });

  it('a rejected read throws THROUGH (the caller owns the degrade)', async () => {
    users.getSettings.mockRejectedValue(new Error('offline'));
    await expect(themeManager.getEffectiveThemeId()).rejects.toThrow('offline');
  });
});

describe('persistTheme — one door, one key', () => {
  it('PUTs exactly the whitelisted single-key partial', async () => {
    users.updateSettings.mockResolvedValue(undefined);
    await themeManager.persistTheme('acme-night');
    expect(users.updateSettings).toHaveBeenCalledTimes(1);
    expect(users.updateSettings).toHaveBeenCalledWith({ theme: 'acme-night' });
  });

  it('a rejected write propagates (the caller reverts)', async () => {
    users.updateSettings.mockRejectedValue(new Error('400'));
    await expect(themeManager.persistTheme('ghost')).rejects.toThrow('400');
  });
});

describe('applyEffectiveTheme — the login door', () => {
  it('built-in id: no gallery fetch, palette + store update', async () => {
    users.getSettings.mockResolvedValue({ theme: 'nocturne' });
    await themeManager.applyEffectiveTheme();
    expect(client.get).not.toHaveBeenCalled();
    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('nocturne');
    expect(state.themePalette.appBackground).toBe(
      builtInPalette('nocturne').appBackground
    );
    expect(state.serverThemeNote).toBeNull();
    expect(state.serverThemeDark).toBe(true);
  });

  it('plugin id: fetches the gallery and layers the entry', async () => {
    users.getSettings.mockResolvedValue({ theme: 'acme-night' });
    client.get.mockResolvedValue({ themes: [pluginTheme()] });
    await themeManager.applyEffectiveTheme();
    expect(client.get).toHaveBeenCalledWith('/themes');
    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('acme-night');
    expect(state.themePalette.appBackground).toBe('#101010');
    expect(state.serverThemeNote).toBeNull();
  });

  it('server-missing id: Nocturne renders WITH the disclosure note', async () => {
    users.getSettings.mockResolvedValue({ theme: 'deleted-theme' });
    client.get.mockResolvedValue({ themes: [] });
    await themeManager.applyEffectiveTheme();
    const state = useSettingsStore.getState();
    expect(state.themePalette).toEqual(builtInPalette('nocturne'));
    expect(state.serverThemeNote).toContain('deleted-theme');
  });

  it('empty stored choice: boot defaults survive silently', async () => {
    users.getSettings.mockResolvedValue({});
    await themeManager.applyEffectiveTheme();
    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('');
    expect(state.themePalette).toBe(colors);
    expect(state.serverThemeNote).toBeNull();
  });

  it('a rejected settings read leaves the store UNTOUCHED (offline boot)', async () => {
    users.getSettings.mockRejectedValue(new Error('offline'));
    await themeManager.applyEffectiveTheme();
    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('');
    expect(state.themePalette).toBe(colors);
    expect(state.serverThemeNote).toBeNull();
  });

  it('a gallery fetch failure degrades to built-in resolution, never throws', async () => {
    users.getSettings.mockResolvedValue({ theme: 'acme-night' });
    client.get.mockRejectedValue(new Error('boom'));
    await themeManager.applyEffectiveTheme();
    const state = useSettingsStore.getState();
    // listThemes swallowed the failure → the id is not in the (empty) gallery
    // → the disclosure note renders instead of a crash.
    expect(state.serverTheme).toBe('acme-night');
    expect(state.serverThemeNote).toContain('acme-night');
  });

  it('persists the id mirror but NOT the transient bundle', async () => {
    users.getSettings.mockResolvedValue({ theme: 'midnight' });
    await themeManager.applyEffectiveTheme();
    const raw = await AsyncStorage.getItem('phlix_settings');
    expect(raw).not.toBeNull();
    const blob = JSON.parse(raw as string) as Record<string, unknown>;
    expect(blob.serverTheme).toBe('midnight');
    expect(blob.themePalette).toBeUndefined();
    expect(blob.serverThemeNote).toBeUndefined();
    expect(blob.serverThemeDark).toBeUndefined();
  });

  it('resetServerThemeLive repaints defaults but KEEPS the id mirror', async () => {
    users.getSettings.mockResolvedValue({ theme: 'midnight' });
    await themeManager.applyEffectiveTheme();
    useSettingsStore.getState().resetServerThemeLive();
    const state = useSettingsStore.getState();
    expect(state.themePalette).toBe(colors);
    expect(state.serverThemeNote).toBeNull();
    expect(state.serverTheme).toBe('midnight'); // device-global mirror survives
  });
});

// S-mdata-022 (finding phlix-mobile-data-019): the apply leg's generation
// guard. The token is captured before the reads and re-checked after the
// last await; a sign-out (runSignOutTeardown bumps the counter) landing
// mid-window must leave the NEW session's paint standing even when the
// stale leg resolves last — and the persisted serverTheme mirror
// (useSettingsStore saveSettings) must never see the abandoned id.
describe('applyEffectiveTheme — generation guard (S-mdata-022)', () => {
  it('a bump mid-flight drops the commit: store untouched, mirror clean', async () => {
    let releaseRead: (() => void) | undefined;
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    users.getSettings.mockImplementationOnce(async () => {
      await readGate;
      return { theme: 'nocturne' };
    });
    const staleLeg = themeManager.applyEffectiveTheme();
    themeManager.bumpApplyGeneration(); // the sign-out frame
    releaseRead?.();
    await staleLeg;
    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('');
    expect(state.themePalette).toBe(colors);
    expect(state.serverThemeNote).toBeNull();
  });

  it('sign-out→sign-in mid-window: stale leg landing LAST cannot repaint', async () => {
    let releaseOld: (() => void) | undefined;
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    users.getSettings
      .mockImplementationOnce(async () => {
        await oldGate;
        return { theme: 'midnight' }; // old account, slow read
      })
      .mockImplementationOnce(async () => ({ theme: 'daylight' })); // new account, fast

    const oldLeg = themeManager.applyEffectiveTheme();
    themeManager.bumpApplyGeneration(); // runSignOutTeardown fires
    await themeManager.applyEffectiveTheme(); // new session paints first
    releaseOld?.();
    await oldLeg; // stale leg lands LAST — must be dropped, not committed

    const state = useSettingsStore.getState();
    expect(state.serverTheme).toBe('daylight');
    expect(state.themePalette).toEqual(builtInPalette('daylight'));
    expect(state.serverThemeDark).toBe(false); // daylight: the one light built-in
    const raw = await AsyncStorage.getItem('phlix_settings');
    const blob = JSON.parse(raw as string) as Record<string, unknown>;
    // The persisted mirror carries the NEW id only — never poisoned.
    expect(blob.serverTheme).toBe('daylight');
  });

  it('a leg that sees no bump commits normally (guard is opt-out, not opt-in)', async () => {
    themeManager.bumpApplyGeneration(); // settle the counter first
    users.getSettings.mockResolvedValue({ theme: 'midnight' });
    await themeManager.applyEffectiveTheme();
    expect(useSettingsStore.getState().serverTheme).toBe('midnight');
  });
});
