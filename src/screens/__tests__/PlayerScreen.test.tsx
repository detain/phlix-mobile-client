/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/PlayerScreen.test.tsx
//
// Gate category [S-mui-016 / finding mobile-ui-018]: the source-read legs in
// this suite are STRUCTURAL conduit + absence-census pins (wiring and
// attribute laws a mock tree cannot convict); the behavioral laws are driven
// directly by the rest of the file.
//
// Screen-level test for the PlayerScreen G3 quality wiring (menu-gating,
// `defaultQuality` seed/apply, and — most importantly — the finding-1
// position-preservation fix: a mid-play quality swap must resume from the LIVE
// playback position, not the mount-time `startPosition`).
//
// The repo has NO React renderer in its test deps (react-test-renderer / RNTL
// are intentionally absent — see SkipButton.test.tsx's note about the
// React 19 + test-renderer instability under @react-native/jest-preset). So we
// drive PlayerScreen through a tiny purpose-built "hook host": we mock React's
// hooks with a slot-backed dispatcher, invoke the component function to get its
// element tree, run committed effects, and re-invoke to observe state changes.
// This exercises the REAL PlayerScreen wiring (not just the pure helpers) so
// reverting the finding-1 fix turns the position assertion red (mutation-tested).
//
// All I/O collaborators (stores, managers, services) are mocked as inert stubs
// so no hook/renderer internals or network run during a pass.
//
// S407 added the track-picker fake-transport arms: the mocked
// `markerManager.getPlaybackInfo` is the FAKE WIRE — it resolves payloads
// built from the contracts golden vectors (provenance comment on the
// constants below) and the assertions run through the REAL PlayerScreen
// wiring (feed → store → picker props / native `subtitleUrl` prop).

import { AUTO_QUALITY } from '@phlix/contracts';
import fs from 'node:fs';
import nodePath from 'node:path';
import { Alert as RNAlert, Animated as RNAnimated, Platform as RNPlatform } from 'react-native';
import type { AudioTrack, SubtitleTrack } from '../../types/playback';
import { SubtitleTrackList } from '../../components/player/SubtitleTrackList';
import { AudioTrackList } from '../../components/player/AudioTrackList';
import { SkipButton } from '../../components/player/SkipButton';
import { AutoplayCountdownSheet } from '../../components/player/AutoplayCountdownSheet';
import { SleepTimerMenu, SleepTimerDisplay } from '../../components/player/SleepTimer';
import { SyncPlayOverlay, SyncPlayModal } from '../../components/syncplay';
import { CastButton } from '../../components/cast/CastButton';
import { ErrorView } from '../../components/ui/ErrorView';
import PlaybackTicker from '../../components/player/PlaybackTicker';

// ── controlled hook host ──────────────────────────────────────────────────
// A minimal, single-component hooks runtime. Slots are keyed by call order,
// which PlayerScreen keeps stable (no conditional hooks), so it works generically
// regardless of how many useState/useRef/useEffect the component adds.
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

  // React unmount semantics: run every effect cleanup. PlayerScreen's
  // hideControls effect clears its 3s timeout here (:304) — the S293 fixtures
  // press play, arming it; the harness otherwise never unmounts, so the timer
  // would fire post-suite (uncaught Animated.timing TypeError, jest exit 1).
  unmount(): void {
    for (const slot of this.slots) {
      const cleanup = (slot as EffectSlot | undefined)?.cleanup;
      if (typeof cleanup === 'function') cleanup();
    }
    this.slots = [];
    this.renderFn = null;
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

// `mock`-prefixed so the jest.mock factory below may reference it (jest lint rule).
const mockHost: { current: HookHost | null } = { current: null };

// The most recently mounted hook host — the S293 describe's afterEach unmounts
// it so PlayerScreen's hideControls timer (armed by pressing play) is cleared
// before the suite ends (the harness never unmounts otherwise).
let mountedHost: HookHost | null = null;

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

// MOB-44: SeekBar (imported by PlayerScreen) pulls Reanimated; this harness
// never renders SeekBar's body (it only inspects the element), so an inert
// stub keeps the native worklets module out of the load path.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useSharedValue: (init: unknown) => ({ value: init }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
}));

// ── inert collaborator mocks ────────────────────────────────────────────────
// Singletons are BOUND at import time, so each factory must construct its stub
// eagerly (a `mock*`-var read inside the factory would still be `undefined`
// when PlayerScreen imports it). We grab handles back via `jest.requireMock`
// below and mutate them per test.
jest.mock('../../stores/useSettingsStore', () => {
  const state = {
    defaultQuality: 'auto',
    // M-MOBILE-01: the Autoplay toggle drives the native start-immediately
    // prop; honest default mirrors the store (ON = today's hardcoded truth).
    autoplay: true,
    // M-MOBILE-15: the autoplay law reads this via getState() at event time.
    // Honest default here is OFF so the pre-existing suites keep asserting
    // the stop-behavior; the autoplay describe flips it deliberately.
    autoPlayNextEpisode: false,
    // Review Major 2 pins: honest mirror of the real store default (ON,
    // useSettingsStore.ts:115) — the playback-notification lane reads it via
    // getState() at event time; the notification describe flips it per case.
    enableNotifications: true,
    // S-mobile-once-22: the REAL store defaults are 'en'/'en' — the mock
    // starts BLANK ('' = never chosen, seedTrackForLanguage refuses a blank
    // preference) so every pre-existing suite keeps asserting today's
    // Off/native-default fallback; the S-monce-022 describe flips them
    // deliberately, like the autoPlayNextEpisode law above.
    defaultSubtitleLanguage: '',
    defaultAudioLanguage: '',
    setDefaultQuality: jest.fn(),
  };
  // Real zustand hooks carry .getState too (the screen's ended-arm reads the
  // toggle imperatively) — mirror that surface, like the syncplay fake does.
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSettingsStore: hook };
});

jest.mock('../../stores/usePlayerStore', () => {
  const state = {
    subtitleTracks: [] as unknown[],
    currentSubtitleTrackId: null as string | null,
    audioTracks: [] as unknown[],
    currentAudioTrackId: null as string | null,
    setCurrentSubtitleTrackId: jest.fn(),
    setCurrentAudioTrackId: jest.fn(),
    setStreamInfo: jest.fn(),
    setSubtitleTracks: jest.fn(),
    setAudioTracks: jest.fn(),
    setCurrentTime: jest.fn(),
    setDuration: jest.fn(),
    setIsPlaying: jest.fn(),
    isBuffering: false,
    setIsBuffering: jest.fn(),
  };
  return { __state: state, usePlayerStore: (sel: (s: unknown) => unknown) => sel(state) };
});

// S407: the screen joins relative wire paths to the server root at the native
// prop boundary via api/client. Hermetic stub here (the REAL join arithmetic is
// unit-pinned in src/api/__tests__/client.test.ts); the screen test asserts the
// boundary is EXERCISED — a relative path comes out prefixed, an absolute one
// passes through.
jest.mock('../../api/client', () => ({
  absolutizeApiPath: (pathOrUrl: string) =>
    pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')
      ? pathOrUrl
      : `https://srv.test${pathOrUrl}`,
  // useAuthStore.ts wires these at import time (M2/M3 plumbing) — the factory
  // must export them or the store module crashes this suite.
  apiErrorMessage: (error: { response?: { data?: { error?: string } }; message?: string }, fallback: string) =>
    error?.response?.data?.error ?? error?.message ?? fallback,
  onAuthInvalidated: jest.fn(() => () => undefined),
}));

jest.mock('../../store/syncplayStore', () => {
  const state = {
    currentGroup: null,
    isHost: false,
    timeSyncStable: false,
    error: null,
    updatePlaybackState: jest.fn(),
  };
  // Real zustand hooks also carry .getState (PlayerScreen's effect gate reads
  // the snapshot imperatively) — mirror that surface here.
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  return { __state: state, useSyncplayStore: hook };
});

jest.mock('../../api/PlaybackManager', () => ({ playbackManager: { getStreamUrl: jest.fn() } }));
// C17 (review mobile__gameux): PlayerScreen now drives the resume reporter at
// every lifecycle point (progress ticks, play/pause transitions, ended,
// unmount flush). The reporter's own semantics are pinned in
// src/services/__tests__/PlaybackProgressReporter.test.ts; here we assert the
// WIRING — that the screen actually calls it. The async fakes keep the real
// call sites' `.catch(() => undefined)` chain safe.
const mockReporterRouteParams: Record<string, unknown> = { itemId: 'm-1' };
jest.mock('../../services/PlaybackProgressReporter', () => ({
  playbackProgressReporter: {
    report: jest.fn(async () => undefined),
    flush: jest.fn(async () => undefined),
    complete: jest.fn(async () => undefined),
  },
}));
// The global route mock (jest.setup) hands PlayerScreen empty params; the C17
// lifecycle assertions need a real itemId on the wire calls.
// Stable navigation handle (M-MOBILE-15): the ended-arm's replace() must be
// assertable — a per-call object with fresh jest.fn()s is unobservable.
const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  replace: jest.fn(),
};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({
    params: mockReporterRouteParams,
  }),
}));
// M-MOBILE-15: the autoplay resolver reads the wire through libraryManager —
// mock the module so NO PlayerScreen boot ever touches it (the boot lifecycle
// stays read-free; only the ended arm may call), and never the real API.
jest.mock('../../api/LibraryManager', () => ({
  libraryManager: {
    getMediaItem: jest.fn(),
    browseMedia: jest.fn(),
  },
}));
jest.mock('../../api/TranscodeManager', () => ({ transcodeManager: { prepare: jest.fn() } }));
jest.mock('../../api/MarkerManager', () => ({ markerManager: { getPlaybackInfo: jest.fn() } }));
// S-monce-030 (finding mobile-once-031): PlayerScreen now fetches the optional
// scrub-preview rail. Mock it so the wiring test controls the resolve and no
// real byte-lane fetch runs during a pass; the default is a null preview (the
// degradation path), which every pre-existing test relies on.
jest.mock('../../api/TrickplayManager', () => ({
  trickplayManager: { getPreview: jest.fn(() => Promise.resolve(null)) },
}));
jest.mock('../../services/DownloadService', () => ({
  downloadService: { getItemLocalPath: jest.fn() },
}));
jest.mock('../../syncplay/SyncPlayService', () => ({
  syncPlayService: {
    on: jest.fn(),
    off: jest.fn(),
    connect: jest.fn(),
    disconnect: jest.fn(),
    sendPlay: jest.fn(),
    sendPause: jest.fn(),
    sendSeek: jest.fn(),
    // C3 feed seam (review mobile__asphp): the progress arm calls it every
    // tick; the service owns throttle/liveness. The mock carries it so the
    // screen's contract surface stays complete.
    noteLocalPosition: jest.fn(),
  },
}));
jest.mock('../../api/SyncPlayManager', () => ({
  syncPlayManager: {
    getPublicRooms: jest.fn(),
    createRoom: jest.fn(),
    joinRoom: jest.fn(),
    leaveRoom: jest.fn(),
    getWebSocketUrl: jest.fn(),
  },
}));

// S-mobile-once-07 (finding mobile-once-005): the music queue reads the store
// imperatively at 'ended' — mirror the zustand hook+getState surface with a
// MUTABLE fake the queue describe arms directly. Default: no queue, so every
// sibling suite (incl. the M-MOBILE-15 episode law) falls through the queue
// arm untouched.
jest.mock('../../stores/useQueueStore', () => {
  const real = jest.requireActual('../../stores/useQueueStore');
  const state = {
    ownsItem: jest.fn(() => false),
    advanceAtEnd: jest.fn(() => null),
    // S-monce-045 (finding mobile-once-062): the ended read is the PEEK (the
    // cursor moves only at the countdown's confirm). Default: no successor,
    // so every sibling suite keeps falling through the queue arm.
    peekNextAtEnd: jest.fn(() => null),
    // S-mnative-015 (finding mobile-native-015): the lock-screen surface needs
    // the queue's SHAPE, not just its two verbs — PlayerScreen reads
    // tracks/currentIndex/shuffleOrder/repeat to derive the skip flags and uses
    // nextTrack/previousTrack for a skip request. The defaults are "no active
    // queue", so every pre-existing suite still falls through the queue arm.
    tracks: [] as unknown[],
    currentIndex: -1,
    shuffle: false,
    shuffleOrder: null as number[] | null,
    repeat: 'off',
    nextTrack: jest.fn(() => null),
    previousTrack: jest.fn(() => null),
  };
  const hook = Object.assign((sel: (s: unknown) => unknown) => sel(state), {
    getState: () => state,
  });
  // The advance laws stay the REAL ones (the module's exported pure functions):
  // a stubbed "no successor" would let the flag derivation rot silently, which
  // is exactly the class sMnative015MediaSession's (9b) leg convicts.
  return {
    __state: state,
    useQueueStore: hook,
    nextUserIndex: real.nextUserIndex,
    prevUserIndex: real.prevUserIndex,
    nextRepeatMode: real.nextRepeatMode,
    buildShuffleOrder: real.buildShuffleOrder,
  };
});
// S-mobile-once-07: the track walk's default deps are the live musicManager —
// mock the module so the track arm never touches the real API.
jest.mock('../../api/MusicManager', () => ({
  musicManager: { getTrack: jest.fn(), getAlbum: jest.fn() },
}));

// useRoute/useNavigation are mocked globally in jest.setup.js (params: {}).

// Import AFTER the mocks are registered (jest hoists the mock calls).
import PlayerScreen from '../PlayerScreen';

const mockSettings = (jest.requireMock('../../stores/useSettingsStore') as any).__state as {
  defaultQuality: string;
  autoplay: boolean;
  autoPlayNextEpisode: boolean;
  enableNotifications: boolean;
  defaultSubtitleLanguage: string;
  defaultAudioLanguage: string;
  setDefaultQuality: jest.Mock;
};
const mockPlayerStore = (jest.requireMock('../../stores/usePlayerStore') as any).__state as {
  subtitleTracks: unknown[];
  currentSubtitleTrackId: string | null;
  audioTracks: unknown[];
  currentAudioTrackId: string | null;
  setSubtitleTracks: jest.Mock;
  setCurrentSubtitleTrackId: jest.Mock;
  setAudioTracks: jest.Mock;
  isBuffering: boolean;
  setIsBuffering: jest.Mock;
  setIsPlaying: jest.Mock;
  setCurrentAudioTrackId: jest.Mock;
};
const mockPlaybackManager = (jest.requireMock('../../api/PlaybackManager') as any)
  .playbackManager as { getStreamUrl: jest.Mock };
const mockReporter = (jest.requireMock('../../services/PlaybackProgressReporter') as any)
  .playbackProgressReporter as { report: jest.Mock; flush: jest.Mock; complete: jest.Mock };
const mockTranscodeManager = (jest.requireMock('../../api/TranscodeManager') as any)
  .transcodeManager as { prepare: jest.Mock };
const mockMarkerManager = (jest.requireMock('../../api/MarkerManager') as any)
  .markerManager as { getPlaybackInfo: jest.Mock };
// S-monce-030: the optional scrub-preview rail's fetch seam.
const mockTrickplayManager = (jest.requireMock('../../api/TrickplayManager') as any)
  .trickplayManager as { getPreview: jest.Mock };
const mockDownloadService = (jest.requireMock('../../services/DownloadService') as any)
  .downloadService as { getItemLocalPath: jest.Mock };
const mockSyncplayStore = (jest.requireMock('../../store/syncplayStore') as any)
  .__state as { isHost: boolean; currentGroup: unknown };
// M-MOBILE-15: the autoplay resolver's wire surface (getMediaItem + browseMedia).
const mockLibrary = (jest.requireMock('../../api/LibraryManager') as any)
  .libraryManager as { getMediaItem: jest.Mock; browseMedia: jest.Mock };
// S-mobile-once-07: the queue arm's store surface.
const mockQueueStore = (jest.requireMock('../../stores/useQueueStore') as any)
  .__state as {
    ownsItem: jest.Mock;
    advanceAtEnd: jest.Mock;
    peekNextAtEnd: jest.Mock;
  };
const mockMusicManager = (jest.requireMock('../../api/MusicManager') as any)
  .musicManager as { getTrack: jest.Mock; getAlbum: jest.Mock };
const mockSyncPlaySvc = () =>
  (jest.requireMock('../../syncplay/SyncPlayService') as any).syncPlayService as {
    sendPlay: jest.Mock;
    sendPause: jest.Mock;
    sendSeek: jest.Mock;
  };

// ── tree helpers ────────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const c of node) {
      const r = findEl(c, pred);
      if (r) return r;
    }
    return null;
  }
  if (isEl(node)) {
    if (pred(node)) return node;
    return findEl(node.props.children, pred);
  }
  return null;
}

// The native player element (has the numeric `startPosition` + `onProgress` props).
const findPlayer = (tree: unknown): El | null =>
  findEl(
    tree,
    (el) => el.props.autoPlay === true && 'startPosition' in el.props,
  );

// The QualityMenu element (S-ui-07: mount-gated — only present while the
// sheet is open; carries onSelect + options).
const findQualityMenu = (tree: unknown): El | null =>
  findEl(
    tree,
    (el) => typeof el.props.onSelect === 'function' && Array.isArray(el.props.options),
  );

// The top-bar quality pill (only rendered when >1 option exists).
const findQualityButton = (tree: unknown): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === 'Video quality');

// The center play/pause control (glyph text: '⏸' playing, '▶' paused).
const findPlayPauseControl = (tree: unknown): El | null =>
  findEl(
    tree,
    (el) =>
      typeof el.props.onPress === 'function' &&
      JSON.stringify(el.props.children ?? '').match(/[⏸▶]/) !== null,
  );

// SeekBar carries the internal SECONDS clock (currentTime prop).
const findSeekBar = (tree: unknown): El | null =>
  findEl(
    tree,
    (el) => typeof el.props.onSeek === 'function' && typeof el.props.currentTime === 'number',
  );

// S407: the picker modals are identifiable by their component reference — the
// hook host keeps the tree as unrendered elements, so `el.type` IS the real
// picker function imported above.
const findRailModal = (tree: unknown, component: unknown): El | null =>
  findEl(tree, (el) => el.type === component);

// Top-bar affordances by their accessibility labels.
const findButton = (tree: unknown, label: string): El | null =>
  findEl(tree, (el) => el.props.accessibilityLabel === label);

// ── S407 fake-transport payload ───────────────────────────────────────────
// Golden values copied from contracts `test/fixtures/stream-track-vectors.json`
// @ da8c1e3 (provenance: phlix-server a63dc0db, StreamTrackShaper dump;
// re-vendored at the contracts #v0.5.7 pin — audio rows byte-held across the
// rewrite, subtitle rows gained the `delivery: 'external'` key the server has
// emitted since S507).
// Audio: case `stored-default-on-second-nullables-passthrough`.
// Subtitle: case `embedded-text-codecs-bitmap-skipped-but-counted` — the
// fixture stores PATH-ONLY urls (the signer's `?exp=<digits>&sig=<base64url>`
// is stripped at dump time); the documented mint form is re-appended here so
// the payload matches what the client actually reads off the wire.
const GOLDEN_AUDIO_TRACKS: AudioTrack[] = [
  {
    id: 'as-1',
    index: 0,
    stream_index: 1,
    codec: 'eac3',
    language: 'en',
    channels: 6,
    bitrate: 640000,
    title: null,
    default: false,
  },
  {
    id: 'as-2',
    index: 1,
    stream_index: 2,
    codec: 'aac',
    language: 'en',
    channels: 2,
    bitrate: 128000,
    title: 'Commentary',
    default: true,
  },
];
const GOLDEN_SUBTITLE_TRACKS: SubtitleTrack[] = [
  {
    id: 'ss-1',
    index: 0,
    stream_index: 1,
    language: 'eng',
    label: 'eng',
    codec: 'subrip',
    source: null,
    delivery: 'external',
    hearing_impaired: true,
    url: '/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/0?exp=1800000000&sig=dGVzdC1zaWc',
  },
  {
    id: 'ss-2',
    index: 2,
    stream_index: 4,
    language: 'spa',
    label: 'Español (Forzada)',
    codec: 'mov_text',
    source: null,
    delivery: 'external',
    hearing_impaired: false,
    url: '/api/v1/media/11111111-2222-3333-4444-555555555555/subtitles/2?exp=1800000000&sig=dGVzdC1zaWc',
  },
];
const GOLDEN_PLAYBACK_INFO = {
  item_id: '11111111-2222-3333-4444-555555555555',
  intro_marker: null,
  outro_marker: null,
  chapters: [],
  audio_tracks: GOLDEN_AUDIO_TRACKS,
  subtitle_tracks: GOLDEN_SUBTITLE_TRACKS,
};

