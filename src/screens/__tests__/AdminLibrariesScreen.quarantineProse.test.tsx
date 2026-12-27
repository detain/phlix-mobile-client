/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/AdminLibrariesScreen.quarantineProse.test.tsx
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// S-mui-031 (phlix-mobile-ui-040): the failed-scan badge used to print
// `job.error_message` — raw server-sourced prose — straight into a <Text>.
// A malicious or buggy server could push URLs, control/zero-width junk, or
// walls of text into the admin UI verbatim. The value now renders only
// through quarantineServerProse() (URLs masked, junk dropped, one capped
// line) with a fixed fallback sentence when quarantine yields nothing, and
// the raw value goes to the dev console only.
//
// These pins prove: (1) server-prose shapes (URL, control chars, zero-width,
// newlines, 200-char wall) cannot reach the rendered Text verbatim — only
// their sanitized forms do; (2) the raw value IS handed to console.warn
// (dev log lane; __DEV__ is true under the RN jest preset); (3) an
// all-junk payload renders the fallback sentence; (4) a static source pin
// keeps the bare `{job.error_message}` child from creeping back.
//
// Reuses the controlled hook-host idiom established by the sibling
// AdminLibrariesScreen.pollLatch.test.tsx: the real screen function renders
// against a stateful host, stores are bridged to fixed fake state, and the
// returned element tree is walked as inert data.

import * as fs from 'fs';
import * as path from 'path';

