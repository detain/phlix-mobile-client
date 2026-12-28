/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/syncplay/SyncPlayOverlay.test.tsx
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// MW-101 (review mobile__gameux Major): the SyncPlay liveness rails were
// WRITE-ONLY — the service mirrored connected/connecting into the store and
// emitted join/left/host events, and the overlay showed neither. The pill
// kept smiling a member count through a dead socket, and a party never saw
// who left. These pins drive the component function directly (renderer-free
// per the SeekBar/SkipButton doctrine) against a fake selector store.

import type { ReactElement, ReactNode } from 'react';

// ── selector-store fake: useSyncplayStore(sel) === sel(state) ──────────────
// The real zustand hook carries .getState() on the function itself, and the
// composer handlers read fresh state that way — so the fake does too.
const mockFakeState: {
  currentGroup: unknown;
  timeSyncStable: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  chatTypingMembers: string[];
  chatDraft: string;
  showChatComposer: boolean;
  setChatDraft: jest.Mock;
  setShowChatComposer: jest.Mock;
} = {
  currentGroup: null,
  timeSyncStable: true,
  isConnected: true,
  isConnecting: false,
  chatTypingMembers: [],
  chatDraft: '',
  showChatComposer: false,
  setChatDraft: jest.fn(),
  setShowChatComposer: jest.fn(),
};

jest.mock('../../../store/syncplayStore', () => ({
  useSyncplayStore: Object.assign(
    (selector: (state: unknown) => unknown) => selector(mockFakeState),
    { getState: () => mockFakeState }
  ),
}));

// S-mobile-once-35: the composer's outbound calls are pinned against a mock
// service — wire shapes belong to the service suite; here we pin the overlay's
// OWN laws (edge triggers, send-on-blank guard, no local append, close clears).
jest.mock('../../../syncplay/SyncPlayService', () => ({
  syncPlayService: {
    sendChat: jest.fn(() => true),
    sendTyping: jest.fn(() => true),
  },
}));

// Import AFTER the store mock is registered (jest hoists the mock call).
import SyncPlayOverlay from '../../../components/syncplay/SyncPlayOverlay';
import { syncPlayService } from '../../../syncplay/SyncPlayService';

const sendChatMock = syncPlayService.sendChat as jest.Mock;
const sendTypingMock = syncPlayService.sendTyping as jest.Mock;

type Props = React.ComponentProps<typeof SyncPlayOverlay>;

const render = (props: Partial<Props> = {}): ReactElement | null =>
  SyncPlayOverlay({
    onPress: jest.fn(),
    ...props,
  } as Props) as ReactElement | null;

// ── element-tree readers (no renderer: walk props.children) ────────────────
const collectStrings = (node: ReactNode, into: string[]): string[] => {
  if (node === null || node === undefined || node === false || node === true) {
    return into;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    into.push(String(node));
    return into;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      collectStrings(child, into);
    }
    return into;
  }
  const el = node as ReactElement<{
    children?: ReactNode;
    accessibilityLabel?: string;
    style?: unknown;
  }>;
  if (typeof el.props.accessibilityLabel === 'string') {
    into.push(`[label]${el.props.accessibilityLabel}`);
  }
  collectStrings(el.props.children, into);
  return into;
};

const rendered = (el: ReactElement | null): string[] =>
  el === null ? [] : collectStrings(el, []);

const findLabeled = (node: ReactNode, label: string): ReactElement | null => {
  if (node === null || node === undefined || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findLabeled(child, label);
      if (hit !== null) {
        return hit;
      }
    }
    return null;
  }
  const el = node as ReactElement<{
    children?: ReactNode;
    accessibilityLabel?: string;
  }>;
  if (el.props.accessibilityLabel === label) {
    return el;
  }
  return findLabeled(el.props.children, label);
};

const party = (memberCount: number) => ({
  id: 'group-1',
  name: 'Friday party',
  members: Array.from({ length: memberCount }, (_, i) => ({
    id: `user-${i + 1}`,
    name: `User ${i + 1}`,
    isHost: i === 0,
    joinedAt: 0,
  })),
  currentMediaId: 'media-1',
  playbackState: { playing: true, position: 10, pausedAt: null },
  hostId: 'user-1',
  hasPassword: false,
});

const arm = (over: Partial<typeof mockFakeState> = {}) => {
  mockFakeState.currentGroup = party(3);
  mockFakeState.timeSyncStable = true;
  mockFakeState.isConnected = true;
  mockFakeState.isConnecting = false;
  mockFakeState.chatTypingMembers = [];
  mockFakeState.chatDraft = '';
  mockFakeState.showChatComposer = false;
  mockFakeState.setChatDraft.mockClear();
  mockFakeState.setShowChatComposer.mockClear();
  sendChatMock.mockClear();
  sendTypingMock.mockClear();
  Object.assign(mockFakeState, over);
};

