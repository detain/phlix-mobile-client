/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminLibrariesScreen.typePicker.test.tsx
//
// S-ui-25 r1 (MAJOR 1): the create/edit type picker rendered the RAW
// library-type enum tokens as chip text while the library cards read human
// copy — a vocabulary split inside one screen, exactly the machine-tokens-in-
// chrome class phlix-mobile-ui-032 targets. These pins prove the picker shows
// HUMAN COPY (piece-exact, so the substring trap 'Audiobooks' ⊅ 'book' cannot
// false the raw-token absence check) and keep the payload-purity law honest:
// chip PRESS still carries the RAW token into draftType, which is what gets
// POSTed to createLibrary/updateLibrary.
//
// The repo has NO React renderer in test deps, so this reuses the purpose-
// built controlled hook host idiom established by CastScreen.test.tsx /
// PlayerScreen.test.tsx: the real screen function renders against a stateful
// host, stores are bridged to fixed fake state, and the returned element
// tree is walked as inert data.

// ── controlled hook host (ported from CastScreen.test.tsx) ───────────────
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
let mountedHost: HookHost | null = null;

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

// ── store bridges: fixed fake state through the host-safe hook form ──────
const mockAuthState = {
  user: { id: 'admin1', username: 'admin', is_admin: true },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(mockAuthState),
}));

const mockAdminState = {
  fsPickedPath: null as string | null,
  clearFsPickedPath: jest.fn(),
  libraries: [] as unknown[],
  librariesLoading: false,
  librariesError: null as string | null,
  loadLibraries: jest.fn(async () => undefined),
  createLibrary: jest.fn(async () => undefined),
  updateLibrary: jest.fn(async () => undefined),
  deleteLibrary: jest.fn(async () => undefined),
  scanLibrary: jest.fn(async () => undefined),
  rescanLibrary: jest.fn(async () => undefined),
  matchMetadata: jest.fn(async () => undefined),
  getScanStatus: jest.fn(async () => null),
  getScanHistory: jest.fn(async () => []),
};
jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (sel: (s: unknown) => unknown) => sel(mockAdminState),
}));

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));

import AdminLibrariesScreen from '../../AdminLibrariesScreen';
import {
  LIBRARY_TYPES,
  libraryTypeLabel,
} from '../../admin/adminScreenHelpers';

// Microtask flush for fire-and-forget void promises inside effects/handlers.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const mount = () => {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (AdminLibrariesScreen as unknown as () => unknown)());
  return host;
};

// ── tree helpers (elements are never evaluated; we walk them) ────────────
type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

/** Every literal text piece in the tree, kept INDIVIDUALLY (no join) so
 *  whole-token equality is what assertions see. */
const collectPieces = (node: unknown, acc: string[] = []): string[] => {
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) collectPieces(child, acc);
  } else if (isEl(node)) {
    collectPieces(node.props.children, acc);
  }
  return acc;
};

/** Nearest pressable ancestor-or-self whose subtree contains `needle`. */
const findPressable = (node: unknown, needle: string): El | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const r = findPressable(child, needle);
      if (r) return r;
    }
    return null;
  }
  if (!isEl(node)) return null;
  const hasPress = typeof node.props.onPress === 'function';
  if (hasPress && collectPieces(node).includes(needle)) {
    const inner = findPressable(node.props.children, needle);
    return inner ?? node;
  }
  return findPressable(node.props.children, needle);
};

const press = (host: HookHost, needle: string) => {
  const el = findPressable(host.tree, needle);
  if (!el) throw new Error(`no pressable containing "${needle}"`);
  (el.props.onPress as () => void)();
  return el;
};

const findByPlaceholder = (node: unknown, placeholder: string): El | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const r = findByPlaceholder(child, placeholder);
      if (r) return r;
    }
    return null;
  }
  if (!isEl(node)) return null;
  if (node.props.placeholder === placeholder) return node;
  return findByPlaceholder(node.props.children, placeholder);
};

const typeInto = (host: HookHost, placeholder: string, value: string) => {
  const el = findByPlaceholder(host.tree, placeholder);
  if (!el || typeof el.props.onChangeText !== 'function') {
    throw new Error(`no editable field with placeholder "${placeholder}"`);
  }
  (el.props.onChangeText as (t: string) => void)(value);
};

/** Mount and open the create-editor the way a user reaches the picker. */
const mountWithEditorOpen = async (): Promise<HookHost> => {
  const host = mount();
  await flush();
  host.rerender();
  press(host, '+ Add Library');
  host.rerender();
  return host;
};

beforeEach(() => {
  jest.clearAllMocks();
  // clearAllMocks drops call history but keeps these async impls; re-set the
  // ones the editor flow leans on so a prior-suite state can never leak.
  mockAdminState.loadLibraries.mockImplementation(async () => undefined);
  mockAdminState.createLibrary.mockImplementation(async () => undefined);
  mockAdminState.libraries = [];
  mockAdminState.librariesLoading = false;
  mockAdminState.librariesError = null;
  mockAdminState.fsPickedPath = null;
});

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
});

describe('AdminLibrariesScreen — S-ui-25 r1 type picker renders human copy', () => {
  it('every chip shows the label map copy, never the raw enum token', async () => {
    const host = await mountWithEditorOpen();

    // The editor really is open on this tree (honesty gate, not a prop read).
    const pieces = collectPieces(host.tree);
    expect(pieces).toContain('New Library');

    for (const t of LIBRARY_TYPES) {
      expect(pieces).toContain(libraryTypeLabel(t));
      // Whole-PIECE absence: a raw chip would land as its own piece. This is
      // substring-proof — 'Audiobooks' legitimately contains 'book'.
      expect(pieces).not.toContain(t);
    }
  });

  it('pressing a labeled chip still stores the RAW wire token in the payload', async () => {
    const host = await mountWithEditorOpen();

    // Draft default is 'movie' (openCreate); move it via the HUMAN-COPY chip.
    press(host, 'Audiobooks');
    host.rerender();
    typeInto(host, 'Library name', 'Audio');
    typeInto(host, '/media/movies\n/mnt/share/films', '/data/media');
    host.rerender();

    press(host, 'Save');
    await flush();

    expect(mockAdminState.createLibrary).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Audio',
        type: 'audiobook',
        series_per_directory: false,
      }),
    );
  });
});
