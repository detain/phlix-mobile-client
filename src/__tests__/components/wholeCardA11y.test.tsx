/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/wholeCardA11y.test.tsx
//
// S-ui-35 (finding phlix-mobile-ui-056) — whole-card press targets must be
// ANNOUNCED, not silent. The finding: MediaCard and the ContinueWatching
// outer card carried no accessibilityRole/Label (VoiceOver read a generic
// group; the rating badge was glyph soup + a raw "7.5/10"). The compliant
// exemplar was always PosterCard (M-MOBILE-68): role=button, item name as the
// label, decorative Image accessible={false}. These pins are two-sided: every
// label string here is spelled EXACTLY as the components ship it.
//
// Venue: repo convention is no react-test-renderer/RNTL — call the real
// component bodies against trivial hook stubs and inspect the element tree
// (mediaCardMemoSurvival.test.tsx's host idea, flattened; CloseGlyph.test.tsx
// props inspection). Hook stubs are stateless on purpose: this file asserts
// announced PROPS, not lifecycle.

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => [
      typeof init === 'function' ? (init as () => unknown)() : init,
      () => undefined,
    ],
    useRef: (init: unknown) => ({ current: init }),
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useEffect: () => undefined,
  };
});

// MediaCard mounts the hold-sheet only while open (S-mobile-once-11); the
// mock keeps this file from pulling the Modal tree. Haptics are noise here.
jest.mock('../../components/collections/AddToCollectionSheet', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../utils/haptics', () => ({ fireHaptic: jest.fn() }));

import { FlatList, Image, Text, TouchableOpacity } from 'react-native';
import { MediaCard } from '../../components/media/MediaCard';
import { PosterCard } from '../../components/media/PosterCard';
import { ContinueWatching } from '../../components/media/ContinueWatching';
import { RatingBadge } from '../../components/RatingBadge';
import type { MediaItem } from '../../types/media';

// ── tree helpers (shared idiom: mediaCardMemoSurvival.test.tsx) ────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = []
): El[] {
  if (Array.isArray(node)) {
    for (const c of node) findEls(c, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
}

/** Visible copy of a Text element (interpolations arrive as children arrays). */
const visible = (el: El): string =>
  Array.isArray(el.props.children)
    ? el.props.children.map((c) => String(c)).join('')
    : el.props.children == null
      ? ''
      : String(el.props.children);

/** Drive the REAL inner of a React.memo export (the memo wrapper's payload). */
const inner = (memo: unknown) =>
  (memo as { type: (props: Record<string, unknown>) => unknown }).type;

const MOVIE: MediaItem = {
  id: 'M1',
  name: 'Big Movie',
  type: 'movie',
  year: 2001,
  poster_url: 'https://art/poster.jpg',
  backdrop_url: 'https://art/backdrop.jpg',
};

// 500_000_000 / 1_000_000_000 ticks (100ns units) = exactly 50 %.
const SHOW: MediaItem = {
  id: 'S1',
  name: 'Fine Show',
  type: 'series',
  backdrop_url: 'https://art/bg.jpg',
  position_ticks: 500_000_000,
  duration_ticks: 1_000_000_000,
};

const noop = () => undefined;

describe('S-ui-35 — whole-card press targets are announced (phlix-mobile-ui-056)', () => {
  it('MediaCard: role=button, name + year label, decorative art, hold hint kept', () => {
    const tree = inner(MediaCard)({ item: MOVIE, onPressItem: noop });
    const card = findEls(tree, (el) => el.type === TouchableOpacity)[0];
    expect(card).toBeTruthy();
    expect(card.props.accessibilityRole).toBe('button');
    // Two-sided: matches MediaCard's `name, year` template verbatim.
    expect(card.props.accessibilityLabel).toBe('Big Movie, 2001');
    // S-mobile-once-11 hold law stays: the long-press affordance text.
    expect(card.props.accessibilityHint).toBe(
      'Press and hold to add to a collection'
    );
    // PosterCard:74 law — the art is decorative once the card is named.
    const art = findEls(tree, (el) => el.type === Image)[0];
    expect(art).toBeTruthy();
    expect(art.props.accessible).toBe(false);
    // Captions stay visible for sighted users (label does not replace them).
    expect(findEls(tree, (el) => el.type === Text).map(visible)).toContain(
      'Big Movie'
    );
  });

  it('MediaCard: no year on the wire — the label is the name alone', () => {
    const bare: MediaItem = { ...MOVIE, year: undefined };
    const tree = inner(MediaCard)({ item: bare, onPressItem: noop });
    const card = findEls(tree, (el) => el.type === TouchableOpacity)[0];
    expect(card.props.accessibilityLabel).toBe('Big Movie');
  });

  it('ContinueWatching: outer card named with the watched percent; ▶ keeps its own announcement', () => {
    const tree = ContinueWatching({
      items: [SHOW],
      onItemPress: noop,
      onItemPlay: noop,
    });
    const list = findEls(tree, (el) => el.type === FlatList)[0];
    expect(list).toBeTruthy();
    const row = (
      list.props.renderItem as (arg: { item: MediaItem }) => unknown
    )({ item: SHOW });

    const touchables = findEls(row, (el) => el.type === TouchableOpacity);
    expect(touchables).toHaveLength(2);
    const [outerCard, playButton] = touchables;

    // Two-sided: `${item.name}, ${watchedPercent} percent watched` exactly.
    expect(outerCard.props.accessibilityRole).toBe('button');
    expect(outerCard.props.accessibilityLabel).toBe(
      'Fine Show, 50 percent watched'
    );
    // M-MOBILE-68 untouched: the inner action stays separately announced.
    expect(playButton.props.accessibilityRole).toBe('button');
    expect(playButton.props.accessibilityLabel).toBe('Play Fine Show');

    // Visible copy unchanged (one rounded source, but still the % glyph):
    const texts = findEls(row, (el) => el.type === Text).map(visible);
    expect(texts).toContain('50% watched');
    expect(texts).toContain('Fine Show');
    expect(texts).toContain('▶');

    const art = findEls(row, (el) => el.type === Image)[0];
    expect(art.props.accessible).toBe(false);
  });

  it.each([
    [7.5, 'Rated 7.5 out of 10', '7.5/10'],
    [8, 'Rated 8 out of 10', '8/10'],
    [12, 'Rated 10 out of 10', '10/10'], // clamp rides into the label too
  ])(
    'RatingBadge: ONE labeled element — %p announces as "%s", visible "%s" kept',
    (score, label, scoreCopy) => {
      const badge = RatingBadge({ score, testID: 'rating' }) as unknown as El;
      expect(badge.props.accessibilityRole).toBe('text');
      expect(badge.props.accessibilityLabel).toBe(label);
      expect(badge.props.testID).toBe('rating');
      // The two DIRECT children (stars row, score) are flagged hidden; the
      // per-glyph Texts nest under the stars row and are hidden with it
      // (RN's accessibilityElementsHidden covers the subtree).
      const kids = (
        Array.isArray(badge.props.children)
          ? badge.props.children
          : [badge.props.children]
      ).filter(isEl);
      expect(kids).toHaveLength(2);
      expect(kids.every((t) => t.props.accessibilityElementsHidden === true)).toBe(
        true
      );
      expect(kids.map(visible)).toContain(scoreCopy);
    }
  );

  it('RatingBadge: null score still renders nothing (premise of the badge)', () => {
    expect(RatingBadge({ score: null })).toBeNull();
  });

  it('control: PosterCard remains the compliant exemplar (premise anchor)', () => {
    const tree = inner(PosterCard)({
      item: MOVIE,
      width: 120,
      height: 168,
      onPressItem: noop,
    });
    const card = findEls(tree, (el) => el.type === TouchableOpacity)[0];
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Big Movie');
    expect(findEls(tree, (el) => el.type === Image)[0].props.accessible).toBe(
      false
    );
  });
});
