/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/CastScreen.test.tsx
//
// M-MOBILE-16: the Cast controller must stay REACHABLE after dismissal. These
// tests drive the REAL screen through the REAL cast store state machine (the
// zustand hook is bridged to the actual store; only the HTTP-level
// CastManager is stubbed) so the assertions are about session lifecycle, not
// props: Done no longer drops the session; the pill-visibility law is true
// for the post-dismiss store state; re-entry renders the STORED session;
// Stop and Switch-device behave exactly as the lifecycle law demands.
//
// The repo has NO React renderer in test deps (see PlayerScreen.test.tsx's
// rationale), so we reuse that file's purpose-built hook host.

// ── controlled hook host (ported from PlayerScreen.test.tsx) ─────────────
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

// ── the REAL store, viewed through a host-safe hook ──────────────────────
// The zustand hook form crashes outside a real React render
// (useSyncExternalStore), but every ACTION runs for real: this bridge keeps
// the full state machine (castTo retention, server-confirmed retirement,
// screen visibility) under test.
interface CastStoreLike {
  getState: () => any;
  setState: (partial: object) => void;
}
jest.mock('../../stores/useCastStore', () => {
  const actual = jest.requireActual('../../stores/useCastStore');
  const real: CastStoreLike = actual.useCastStore;
  const hook = (sel: (s: unknown) => unknown) => sel(real.getState());
  return {
    useCastStore: Object.assign(hook, {
      getState: () => real.getState(),
      setState: (partial: object) => real.setState(partial),
    }),
  };
});

// HTTP-level cast transport stub — the manager's wire behavior is pinned in
// src/api/__tests__/CastManager.test.ts; here we only observe the CALLS.
jest.mock('../../api/CastManager', () => ({
  castManager: {
    discover: jest.fn(),
    castTo: jest.fn(),
    pause: jest.fn(),
    resume: jest.fn(),
    stop: jest.fn(),
    seek: jest.fn(),
    status: jest.fn(),
  },
}));

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
};
const mockRouteParams: { current: Record<string, unknown> } = { current: {} };
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: mockRouteParams.current }),
}));

import CastScreen from '../CastScreen';
import { useCastStore } from '../../stores/useCastStore';
import { isCastPillVisible } from '../../components/cast/castPillHelpers';
import { castManager } from '../../api/CastManager';
import { SERVER_UNREACHABLE_MESSAGE } from '../../api/client';
import { Alert, FlatList } from 'react-native';
import type { CastDevice } from '../../types/cast';

const mocked = castManager as jest.Mocked<typeof castManager>;

const tv: CastDevice = { backend: 'chromecast', id: 'cc1', name: 'Living Room TV' };

const resetAll = () => {
  jest.clearAllMocks();
  useCastStore.setState({
    devices: [],
    isDiscovering: false,
    discoverError: null,
    activeDevice: null,
    activeSession: null,
    activeMedia: null,
    transport: null,
    transportError: null,
    screenVisible: false,
  });
  mockNavigation.navigate.mockReset();
  mockNavigation.goBack.mockReset();
  mockRouteParams.current = {
    mediaItemId: 'm1',
    streamUrl: 'https://srv/stream.m3u8',
    title: 'Different Movie',
    durationSecs: 120,
  };
};

// Microtask flush for fire-and-forget void promises inside effects/handlers.
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const mount = () => {
  const host = new HookHost();
  mountedHost = host;
  host.render(() => (CastScreen as unknown as () => unknown)());
  return host;
};

// ── tree helpers (elements are never evaluated; we walk them) ────────────
type El = { type: unknown; props: Record<string, unknown> };
const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

const collectText = (node: unknown, acc: string[] = []): string[] => {
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) collectText(child, acc);
  } else if (isEl(node)) {
    collectText(node.props.children, acc);
  }
  return acc;
};

const hasText = (el: unknown, needle: string): boolean =>
  collectText(el).join('').includes(needle);