const findTestID = (node: ReactNode, id: string): ReactElement | null => {
  if (node === null || node === undefined || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findTestID(child, id);
      if (hit !== null) {
        return hit;
      }
    }
    return null;
  }
  const el = node as ReactElement<{
    children?: ReactNode;
    testID?: string;
  }>;
  if (el.props.testID === id) {
    return el;
  }
  return findTestID(el.props.children, id);
};

describe('SyncPlayOverlay liveness rail (MW-101)', () => {
  it('renders nothing outside a group (unchanged law)', () => {
    arm({ currentGroup: null });
    expect(render()).toBeNull();
  });

  it('connected + stable shows the member count and a stable dot', () => {
    arm();
    const texts = rendered(render());
    expect(texts).toContain('3 members');
    expect(texts).not.toContain('Disconnected');
    expect(texts).toContain('[label]Sync stable');
    expect(texts).toContain('[label]Open SyncPlay');
  });

  it('singular member count is preserved', () => {
    arm({ currentGroup: party(1) });
    expect(rendered(render())).toContain('1 member');
  });

  it('a dropped socket says DISCONNECTED and the dot goes offline-gray', () => {
    arm({ isConnected: false, isConnecting: false });
    const texts = rendered(render());
    expect(texts).toContain('Disconnected');
    expect(texts).not.toContain('3 members');
    expect(texts).toContain('[label]Sync offline');
    expect(texts).not.toContain('[label]Sync stable');
    const dot = findLabeled(render(), 'Sync offline');
    expect(dot).not.toBeNull();
    const styleList = (dot as ReactElement<{ style?: unknown }>).props.style as Array<
      Record<string, unknown>
    >;
    expect(Array.isArray(styleList)).toBe(true);
    expect(styleList.some((entry) => entry?.backgroundColor === '#555')).toBe(true);
  });

  it('a reconnect in flight says RECONNECTING…', () => {
    arm({ isConnected: false, isConnecting: true });
    const texts = rendered(render());
    expect(texts).toContain('Reconnecting…');
    expect(texts).not.toContain('Disconnected');
  });

  it('a membership notice outranks the count AND the rail', () => {
    arm();
    const texts = rendered(render({ notice: 'Bob left' }));
    expect(texts).toContain('Bob left');
    expect(texts).not.toContain('3 members');

    arm({ isConnected: false, isConnecting: false });
    const overRail = rendered(render({ notice: 'Carol joined' }));
    expect(overRail).toContain('Carol joined');
    expect(overRail).not.toContain('Disconnected');
    // The dot keeps telling the truth even while a notice owns the line.
    expect(overRail).toContain('[label]Sync offline');
  });

  it('notice=null restores the rail/count (the pill falls back, not blanks)', () => {
    arm();
    expect(rendered(render({ notice: null })).includes('3 members')).toBe(true);
    arm({ isConnected: false, isConnecting: true });
    expect(rendered(render({ notice: undefined })).includes('Reconnecting…')).toBe(true);
  });
});

// ── Honest fs source-read pins (precedent: keyboardAndSkeleton suite): ─────
// PlayerScreen's subscription wiring is an ORDER/IDENTITY law — named
// handlers, off-by-identity, timer cleanup — that no behavior call can
// reach without a full screen render harness this repo does not ship.
describe('PlayerScreen membership wiring (MW-101, source pins)', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const source = fs
    .readFileSync(path.resolve(__dirname, '../../../screens/PlayerScreen.tsx'), 'utf8')
    .toString();

  for (const event of ['onMemberJoined', 'onMemberLeft', 'onHostChanged']) {
    it(`subscribes ${event} with a named handler and unregisters the SAME identity`, () => {
      expect(source).toContain(`syncPlayService.on('${event}', handle`);
      expect(source).toContain(`syncPlayService.off('${event}', handle`);
    });
  }

  it('the notice prop is threaded to the overlay', () => {
    expect(source).toContain('notice={membershipNotice}');
  });

  it('unmount cancels the pending notice timer (no setState after unmount)', () => {
    const offAt = source.indexOf("syncPlayService.off('onMemberJoined'");
    const clearAt = source.indexOf(
      'clearTimeout(membershipNoticeTimerRef.current)',
      offAt
    );
    expect(offAt).toBeGreaterThan(-1);
    expect(clearAt).toBeGreaterThan(offAt);
    // …and the cleanup sits inside the effect teardown, before its close.
    const disconnectGuard = source.indexOf(
      'if (useSyncplayStore.getState().currentGroup === null)'
    );
    expect(clearAt).toBeLessThan(disconnectGuard);
  });
});