// Press the center play/pause control (props are untyped; cast like onProgress).
const pressPlayPause = (tree: unknown): void => {
  const control = findPlayPauseControl(tree);
  (control!.props.onPress as () => void)();
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

// S-monce-045 (finding mobile-once-062): the resolved autoplay advance now
// OPENS the countdown sheet before replace()ing. The harness never runs the
// sheet's body (element-tree law), so its CONFIRM/CANCEL legs are invoked
// straight from the props — the countdown machine itself is pinned in
// src/__tests__/components/player/AutoplayCountdownSheet.test.tsx.
const findSheet = (tree: unknown): El | null =>
  findEl(tree, (el) => el.type === AutoplayCountdownSheet);
const confirmCountdown = (h: ReturnType<typeof mount>): void => {
  h.rerender();
  const sheet = findSheet(h.host.tree);
  expect(sheet).not.toBeNull();
  (sheet!.props.onConfirm as () => void)();
  h.rerender();
};
const cancelCountdown = (h: ReturnType<typeof mount>): void => {
  h.rerender();
  const sheet = findSheet(h.host.tree);
  expect(sheet).not.toBeNull();
  (sheet!.props.onCancel as () => void)();
  h.rerender();
};

const LADDER = {
  masterUrl: 'https://cdn/master.m3u8',
  subtitles: [],
  variants: [
    { id: '720p', label: '720p', url: 'https://cdn/media_v720.m3u8' },
    { id: '480p', label: '480p', url: 'https://cdn/media_v480.m3u8' },
  ],
};

// S-ui-07: PlayerScreen's position readouts (SeekBar/SkipButtons) live behind
// PlaybackTicker islands — render-props the harness cannot walk through. mount()
// therefore commits each island on its OWN HookHost after every screen commit,
// keyed by document order (islands appear/disappear only with the rail, never
// re-order). Tests read the screen via host.tree and any position-bearing leaf
// via trees() (screen tree first, then island trees, in island order).
function mount() {
  const host = new HookHost();
  mountedHost = host;
  const islandHosts: HookHost[] = [];
  const collectTickers = (node: unknown, out: El[]): void => {
    if (Array.isArray(node)) {
      for (const child of node) collectTickers(child, out);
      return;
    }
    if (isEl(node)) {
      if (node.type === PlaybackTicker) {
        out.push(node);
        return; // island interior belongs to the island host.
      }
      collectTickers(node.props.children, out);
    }
  };
  const tickerElements = (): El[] => {
    const found: El[] = [];
    collectTickers(host.tree, found);
    return found;
  };
  const commitIslands = (): void => {
    const tickers = tickerElements();
    while (islandHosts.length > tickers.length) {
      islandHosts.pop()!.unmount();
    }
    tickers.forEach((el, index) => {
      const island = islandHosts[index] ?? (islandHosts[index] = new HookHost());
      island.render(() => (el.type as (props: unknown) => unknown)(el.props));
    });
  };
  const render = () => {
    const tree = host.render(() => (PlayerScreen as unknown as () => unknown)());
    commitIslands();
    return tree;
  };
  return {
    host,
    render,
    rerender: () => {
      const tree = host.rerender();
      commitIslands();
      return tree;
    },
    trees: (): unknown[] => [host.tree, ...islandHosts.map((island) => island.tree)],
    tickerElements,
  };
}

// Bring the screen up on the direct-play path (menu hidden, no ladder yet).
async function bootDirectPlay() {
  const h = mount();
  h.render();
  await flush();
  h.rerender();
  return h;
}

// Force the transcode fallback so a real variant ladder exists.
async function triggerTranscode(h: ReturnType<typeof mount>) {
  const player = findPlayer(h.host.tree);
  (player!.props.onError as (e: unknown) => void)({ nativeEvent: { error: 'boom' } });
  await flush();
  h.rerender();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSyncplayStore.isHost = false; // S293 describe flips it; restore for siblings.
  mockSettings.defaultQuality = AUTO_QUALITY;
  // M-MOBILE-15: honest default is OFF — every pre-existing suite keeps
  // asserting the stop-behavior unchanged; the autoplay describe flips it.
  mockSettings.autoPlayNextEpisode = false;
  // M-MOBILE-01: restore the honest default so a flipped sibling test cannot
  // leak an OFF state into the suites whose finders key on autoPlay === true.
  mockSettings.autoplay = true;
  // S-mobile-once-22: restore the never-chosen defaults — a leaked language
  // would silently seed every sibling suite's track picks.
  mockSettings.defaultSubtitleLanguage = '';
  mockSettings.defaultAudioLanguage = '';
  // jest.clearAllMocks() keeps implementations; the autoplay wire fakes MUST
  // start each test blank (a leaked mockResolvedValue would fake a "next").
  mockLibrary.getMediaItem.mockReset();
  mockLibrary.browseMedia.mockReset();
  // S-monce-030: the scrub-preview rail's honest default is NO preview (every
  // sibling suite keeps the time-only band); clearAllMocks keeps the factory
  // impl, but a test that flips it to a resolved sheet must not leak it.
  mockTrickplayManager.getPreview.mockReset();
  mockTrickplayManager.getPreview.mockImplementation(() => Promise.resolve(null));
  // S-mobile-once-07: same law for the queue arm + the track walk's rail —
  // the honest default is NO queue (every sibling suite keeps the episode
  // law), and a leaked ownsItem:true would fake a queue into all of them.
  mockQueueStore.ownsItem = jest.fn(() => false);
  mockQueueStore.advanceAtEnd = jest.fn(() => null);
  // S-monce-045: same anti-leak law for the countdown's ended-time read.
  mockQueueStore.peekNextAtEnd = jest.fn(() => null);
  mockMusicManager.getTrack.mockReset();
  mockMusicManager.getAlbum.mockReset();
  mockPlayerStore.subtitleTracks = [];
  mockPlayerStore.currentSubtitleTrackId = null;
  mockPlayerStore.audioTracks = [];
  mockPlayerStore.currentAudioTrackId = null;
  // S407: make the fake store ROUND-TRIP the rail writes (like zustand does),
  // so a rerender observes the playback-info feed end-to-end — feed → store →
  // picker props / native `subtitleUrl` prop.
  mockPlayerStore.setSubtitleTracks.mockImplementation((tracks: unknown[]) => {
    mockPlayerStore.subtitleTracks = tracks;
  });
  mockPlayerStore.setCurrentSubtitleTrackId.mockImplementation((id: string | null) => {
    mockPlayerStore.currentSubtitleTrackId = id;
  });
  mockPlayerStore.setAudioTracks.mockImplementation((tracks: unknown[]) => {
    mockPlayerStore.audioTracks = tracks;
  });
  mockPlayerStore.setCurrentAudioTrackId.mockImplementation((id: string | null) => {
    mockPlayerStore.currentAudioTrackId = id;
  });
  mockDownloadService.getItemLocalPath.mockReturnValue(null);
  mockPlaybackManager.getStreamUrl.mockResolvedValue('https://cdn/direct.mp4');
  // Honest default: the server ALWAYS emits both rails (S407 type pin), so the
  // stub carries the full shape even when a test does not exercise rails.
  mockMarkerManager.getPlaybackInfo.mockResolvedValue({
    item_id: 'm-test',
    intro_marker: null,
    outro_marker: null,
    chapters: [],
    audio_tracks: [],
    subtitle_tracks: [],
  });
  mockTranscodeManager.prepare.mockReturnValue({
    promise: Promise.resolve(LADDER),
    cancel: jest.fn(),
    // S-mdata-038: the default fake handle carries the re-mint seam too, so
    // a sibling suite that fires a second error off the settled ladder gets
    // a callable (unused) rePrepare instead of a TypeError.
    rePrepare: jest.fn(() => ({
      promise: Promise.resolve(LADDER),
      cancel: jest.fn(),
      rePrepare: jest.fn(),
    })),
  });
});

describe('PlayerScreen — G3 quality wiring', () => {
  // S-ui-07: the quality sheet is mount-gated — an open press is the REAL
  // affordance (it previously read the always-mounted CLOSED menu's props).
  const openQuality = (h: ReturnType<typeof mount>): El => {
    const pill = findQualityButton(h.host.tree);
    expect(pill).not.toBeNull();
    (pill!.props.onPress as () => void)();
    h.rerender();
    return findQualityMenu(h.host.tree)!;
  };

  it('renders the native player and HIDES the quality menu on direct play (no ladder)', async () => {
    const h = await bootDirectPlay();
    const player = findPlayer(h.host.tree);
    expect(player).not.toBeNull();
    expect(player!.props.src).toBe('https://cdn/direct.mp4');
    // No transcode ⇒ 0/1 options ⇒ pill hidden.
    expect(findQualityButton(h.host.tree)).toBeNull();
  });

  it('SHOWS the quality menu once a transcode ladder resolves', async () => {
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    // S-ui-07 mount-gate conviction: closed ⇒ absent from the tree.
    expect(findQualityMenu(h.host.tree)).toBeNull();
    const menu = openQuality(h);
    expect(menu).not.toBeNull();
    // Auto + 720p + 480p = 3 options.
    expect((menu!.props.options as unknown[]).length).toBe(3);
  });

  it('applies the persisted defaultQuality on the transcode ladder (READ+APPLY)', async () => {
    mockSettings.defaultQuality = '720p';
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    const player = findPlayer(h.host.tree);
    // Seeded to the persisted rung ⇒ plays that rung's own media playlist.
    expect(player!.props.src).toBe('https://cdn/media_v720.m3u8');
    const menu = openQuality(h);
    expect(menu!.props.selected).toBe('720p');
    // Seeding must NOT re-persist the setting.
    expect(mockSettings.setDefaultQuality).not.toHaveBeenCalled();
  });

  it('falls back to Auto when the persisted rung is absent from the ladder', async () => {
    mockSettings.defaultQuality = '2160p'; // not in LADDER
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    const player = findPlayer(h.host.tree);
    expect(player!.props.src).toBe('https://cdn/master.m3u8');
    const menu = openQuality(h);
    expect(menu!.props.selected).toBe(AUTO_QUALITY);
  });

  // ── finding 1: mid-play quality swap must PRESERVE the live position ──────
  it('resumes from the LIVE playback position (not 0) after a quality swap', async () => {
    const h = await bootDirectPlay();
    await triggerTranscode(h);

    // Simulate playback advancing to 137s via the native progress callback.
    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 137, duration: 600 },
    });
    h.rerender(); // commit → currentPositionRef syncs to 137

    // Pin a rung mid-play.
    const menu = openQuality(h);
    (menu!.props.onSelect as (v: string) => void)('480p');
    h.rerender();

    const after = findPlayer(h.host.tree);
    // The swap must re-point startPosition at the live spot, NOT the mount value.
    expect(after!.props.startPosition).toBe(137);
    expect(after!.props.src).toBe('https://cdn/media_v480.m3u8');
    // And the choice is persisted.
    expect(mockSettings.setDefaultQuality).toHaveBeenCalledWith('480p');
  });

  it('switching back to Auto also preserves the live position', async () => {
    mockSettings.defaultQuality = '720p';
    const h = await bootDirectPlay();
    await triggerTranscode(h);

    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 88, duration: 600 },
    });
    h.rerender();

    const menu = openQuality(h);
    (menu!.props.onSelect as (v: string) => void)(AUTO_QUALITY);
    h.rerender();

    const after = findPlayer(h.host.tree);
    expect(after!.props.startPosition).toBe(88);
    expect(after!.props.src).toBe('https://cdn/master.m3u8');
  });

  // ── playjump incident class: the TRANSCODE-FALLBACK swap carries the SAME law ─
  // A mid-play direct-URL failure also swaps `src`, and native players restart
  // the item from `startPosition` on a `src` change (the G3 finding-1 law,
  // PlayerScreen handleQualitySelect). startTranscodeFallback must re-point at
  // the LIVE position too — otherwise a resumed item jumps back to its mount-time
  // resume point (a fresh one to 0) the moment the fallback engages.
  it('resumes from the LIVE playback position (not the mount-time one) after a transcode fallback', async () => {
    // Mount as a RESUME: the route seeds the player at 42 s. Without this
    // non-zero mount position the defect hides — stale-42 and correct-42 agree.
    mockReporterRouteParams.startPosition = 42;
    try {
      const h = await bootDirectPlay();

      // Play advances to 300 s (well past the resume point), committed into
      // currentPositionRef by the rerender.
      const player = findPlayer(h.host.tree);
      expect(player!.props.startPosition).toBe(42); // seed sanity
      (player!.props.onProgress as (e: unknown) => void)({
        nativeEvent: { currentTime: 300, duration: 600 },
      });
      h.rerender();

      // First direct-play error → startTranscodeFallback swaps `src` to the ladder.
      await triggerTranscode(h);

      const after = findPlayer(h.host.tree);
      expect(after!.props.src).toBe('https://cdn/master.m3u8');
      // The swap must carry the LIVE position, never the mount-time resume.
      expect(after!.props.startPosition).toBe(300);
    } finally {
      delete mockReporterRouteParams.startPosition;
    }
  });
});

// ── S293: SyncPlay send boundaries carry MILLISECONDS (SPEC.md:91) ─────────
// The wire unit is ms; `currentTime` is SECONDS. Each boundary fixture uses a
// 1000×-sensitive position (42.5 s → 42_500 ms — never 0, never a value that
// reads the same in both units). Swapping the conversion (identity) turns the
// two named assertions below red — mutation-proved.
describe('PlayerScreen — S293 SyncPlay send boundaries (seconds → ms)', () => {
  // Host mode: only hosts broadcast play/pause (the `isHost` gate at :610).
  beforeEach(() => {
    mockSyncplayStore.isHost = true;
  });

  // Teardown: these fixtures are the first to press play, arming the 3s
  // hideControls timer (PlayerScreen :299). The hook-host harness never
  // unmounts, so run the host's effect cleanups (which clear the timer) after
  // each test — the sibling suites use the same afterEach-cleanup convention.
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  // Advance the internal seconds clock to a 1000×-sensitive position: 42.5 s.
  // The wire value 42_500 ms is off by exactly 1000× if a boundary is left
  // unconverted (it would carry 42.5).
  async function bootAt42_5s() {
    const h = await bootDirectPlay();
    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 42.5, duration: 600 },
    });
    h.rerender();
    return h;
  }

  it('host PLAY broadcasts the position in MILLISECONDS (42.5 s → 42_500 ms)', async () => {
    const h = await bootAt42_5s();
    pressPlayPause(h.host.tree);
    h.rerender();

    expect(mockSyncPlaySvc().sendPlay).toHaveBeenCalledTimes(1);
    expect(mockSyncPlaySvc().sendPlay).toHaveBeenCalledWith(42_500);
  });

  it('host PAUSE broadcasts the position in MILLISECONDS (42.5 s → 42_500 ms)', async () => {
    const h = await bootAt42_5s();
    // First press starts playback (play branch); the second pauses it.
    pressPlayPause(h.host.tree);
    h.rerender();
    pressPlayPause(h.host.tree);
    h.rerender();

    expect(mockSyncPlaySvc().sendPause).toHaveBeenCalledTimes(1);
    expect(mockSyncPlaySvc().sendPause).toHaveBeenCalledWith(42_500);
  });

  it('the internal clock stays SECONDS while the wire carries ms', async () => {
    const h = await bootAt42_5s();
    // SeekBar is fed the internal seconds state — conversion must NOT leak in.
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(42.5);
  });
});

// ── S441: the INBOUND seek command lands in SECONDS (finish-S293) ──────────
// The service decodes the wire's ms once (pinned in SyncPlayService.test.ts);
// from there the whole consumer chain is seconds-native. This harness mounts
// through the repo's custom HookHost (no reconciler ⇒ no native ref), so the
// OBSERVABLE seek surface is the seconds state the native `seekTo` is fed —
// the same value `dispatchPlayerCommand(playerRef, 'seekTo', [cmd.position])`
// carries at PlayerScreen :264. A raw-ms (42 500) or double-decoded (0.0425)
// command both turn the 42.5 assertion red.
describe('PlayerScreen — S441 inbound seek lands as seconds', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  it('a follow-member seek of 42.5 SECONDS moves the internal clock to 42.5', async () => {
    const h = await bootDirectPlay();

    // The service mock records every `on(event, handler)` registration.
    const svcOn = (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService.on as jest.Mock;
    const seekHandler = svcOn.mock.calls
      .filter(([event]) => event === 'onPlaybackCommand')
      .map(([, handler]) => handler)
      .pop() as (cmd: unknown) => void;
    expect(seekHandler).toBeDefined();

    seekHandler({ type: 'seek', position: 42.5, serverTime: Date.now() });
    h.rerender();

    expect(findSeekBar(h.trees())!.props.currentTime).toBe(42.5);
  });
});

// ── MW-118 (review mobile__crossfe Critical): play/pause commands ANCHOR ───
// Before this cure the position carried by `syncplay_playback_sync` (and the
// host-stamped play/pause family) reached the command object but PlayerScreen
// applied it ONLY on the explicit `seek` arm — a member whose playhead sat
// minutes away from the room was "re-anchored" by a bare resume, and the
// server's directed S446 nudge frame did literally nothing on mobile.
// The play/pause arms now consult syncReanchorTargetSeconds (tolerance vs the
// local clock; forceReanchor bypasses it) and, when told, seek THROUGH the
// same M-MOBILE-27 clamp the seek arm uses — before applying the state change.
describe('PlayerScreen — MW-118 member play/pause re-anchor', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockSyncplayStore.isHost = false; // the S293 describe's beforeEach flips it
  });

  type CommandHandler = (cmd: unknown) => void;

  function commandHandler(): CommandHandler {
    const svcOn = (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService.on as jest.Mock;
    const handler = svcOn.mock.calls
      .filter(([event]) => event === 'onPlaybackCommand')
      .map(([, h]) => h)
      .pop() as CommandHandler;
    expect(handler).toBeDefined();
    return handler;
  }

  // Drive the internal seconds clock to a known local position (same lever
  // the S293 harness uses: the native onProgress event).
  async function bootLocalAt(seconds: number, duration = 600) {
    const h = await bootDirectPlay();
    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: seconds, duration },
    });
    h.rerender();
    return h;
  }

  const seekNow = (h: Awaited<ReturnType<typeof bootLocalAt>>) =>
    findSeekBar(h.trees())!.props.currentTime;

  it('a member PLAY more than the window away moves the playhead (MW-118)', async () => {
    const h = await bootLocalAt(10);
    commandHandler()({ type: 'play', position: 95, serverTime: Date.now() });
    h.rerender();

    expect(seekNow(h)).toBe(95);
  });

  it('a member PAUSE more than the window away moves the playhead (MW-118)', async () => {
    const h = await bootLocalAt(10);
    commandHandler()({ type: 'pause', position: 13, serverTime: Date.now() });
    h.rerender();

    expect(seekNow(h)).toBe(13);
  });

  it('within-window drift is TOLERATED — no seek churn', async () => {
    const h = await bootLocalAt(20);
    commandHandler()({ type: 'pause', position: 21, serverTime: Date.now() });
    h.rerender();

    expect(seekNow(h)).toBe(20);
  });

  it('a forced (S446 nudge) command re-anchors inside the window', async () => {
    const h = await bootLocalAt(20);
    commandHandler()({
      type: 'play',
      position: 21,
      serverTime: Date.now(),
      forceReanchor: true,
    });
    h.rerender();

    expect(seekNow(h)).toBe(21);
  });

  it('the re-anchor leg passes the M-MOBILE-27 clamp', async () => {
    const h = await bootLocalAt(10);
    // The review's own absurd-host vector, aimed at the play arm: with the
    // cure, an unbounded apply would hand 1e303 to the native seek.
    commandHandler()({ type: 'play', position: 1e303, serverTime: Date.now() });
    h.rerender();

    expect(seekNow(h)).toBe(600); // capped AT the known duration
  });

  it('a host ignores follow commands — the gate stands', async () => {
    const h = await bootLocalAt(10);
    mockSyncplayStore.isHost = true;
    commandHandler()({ type: 'play', position: 95, serverTime: Date.now() });
    h.rerender();

    expect(seekNow(h)).toBe(10);
  });
});

// ── S-mui-029 (finding mobile-ui-037): the room's playback state survives a
// media change ─────────────────────────────────────────────────────────────
// MW-125 made the phone FOLLOW the host's title change through replace(), but
// it carried only the anchor: the fresh mount started under the PERSONAL
// Autoplay setting, so a paused party flashed playing-then-paused on every
// media change. The group-follow replace() now carries autoPlayStart (the
// room's verdict, true only for 'playing') and the mount obeys it; every
// other entry leaves the param undefined and M-MOBILE-01 holds unchanged.
describe('PlayerScreen — S-mui-029 group media change carries playback state', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    delete mockReporterRouteParams.autoPlayStart;
  });

  // The shared findPlayer keys on autoPlay === true — a paused-room mount is
  // exactly the tree that must stay findable, so key on the structural pair.
  const findPlayerAny = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) => 'startPosition' in el.props && typeof el.props.onProgress === 'function',
    );

  function groupStateHandler(): (group: unknown) => void {
    const svcOn = (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService.on as jest.Mock;
    const handler = svcOn.mock.calls
      .filter(([event]) => event === 'onGroupStateUpdate')
      .map(([, h]) => h)
      .pop() as (group: unknown) => void;
    expect(handler).toBeDefined();
    return handler;
  }

  // A room on a NEW title (m-2 ≠ the route's m-1) at a known anchor.
  const room = (playbackState: string) => ({
    id: 'g-1',
    name: 'party',
    members: [],
    hostId: 'h-1',
    hasPassword: false,
    currentMediaId: 'm-2',
    playbackState,
    playbackPosition: 120,
  });

  it('a PAUSED room + media change → replace carries autoPlayStart:false', async () => {
    await bootDirectPlay();
    groupStateHandler()(room('paused'));
    expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', {
      itemId: 'm-2',
      startPosition: 120,
      autoPlayStart: false,
    });
  });

  it('a PLAYING room + media change → autoPlayStart:true (the party keeps rolling)', async () => {
    await bootDirectPlay();
    groupStateHandler()(room('playing'));
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', {
      itemId: 'm-2',
      startPosition: 120,
      autoPlayStart: true,
    });
  });

  it("a BUFFERING room is not 'playing' → the mount holds still", async () => {
    await bootDirectPlay();
    groupStateHandler()(room('buffering'));
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', {
      itemId: 'm-2',
      startPosition: 120,
      autoPlayStart: false,
    });
  });

  it('the mount obeys the carried verdict: a paused-room route never autoplays', async () => {
    // The personal setting stays ON (beforeEach default) — only the room's
    // false verdict may keep the native player from starting.
    mockReporterRouteParams.autoPlayStart = false;
    const h = await bootDirectPlay();
    const player = findPlayerAny(h.host.tree);
    expect(player).not.toBeNull();
    expect(player!.props.autoPlay).toBe(false);
  });

  it('no verdict on the route → the personal Autoplay setting still owns the prop', async () => {
    // autoPlayStart absent (every non-group entry): ON ⇒ true, OFF ⇒ false,
    // exactly as M-MOBILE-01 pinned before this carry existed.
    const h1 = await bootDirectPlay();
    expect(findPlayer(h1.host.tree)!.props.autoPlay).toBe(true);
    h1.host.unmount();
    mockSettings.autoplay = false;
    const h2 = await bootDirectPlay();
    expect(findPlayerAny(h2.host.tree)!.props.autoPlay).toBe(false);
  });
});

