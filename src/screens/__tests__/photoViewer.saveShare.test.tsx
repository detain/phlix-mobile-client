/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/photoViewer.saveShare.test.tsx
//
// S-monce-026 (finding mobile-once-027): the viewer's Save (gallery) + Share
// affordances for the CURRENT photo, with denial handling. Same renderer-less
// hook-host pattern as photoViewer.scrollRetry.test.tsx (no react-test-renderer
// in this repo); the seam is mocked so this file pins the SCREEN's contract —
// which photo is handed over, the busy gate, and the Alert copy — not the
// native arm (that seam is unit-pinned in src/native/__tests__/PhlixPhotoSaver).

import type { Photo } from '../../types/photo';

// ── controlled hook host (ported from photoViewer.scrollRetry.test.tsx) ─────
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
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// Deterministic RN surface — the element types + hooks the screen touches,
// plus Alert (the denial/success door). Alert.alert is spied per-test.
const mockAlert = { alert: jest.fn() };
jest.mock('react-native', () => ({
  View: 'View',
  FlatList: 'FlatList',
  TouchableOpacity: 'TouchableOpacity',
  Text: 'Text',
  Image: 'Image',
  Alert: { alert: (...args: unknown[]) => mockAlert.alert(...args) },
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

// ── the seam under observation ─────────────────────────────────────────────
// `mock`-prefixed so the jest.mock factory below may reference them (jest
// rule, same as mockHost/mockGetAlbum above). The error class is DEFINED
// INSIDE the factory: jest hoists the screen import above every test-file
// declaration, so an eager out-of-scope class reference would hit its TDZ.
// The test file below imports the SAME mocked class for construction, so the
// screen's `err instanceof PhotoSaverError` branch is exercised for real.
let mockSaverAvailable = true;
const mockSave = jest.fn();
const mockShare = jest.fn();
const mockDerive = jest.fn(
  (name: string | undefined | null, id: string) => `${name ?? id}.jpg`
);
jest.mock('../../native/PhlixPhotoSaver', () => {
  class PhotoSaverError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.name = 'PhotoSaverError';
      this.code = code;
    }
  }
  return {
    PhotoSaverError,
    photoSaverAvailable: () => mockSaverAvailable,
    deriveSaveFileName: (...a: [string | undefined | null, string]) =>
      mockDerive(...a),
    savePhotoToGallery: (...a: [string, string]) => mockSave(...a),
    sharePhotoFile: (...a: [string, string]) => mockShare(...a),
  };
});

import PhotoViewerScreen from '../PhotoViewerScreen';
import { PhotoSaverError } from '../../native/PhlixPhotoSaver';
import { findEl, type TreeEl } from '../../__tests__/fixtures/elementTree';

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
];

const flushMicrotasks = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

let host: HookHost | null = null;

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

/** A labelled TouchableOpacity in the top-bar actions row. */
function actionButton(label: string): TreeEl | null {
  const els = (function walk(node: unknown, acc: TreeEl[] = []): TreeEl[] {
    if (Array.isArray(node)) {
      for (const c of node) walk(c, acc);
      return acc;
    }
    if (node && typeof node === 'object' && 'props' in (node as object)) {
      const el = node as TreeEl;
      if (el.type === 'TouchableOpacity') acc.push(el);
      walk(el.props.children, acc);
    }
    return acc;
  })(host!.tree);
  return (
    els.find((el) => {
      const texts = collectText(el);
      return texts.includes(label);
    }) ?? null
  );
}

function collectText(el: TreeEl, acc: string[] = []): string[] {
  if (Array.isArray(el)) {
    for (const c of el) collectText(c as unknown as TreeEl, acc);
    return acc;
  }
  if (el && typeof el === 'object' && 'props' in (el as object)) {
    if (el.type === 'Text') {
      const t = el.props.children;
      if (typeof t === 'string') acc.push(t);
    }
    collectText(el.props.children as unknown as TreeEl, acc);
  }
  return acc;
}

function press(el: TreeEl | null): void {
  expect(el).not.toBeNull();
  const onPress = el!.props.onPress as () => unknown;
  expect(typeof onPress).toBe('function');
  onPress();
}

