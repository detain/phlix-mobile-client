/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/__tests__/MiniPlayerDock.test.tsx
//
// S-mobile-once-07 (finding mobile-once-005): the mini-player dock's law —
// it renders ONLY while a queue is active AND the Player is not the focused
// route; its buttons drive the queue store's explicit next/prev and the
// shuffle/repeat modes through navigation; and the end-of-album stop is
// DISCLOSED, not silent. The repo has no React renderer (see
// QualityMenu.test.tsx's header), so the hook-using FC runs on the same
// controlled hook host PlayerScreen.test.tsx uses, with the queue store and
// the navigation ref mocked as inert fakes.

// ── controlled hook host (ported from PlayerScreen.test.tsx) ──────────────

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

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

// ── queue store fake: the hook reads a mutable plain object ───────────────
interface QueueFake {
  tracks: Array<{ id: string; name: string; artist: string | null; album: string | null }>;
  currentIndex: number;
  shuffle: boolean;
  shuffleOrder: number[] | null;
  repeat: 'off' | 'all' | 'one';
  source: string | null;
  ownsItem: jest.Mock;
  currentTrack: jest.Mock;
  advanceAtEnd: jest.Mock;
  nextTrack: jest.Mock;
  previousTrack: jest.Mock;
  toggleShuffle: jest.Mock;
  setRepeat: jest.Mock;
  clear: jest.Mock;
}

const mockQueue: QueueFake = {
  tracks: [],
  currentIndex: -1,
  shuffle: false,
  shuffleOrder: null,
  repeat: 'off',
  source: null,
  ownsItem: jest.fn(() => false),
  currentTrack: jest.fn(() => null),
  advanceAtEnd: jest.fn(() => null),
  nextTrack: jest.fn(() => null),
  previousTrack: jest.fn(() => null),
  toggleShuffle: jest.fn(),
  setRepeat: jest.fn(),
  clear: jest.fn(),
};

jest.mock('../../../stores/useQueueStore', () => {
  const actual = jest.requireActual('../../../stores/useQueueStore');
  const hook = (selector: (state: QueueFake) => unknown) => selector(mockQueue);
  // The dock's handlers reach the store through getState() (event-time reads,
  // no subscription) — the fake must carry that half of the zustand surface.
  (hook as unknown as { getState: () => QueueFake }).getState = () => mockQueue;
  return { ...actual, useQueueStore: hook };
});

// ── navigation ref fake ────────────────────────────────────────────────────
const mockNav = {
  ready: true,
  route: undefined as { name: string } | undefined,
  navigate: jest.fn(),
};

jest.mock('../../../navigation', () => ({
  navigationRef: {
    isReady: () => mockNav.ready,
    getCurrentRoute: () => mockNav.route,
    navigate: (...args: unknown[]) => mockNav.navigate(...args),
    addListener: jest.fn(() => () => undefined),
  },
}));

import MiniPlayerDock, { repeatModeLabel } from '../MiniPlayerDock';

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

const byLabel = (tree: unknown, label: string): El | undefined =>
  findOne(tree, (el) => el.props.accessibilityLabel === label);

const textOf = (el: El): string => {
  const child = Array.isArray(el.props.children) ? el.props.children[0] : el.props.children;
  return typeof child === 'string' ? child : '';
};

const track = (id: string) => ({ id, name: `Track ${id}`, artist: 'Artist', album: 'Album' });

const renderDock = (): HookHost => {
  const host = new HookHost();
  host.render(() => (MiniPlayerDock as unknown as () => unknown)());
  return host;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockQueue.tracks = [];
  mockQueue.currentIndex = -1;
  mockQueue.shuffle = false;
  mockQueue.shuffleOrder = null;
  mockQueue.repeat = 'off';
  mockQueue.source = null;
  mockNav.ready = true;
  mockNav.route = { name: 'Home' };
});

describe('MiniPlayerDock — self-hiding law', () => {
  it('renders nothing with no active queue', () => {
    expect(renderDock().tree).toBeNull();
  });

  it('renders nothing while the Player route is focused (the player has its own chrome)', () => {
    mockQueue.tracks = [track('a'), track('b')];
    mockQueue.currentIndex = 0;
    mockNav.route = { name: 'Player' };
    expect(renderDock().tree).toBeNull();
  });

  it('a pre-ready navigation container reads as NOT-Player (fail-safe) and never crashes', () => {
    // The focus read is defensive: no container → no current route → the
    // Player cannot be focused → the dock shows (in practice a queue can
    // only become active after the navigator mounted).
    mockQueue.tracks = [track('a')];
    mockQueue.currentIndex = 0;
    mockNav.ready = false;
    mockNav.route = undefined;
    const tree = renderDock().tree;
    expect(isEl(tree)).toBe(true);
  });

  it('renders the dock when a queue is active off the Player', () => {
    mockQueue.tracks = [track('a'), track('b'), track('c')];
    mockQueue.currentIndex = 1;
    const tree = renderDock().tree;
    expect(isEl(tree)).toBe(true);
    const dock = findOne(tree, (el) => el.props.testID === 'mini-player-dock');
    expect(dock).toBeDefined();
  });
});