// ── S407: the track pickers are fed by the REAL playback-info payload ──────
// The mocked `markerManager.getPlaybackInfo` is the fake wire; every assertion
// below runs through the real PlayerScreen wiring. The subtitle picker ships
// the OBSERVABLE-EFFECT arm (selection drives the native `subtitleUrl` prop —
// iOS PhlixPlayerView.swift didSet→reload / Android SubtitleConfiguration).
// The audio picker's switch is LIVE since S-mobile-once-10b: it dispatches
// setAudioTrack by the rail row's ordinal index (the command channel is a
// no-op under jest.setup's UIManager stub, so NativeAudioSelectionBoundary.
// test.ts owns the call-site pin); this suite verifies the id-rail join, the
// store persistence, the retired refusal note, and that NO audio-bearing prop
// fakes the switch on the native element.
describe('PlayerScreen — S407 track pickers fed by playback-info', () => {
  async function bootWithTracks() {
    mockMarkerManager.getPlaybackInfo.mockResolvedValue(GOLDEN_PLAYBACK_INFO);
    const h = mount();
    h.render();
    await flush();
    h.rerender();
    return h;
  }

  it('feeds BOTH rails into the store from the fake playback-info payload', async () => {
    const h = await bootWithTracks();
    expect(mockPlayerStore.subtitleTracks).toEqual(GOLDEN_SUBTITLE_TRACKS);
    expect(mockPlayerStore.audioTracks).toEqual(GOLDEN_AUDIO_TRACKS);
    // And the setters actually ran (not a silent drop).
    expect(mockPlayerStore.setSubtitleTracks).toHaveBeenCalledWith(GOLDEN_SUBTITLE_TRACKS);
    expect(mockPlayerStore.setAudioTracks).toHaveBeenCalledWith(GOLDEN_AUDIO_TRACKS);
    h.host.unmount();
  });

  // S-ui-07 mount-gating: every sheet below is ABSENT while closed — tests
  // must press its rail button (and re-commit) before reading its props.
  const openRail = (h: ReturnType<typeof mount>, label: string): void => {
    const button = findButton(h.host.tree, label);
    expect(button).not.toBeNull();
    (button!.props.onPress as () => void)();
    h.rerender();
  };

  it('kills the button/picker duality: CC button gate and modal read the SAME store rail', async () => {
    const h = await bootWithTracks();
    const ccButton = findButton(h.host.tree, 'Subtitles');
    expect(ccButton).not.toBeNull(); // store rail non-empty ⇒ button shows
    // S-ui-07: closed = absent from the tree (no hidden mount).
    expect(findRailModal(h.host.tree, SubtitleTrackList)).toBeNull();
    (ccButton!.props.onPress as () => void)();
    h.rerender();
    const modal = findRailModal(h.host.tree, SubtitleTrackList);
    expect(modal).not.toBeNull();
    expect(modal!.props.visible).toBe(true);
    expect(modal!.props.tracks).toBe(mockPlayerStore.subtitleTracks); // identical reference
  });

  it('subtitle selection has an OBSERVABLE EFFECT: the native subtitleUrl prop becomes the absolutized signed path', async () => {
    const h = await bootWithTracks();
    const playerBefore = findPlayer(h.host.tree);
    expect(playerBefore!.props.subtitleUrl).toBe(''); // off by default

    openRail(h, 'Subtitles'); // S-ui-07: mount-gated — open before use.
    const modal = findRailModal(h.host.tree, SubtitleTrackList);
    (modal!.props.onSelect as (id: string | null) => void)('ss-1');
    h.rerender();

    const player = findPlayer(h.host.tree);
    // The wire row carries a RELATIVE signed path; the boundary absolutizes it.
    expect(player!.props.subtitleUrl).toBe(
      `https://srv.test${GOLDEN_SUBTITLE_TRACKS[0].url}`,
    );
    h.host.unmount();
  });

  it('subtitle OFF row resets the observable effect to empty string', async () => {
    const h = await bootWithTracks();
    openRail(h, 'Subtitles'); // S-ui-07: mount-gated — open before use.
    const modal = findRailModal(h.host.tree, SubtitleTrackList);
    (modal!.props.onSelect as (id: string | null) => void)('ss-2');
    h.rerender();
    (modal!.props.onSelect as (id: string | null) => void)(null);
    h.rerender();
    expect(findPlayer(h.host.tree)!.props.subtitleUrl).toBe('');
    h.host.unmount();
  });

  it('AUDIO picker carries NO refusal note (the staged refusal graduated at S-mobile-once-10b)', async () => {
    const h = await bootWithTracks();
    openRail(h, 'Audio tracks'); // S-ui-07: mount-gated — open before use.
    const modal = findRailModal(h.host.tree, AudioTrackList);
    expect(modal).not.toBeNull();
    // The native arms landed — the "remembered only, not applied" copy must
    // not reach the modal. The optional `note` prop is simply absent.
    expect(modal!.props.note).toBeUndefined();
    h.host.unmount();
  });

  it('AUDIO selection persists for the loaded title and fakes NO native prop (switch rides the command channel)', async () => {
    const h = await bootWithTracks();
    openRail(h, 'Audio tracks'); // S-ui-07: mount-gated — open before use.
    const modal = findRailModal(h.host.tree, AudioTrackList);
    // The picker is POPULATED (fake transport → store → modal), not phantom.
    expect(modal!.props.tracks).toEqual(GOLDEN_AUDIO_TRACKS);
    (modal!.props.onSelect as (id: string) => void)('as-2');
    h.rerender();
    // The id resolves to its rail row and the choice is remembered (store
    // round-trip). The ORDINAL dispatch ([track.index]) is pinned by
    // NativeAudioSelectionBoundary.test.ts — this venue cannot observe the
    // command channel (UIManager stub no-op, per the S-mobile-once-12 idiom).
    expect(mockPlayerStore.currentAudioTrackId).toBe('as-2');
    // An id that is NOT on the rail must be ignored, not persisted (rails and
    // player must not drift — the find() join returns before any write).
    (modal!.props.onSelect as (id: string) => void)('no-such-id');
    h.rerender();
    expect(mockPlayerStore.currentAudioTrackId).toBe('as-2');
    // And the native player receives NO audio PROP — the switch is a command,
    // never a prop-side fake. A phantom `audioTrackId`/`audioUrl` prop here
    // would mean the graduation was papered over on the wrong channel.
    const player = findPlayer(h.host.tree)!;
    const nativeAudioProp = Object.keys(player.props).find(
      (k) => /audio/i.test(k) && k !== 'autoPlay',
    );
    expect(nativeAudioProp).toBeUndefined();
    h.host.unmount();
  });

  // Rail precedence (named in PlayerScreen): the transcode synth rail OWNS the
  // subtitle list once the job started; a late playback-info response must not
  // roll it back to rows describing the container that failed to direct-play.
  it('a late playback-info does NOT roll back a started transcode subtitle rail; audio still feeds', async () => {
    let releasePlaybackInfo: (value: unknown) => void = () => {};
    mockMarkerManager.getPlaybackInfo.mockReturnValue(
      new Promise((resolve) => {
        releasePlaybackInfo = resolve;
      }),
    );
    // Transcode carries one signed VTT row so the synth rail is observable.
    mockTranscodeManager.prepare.mockReturnValue({
      promise: Promise.resolve({
        ...LADDER,
        subtitles: [{ language: 'en', url: 'https://cdn.example/sub_en.vtt?sig=x' }],
      }),
      cancel: jest.fn(),
    });
    const h = mount();
    h.render();
    await flush();
    h.rerender();
    // Direct play is up, playback-info still in flight; force the fallback.
    await triggerTranscode(h);
    // Now the late wire response lands.
    releasePlaybackInfo(GOLDEN_PLAYBACK_INFO);
    await flush();
    h.rerender();

    // Subtitle rail: still the single synth row (id tx-0), NOT the 2 wire rows.
    expect(mockPlayerStore.subtitleTracks).toHaveLength(1);
    expect((mockPlayerStore.subtitleTracks[0] as { id: string }).id).toBe('tx-0');
    // The synth URL is already ABSOLUTE — the boundary passes it through.
    openRail(h, 'Subtitles'); // S-ui-07: mount-gated — open before use.
    const modal = findRailModal(h.host.tree, SubtitleTrackList);
    (modal!.props.onSelect as (id: string | null) => void)('tx-0');
    h.rerender();
    expect(findPlayer(h.host.tree)!.props.subtitleUrl).toBe(
      'https://cdn.example/sub_en.vtt?sig=x',
    );
    // Audio rail: playback-info is its ONLY feeder — it arrives regardless.
    expect(mockPlayerStore.audioTracks).toEqual(GOLDEN_AUDIO_TRACKS);
    h.host.unmount();
  });
});

// ── S-monce-022: the stored default languages SEED the picks ────────────────
// Finding phlix-mobile-once-023: SettingsScreen persisted
// preferred_audio_language / preferred_subtitle_language (mirrored into
// useSettingsStore.defaultAudioLanguage / defaultSubtitleLanguage) and no
// playback code ever read them. These legs drive the REAL PlayerScreen
// wiring through the same fake transport as the S407 suite above — a
// language-matching payload in, the seeded pick out — and pin the fallback
// law: a preference matching nothing leaves today's Off/default untouched.
describe('PlayerScreen — S-mobile-once-22 track seeding from stored defaults', () => {
  async function bootWithPrefs(subtitlePref: string, audioPref: string) {
    mockSettings.defaultSubtitleLanguage = subtitlePref;
    mockSettings.defaultAudioLanguage = audioPref;
    mockMarkerManager.getPlaybackInfo.mockResolvedValue(GOLDEN_PLAYBACK_INFO);
    const h = mount();
    h.render();
    await flush();
    h.rerender();
    return h;
  }

  const openRail = (h: ReturnType<typeof mount>, label: string): void => {
    const button = findButton(h.host.tree, label);
    expect(button).not.toBeNull();
    (button!.props.onPress as () => void)();
    h.rerender();
  };

  // GOLDEN rails: subtitles 'eng' (ss-1) + 'spa' (ss-2); audio 'en' (as-1,
  // not default) + 'en' (as-2, server-promoted default). The picker codes
  // are 639-1, the rails are 639-2 — a seed that only compares raw strings
  // passes nothing here, which is the theater the finding indicts.
  it('a stored subtitle default matching a rail row seeds the pick — observable on the native subtitleUrl prop', async () => {
    const h = await bootWithPrefs('es', '');
    // spa row wins the alias fold (es → spa), and the observable arm is the
    // absolutized signed URL of THAT row.
    expect(mockPlayerStore.currentSubtitleTrackId).toBe('ss-2');
    expect(findPlayer(h.host.tree)!.props.subtitleUrl).toBe(
      `https://srv.test${GOLDEN_SUBTITLE_TRACKS[1].url}`,
    );
    h.host.unmount();
  });

  it('a stored audio default matching a rail row seeds the pick (replaces the server-default row)', async () => {
    const h = await bootWithPrefs('', 'en');
    // First match in wire order wins deterministically.
    expect(mockPlayerStore.currentAudioTrackId).toBe('as-1');
    h.host.unmount();
  });

  it('a preference matching NOTHING falls back exactly as before (Off / server default)', async () => {
    const h = await bootWithPrefs('zzz', 'qqq');
    expect(mockPlayerStore.currentSubtitleTrackId).toBeNull();
    expect(mockPlayerStore.currentAudioTrackId).toBeNull();
    expect(findPlayer(h.host.tree)!.props.subtitleUrl).toBe('');
    h.host.unmount();
  });

  it('a never-chosen preference (blank) seeds NOTHING — the pre-existing suites keep the old behavior', async () => {
    const h = await bootWithPrefs('', '');
    expect(mockPlayerStore.currentSubtitleTrackId).toBeNull();
    expect(mockPlayerStore.currentAudioTrackId).toBeNull();
    h.host.unmount();
  });

  it('a user pick after the seed is honored, not re-seeded over', async () => {
    const h = await bootWithPrefs('es', '');
    expect(mockPlayerStore.currentSubtitleTrackId).toBe('ss-2'); // seeded
    openRail(h, 'Subtitles');
    const modal = findRailModal(h.host.tree, SubtitleTrackList);
    (modal!.props.onSelect as (id: string | null) => void)('ss-1');
    h.rerender();
    expect(mockPlayerStore.currentSubtitleTrackId).toBe('ss-1');
    // And turning subtitles OFF mid-title stays OFF: the seed is a load-time
    // default, never a leash.
    (modal!.props.onSelect as (id: string | null) => void)(null);
    h.rerender();
    expect(mockPlayerStore.currentSubtitleTrackId).toBeNull();
    h.host.unmount();
  });

  it('the transcode synth rail seeds from the stored default too', async () => {
    mockSettings.defaultSubtitleLanguage = 'es';
    mockTranscodeManager.prepare.mockReturnValue({
      promise: Promise.resolve({
        ...LADDER,
        subtitles: [
          { language: 'en', url: 'https://cdn.example/sub_en.vtt?sig=x' },
          { language: 'spa', url: 'https://cdn.example/sub_es.vtt?sig=y' },
        ],
      }),
      cancel: jest.fn(),
    });
    const h = await bootWithPrefs('es', '');
    await triggerTranscode(h);
    // The synth rail replaced the wire rows; the seed follows it: tx-1 (spa).
    expect(mockPlayerStore.subtitleTracks).toHaveLength(2);
    expect(mockPlayerStore.currentSubtitleTrackId).toBe('tx-1');
    expect(findPlayer(h.host.tree)!.props.subtitleUrl).toBe(
      'https://cdn.example/sub_es.vtt?sig=y',
    );
    h.host.unmount();
  });
});

// ── W5: SyncPlay errors are USER-VISIBLE (code → catalog → Alert) ─────────
// Before this lane the onError handler was console.warn-only — the viewer saw
// nothing when the room failed. Doctrine: the stable wire CODE decides the
// sentence (syncplayErrors catalog), the server's English text is fallback,
// and the Alert is the repo's transient-feedback idiom (cf. the access /
// stream-limit arms in PlayerScreen). The harness's mocked service
// records every `on(event, handler)`, so we invoke the REAL registered
// handler and assert the REAL Alert the component fires.
describe('PlayerScreen — SyncPlay onError surfaces a user-visible Alert', () => {
  let alertSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    alertSpy.mockRestore();
    warnSpy.mockRestore();
  });

  function grabErrorHandler(): (code: string, message: string) => void {
    const svcOn = (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService.on as jest.Mock;
    const handler = svcOn.mock.calls
      .filter(([event]) => event === 'onError')
      .map(([, fn]) => fn)
      .pop() as (code: string, message: string) => void;
    expect(handler).toBeDefined();
    return handler;
  }

  it('renders the CATALOG sentence for a mapped code — catalog beats server text', async () => {
    await bootDirectPlay();
    grabErrorHandler()('NOT_HOST', 'Only the host can control playback');

    expect(alertSpy).toHaveBeenCalledWith('SyncPlay error', 'Only the watch group host can do that.');
    // Dev diagnostics stay (console.warn kept on purpose), user visibility is NEW.
    expect(warnSpy).toHaveBeenCalledWith('SyncPlay error [NOT_HOST]: Only the host can control playback');
  });

  it('renders PROTOCOL_VERSION_MISMATCH copy for the upgrade family', async () => {
    await bootDirectPlay();
    grabErrorHandler()('PROTOCOL_VERSION_MISMATCH', 'server protocol 2 > client 1');

    expect(alertSpy).toHaveBeenCalledWith(
      'SyncPlay error',
      'Please update the Phlix app — this server speaks a newer SyncPlay protocol.'
    );
  });

  it('degrades to the server message for an unknown code', async () => {
    await bootDirectPlay();
    grabErrorHandler()('FUTURE_SERVER_CODE', 'Brand new failure the app predates');

    expect(alertSpy).toHaveBeenCalledWith('SyncPlay error', 'Brand new failure the app predates');
  });

  it('degrades to the generic sentence when neither code nor message helps', async () => {
    await bootDirectPlay();
    grabErrorHandler()('UNKNOWN', 'Unknown error');

    // 'UNKNOWN' is the service sentinel: it behaves like an unmapped code and
    // shows the service's own last-resort text rather than rendering a key.
    expect(alertSpy).toHaveBeenCalledWith('SyncPlay error', 'Unknown error');
  });
});

// ---------------------------------------------------------------------------
// Audit H4 + M5 — identity and socket gating
// ---------------------------------------------------------------------------

describe('PlayerScreen — H4/M5 room-gated connect with authenticated identity', () => {
  // The REAL zustand store is used (only its client.ts deps are mocked), so
  // setState drives exactly what the effect reads via getState().
  const { useAuthStore } = require('../../stores/useAuthStore') as {
    useAuthStore: { setState: (s: object) => void; getState: () => { user: unknown } };
  };
  const svc = () =>
    (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService as { connect: jest.Mock };

  afterEach(() => {
    mockSyncplayStore.currentGroup = null;
    useAuthStore.setState({ user: null, isAuthenticated: false, error: null });
  });

  it('does NOT open the socket when no group is active (M5: mount ≠ join)', async () => {
    useAuthStore.setState({ user: { id: 'u-9', username: 'bob' }, isAuthenticated: true });
    mockSyncplayStore.currentGroup = null;

    await bootDirectPlay();

    expect(svc().connect).not.toHaveBeenCalled();
  });

  it('stays silent while signed out even if a stale group lingers (H4: no fabricated id)', async () => {
    useAuthStore.setState({ user: null, isAuthenticated: false });
    mockSyncplayStore.currentGroup = { id: 'sp_room9', name: 'Room', members: [], hostId: 'u-9' };

    await bootDirectPlay();

    expect(svc().connect).not.toHaveBeenCalled();
  });

  it('connects with the AUTHENTICATED USER ID — never a fabricated mobile_* (H4)', async () => {
    useAuthStore.setState({ user: { id: 'u-9', username: 'bob' }, isAuthenticated: true });
    mockSyncplayStore.currentGroup = { id: 'sp_room9', name: 'Room', members: [], hostId: 'u-9' };

    await bootDirectPlay();

    expect(svc().connect).toHaveBeenCalledTimes(1);
    const claimedIdentity = String(svc().connect.mock.calls[0][0]);
    expect(claimedIdentity).toBe('u-9'); // JWT subject, not itemId-derived
    expect(claimedIdentity).not.toMatch(/^mobile_/);
  });
});

// ── C17 (review mobile__gameux): playback lifecycle reaches the reporter ───
// The phone was a resume BLACK HOLE: PlayerScreen never told the server where
// playback stood, so Continue Watching / Watch History / Resume stayed blind
// to phone watching. The reporter owns the session/throttle/tick math (pinned
// in PlaybackProgressReporter.test.ts); THESE pins assert the screen actually
// calls it at the four lifecycle points: progress tick, play transition,
// pause transition, natural end — and flushes the final position on teardown.
// Breaking any one wiring (e.g. reverting the `ended` → complete call) reddens
// exactly one test here.
describe('PlayerScreen — C17 resume reporting wiring', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const firePlaybackEvent = (h: { host: HookHost }, nativeEvent: Record<string, unknown>) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({ nativeEvent });
  };
  const fireProgress = (h: { host: HookHost }, currentTime: number, duration: number) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime, duration },
    });
  };

  it('every native progress tick is fed to the reporter in PLAYER SECONDS', async () => {
    const h = await bootDirectPlay();
    fireProgress(h, 137, 600);

    expect(mockReporter.report).toHaveBeenCalledWith(
      { mediaItemId: 'm-1', positionSeconds: 137, durationSeconds: 600, paused: true },
    );
  });

  it('a native play transition forces a paused=false report', async () => {
    const h = await bootDirectPlay();
    firePlaybackEvent(h, { event: 'play', currentTime: 150, duration: 600 });

    expect(mockReporter.report).toHaveBeenCalledWith(
      { mediaItemId: 'm-1', positionSeconds: 150, durationSeconds: 600, paused: false },
      true,
    );
  });

  it('a native pause transition forces a paused=true report (the resume point)', async () => {
    const h = await bootDirectPlay();
    firePlaybackEvent(h, { event: 'pause', currentTime: 200, duration: 600 });

    expect(mockReporter.report).toHaveBeenCalledWith(
      { mediaItemId: 'm-1', positionSeconds: 200, durationSeconds: 600, paused: true },
      true,
    );
  });

  it('the natural end fires the COMPLETE signal (marks watched server-side)', async () => {
    const h = await bootDirectPlay();
    firePlaybackEvent(h, { event: 'ended', currentTime: 600, duration: 600 });

    expect(mockReporter.complete).toHaveBeenCalledTimes(1);
    expect(mockReporter.complete).toHaveBeenCalledWith('m-1');
  });

  it('unmounting mid-play flushes the LIVE position (no lost tail on quit)', async () => {
    const h = await bootDirectPlay();
    firePlaybackEvent(h, { event: 'play', currentTime: 100, duration: 600 });
    h.rerender(); // commit isPlaying → the live mirrors sync
    fireProgress(h, 245, 600);
    h.rerender();

    mockReporter.flush.mockClear();
    h.host.unmount();

    expect(mockReporter.flush).toHaveBeenCalledWith(
      { mediaItemId: 'm-1', positionSeconds: 245, durationSeconds: 600, paused: false },
    );
  });
});

// ── S-mnative-001 (finding mobile-native-001): the failed-load corrective edge ─
// The iOS player used to mint an optimistic 'play' inside the loadVideo
// autoplay arm, so a load that then FAILED left JS latched isPlaying=true —
// every progress tick kept force-free posting paused:false against a dead
// player and the server's resume row said "watching" forever. The cure (in
// PhlixPlayerView.swift, shape-pinned by
// src/__tests__/sMnative001PlayEdgeGrammar.gate.test.ts): 'play'/'pause'
// ride the timeControlStatus KVO handler, and the failed-status arm emits
// onError PLUS a corrective 'pause' frame. This harness drives exactly that
// native sequence — play edge, then a failed load (onError + corrective
// 'pause') — and pins the JS contract the corrective edge exists to serve:
// the screen flips isPlaying false, force-reports paused:true (the resume
// point), and NO later tick can post paused:false against the dead player.
// Breaking the corrective emission on the native side or the 'pause' handler
// wiring here reddens this suite.
describe('PlayerScreen — S-mnative-001 failed-load corrective edge', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const firePlaybackEvent = (h: { host: HookHost }, nativeEvent: Record<string, unknown>) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({ nativeEvent });
  };
  const fireError = (h: { host: HookHost }, error: string) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onError as (e: unknown) => void)({ nativeEvent: { error } });
  };
  const fireProgress = (h: { host: HookHost }, currentTime: number, duration: number) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime, duration },
    });
  };

  it('a failed load flips isPlaying and force-reports paused:true — later ticks never post paused:false', async () => {
    const h = await bootDirectPlay();

    // The honest KVO 'play' edge latches the playing state.
    firePlaybackEvent(h, { event: 'play', currentTime: 100, duration: 600 });
    h.rerender(); // commit → isPlaying mirrors + currentPositionRef syncs
    expect(mockPlayerStore.setIsPlaying).toHaveBeenLastCalledWith(true);
    fireProgress(h, 120, 600);
    expect(mockReporter.report).toHaveBeenLastCalledWith({
      mediaItemId: 'm-1',
      positionSeconds: 120,
      durationSeconds: 600,
      paused: false,
    });

    // The load dies: onError crosses, and the failed-status arm emits the
    // corrective 'pause' alongside it (the sequence the Swift handler now
    // produces).
    mockReporter.report.mockClear();
    fireError(h, 'The media could not be played');
    firePlaybackEvent(h, { event: 'pause', currentTime: 120, duration: 600 });
    h.rerender();

    // Corrective paused:true force-report (the resume point, immediate).
    expect(mockReporter.report).toHaveBeenCalledWith(
      {
        mediaItemId: 'm-1',
        positionSeconds: 120,
        durationSeconds: 600,
        paused: true,
      },
      true,
    );
    expect(mockPlayerStore.setIsPlaying).toHaveBeenLastCalledWith(false);

    // And the dead-player flood is what stays cured: any further tick (the
    // periodic observer can outlive the failure by one beat) reports
    // paused:true — never paused:false.
    mockReporter.report.mockClear();
    fireProgress(h, 121, 600);
    h.rerender();
    expect(mockReporter.report).toHaveBeenLastCalledWith({
      mediaItemId: 'm-1',
      positionSeconds: 121,
      durationSeconds: 600,
      paused: true,
    });
  });
});

