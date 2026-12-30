/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/media/__tests__/RecommendationCard.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the recommendation rail card had NO
// behavioral test. It is small but carries three pinned review laws on its
// face: M-MOBILE-68 (the WHOLE card is the accessible button; the raw poster
// Image is accessible={false} so it contributes nothing speakable),
// M-MOBILE-75 family (decode-at-size: resizeMethod="resize" on server art),
// and the score contract — one Math.round of item.score feeds BOTH the
// spoken label ("… 88 percent match") and the visible badge ("88% match"),
// so they can never disagree. The press contract is its own leg: onPress
// receives the ITEM ID, not the item.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012). The default export is
// React.memo, which is not callable as a function component — the inner
// render is invoked through `.type`, which is also the honest unit here
// (memoization is React's own contract, not this file's).

import { HookHost } from '../../../__tests__/harness/hookHost';

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  Image: 'Image',
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

import { TouchableOpacity } from 'react-native';
import RecommendationCard from '../RecommendationCard';
import type { UserRecommendation } from '../../../types/contracts';

// ── tree helpers (shared idiom: AdminLogsScreen.boot.test.tsx) ─────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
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

const ITEM: UserRecommendation = {
  id: 'rec-7',
  title: 'The Expanse',
  posterUrl: 'https://phlix.app/posters/7.jpg',
  year: 2015,
  score: 0.876,
  reason: 'because_you_watched',
  computedAt: '2026-12-29T03:00:00Z',
};

/** The memo wrapper's inner function component — the callable unit. */
const inner = (
  RecommendationCard as unknown as { type: (p: unknown) => unknown }
).type;

let host: HookHost;

function render(
  item: UserRecommendation = ITEM,
  onPress: (id: string) => void = () => undefined,
): HookHost {
  host = new HookHost();
  host.render(() => inner({ item, onPress }));
  return host;
}

/** The card's root TouchableOpacity — the whole press/a11y surface. */
const root = (): El => {
  const hits = findEls(host.tree, (el) => el.type === TouchableOpacity);
  expect(hits).toHaveLength(1);
  return hits[0];
};

// join(''): `{scorePercent}% match` is TWO children ([88, '% match']) — a
// space separator here would invent a byte the real Text never renders.
const allText = (): string => collectPieces(host.tree).join('');

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — RecommendationCard boot lifecycle (mobile-ui-017)', () => {
  it('the default export is a memo wrapper whose inner render is reachable via .type', () => {
    // Why the tests below call `.type`: React.memo returns an object, so the
    // module's export is not itself a callable component.
    expect(typeof RecommendationCard).toBe('object');
    expect(typeof inner).toBe('function');
  });

  it('the card speaks its title and the ONE rounded score in both places', () => {
    render();
    const card = root();

    // 0.876 → Math.round(87.6) = 88. The spoken label and the visible badge
    // read the same rounded figure — they cannot disagree.
    expect(card.props.accessibilityLabel).toBe('The Expanse, 88 percent match');
    const text = allText();
    expect(text).toContain('The Expanse');
    expect(text).toContain('88% match');
    // The raw wire fraction never leaks to chrome.
    expect(text).not.toContain('0.876');
  });

  it('M-MOBILE-68: the whole card is the button; the poster contributes nothing speakable', () => {
    render();
    const card = root();

    expect(card.props.accessibilityRole).toBe('button');
    const images = findEls(host.tree, (el) => el.type === 'Image');
    expect(images).toHaveLength(1);
    expect(images[0].props.accessible).toBe(false);
  });

  it('a press hands onPress the ITEM ID, once, and nothing else', () => {
    const onPress = jest.fn();
    render(ITEM, onPress);

    (root().props.onPress as () => void)();
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith('rec-7');
  });

  it('M-MOBILE-75 family: server art decodes at size through a resize source', () => {
    render();
    const image = findEls(host.tree, (el) => el.type === 'Image')[0];

    expect(image.props.source).toEqual({
      uri: 'https://phlix.app/posters/7.jpg',
    });
    expect(image.props.resizeMethod).toBe('resize');
  });

  it('a recommendation with no poster paints a placeholder block, never a sourceless Image', () => {
    render({ ...ITEM, posterUrl: null });

    expect(findEls(host.tree, (el) => el.type === 'Image')).toHaveLength(0);
    // The placeholder is a styled View in the poster slot; the title still
    // renders, so the card never collapses.
    expect(allText()).toContain('The Expanse');
    expect(
      findEls(host.tree, (el) => el.type === 'View').length,
    ).toBeGreaterThan(0);
  });

  it('the year row appears only when the wire carries one', () => {
    render();
    expect(allText()).toContain('2015');

    render({ ...ITEM, year: null });
    expect(allText()).not.toContain('2015');
  });

  it('the badge pair is honest: "Because You Watched" plus the percent match', () => {
    render();
    const badges = findEls(
      host.tree,
      (el) =>
        el.type === 'Text' &&
        ['Because You Watched', '88% match'].includes(
          collectPieces(el.props.children).join(''),
        ),
    );
    expect(badges).toHaveLength(2);
  });

  it('a title over two lines is clamped, not left to grow the rail', () => {
    render();
    const title = findEls(
      host.tree,
      (el) =>
        el.type === 'Text' &&
        collectPieces(el.props.children).join('') === 'The Expanse',
    );
    expect(title).toHaveLength(1);
    expect(title[0].props.numberOfLines).toBe(2);
  });
});
