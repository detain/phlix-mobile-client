/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/collections/__tests__/AddToCollectionSheet.test.tsx
//
// S-mobile-once-11 (finding phlix-mobile-once-011, high): collections could
// be created and emptied but NEVER filled — zero add-to-collection UI. This
// sheet is the fill path. The laws pinned here:
//   * the sheet lists the user's collections and calls the store mutators
//     (addItem for a single item, bulkAdd for a batch — the wire built for
//     it) with the exact (collectionId, itemIds) pair;
//   * smart collections never appear as targets (canEditItems law — the
//     server refuses hand writes to a saved-playlist-backed collection);
//   * opening with an empty store triggers exactly one loadCollections;
//   * the confirm control stays disabled until a collection is selected;
//   * success closes; the selection resets on the next open.
//
// Venue: no React renderer exists in this repo (see PlayerScreen.test.tsx's
// rationale) — the component is driven through the controlled hook host with
// a fake store, and assertions walk the returned element tree.

// ── controlled hook host (ported from SearchScreen.test.tsx) ─────────────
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

  // Deps-honouring memo slot (React semantics): the SAME function identity
  // is returned while every dep is Object.is-equal to the previous render's.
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

// `mock`-prefixed so the jest.mock factory below may reference it (jest rule).
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── fake store + inert collaborators ───────────────────────────────────────
import type { Collection } from '../../../types/collection';

const baseCollection = (over: Partial<Collection>): Collection => ({
  id: 'c1',
  name: 'Favorites',
  library_id: 'lib1',
  smart_playlist_id: null,
  parent_id: null,
  sort_order: 0,
  is_smart: false,
  created_at: '2026-06-27T00:00:00Z',
  updated_at: '2026-06-27T00:00:00Z',
  ...over,
});

const mockStoreState: {
  collections: Collection[];
  loadCollections: jest.Mock;
  addItem: jest.Mock;
  bulkAdd: jest.Mock;
} = {
  collections: [],
  loadCollections: jest.fn(async () => undefined),
  addItem: jest.fn(async () => undefined),
  bulkAdd: jest.fn(async () => undefined),
};

jest.mock('../../../stores/useCollectionStore', () => ({
  useCollectionStore: Object.assign(
    (selector: (s: typeof mockStoreState) => unknown) =>
      selector(mockStoreState),
    { getState: () => mockStoreState }
  ),
}));

jest.mock('../../../api/client', () => ({
  apiErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback,
}));

jest.mock('../../../utils/haptics', () => ({
  fireHaptic: jest.fn(),
}));

import AddToCollectionSheet from '../AddToCollectionSheet';

// ── tree walkers (QualityMenu.test.tsx vocabulary) ─────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findAll(node: unknown, pred: (el: El) => boolean): El[] {
  const out: El[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isEl(n)) {
      if (pred(n)) out.push(n);
      walk(n.props.children);
    }
  };
  walk(node);
  return out;
}

const findOne = (node: unknown, pred: (el: El) => boolean): El | undefined =>
  findAll(node, pred)[0];

const rowFor = (tree: unknown, collectionId: string): El | undefined =>
  findOne(tree, (el) => el.props.testID === `add-to-collection-${collectionId}`);

const confirmButton = (tree: unknown): El | undefined =>
  findOne(tree, (el) => el.props.testID === 'add-to-collection-confirm');

const hasText = (tree: unknown, needle: string): boolean =>
  findAll(tree, (el) => {
    const c = el.props.children;
    return typeof c === 'string' && c.includes(needle);
  }).length > 0;

const MANUAL_A = baseCollection({ id: 'c1', name: 'Favorites' });
const MANUAL_B = baseCollection({ id: 'c2', name: 'Rewatch' });
const SMART = baseCollection({
  id: 'c3',
  name: 'Recent',
  is_smart: true,
  smart_playlist_id: 'sp1',
});

const renderSheet = (
  host: HookHost,
  props: { mediaItemIds: string[]; onClose: jest.Mock },
  visible = true
) =>
  host.render(() =>
    (AddToCollectionSheet as unknown as (p: unknown) => unknown)({
      visible,
      mediaItemIds: props.mediaItemIds,
      onClose: props.onClose,
    })
  );

const press = (el: El | undefined) => {
  const handler = el?.props.onPress as ((...a: unknown[]) => unknown) | undefined;
  return handler ? handler() : Promise.resolve();
};

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
};