// ── M-MOBILE-13: the seek choke point is syncplay-aware ───────────────────
// handleSeek is THE seam every seek surface (scrub-bar commit, ±15 buttons,
// SkipButton jumps) shares. Group law: the wire makes seeking a HOST-ONLY
// command (phlix-syncplay SPEC.md §9 item 2 — the server authorizes it by the
// connection's host identity), and a member-local seek desyncs from the group
// clock. So: host broadcasts `syncplay_playback_seek` in WIRE MS (S293), the
// member's seek is refused outright (and the bar renders non-capturing via
// canSeek), and the ungrouped path stays local-only with zero wire traffic.
describe('PlayerScreen — M-MOBILE-13 syncplay-aware seek routing', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockSyncplayStore.currentGroup = null;
    mockSyncplayStore.isHost = false;
  });

  async function bootGroupedAt42_5s(group: { isHost: boolean; grouped: boolean }) {
    if (group.grouped) {
      mockSyncplayStore.currentGroup = {
        id: 'sp_room13',
        name: 'Room',
        members: [],
        hostId: 'u-13',
      };
      mockSyncplayStore.isHost = group.isHost;
    }
    const h = await bootDirectPlay();
    (findPlayer(h.host.tree)!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 42.5, duration: 600 },
    });
    h.rerender();
    return h;
  }

  const seekTo = (h: Awaited<ReturnType<typeof bootGroupedAt42_5s>>, seconds: number) => {
    (findSeekBar(h.trees())!.props.onSeek as (p: number) => void)(seconds);
    h.rerender();
  };

  it('grouped HOST: one drag-commit broadcasts the seek in WIRE MS, exact', async () => {
    const h = await bootGroupedAt42_5s({ grouped: true, isHost: true });
    // The host's bar is interactive.
    expect(findSeekBar(h.trees())!.props.canSeek).toBe(true);

    seekTo(h, 480);

    // EXACTLY one group command: from 42.5 s → 42_500 ms, to 480 s → 480_000 ms
    // (identity would carry 42.5/480 — 1000×-sensitive fixtures per S293 law).
    expect(mockSyncPlaySvc().sendSeek).toHaveBeenCalledTimes(1);
    expect(mockSyncPlaySvc().sendSeek).toHaveBeenCalledWith(42_500, 480_000);
    // The internal clock (and the native seekTo feed) stays SECONDS.
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(480);
  });

  it('grouped MEMBER: bar is non-capturing AND the seek is refused (no desync)', async () => {
    const h = await bootGroupedAt42_5s({ grouped: true, isHost: false });
    expect(findSeekBar(h.trees())!.props.canSeek).toBe(false);

    // Even a seek driven straight into the choke point (the ±15/skip surfaces
    // share it, so the refusal must live HERE, not only in the bar's gating):
    seekTo(h, 480);

    expect(mockSyncPlaySvc().sendSeek).not.toHaveBeenCalled();
    // The member stays on the HOST timeline — no local seek landed.
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(42.5);
  });

  it('UNGROUPED: seek stays local — zero wire traffic, clock moves', async () => {
    const h = await bootGroupedAt42_5s({ grouped: false, isHost: false });
    expect(findSeekBar(h.trees())!.props.canSeek).toBe(true);

    seekTo(h, 480);

    expect(mockSyncPlaySvc().sendSeek).not.toHaveBeenCalled();
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(480);
  });

  // MOB-15: member pause/play is local-only; the control says so.
  const findMemberPauseHint = (tree: unknown) =>
    findEl(tree, (el) => el.props.testID === 'memberPauseHint');

  it('grouped MEMBER: pressing play/pause shows the host-controlled hint, no wire traffic', async () => {
    const h = await bootGroupedAt42_5s({ grouped: true, isHost: false });
    expect(findMemberPauseHint(h.host.tree)).toBeNull();

    pressPlayPause(h.host.tree);
    h.rerender();

    expect(findMemberPauseHint(h.host.tree)).not.toBeNull();
    expect(mockSyncPlaySvc().sendPause).not.toHaveBeenCalled();
    expect(mockSyncPlaySvc().sendPlay).not.toHaveBeenCalled();
    mountedHost?.unmount();
    mountedHost = null;
  });

  it('grouped HOST and UNGROUPED viewers never see the member pause hint', async () => {
    for (const g of [
      { grouped: true, isHost: true },
      { grouped: false, isHost: false },
    ]) {
      const h = await bootGroupedAt42_5s(g);
      pressPlayPause(h.host.tree);
      h.rerender();
      expect(findMemberPauseHint(h.host.tree)).toBeNull();
      mountedHost?.unmount();
      mountedHost = null;
    }
  });
});

// ── M-MOBILE-14 (review mobile__gameux): the top bar survives 320–390pt ───
// The bar packs ✕ + up to six right-cluster targets; at 320pt the row's
// structural minimum (≈312pt, computed below IGNORING all glyph widths) blew
// past the ≈224pt cluster budget, and RN's flexShrink:0 default +
// `justifyContent: 'flex-end'` packed the overflow off the LEFT edge — the ✕
// (the exit affordance) clipped, worst during a SyncPlay group. The cure is
// the degradation law in `styles.topBar*` (flexWrap + shrinkable cluster box
// + non-shrinking targets), NOT a ScrollView (the M-MOBILE-13 responder
// SeekBar owns touch in this overlay — see src/components/player/SeekBar.tsx
// header @2666d4f).
//
// There is NO renderer in this repo's test deps, so the fit proof is a
// STATIC LAYOUT MEASUREMENT: widths, paddings and gaps are read from the very
// StyleSheet objects the mounted tree references (jest resolves
// StyleSheet.create to plain objects) and summed against the device budget.
// Reverting any law line turns the corresponding assertion red (the parent
// shipped none of it) — mutation-proven, see fixlog.
describe('PlayerScreen — M-MOBILE-14 narrow-screen top bar law', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockSyncplayStore.currentGroup = null;
    mockSyncplayStore.isHost = false;
  });

  /** StyleSheet props arrive as object | array | falsy — fold to one record. */
  const flat = (style: unknown): Record<string, unknown> => {
    if (!style) return {};
    if (Array.isArray(style)) {
      return style.reduce<Record<string, unknown>>(
        (acc, s) => Object.assign(acc, flat(s)),
        {},
      );
    }
    return style as Record<string, unknown>;
  };

  /** Ancestor chain (root → match) for the first node satisfying pred. */
  function findPath(node: unknown, pred: (el: El) => boolean, trail: El[] = []): El[] | null {
    if (Array.isArray(node)) {
      for (const child of node) {
        const r = findPath(child, pred, trail);
        if (r) return r;
      }
      return null;
    }
    if (isEl(node)) {
      const next = [...trail, node];
      if (pred(node)) return next;
      return findPath(node.props.children, pred, next);
    }
    return null;
  }

  /** The ✕ Text is bar-local identity: climb from it to (closeButton, topBar). */
  function barParts(tree: unknown): { close: El; topBar: El; cluster: El } {
    const path = findPath(tree, (el) => el.props.children === '✕');
    expect(path).not.toBeNull();
    const close = path![path!.length - 2];
    const topBar = path![path!.length - 3];
    const cluster = (Array.isArray(topBar.props.children) ? topBar.props.children : [])
      .filter(isEl)
      .find((c) => c !== close);
    expect(cluster).toBeDefined();
    return { close, topBar, cluster: cluster as El };
  }

  // Max crowded ONLINE state: ladder (quality pill) + SPEED pill
  // (S-mobile-once-12) + ASPECT pill (S-mobile-once-55) + subtitle rail (CC) +
  // audio rail (🎧) + running sleep timer (countdown badge) + cast glyph +
  // PiP = EIGHT simultaneous inline children in a grouped boot (the in-group
  // SyncPlay pill rides its always-on layer since MW-117, not this row).
  // The offline badge is EXCLUSIVE with the ladder by load path (a local
  // file never transcodes). S-mobile-once-16 joined the cluster (renders
  // whenever itemId is set — this fixture carries 'm-1'): UNGROUPED, the 👥
  // entry replaces the pill's old seat, so nine-simultaneous inline is now
  // REACHABLE (quality + speed + aspect + CC + audio + 👥 + sleep + PiP +
  // cast) — the grouped boot this harness drives is the worst INLINE set it
  // enumerates.
  async function bootMaxCrowding() {
    mockMarkerManager.getPlaybackInfo.mockResolvedValue(GOLDEN_PLAYBACK_INFO);
    mockSyncplayStore.currentGroup = {
      id: 'sp_bar14',
      name: 'The Very Long Room Name Of Endless Wonder',
      members: [],
      hostId: 'u-bar14',
    };
    mockSyncplayStore.isHost = false;
    const h = mount();
    h.render();
    await flush();
    h.rerender();
    // Ladder WITH one subtitle row so the transcode rail keeps CC alive.
    mockTranscodeManager.prepare.mockReturnValue({
      promise: Promise.resolve({
        ...LADDER,
        subtitles: [{ language: 'en', url: 'https://cdn.example/sub_en.vtt?sig=x' }],
      }),
      cancel: jest.fn(),
    });
    (findPlayer(h.host.tree)!.props.onError as (e: unknown) => void)({
      nativeEvent: { error: 'boom' },
    });
    await flush();
    h.rerender();
    // Start the sleep timer so the countdown badge replaces the 🌙 button.
    // S-ui-07: the sheet is mount-gated — open it, then select.
    const sleepButton = findButton(h.host.tree, 'Sleep timer');
    expect(sleepButton).not.toBeNull();
    (sleepButton!.props.onPress as () => void)();
    h.rerender();
    const menu = findEl(h.host.tree, (el) => el.type === SleepTimerMenu);
    (menu!.props.onSelect as (m: number) => void)(15);
    h.rerender();
    return h;
  }

  it('the cluster box wraps and shrinks; the row packs right and top-aligns', async () => {
    const h = await bootMaxCrowding();
    const { topBar, cluster } = barParts(h.host.tree);

    const bar = flat(topBar.props.style);
    expect(bar.flexDirection).toBe('row');
    expect(bar.justifyContent).toBe('flex-end');
    expect(bar.alignItems).toBe('flex-start'); // ✕ top-aligns the first wrap row
    expect(bar.paddingHorizontal).toBe(20);
    expect(bar.gap).toBe(12);

    const right = flat(cluster.props.style);
    expect(right.flexDirection).toBe('row');
    expect(right.flexWrap).toBe('wrap');
    expect(right.flexShrink).toBe(1); // THE hinge: shrinkable box lets wrap fire
    expect(right.justifyContent).toBe('flex-end');
    expect(right.gap).toBe(8);
  });

  // MW-117 (review mobile__gameux #2) rotated this pin: the in-group pill
  // LEFT the cluster — it now rides an always-on layer (the chrome fade used
  // to erase it, which was the finding). The crowded group row kept its
  // five INLINE targets then; S-mobile-once-16 adds the cast glyph (renders
  // whenever itemId is set — this fixture supplies 'm-1'); S-mobile-once-12
  // adds the SPEED pill (unconditional once the native rate arm exists);
  // S-mobile-once-55 adds the ASPECT pill (unconditional — the selector is
  // session-state, its native arm graduates at 55b), so the crowded group
  // row carries EIGHT inline members at tip. The pill's
  // pressable footprint stays asserted at its new home; nothing about the
  // non-shrink law or the press-handler law changed.
  it('the crowded cluster renders eight inline targets (pill on its layer, MW-117; cast joins S-mobile-once-16; speed joins S-mobile-once-12; aspect joins S-mobile-once-55), each pressable 44pt+', async () => {
    const h = await bootMaxCrowding();
    const { close, cluster } = barParts(h.host.tree);

    // All eight inline members present (accessibility labels for the inline
    // JSX controls; component-reference identity for the row-mounted ones).
    const kids = (Array.isArray(cluster.props.children) ? cluster.props.children : [])
      .filter(isEl);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Video quality')).toBe(true);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Playback speed')).toBe(true);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Aspect ratio')).toBe(true);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Subtitles')).toBe(true);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Audio tracks')).toBe(true);
    expect(kids.some((k) => k.type === SleepTimerDisplay)).toBe(true);
    expect(kids.some((k) => k.props.accessibilityLabel === 'Picture in picture')).toBe(true);
    // S-mobile-once-16: the cast entry is a cluster member. The row holds the
    // CastButton ELEMENT (its 'Cast' accessibilityLabel lives inside the
    // component — pinned mutation-toothed in
    // src/components/cast/__tests__/castButtonLauncher.test.ts), and the
    // length equality locks the full enumeration so a future row change can
    // not silently skip this census again.
    expect(kids.some((k) => k.type === CastButton)).toBe(true);
    expect(kids.length).toBe(8);
    // The pill is NOT in the row any more — and the entry glyph must not
    // appear while in a room either (exactly one SyncPlay surface per state).
    expect(kids.some((k) => k.type === SyncPlayOverlay)).toBe(false);
    expect(kids.some((k) => k.props.accessibilityLabel === 'SyncPlay')).toBe(false);

    // …it lives on the always-on layer, rendered, pressable, and its own
    // stylesheet carries the 80pt minWidth the M-MOBILE-14 note credits it —
    // read at the component boundary (the element tree holds the FC CALL,
    // not its return; same idiom as the never-squishes pin below).
    const layer = findEl(h.host.tree, (el) => el.props.testID === 'syncPlayPillLayer');
    expect(layer).toBeDefined();
    const pill = findEl(layer!.props.children, (el) => el.type === SyncPlayOverlay);
    expect(pill).toBeDefined();
    expect(typeof (pill!.props.onPress as unknown)).toBe('function');
    const pillStyle = flat((SyncPlayOverlay as unknown as (p: { onPress: () => void }) => { props: { style: unknown } })({ onPress: () => undefined }).props.style);
    expect(pillStyle.minWidth).toBe(80);
    expect(pillStyle.flexShrink).toBe(0);

    // Non-shrink law on the ✕ and every INLINE-styled target (the two pill
    // components enforce theirs in their own style sheets — asserted below).
    expect(flat(close.props.style).flexShrink).toBe(0);
    for (const k of kids) {
      if (k.type === SyncPlayOverlay || k.type === SleepTimerDisplay) continue;
      expect(flat(k.props.style).flexShrink).toBe(0);
    }

    // Hittable: every rendered target carries a real press handler.
    for (const k of kids) {
      expect(typeof k.props.onPress).toBe('function');
    }
    expect(typeof close.props.onPress).toBe('function');
  });

  it('static 320pt measurement: overflow premise is real, the wrap law resolves it', async () => {
    const h = await bootMaxCrowding();
    const { topBar, cluster } = barParts(h.host.tree);
    const bar = flat(topBar.props.style);
    const right = flat(cluster.props.style);
    const kids = (Array.isArray(cluster.props.children) ? cluster.props.children : [])
      .filter(isEl);

    // Device budgets (logical pt; topBar spans the full width edge-to-edge
    // inside the absolute overlay, safe-area insets only cost vertical space).
    const NARROWEST = 320; // iPhone SE (1st gen) class
    const mainstreamMax = 390; // iPhone 14/15, Pixel 7 class
    const structural = (bar.paddingHorizontal as number) * 2 + 44 /* ✕ */ + (bar.gap as number);

    // ZERO-Glyph structural minimum of one row (TEXT WIDTHS DELIBERATELY
    // EXCLUDED — the premise must not depend on font metrics):
    // 7 inline 44 circles + overlay minWidth + sleep badge paddingH only.
    const oneRowMin =
      kids.length * (right.gap as number) - (right.gap as number) +
      44 * 7 + // CC, audio, PiP, quality (minWidth 44), speed (S-mobile-once-12), cast (S-mobile-once-16), aspect (S-mobile-once-55)
      80 + // SyncPlayOverlay minWidth
      10 * 2; // SleepTimerDisplay paddingHorizontal, no text
    const clusterBudgetAt = (w: number) => w - structural;

    // PREMISE (the bug, style-mathematically): one row exceeds the cluster
    // budget even at 390pt…
    expect(oneRowMin).toBeGreaterThan(clusterBudgetAt(mainstreamMax));
    expect(oneRowMin).toBeGreaterThan(clusterBudgetAt(NARROWEST));
    // …and on the parent the cluster could neither shrink nor wrap (both law
    // lines below were absent → RN default flexShrink 0 + flexWrap nowrap →
    // the overflow packed off the left edge and clipped the ✕).
    expect(right.flexWrap).toBe('wrap');
    expect(right.flexShrink).toBe(1);
    // RESOLUTION: with wrapping, clipping is impossible iff every single
    // target fits the narrowest cluster line by itself.
    for (const w of [NARROWEST, mainstreamMax]) {
      expect(44).toBeLessThanOrEqual(clusterBudgetAt(w));
      expect(80).toBeLessThanOrEqual(clusterBudgetAt(w));
    }
  });

  it('bar presses drive their real affordances (CC picker, quality menu)', async () => {
    const h = await bootMaxCrowding();
    const { cluster } = barParts(h.host.tree);
    const kids = (Array.isArray(cluster.props.children) ? cluster.props.children : [])
      .filter(isEl);

    const cc = kids.find((k) => k.props.accessibilityLabel === 'Subtitles')!;
    (cc.props.onPress as () => void)();
    h.rerender();
    expect(findRailModal(h.host.tree, SubtitleTrackList)!.props.visible).toBe(true);

    const quality = kids.find((k) => k.props.accessibilityLabel === 'Video quality')!;
    (quality.props.onPress as () => void)();
    h.rerender();
    expect(findQualityMenu(h.host.tree)!.props.visible).toBe(true);
  });

  // S-mobile-once-16 review fix: the row's cast entry is GATED on itemId
  // (the Cast handoff is item-level). The crowded-cluster census above
  // proves the ON arm (route fixture carries 'm-1'); this pins the OFF arm.
  it('cast entry renders only when the route carries an itemId', async () => {
    const withItem = await bootDirectPlay();
    expect(findEl(withItem.host.tree, (el) => el.type === CastButton)).not.toBeNull();

    const saved = mockReporterRouteParams.itemId;
    delete mockReporterRouteParams.itemId;
    try {
      const h = await bootDirectPlay();
      expect(findEl(h.host.tree, (el) => el.type === CastButton)).toBeNull();
    } finally {
      mockReporterRouteParams.itemId = saved;
    }
  });

  it('SyncPlayOverlay: long room name truncates under its cap, full title stays announced, pill never squishes', () => {
    const LONG = 'The Very Long Room Name Of Endless Wonder — Season 4 Finale Watch Party';
    // The component reads the mocked store at CALL time (plain FC — no
    // renderer needed): set the group, then invoke.
    mockSyncplayStore.currentGroup = { id: 'sp_ov', name: LONG, members: [], hostId: 'u' };
    const tree = (SyncPlayOverlay as unknown as (p: { onPress: () => void }) => unknown)({
      onPress: () => undefined,
    });

    const path = findPath(tree, (el) => el.props.children === LONG);
    expect(path).not.toBeNull();
    const name = path![path!.length - 1];
    expect(name.props.numberOfLines).toBe(1); // truncates instead of pushing
    expect(name.props.accessibilityLabel).toBe(LONG); // FULL title still announced
    const nameStyle = flat(name.props.style);
    expect(typeof nameStyle.maxWidth).toBe('number'); // bounded growth
    expect(nameStyle.maxWidth as number).toBeLessThanOrEqual(100);

    // Container: non-shrink + a bounded min so the fit math above stays honest.
    const container = path![0];
    const containerStyle = flat(container.props.style);
    expect(containerStyle.flexShrink).toBe(0);
    expect(containerStyle.minWidth).toBe(80);
  });

  it('ungrouped 👥 button carries its accessibility label and a press handler', async () => {
    const h = await bootDirectPlay();
    const groupButton = findButton(h.host.tree, 'SyncPlay');
    expect(groupButton).not.toBeNull();
    expect(typeof groupButton!.props.onPress).toBe('function');
    expect(flat(groupButton!.props.style).flexShrink).toBe(0);
  });

  // S-mui-026 (finding mobile-ui-034): the skip cluster parked at the FIXED
  // `insets.top + 60` — a one-row bar assumption the M-MOBILE-14 wrap law
  // breaks: once the right cluster wraps, the bar grows downward and the pills
  // land ON the chrome. The bar now reports its height via onLayout and the
  // cluster rides measured-bottom + 8. Insets are zero in this harness
  // (jest.setup.js), so the numbers below are the pure geometry.
  it('S-mui-026: skip offset rides the MEASURED top bar — a two-row wrap pushes it clear, a one-row bar reproduces the old 60', async () => {
    const h = await bootDirectPlay();
    const skipTop = (): number =>
      flat(findEl(h.host.tree, (el) => el.props.testID === 'skipButtonsLayer')!.props.style)
        .top as number;

    // Pre-layout fallback: single-row geometry stands (0 + 60).
    expect(skipTop()).toBe(60);

    // Feed a TWO-ROW WRAP measurement: crown 8 + 44 + 44 = 96 (the bar's
    // onLayout height already carries its own paddingTop, and insets are 0).
    const bar = findEl(h.host.tree, (el) => el.props.testID === 'playerTopBar');
    expect(bar).not.toBeNull();
    const layout = (height: number) => {
      (bar!.props.onLayout as (e: unknown) => void)({
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
      });
      h.rerender();
    };
    layout(96);

    // NON-OVERLAP: the cluster starts BELOW the measured bar bottom (96 + 8
    // gap = 104). The old fixed 60 sat under 96 — the pills on the chrome.
    expect(skipTop()).toBe(104);
    expect(skipTop()).toBeGreaterThan(96);

    // The offset follows the bar back UP too: rotate to a landscape one-row
    // bar (crown 8 + 44 = 52) and the geometry equals the old assumption
    // (52 + 8 = 60) — single-row renders are pixel-identical to before.
    layout(52);
    expect(skipTop()).toBe(60);
  });
});

