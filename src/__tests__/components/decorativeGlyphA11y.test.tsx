/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/decorativeGlyphA11y.test.tsx
//
// mobile-ui-054 (phlix-mobile-client__ui::S-mui-041) — decorative glyphs are
// marked presentation and the meaning stays in the WORDS. The r1 review of
// S-mui-041 caught the missing half of that law: the attributes shipped, but
// no pin did, so nothing under jest could see a regression — and the landing
// record claimed "render-tree pins on the label/role attributes" that were
// never written. These ARE those pins.
//
// Venue: the renderer-free idiom the repo already uses for announced-prop law
// — wholeCardA11y.test.tsx (call the real component body, walk the element
// tree) plus SyncPlayModal.inflight.test.tsx's slot-backed hook host for the
// stateful modal. No react renderer is in test deps; props are inspected on
// the element tree the component bodies return.
//
// The screens whose row components are module-private (DownloadsScreen,
// LiveTvRecordingsScreen, PasskeysScreen, PlayerScreen) are pinned by source
// structure next door: src/__tests__/screens/decorativeGlyphSourcePins.test.ts.
//
// TWO-SIDED, same shape as the S-ui-16 pins: the decoration must carry the
// role AND the visible copy must survive — a "cure" that deletes the glyph
// off the screen, or that lets an explicit label swallow the facts beside it,
// reddens this file.

import type { ReactElement } from 'react';
import { Text } from 'react-native';

// ── slot-backed hook host (SyncPlayModal.inflight.test.tsx's idiom) ─────────
class SlotHost {
  private slots: Array<{ value: unknown }> = [];
  private cursor = 0;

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
    const [box] = this.useState({ current: init });
    return box;
  }

  render<R>(fn: () => R): R {
    this.cursor = 0;
    mockHost.current = this;
    try {
      return fn();
    } finally {
      mockHost.current = null;
    }
  }
}

const mockHost: { current: SlotHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    // These pins press the controls directly; no mount effect is driven here.
    useEffect: () => undefined,
    useCallback: (fn: unknown) => fn,
  };
});

// Import AFTER the hook mock is registered (jest hoists the mock call).
import SyncPlayModal from '../../components/syncplay/SyncPlayModal';
import { ErrorView } from '../../components/ui/ErrorView';
import { syncPlayManager } from '../../api/SyncPlayManager';

jest.mock('../../api/SyncPlayManager', () => ({
  syncPlayManager: {
    getPublicRooms: jest.fn(),
    createRoom: jest.fn(),
    joinRoom: jest.fn(),
  },
}));
jest.mock('../../syncplay/SyncPlayService', () => ({
  syncPlayService: { connectWithRoom: jest.fn(), leaveGroup: jest.fn() },
}));
jest.mock('../../utils/haptics', () => ({ fireHaptic: jest.fn() }));

let mockStoreState: Record<string, unknown> = {
  currentGroup: null,
  isHost: false,
  timeSyncStable: true,
};

jest.mock('../../store/syncplayStore', () => ({
  // The modal reads its three store slots through selector hooks.
  useSyncplayStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector(mockStoreState),
}));

const mockGetPublicRooms = syncPlayManager.getPublicRooms as jest.Mock;

// ── element-tree helpers ────────────────────────────────────────────────────
type El = ReactElement<Record<string, any>>;

const isEl = (node: unknown): node is El =>
  !!node && typeof node === 'object' && 'props' in (node as object);

