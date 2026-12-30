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
// S-monce-028 (finding mobile-once-029) SPLIT the class: `audiobook` left the
// gated list (it plays through the audio-only PlayerScreen path as the
// listener class) and `book` is all that remains. The audiobook legs below
// are the two-sided half of that move — the badge must NOT survive the class
// it was written for, and a book card must keep it.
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
  MOBILE_LISTENER_TYPES,
  isMobileUnsupportedType,
  isMobileListenerType,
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
  it('SSOT: the gated class is now EXACTLY book (audiobook split off at S-monce-028)', () => {
    expect(MOBILE_UNSUPPORTED_TYPES).toEqual(['book']);
    expect(MOBILE_UNSUPPORTED_LABEL).toBe('Not supported on mobile yet');
    expect(isMobileUnsupportedType('book')).toBe(true);
    expect(isMobileUnsupportedType('movie')).toBe(false);
    expect(isMobileUnsupportedType('photo')).toBe(false);
    expect(isMobileUnsupportedType(undefined)).toBe(false);
    expect(isMobileUnsupportedType(null)).toBe(false);

    // S-monce-028: the two lists are DISJOINT and exhaustive over the old
    // class — an audiobook is a listener, NOT unsupported. RED-FIRST: before
    // the split `audiobook` sat in the unsupported list and these two legs
    // invert together.
    expect(isMobileUnsupportedType('audiobook')).toBe(false);
    expect(MOBILE_LISTENER_TYPES).toEqual(['audiobook']);
    expect(isMobileListenerType('audiobook')).toBe(true);
    expect(isMobileListenerType(' Audiobook ')).toBe(true);
    expect(isMobileListenerType('book')).toBe(false);
    expect(isMobileListenerType('movie')).toBe(false);
    expect(isMobileListenerType(undefined)).toBe(false);
    expect(isMobileListenerType(null)).toBe(false);
    // The classes never overlap — nothing is both gated and a listener.
    for (const t of MOBILE_LISTENER_TYPES) {
      expect(isMobileUnsupportedType(t)).toBe(false);
    }
    for (const t of MOBILE_UNSUPPORTED_TYPES) {
      expect(isMobileListenerType(t)).toBe(false);
    }
  });

  it('book card carries the badge pill over the art', () => {
    const tree = renderCard(BOOK);
    const pills = findEls(
      tree,
      (el) => el.type === Text && el.props.children === MOBILE_UNSUPPORTED_LABEL,
    );
    expect(pills).toHaveLength(1);
  });

  it('book card speaks the disclosure in its label', () => {
    const tree = renderCard(BOOK);
    const cards = findEls(tree, (el) => el.props.accessibilityRole === 'button');
    expect(cards).toHaveLength(1);
    expect(cards[0].props.accessibilityLabel).toBe(
      `${BOOK.name}, ${BOOK.year}, ${MOBILE_UNSUPPORTED_LABEL}`,
    );
  });

  it('audiobook card is BADGE-FREE post-split (it is a listener, not unsupported)', () => {
    // The two-sided half of the class move: the badge that used to sit on the
    // audiobook card is gone, because the class it warned about no longer
    // applies — the item plays through PlayerScreen. RED-FIRST at the parent:
    // pre-split this card carried exactly one pill.
    const tree = renderCard(AUDIOBOOK);
    const pills = findEls(
      tree,
      (el) => el.type === Text && el.props.children === MOBILE_UNSUPPORTED_LABEL,
    );
    expect(pills).toHaveLength(0);
    const cards = findEls(tree, (el) => el.props.accessibilityRole === 'button');
    expect(cards[0].props.accessibilityLabel).toBe(
      `${AUDIOBOOK.name}, ${AUDIOBOOK.year}`,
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
