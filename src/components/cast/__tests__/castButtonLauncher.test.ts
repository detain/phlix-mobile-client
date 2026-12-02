/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/cast/__tests__/castButtonLauncher.test.ts
//
// S-mobile-once-16 review fix (r1 #2/#3): the cast entry landed with ZERO
// tests — the new interactive control's accessibilityLabel was unpinned
// repo-wide and the three arms of useCastLauncher (live route URL / press-
// time mint / degrade Alert) plus the compact row shape rode unasserted.
// This file covers them with the repo's hook-host idiom (no react-test-
// renderer in the test deps — same shape as CastSessionPill.test.tsx). The
// in-flight mint guard added for r1 #3 is pinned here too: a double press
// during a pending mint yields exactly ONE Cast screen, the guard clears on
// settle, and the sync arms stay press-for-press identical.

interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      slot.value = typeof v === 'function' ? (v as (p: T) => T)(slot.value) : v;
    };
    return [slot.value, setter];
  }

  useRef<T>(init: T): { current: T } {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { ref: { current: init } };
    return (this.slots[i] as { ref: { current: T } }).ref;
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    const prev = this.slots[i] as EffectSlot | undefined;
    const changed =
      !prev ||
      !deps ||
      !prev.deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, j) => !Object.is(d, (prev.deps as unknown[])[j]));
    if (!prev) this.slots[i] = { deps, cleanup: undefined };
    else prev.deps = deps;
    if (changed) {
      const slot = this.slots[i] as EffectSlot;
      this.pending.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        const c = fn();
        slot.cleanup = typeof c === 'function' ? c : undefined;
      });
    }
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  unmount(): void {
    for (const slot of this.slots) {
      const cleanup = (slot as EffectSlot | undefined)?.cleanup;
      if (typeof cleanup === 'function') cleanup();
    }
    this.slots = [];
    this.renderFn = null;
  }

  private commit(): unknown {
    this.cursor = 0;
    this.pending = [];
    mockHost.current = this;
    try {
      this.tree = this.renderFn!();
    } finally {
      mockHost.current = null;
    }
    const effects = this.pending;
    this.pending = [];
    for (const run of effects) run();
    return this.tree;
  }
}

const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: {} }),
}));

import { Alert, Text, TouchableOpacity } from 'react-native';
import CastButton, { useCastLauncher } from '../CastButton';
import type { CastButtonProps } from '../CastButton';

type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

/** Render CastButton as a plain function through the hook host. */
function renderCastButton(props: CastButtonProps): El {
  const host = new HookHost();
  return host.render(() =>
    (CastButton as unknown as (p: CastButtonProps) => El)(props),
  ) as El;
}

/** Build the launcher press-handler through the hook host. */
function launcherFor(props: CastButtonProps): () => void {
  const host = new HookHost();
  return host.render(() => useCastLauncher(props)) as () => void;
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

// The strings are duplicated HERE on purpose: pinning the shipped literals,
// not re-reading the module's constants (a rename must redden, not glide).
const CAST_UNREACHABLE_TITLE = 'Cast';
const CAST_UNREACHABLE_MESSAGE = 'Could not reach the server to start casting.';

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
});

describe('CastButton — the row entry shape (S-mobile-once-16 r1 #2)', () => {
  it('the pressable carries the pinned "Cast" accessibilityLabel (stripping it reddens)', () => {
    const el = renderCastButton({ mediaItemId: 'm-1', compact: true });
    expect(el.type).toBe(TouchableOpacity);
    expect(el.props.accessibilityLabel).toBe('Cast');
  });

  it('the compact row variant is glyph-only — no visible text child', () => {
    const el = renderCastButton({ mediaItemId: 'm-1', compact: true });
    const texts = (Array.isArray(el.props.children) ? el.props.children : [])
      .filter(isEl)
      .filter((c) => c.type === Text);
    // Exactly the 📡 glyph; the 'Cast' label Text is conditional on !compact.
    expect(texts.length).toBe(1);
    expect(texts[0].props.children).toBe('📡');
    expect(JSON.stringify(el.props.children)).not.toContain('>Cast<');
  });

  it('the detail-page pill (no compact flag) keeps its "Cast" text shape', () => {
    const el = renderCastButton({ mediaItemId: 'm-1' });
    const texts = (Array.isArray(el.props.children) ? el.props.children : [])
      .filter(isEl)
      .filter((c) => c.type === Text);
    expect(texts.length).toBe(2);
    expect(texts[0].props.children).toBe('📡');
    expect(texts[1].props.children).toBe('Cast');
    expect(el.props.accessibilityLabel).toBe('Cast');
  });

  it('an onPress handed by the row replaces the default launcher; without one the button self-launches', () => {
    const custom = jest.fn();
    const overridden = renderCastButton({ mediaItemId: 'm-1', compact: true, onPress: custom });
    expect(overridden.props.onPress).toBe(custom);

    const self = renderCastButton({
      mediaItemId: 'm-1',
      compact: true,
      streamUrl: 'https://live/direct.mp4',
    });
    expect(typeof self.props.onPress).toBe('function');
    // And the default press actually launches: route URL navigates.
    (self.props.onPress as () => void)();
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Cast', {
      mediaItemId: 'm-1',
      streamUrl: 'https://live/direct.mp4',
      title: undefined,
      thumbnail: undefined,
      durationSecs: undefined,
    });
  });
});