describe('MiniPlayerDock — disclosure copy', () => {
  const activeTree = () => {
    mockQueue.tracks = [track('a'), track('b'), track('c')];
    mockQueue.currentIndex = 2;
    return renderDock().tree;
  };

  it('shows the current track with its queue position', () => {
    const tree = activeTree();
    const title = findOne(tree, (el) => textOf(el) === 'Track c');
    expect(title).toBeDefined();
    const subtitle = findOne(tree, (el) => textOf(el).startsWith('3/3'));
    expect(subtitle).toBeDefined();
  });

  it('discloses the end-of-album stop at the tail with repeat off', () => {
    const tree = activeTree();
    const subtitle = findOne(tree, (el) => textOf(el).includes('ends after this track'));
    expect(subtitle).toBeDefined();
  });

  it('no stop disclosure when repeat will continue the queue', () => {
    mockQueue.repeat = 'all';
    const tree = activeTree();
    expect(findOne(tree, (el) => textOf(el).includes('ends after this track'))).toBeUndefined();
  });

  it('in shuffle, the disclosure follows the PERMUTATION tail, not the array tail', () => {
    mockQueue.tracks = [track('a'), track('b'), track('c')];
    mockQueue.shuffle = true;
    mockQueue.shuffleOrder = [2, 0, 1]; // permutation tail is index 1, not 2
    mockQueue.currentIndex = 1; // the shuffled tail
    const tree = renderDock().tree;
    expect(findOne(tree, (el) => textOf(el).includes('ends after this track'))).toBeDefined();
    mockQueue.currentIndex = 2; // array tail, but shuffled successor exists
    const tree2 = renderDock().tree;
    expect(findOne(tree2, (el) => textOf(el).includes('ends after this track'))).toBeUndefined();
  });
});

describe('MiniPlayerDock — controls', () => {
  const activeTree = () => {
    mockQueue.tracks = [track('a'), track('b'), track('c')];
    mockQueue.currentIndex = 0;
    return renderDock().tree;
  };

  it('tapping the info row opens the Player at the CURRENT track', () => {
    const tree = activeTree();
    const info = byLabel(tree, 'Open player — Track a');
    expect(info).toBeDefined();
    (info!.props.onPress as () => void)();
    expect(mockNav.navigate).toHaveBeenCalledWith('Player', { itemId: 'a' });
  });

  it('next drives the store and navigates to the returned track', () => {
    const tree = activeTree();
    mockQueue.nextTrack.mockReturnValue(track('b'));
    (byLabel(tree, 'Next track')!.props.onPress as () => void)();
    expect(mockQueue.nextTrack).toHaveBeenCalledTimes(1);
    expect(mockNav.navigate).toHaveBeenCalledWith('Player', { itemId: 'b' });
  });

  it('next at the exhausted tail (store answers null) navigates nowhere', () => {
    const tree = activeTree();
    mockQueue.nextTrack.mockReturnValue(null);
    (byLabel(tree, 'Next track')!.props.onPress as () => void)();
    expect(mockNav.navigate).not.toHaveBeenCalled();
  });

  it('prev drives the store and navigates', () => {
    mockQueue.tracks = [track('a'), track('b'), track('c')];
    mockQueue.currentIndex = 1;
    const tree = renderDock().tree;
    mockQueue.previousTrack.mockReturnValue(track('a'));
    (byLabel(tree, 'Previous track')!.props.onPress as () => void)();
    expect(mockNav.navigate).toHaveBeenCalledWith('Player', { itemId: 'a' });
  });

  it('shuffle press toggles the mode on the store', () => {
    const tree = activeTree();
    (byLabel(tree, 'Shuffle off')!.props.onPress as () => void)();
    expect(mockQueue.toggleShuffle).toHaveBeenCalledTimes(1);
  });

  it('repeat press cycles through the store with the next mode', () => {
    const tree = activeTree();
    (byLabel(tree, 'Repeat: off')!.props.onPress as () => void)();
    expect(mockQueue.setRepeat).toHaveBeenCalledWith('all');
  });

  it('clear press clears the queue', () => {
    const tree = activeTree();
    (byLabel(tree, 'Clear queue')!.props.onPress as () => void)();
    expect(mockQueue.clear).toHaveBeenCalledTimes(1);
  });
});

describe('repeatModeLabel — the mode disclosure map', () => {
  it('names all three modes', () => {
    expect(repeatModeLabel('off')).toBe('Repeat: off');
    expect(repeatModeLabel('all')).toBe('Repeat: all');
    expect(repeatModeLabel('one')).toBe('Repeat: one');
  });
});
