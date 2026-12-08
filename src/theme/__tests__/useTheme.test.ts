/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/theme/__tests__/useTheme.test.ts
//
// S-mobile-once-38b (finding phlix-mobile-once-038, part 2/2): the theme
// CONSUMER pins. Part 1 left the resolved bundle (themePalette /
// serverThemeDark / serverThemeNote) exposed with zero consumers and its
// bank row disclosed the status-bar wiring as landing here. Pins:
//   * the pure contrast rule (dark shell -> light-content icons, Daylight
//     -> dark-content);
//   * BOOT PARITY: at the untouched store defaults the doors byte-reproduce
//     the static 'light-content' / '#0f0f1a' posture every pre-38b build
//     shipped (literals pinned so a palette edit cannot drift the claim);
//   * the hooks follow the LIVE store slots (no snapshot of boot values);
//   * the SafeContainer door: palette shell default, live-theme reflow, the
//     explicit-backgroundColor-wins law, and the RN 0.88 truth that the
//     StatusBar receives ONLY barStyle (the backgroundColor prop was removed
//     from the component and its props stack entirely — the themed shell
//     paints through the mounted View).
//
// The store is the repo-standard inert __state mock; react-native keeps its
// REAL StatusBar component identity (the setup mock's shape re-asserted) so
// the element tree is inspectable, with useWindowDimensions stubbed — the
// component is then a pure function call, no renderer needed (this repo has
// no @testing-library/react-native).

import { StatusBar } from 'react-native';
import { colors } from '../tokens';
import {
  barStyleForShell,
  useStatusBarBarStyle,
  useThemePalette,
  useThemeShellColor,
} from '../useTheme';

jest.mock('../../stores/useSettingsStore', () => {
  const tokens = jest.requireActual('../tokens');
  const state = {
    serverThemeDark: true as boolean,
    themePalette: tokens.colors as Record<string, string>,
  };
  const hook = (selector: (s: unknown) => unknown) => selector(state);
  return { __state: state, useSettingsStore: hook };
});

jest.mock('react-native', () => {
  const RN = jest.requireActual('react-native');
  // Mutate, do NOT spread: spreading a real RN namespace forces every lazy
  // export getter (DevMenu's TurboModuleRegistry.getEnforcing has no native
  // binding under jest). The exports are getter-only, so override with
  // defineProperty — plain assignment would be silently ignored.
  Object.defineProperty(RN, 'useWindowDimensions', {
    configurable: true,
    value: () => ({
      width: 400,
      height: 800,
      scale: 2,
      fontScale: 1,
    }),
  });
  return RN;
});

const storeMock = (): {
  serverThemeDark: boolean;
  themePalette: Record<string, string>;
} => (jest.requireMock('../../stores/useSettingsStore') as any).__state;

// SafeContainer imports the store through ../../stores/useSettingsStore and
// the hooks through ../../theme/useTheme — the hook module above reads the
// SAME mocked store (identity by resolved path), so flipping __state drives
// the door too.
import SafeContainer from '../../components/layout/SafeContainer';

// ── tree helpers (sessionsPrefs vocabulary) ─────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const r = findEl(c, pred);
      if (r) return r;
    }
    return null;
  }
  if (isEl(node)) {
    if (pred(node)) return node;
    return findEl(node.props.children, pred);
  }
  return null;
}

const renderSafeContainer = (props: {
  children?: unknown;
  backgroundColor?: string;
}): El =>
  (SafeContainer as unknown as (p: unknown) => El)({
    children: 'body',
    ...props,
  });

const statusBarOf = (tree: El): El => {
  const sb = findEl(tree, (el) => el.type === StatusBar);
  if (!sb) throw new Error('StatusBar door missing from SafeContainer tree');
  return sb;
};

const viewStyleOf = (tree: El): Record<string, unknown>[] =>
  (tree.props.style as Record<string, unknown>[]) ?? [];

beforeEach(() => {
  storeMock().serverThemeDark = true;
  storeMock().themePalette = colors;
});

describe('barStyleForShell — pure contrast rule (S-mobile-once-38b)', () => {
  it('a dark shell gets light-content icons', () => {
    expect(barStyleForShell(true)).toBe('light-content');
  });

  it('a light shell (Daylight) gets dark-content icons', () => {
    expect(barStyleForShell(false)).toBe('dark-content');
  });
});

describe('live theme hooks', () => {
  it('boot defaults are byte-identical to the pre-38b static posture', () => {
    // Literal-pinned ON PURPOSE: these are exactly what the old
    // <StatusBar barStyle="light-content" /> + backgroundColor='#0f0f1a'
    // default shipped; drift here is a chrome regression, not a refresh.
    expect(useStatusBarBarStyle()).toBe('light-content');
    expect(useThemeShellColor()).toBe('#0f0f1a');
    expect(colors.appBackground).toBe('#0f0f1a');
  });

  it('follow the live slots after a theme change (no boot snapshot)', () => {
    storeMock().serverThemeDark = false;
    storeMock().themePalette = { ...colors, appBackground: '#eaeaea' };
    expect(useStatusBarBarStyle()).toBe('dark-content');
    expect(useThemeShellColor()).toBe('#eaeaea');
  });

  it('useThemePalette hands consumers the same live object', () => {
    const next = { ...colors, appBackground: '#101010' };
    storeMock().themePalette = next;
    expect(useThemePalette()).toBe(next);
  });
});

describe('SafeContainer — the per-screen chrome door', () => {
  it('unpainted default follows the live palette, boot byte-parity kept', () => {
    const tree = renderSafeContainer({});
    const sb = statusBarOf(tree);
    expect(sb.props.barStyle).toBe('light-content');
    // RN 0.88 truth, pinned: the door must NOT hand the bar a color prop —
    // it is gone from the component and its props stack.
    expect(sb.props.backgroundColor).toBeUndefined();
    expect(viewStyleOf(tree)).toContainEqual({ backgroundColor: '#0f0f1a' });
  });

  it('a live light theme reflows shell AND bar contrast', () => {
    storeMock().serverThemeDark = false;
    storeMock().themePalette = { ...colors, appBackground: '#eaeaea' };
    const tree = renderSafeContainer({});
    expect(statusBarOf(tree).props.barStyle).toBe('dark-content');
    expect(viewStyleOf(tree)).toContainEqual({ backgroundColor: '#eaeaea' });
  });

  it('an explicit backgroundColor still wins the shell', () => {
    storeMock().themePalette = { ...colors, appBackground: '#101010' };
    const tree = renderSafeContainer({ backgroundColor: '#abcdef' });
    expect(viewStyleOf(tree)).toContainEqual({ backgroundColor: '#abcdef' });
    // The contrast rule is still the theme's dark flag, not the explicit
    // shell (callers choosing a custom surface choose it whole).
    expect(statusBarOf(tree).props.barStyle).toBe('light-content');
  });
});