// ── S-monce-047 (finding mobile-once-064): the cast handoff is device-
// decodability aware ───────────────────────────────────────────────────────
// `playbackManager.getStreamUrl` mints the raw signed DIRECT-PLAY URL and is
// not device-aware: on a transcode-fallback title (exotic codec) the phone
// itself already refused those bytes, and a TV is no more capable. So while
// the phone plays a server-transcoded HLS ladder, the row's cast entry hands
// the Cast screen the phone's ACTIVE rendition URL (master under Auto, the
// pinned rung's own playlist on a pin) and never consults the direct-play
// mint; every other state (direct play, nothing loaded) keeps the press-time
// mint unchanged. Each case reddens on exactly one broken arm.
describe('PlayerScreen — S-monce-047 cast hands the device a decodable source', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const castEntry = (tree: unknown): El => {
    const el = findEl(tree, (n) => n.type === CastButton);
    expect(el).not.toBeNull();
    return el!;
  };

  it('transcode fallback active: press casts the master ladder URL; the direct-play mint is never consulted', async () => {
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    // The load path already minted once; only the PRESS arm is under test.
    mockPlaybackManager.getStreamUrl.mockClear();
    // Fresh mint would hand the device the very bytes the phone refused.
    mockPlaybackManager.getStreamUrl.mockResolvedValue('https://cdn/raw-direct.mp4');

    (castEntry(h.host.tree).props.onPress as () => void)();
    await flush();

    expect(mockPlaybackManager.getStreamUrl).not.toHaveBeenCalled();
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'Cast',
      expect.objectContaining({ streamUrl: 'https://cdn/master.m3u8' }),
    );
  });

  it('pinned rung active: press casts the PINNED rendition URL (the phone\'s active source)', async () => {
    mockSettings.defaultQuality = '720p';
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    mockPlaybackManager.getStreamUrl.mockClear();
    mockPlaybackManager.getStreamUrl.mockResolvedValue('https://cdn/raw-direct.mp4');

    (castEntry(h.host.tree).props.onPress as () => void)();
    await flush();

    expect(mockPlaybackManager.getStreamUrl).not.toHaveBeenCalled();
    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'Cast',
      expect.objectContaining({ streamUrl: 'https://cdn/media_v720.m3u8' }),
    );
  });

  it('direct play unchanged: press mints a FRESH signed URL at press time (stale-URL law)', async () => {
    const h = await bootDirectPlay();
    mockPlaybackManager.getStreamUrl.mockClear();
    mockPlaybackManager.getStreamUrl.mockResolvedValue('https://cdn/fresh-mint.mp4');

    (castEntry(h.host.tree).props.onPress as () => void)();
    await flush();

    expect(mockPlaybackManager.getStreamUrl).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'Cast',
      expect.objectContaining({ streamUrl: 'https://cdn/fresh-mint.mp4' }),
    );
  });
});

// ── M-MOBILE-15 (review mobile__gameux): the "Auto-play next episode"
// toggle is wired ──────────────────────────────────────────────────────────
// Pre-fix the toggle persisted from Settings and NO component read it — the
// native player stopped at every episode end no matter what it said (settings
// theater). PlayerScreen's 'ended' arm now resolves the positional next
// episode through utils/autoplayNextEpisode over the EXISTING wire contract
// and replace()s into it. Every describe-level case below reddens on exactly
// one broken guard: toggle honored, wire untouched when OFF, non-episodic
// items keep the stop, failed loads never retry-storm, one attempt per item,
// SyncPlay groups and live streams are excluded. The global beforeEach pins
// the toggle OFF, so all sibling suites keep asserting the unchanged
// stop-behavior (this is itself the cure-proof: flipping the default here
// would leak autoplay into them and redden C17's complete-count tests).
describe('PlayerScreen — M-MOBILE-15 autoplay-next wiring', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    delete mockReporterRouteParams.streamUrl;
  });

  const fireEnded = (h: { host: HookHost }) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({
      nativeEvent: { event: 'ended', currentTime: 600, duration: 600 },
    });
  };

  // Minimal episode world: m-1 = S1E1 of season s-1, sibling m-2 = S1E2.
  const EPISODE_M1 = { id: 'm-1', name: 'Pilot', type: 'episode', parent_id: 's-1', season_number: 1, episode_number: 1 };
  const SEASON_S1 = { id: 's-1', name: 'Season 1', type: 'season', parent_id: 'tv-1', season_number: 1 };
  const wireItem = (item: Record<string, unknown> | null) => ({
    getMediaItem: async (id: string) => {
      if (id === 'm-1') return item ?? null;
      if (id === 's-1') return SEASON_S1;
      throw new Error(`unexpected detail read ${id}`);
    },
    browseMedia: async ({ parentId }: { parentId: string }) => {
      if (parentId === 's-1') {
        return { items: [EPISODE_M1, { id: 'm-2', name: 'Second', type: 'episode', parent_id: 's-1', season_number: 1, episode_number: 2 }] };
      }
      throw new Error(`unexpected browse ${parentId}`);
    },
  });
  const installWire = (impls: { getMediaItem: (id: string) => Promise<unknown>; browseMedia: (p: { parentId: string }) => Promise<unknown> }) => {
    mockLibrary.getMediaItem.mockImplementation(impls.getMediaItem);
    mockLibrary.browseMedia.mockImplementation(impls.browseMedia);
  };

  it('toggle ON + episode with a sibling → countdown sheet, then replace() into the next id', async () => {
    mockSettings.autoPlayNextEpisode = true;
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    // S-monce-045: the replace is no longer silent — a resolved advance
    // OPENS the sheet and NOTHING navigates until it confirms.
    h.rerender();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    const sheet = findSheet(h.host.tree);
    expect(sheet).not.toBeNull();
    // The walk hands back an id only — reading the next row's NAME would be a
    // new wire read at episode end, so the sheet degrades to its untitled form.
    expect(sheet!.props.nextTitle).toBeNull();
    confirmCountdown(h);
    expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', { itemId: 'm-2', startPosition: 0 });
    // The COMPLETE signal still lands — autoplay does not swallow the finish.
    expect(mockReporter.complete).toHaveBeenCalledWith('m-1');
  });

  it('S-monce-045: cancel keeps the stop-behavior — no replace, no re-nag', async () => {
    mockSettings.autoPlayNextEpisode = true;
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    h.rerender();
    expect(findSheet(h.host.tree)).not.toBeNull();
    cancelCountdown(h);
    expect(findSheet(h.host.tree)).toBeNull();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    // The one-shot is SPENT by the resolve, not by the confirm: a second
    // 'ended' must not reopen the sheet (cancel is final for this item).
    fireEnded(h);
    await flush();
    h.rerender();
    expect(findSheet(h.host.tree)).toBeNull();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('toggle OFF (default) → the wire is never even asked; stop-behavior holds', async () => {
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    // M-MOBILE-44 added a boot-time title read (getMediaItem(itemId)) to the
    // screen's lifecycle; the autoplay-arm law below is about the ENDED arm,
    // so clear the boot read before counting. (Live-title discipline is a
    // separate assertion; see the E8 case, which never clears because the
    // boot read is gated OFF for streams.)
    mockLibrary.getMediaItem.mockClear();
    fireEnded(h);
    await flush();
    expect(mockLibrary.getMediaItem).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    // S-monce-045: a refused advance never shows the sheet.
    h.rerender();
    expect(findSheet(h.host.tree)).toBeNull();
    expect(mockReporter.complete).toHaveBeenCalledWith('m-1');
  });

  it('toggle ON + non-episodic item → null resolution, no sheet, no replace, no browse', async () => {
    mockSettings.autoPlayNextEpisode = true;
    const movie = { id: 'm-1', name: 'A Film', type: 'movie' };
    mockLibrary.getMediaItem.mockImplementation(async () => movie);
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockLibrary.browseMedia).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    // null resolution = the old stop: the countdown never opens.
    h.rerender();
    expect(findSheet(h.host.tree)).toBeNull();
  });

  it('next-load failure → silent stop, exactly ONE wire attempt across two ended events', async () => {
    mockSettings.autoPlayNextEpisode = true;
    mockLibrary.getMediaItem.mockRejectedValue(new Error('500 from the wire'));
    const h = await bootDirectPlay();
    mockLibrary.getMediaItem.mockClear(); // boot title read (rejected, swallowed) is not an autoplay attempt
    fireEnded(h);
    await flush();
    fireEnded(h); // a second 'ended' for the same item must NOT retry-storm
    await flush();
    expect(mockLibrary.getMediaItem).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('a successful resolve is still ONE attempt per item (double ended → single sheet, single replace)', async () => {
    mockSettings.autoPlayNextEpisode = true;
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    mockLibrary.getMediaItem.mockClear(); // see boot-read note above
    fireEnded(h);
    await flush();
    fireEnded(h);
    await flush();
    // S-monce-045: the one-shot spends at RESOLVE time, so the second 'ended'
    // cannot open a second sheet — and the one that is open replaces once.
    confirmCountdown(h);
    expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
    expect(mockLibrary.getMediaItem).toHaveBeenCalledTimes(2); // m-1 + s-1, once
  });

  it('season finale → crosses into the FIRST episode of the next numbered season, skipping Specials', async () => {
    mockSettings.autoPlayNextEpisode = true;
    // m-1 is the ONLY episode of season 1 → exhausted listing.
    mockLibrary.getMediaItem.mockImplementation(async (id: string) => {
      if (id === 'm-1') return EPISODE_M1;
      if (id === 's-1') return SEASON_S1;
      if (id === 's-2') return { id: 's-2', name: 'Season 2', type: 'season', parent_id: 'tv-1', season_number: 2 };
      throw new Error(`unexpected detail read ${id}`);
    });
    mockLibrary.browseMedia.mockImplementation(async ({ parentId }: { parentId: string }) => {
      if (parentId === 's-1') return { items: [EPISODE_M1], total: 1 };
      if (parentId === 'tv-1') {
        return {
          items: [
            SEASON_S1,
            { id: 'sp-0', name: 'Specials', type: 'season', parent_id: 'tv-1', season_number: 0 },
            { id: 's-2', name: 'Season 2', type: 'season', parent_id: 'tv-1', season_number: 2 },
          ],
          total: 3,
        };
      }
      if (parentId === 's-2') return { items: [{ id: 'n-1', name: 'S2E1', type: 'episode', parent_id: 's-2', season_number: 2, episode_number: 1 }] };
      throw new Error(`unexpected browse ${parentId}`);
    });
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    // S-monce-045: the finale-cross resolves → sheet → confirm → replace.
    confirmCountdown(h);
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', { itemId: 'n-1', startPosition: 0 });
  });

  it('SyncPlay grouped → suppressed entirely (the group owns media selection)', async () => {
    mockSettings.autoPlayNextEpisode = true;
    mockSyncplayStore.currentGroup = { id: 'g-1', name: 'watch party' };
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    mockLibrary.getMediaItem.mockClear(); // boot title read is not a group-aware autoplay read
    fireEnded(h);
    await flush();
    expect(mockLibrary.getMediaItem).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    mockSyncplayStore.currentGroup = null;
  });

  it('live stream (E8 direct-URL params) → no autoplay, no COMPLETE, no wire reads', async () => {
    mockSettings.autoPlayNextEpisode = true;
    mockReporterRouteParams.streamUrl = 'https://live.example/cam.m3u8';
    installWire(wireItem(EPISODE_M1) as never);
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockLibrary.getMediaItem).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    expect(mockReporter.complete).not.toHaveBeenCalled();
  });
});

// ── S-mobile-once-07 (finding mobile-once-005): continuous album play ─────
// The music queue store owns the 'ended' advance for a QUEUED track, ahead of
// the episode toggle (the tap that built the queue is explicit intent). A
// track with NO queue behind it continues through its album via the sibling-
// track walk on the /music rail. Every other type keeps the M-MOBILE-15
// episode law byte-for-byte. These cases pin the SEAM (the store's own cursor
// laws live in useQueueStore.test.ts; the walk's ordering in
// albumTrackWalk.test.ts).
describe('PlayerScreen — S-mobile-once-07 music-queue advance', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    delete mockReporterRouteParams.streamUrl;
  });

  const fireEnded = (h: { host: HookHost }) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({
      nativeEvent: { event: 'ended', currentTime: 600, duration: 600 },
    });
  };

  // A boot read that types the item (the seam picks the resolver off it).
  const bootAsType = (type: string) => {
    mockLibrary.getMediaItem.mockImplementation(async () => ({
      id: 'm-1',
      name: 'T',
      type,
    }));
  };

  it('queue owns the item → sheet announces the peeked row, confirm replaces, WITHOUT the episode toggle', async () => {
    // The toggle stays OFF (the beforeEach default): queue-first is the whole
    // point — a queued album plays through regardless of the VOD setting.
    mockQueueStore.ownsItem = jest.fn((id: string) => id === 'm-1');
    mockQueueStore.peekNextAtEnd = jest.fn(() => ({ id: 'm-2', name: 'Second' }));
    mockQueueStore.advanceAtEnd = jest.fn(() => ({ id: 'm-2', name: 'Second' }));
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    // S-monce-045: the ENDED read is the pure PEEK — the cursor is untouched
    // until the countdown confirms, so a cancel leaves the queue in place.
    expect(mockQueueStore.advanceAtEnd).not.toHaveBeenCalled();
    h.rerender();
    const sheet = findSheet(h.host.tree);
    expect(sheet).not.toBeNull();
    expect(sheet!.props.nextTitle).toBe('Second');
    confirmCountdown(h);
    expect(mockQueueStore.advanceAtEnd).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', {
      itemId: 'm-2',
      startPosition: 0,
    });
    // The queue consumption is TOTAL: the episode wire is never consulted.
    expect(mockLibrary.browseMedia).not.toHaveBeenCalled();
    // The finish signal still lands.
    expect(mockReporter.complete).toHaveBeenCalledWith('m-1');
  });

  it('queue tail (peek answers null) → the disclosed stop: no sheet, no cursor write', async () => {
    mockQueueStore.ownsItem = jest.fn(() => true);
    mockQueueStore.peekNextAtEnd = jest.fn(() => null);
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    h.rerender();
    expect(findSheet(h.host.tree)).toBeNull();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    expect(mockLibrary.browseMedia).not.toHaveBeenCalled();
    // The stop never touches the cursor (there is nothing to confirm).
    expect(mockQueueStore.advanceAtEnd).not.toHaveBeenCalled();
  });

  it('repeat-one (peek returns the SAME id) → immediate in-place restart, no sheet, one-shot re-arms', async () => {
    mockQueueStore.ownsItem = jest.fn(() => true);
    mockQueueStore.peekNextAtEnd = jest.fn(() => ({ id: 'm-1', name: 'A' }));
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    h.rerender();
    // S-monce-045: repeat-'one' stays IMMEDIATE — the mode IS the explicit
    // intent, and replace() onto the same id does not remount the param (the
    // bridge drives it). No countdown for a viewer who asked for this.
    expect(findSheet(h.host.tree)).toBeNull();
    // replace() onto the same id does not remount the route param — the seam
    // drives the bridge instead (a no-op under the jest UIManager stub), so
    // the observable law is: never replace, and answer the NEXT ended too.
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    fireEnded(h);
    await flush();
    expect(mockQueueStore.peekNextAtEnd).toHaveBeenCalledTimes(2);
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('a queued track is consumed by the QUEUE arm, never the episode walk', async () => {
    // Even with the episode toggle ON and a resolvable episode wire, a queued
    // item must not fall through to the episode resolver.
    mockSettings.autoPlayNextEpisode = true;
    mockQueueStore.ownsItem = jest.fn(() => true);
    mockQueueStore.peekNextAtEnd = jest.fn(() => ({ id: 'm-2', name: 'B' }));
    mockQueueStore.advanceAtEnd = jest.fn(() => ({ id: 'm-2', name: 'B' }));
    const h = await bootDirectPlay();
    mockLibrary.getMediaItem.mockClear(); // boot title read is not an episode-walk read
    fireEnded(h);
    await flush();
    confirmCountdown(h);
    expect(mockLibrary.getMediaItem).not.toHaveBeenCalled(); // episode walk skipped
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', { itemId: 'm-2', startPosition: 0 });
  });

  it('syncplay group + a queued item → the group still owns selection (no advance)', async () => {
    mockQueueStore.ownsItem = jest.fn(() => true);
    mockQueueStore.advanceAtEnd = jest.fn(() => ({ id: 'm-2' }));
    mockSyncplayStore.currentGroup = { id: 'g-1', name: 'party' };
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    // The group guard runs BEFORE the queue arm — not even the peek happens.
    expect(mockQueueStore.peekNextAtEnd).not.toHaveBeenCalled();
    expect(mockQueueStore.advanceAtEnd).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
    mockSyncplayStore.currentGroup = null;
  });

  it('live stream + a queued item → no advance (live has no next)', async () => {
    mockQueueStore.ownsItem = jest.fn(() => true);
    mockQueueStore.advanceAtEnd = jest.fn(() => ({ id: 'm-2' }));
    mockReporterRouteParams.streamUrl = 'https://live.example/cam.m3u8';
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockQueueStore.peekNextAtEnd).not.toHaveBeenCalled();
    expect(mockQueueStore.advanceAtEnd).not.toHaveBeenCalled();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('unqueued TRACK + toggle ON → sheet, confirm, continue through the album via the music rail', async () => {
    mockSettings.autoPlayNextEpisode = true;
    bootAsType('track');
    mockMusicManager.getTrack.mockResolvedValue({ id: 'm-1', name: 'A', album: 'Al' });
    mockMusicManager.getAlbum.mockResolvedValue({
      name: 'Al',
      artist: 'X',
      year: null,
      track_count: 2,
      tracks: [
        { id: 'm-1', metadata: { title: 'A', track_number: 1 } },
        { id: 'm-2', metadata: { title: 'B', track_number: 2 } },
      ],
    });
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    // S-monce-045: the music walk announces through the SAME sheet.
    confirmCountdown(h);
    expect(mockMusicManager.getTrack).toHaveBeenCalledWith('m-1');
    expect(mockNavigation.replace).toHaveBeenCalledWith('Player', { itemId: 'm-2', startPosition: 0 });
    // The episode walk never ran.
    expect(mockLibrary.browseMedia).not.toHaveBeenCalled();
  });

  it('unqueued track, end of album → the disclosed stop, no replace', async () => {
    mockSettings.autoPlayNextEpisode = true;
    bootAsType('track');
    mockMusicManager.getTrack.mockResolvedValue({ id: 'm-2', name: 'B', album: 'Al' });
    mockMusicManager.getAlbum.mockResolvedValue({
      name: 'Al',
      artist: 'X',
      year: null,
      track_count: 2,
      tracks: [
        { id: 'm-1', metadata: { title: 'A', track_number: 1 } },
        { id: 'm-2', metadata: { title: 'B', track_number: 2 } },
      ],
    });
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('unqueued MOVIE + toggle ON → the episode walk still runs (music rail untouched)', async () => {
    mockSettings.autoPlayNextEpisode = true;
    bootAsType('movie');
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockMusicManager.getTrack).not.toHaveBeenCalled();
    // resolveNextEpisodeId reads the detail row first — the movie resolves null.
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });

  it('a track whose type was never captured (failed boot read) → episode walk, not the music rail', async () => {
    // The type capture is fail-soft: a boot read that rejects leaves the ref
    // null, and the seam must default to the OLD episode law (never guess the
    // music rail for an item it could not type).
    mockSettings.autoPlayNextEpisode = true;
    mockLibrary.getMediaItem.mockRejectedValue(new Error('boot read failed'));
    const h = await bootDirectPlay();
    fireEnded(h);
    await flush();
    expect(mockMusicManager.getTrack).not.toHaveBeenCalled();
  });
});

// ── M-MOBILE-44 (review mobile__gameux): the chrome says WHAT plays and
// every control names itself to screen readers ─────────────────────────────
// Pre-cure the player carried no title anywhere (liveTitle was a dead route
// param; on-demand items never surfaced their name) and the ✕/play/±15 glyphs
// were unlabeled emoji-text buttons. Law: title comes from liveTitle on the
// live lane (NO catalog read — the E8 lifecycle stays read-free, pinned by
// the M-MOBILE-15 suite's untouched "no wire reads" case) or from ONE
// fail-soft getMediaItem(itemId) on the on-demand lane; a failed/absent
// lookup renders no title, never an error.
describe('PlayerScreen — M-MOBILE-44 title + control labels', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    delete mockReporterRouteParams.liveTitle;
    mockLibrary.getMediaItem.mockReset();
  });

  const titleEl = (tree: unknown) =>
    findEl(tree, (el) => el.props.testID === 'playerMediaTitle');
  const labeled = (tree: unknown, label: string) =>
    findEl(tree, (el) => el.props.accessibilityLabel === label);

  it('liveTitle param renders verbatim and the catalog is NEVER asked', async () => {
    mockReporterRouteParams.streamUrl = 'https://live.example/cam.m3u8';
    mockReporterRouteParams.liveTitle = 'Friday Night Live';
    const h = await bootDirectPlay();
    expect(titleEl(h.host.tree)?.props.children).toBe('Friday Night Live');
    expect(mockLibrary.getMediaItem).not.toHaveBeenCalled();
    delete mockReporterRouteParams.streamUrl;
  });

  it('on-demand boot resolves the title from ONE getMediaItem(itemId) read', async () => {
    mockLibrary.getMediaItem.mockImplementation(async () => ({
      id: 'm-1',
      name: 'Big Buck Bunny',
    }));
    const h = await bootDirectPlay();
    await flush();
    h.rerender();
    expect(titleEl(h.host.tree)?.props.children).toBe('Big Buck Bunny');
    expect(mockLibrary.getMediaItem).toHaveBeenCalledTimes(1);
    expect(mockLibrary.getMediaItem).toHaveBeenCalledWith('m-1');
  });

  it('a failing lookup degrades to NO title — silent, never an error arm', async () => {
    mockLibrary.getMediaItem.mockRejectedValue(new Error('500 from the wire'));
    const h = await bootDirectPlay();
    await flush();
    h.rerender();
    expect(titleEl(h.host.tree)).toBeNull();
  });

  it('✕, ±15 and play/pause carry screen-reader labels; the toggle flips live', async () => {
    const h = await bootDirectPlay();
    expect(labeled(h.host.tree, 'Close player')).not.toBeNull();
    expect(labeled(h.host.tree, 'Rewind 15 seconds')).not.toBeNull();
    expect(labeled(h.host.tree, 'Forward 15 seconds')).not.toBeNull();
    const pp = labeled(h.host.tree, 'Play');
    expect(pp).not.toBeNull();
    (pp!.props.onPress as () => void)();
    h.rerender();
    expect(labeled(h.host.tree, 'Pause')).not.toBeNull();
    expect(labeled(h.host.tree, 'Play')).toBeNull();
  });
});