// S-mobile-once-35: the chat composer rail. Finding phlix-mobile-once-035 —
// chat was receive-only, and the overlay carried no way to answer the party.
// These pins drive the composer the same renderer-free way as the liveness
// rails: element props in, mock service/store spies out.
describe('SyncPlayOverlay chat composer (S-mobile-once-35)', () => {
  it('closed pill carries the chat affordance but none of the composer', () => {
    arm();
    const texts = rendered(render());
    expect(texts).toContain('[label]Watch group chat');
    expect(texts).not.toContain('Message…');
    expect(texts).not.toContain('Send');
    expect(findTestID(render(), 'syncPlayChatInput')).toBeNull();
  });

  it('the toggle opens the composer through the store (single choke)', () => {
    arm();
    const toggle = findTestID(render(), 'syncPlayChatToggle');
    expect(toggle).not.toBeNull();
    (toggle as ReactElement<{ onPress: () => void }>).props.onPress();
    expect(mockFakeState.setShowChatComposer).toHaveBeenCalledWith(true);
  });

  it('open composer shows input, send, and the room title', () => {
    arm({ showChatComposer: true });
    const texts = rendered(render());
    expect(texts).toContain('Send');
    expect(texts).toContain('[label]Chat in Friday party');
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      placeholder: string;
      accessibilityLabel: string;
    }>;
    expect(input).not.toBeNull();
    expect(input.props.placeholder).toBe('Message…');
    expect(input.props.accessibilityLabel).toBe('Chat message');
    expect(findTestID(render(), 'syncPlayChatSend')).not.toBeNull();
    expect(findTestID(render(), 'syncPlayChatClose')).not.toBeNull();
  });

  it('the input value is the store draft (no local state)', () => {
    arm({ showChatComposer: true, chatDraft: 'half typed' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{ value: string }>;
    expect(input.props.value).toBe('half typed');
  });

  it('crossing the empty boundary ON starts the typing edge', () => {
    arm({ showChatComposer: true, chatDraft: '' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      onChangeText: (t: string) => void;
    }>;
    input.props.onChangeText('h');
    expect(sendTypingMock).toHaveBeenCalledTimes(1);
    expect(sendTypingMock).toHaveBeenCalledWith(true);
    expect(mockFakeState.setChatDraft).toHaveBeenCalledWith('h');
  });

  it('crossing the empty boundary OFF ends the typing edge', () => {
    arm({ showChatComposer: true, chatDraft: 'h' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      onChangeText: (t: string) => void;
    }>;
    input.props.onChangeText('');
    expect(sendTypingMock).toHaveBeenCalledTimes(1);
    expect(sendTypingMock).toHaveBeenCalledWith(false);
    expect(mockFakeState.setChatDraft).toHaveBeenCalledWith('');
  });

  it('mid-message keystrokes are silent on the wire (edge law, not per-key)', () => {
    arm({ showChatComposer: true, chatDraft: 'hello' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      onChangeText: (t: string) => void;
    }>;
    input.props.onChangeText('hello there');
    expect(sendTypingMock).not.toHaveBeenCalled();
    expect(mockFakeState.setChatDraft).toHaveBeenCalledWith('hello there');
  });

  it('whitespace-only keystroke does not flip the edge (trim law)', () => {
    arm({ showChatComposer: true, chatDraft: '' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      onChangeText: (t: string) => void;
    }>;
    input.props.onChangeText('   ');
    expect(sendTypingMock).not.toHaveBeenCalled();
  });

  it('send dispatches via the service and clears draft + typing edge', () => {
    arm({ showChatComposer: true, chatDraft: 'party on' });
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{
      onPress: () => void;
    }>;
    send.props.onPress();
    // Trim goes on the wire; the rail carries the trimmed draft state.
    expect(sendChatMock).toHaveBeenCalledWith('party on');
    expect(mockFakeState.setChatDraft).toHaveBeenCalledWith('');
    expect(sendTypingMock).toHaveBeenCalledWith(false);
  });

  it('NO local append: the composer never invents an inbound chat event', () => {
    arm({ showChatComposer: true, chatDraft: 'echo test' });
    // Our own draft text appears nowhere in the pill chrome — the message
    // reaches the screen only when the server echoes it back to onChatMessage.
    // (Successful send included: the sheet itself only ever shows the draft
    // inside the TextInput's value prop, never as a rendered string.)
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{
      onPress: () => void;
    }>;
    send.props.onPress();
    const texts = rendered(render());
    expect(sendChatMock).toHaveBeenCalledWith('echo test');
    expect(texts).not.toContain('echo test');
  });

  it('a failed send keeps the draft (nothing vanishes in silence)', () => {
    arm({ showChatComposer: true, chatDraft: 'stuck' });
    sendChatMock.mockImplementationOnce(() => false);
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{
      onPress: () => void;
    }>;
    send.props.onPress();
    expect(mockFakeState.setChatDraft).not.toHaveBeenCalled();
    expect(sendTypingMock).not.toHaveBeenCalled();
  });

  it('send button is disabled on an empty draft (server drops blanks silently)', () => {
    arm({ showChatComposer: true, chatDraft: '   ' });
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{ disabled: boolean }>;
    expect(send.props.disabled).toBe(true);
  });

  it('send button is disabled offline (a typing dot on a dead socket is a lie)', () => {
    arm({ showChatComposer: true, chatDraft: 'hi', isConnected: false });
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{ disabled: boolean }>;
    expect(send.props.disabled).toBe(true);
  });

  it('send button enables with a real draft on a live socket', () => {
    arm({ showChatComposer: true, chatDraft: 'hi' });
    const send = findTestID(render(), 'syncPlayChatSend') as ReactElement<{ disabled: boolean }>;
    expect(send.props.disabled).toBe(false);
  });

  it('Enter-to-send routes through onSubmitEditing', () => {
    arm({ showChatComposer: true, chatDraft: 'via enter' });
    const input = findTestID(render(), 'syncPlayChatInput') as ReactElement<{
      onSubmitEditing: () => void;
    }>;
    input.props.onSubmitEditing();
    expect(sendChatMock).toHaveBeenCalledWith('via enter');
  });

  it('closing with a live draft clears the typing edge then hides the sheet', () => {
    arm({ showChatComposer: true, chatDraft: 'abandoned' });
    const close = findTestID(render(), 'syncPlayChatClose') as ReactElement<{
      onPress: () => void;
    }>;
    close.props.onPress();
    expect(sendTypingMock).toHaveBeenCalledWith(false);
    expect(mockFakeState.setShowChatComposer).toHaveBeenCalledWith(false);
  });

  it('closing with an empty draft never touches the wire', () => {
    arm({ showChatComposer: true, chatDraft: '  ' });
    const close = findTestID(render(), 'syncPlayChatClose') as ReactElement<{
      onPress: () => void;
    }>;
    close.props.onPress();
    expect(sendTypingMock).not.toHaveBeenCalled();
    expect(mockFakeState.setShowChatComposer).toHaveBeenCalledWith(false);
  });

  it('Android back (onRequestClose) routes to the same close law (source pin)', () => {
    // The Modal carries no testID and the walker has no renderer to climb to
    // it; the honest reach for "back button == close button" is the wiring
    // pin (precedent: PlayerScreen membership wiring above).
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const source = fs
      .readFileSync(
        path.resolve(__dirname, '../../../components/syncplay/SyncPlayOverlay.tsx'),
        'utf8'
      )
      .toString();
    expect(source).toContain('onRequestClose={closeComposer}');
  });

  it('typing rail: one member announced on the status line', () => {
    arm({ chatTypingMembers: ['user-2'] });
    expect(rendered(render())).toContain('User 2 is typing…');
  });

  it('typing rail: multi-member collapses to first + count', () => {
    arm({ chatTypingMembers: ['user-2', 'user-3'] });
    expect(rendered(render())).toContain('User 2 and 1 other typing…');
  });

  it('typing rail: an id off the roster renders NOTHING (S-mobile-once-35 fix1 — presence is the floor)', () => {
    // SPEC §4.3 consumer-MUST: typing has no protocol-level cleanup floor, so
    // a stale/never-false-edged typer must not haunt the chrome forever. The
    // indicator is bound to roster presence outright: an id the room snapshot
    // does not carry renders no line at all — the count line simply survives.
    arm({ chatTypingMembers: ['ghost-9'] });
    const texts = rendered(render());
    expect(texts).not.toContain('is typing');
    expect(texts).not.toContain('Someone');
    expect(texts).toContain('3 members');
  });

  it('typing rail: a departed id drops out of the count; the present typer is still named', () => {
    arm({ chatTypingMembers: ['user-2', 'ghost-9'] });
    const texts = rendered(render());
    expect(texts).toContain('User 2 is typing…');
    expect(texts).not.toContain('other');
  });

  it('typing rail is suppressed offline (connection outranks announcement)', () => {
    arm({ chatTypingMembers: ['user-2'], isConnected: false });
    const texts = rendered(render());
    expect(texts).toContain('Disconnected');
    expect(texts).not.toContain('User 2 is typing…');
  });

  it('membership notice outranks the typing rail', () => {
    arm({ chatTypingMembers: ['user-2'] });
    const texts = rendered(render({ notice: 'Bob left' }));
    expect(texts).toContain('Bob left');
    expect(texts).not.toContain('User 2 is typing…');
  });

  it('typing rail also appears inside the open sheet', () => {
    arm({ showChatComposer: true, chatTypingMembers: ['user-3'] });
    const texts = rendered(render());
    expect(texts).toContain('User 3 is typing…');
  });
});
