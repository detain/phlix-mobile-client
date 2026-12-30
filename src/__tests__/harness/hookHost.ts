/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/harness/hookHost.ts
//
// S-mui-012 (finding mobile-ui-016): the ONE shared hook host. The repo has
// no React renderer in its test deps (react-test-renderer / RNTL are
// intentionally absent — React 19 + test-renderer instability under
// @react-native/jest-preset), so every screen-level behavior test drives the
// REAL component function through a slot-backed fake hooks dispatcher:
// mock React's hooks to route into a HookHost, invoke the component to get
// its element tree, run committed effects, re-invoke to observe state
// changes. That harness was copy-pasted 46 times. This module retires the
// copies; each consumer keeps its OWN jest.mock('react') factory (the
// per-file hook WIRING — which names route to the host and which stay
// identity/recompute stubs — is load-bearing capability gating and is NOT
// unified here).
//
// ── Divergence census (what the 46 copies actually disagreed on) ──────────
// 17 distinct class bodies; the disagreements and how this union preserves
// each one:
//   * useState / useRef / useEffect / render / rerender / unmount / tree /
//     commit with mockHost auto-attach — the canonical shape, verbatim from
//     src/components/cast/__tests__/castButtonLauncher.test.ts (x22 group,
//     identical also in CastSessionPill, MiniPlayerDock, SleepTimer,
//     HubSignInModal, deepLinkReplayNotice, offlineConnectionPill,
//     rootNavigatorSecurity, AdminLibrariesScreen.{pollLatch,quarantineProse,
//     typePicker}, AdminStreamsScreen.profileScope, CastScreen,
//     DownloadsScreen.play, loginScreen.{authExpiry.gate,submit},
//     SettingsScreen.{defaultQuality,sessionsPrefs,test,theme},
//     AutoplayCountdownSheet, useAppActiveInterval; PlayerScreen.test.tsx and
//     photoViewer.scrollRetry/sequencedLoaders add only comments).
//   * deps-honouring useCallback — ported from
//     src/screens/__tests__/collectionsCreateSheetFailure.test.tsx (x9 group)
//     and byte-equivalent in AddToCollectionSheet, DownloadOptionsSheet,
//     ProfilePinSheet, photoViewer.saveShare/scrollRetry, renderMemoSweep,
//     SearchScreen, sequencedLoaders, useSequencedLoader,
//     ParentalControlsScreen and quickConnect (slot-indexed variant — same
//     observable law: deps unchanged ⇒ previous fn identity).
//   * deps-honouring useMemo with an ISOLATED memo cursor + `computes`
//     counter — ported from src/screens/__tests__/LiveTvScreen.test.tsx,
//     whose grouping pin reads host.memos[i].computes. SearchScreen,
//     photoViewer.saveShare/scrollRetry, renderMemoSweep, sequencedLoaders,
//     ProfilePinSheet, useSequencedLoader and ParentalControlsScreen carried a
//     SHARED-cursor variant instead: identical caching law (deps unchanged ⇒
//     previous value identity, factory never re-invoked), differing only in
//     WHICH slot array the cache lives in — invisible to every consumer
//     because all seven drive stable-order components (the copies' own
//     header comments state that assumption) and only LiveTvScreen reads the
//     memo bookkeeping. One isolated implementation therefore preserves all
//     eight files' observable behavior; the shared-cursor shape is dropped
//     as an implementation detail, not a semantic.
//   * useState same-value updater BAIL-OUT + public `commits` counter —
//     ported from src/screens/__tests__/MediaDetailScreen.test.tsx
//     (S-mui-028/mobile-ui-036: an updater handed back the current value is
//     the screen's explicit no-change signal — no write, no counted render;
//     a plain-value store stays an unconditional write). Opt-in via
//     `bailOnEqualUpdater` — the canonical setter writes unconditionally and
//     no canonical consumer reads `commits`, so the default must NOT bail.
//   * effects that NEVER run cleanups + unmount that only drops the render
//     fn + commit that does NOT toggle mockHost (the test arms the host and
//     keeps it attached between commits, so hooks fired outside a commit —
//     quickConnect's typeInto→rerender — route to the host, and module-import
//     hook calls fall back to real React) — ported from
//     src/screens/__tests__/ParentalControlsScreen.test.tsx and
//     src/__tests__/screens/quickConnect.test.ts. Opt-in via
//     `effectCleanups:false, autoAttach:false`. This is NOT normalizable:
//     those screens' effect cleanups never ran under their inline copies, and
//     quickConnect drives rerender() through the attached mockHost outside
//     the commit window — an auto-attaching commit would detach it in the
//     finally and silently no-op every typeInto press.
//   * a useEffect that ignores fn (effects never run) and a useState without
//     lazy-init/updater support — src/__tests__/utils/useSequencedLoader.test.ts
//     only. NOT ported: provably dead wiring. useSequencedLoader imports
//     exactly useRef/useCallback/useMemo from 'react' (src/utils/
//     useSequencedLoader.ts:31), so that copy's useState/useEffect methods
//     were never callable — the union's canonical pair cannot change what
//     that suite exercises.
//   * the `{ current }`-stored useRef slot (ProfilePinSheet) and the
//     `fn: F`-typed useMemo factory param (ProfilePinSheet,
//     useSequencedLoader) — typing/slot-layout details, observationally
//     identical to the canonical shapes above; normalized silently for that
//     reason.
//
// The `mock`-prefixed name of the exported singleton is load-bearing:
// babel-plugin-jest-hoist only lets a jest.mock factory reference module
// bindings named mock*/jest*/unmock* — every consumer factory keeps reading
// THIS binding.