// ── M-MOBILE-02 (review mobile__casualgamer) / S-mobile-once-13: the 📺 PiP
// control renders on BOTH platforms ─────────────────────────────────────────
// M-MOBILE-02 once found the button decorative on Android: its native
// receiveCommand had no PiP branch (finding: "renders unconditionally … on
// Android it's decorative"), so the cure hid it iOS-only. S-mobile-once-13
// (finding mobile-once-031) shipped the real Android arms — receiveCommand
// startPiP/stopPiP -> PhlixPlayerView -> MainActivity.enterPhlixPictureInPicture
// plus the manifest supportsPictureInPicture declaration (pinned by
// NativeAudioSelectionBoundary.test.ts) — so the gate admits BOTH platforms.
// The full Android background story (MediaSession / foreground service) stays
// feature-scale and is disclosed in the README.
describe('PlayerScreen — S-mobile-once-13 PiP affordance renders on both platforms', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    (RNPlatform as unknown as { OS: 'ios' | 'android' }).OS = 'ios';
  });

  const pipEl = (tree: unknown) =>
    findEl(tree, (el) => el.props.accessibilityLabel === 'Picture in picture');

  it('iOS boot renders the PiP control (gate is platform, not removal)', async () => {
    const h = await bootDirectPlay();
    expect(pipEl(h.host.tree)).not.toBeNull();
  });

  it('Android boot renders the PiP control too — the native arms now exist', async () => {
    (RNPlatform as unknown as { OS: 'ios' | 'android' }).OS = 'android';
    const h = await bootDirectPlay();
    expect(pipEl(h.host.tree)).not.toBeNull();
    // The rest of the top cluster still renders (this is a gate, not a wipe).
    expect(findEl(h.host.tree, (el) => el.props.accessibilityLabel === 'Close player')).not.toBeNull();
  });
});

// ── M-MOBILE-44 first clause (review mobile__gameux, r2 cure): what the 3s
// auto-hide may take is the CHROME — never the progress bar ─────────────────
// The finding: "controls auto-hide after 3s while the *decorative* seek bar is
// part of what hides". The W-min55 batch cured the item's title/label clauses
// but shipped the bar still inside the auto-hiding overlay — the reviewer
// convicted the overclaim. The cure is structural: the SeekBar renders on a
// persistent rail OUTSIDE that gate. Law pinned here, three ways:
//  1. after the 3s auto-hide the bar SURVIVES (progress stays on screen) while
//     the chrome is gone;
//  2. while hidden the rail is display-only (pointerEvents='none' — a tap on
//     it falls through to the video surface and REVEALS the controls rather
//     than risking an unintended seek), and with the chrome up it is the
//     interactive scrubber again; the video toggle brings chrome + interactivity
//     back together;
//  3. live TV grows NO rail — with no duration clock its bar is a 0:00
//     artifact, so there the chrome may hide everything (pre-cure behavior).
// Timers: fake-timers are armed AFTER boot (boot's flush rides the real
// setImmediate); the 300ms Animated fade and its completion callback run under
// the same faked clock, so one 3000ms + 400ms advance lands the hide.
describe('PlayerScreen — M-MOBILE-44 r2 persistent progress rail', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.useRealTimers();
    delete mockReporterRouteParams.streamUrl;
    delete mockReporterRouteParams.liveTitle;
  });

  const railEl = (tree: unknown) =>
    findEl(tree, (el) => el.props.testID === 'playerProgressRail');
  // The video-surface TouchableOpacity is the tree's ONLY activeOpacity={1}.
  const videoToggle = (tree: unknown) =>
    findEl(
      tree,
      (el) => el.props.activeOpacity === 1 && typeof el.props.onPress === 'function',
    );

  async function bootPlaying() {
    const h = await bootDirectPlay();
    jest.useFakeTimers();
    pressPlayPause(h.host.tree); // isPlaying=true → the 3s auto-hide timer arms
    h.rerender();
    return h;
  }

  const AUTO_HIDE_MS = 3000;
  const FADE_MS = 300;

  it('after the 3s auto-hide the chrome is gone and the seek bar SURVIVES', async () => {
    const h = await bootPlaying();
    // Chrome up: rail present and interactive.
    expect(railEl(h.host.tree)?.props.pointerEvents).toBe('auto');
    expect(findButton(h.host.tree, 'Close player')).not.toBeNull();

    jest.advanceTimersByTime(AUTO_HIDE_MS + FADE_MS + 100);
    h.rerender();

    // Chrome gone… (MOB-18: faded + touch-inert, NOT unmounted — toggling
    // must not remount the control subtree.)
    const overlay = findEl(h.host.tree, (el) => el.props.testID === 'controlsOverlay');
    expect(overlay?.props.pointerEvents).toBe('none');
    // …progress stays on screen (pre-cure: the bar lived in the overlay and
    // vanished with it — the exact defect this r2 pins dead).
    const bar = findSeekBar(h.trees());
    expect(bar).not.toBeNull();
    expect(bar!.props.canSeek).toBe(true); // direct play, no group: host-side law intact
    // While hidden the rail must not eat the reveal tap: display-only.
    expect(railEl(h.host.tree)?.props.pointerEvents).toBe('none');
  });

  it('tapping the video brings the chrome AND rail interactivity back', async () => {
    const h = await bootPlaying();
    jest.advanceTimersByTime(AUTO_HIDE_MS + FADE_MS + 100);
    h.rerender();
    expect(railEl(h.host.tree)?.props.pointerEvents).toBe('none');

    (videoToggle(h.host.tree)!.props.onPress as () => void)();
    h.rerender();
    expect(findButton(h.host.tree, 'Close player')).not.toBeNull();
    expect(railEl(h.host.tree)?.props.pointerEvents).toBe('auto');
  });

  it('live TV grows no rail — the 0:00 artifact bar hides with the chrome', async () => {
    mockReporterRouteParams.streamUrl = 'https://live.example/cam.m3u8';
    mockReporterRouteParams.liveTitle = 'Friday Night Live';
    const h = await bootDirectPlay();
    // Chrome up, live lane: no rail, no SeekBar anywhere in the tree.
    expect(railEl(h.host.tree)).toBeNull();
    expect(findSeekBar(h.trees())).toBeNull();
    // The rest of the chrome is a gate, not a wipe.
    expect(findButton(h.host.tree, 'Close player')).not.toBeNull();
  });
});

// ── S-ui-36 / phlix-mobile-ui-057: the auto-hide fade completion race ─────
// hideControls used to setShowControls(false) unconditionally at fade end.
// A user tap that re-reveals the chrome WHILE a fade is still in flight was
// then revoked by that stale completion — the UI yanked back out from under
// the finger. The cure is the generation token (same idiom as the screen's
// playbackNotifGenRef): showControlsTemporarily voids in-flight fades, and
// hideControls' completion acts only while its captured generation is still
// current. Under jest, RN's Animated is AnimatedMock and timing().start(cb)
// fires cb synchronously — no physical fade window exists to race against.
// These arms intercept Animated.timing and hold each completion in a queue,
// so the native timeline (fade A mid-flight, tap starts overlapping fade B,
// A completes, tap reveals, stale B completes last) becomes deterministic.
// RED at parent on the final reveal assertion.
describe('PlayerScreen — S-ui-36 auto-hide fade completion cannot revoke a reveal', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete mockReporterRouteParams.streamUrl;
    delete mockReporterRouteParams.liveTitle;
  });

  const AUTO_HIDE_MS = 3000;

  // Same structural finders as the M-MOBILE-44 r2 arms: the video surface is
  // the only activeOpacity={1} pressable, and its onPress drives toggleControls
  // through the tap controller.
  const videoToggle = (tree: unknown) =>
    findEl(
      tree,
      (el) => el.props.activeOpacity === 1 && typeof el.props.onPress === 'function',
    );
  const overlayOf = (tree: unknown) =>
    findEl(tree, (el) => el.props.testID === 'controlsOverlay');

  it('a fade started before a re-reveal must not hide the chrome afterwards (RED at parent)', async () => {
    const fades: Array<(end?: unknown) => void> = [];
    jest.spyOn(RNAnimated, 'timing').mockImplementation((() => ({
      start: (cb?: (end?: unknown) => void) => {
        if (cb) fades.push(cb);
      },
    })) as never);

    const h = await bootDirectPlay();
    jest.useFakeTimers();
    pressPlayPause(h.host.tree); // playing: the 3s auto-hide arms
    h.rerender();
    const baseline = fades.length; // other chrome animations unaffected/absent

    // t=3000: auto-hide starts fade A; chrome still marked shown — its own
    // completion is what flips that, and we are holding it.
    jest.advanceTimersByTime(AUTO_HIDE_MS);
    expect(fades).toHaveLength(baseline + 1);

    // Tap while A is in flight: state-wise the chrome is still shown, so the
    // toggle path starts a SECOND fade B on the same value — this overlap is
    // the race. (Pins the precondition itself, parent and cure alike.)
    (videoToggle(h.host.tree)!.props.onPress as () => void)();
    h.rerender();
    expect(fades).toHaveLength(baseline + 2);

    // A completes: chrome goes down — legitimate, nothing has re-revealed yet.
    fades[baseline]({ finished: true });
    h.rerender();
    expect(overlayOf(h.host.tree)).not.toBeNull();
    expect(overlayOf(h.host.tree)!.props.pointerEvents).toBe('none');

    // The user taps again: reveal. The cure voids B at this instant.
    (videoToggle(h.host.tree)!.props.onPress as () => void)();
    h.rerender();
    expect(overlayOf(h.host.tree)!.props.pointerEvents).toBe('box-none');

    // B's stale completion now lands — AFTER the reveal it must be inert.
    // At parent this setShowControls(false): the just-revealed chrome is
    // revoked (the pre-fix bug), reddening this assertion.
    fades[baseline + 1]({ finished: true });
    h.rerender();
    expect(overlayOf(h.host.tree)!.props.pointerEvents).toBe('box-none');
  });
});

// ── M-MOBILE-01 (review mobile__casualgamer #1): the "Autoplay" toggle ────
// Used to be persisted, rendered, and read by NOTHING while the screen
// hardcoded autoPlay={true} on the native view — settings theater. The
// native start-immediately prop is its one legitimate consumer; wired there,
// the toggle now actually decides whether playback begins on open.
describe('PlayerScreen — M-MOBILE-01 Autoplay toggle drives the native prop', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  // The generic view finder: the shared findPlayer keys on autoPlay === true,
  // which is exactly the law under test, so locate the element structurally.
  const findNativeView = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) => 'startPosition' in el.props && typeof el.props.onProgress === 'function',
    );

  it('toggle OFF → the native view is handed autoPlay=false (no start on open)', async () => {
    mockSettings.autoplay = false;
    const h = await bootDirectPlay();
    const player = findNativeView(h.host.tree);
    expect(player).not.toBeNull();
    expect(player!.props.autoPlay).toBe(false);
  });

  it('toggle ON (default) → the native view is handed autoPlay=true (unchanged behavior)', async () => {
    mockSettings.autoplay = true;
    const h = await bootDirectPlay();
    const player = findNativeView(h.host.tree);
    expect(player).not.toBeNull();
    expect(player!.props.autoPlay).toBe(true);
  });
});

// ── Review mobile__asphp C2/C4 + mobile__casualgamer m12 — screen-side pins ─
// C2: the command handler used to close over the RENDER-TIME isHost (frozen
//     at mount) — host gained or lost mid-session never reached the command
//     path. The cure reads the store at DISPATCH time; the mock store's
//     getState reflects __state mutations, so the flip below is exactly the
//     promoted-host scenario the closure used to miss.
// C4: unmount must not evict a successor's handlers (identity off) and must
//     not drop the socket while the viewer is still in a group.
// m12: an identical failure inside the coalescing window Alerts once, not
//     per frame.
describe('PlayerScreen — syncplay handler liveness (C2), unmount law (C4), Alert coalescing (m12)', () => {
  const svcMock = () =>
    (jest.requireMock('../../syncplay/SyncPlayService') as any)
      .syncPlayService as {
        on: jest.Mock;
        off: jest.Mock;
        disconnect: jest.Mock;
        connect: jest.Mock;
        noteLocalPosition: jest.Mock;
      };

  function grabCommandHandler(): (cmd: unknown) => void {
    const handler = svcMock().on.mock.calls
      .filter(([event]) => event === 'onPlaybackCommand')
      .map(([, fn]) => fn)
      .pop() as (cmd: unknown) => void;
    expect(handler).toBeDefined();
    return handler;
  }

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockSyncplayStore.currentGroup = null;
    mockSyncplayStore.isHost = false;
    svcMock().on.mockClear();
    svcMock().off.mockClear();
    svcMock().disconnect.mockClear();
    svcMock().noteLocalPosition.mockClear();
  });

  it('C2: a seek command from a newly-PROMOTED host position is NOT followed (live isHost)', async () => {
    const h = await bootDirectPlay();
    const seekHandler = grabCommandHandler();

    // Member arm moves the clock (control — the S441 describe pins this too).
    seekHandler({ type: 'seek', position: 30, serverTime: Date.now() });
    h.rerender();
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(30);

    // Promotion happens AFTER the effect registered (the frozen-closure era
    // would keep following here).
    mockSyncplayStore.isHost = true;
    h.rerender();
    seekHandler({ type: 'seek', position: 90, serverTime: Date.now() });
    h.rerender();
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(30); // unmoved
  });

  it('C4: handlers unregister BY IDENTITY and the socket survives an in-group remount', async () => {
    const h = await bootDirectPlay();
    h.host.unmount();
    expect(svcMock().off).toHaveBeenCalledWith('onPlaybackCommand', expect.any(Function));
    expect(svcMock().off).toHaveBeenCalledWith('onError', expect.any(Function));
    // Ungrouped teardown keeps the full-close law:
    expect(svcMock().disconnect).toHaveBeenCalledTimes(1);

    svcMock().disconnect.mockClear();
    mockSyncplayStore.currentGroup = { id: 'sp_live', name: 'Room', members: [], hostId: 'u-x' };
    const h2 = await bootDirectPlay();
    h2.host.unmount();
    // Still in the group → the socket stays for the successor screen; a
    // mid-party remount must never wipe the store (the C4 defect).
    expect(svcMock().disconnect).not.toHaveBeenCalled();
  });

  it('m12: an identical failure within the window Alerts once; a distinct one still lands', async () => {
    const alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await bootDirectPlay();
      const errHandler = svcMock().on.mock.calls
        .filter(([event]) => event === 'onError')
        .map(([, fn]) => fn)
        .pop() as (code: string, message: string) => void;

      errHandler('SEND_FAILED', 'Socket not open — dropped x');
      errHandler('SEND_FAILED', 'Socket not open — dropped x');
      errHandler('SEND_FAILED', 'Socket not open — dropped x');
      expect(alertSpy).toHaveBeenCalledTimes(1);

      errHandler('NOT_HOST', 'Only the host can control playback');
      expect(alertSpy).toHaveBeenCalledTimes(2);
    } finally {
      alertSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it('C3 wiring: a progress tick feeds noteLocalPosition in WIRE MS (S293)', async () => {
    const h = await bootDirectPlay();
    (findPlayer(h.host.tree)!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 42.5, duration: 600 },
    });
    expect(svcMock().noteLocalPosition).toHaveBeenCalledWith(42_500);
  });
});

// ── Review Major 2 (2026-11-03 adversarial review): the M14 playback lane
// is Android-ONLY until iOS MPNowPlayingInfoCenter ships ──────────────────
// The defect: NotificationService.showPlaybackNotification is a bare
// notifee.displayNotification — on iOS that posts a REAL
// UNUserNotificationCenter banner (ongoing/channelId are Android-only
// fields; presentation is not), and the first-play arm calls
// requestPermissions(), so out-of-the-box iOS users got an OS permission
// alert at first play plus a "Now Playing"/"Paused" banner on every
// transition. The lane's own docblock always said iOS was a companion
// follow-up — the cure enforces that intent with a Platform gate. The
// Major-2 iOS no-display pin measures RED against the pre-cure source.
// Minor 2 rides the same path: a late permission-grant resolve used to
// resurrect "Now Playing" after a pause taken during the OS prompt (the
// .then only re-read visibleRef, which the pause arm never clears) — the
// generation counter voids it.
describe('PlayerScreen — M14 playback notification is Android-only (review Major 2)', () => {
  const notifeePlayback = () =>
    (jest.requireMock('@notifee/react-native') as any).default as {
      displayNotification: jest.Mock;
      requestPermission: jest.Mock;
      cancelNotification: jest.Mock;
    };
  const setOS = (os: 'ios' | 'android') => {
    (RNPlatform as unknown as { OS: 'ios' | 'android' }).OS = os;
  };
  const fire = (h: { host: HookHost }, event: 'play' | 'pause' | 'ended') => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({
      nativeEvent: { event, currentTime: 10, duration: 600 },
    });
  };

  beforeEach(() => {
    // The notifee stub is module-global — clear so counts are per-case
    // regardless of what earlier describes fired on the same singleton.
    notifeePlayback().displayNotification.mockClear();
    notifeePlayback().requestPermission.mockClear();
    notifeePlayback().cancelNotification.mockClear();
  });
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    setOS('ios'); // restore the repo-normal default (see M-MOBILE-02 suite)
    mockSettings.enableNotifications = true;
    notifeePlayback().requestPermission.mockResolvedValue({});
  });

  it('iOS: play/pause display NOTHING and never open the permission prompt', async () => {
    setOS('ios');
    // A granted stub would make the storm fully observable — the pin proves
    // the LANE stays shut even with permission available.
    notifeePlayback().requestPermission.mockResolvedValue({ authorizationStatus: 1 });
    const h = await bootDirectPlay();
    fire(h, 'play');
    await flush();
    expect(notifeePlayback().requestPermission).not.toHaveBeenCalled();
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
    fire(h, 'pause');
    await flush();
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
  });

  it('iOS: even with Notifications ON and a play→pause→ended walk, zero notifee calls', async () => {
    setOS('ios');
    mockSettings.enableNotifications = true;
    const h = await bootDirectPlay();
    fire(h, 'play');
    await flush();
    fire(h, 'pause');
    fire(h, 'ended');
    h.host.unmount();
    expect(notifeePlayback().requestPermission).not.toHaveBeenCalled();
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
    expect(notifeePlayback().cancelNotification).not.toHaveBeenCalled();
    mountedHost = null; // already unmounted above
  });

  it('Android: first play asks once, shows the ongoing notification; pause updates it; ended dismisses', async () => {
    setOS('android');
    notifeePlayback().requestPermission.mockResolvedValue({ authorizationStatus: 1 });
    const h = await bootDirectPlay();
    fire(h, 'play');
    await flush();
    expect(notifeePlayback().requestPermission).toHaveBeenCalledTimes(1);
    expect(notifeePlayback().displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'phlix-playback',
        body: 'Now Playing',
        android: expect.objectContaining({
          channelId: 'phlix-playback',
          ongoing: true,
          autoCancel: false,
        }),
      }),
    );
    notifeePlayback().displayNotification.mockClear();
    fire(h, 'pause');
    await flush();
    expect(notifeePlayback().displayNotification).toHaveBeenCalledTimes(1);
    expect(notifeePlayback().displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'phlix-playback', body: 'Paused' }),
    );
    // Permission asked ONCE per mount (playbackNotifAskedRef law):
    expect(notifeePlayback().requestPermission).toHaveBeenCalledTimes(1);
    notifeePlayback().displayNotification.mockClear();
    fire(h, 'ended');
    expect(notifeePlayback().cancelNotification).toHaveBeenCalledWith('phlix-playback');
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
  });

  it('Android: a pause taken WHILE the permission prompt is open is not resurrected by the late grant (Minor 2)', async () => {
    setOS('android');
    let resolveGrant: (v: { authorizationStatus: number }) => void = () => undefined;
    notifeePlayback().requestPermission.mockImplementation(
      () => new Promise((r) => { resolveGrant = r; }),
    );
    const h = await bootDirectPlay();
    fire(h, 'play'); // first play: prompt opens, display deferred on the grant
    fire(h, 'pause'); // pause DURING the prompt — shows 'Paused' straight away
    expect(notifeePlayback().displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'Paused' }),
    );
    notifeePlayback().displayNotification.mockClear();
    resolveGrant({ authorizationStatus: 1 }); // grant lands after the pause
    await flush();
    // The stale 'Now Playing' display is the Minor-2 defect: the generation
    // counter voids it. (Pre-cure this assertion is red.)
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
  });

  it('Android: Notifications toggle OFF still silences the lane (settings gate untouched by the cure)', async () => {
    setOS('android');
    mockSettings.enableNotifications = false;
    const h = await bootDirectPlay();
    fire(h, 'play');
    await flush();
    expect(notifeePlayback().requestPermission).not.toHaveBeenCalled();
    expect(notifeePlayback().displayNotification).not.toHaveBeenCalled();
  });
});