function findEls(node: unknown, pred: (el: El) => boolean, acc: El[] = []): El[] {
  if (Array.isArray(node)) {
    for (const child of node) findEls(child, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
}

/** Exactly one match, or the pin says which site it could not find. */
function one(node: unknown, pred: (el: El) => boolean, what: string): El {
  const hits = findEls(node, pred);
  if (hits.length !== 1) {
    throw new Error(`${what}: expected exactly 1 match in the tree, found ${hits.length}`);
  }
  return hits[0];
}

/** The Text elements' visible copy, interpolations joined. */
const textOf = (el: El): string =>
  Array.isArray(el.props.children)
    ? el.props.children.map((c) => String(c)).join('')
    : el.props.children == null
      ? ''
      : String(el.props.children);

const copyOf = (node: unknown): string[] =>
  findEls(node, (el) => el.type === Text).map((el) => textOf(el).trim());

/** A Text element whose whole visible copy is `glyph`. */
const glyphText = (glyph: string) => (el: El): boolean =>
  el.type === Text && textOf(el).trim() === glyph;

const flush = () => new Promise((resolve) => setImmediate(resolve));

const room = {
  id: 'g1',
  name: 'Movie night',
  isPublic: true,
  hasPassword: false,
  memberCount: 2,
  createdAt: '2023-11-14T22:13:20.000Z',
  hostId: 'host-1',
  hostName: 'host-1',
};

describe('S-mui-041 / mobile-ui-054 — ErrorView: the ⚠️ is decoration, the message is the announcement', () => {
  it('the warning glyph carries role=presentation and the live-region sentence stays on screen', () => {
    const tree = ErrorView({ message: 'The server is unreachable', onRetry: undefined });

    expect(one(tree, glyphText('⚠️'), 'ErrorView ⚠️').props.accessibilityRole).toBe(
      'presentation'
    );
    // The meaning half: the sentence is still rendered, still announced.
    const message = one(tree, glyphText('The server is unreachable'), 'ErrorView message');
    expect(message.props.accessibilityLiveRegion).toBe('polite');
  });
});

describe('S-mui-041 / mobile-ui-054 — SyncPlayModal: crown and ▶ are decoration, the row speaks', () => {
  let host: SlotHost;

  const render = () =>
    host.render(() =>
      SyncPlayModal({ visible: true, onClose: jest.fn(), itemId: 'media-1' })
    );

  beforeEach(() => {
    host = new SlotHost();
    jest.clearAllMocks();
    mockStoreState = { currentGroup: null, isHost: false, timeSyncStable: true };
  });

  const loadRooms = async () => {
    mockGetPublicRooms.mockResolvedValueOnce([room]);
    one(render(), (el) => el.props.testID === 'syncplay-refresh', 'Refresh control').props.onPress();
    await flush();
  };

  it('the bare ▶ browse row is a labeled button that says the row, not just the name', async () => {
    await loadRooms();
    const tree = render();

    const row = one(tree, (el) => el.props.testID === 'syncplay-room-row', 'room row');
    expect(row.props.accessibilityRole).toBe('button');
    // Two-sided: spelled EXACTLY as the row ships it. An explicit parent label
    // REPLACES the aggregated child text on iOS, so the label has to carry the
    // facts the meta line shows — "2 members • Host: host-1" — or the row
    // gains a name and loses its information (r1 minor).
    expect(row.props.accessibilityLabel).toBe('Join Movie night, 2 members, hosted by host-1');

    // The arrow that used to be the only affordance is now decoration.
    expect(one(tree, glyphText('▶'), 'join ▶').props.accessibilityRole).toBe('presentation');

    // Visible copy survives for sighted users: the label does not replace it.
    expect(copyOf(tree)).toContain('Movie night');
    expect(copyOf(tree)).toContain('2 members • Host: host-1');
  });

  it('the 👑 marks the host in the member list as decoration, and the host is still named in words', () => {
    mockStoreState = {
      currentGroup: {
        id: 'g9',
        name: 'Friday night',
        hostId: 'h1',
        members: [
          { id: 'h1', name: 'Ana' },
          { id: 'b2', name: 'Bo' },
        ],
      },
      isHost: false,
      timeSyncStable: true,
    };
    const tree = render();

    // Exactly one crown, and it marks nobody but the host.
    expect(findEls(tree, glyphText('👑'))).toHaveLength(1);
    expect(one(tree, glyphText('👑'), 'host crown').props.accessibilityRole).toBe(
      'presentation'
    );

    // The name Text is plain copy — the meaning rides on it, unlabelled.
    const name = one(tree, glyphText('Ana'), 'host name');
    expect(name.props.accessibilityRole).toBeUndefined();
    // …and the host is still stated in words beside the glyph.
    expect(copyOf(tree)).toContain('Host: Ana');
  });
});
