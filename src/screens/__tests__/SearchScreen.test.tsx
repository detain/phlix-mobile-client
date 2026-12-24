/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/SearchScreen.test.tsx
//
// Screen-level pin for the Search A–Z rail (campaign item M-MOBILE-19 r2,
// review mobile__a11y / mobile__gameux). The r1 review's MAJOR-1: the 44pt
// law was pinned only at helper level while the SCREEN consumed its own raw
// constants — its mutation probe M2b (`railButton: {...RAIL_BUTTON_LAYOUT,
// minHeight: 15}`, lint-clean, tsc-clean) left the entire suite green while
// silently re-breaking the exact law the item exists for. The cure: the
// screen now computes its rail geometry THROUGH the seam
// (railLetterTouchRect()), and this file drives the REAL SearchScreen through
// the repo's hook-host venue (no React renderer exists — see
// PlayerScreen.test.tsx's rationale) and asserts on the FLATTENED STYLE OF
// THE RENDERED TREE:
//
//   * the rail root is a ScrollView SIBLING of the results FlatList (the
//     responder-conflict layout law — never nested in a same-direction
//     scroller);
//   * every one of the 27 letters carries a literal-44x44pt laid-out
//     footprint from the screen path — the platform floor is written as a
//     literal here, so raising RAIL_TARGET_MIN_SIZE_PT can never
//     self-satisfy, and helper-computed == old-inline is asserted per letter
//     (the equivalence law for all 27 letters and both column widths);
//   * zero hitSlop anywhere on the rail: the minimum is layout-carried and
//     rows tile exactly (pitch == touch height, no margins), so the r1
//     reviewer's 12.3pt neighbour-bleed scenario is STRUCTURALLY impossible
//     — that is the actual responder-conflict guarantee we ship;
//   * the 27-row column measures 1188pt > the 320pt smallest viewport, and
//     the tree proves it lives inside a ScrollView (scroll is mandatory and
//     shipped, not assumed).
//
// All I/O collaborators (store, navigation, leaf components) are inert stubs;
// the geometry, gating and hooks run for real.
//
// Second law pinned here (M-MOBILE-69 memo law, fix-plan MOB-S3): the results
// grid's renderItem is HOISTED (useCallback, identity-stable across renders
// whose deps are unchanged) and hands MediaCard the UNBOUND `onPressItem`
// handler — never a per-cell `onPress={() => …(item)}` arrow, which defeats
// MediaCard's React.memo on every keystroke. The hook host's useCallback is
// a real deps-honouring memo slot (not identity), so reverting to an inline
// render fn or a bound arrow turns this file red.
//
// Third law pinned here (S-ui-43 / phlix-mobile-ui-074): the filter sheet
// late-mounts — the Modal's children are NULL while closed, so keystroke
// renders rebuild nothing — and the A–Z rail element is memoized per letter-
// index change, proven by element identity across a keystroke round-trip.
// This required the hook host's useMemo to grow real deps-honouring React
// semantics (it used to recompute every render, which could not observe a
// memo cache at all).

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

  // Deps-honouring memo slot (React semantics): the SAME function identity is
  // returned while every dep is Object.is-equal to the previous render's.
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

  // Deps-honouring value memo (React semantics). Upgraded by S-ui-43: the
  // memoized-rail law is only observable when useMemo caches like React does
  // — with the old always-recompute stub the cached rail element could never
  // survive a re-render, and the S-ui-43 identity probe would test the stub
  // instead of the screen.
  useMemo<T>(factory: () => T, deps?: unknown[]): T {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: T; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = factory();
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
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (factory: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(factory, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── inert collaborator mocks ───────────────────────────────────────────────
// The screen's state comes from a fake store the shape of which mirrors the
// real SearchState; the browse round-trip lives in `search`/`loadLetterIndex`
// (like PlayerScreen's round-tripping fake) so a rerender observes results
// landing end-to-end through the REAL screen gating (showRail law).
// S-ui-44 (phlix-mobile-ui-068): the fake's shape is pinned to the REAL store
// types (MediaFilters / MediaItem / LetterIndex via fixtures + src/types) so
// the mirror cannot drift from useSearchStore the way the loose blobs did.
interface FakeSearchState {
  query: string;
  filters: MediaFilters;
  results: MediaItem[];
  total: number;
  loading: boolean;
  error: string | null;
  letterIndex: LetterIndex | null;
  setQuery: jest.Mock;
  setFilters: jest.Mock;
  search: jest.Mock;
  loadLetterIndex: jest.Mock;
  jumpToLetter: jest.Mock;
  reset: jest.Mock;
}

const mockSearchState: FakeSearchState = {
  query: '',
  filters: makeFilters(),
  results: [],
  total: 0,
  loading: false,
  error: null,
  letterIndex: null,
  // S-ui-43: write-through like the real store (`setQuery: (query) => set({
  // query })`) so the screen's keystroke round-trip — handleChangeText →
  // store → selector — drives the REAL gating on rerender, not a hand-edited
  // fixture field. (jest.clearAllMocks keeps this implementation; only
  // resetAllMocks would strip it.)
  setQuery: jest.fn((query: string) => {
    mockSearchState.query = query;
  }),
  setFilters: jest.fn(),
  search: jest.fn(async () => {
    mockSearchState.results = [makeMediaItem({ id: 'm1' })];
    mockSearchState.total = 1;
    mockSearchState.loading = false;
  }),
  loadLetterIndex: jest.fn(async () => {
    const letters = [
      '#',
      ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)),
    ];
    mockSearchState.letterIndex = makeLetterIndex(letters);
  }),
  jumpToLetter: jest.fn(),
  reset: jest.fn(),
};
jest.mock('../../stores/useSearchStore', () => ({
  useSearchStore: (sel: (s: unknown) => unknown) => sel(mockSearchState),
}));

// One navigation object for the life of the screen — react-navigation's
// useNavigation() is referentially stable, and the memo law depends on it.
const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));