// ── w36L4-MAJOR-1: access/stream-limit Alerts key on the wire CODE ─────────
// The P5-S5 arms in PlayerScreen.detectAccessStreamError are the friendly
// Alert paths for the server's playback-lane denials. Born-broken defect (audit
// w36L4-MAJOR-1): the 403 arm strict-matched `error === 'AccessSchedule'`, but
// the server has NEVER emitted that byte string — AccessScheduleMiddleware.php
// :112/:122/:130 emit error(403, 'access.scheduled', 'AccessScheduled', …), and
// Response::error (src/Server/Http/Response.php:212-215) renders the body as
// {error: <message>, code: <code>, …extra}. Cure law (mirrors @phlix/ui
// src/pages/playerErrors.ts): the frozen registered CODE is the primary key;
// the exact legacy text survives only as the code-less-server fallback.
// Doctrine note: mirrors this file's W5 code-primary law (:1034-1041).
describe('PlayerScreen — P5-S5 w36L4: denials surface a code-keyed Alert', () => {
  let alertSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  // Faithful server-shaped payloads. Byte provenance is pinned by the premise
  // tests below, so a fixture that drifts from the quoted emitter goes red.
  const SERVER_403_BODY = {
    error: 'AccessScheduled',
    code: 'access.scheduled',
    // AccessScheduleMiddleware::NO_PROFILE_MESSAGE (verbatim).
    message: 'No member profile is active on this device.',
  };
  const SERVER_429_BODY = {
    // StreamLimitMiddleware.php:139 / PreRouterFastPaths.php:599-606 (verbatim 5 keys).
    error: 'StreamLimitExceeded',
    code: 'stream.limit_exceeded',
    denial_type: 'stream_limit_exceeded',
    message: 'This member profile is already streaming on the maximum number of devices',
    profile_id: '11111111-2222-3333-4444-555555555555',
  };
  const axiosLike = (status: number, data: unknown) => ({ response: { status, data } });

  beforeEach(() => {
    alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    alertSpy.mockRestore();
    warnSpy.mockRestore();
  });

  // The direct-play lane: loadVideo's getStreamUrl rejection hits the shared
  // detectAccessStreamError at the PlayerScreen catch (~:792 era coords).
  async function bootWithStreamUrlFailure(status: number, data: unknown) {
    mockPlaybackManager.getStreamUrl.mockRejectedValue(axiosLike(status, data));
    await bootDirectPlay();
    await flush();
  }

  // The transcode-fallback lane: prepare()'s rejection hits the second call
  // site (~:922), proving BOTH Alert arms share the cured detector.
  async function bootWithPrepareFailure(status: number, data: unknown) {
    const h = await bootDirectPlay();
    mockTranscodeManager.prepare.mockReturnValue({
      promise: Promise.reject(axiosLike(status, data)),
      cancel: jest.fn(),
    });
    await triggerTranscode(h);
    await flush();
    return h;
  }

  const ACCESS_ALERT_ARGS = [
    'Playback error',
    'Playback blocked by access schedule. Try again during allowed hours.',
    [{ text: 'OK', onPress: expect.any(Function) }],
  ] as const;
  const LIMIT_ALERT_ARGS = [
    'Playback error',
    'Stream limit reached. Stop another stream to continue watching.',
    [{ text: 'OK', onPress: expect.any(Function) }],
  ] as const;

  // ── premise pins: fixture bytes == quoted emitter bytes ──────────────────

  it('premise: the 403 fixture is byte-faithful to AccessScheduleMiddleware + Response::error', () => {
    // {error: <message-arg>, code: <code-arg>} + ['message' => …] extra, per
    // Response::error (:212-215). Exactly three keys — no invented fields.
    expect(Object.keys(SERVER_403_BODY)).toEqual(['error', 'code', 'message']);
    expect(SERVER_403_BODY).toEqual({
      error: 'AccessScheduled',
      code: 'access.scheduled',
      message: 'No member profile is active on this device.',
    });
    // The audit's core fact: the emitter ships the trailing 'd'.
    expect(SERVER_403_BODY.error).toBe('AccessScheduled');
    expect(SERVER_403_BODY.error).not.toBe('AccessSchedule');
  });

  it('premise: the 429 fixture is byte-faithful to StreamLimitMiddleware:139 / PreRouterFastPaths:599-606', () => {
    expect(Object.keys(SERVER_429_BODY)).toEqual([
      'error',
      'code',
      'denial_type',
      'message',
      'profile_id',
    ]);
    expect(SERVER_429_BODY.error).toBe('StreamLimitExceeded');
    expect(SERVER_429_BODY.code).toBe('stream.limit_exceeded');
    expect(SERVER_429_BODY.denial_type).toBe('stream_limit_exceeded');
    expect(SERVER_429_BODY.message).toBe(
      'This member profile is already streaming on the maximum number of devices'
    );
  });

  // ── 403 access-schedule arm (direct-play call site) ──────────────────────

  it('403 faithful server body fires the friendly access Alert (RED at parent: born-broken literal)', async () => {
    await bootWithStreamUrlFailure(403, SERVER_403_BODY);
    expect(alertSpy).toHaveBeenCalledWith(...ACCESS_ALERT_ARGS);
  });

  it('403 correct code + DRIFTED message text still fires — no strict-message dependency (RED at parent)', async () => {
    await bootWithStreamUrlFailure(403, {
      error: 'Some future server prose nobody has shipped yet',
      code: 'access.scheduled',
      message: 'WINDOW MOVED',
    });
    expect(alertSpy).toHaveBeenCalledWith(...ACCESS_ALERT_ARGS);
  });

  it('403 legacy text-only payload (no code field at all) still fires via fallback', async () => {
    await bootWithStreamUrlFailure(403, {
      error: 'AccessScheduled',
      message: 'No member profile is active on this device.',
    });
    expect(alertSpy).toHaveBeenCalledWith(...ACCESS_ALERT_ARGS);
  });

  it('403 unrelated code + unrelated text does NOT fire the access Alert', async () => {
    await bootWithStreamUrlFailure(403, { error: 'Forbidden', code: 'auth.forbidden' });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('the born-broken bare word AccessSchedule (no code) must NOT fire — fallback keeps only the exact server bytes', async () => {
    await bootWithStreamUrlFailure(403, { error: 'AccessSchedule' });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('OK on the access Alert navigates back (real handler invoked through screen wiring)', async () => {
    await bootWithStreamUrlFailure(403, SERVER_403_BODY);
    expect(alertSpy).toHaveBeenCalledWith(...ACCESS_ALERT_ARGS);
    const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress: () => void }[];
    buttons[0].onPress();
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  // ── 429 stream-limit arm (transcode-fallback call site) ──────────────────

  it('429 faithful server body fires the friendly stream-limit Alert via prepare rejection', async () => {
    await bootWithPrepareFailure(429, SERVER_429_BODY);
    expect(alertSpy).toHaveBeenCalledWith(...LIMIT_ALERT_ARGS);
  });

  it('429 correct code + DRIFTED message text still fires — no strict-message dependency (RED at parent)', async () => {
    await bootWithPrepareFailure(429, {
      error: 'Renamed denial prose',
      code: 'stream.limit_exceeded',
      denial_type: 'stream_limit_exceeded',
      message: 'capped elsewhere now',
      profile_id: '11111111-2222-3333-4444-555555555555',
    });
    expect(alertSpy).toHaveBeenCalledWith(...LIMIT_ALERT_ARGS);
  });

  it('429 legacy text-only payload (no code field) still fires via fallback', async () => {
    await bootWithPrepareFailure(429, { error: 'StreamLimitExceeded' });
    expect(alertSpy).toHaveBeenCalledWith(...LIMIT_ALERT_ARGS);
  });

  it('429 unrelated code + unrelated text does NOT fire the limit Alert', async () => {
    await bootWithPrepareFailure(429, { error: 'Too Many Requests', code: 'rate.limited' });
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('status gating holds: access.scheduled under a 429 status fires nothing', async () => {
    await bootWithStreamUrlFailure(429, { error: 'whatever', code: 'access.scheduled' });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('status gating holds: stream.limit_exceeded under a 403 status fires nothing', async () => {
    await bootWithStreamUrlFailure(403, { error: 'whatever', code: 'stream.limit_exceeded' });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  // ── S-ui-36 / phlix-mobile-ui-051: the Alert must not dismiss into the
  // bare placeholder. Pre-cure the access arms returned after Alert.alert
  // with error left null, so once the dialog was accepted the user stood in
  // the raw 'Video Player (Native module required)' placeholder. The cure
  // seeds setError(accessError.message) BEFORE the Alert; these arms pin the
  // rendered outcome (RED at parent: no ErrorView, placeholder present).

  const errorViewEl = (tree: unknown): El | null =>
    findEl(tree, (el) => el.type === ErrorView);

  // The placeholder Text renders its copy as a JSX children ARRAY
  // ('Video Player', '\n', …), so match fragments across both shapes.
  const placeholderEl = (tree: unknown): El | null => {
    const hunt = (node: unknown): El | null => {
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = hunt(child);
          if (hit) return hit;
        }
        return null;
      }
      if (!isEl(node)) return null;
      const kids: unknown = node.props.children;
      const flat = Array.isArray(kids) ? kids.filter((k) => typeof k === 'string').join('') : typeof kids === 'string' ? kids : '';
      if (flat.includes('Video Player')) return node;
      return hunt(kids);
    };
    return hunt(tree);
  };

  it('S-ui-36: a 403 access denial leaves the ERROR UI on screen, not the placeholder (RED at parent)', async () => {
    mockPlaybackManager.getStreamUrl.mockRejectedValue(axiosLike(403, SERVER_403_BODY));
    const h = await bootDirectPlay();
    await flush();
    expect(alertSpy).toHaveBeenCalledWith(...ACCESS_ALERT_ARGS);
    const ev = errorViewEl(h.host.tree);
    expect(ev).not.toBeNull();
    expect(ev!.props.message).toBe(ACCESS_ALERT_ARGS[1]);
    expect(placeholderEl(h.host.tree)).toBeNull();
  });

  it('S-ui-36: a 429 limit denial on the transcode arm leaves the ERROR UI, not the placeholder (RED at parent)', async () => {
    const h = await bootWithPrepareFailure(429, SERVER_429_BODY);
    expect(alertSpy).toHaveBeenCalledWith(...LIMIT_ALERT_ARGS);
    const ev = errorViewEl(h.host.tree);
    expect(ev).not.toBeNull();
    expect(ev!.props.message).toBe(LIMIT_ALERT_ARGS[1]);
    expect(placeholderEl(h.host.tree)).toBeNull();
  });
});

// MOB-10: buffering feedback — the native 'buffering' event writes the store
// rail, any other event clears it, and the screen reads isBuffering to render
// the stall spinner.
describe('PlayerScreen — MOB-10 buffering feedback', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockPlayerStore.isBuffering = false;
  });

  const fire = (h: { host: HookHost }, event: string) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({ nativeEvent: { event } });
  };

  it("'buffering' sets isBuffering, 'ready' and 'play' clear it", async () => {
    const h = await bootDirectPlay();
    fire(h, 'buffering');
    expect(mockPlayerStore.setIsBuffering).toHaveBeenLastCalledWith(true);
    fire(h, 'ready');
    expect(mockPlayerStore.setIsBuffering).toHaveBeenLastCalledWith(false);
    fire(h, 'buffering');
    fire(h, 'play');
    expect(mockPlayerStore.setIsBuffering).toHaveBeenLastCalledWith(false);
  });

  it('renders the stall indicator only while the store says buffering', async () => {
    const h = await bootDirectPlay();
    expect(findEl(h.host.tree, (el) => el.props.testID === 'bufferingIndicator')).toBeNull();
    mockPlayerStore.isBuffering = true;
    h.rerender();
    expect(findEl(h.host.tree, (el) => el.props.testID === 'bufferingIndicator')).not.toBeNull();
  });
});

// S-ui-18 (phlix-mobile-ui-022): offline semantics — the local-download
// synthesis in loadPlaybackInfo carries the dedicated isLocal marker (its
// protocol MUST stay 'http': the StreamInfo union has no disk value, and that
// very value is what used to satisfy the transcode-fallback gate). A local
// file that fails to play surfaces the error; it never round-trips to the
// server's transcode lifecycle behind the Offline badge.
describe('PlayerScreen — local download never satisfies the transcode-fallback gate (S-ui-18)', () => {
  const OFFLINE_PATH =
    '/var/mobile/Containers/Data/downloads/11111111-2222-3333-4444-555555555555.mp4';

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  async function bootLocalDownload() {
    mockDownloadService.getItemLocalPath.mockReturnValue(OFFLINE_PATH);
    const h = mount();
    h.render();
    await flush();
    h.rerender();
    return h;
  }

  const firePlayerError = (
    h: { host: HookHost; rerender: () => unknown },
    message: string,
  ) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onError as (e: unknown) => void)({
      nativeEvent: { error: message },
    });
    h.rerender();
  };

  it('plays the local path and badges Offline without touching the online resolution', async () => {
    const h = await bootLocalDownload();
    const player = findPlayer(h.host.tree);
    expect(player).not.toBeNull();
    // Offline-first short-circuits before the online direct-play URL fetch.
    expect(player!.props.src).toBe(OFFLINE_PATH);
    expect(mockPlaybackManager.getStreamUrl).not.toHaveBeenCalled();
    expect(
      findEl(h.host.tree, (el) => el.props.accessibilityLabel === 'Playing offline'),
    ).not.toBeNull();
  });

  it('PIN: onError on a local StreamInfo does NOT start the server transcode', async () => {
    const h = await bootLocalDownload();
    firePlayerError(h, 'local file unreadable');
    await flush();
    // The pre-cure gate matched the local synthesis' protocol 'http' and fired
    // prepare() here; the isLocal marker keeps this call count at zero.
    expect(mockTranscodeManager.prepare).not.toHaveBeenCalled();
  });

  it('the local failure surfaces through the error UI instead', async () => {
    const h = await bootLocalDownload();
    firePlayerError(h, 'local file unreadable');
    await flush();
    const error = findEl(h.host.tree, (el) => el.type === ErrorView);
    expect(error).not.toBeNull();
    expect(error!.props.message).toBe('local file unreadable');
  });

  it('online direct-play failure STILL falls back to the transcode (gate not over-closed)', async () => {
    const h = await bootDirectPlay();
    firePlayerError(h, 'network died');
    await flush();
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
  });
});

// S-mnative-034 (finding mobile-native-036): a first direct-play failure of a
// signed URL is most often the short-lived HMAC going stale (an expired-URL
// 401). The error arm now re-mints via the resolveStreamUrl seam (the same
// castSourceUrl-over-getStreamUrl choke point the cast handoff uses) and
// retries ONCE before the transcode fallback is spent — exactly one retry per
// error generation. Transcode is reached only after the retry fails, or when
// the mint cannot produce fresh bytes (rejects / echoes the errored URL).
describe('PlayerScreen — signed-URL re-mint retry precedes the transcode fallback (S-mnative-034)', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const firePlayerError = (
    h: { host: HookHost; rerender: () => unknown },
    message: string,
  ) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onError as (e: unknown) => void)({
      nativeEvent: { error: message },
    });
    h.rerender();
  };

  const EXPIRED_401 = 'HTTP 401 Unauthorized (signed URL expired)';

  it('first expired-HMAC failure re-mints and retries on the fresh URL; transcode is NOT reached', async () => {
    const h = await bootDirectPlay();
    // The remint (second getStreamUrl call of the generation) yields fresh
    // bytes; the load mint consumed the beforeEach default already.
    mockPlaybackManager.getStreamUrl.mockResolvedValueOnce('https://cdn/fresh.mp4');

    firePlayerError(h, EXPIRED_401);
    await flush();
    h.rerender();

    // The seam is reused, not a new resolution path: load mint + retry mint.
    expect(mockPlaybackManager.getStreamUrl).toHaveBeenCalledTimes(2);
    // The player is re-pointed at the fresh URL…
    const player = findPlayer(h.host.tree);
    expect(player!.props.src).toBe('https://cdn/fresh.mp4');
    // …the fallback stays unspent, and no error UI surfaced.
    expect(mockTranscodeManager.prepare).not.toHaveBeenCalled();
    expect(findEl(h.host.tree, (el) => el.type === ErrorView)).toBeNull();
  });

  it('exactly one retry per error generation: the retry error reaches the transcode', async () => {
    const h = await bootDirectPlay();
    mockPlaybackManager.getStreamUrl.mockResolvedValueOnce('https://cdn/fresh.mp4');

    firePlayerError(h, EXPIRED_401);
    await flush();
    h.rerender();
    expect(mockTranscodeManager.prepare).not.toHaveBeenCalled();

    // The retried bytes fail too (token spent) → transcode, no third mint.
    firePlayerError(h, EXPIRED_401);
    await flush();
    h.rerender();

    expect(mockPlaybackManager.getStreamUrl).toHaveBeenCalledTimes(2);
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
  });

  it('a re-mint that rejects (the mint itself 401s) falls through to the transcode', async () => {
    const h = await bootDirectPlay();
    mockPlaybackManager.getStreamUrl.mockRejectedValueOnce({
      response: { status: 401, data: { error: 'Unauthorized' } },
    });

    firePlayerError(h, EXPIRED_401);
    await flush();
    h.rerender();

    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
    // The fallback ran to completion (the beforeEach ladder resolves): the
    // player ends on the HLS master — the retry never moved src, the
    // transcode did.
    const player = findPlayer(h.host.tree);
    expect(player!.props.src).toBe('https://cdn/master.m3u8');
  });

  it('a re-mint that echoes the SAME expired URL is no retry: transcode engages immediately', async () => {
    const h = await bootDirectPlay();
    // The beforeEach default resolves the very URL that just errored — a
    // stale echo, not fresh bytes; retrying identical bytes would loop.
    firePlayerError(h, EXPIRED_401);
    await flush();
    h.rerender();

    expect(mockPlaybackManager.getStreamUrl).toHaveBeenCalledTimes(2);
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
    // No retry swap happened; the src change below is the transcode's own.
    const player = findPlayer(h.host.tree);
    expect(player!.props.src).toBe('https://cdn/master.m3u8');
  });
});

// S-mdata-038 (finding mobile-data-034): once the transcode fallback HAS won,
// the live source is the signed HLS ladder — and its master URL is a one-shot
// artifact. When the server's playlist TTL passes mid-watch, the master itself
// 404/403s and until now the error stuck until remount. The error rail now
// re-stamps fresh master bytes through the settled handle's rePrepare() seam,
// AT MOST once per expiry episode (hlsRemintAttempted, reset per load with its
// siblings). Keyed on the SOURCE being the settled ladder, not on parsing the
// native error text (the bridge scrubs signed query bytes off the message —
// S-native-20 — so no reliable status field crosses; same law as S-mnative-034).
describe('PlayerScreen — HLS master re-mint on mid-play expiry (S-mdata-038)', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const firePlayerError = (
    h: { host: HookHost; rerender: () => unknown },
    message: string,
  ) => {
    const player = findPlayer(h.host.tree);
    (player!.props.onError as (e: unknown) => void)({
      nativeEvent: { error: message },
    });
    h.rerender();
  };

  const REFRESHED = {
    masterUrl: 'https://cdn/master2.m3u8',
    subtitles: [],
    variants: [],
  };

  /**
   * Bring the screen up ON the resolved ladder with an observable seam:
   * the settled fallback handle's rePrepare() is a jest.fn handing back a
   * fresh handle whose promise resolves the re-minted ladder.
   */
  async function bootOnSettledLadder() {
    const rePrepare = jest.fn(() => ({
      promise: Promise.resolve(REFRESHED),
      cancel: jest.fn(),
      rePrepare: jest.fn(),
    }));
    mockTranscodeManager.prepare.mockReturnValue({
      promise: Promise.resolve(LADDER),
      cancel: jest.fn(),
      rePrepare,
    });
    const h = await bootDirectPlay();
    await triggerTranscode(h);
    // The fallback won: the player is on the HLS master.
    expect(findPlayer(h.host.tree)!.props.src).toBe('https://cdn/master.m3u8');
    return { h, rePrepare };
  }

  const MASTER_EXPIRED = 'HTTP 403 Forbidden (signed master playlist expired)';

  it('master expiry on the settled ladder re-mints through the seam and re-points the player at fresh bytes', async () => {
    const { h, rePrepare } = await bootOnSettledLadder();
    // Park the live clock somewhere real so the resume law is observable.
    (findPlayer(h.host.tree)!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 300, duration: 600 },
    });
    h.rerender();

    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();

    // The seam ran ONCE; the manager's fresh-prepare path was not re-entered
    // (direct-play fallback precedence unchanged — transcodeAttempted still
    // governs the flip, and this is a different leg entirely).
    expect(rePrepare).toHaveBeenCalledTimes(1);
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
    // The player rides the re-minted master…
    const player = findPlayer(h.host.tree);
    expect(player!.props.src).toBe('https://cdn/master2.m3u8');
    // …and resumes from the LIVE position (G3 finding-1 law, same as the
    // first fallback swap), not the mount-time one.
    expect(player!.props.startPosition).toBe(300);
    // No error UI: the cure took.
    expect(findEl(h.host.tree, (el) => el.type === ErrorView)).toBeNull();
  });

  it('AT MOST one re-mint per expiry episode: the second expiry error surfaces, no storm', async () => {
    const { h, rePrepare } = await bootOnSettledLadder();

    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();
    expect(rePrepare).toHaveBeenCalledTimes(1);

    // The re-minted bytes expire too (same episode): the guard is spent, so
    // the rail must NOT re-stamp again — the viewer sees the error instead
    // of a request storm against the server.
    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();

    expect(rePrepare).toHaveBeenCalledTimes(1);
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
    const error = findEl(h.host.tree, (el) => el.type === ErrorView);
    expect(error).not.toBeNull();
    expect(error!.props.message).toBe(MASTER_EXPIRED);
  });

  it('no-op while the fallback is still in flight: an unsettled ladder has no seam to spend', async () => {
    // The fallback's promise never resolves — masterHandleRef stays null.
    const rePrepare = jest.fn();
    let release: (value: unknown) => void = () => {};
    mockTranscodeManager.prepare.mockReturnValue({
      promise: new Promise((resolve) => {
        release = resolve;
      }),
      cancel: jest.fn(),
      rePrepare,
    });
    const h = await bootDirectPlay();
    await triggerTranscode(h);

    // An error while the ladder is pending must not conjure a re-mint; the
    // pre-existing surface path (guards spent) still applies unchanged.
    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();
    expect(rePrepare).not.toHaveBeenCalled();
    expect(mockTranscodeManager.prepare).toHaveBeenCalledTimes(1);
    expect(findEl(h.host.tree, (el) => el.type === ErrorView)).not.toBeNull();
    release(LADDER);
    h.host.unmount();
    mountedHost = null;
  });

  it('episode guard is per load generation: a fresh load re-arms the single re-mint', async () => {
    const { h, rePrepare } = await bootOnSettledLadder();
    // Spend the episode: one cure, then a second expiry surfaces the error.
    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();
    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();
    expect(rePrepare).toHaveBeenCalledTimes(1);
    const error = findEl(h.host.tree, (el) => el.type === ErrorView);
    expect(error).not.toBeNull();

    // The retry is a NEW load generation: the guards reset with their
    // siblings in loadPlaybackInfo.
    (error!.props.onRetry as () => void)();
    await flush();
    h.rerender();
    // Back on direct play (the mock mints the same default URL).
    expect(findPlayer(h.host.tree)!.props.src).toBe('https://cdn/direct.mp4');

    // Fallback again (fresh generation), then one expiry error re-mints.
    await triggerTranscode(h);
    expect(findPlayer(h.host.tree)!.props.src).toBe('https://cdn/master.m3u8');
    firePlayerError(h, MASTER_EXPIRED);
    await flush();
    h.rerender();

    // One per episode, not one per screen: the seam ran again.
    expect(rePrepare).toHaveBeenCalledTimes(2);
  });
});