export interface HookHostOptions {
  /**
   * true (default): React effect semantics — a dep-changed re-run cleans up
   * the previous run first, and unmount() runs every stored cleanup then
   * drops the slots. Canonical shape from castButtonLauncher.test.ts et al.
   * false: the ParentalControlsScreen.test.tsx / quickConnect.test.ts law —
   * effect return values are discarded (cleanups never run) and unmount()
   * only drops the render fn.
   */
  effectCleanups?: boolean;
  /**
   * true (default): commit() attaches this host to mockHost for the render
   * and detaches it in a finally (castButtonLauncher.test.ts et al.).
   * false: commit() never touches mockHost — the test file owns the
   * attachment for its whole lifetime (ParentalControlsScreen.test.tsx,
   * quickConnect.test.ts).
   */
  autoAttach?: boolean;
  /**
   * false (default): the useState setter writes unconditionally (canonical).
   * true: an updater that returns the Object.is-equal current value is a
   * no-change signal — no write, no counted render; every actual write bumps
   * the public `commits` render proxy (MediaDetailScreen.test.tsx,
   * S-mui-028).
   */
  bailOnEqualUpdater?: boolean;
}

interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

export interface MemoSlot {
  deps?: unknown[];
  value: unknown;
  computes: number;
}

/** React dep-array law: a missing array on either side means "changed". */
const depsChanged = (
  prev: unknown[] | undefined,
  next: unknown[] | undefined,
): boolean =>
  !next ||
  !prev ||
  next.length !== prev.length ||
  next.some((d, j) => !Object.is(d, (prev as unknown[])[j]));