beforeEach(() => {
  mockSaverAvailable = true;
  mockGetAlbum.mockReset();
  mockAlert.alert.mockReset();
  mockSave.mockReset();
  mockShare.mockReset();
  mockDerive.mockClear();
});

afterEach(() => {
  if (host) {
    host.unmount();
    host = null;
  }
});

describe('PhotoViewerScreen save/share affordances (mobile-once-027 / S-monce-026)', () => {
  it('shows Save and Share when the native arm is available', async () => {
    await mountViewer();
    expect(actionButton('Save')).not.toBeNull();
    expect(actionButton('Share')).not.toBeNull();
  });

  it('hides Save and Share when the native arm is absent (never a dead button)', async () => {
    mockSaverAvailable = false;
    await mountViewer();
    expect(actionButton('Save')).toBeNull();
    expect(actionButton('Share')).toBeNull();
  });

  it('Save hands the CURRENT photo signed full_url + derived name to the seam, then confirms', async () => {
    mockSave.mockResolvedValue('Phlix/One.jpg');
    await mountViewer();
    press(actionButton('Save'));
    await flushMicrotasks();
    expect(mockDerive).toHaveBeenCalledWith('One', 'p1');
    expect(mockSave).toHaveBeenCalledWith('https://cdn/p1', 'One.jpg');
    expect(mockAlert.alert).toHaveBeenCalledWith(
      'Saved',
      'The photo was saved to your device gallery.'
    );
  });

  it('Save surfaces a permission denial through the typed error copy', async () => {
    mockSave.mockRejectedValue(
      new PhotoSaverError(
        'E_PHOTO_PERM',
        'Photo library permission denied — allow access in system settings.'
      )
    );
    await mountViewer();
    press(actionButton('Save'));
    await flushMicrotasks();
    expect(mockAlert.alert).toHaveBeenCalledWith(
      'Could not save',
      'Photo library permission denied — allow access in system settings.'
    );
  });

  it('Save falls back to generic copy for a non-typed throw', async () => {
    mockSave.mockRejectedValue(new Error('kaboom'));
    await mountViewer();
    press(actionButton('Save'));
    await flushMicrotasks();
    expect(mockAlert.alert).toHaveBeenCalledWith(
      'Could not save',
      'Something went wrong. Please try again.'
    );
  });

  it('Share hands the CURRENT photo to the seam', async () => {
    mockShare.mockResolvedValue('One.jpg');
    await mountViewer();
    press(actionButton('Share'));
    await flushMicrotasks();
    expect(mockShare).toHaveBeenCalledWith('https://cdn/p1', 'One.jpg');
    expect(mockAlert.alert).not.toHaveBeenCalled();
  });

  it('a second Save tap while one is in flight is DROPPED (no duplicate side effect)', async () => {
    let release: () => void = () => undefined;
    mockSave.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      })
    );
    await mountViewer();
    press(actionButton('Save'));
    // The gate is a REF flipped synchronously at press time (the ui-024
    // law), so the second tap is dropped with no rerender in between.
    press(actionButton('Save'));
    expect(mockSave).toHaveBeenCalledTimes(1);
    release();
    await flushMicrotasks();
    // After completion the gate is released — a fresh tap runs again.
    mockSave.mockResolvedValue('Phlix/One.jpg');
    press(actionButton('Save'));
    await flushMicrotasks();
    expect(mockSave).toHaveBeenCalledTimes(2);
  });

  it('Save targets the focused photo, not the first, after a swipe', async () => {
    mockSave.mockResolvedValue('Phlix/Two.jpg');
    await mountViewer();
    // Drive the pager's viewability callback to focus photo #2.
    const pager = findEl(host!.tree, (e) => e.type === 'FlatList')!;
    const onViewable = pager.props.onViewableItemsChanged as (arg: {
      viewableItems: Array<{ index: number | null }>;
    }) => void;
    onViewable({ viewableItems: [{ index: 1 }] });
    host!.rerender();
    press(actionButton('Save'));
    await flushMicrotasks();
    expect(mockSave).toHaveBeenCalledWith('https://cdn/p2', 'Two.jpg');
  });
});