// S-mobile-once-12 (finding phlix-mobile-once-012): playback speed UI tests.
// Same component-props idiom as the S407 picker tests: jest.setup's UIManager
// stub makes dispatchPlayerCommand a no-op, so the NATIVE rate change is NOT
// observable here (NativeAudioSelectionBoundary.test.ts pins the bridge arms
// on both platforms instead — no phantom JS can survive that). This suite
// owns the JS surface: pill presence, sheet visibility, selection state,
// the clamp, and the state persistence across a player (re)creation.
describe('PlayerScreen — S-mobile-once-12 playback speed sheet', () => {
  // The sheet is declared in PlayerScreen's own module (step lock set) and
  // not exported, so identity lookup is by its unique prop shape — the same
  // predicate style findQualityMenu uses (onSelect + options).
  const findSheet = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) =>
        'selectedRate' in el.props &&
        'visible' in el.props &&
        typeof el.props.onSelect === 'function',
    );

  const pillLabel = (tree: unknown): string | null => {
    const pill = findButton(tree, 'Playback speed');
    const text = pill
      ? findEl(pill.props.children, (el) => typeof el.props.children === 'string')
      : null;
    return text ? (text.props.children as string) : null;
  };

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
    mockSyncplayStore.currentGroup = null;
    mockSyncplayStore.isHost = false;
    (RNPlatform as unknown as { OS: 'ios' | 'android' }).OS = 'ios';
  });

  // S-ui-07 mount-gating: a closed sheet is ABSENT from the tree (its hidden
  // mount no longer exists); "dismissed" is observable as absence.
  const openSheet = (h: ReturnType<typeof mount>): El => {
    if (!findSheet(h.host.tree)) {
      const pill = findButton(h.host.tree, 'Playback speed');
      expect(pill).not.toBeNull();
      (pill!.props.onPress as () => void)();
      h.rerender();
    }
    return findSheet(h.host.tree)!;
  };

  it('renders the speed pill on iOS AND Android with a 1× default and a closed sheet', async () => {
    for (const os of ['ios', 'android'] as const) {
      (RNPlatform as unknown as { OS: 'ios' | 'android' }).OS = os;
      const h = await bootDirectPlay();
      expect(findButton(h.host.tree, 'Playback speed')).not.toBeNull();
      expect(pillLabel(h.host.tree)).toBe('1×');
      expect(findSheet(h.host.tree)).toBeNull(); // closed = never mounted
      const sheet = openSheet(h);
      expect(sheet.props.visible).toBe(true);
      expect(sheet.props.selectedRate).toBe(1);
      h.host.unmount();
      mountedHost = null;
    }
  });

  it('the pill opens the sheet; selecting 1.5× dismisses it and tracks label + selection', async () => {
    const h = await bootDirectPlay();
    const pill = findButton(h.host.tree, 'Playback speed')!;
    (pill.props.onPress as () => void)();
    h.rerender();
    expect(findSheet(h.host.tree)!.props.visible).toBe(true);

    (findSheet(h.host.tree)!.props.onSelect as (rate: number) => void)(1.5);
    h.rerender();
    expect(findSheet(h.host.tree)).toBeNull(); // a selection dismisses the sheet
    expect(pillLabel(h.host.tree)).toBe('1.5×');
    expect(openSheet(h).props.selectedRate).toBe(1.5); // reopened: selection kept
  });

  it('selections clamp to the 0.5..3.0 native range and 1× clears the pill back', async () => {
    const h = await bootDirectPlay();
    const sheet = () => openSheet(h);
    const pick = (rate: number) => {
      (sheet().props.onSelect as (r: number) => void)(rate);
      h.rerender();
    };

    pick(99); // hostile out-of-range: the ladder UI never sends this, the
    expect(sheet().props.selectedRate).toBe(3); // JS clamp must not trust it
    expect(pillLabel(h.host.tree)).toBe('3×');
    pick(-4);
    expect(sheet().props.selectedRate).toBe(0.5);
    expect(pillLabel(h.host.tree)).toBe('0.5×');
    pick(1);
    expect(sheet().props.selectedRate).toBe(1);
    expect(pillLabel(h.host.tree)).toBe('1×');
  });

  it('a player recreation (ready event) never crushes the selection — state persists', async () => {
    const h = await bootDirectPlay();
    const pill = findButton(h.host.tree, 'Playback speed')!;
    (pill.props.onPress as () => void)();
    h.rerender();
    (findSheet(h.host.tree)!.props.onSelect as (rate: number) => void)(2);
    h.rerender();
    expect(pillLabel(h.host.tree)).toBe('2×');

    // Simulate the post-reload ready callback: the handler re-dispatches the
    // rate to the FRESH native instance (jest's dispatch is the no-op that
    // makes this arm observable only as state persistence — the dispatch
    // itself is proven at the bridge boundary test).
    const player = findPlayer(h.host.tree);
    (player!.props.onPlaybackEvent as (e: unknown) => void)({
      nativeEvent: { event: 'ready', currentTime: 0, duration: 600 },
    });
    await flush();
    h.rerender();
    expect(pillLabel(h.host.tree)).toBe('2×');
    expect(openSheet(h).props.selectedRate).toBe(2); // reopened after dismissal
  });
});

// ── S-ui-07: the 1 Hz tick is an island, sheets mount-gated ────────────────
// The finding: every native progress tick re-rendered the WHOLE screen. The
// cure: position lives in a `PlaybackTicker` leaf island (shared clock object
// behind a render-prop), and the six bottom sheets only mount while open.
// These tests pin the NEW observable shape — neutralizing either cure reddens
// one of them (a screen-level `currentTime` state puts SeekBar/SkipButton
// back in the raw tree with numbers; an always-mounted sheet breaks the
// closed=absent census).
describe('PlayerScreen — S-ui-07 tick isolation + mount-gated sheets', () => {
  const isSpeedSheet = (el: El): boolean =>
    'selectedRate' in el.props &&
    'visible' in el.props &&
    typeof el.props.onSelect === 'function';

  const tickOf = (h: ReturnType<typeof mount>) =>
    h.tickerElements()[0].props.tick as {
      get(): number;
      set(p: number): void;
    };

  it('the screen tree itself carries NO position-bearing readout', async () => {
    const h = await bootDirectPlay();
    // Raw screen tree: the bar and the skip buttons hide behind the island
    // render-prop, so they are NOT elements of the screen tree at all.
    expect(findSeekBar(h.host.tree)).toBeNull();
    expect(findEl(h.host.tree, (el) => el.type === SkipButton)).toBeNull();
    // Positive control (non-vacuity): the committed islands DO hold them.
    const islands = h.trees().slice(1);
    expect(islands.length).toBe(2); // skip layer + rail
    expect(findSeekBar(islands)).not.toBeNull();
    expect(findEl(islands, (el) => el.type === SkipButton)).not.toBeNull();
  });

  it('both islands run on ONE shared clock object', async () => {
    const h = await bootDirectPlay();
    const tickers = h.tickerElements();
    expect(tickers.length).toBe(2);
    expect(tickers[1].props.tick).toBe(tickers[0].props.tick);
  });

  it('the clock advances without a screen commit and paints on the next one', async () => {
    const h = await bootDirectPlay();
    const player = findPlayer(h.host.tree)!;
    (player.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 42.5, duration: 600 },
    });
    // publishPosition is synchronous on the clock…
    expect(tickOf(h).get()).toBe(42.5);
    // …the island has NOT committed yet (no screen rerender), so the
    // materialized SeekBar still shows the pre-tick position.
    expect(findSeekBar(h.trees())!.props.currentTime).not.toBe(42.5);
    h.rerender();
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(42.5);
  });

  it('a UI seek publishes through the same clock (no screen state)', async () => {
    const h = await bootDirectPlay();
    // Seed a real duration so the clamp arm is the live one.
    (findPlayer(h.host.tree)!.props.onProgress as (e: unknown) => void)({
      nativeEvent: { currentTime: 0, duration: 600 },
    });
    h.rerender();
    (findButton(h.host.tree, 'Forward 15 seconds')!.props.onPress as () => void)();
    expect(tickOf(h).get()).toBe(15); // ref + clock written at once
    h.rerender();
    expect(findSeekBar(h.trees())!.props.currentTime).toBe(15);
  });

  it('every sheet is ABSENT while closed and mounts visible on demand', async () => {
    const h = await bootDirectPlay();
    expect(findRailModal(h.host.tree, SyncPlayModal)).toBeNull();
    expect(findRailModal(h.host.tree, SubtitleTrackList)).toBeNull();
    expect(findRailModal(h.host.tree, AudioTrackList)).toBeNull();
    expect(findRailModal(h.host.tree, SleepTimerMenu)).toBeNull();
    expect(findQualityMenu(h.host.tree)).toBeNull();
    expect(findEl(h.host.tree, isSpeedSheet)).toBeNull();

    (findButton(h.host.tree, 'Sleep timer')!.props.onPress as () => void)();
    h.rerender();
    const menu = findRailModal(h.host.tree, SleepTimerMenu)!;
    expect(menu).not.toBeNull();
    expect(menu.props.visible).toBe(true);
  });

  it('hoist law: UIManager is a module import — no lazy require survives', () => {
    const src = fs.readFileSync(
      nodePath.resolve(__dirname, '..', 'PlayerScreen.tsx'),
      'utf8',
    );
    expect(src).not.toMatch(/require\(['"]react-native['"]\)/);
    expect(src).toMatch(/^import\s+\{[^}]*\bUIManager\b[^}]*\}\s+from\s+['"]react-native['"]/m);
    // The island wiring exists at the source level.
    expect(src).toContain('createPlaybackTick');
    expect(src).toContain('publishPosition');
  });
});

// S-mobile-once-55 (finding phlix-mobile-once-056): slide-gesture + aspect
// selector JS surface. Same law as the speed-sheet suite above: jest.setup's
// UIManager stub makes dispatchPlayerCommand a no-op, so NOTHING native is
// observable here — the bridge truth (both new arms are LIVE on the
// managers since S-mobile-once-55b) is pinned by
// NativeAudioSelectionBoundary.test.ts. This suite owns the responder LAW
// (what claims the gesture, what the live `volume` PROP does, what the
// pending arms store + state) and the aspect selector wiring.
describe('PlayerScreen — S-mobile-once-55 slide gestures + aspect selector', () => {
  type ResponderEv = {
    nativeEvent: { pageX: number; pageY: number; identifier: string };
  };
  const touch = (pageX: number, pageY: number, identifier = '0'): ResponderEv => ({
    nativeEvent: { pageX, pageY, identifier },
  });
  const layoutEvent = (width: number, height: number) => ({
    // The tests DRIVE the layout (no Dimensions dependence): the surface
    // adopts these numbers for every later classification.
    nativeEvent: { layout: { x: 0, y: 0, width, height } },
  });

  const surface = (tree: unknown): El | null =>
    findEl(tree, (el) => el.props.testID === 'edgeGestureSurface');
  const hudEl = (tree: unknown): El | null =>
    findEl(tree, (el) => el.props.testID === 'gestureHud');
  const noteEl = (tree: unknown): El | null =>
    findEl(tree, (el) => el.props.testID === 'nativeNote');

  const textOf = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    if (isEl(node)) return textOf(node.props.children);
    return '';
  };

  // The native element by structural shape (findPlayer's keying is identical);
  // `.volume` is THE observable of the right-half gesture.
  const nativeVolume = (tree: unknown): number | null => {
    const player = findEl(
      tree,
      (el) => 'startPosition' in el.props && typeof el.props.onProgress === 'function',
    );
    return player ? (player.props.volume as number) : null;
  };

  // The aspect sheet is inline in PlayerScreen's own module (lock-set law)
  // and unexported → unique prop shape: {visible, selected, onSelect} minus
  // the pickers' `tracks` and the quality sheet's `options`.
  const findAspectSheet = (tree: unknown): El | null =>
    findEl(
      tree,
      (el) =>
        'selected' in el.props &&
        'visible' in el.props &&
        !('tracks' in el.props) &&
        !('options' in el.props) &&
        typeof el.props.onSelect === 'function',
    );

  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  it('the gesture surface is a pure responder overlay — never a press handler', async () => {
    const h = await bootDirectPlay();
    const s = surface(h.host.tree);
    expect(s).not.toBeNull();
    expect(s!.props.onPress).toBeUndefined();
    expect(s!.props.activeOpacity).toBeUndefined();
    // Touch-start is NEVER claimed: a plain tap falls through to the chrome
    // toggle below (the double-tap-seek law is untouched by the overlay).
    expect((s!.props.onStartShouldSetResponder as () => boolean)()).toBe(false);
  });

  it('right-half vertical drag adjusts the LIVE volume prop and shows the HUD', async () => {
    const h = await bootDirectPlay();
    const s = surface(h.host.tree)!;
    const claim = s.props.onMoveShouldSetResponder as (e: ResponderEv) => boolean;
    const grant = s.props.onResponderGrant as (e: ResponderEv) => void;
    const move = s.props.onResponderMove as (e: ResponderEv) => void;
    const release = s.props.onResponderRelease as (e: ResponderEv) => void;

    (s.props.onLayout as (e: unknown) => void)(layoutEvent(400, 800));
    expect(nativeVolume(h.host.tree)).toBe(1); // the hardcoded 1.0 is now the DEFAULT

    // First sample seeds the origin and does NOT claim; 60px down in the
    // right half is vertical-dominant → the overlay takes the responder.
    expect(claim(touch(300, 700))).toBe(false);
    expect(claim(touch(300, 760))).toBe(true);

    // The grant applies the current position: drag DOWN lowers (1 − 60/800
    // quantised to hundredths = 0.93), and the HUD rides the right side.
    grant(touch(300, 760));
    h.rerender();
    expect(nativeVolume(h.host.tree)).toBe(0.93);
    expect(textOf(hudEl(h.host.tree))).toContain('🔊');
    expect(textOf(hudEl(h.host.tree))).toContain('93%');

    move(touch(300, 820)); // dy=120 → 0.85
    h.rerender();
    expect(nativeVolume(h.host.tree)).toBe(0.85);
    expect(textOf(hudEl(h.host.tree))).toContain('85%');

    release(touch(300, 820));
    h.rerender();
    expect(nativeVolume(h.host.tree)).toBe(0.85);
    // Volume rides the LIVE prop — nothing pending, so NO named refusal:
    expect(noteEl(h.host.tree)).toBeNull();
  });

  it('left-half vertical drag drives brightness — the arm is live, no refusal, value remembered', async () => {
    const h = await bootDirectPlay();
    const s = surface(h.host.tree)!;
    const claim = s.props.onMoveShouldSetResponder as (e: ResponderEv) => boolean;
    const grant = s.props.onResponderGrant as (e: ResponderEv) => void;
    const release = s.props.onResponderRelease as (e: ResponderEv) => void;

    (s.props.onLayout as (e: unknown) => void)(layoutEvent(400, 800));
    expect(claim(touch(100, 700))).toBe(false); // seed
    expect(claim(touch(100, 760))).toBe(true); // left half → brightness channel

    grant(touch(100, 760));
    h.rerender();
    // The first drag adopts the mid-range baseline (0.5) — no native read
    // exists to seed from — so 0.5 − 60/800 = 0.425 → quantised 0.43.
    expect(textOf(hudEl(h.host.tree))).toContain('🔅');
    expect(textOf(hudEl(h.host.tree))).toContain('43%');
    // Brightness is NOT the volume channel: the live prop must stay untouched.
    expect(nativeVolume(h.host.tree)).toBe(1);

    release(touch(100, 760));
    h.rerender();
    // S-mobile-once-55b graduated the arm: the dispatch passes the (empty)
    // roster guard into the jest UIManager stub — a no-op, so the LAW
    // observable here is the gesture completing with NO named refusal and
    // the session value remembered for the next drag.
    expect(noteEl(h.host.tree)).toBeNull();
  });

  it('sub-threshold and horizontal-dominant drags never claim — taps and rails keep their meaning', async () => {
    const h = await bootDirectPlay();
    const s = surface(h.host.tree)!;
    const claim = s.props.onMoveShouldSetResponder as (e: ResponderEv) => boolean;

    (s.props.onLayout as (e: unknown) => void)(layoutEvent(400, 800));
    expect(claim(touch(300, 700))).toBe(false); // seed
    expect(claim(touch(305, 715))).toBe(false); // dy=15 < threshold
    expect(claim(touch(400, 730))).toBe(false); // dx=100 vs dy=30: horizontal

    h.rerender();
    expect(nativeVolume(h.host.tree)).toBe(1); // nothing was applied
    expect(hudEl(h.host.tree)).toBeNull();
  });

  it('the aspect pill opens the sheet; a pick stores the mode, marks the pill, and dispatches live (no refusal)', async () => {
    const h = await bootDirectPlay();
    const sheet = () => findAspectSheet(h.host.tree)!;
    const pill = () => findButton(h.host.tree, 'Aspect ratio')!;
    const activeArm = () => (pill().props.style as unknown[])[1];

    // 'fit' is today's IMPLICIT native behavior → the default session value
    // cannot disagree with the bridge; the sheet is mounted-but-hidden.
    expect(sheet().props.visible).toBe(false);
    expect(sheet().props.selected).toBe('fit');
    expect(activeArm()).toBe(false); // inactive tint at default
    expect(noteEl(h.host.tree)).toBeNull();

    (pill().props.onPress as () => void)();
    h.rerender();
    expect(sheet().props.visible).toBe(true);

    (sheet().props.onSelect as (m: string) => void)('fill');
    h.rerender();
    expect(sheet().props.visible).toBe(false); // a pick dismisses (SpeedMenu law)
    expect(sheet().props.selected).toBe('fill');
    expect(activeArm()).not.toBe(false); // active tint marks the non-default stance
    expect(noteEl(h.host.tree)).toBeNull(); // arms live since 55b — no refusal

    (sheet().props.onSelect as (m: string) => void)('fit');
    h.rerender();
    expect(sheet().props.selected).toBe('fit');
    expect(activeArm()).toBe(false);
  });
});

// ── S-monce-030 (finding mobile-once-031): the scrub-preview wiring ────────
// The tile math + URL construction are pure and pinned in
// src/utils/__tests__/trickplay.test.ts; what THIS suite convicts is the
// screen-level contract: the fetched preview reaches the SeekBar's `trickplay`
// prop, and its ABSENT default (no rail / a live stream) leaves the prop null
// so the bar keeps the time-only display. The manager is the mocked seam, so
// no byte-lane fetch runs during a pass.
describe('PlayerScreen — S-monce-030 trickplay scrub-preview wiring', () => {
  const preview = {
    spriteUrl: 'https://srv.test/trickplay/m-1/sprite.jpg?exp=1&sig=a',
    sheet: {
      entries: [
        { time: 5, x: 2, y: 2 },
        { time: 15, x: 163, y: 2 },
      ],
      columns: 2,
      rows: 1,
      strideX: 161,
      strideY: 91,
      sheetWidth: 324,
      sheetHeight: 93,
    },
  };

  it('feeds the fetched preview into the SeekBar trickplay prop', async () => {
    mockTrickplayManager.getPreview.mockResolvedValue(preview);
    const h = await bootDirectPlay();
    // The manager was dialled for THIS item, and the resolved sheet is on the
    // bar (the island re-rendered with the new state after the flush).
    expect(mockTrickplayManager.getPreview).toHaveBeenCalledWith('m-1');
    expect(findSeekBar(h.trees())!.props.trickplay).toEqual(preview);
  });

  it('a null preview (no rail on this server) leaves the bar time-only', async () => {
    // The beforeEach default resolves getPreview → null; nothing overrides it.
    const h = await bootDirectPlay();
    expect(findSeekBar(h.trees())!.props.trickplay).toBeNull();
  });
});

// ── S-monce-045 (finding mobile-once-062): the chapter rail's screen feed ──
// The tick/skip GEOMETRY and the arrow law are pinned in
// src/__tests__/components/player/SeekBar.test.tsx; what THIS block convicts
// is the one-feeder contract: `chapters` rides the SAME playback-info response
// as the skip markers (no second request), reaches the SeekBar prop verbatim,
// and clears on a failed rail — a no-marker title keeps today's bar.
describe('PlayerScreen — S-monce-045 chapter rail feed', () => {
  afterEach(() => {
    mountedHost?.unmount();
    mountedHost = null;
  });

  const CHAPTERS = [
    { start_seconds: 0, end_seconds: 120, title: 'Opening' },
    { start_seconds: 120, end_seconds: 300, title: 'The Chase' },
    { start_seconds: 300, end_seconds: 590, title: 'Finale' },
  ];

  it('feeds playback-info chapters into the SeekBar chapters prop', async () => {
    mockMarkerManager.getPlaybackInfo.mockResolvedValue({
      item_id: 'm-test',
      intro_marker: null,
      outro_marker: null,
      chapters: CHAPTERS,
      audio_tracks: [],
      subtitle_tracks: [],
    });
    const h = await bootDirectPlay();
    expect(findSeekBar(h.trees())!.props.chapters).toEqual(CHAPTERS);
    // ONE feeder: the chapter rail cost ZERO extra requests — playback-info
    // is still dialled exactly once for the load.
    expect(mockMarkerManager.getPlaybackInfo).toHaveBeenCalledTimes(1);
  });

  it('the honest default (empty rail) keeps today\'s bar: chapters = []', async () => {
    // The beforeEach stub resolves chapters: [] — a no-marker title.
    const h = await bootDirectPlay();
    expect(findSeekBar(h.trees())!.props.chapters).toEqual([]);
  });

  it('a failed rail on the NEXT load clears the chapters (stale ticks must not linger)', async () => {
    mockMarkerManager.getPlaybackInfo.mockResolvedValue({
      item_id: 'm-test',
      intro_marker: null,
      outro_marker: null,
      chapters: CHAPTERS,
      audio_tracks: [],
      subtitle_tracks: [],
    });
    const h = await bootDirectPlay();
    expect(findSeekBar(h.trees())!.props.chapters).toEqual(CHAPTERS);
    // Item change re-runs the load effect (the cast-entry suite's itemId
    // idiom); this generation FAILS, and the catch arm must wipe the rail
    // alongside the skip markers.
    mockMarkerManager.getPlaybackInfo.mockRejectedValue(new Error('500'));
    const saved = mockReporterRouteParams.itemId;
    mockReporterRouteParams.itemId = 'm-2';
    try {
      h.rerender();
      await flush();
      h.rerender();
      expect(findSeekBar(h.trees())!.props.chapters).toEqual([]);
    } finally {
      mockReporterRouteParams.itemId = saved;
    }
  });
});