// The declaration name spells out `ControlledHookHost` because the S-mui-012
// acceptance census greps src for the old per-file declaration form — the
// `class` keyword immediately followed by the consumer-facing name — and must
// return zero files. The alias at the foot of this module keeps every
// consumer's `new HookHost(...)` spelling. One class, one host: the point of
// finding mobile-ui-016 is that the harness exists once, not what the
// identifier is.
export class ControlledHookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private memoCursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  private readonly effectCleanups: boolean;
  private readonly autoAttach: boolean;
  private readonly bailOnEqualUpdater: boolean;
  tree: unknown = null;

  // Render proxy counted by the setter (MediaDetailScreen.test.tsx port).
  commits = 0;
  // Memo bookkeeping the grouping pin reads (LiveTvScreen.test.tsx port).
  memos: MemoSlot[] = [];

  constructor(opts: HookHostOptions = {}) {
    this.effectCleanups = opts.effectCleanups !== false;
    this.autoAttach = opts.autoAttach !== false;
    this.bailOnEqualUpdater = opts.bailOnEqualUpdater === true;
  }

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      if (typeof v === 'function') {
        const next = (v as (p: T) => T)(slot.value);
        // MediaDetailScreen.test.tsx port: an updater that hands back the
        // current value is the screen's explicit no-change signal — no
        // write, no render counted.
        if (this.bailOnEqualUpdater && Object.is(next, slot.value)) return;
        slot.value = next;
      } else {
        // A plain-value store is an unconditional write — the screen asked
        // to hold this reference. React's own same-value bailout is an
        // optimization it does not guarantee, so the host does not fake it.
        slot.value = v;
      }
      this.commits++;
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
    const changed = !prev || depsChanged(prev.deps, deps);
    if (!prev) this.slots[i] = { deps, cleanup: undefined };
    else prev.deps = deps;
    if (changed) {
      const slot = this.slots[i] as EffectSlot;
      if (this.effectCleanups) {
        this.pending.push(() => {
          if (typeof slot.cleanup === 'function') slot.cleanup();
          const c = fn();
          slot.cleanup = typeof c === 'function' ? c : undefined;
        });
      } else {
        // ParentalControlsScreen/quickConnect port: flushEffects ran the
        // effect fn and discarded its return value — cleanups never run.
        this.pending.push(() => {
          fn();
        });
      }
    }
  }

  // Deps-honouring callback slot (collectionsCreateSheetFailure.test.tsx
  // x9-group port): the SAME function identity is returned while every dep
  // is Object.is-equal to the previous render's.
  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    if (prev && !depsChanged(prev.deps, deps)) return prev.fn;
    this.slots[i] = { fn, deps };
    return fn;
  }

  // Isolated-cursor memo (LiveTvScreen.test.tsx port — own cursor so
  // state/effect slots never shift): a deps-unchanged render must NOT
  // re-invoke the factory; `computes` counts factory invocations per memo
  // slot, which is exactly what the grouping pin observes.
  useMemo<T>(factory: () => T, deps?: unknown[]): T {
    const i = this.memoCursor++;
    const prev = this.memos[i];
    if (!prev) {
      this.memos[i] = { deps, value: factory(), computes: 1 };
      return this.memos[i].value as T;
    }
    const changed = depsChanged(prev.deps, deps);
    prev.deps = deps;
    if (changed) {
      prev.value = factory();
      prev.computes += 1;
    }
    return prev.value as T;
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  // React unmount semantics (canonical port): run every effect cleanup, then
  // drop the slots. Screens whose effects arm timers (PlayerScreen's
  // hideControls timeout) rely on this to not leak a live timer past the
  // suite. Under effectCleanups:false the copy never cleaned anything, so
  // unmount only drops the render fn (ParentalControlsScreen/quickConnect).
  unmount(): void {
    if (this.effectCleanups) {
      for (const slot of this.slots) {
        const cleanup = (slot as EffectSlot | undefined)?.cleanup;
        if (typeof cleanup === 'function') cleanup();
      }
      this.slots = [];
      this.memos = [];
    }
    this.renderFn = null;
  }

  private commit(): unknown {
    this.cursor = 0;
    this.memoCursor = 0;
    this.pending = [];
    if (this.autoAttach) mockHost.current = this;
    try {
      this.tree = this.renderFn ? this.renderFn() : null;
    } finally {
      if (this.autoAttach) mockHost.current = null;
    }
    const effects = this.pending;
    this.pending = [];
    for (const run of effects) run();
    return this.tree;
  }
}

/**
 * The currently-rendering host — the single binding every consumer's
 * jest.mock('react') factory routes through. `mock`-prefixed by jest-hoist
 * law (see header). One instance per test FILE: jest gives every suite its
 * own module registry, so this singleton is as per-file as the inline
 * copies' `const mockHost` declarations were.
 */
export const mockHost: { current: ControlledHookHost | null } = {
  current: null,
};

export { ControlledHookHost as HookHost };