describe('useCastLauncher — three arms + press-time mint (r1 #2)', () => {
  it('live arm: a route URL navigates immediately; the mint is never consulted', () => {
    const mintSpy = jest.fn(async () => 'https://never/minted.mp4');
    const press = launcherFor({
      mediaItemId: 'm-live',
      streamUrl: 'https://live/direct.mp4',
      resolveStreamUrl: mintSpy,
      title: 'Live Show',
      thumbnail: 'https://cdn/poster.jpg',
      durationSecs: 42,
    });
    expect(mintSpy).not.toHaveBeenCalled(); // mount-time must not mint
    press();
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Cast', {
      mediaItemId: 'm-live',
      streamUrl: 'https://live/direct.mp4',
      title: 'Live Show',
      thumbnail: 'https://cdn/poster.jpg',
      durationSecs: 42,
    });
    expect(mintSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('VOD arm: the press mints at PRESS time and hands the minted URL + payload to the Cast screen', async () => {
    const mintSpy = jest.fn(async () => 'https://cdn/minted.mp4?exp=1&sig=x');
    const press = launcherFor({
      mediaItemId: 'm-vod',
      resolveStreamUrl: mintSpy,
      title: 'Hellsing',
      durationSecs: 1417,
    });
    expect(mintSpy).not.toHaveBeenCalled(); // document law: runs on PRESS, never on mount
    press();
    expect(mintSpy).toHaveBeenCalledTimes(1);
    expect(mintSpy).toHaveBeenCalledWith(); // no-arg mint seam
    expect(mockNavigation.navigate).not.toHaveBeenCalled(); // nothing before the mint settles
    await flushMicrotasks();
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Cast', {
      mediaItemId: 'm-vod',
      streamUrl: 'https://cdn/minted.mp4?exp=1&sig=x',
      title: 'Hellsing',
      thumbnail: undefined,
      durationSecs: 1417,
    });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('degrade arm: a mint resolving undefined Alerts the one-line copy and never navigates', async () => {
    const press = launcherFor({
      mediaItemId: 'm-vod',
      resolveStreamUrl: async () => undefined,
    });
    press();
    await flushMicrotasks();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('degrade arm: a mint that REJECTS Alerts the same copy, naviges nowhere, swallows nothing loud', async () => {
    const press = launcherFor({
      mediaItemId: 'm-vod',
      resolveStreamUrl: () => Promise.reject(new Error('offline')),
    });
    press();
    await flushMicrotasks();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('degrade arm: neither URL nor mint degrades to the Alert on press', () => {
    const press = launcherFor({ mediaItemId: 'm-bare' });
    expect(alertSpy).not.toHaveBeenCalled(); // mount stays silent
    press();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });
});

describe('useCastLauncher — in-flight mint guard (r1 #3)', () => {
  it('a double press during a pending mint yields ONE mint, ONE Cast screen', async () => {
    let settle: (url: string) => void = () => undefined;
    const mintSpy = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          settle = resolve;
        }),
    );
    const press = launcherFor({ mediaItemId: 'm-dup', resolveStreamUrl: mintSpy });
    press();
    press(); // second tap lands while the first mint is in flight
    expect(mintSpy).toHaveBeenCalledTimes(1); // the guard ignores the press outright
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    settle('https://cdn/minted.mp4');
    await flushMicrotasks();
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1); // never a stacked pair
  });

  it('the guard clears on settle: a later press mints fresh again', async () => {
    let calls = 0;
    const mintSpy = jest.fn(async () => `https://cdn/minted-${(calls += 1)}.mp4`);
    const press = launcherFor({ mediaItemId: 'm-dup', resolveStreamUrl: mintSpy });
    press();
    await flushMicrotasks();
    press();
    await flushMicrotasks();
    expect(mintSpy).toHaveBeenCalledTimes(2);
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(2); // sequential navigations, as designed
  });

  it('the sync arms stay press-for-press identical: two live presses yield two navigations', () => {
    const press = launcherFor({
      mediaItemId: 'm-live',
      streamUrl: 'https://live/direct.mp4',
    });
    press();
    press();
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(2);
  });

  it('the reject arm also releases the guard: a failed mint leaves the button retryable', async () => {
    let attempts = 0;
    const mintSpy = jest.fn(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('offline'))
        : Promise.resolve('https://cdn/recovered.mp4');
    });
    const press = launcherFor({ mediaItemId: 'm-retry', resolveStreamUrl: mintSpy });
    press();
    await flushMicrotasks();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    press(); // guard must have cleared in finally even on the reject path
    await flushMicrotasks();
    expect(mintSpy).toHaveBeenCalledTimes(2);
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'Cast',
      expect.objectContaining({ streamUrl: 'https://cdn/recovered.mp4' }),
    );
  });
});