describe('AddToCollectionSheet (S-mobile-once-11)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStoreState.collections = [MANUAL_A, MANUAL_B, SMART];
  });

  it('lists every hand-editable collection and hides smart ones', () => {
    const host = new HookHost();
    const tree = renderSheet(host, { mediaItemIds: ['m1'], onClose: jest.fn() });
    expect(rowFor(tree, 'c1')).toBeDefined();
    expect(rowFor(tree, 'c2')).toBeDefined();
    expect(rowFor(tree, 'c3')).toBeUndefined();
    // The filtered-away kind is disclosed, not silently missing.
    expect(hasText(tree, 'Smart collections')).toBe(true);
    expect(mockStoreState.loadCollections).not.toHaveBeenCalled();
  });

  it('pulls the collection list exactly once when the store is empty at open', () => {
    mockStoreState.collections = [];
    const host = new HookHost();
    const tree = renderSheet(host, { mediaItemIds: ['m1'], onClose: jest.fn() });
    expect(mockStoreState.loadCollections).toHaveBeenCalledTimes(1);
    expect(hasText(tree, 'No collections yet')).toBe(true);
  });

  it('a single item routes through store.addItem(collectionId, itemId)', async () => {
    const onClose = jest.fn();
    const host = new HookHost();
    let tree = renderSheet(host, { mediaItemIds: ['m1'], onClose });

    // Confirm is inert until something is selected.
    expect(confirmButton(tree)!.props.disabled).toBe(true);

    press(rowFor(tree, 'c1'));
    tree = host.rerender();
    const row = rowFor(tree, 'c1')!;
    expect((row.props.accessibilityState as { selected: boolean }).selected).toBe(
      true
    );
    expect(confirmButton(tree)!.props.disabled).toBe(false);

    await press(confirmButton(tree));
    await flush();

    expect(mockStoreState.addItem).toHaveBeenCalledTimes(1);
    expect(mockStoreState.addItem).toHaveBeenCalledWith('c1', 'm1');
    expect(mockStoreState.bulkAdd).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a batch routes through store.bulkAdd(collectionId, ids)', async () => {
    const onClose = jest.fn();
    const host = new HookHost();
    let tree = renderSheet(host, {
      mediaItemIds: ['e1', 'e2', 'e3'],
      onClose,
    });
    expect(hasText(tree, 'Add 3 Items to Collection')).toBe(true);

    press(rowFor(tree, 'c2'));
    tree = host.rerender();
    await press(confirmButton(tree));
    await flush();

    expect(mockStoreState.bulkAdd).toHaveBeenCalledTimes(1);
    expect(mockStoreState.bulkAdd).toHaveBeenCalledWith('c2', ['e1', 'e2', 'e3']);
    expect(mockStoreState.addItem).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('multi-selection fills each chosen collection, sequentially', async () => {
    const onClose = jest.fn();
    const host = new HookHost();
    let tree = renderSheet(host, { mediaItemIds: ['m1'], onClose });
    press(rowFor(tree, 'c1'));
    tree = host.rerender();
    press(rowFor(tree, 'c2'));
    tree = host.rerender();
    expect(hasText(tree, 'Add to 2 collections')).toBe(true);

    await press(confirmButton(tree));
    await flush();

    expect(mockStoreState.addItem.mock.calls).toEqual([
      ['c1', 'm1'],
      ['c2', 'm1'],
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('reopening starts with an empty selection (no stale checkmarks)', async () => {
    const onClose = jest.fn();
    const host = new HookHost();
    let tree = renderSheet(host, { mediaItemIds: ['m1'], onClose });
    press(rowFor(tree, 'c1'));
    tree = host.rerender();
    expect(
      (rowFor(tree, 'c1')!.props.accessibilityState as { selected: boolean })
        .selected
    ).toBe(true);
    await press(confirmButton(tree));
    await flush();

    // Close (visible flips false — the real navigation law) then reopen.
    renderSheet(host, { mediaItemIds: ['m1'], onClose }, false);
    renderSheet(host, { mediaItemIds: ['m1'], onClose });
    // The open-effect runs AFTER its commit (React paints the cleared
    // selection on the next frame): one more pass observes post-effect truth.
    host.rerender();
    const reopened = rowFor(host.tree, 'c1')!;
    expect(
      (reopened.props.accessibilityState as { selected: boolean }).selected
    ).toBe(false);
    expect(confirmButton(host.tree)!.props.disabled).toBe(true);
  });
});
