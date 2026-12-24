/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/photoViewer.scrollRetry.test.tsx
//
// S-mui-035 (phlix-mobile-ui-045): the FlatList `onScrollToIndexFailed`
// remedy in PhotoViewerScreen schedules a 50 ms retry timeout. Until this
// step the handle was discarded — leaving the viewer inside the retry
// window kept a pending timer pointed at a tree that was already gone
// (the house cleanup law: zero pending timers after unmount). The handle
// now lives in a ref and the existing unmount effect clears it; these
// mount-level fake-timer pins drive that law.
//
// Same renderer-less "hook host" pattern as LiveTvScreen.test.tsx /
// sequencedLoaders.test.tsx (no react-test-renderer in test deps); the
// element-tree walkers come from the shared fixtures (S-ui-44).

import type { Photo } from '../../types/photo';

// ── controlled hook host (ported from sequencedLoaders.test.tsx) ───────────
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

  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.fn;
    this.slots[i] = { fn, deps };
    return fn;
  }

  useMemo<F>(fn: () => F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = fn();
    this.slots[i] = { value, deps };
    return value;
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

  // Unmount semantics per useAppActiveInterval.test.ts: run every effect
  // cleanup, then drop the slots — the leg that must clear the retry timer.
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

// `mock`-prefixed so the jest.mock factories below may reference it (jest rule).
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// Deterministic RN surface — only the element types and hooks the screen
// touches. Closed object literal, NOT an extension of the global jest.setup
// mock (the useAppActiveInterval.test.ts / sequencedLoaders.test.tsx
// precedent). AppState enters because the screen mounts the shared
// useAppActiveInterval hook; with the slideshow off it must arm nothing.
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  TouchableOpacity: 'TouchableOpacity',
  Text: 'Text',
  Image: 'Image',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  AppState: {
    currentState: 'active',
    addEventListener: (_type: string, _handler: unknown) => ({
      remove: jest.fn(),
    }),
  },
}));

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({
    params: { albumId: 'album-1', libraryId: 'lib-1', startIndex: 0 },
  }),
}));

const mockGetAlbum = jest.fn();
jest.mock('../../api/PhotoManager', () => ({
  photoManager: {
    getAlbum: (...a: unknown[]) => mockGetAlbum(...a),
    getPhoto: jest.fn(async () => ({ exif: null, metadata: null })),
    getSlideshow: jest.fn(async () => ({ slideshow: [], interval: 5 })),
  },
}));
jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../../components/ui/CloseGlyph', () => ({
  __esModule: true,
  default: 'CloseGlyph',
}));

// Import AFTER the mocks are registered (jest hoists the mock calls).
import PhotoViewerScreen from '../PhotoViewerScreen';
import {
  findEl,
  type TreeEl,
} from '../../__tests__/fixtures/elementTree';

const PHOTOS: Photo[] = [
  {
    id: 'p1',
    name: 'One',
    path: '/photos/1',
    thumbnail_url: 'https://cdn/p1-thumb',
    full_url: 'https://cdn/p1',
  },
  {
    id: 'p2',
    name: 'Two',
    path: '/photos/2',
    thumbnail_url: 'https://cdn/p2-thumb',
    full_url: 'https://cdn/p2',
  },
  {
    id: 'p3',
    name: 'Three',
    path: '/photos/3',
    thumbnail_url: 'https://cdn/p3-thumb',
    full_url: 'https://cdn/p3',
  },
];

// Microtask drain only — fake timers are active, so setImmediate is faked
// and must NOT be the flush primitive here (LiveTvScreen.test.tsx law).
const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

let host: HookHost | null = null;

/** Mount the viewer, let the album load, re-render so the pager is live. */
async function mountViewer(): Promise<HookHost> {
  mockGetAlbum.mockResolvedValue({
    id: 'album-1',
    date: '2026-01-01',
    photo_count: PHOTOS.length,
    photos: PHOTOS,
  });
  host = new HookHost();
  host.render(() => (PhotoViewerScreen as unknown as () => unknown)());
  await flushMicrotasks();
  host.rerender();
  return host;
}

function pager(): TreeEl {
  const el = findEl(host!.tree, (e) => e.type === 'FlatList');
  expect(el).not.toBeNull();
  return el!;
}

/** Fire the RN scroll-failure callback the way the list does. */
function failScroll(index: number): void {
  const handler = pager().props.onScrollToIndexFailed as (info: {
    index: number;
  }) => void;
  expect(typeof handler).toBe('function');
  handler({ index });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockGetAlbum.mockReset();
  mockNavigation.navigate.mockClear();
  mockNavigation.goBack.mockClear();
});

afterEach(() => {
  if (host) {
    host.unmount();
    host = null;
  }
  jest.useRealTimers();
});

describe('PhotoViewerScreen scroll-retry teardown (phlix-mobile-ui-045 / S-mui-035)', () => {
  it('a mounted viewer with the slideshow off holds NO timer at all', async () => {
    await mountViewer();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a failed scrollToIndex arms exactly one 50 ms retry, which fires and self-clears', async () => {
    await mountViewer();
    failScroll(2);
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(50);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a second failure REPLACES the pending retry — never stacks a second timer', async () => {
    await mountViewer();
    failScroll(2);
    failScroll(3);
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(50);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('unmount inside the retry window leaves ZERO pending timers (house cleanup law)', async () => {
    await mountViewer();
    failScroll(2);
    expect(jest.getTimerCount()).toBe(1);

    host!.unmount();
    host = null;
    expect(jest.getTimerCount()).toBe(0);

    // Advancing past the window after teardown must resurrect nothing.
    jest.advanceTimersByTime(500);
    expect(jest.getTimerCount()).toBe(0);
  });
});