/** Nearest pressable ancestor-or-self containing `needle` in its subtree. */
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
  if (hasPress && hasText(node, needle)) {
    // Prefer the SMALLEST pressable subtree containing the needle: keep
    // descending; only return self if no pressable child also matches.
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

// The picker renders through FlatList.renderItem — inert elements are never
// evaluated, so the device card is produced by INVOKING renderItem (same
// direct-invocation precedent as PlayerScreen.test's overlay handling).
const pressDeviceCard = (host: HookHost, device: CastDevice) => {
  const walk = (node: unknown): El | null => {
    if (Array.isArray(node)) {
      for (const c of node) {
        const r = walk(c);
        if (r) return r;
      }
      return null;
    }
    if (!isEl(node)) return null;
    if (node.type === FlatList) return node;
    return walk(node.props.children);
  };
  const list = walk(host.tree);
  if (!list || typeof list.props.renderItem !== 'function') {
    throw new Error('picker FlatList not rendered');
  }
  const card = (list.props.renderItem as (a: { item: CastDevice }) => unknown)({
    item: device,
  });
  const pressable = findPressable(card, device.name);
  if (!pressable) throw new Error('device card not pressable');
  (pressable.props.onPress as () => void)();
};

beforeEach(resetAll);

afterEach(() => {
  mountedHost?.unmount();
  mountedHost = null;
});

describe('CastScreen — M-MOBILE-16 session persistence', () => {
  it('picker → select → transport view; Done keeps the session and hands reachability to the pill', async () => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.castTo.mockResolvedValue({ sessionId: 's1', deviceId: 'cc1', state: 'playing' });
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });

    const host = mount();
    await flush();
    host.rerender();
    // Discovery picker with the found device.
    expect(hasText(host.tree as El, 'Cast to a device')).toBe(true);

    pressDeviceCard(host, tv);
    await flush();
    host.rerender();
    // Transport view for the fresh session.
    expect(hasText(host.tree as El, '⏸ Pause')).toBe(true);

    press(host, 'Done — keep casting to');
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    // THE FIX: dismissing no longer drops the session.
    const state = useCastStore.getState();
    expect(state.activeDevice).toEqual(tv);
    expect(state.activeMedia?.mediaItemId).toBe('m1');

    host.unmount();
    mountedHost = null;
    const after = useCastStore.getState();
    expect(after.screenVisible).toBe(false);
    // Reachability law: the pill is up the moment the screen is not.
    expect(isCastPillVisible(after.activeDevice, after.screenVisible)).toBe(true);
  });

  it('native header back (unmount WITHOUT any in-screen action) has identical session semantics', async () => {
    mocked.discover.mockResolvedValue([]);
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm9',
      mediaUrl: 'https://srv/x.m3u8',
      title: 'Stored Show',
    });

    const host = mount();
    await flush();
    expect(useCastStore.getState().screenVisible).toBe(true);

    // The native back bypasses every in-screen handler: plain unmount.
    host.unmount();
    mountedHost = null;
    const after = useCastStore.getState();
    expect(after.activeDevice).toEqual(tv);
    expect(after.screenVisible).toBe(false);
    expect(isCastPillVisible(after.activeDevice, after.screenVisible)).toBe(true);
    expect(mocked.stop).not.toHaveBeenCalled();
  });

  it('re-entry renders the STORED session device+title, never the launching route params', async () => {
    mocked.discover.mockResolvedValue([]);
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm9',
      mediaUrl: 'https://srv/x.m3u8',
      title: 'Stored Show',
    });

    // Re-entered from a DIFFERENT title's detail page.
    mockRouteParams.current = {
      mediaItemId: 'other',
      streamUrl: 'https://srv/other.m3u8',
      title: 'Different Movie',
    };
    const host = mount();
    await flush();
    host.rerender();

    expect(hasText(host.tree as El, 'Stored Show')).toBe(true);
    expect(hasText(host.tree as El, 'Living Room TV')).toBe(true);
    expect(hasText(host.tree as El, 'Different Movie')).toBe(false);
    // The mount takes over the poll with an immediate status read.
    expect(mocked.status).toHaveBeenCalledWith(tv);
  });

  it('Stop from re-entry halts the device, clears the slot, and retires the pill', async () => {
    mocked.discover.mockResolvedValue([]);
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });
    mocked.stop.mockResolvedValue(undefined);
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm9',
      mediaUrl: 'https://srv/x.m3u8',
      title: 'Stored Show',
    });

    const host = mount();
    await flush();
    host.rerender();
    // Only one control surface while the screen is up.
    expect(useCastStore.getState().screenVisible).toBe(true);

    press(host, '⏹ Stop');
    await flush();

    expect(mocked.stop).toHaveBeenCalledWith(tv);
    const after = useCastStore.getState();
    expect(after.activeDevice).toBeNull();
    expect(after.activeMedia).toBeNull();
    expect(isCastPillVisible(after.activeDevice, after.screenVisible)).toBe(false);
  });

  it('Switch device detaches WITHOUT stopping and re-opens the picker', async () => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm9',
      mediaUrl: 'https://srv/x.m3u8',
      title: 'Stored Show',
    });

    const host = mount();
    await flush();
    host.rerender();

    press(host, 'Switch device');
    // Synchronous store primitive — no await needed.
    expect(mocked.stop).not.toHaveBeenCalled();
    const mid = useCastStore.getState();
    expect(mid.activeDevice).toBeNull();
    expect(mid.activeMedia).toBeNull();

    host.rerender();
    expect(hasText(host.tree as El, 'Cast to a device')).toBe(true);
    const after = useCastStore.getState();
    expect(isCastPillVisible(after.activeDevice, after.screenVisible)).toBe(false);
  });

  it('server-confirmed end WHILE ON the transport view retires the screen to the picker', async () => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.status.mockResolvedValue({ active: false });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm9',
      mediaUrl: 'https://srv/x.m3u8',
      title: 'Stored Show',
    });

    const host = mount();
    await flush(); // the mount's immediate refreshStatus reads active:false
    host.rerender();

    expect(useCastStore.getState().activeDevice).toBeNull();
    expect(hasText(host.tree as El, 'Cast to a device')).toBe(true);
    expect(mocked.stop).not.toHaveBeenCalled();
  });
});

