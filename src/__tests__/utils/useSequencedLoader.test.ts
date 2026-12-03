/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/utils/useSequencedLoader.test.ts
//
// S-ui-20 (phlix-mobile-ui-025): the generation-ref seam factored out of
// LibraryScreen (MOB-7) and SyncPlayModal (MW-023). The laws pinned here are
// the ones every sequenced screen now leans on:
//
//   * nextGeneration() opens a run and makes every EARLIER token stale;
//   * currentGeneration() reads the newest token WITHOUT opening a run — the
//     load-more continuation;
//   * isCurrent() decides every paint, and only the newest run passes;
//   * the returned object is identity-stable across renders, so it may sit in
//     a loader's useCallback deps without re-arming effects on every render.
//
// No React renderer exists in this repo; the hook runs on the controlled hook
// host (same venue as useAppActiveInterval.test.ts), with a deps-aware
// useMemo/useCallback so recompute-on-render is modelled faithfully.

interface EffectSlot {
  deps?: unknown[];
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private renderFn: (() => unknown) | null = null;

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

  useMemo<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = (fn as () => F)();
    this.slots[i] = { value, deps };
    return value;
  }

  useEffect(_fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    const prev = this.slots[i] as EffectSlot | undefined;
    if (!prev) this.slots[i] = { deps };
    else prev.deps = deps;
  }

  useState<T>(init: T): [T, (v: T) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { value: init };
    const slot = this.slots[i] as { value: T };
    return [slot.value, (v: T) => (slot.value = v)];
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    mockHost.current = this;
    try {
      return this.renderFn!();
    } finally {
      mockHost.current = null;
    }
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
    useMemo: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn as never, deps),
    useEffect: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useEffect(fn as never, deps),
  };
});

import { useSequencedLoader } from '../../utils/useSequencedLoader';
import type { SequencedLoader } from '../../utils/useSequencedLoader';

let host: HookHost;

function mount(): SequencedLoader {
  host = new HookHost();
  return host.render(() => useSequencedLoader()) as SequencedLoader;
}

describe('S-ui-20 — useSequencedLoader generation law', () => {
  it('before any run, token 0 is current (a continuation paints)', () => {
    const loader = mount();
    expect(loader.currentGeneration()).toBe(0);
    expect(loader.isCurrent(0)).toBe(true);
    expect(loader.isCurrent(1)).toBe(false);
  });

  it('nextGeneration opens a run and makes every earlier token stale', () => {
    const loader = mount();
    const first = loader.nextGeneration();
    expect(first).toBe(1);
    expect(loader.isCurrent(first)).toBe(true);

    const second = loader.nextGeneration();
    expect(second).toBe(2);
    expect(loader.isCurrent(first)).toBe(false); // MW-023: stale loses.
    expect(loader.isCurrent(second)).toBe(true);
  });

  it('currentGeneration reads without opening a run (load-more continues)', () => {
    const loader = mount();
    const reset = loader.nextGeneration();
    const page = loader.currentGeneration();
    expect(page).toBe(reset);
    expect(loader.isCurrent(page)).toBe(true);
    // Reading the token never supersedes the live run (MOB-7: a page must
    // not invalidate its own list).
    expect(loader.currentGeneration()).toBe(reset);
  });

  it('the guard survives a re-render with stable identity', () => {
    const loader = mount();
    const reloaded = host.rerender() as SequencedLoader;
    expect(reloaded).toBe(loader); // deps-stable useMemo: no per-render churn
    expect(reloaded.isCurrent).toBe(loader.isCurrent);

    const token = loader.nextGeneration();
    expect((host.rerender() as SequencedLoader).isCurrent(token)).toBe(true);
    // A reset issued through a re-rendered closure still invalidates, and
    // the fresh token passes, because the counter lives in a stable ref.
    const after = (host.rerender() as SequencedLoader).nextGeneration();
    expect((host.rerender() as SequencedLoader).isCurrent(token)).toBe(false);
    expect((host.rerender() as SequencedLoader).isCurrent(after)).toBe(true);
  });

  it('two mounted guards are independent (parallel loaders do not cross-supersede)', () => {
    const a = mount();
    const bHost = new HookHost();
    const b = bHost.render(() => useSequencedLoader()) as SequencedLoader;

    const tokenA = a.nextGeneration();
    expect(b.isCurrent(tokenA)).toBe(false);
    expect(b.currentGeneration()).toBe(0); // untouched by a's run
    const tokenB = b.nextGeneration();
    expect(a.isCurrent(tokenA)).toBe(true); // b's run does not supersede a
    expect(b.isCurrent(tokenB)).toBe(true); // and a's run does not supersede b
  });
});