// Leaf components: the hook host keeps them as unrendered element types, so
// the stubs are NEVER called — they only need to exist for the import and to
// give the SearchBar element an identity to press.
jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
}));
jest.mock('../../components/ui/SearchBar', () => ({
  SearchBar: () => null,
}));
jest.mock('../../components/media/MediaCard', () => ({
  MediaCard: () => null,
}));
jest.mock('../../components/ui/EmptyState', () => ({
  EmptyState: () => null,
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({
  ErrorView: () => null,
}));

import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  TouchableOpacity,
  View,
} from 'react-native';
import SearchScreen from '../SearchScreen';
import { railLetterTouchRect, RAIL_LETTERS } from '../search/searchScreenHelpers';
import type { MediaItem } from '../../types/media';
import type { MediaFilters, LetterIndex } from '../../types/search';
// S-ui-44 (phlix-mobile-ui-068): shared tree vocabulary + typed factories.
import {
  findEl,
  findEls,
  flatStyle,
  isEl,
  type TreeEl,
} from '../../__tests__/fixtures/elementTree';
import { flush } from '../../__tests__/fixtures/async';
import {
  makeFilters,
  makeLetterIndex,
  makeMediaItem,
} from '../../__tests__/fixtures/screens';

const SearchBarStub = (
  jest.requireMock('../../components/ui/SearchBar') as { SearchBar: unknown }
).SearchBar;
const MediaCardStub = (
  jest.requireMock('../../components/media/MediaCard') as { MediaCard: unknown }
).MediaCard;

// The platform floor as a LITERAL (never the imported constant): the law this
// file exists for is pinned against the platform, not against itself.
const PLATFORM_MIN_TOUCH_PT = 44;
const SMALLEST_SUPPORTED_VIEWPORT_PT = 320;

// ── tree helpers / style folding: shared via src/__tests__/fixtures (S-ui-44)

// The rail's ScrollView: the ONLY fast-decelerating scroller the screen
// builds (the filter modal's ScrollView has no decelerationRate).
const isRailScroll = (el: TreeEl): boolean =>
  el.type === ScrollView && el.props.decelerationRate === 'fast';

// Rail letter buttons: role + single-glyph label + press handler — the a11y
// contract r1 shipped, reused here as the identity hook for geometry law.
const isRailLetter = (el: TreeEl): boolean =>
  el.type === TouchableOpacity &&
  el.props.accessibilityRole === 'button' &&
  typeof el.props.accessibilityLabel === 'string' &&
  /^[A-Z#]$/.test(el.props.accessibilityLabel as string) &&
  typeof el.props.onPress === 'function';

const railLetters = (tree: unknown): TreeEl[] => findEls(tree, isRailLetter);

function mount() {
  const host = new HookHost();
  return {
    host,
    render: () => host.render(() => (SearchScreen as unknown as () => unknown)()),
    rerender: () => host.rerender(),
  };
}

// Bring the screen up in BROWSE mode with results: the user flow is a blank-
// query submit (SearchBar onSubmit → performSearch → store round-trip), which
// flips hasSearched, lands results and fills the letter index — the real
// gating path, not a props shortcut.
async function bootBrowseWithResults() {
  resetSearchState();
  const h = mount();
  h.render();
  const bar = findEl(h.host.tree, (el) => el.type === SearchBarStub);
  expect(bar).not.toBeNull();
  await (bar!.props.onSubmit as () => Promise<void>)();
  await flush();
  h.rerender();
  return h;
}

function resetSearchState() {
  mockSearchState.query = '';
  mockSearchState.filters = makeFilters();
  mockSearchState.results = [];
  mockSearchState.total = 0;
  mockSearchState.loading = false;
  mockSearchState.error = null;
  mockSearchState.letterIndex = null;
}

beforeEach(() => {
  jest.clearAllMocks();
  resetSearchState();
});

describe('SearchScreen A–Z rail — screen-level law (M-MOBILE-19 r2 / MAJOR-1)', () => {
  it('renders the rail as a ScrollView SIBLING of the results list, never nested', async () => {
    const h = await bootBrowseWithResults();
    const rail = findEl(h.host.tree, isRailScroll);
    expect(rail).not.toBeNull();

    // The rail and the results FlatList share the results row (flex:1,
    // flexDirection:'row') — a sibling, so hit-testing dispatches
    // exclusively (2666d4f responder-conflict layout law).
    const rows = findEls(
      h.host.tree,
      (el) =>
        el.type === View &&
        flatStyle(el.props.style).flex === 1 &&
        flatStyle(el.props.style).flexDirection === 'row'
    );
    expect(rows).toHaveLength(1);
    const kids = (Array.isArray(rows[0].props.children)
      ? rows[0].props.children
      : [rows[0].props.children]
    ).filter(isEl);
    expect(kids.some((k) => k.type === FlatList)).toBe(true);
    expect(kids.some((k) => k === rail)).toBe(true);
    // Not nested: the FlatList carries data as PROPS only (no children).
    expect(findEls(kids.find((k) => k.type === FlatList)!.props.children, isRailScroll)).toHaveLength(0);
  });

  it('gives ALL 27 rendered letters a literal 44x44pt footprint from the screen path', async () => {
    const h = await bootBrowseWithResults();
    const letters = railLetters(h.host.tree);

    // Right set, right order — 26 letters + the '#' bucket, from the tree.
    expect(letters).toHaveLength(27);
    expect(letters.map((l) => l.props.accessibilityLabel)).toEqual(RAIL_LETTERS);

    const seamRect = railLetterTouchRect();
    for (const l of letters) {
      const style = flatStyle(l.props.style);
      // Screen-path floor against the LITERAL platform minimum (r1 M2b
      // mutation — minHeight:15 — reddens exactly here):
      expect(style.width).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
      expect(style.minHeight).toBeGreaterThanOrEqual(PLATFORM_MIN_TOUCH_PT);
      // Equivalence law for every letter/width: seam-computed == old-inline
      // == the r1-shipped 44pt geometry (identical values, new conduit).
      expect(style.width).toBe(seamRect.width);
      expect(style.minHeight).toBe(seamRect.height);
      expect([seamRect.width, seamRect.height]).toEqual([
        PLATFORM_MIN_TOUCH_PT,
        PLATFORM_MIN_TOUCH_PT,
      ]);
      // The letter glyph IS the label (a11y contract, i18n-invariant).
      const textEl = findEl(l.props.children, (el) => typeof el.props.children === 'string');
      expect(textEl!.props.children).toBe(l.props.accessibilityLabel);
    }
  });

  it('ships zero hitSlop on the rail — layout carries the minimum, neighbour bleed is structurally impossible', async () => {
    const h = await bootBrowseWithResults();
    const letters = railLetters(h.host.tree);
    const rail = findEl(h.host.tree, isRailScroll)!;

    // Responder-conflict law (M-MOBILE-19): the r1 reviewer measured that
    // slop-filling 15pt stacked rows needs (44-15)/2 = 14.5pt each way,
    // i.e. ~12.3pt of claimed area already belonged to a neighbour. We ship
    // that impossibility structurally: NO letter (nor the column) declares
    // hitSlop, so a touch point can only ever resolve to laid-out geometry…
    for (const l of letters) {
      expect(l.props.hitSlop).toBeUndefined();
    }
    expect(rail.props.hitSlop).toBeUndefined();
    // …and the laid-out rows tile EXACTLY: touch height == row pitch (the
    // style carries no margin, positive or negative), so adjacent touch
    // rects are disjoint — each 44pt row belongs to one letter alone. This
    // is the actual guarantee pinned: overlap requires slop or negative
    // margins, and the screen ships neither.
    const rect = railLetterTouchRect();
    for (const l of letters) {
      const style = flatStyle(l.props.style);
      expect(style.height).toBeUndefined(); // flexible column: pitch == minHeight == rect height
      expect(style.minHeight).toBe(rect.height);
      expect(style.marginTop ?? 0).toBe(0);
      expect(style.marginBottom ?? 0).toBe(0);
    }
  });

  it('measures the 27-row column at 1188pt > 320pt inside the shipped ScrollView', async () => {
    const h = await bootBrowseWithResults();
    const letters = railLetters(h.host.tree);
    const rect = railLetterTouchRect();

    // Column height is emergent layout: rows stacked shoulder-to-shoulder.
    const columnPt = letters.length * rect.height;
    expect(columnPt).toBe(27 * PLATFORM_MIN_TOUCH_PT); // literal 1188
    expect(columnPt).toBeGreaterThan(SMALLEST_SUPPORTED_VIEWPORT_PT);

    // And the scroll is real, from the tree: the rail root IS a ScrollView
    // (component identity), so every letter stays one flick away.
    expect(findEl(h.host.tree, isRailScroll)!.type).toBe(ScrollView);
  });

  it('sizes the rail column itself by the seam width (44pt), not by raw constants', async () => {
    const h = await bootBrowseWithResults();
    const rail = findEl(h.host.tree, isRailScroll)!;
    // Horizontal slop is unnecessary because the column itself is the
    // minimum width — the same seam output that sizes the letters.
    expect(flatStyle(rail.props.style).width).toBe(railLetterTouchRect().width);
    expect(flatStyle(rail.props.style).width).toBe(PLATFORM_MIN_TOUCH_PT);
  });
});

describe('SearchScreen results grid — memo law (M-MOBILE-69 / MOB-S3)', () => {
  type RenderItem = (info: { item: MediaItem }) => TreeEl;
  const resultsList = (tree: unknown): TreeEl => {
    const list = findEl(tree, (el) => el.type === FlatList);
    expect(list).not.toBeNull();
    return list!;
  };

  it('keeps renderItem identity-stable across re-renders (hoisted, not re-minted)', async () => {
    const h = await bootBrowseWithResults();
    const first = resultsList(h.host.tree).props.renderItem;
    expect(typeof first).toBe('function');
    h.rerender();
    h.rerender();
    expect(resultsList(h.host.tree).props.renderItem).toBe(first);
  });

  it('hands MediaCard the UNBOUND onPressItem seam — no per-cell onPress arrow', async () => {
    const h = await bootBrowseWithResults();
    const renderItem = resultsList(h.host.tree).props.renderItem as RenderItem;
    const a = renderItem({ item: makeMediaItem({ id: 'm1' }) });
    const b = renderItem({ item: makeMediaItem({ id: 'm2' }) });

    expect(a.type).toBe(MediaCardStub);
    expect(a.props.onPress).toBeUndefined();
    expect(typeof a.props.onPressItem).toBe('function');
    // One handler for every cell: no closure over `item`.
    expect(b.props.onPressItem).toBe(a.props.onPressItem);

    // …and it stays the same function across screen re-renders, so every
    // MediaCard prop is Object.is-equal and React.memo bails out.
    h.rerender();
    const again = (resultsList(h.host.tree).props.renderItem as RenderItem)({
      item: makeMediaItem({ id: 'm1' }),
    });
    expect(again.props.onPressItem).toBe(a.props.onPressItem);
  });

  it('routes the unbound handler to MediaDetail for the pressed item', async () => {
    const h = await bootBrowseWithResults();
    const cell = (resultsList(h.host.tree).props.renderItem as RenderItem)({
      item: makeMediaItem({ id: 'm1' }),
    });
    (cell.props.onPressItem as (item: MediaItem) => void)(makeMediaItem({ id: 'm42' }));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('MediaDetail', {
      itemId: 'm42',
    });
  });

  it('relies on a MediaCard that is actually memoized (React.memo on the named export)', () => {
    const actual = jest.requireActual('../../components/media/MediaCard') as {
      MediaCard: { $$typeof?: symbol };
    };
    expect(actual.MediaCard.$$typeof).toBe(Symbol.for('react.memo'));
  });
});

// ── S-mui-008 (mobile-ui-009) ───────────────────────────────────────────────
// The SearchBar autofocuses, so the keyboard is up when the user first
// presses a result card. Without keyboardShouldPersistTaps the results
// FlatList treats that press as a keyboard-dismiss and SWALLOWS it — the
// tap only lands on the second try. The cure is the sibling idiom
// (LoginScreen:245 / AdminPluginsScreen:569): "handled". This block pins
// the prop on the results list, and pins the keyExtractor at module scope
// (the S-ui-33 pattern): the old inline arrow re-minted a fresh closure on
// every keystroke render, so the cross-render identity probe below reddens
// the moment it drifts back inline.
describe('SearchScreen results list — keyboardShouldPersistTaps + module-scope keyExtractor (mobile-ui-009 / S-mui-008)', () => {
  const resultsList = (tree: unknown): TreeEl => {
    const list = findEl(tree, (el) => el.type === FlatList);
    expect(list).not.toBeNull();
    return list!;
  };

  it('pins keyboardShouldPersistTaps="handled" on the results FlatList', async () => {
    const h = await bootBrowseWithResults();
    expect(resultsList(h.host.tree).props.keyboardShouldPersistTaps).toBe(
      'handled'
    );
  });

  it('uses the module-scope keyExtractor — identity-stable across re-renders, keyed by item.id', async () => {
    const h = await bootBrowseWithResults();
    const first = resultsList(h.host.tree).props.keyExtractor;
    expect(typeof first).toBe('function');
    h.rerender();
    h.rerender();
    // An inline arrow re-mints per render and reddens exactly here.
    expect(resultsList(h.host.tree).props.keyExtractor).toBe(first);
    expect(
      (first as (item: MediaItem, index: number) => string)(
        makeMediaItem({ id: 'm7' }),
        0
      )
    ).toBe('m7');
  });
});

// ── S-ui-43 (phlix-mobile-ui-074) ─────────────────────────────────────────
// Two laws pinned here:
//   1. LATE MOUNT: while the filter modal is CLOSED its children are null —
//      the keystroke/draft-driven parent renders must not rebuild the sheet
//      body (~120 nodes) behind a hidden dialog. Tearing the gate out
//      (children rendered unconditionally under visible=false) reddens the
//      closed-state assertions; the M-MOBILE-47 keyboard-avoidance law is
//      re-pinned on the OPEN tree so the gate cannot silently drop the sheet.
//   2. MEMOIZED RAIL: the rail element is built once per letter-index change.
//      The acceptance probe: a keystroke round-trip (browse → type → backspace)
//      while the modal stays closed hands React the IDENTICAL rail element —
//      `railAfter === railBefore` fails the moment the useMemo is ripped out
//      into a per-render rebuild.
describe('SearchScreen filter modal + memoized rail — late-mount law (S-ui-43 / phlix-mobile-ui-074)', () => {
  const SHEET_ONLY_LABEL = 'Genres (comma-separated)'; // lives ONLY in the sheet

  const modalEl = (tree: unknown): TreeEl => {
    const modal = findEl(tree, (el) => el.type === Modal);
    expect(modal).not.toBeNull();
    return modal!;
  };

  const filtersButton = (tree: unknown): TreeEl => {
    const btn = findEl(
      tree,
      (el) =>
        el.type === TouchableOpacity &&
        findEls(
          el.props.children,
          (c) =>
            typeof c.props.children === 'string' &&
            (c.props.children as string).startsWith('⚙ Filters')
        ).length > 0
    );
    expect(btn).not.toBeNull();
    return btn!;
  };

  // S-mui-021 (phlix-mobile-ui-024): rating chips now carry
  // accessibilityRole="button" + accessibilityState.selected. The rail
  // letters also carry role="button" but their state is {disabled}, never
  // {selected}, so the selected-state key keeps a single-glyph letter like
  // 'G' from shadowing the 'PG' chip while matching the cured chips.
  const ratingChip = (tree: unknown, label: string): TreeEl => {
    const chip = findEl(
      tree,
      (el) =>
        el.type === TouchableOpacity &&
        el.props.accessibilityRole === 'button' &&
        !!el.props.accessibilityState &&
        'selected' in (el.props.accessibilityState as object) &&
        findEls(el.props.children, (c) => c.props.children === label).length > 0
    );
    expect(chip).not.toBeNull();
    return chip!;
  };

  const cancelButton = (tree: unknown): TreeEl => {
    const btn = findEl(
      tree,
      (el) =>
        el.type === TouchableOpacity &&
        findEls(el.props.children, (c) => c.props.children === 'Cancel')
          .length > 0
    );
    expect(btn).not.toBeNull();
    return btn!;
  };

  it('ships a NULL sheet body while the modal is closed', async () => {
    const h = await bootBrowseWithResults();
    const modal = modalEl(h.host.tree);
    expect(modal.props.visible).toBe(false);
    // Unconstructed, not merely hidden:
    expect(modal.props.children).toBeNull();
    expect(
      findEls(h.host.tree, (el) => el.props.children === SHEET_ONLY_LABEL)
    ).toHaveLength(0);
  });

  it('mounts the sheet body when Filters opens the modal (and keeps the M-MOBILE-47 KAV law)', async () => {
    const h = await bootBrowseWithResults();
    (filtersButton(h.host.tree).props.onPress as () => void)();
    h.rerender();
    const modal = modalEl(h.host.tree);
    expect(modal.props.visible).toBe(true);
    expect(isEl(modal.props.children)).toBe(true);
    expect(
      findEls(modal.props.children, (el) => el.props.children === SHEET_ONLY_LABEL)
    ).toHaveLength(1);
    // The keyboard-avoidance sheet survived the re-gate intact:
    const kav = findEl(modal.props.children, (el) => el.type === KeyboardAvoidingView);
    expect(kav).not.toBeNull();
    expect(kav!.props.behavior).toBe('padding');
  });

  it('keystroke while closed does not re-render the rail (acceptance probe)', async () => {
    const h = await bootBrowseWithResults();
    const railBefore = findEl(h.host.tree, isRailScroll);
    expect(railBefore).not.toBeNull();

    const bar = findEl(h.host.tree, (el) => el.type === SearchBarStub);
    expect(bar).not.toBeNull();
    const keystroke = (text: string) => {
      (bar!.props.onChangeText as (t: string) => void)(text);
      h.rerender();
    };

    keystroke('h'); // text search: the browse-only gate drops the rail
    expect(findEl(h.host.tree, isRailScroll)).toBeNull();
    keystroke(''); // back to browse: the rail comes BACK — the SAME element
    const railAfter = findEl(h.host.tree, isRailScroll);
    expect(railAfter).toBe(railBefore);
    expect(railLetters(h.host.tree)).toHaveLength(27);

    // …and every keystroke-driven render left the closed sheet unbuilt.
    const modal = modalEl(h.host.tree);
    expect(modal.props.visible).toBe(false);
    expect(modal.props.children).toBeNull();
  });

  it('pure re-renders never rebuild the rail element (memo law)', async () => {
    const h = await bootBrowseWithResults();
    const rail = findEl(h.host.tree, isRailScroll)!;
    h.rerender();
    h.rerender();
    expect(findEl(h.host.tree, isRailScroll)).toBe(rail);
  });

  it('open → draft edit → cancel keeps the rail stable and re-clears the sheet', async () => {
    const h = await bootBrowseWithResults();
    const railBefore = findEl(h.host.tree, isRailScroll)!;

    (filtersButton(h.host.tree).props.onPress as () => void)();
    h.rerender();
    (ratingChip(h.host.tree, 'PG').props.onPress as () => void)();
    h.rerender();

    // Draft state lives in the sheet only — the rail's memo inputs never
    // moved, so it stays the identical element across open + draft edits.
    expect(findEl(h.host.tree, isRailScroll)).toBe(railBefore);

    (cancelButton(h.host.tree).props.onPress as () => void)();
    h.rerender();
    expect(modalEl(h.host.tree).props.children).toBeNull();
    expect(findEl(h.host.tree, isRailScroll)).toBe(railBefore);
  });
});