// ── MW-098 (review mobile__casualgamer #1): cast failures speak USER prose ──
// The four catch blocks used to print raw Error text — "Network Error",
// "Request failed with status code 404" — straight into the Alert. They now
// route through the same apiErrorMessage door the login lane uses (the repo's
// established error-copy choke point): transport class → the reachability
// checklist; contract {error,code} body → catalog copy. The screen's own
// fallbacks stay behind it for junk bodies.

describe('CastScreen — MW-098 error copy rides apiErrorMessage', () => {
  let alertSpy: jest.SpyInstance;
  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    alertSpy.mockRestore();
  });

  const castFailWith = async (err: unknown) => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.castTo.mockRejectedValue(err);
    const host = mount();
    await flush();
    host.rerender();
    pressDeviceCard(host, tv);
    await flush();
    host.unmount();
    mountedHost = null;
  };

  it('transport-class failure renders the reachability checklist, not "Network Error"', async () => {
    await castFailWith(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    const copy = alertSpy.mock.calls.find((c) => c[0] === 'Cast failed')?.[1];
    expect(copy).toBe(SERVER_UNREACHABLE_MESSAGE);
    expect(copy).not.toContain('Network Error');
  });

  it('contract {error,code} body renders catalog copy, not the raw axios status line', async () => {
    await castFailWith(
      Object.assign(new Error('Request failed with status code 404'), {
        response: { status: 404, data: { error: 'nope', code: 'not_found' } },
      }),
    );
    const copy = alertSpy.mock.calls.find((c) => c[0] === 'Cast failed')?.[1];
    expect(copy).toBe('That item could not be found on this server.');
    expect(copy).not.toContain('Request failed');
  });
});

// ── phlix-mobile-ui-023 (S-ui-19): a refused seek must not move the tally ──
// The scrub counter is optimistic: setPositionMs(next) fires BEFORE the
// transport call. Without a rollback, every rejected ±15s tap permanently
// desyncs the displayed position from the device — the counter drifts while
// the TV never moved. (The live-sync leg rides the data-group change that
// carries session_position through CastManager.normalizeStatus; until that
// lands, honesty at failure time is the whole law.)
describe('CastScreen — phlix-mobile-ui-023 failed-seek rollback', () => {
  let alertSpy: jest.SpyInstance;
  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    alertSpy.mockRestore();
  });

  // Land on the transport view with a seek-capable backend (Chromecast).
  // Every manager call this harness leans on is pinned HERE: mockResolved/-
  // Reject implementations survive jest.clearAllMocks across describes, so
  // an earlier suite's rejected castTo must not leak into mountTransport.
  const mountTransport = async (): Promise<HookHost> => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.castTo.mockResolvedValue({ sessionId: 's1', deviceId: 'cc1', state: 'playing' });
    mocked.status.mockResolvedValue({ active: true, state: 'playing', sessionId: 's1' });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm1',
      mediaUrl: 'https://srv/stream.m3u8',
      title: 'Rollback Show',
    });
    const host = mount();
    await flush();
    host.rerender();
    return host;
  };

  // Press a ±15s button and wait for the (mocked) transport call to settle.
  const fireSeek = async (host: HookHost, needle: string): Promise<void> => {
    press(host, needle);
    await flush();
    host.rerender();
  };

  it('rejected seek rolls positionMs back — a refused tap never desyncs the counter', async () => {
    const host = await mountTransport();
    expect(hasText(host.tree, '0:00')).toBe(true);

    mocked.seek.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 500'), {
        response: { status: 500, data: { error: 'nope', code: 'internal_error' } },
      }),
    );

    await fireSeek(host, '15s ⏩');
    // Optimistic 0:15 was shown mid-call; the rejection must erase the trace.
    expect(hasText(host.tree, '0:15')).toBe(false);
    expect(hasText(host.tree, '0:00')).toBe(true);
    expect(mocked.seek).toHaveBeenCalledWith(tv, 15000);
    expect(alertSpy.mock.calls.some((c) => c[0] === 'Seek failed')).toBe(true);
  });

  it('accepted seek still advances and rewinds the tally (rollback keeps the happy path)', async () => {
    const host = await mountTransport();
    mocked.seek.mockResolvedValue(undefined);

    await fireSeek(host, '15s ⏩');
    expect(hasText(host.tree, '0:15')).toBe(true);

    await fireSeek(host, '⏪ 15s');
    expect(hasText(host.tree, '0:00')).toBe(true);
    expect(mocked.seek).toHaveBeenLastCalledWith(tv, 0);
  });

  // S-mui-033 (finding mobile-ui-043): the rollback is GUARDED by a
  // current-value equality. Two rapid taps race: B (+15s) stays in flight
  // while C (+15s again) is accepted. When B's rejection lands late, an
  // unguarded setPositionMs(prev) rewound the tally to 0:15 — clobbering
  // C's accepted 0:30. The functional setter is the equality check: revert
  // only while the tally still reads what THIS operation wrote.
  it('stale rejection (B) after a newer accepted seek (C) leaves C standing', async () => {
    const host = await mountTransport();
    let rejectB: ((err: Error) => void) | null = null;
    mocked.seek
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectB = reject;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve(undefined));

    // B: +15s — the optimistic 0:15 shows, the transport call stays in flight.
    press(host, '15s ⏩');
    await flush();
    host.rerender();
    expect(hasText(host.tree, '0:15')).toBe(true);

    // C: +15s again — 0:30, accepted.
    press(host, '15s ⏩');
    await flush();
    host.rerender();
    expect(hasText(host.tree, '0:30')).toBe(true);

    // B's rejection lands AFTER C succeeded.
    (rejectB as unknown as (err: Error) => void)(new Error('late refusal'));
    await flush();
    host.rerender();

    expect(mocked.seek).toHaveBeenNthCalledWith(1, tv, 15000);
    expect(mocked.seek).toHaveBeenNthCalledWith(2, tv, 30000);
    // C stands: no rewind to 0:15 (B's optimistic value) or 0:00 (B's prev).
    expect(hasText(host.tree, '0:30')).toBe(true);
    // The failure is still surfaced honestly.
    expect(alertSpy.mock.calls.some((c) => c[0] === 'Seek failed')).toBe(true);
  });
});