// ── controlled hook host (ported from AdminLibrariesScreen.pollLatch.test.tsx) ──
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
jest.mock('../../stores/useAuthStore', () => ({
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
  getScanStatus: jest.fn(
    async (_id: string): Promise<ScanJob | null> => null,
  ),
  getScanHistory: jest.fn(async () => []),
};
jest.mock('../../stores/useAdminStore', () => ({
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

import AdminLibrariesScreen from '../AdminLibrariesScreen';
import type { Library } from '../../types/media';
import type { ScanJob } from '../../types/admin';

const LIB: Library = {
  id: 'lib1',
  name: 'Movies',
  type: 'movie',
  paths: ['/movies'],
  item_count: 5,
};

// A TERMINAL (failed) job carrying a hostile error_message: an https URL, a
// NUL, a zero-width space and a newline — every shape the sanitizer exists
// for. The expected sanitized rendering is spelled out verbatim below (not
// recomputed through the sanitizer) so the pin rides the law, not the code.
const HOSTILE_RAW =
  'Scan aborted: see https://evil.example.com/steal?token=abc for details\u0000\u200b\nthen retry later';
const HOSTILE_SANITIZED =
  'Scan aborted: see [link] for details then retry later';

// All-junk payload: quarantine collapses it to '' → the fallback sentence.
const JUNK_RAW = '\u0000\u200b\u2028';
const FALLBACK_SENTENCE =
  'The scan failed. See the server logs for details.';

// 200-char wall: capped at QUARANTINE_MAX (140) minus the ellipsis.
const WALL_RAW = 'E'.repeat(200);
const WALL_SANITIZED = 'E'.repeat(139) + '\u2026';

const failedJob = (errorMessage: string): ScanJob => ({
  id: 'jobfail1',
  library_id: 'lib1',
  job_type: 'scan',
  status: 'failed',
  created_at: '2026-01-01T00:00:00Z',
  error_message: errorMessage,
});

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

/** Run the screen's own renderItem on the FlatList carrying LIB to obtain
 *  the real library-card element tree (same door as the pollLatch pins). */
const renderCard = (node: unknown): El => {
  const findList = (n: unknown): El | null => {
    if (Array.isArray(n)) {
      for (const child of n) {
        const r = findList(child);
        if (r) return r;
      }
      return null;
    }
    if (!isEl(n)) return null;
    const data = n.props.data;
    if (Array.isArray(data) && data.includes(LIB)) return n;
    return findList(n.props.children);
  };
  const found = findList(node);
  if (!found) throw new Error('FlatList carrying the library card not found');
  return (found.props.renderItem as (o: { item: unknown }) => El)({
    item: LIB,
  });
};

const pressIn = (root: unknown, needle: string) => {
  const findPressable = (node: unknown): El | null => {
    if (Array.isArray(node)) {
      for (const child of node) {
        const r = findPressable(child);
        if (r) return r;
      }
      return null;
    }
    if (!isEl(node)) return null;
    const hasPress = typeof node.props.onPress === 'function';
    if (
      hasPress &&
      collectPieces(node).includes(needle) &&
      !findPressable(node.props.children)
    ) {
      return node;
    }
    return findPressable(node.props.children);
  };
  const el = findPressable(root);
  if (!el) throw new Error(`no pressable containing "${needle}"`);
  (el.props.onPress as () => void)();
};

/** Drive the user path that starts polling and lands the failed job. */
const landFailedJob = async (host: HookHost, job: ScanJob) => {
  mockAdminState.getScanStatus.mockImplementationOnce(async () => job);
  pressIn(renderCard(host.tree), 'Scan');
  await flush(); // triggerJob → optimistic badge → startPolling → kick poll
  host.rerender();
};

let warnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockAdminState.loadLibraries.mockImplementation(async () => undefined);
  mockAdminState.scanLibrary.mockImplementation(async () => undefined);
  mockAdminState.getScanStatus.mockImplementation(
    async (_id: string): Promise<ScanJob | null> => null,
  );
  mockAdminState.libraries = [LIB];
  mockAdminState.librariesLoading = false;
  mockAdminState.librariesError = null;
  mockAdminState.fsPickedPath = null;
  // __DEV__ is true under the RN jest preset, so the dev-log leg runs.
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
  warnSpy.mockRestore();
  jest.useRealTimers();
});

const loggedText = (): string =>
  warnSpy.mock.calls.map((c) => String(c[0])).join('\n');

describe('AdminLibrariesScreen — S-mui-031 quarantined scan-failure prose', () => {
  it('renders URL/control/zero-width/newline shapes sanitized, never verbatim', async () => {
    const host = mount();
    await flush();
    host.rerender();

    await landFailedJob(host, failedJob(HOSTILE_RAW));

    const pieces = collectPieces(renderCard(host.tree));
    const joined = pieces.join('');
    // The sanitized sentence is what the Text carries…
    expect(pieces).toContain(HOSTILE_SANITIZED);
    // …and no shape of the raw payload survives into the rendered tree.
    expect(joined).not.toContain(HOSTILE_RAW);
    expect(joined).not.toContain('evil.example.com');
    expect(joined).not.toContain('token=abc');
    expect(joined).not.toMatch(/[\u0000\u200b\n]/);
  });

  it('caps a wall-of-text payload to one quarantined line', async () => {
    const host = mount();
    await flush();
    host.rerender();

    await landFailedJob(host, failedJob(WALL_RAW));

    const pieces = collectPieces(renderCard(host.tree));
    expect(pieces).toContain(WALL_SANITIZED);
    expect(pieces.join('')).not.toContain(WALL_RAW);
  });

  it('an all-junk payload renders the fallback sentence', async () => {
    const host = mount();
    await flush();
    host.rerender();

    await landFailedJob(host, failedJob(JUNK_RAW));

    const pieces = collectPieces(renderCard(host.tree));
    expect(pieces).toContain(FALLBACK_SENTENCE);
    expect(pieces.join('')).not.toMatch(/[\u0000\u200b\u2028]/);
  });

  it('hands the raw server sentence to the dev console only', async () => {
    const host = mount();
    await flush();
    host.rerender();

    await landFailedJob(host, failedJob(HOSTILE_RAW));

    // Dev log received the raw value…
    expect(loggedText()).toContain(HOSTILE_RAW);
    // …while the rendered card received only the sanitized form.
    const pieces = collectPieces(renderCard(host.tree));
    expect(pieces).toContain(HOSTILE_SANITIZED);
    expect(pieces.join('')).not.toContain(HOSTILE_RAW);
  });

  it('source pin: the card never renders a bare {job.error_message} child', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '../AdminLibrariesScreen.tsx'),
      'utf8',
    );
    expect(src).toContain(
      'quarantineServerProse(job.error_message) || SCAN_ERROR_FALLBACK',
    );
    // Lookbehind: the dev-log template `${job.error_message}` is the SANCTIONED
    // raw leg — only a bare (non-interpolated) `{job.error_message}` JSX child
    // would mean the quarantine door was bypassed.
    expect(src).not.toMatch(/(?<!\$)\{job\.error_message\}/);
  });
});
