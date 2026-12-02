/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/mediaUnsupportedGate.test.tsx
//
// S-mobile-once-08 (finding phlix-mobile-once-008) — the browse half of the
// book/audiobook honest gating: every MediaCard grid (Home rails, Library,
// Search, Favorites, WatchHistory, CollectionDetail) must SHOW that the item
// is a class mobile cannot yet consume, so users are not led into a detail
// page that used to offer a dead Play button. Pins are two-sided: a movie
// card stays badge-free and its announced label byte-stable (the S-ui-35 law
// wholeCardA11y.test.tsx guards).
//
// Venue: same body-call idiom as wholeCardA11y.test.tsx — trivial hook stubs,
// real component body, inspect the element tree. No react-test-renderer here.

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

jest.mock('../../components/collections/AddToCollectionSheet', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../utils/haptics', () => ({ fireHaptic: jest.fn() }));

import { Text } from 'react-native';
import { MediaCard } from '../../components/media/MediaCard';
import {
  MOBILE_UNSUPPORTED_LABEL,
  MOBILE_UNSUPPORTED_TYPES,
  isMobileUnsupportedType,
} from '../../types/media';
import type { MediaItem } from '../../types/media';

// ── tree helpers (shared idiom: wholeCardA11y.test.tsx) ─────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(node: unknown, pred: (el: El) => boolean, acc: El[] = []): El[] {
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

/** Unwrap the React.memo export and invoke the REAL component body. */
const inner = (memo: unknown) => (memo as { type: unknown }).type;
const renderCard = (item: MediaItem): unknown =>
  (inner(MediaCard) as (props: Record<string, unknown>) => unknown)({
    item,
    onPressItem: () => undefined,
  });

const base = {
  id: 'x-1',
  name: 'Test Item',
  year: 2024,
  genres: [],
  user_data: null,
};

const MOVIE: MediaItem = { ...base, type: 'movie' };
const BOOK: MediaItem = { ...base, type: 'book', name: 'Dune' };
const AUDIOBOOK: MediaItem = { ...base, type: 'audiobook', name: 'Dune (audio)' };

describe('MediaCard — unsupported-class badge (phlix-mobile-once-008)', () => {
  it('SSOT: the gated class is exactly book + audiobook', () => {
    expect(MOBILE_UNSUPPORTED_TYPES).toEqual(['book', 'audiobook']);
    expect(MOBILE_UNSUPPORTED_LABEL).toBe('Not supported on mobile yet');
    expect(isMobileUnsupportedType('book')).toBe(true);
    expect(isMobileUnsupportedType('audiobook')).toBe(true);
    expect(isMobileUnsupportedType(' Audiobook ')).toBe(true);
    expect(isMobileUnsupportedType('movie')).toBe(false);
    expect(isMobileUnsupportedType('photo')).toBe(false);
    expect(isMobileUnsupportedType(undefined)).toBe(false);
    expect(isMobileUnsupportedType(null)).toBe(false);
  });

  it.each([
    ['book', BOOK],
    ['audiobook', AUDIOBOOK],
  ])('%s card carries the badge pill over the art', (_type, item) => {
    const tree = renderCard(item);
    const pills = findEls(
      tree,
      (el) => el.type === Text && el.props.children === MOBILE_UNSUPPORTED_LABEL,
    );
    expect(pills).toHaveLength(1);
  });

  it.each([
    ['book', BOOK],
    ['audiobook', AUDIOBOOK],
  ])('%s card speaks the disclosure in its label', (_type, item) => {
    const tree = renderCard(item);
    const cards = findEls(tree, (el) => el.props.accessibilityRole === 'button');
    expect(cards).toHaveLength(1);
    expect(cards[0].props.accessibilityLabel).toBe(
      `${item.name}, ${item.year}, ${MOBILE_UNSUPPORTED_LABEL}`,
    );
  });

  it('CONTROL: a movie card has no badge and its label is byte-stable', () => {
    const tree = renderCard(MOVIE);
    expect(
      findEls(
        tree,
        (el) => el.type === Text && el.props.children === MOBILE_UNSUPPORTED_LABEL,
      ),
    ).toHaveLength(0);
    const cards = findEls(tree, (el) => el.props.accessibilityRole === 'button');
    expect(cards[0].props.accessibilityLabel).toBe('Test Item, 2024');
  });
});