// ── S-ui-25 r1 issue 2: the transport-state badge renders HUMAN copy ─────
// TRANSPORT_STATE_LABELS / transportStateLabel are file-local and had zero
// behavioral coverage: deleting the map, or reverting the badge to
// `transport?.state ?? 'Connecting…'`, kept every other test green — the
// no-tooth class this step's helper pins exist to close. The wire is
// mixed-case by backend (UPnP reports 'PLAYING', DLNA passes 'NO_MEDIA'
// through), so the mock payloads KEEP the raw tokens (display-only law) and
// the assertions pin what the user sees.
describe('CastScreen — S-ui-25 transport-state badge copy', () => {
  // Land on the transport view with `state` as the raw token the device
  // reported. Every manager impl is re-set HERE so a prior suite's stubbed
  // resolution can never leak (clearAllMocks keeps implementations).
  const mountTransportReporting = async (state: string): Promise<HookHost> => {
    mocked.discover.mockResolvedValue([tv]);
    mocked.castTo.mockResolvedValue({ sessionId: 's1', deviceId: 'cc1', state });
    mocked.status.mockResolvedValue({ active: true, state, sessionId: 's1' });
    await useCastStore.getState().castTo(tv, {
      mediaItemId: 'm1',
      mediaUrl: 'https://srv/stream.m3u8',
      title: 'Badge Show',
    });
    const host = mount();
    await flush(); // the mount's immediate status read lands transport
    host.rerender();
    expect(hasText(host.tree as El, 'Badge Show')).toBe(true);
    return host;
  };

  it('mixed-case wire token PLAYING renders "Playing", never the raw token', async () => {
    const host = await mountTransportReporting('PLAYING');
    expect(hasText(host.tree, 'Playing')).toBe(true);
    expect(hasText(host.tree, 'PLAYING')).toBe(false);
  });

  it('DLNA-style NO_MEDIA renders "Idle", never the raw token', async () => {
    const host = await mountTransportReporting('NO_MEDIA');
    expect(hasText(host.tree, 'Idle')).toBe(true);
    expect(hasText(host.tree, 'NO_MEDIA')).toBe(false);
  });

  it('an unknown (future) state renders "Unknown" rather than leaking the token', async () => {
    const host = await mountTransportReporting('TRANSITIONING_X');
    expect(hasText(host.tree, 'Unknown')).toBe(true);
    expect(hasText(host.tree, 'TRANSITIONING_X')).toBe(false);
  });
});
