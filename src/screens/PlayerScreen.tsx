/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/PlayerScreen.tsx
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Animated,
  Text,
  ActivityIndicator,
  requireNativeComponent,
  NativeSyntheticEvent,
  findNodeHandle,
  Alert,
  Platform,
  Dimensions,
  Modal,
  ScrollView,
  GestureResponderEvent,
  LayoutChangeEvent,
  UIManager,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { playbackManager } from '../api/PlaybackManager';
import { transcodeManager } from '../api/TranscodeManager';
import { markerManager } from '../api/MarkerManager';
// S-monce-030 (finding mobile-once-031): the OPTIONAL scrub-preview rail.
import { trickplayManager } from '../api/TrickplayManager';
import type { TrickplayPreview } from '../utils/trickplay';
import { libraryManager } from '../api/LibraryManager';
import type { PrepareHandle } from '../api/TranscodeManager';
import { usePlayerStore } from '../stores/usePlayerStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useAuthStore } from '../stores/useAuthStore';
import { StreamInfo, SubtitleTrack, Marker, Chapter } from '../types/playback';
import type { RootStackParamList } from '../types/navigation';
import type { QualitySelection, Rendition } from '@phlix/contracts';
import { AUTO_QUALITY } from '@phlix/contracts';
import { SeekBar } from '../components/player/SeekBar';
import PlaybackTicker, { createPlaybackTick, PlaybackTick } from '../components/player/PlaybackTicker';
import {
  classifyVerticalSwipe,
  createTapController,
  swipeChannel,
  TapController,
  type VerticalSwipe,
} from '../utils/doubleTapSeek';
import { SkipButton } from '../components/player/SkipButton';
// S-monce-045 (finding mobile-once-062): the countdown sheet that replaces the
// silent autoplay replace() at track end.
import { AutoplayCountdownSheet } from '../components/player/AutoplayCountdownSheet';
import { QualityMenu } from '../components/player/QualityMenu';
import { AudioTrackList } from '../components/player/AudioTrackList';
import { SubtitleTrackList } from '../components/player/SubtitleTrackList';
import { SleepTimerMenu, SleepTimerDisplay, useSleepTimer } from '../components/player/SleepTimer';
import { CastButton, useCastLauncher } from '../components/cast/CastButton';
import { castSourceUrl } from '../components/cast/castSource';
import { notificationService } from '../services/NotificationService';
import { fireHaptic } from '../utils/haptics';
import { useCellularConnection } from '../utils/useCellularConnection';
import { absolutizeApiPath, apiErrorMessage } from '../api/client';
import {
  buildQualityOptions,
  resolveQualityUrl,
  seedQualitySelection,
  activeQualityLabel,
} from '../components/player/quality';
import { ErrorView } from '../components/ui/ErrorView';
import CloseGlyph from '../components/ui/CloseGlyph';
import { useSheetBottomPad } from '../components/ui/ModalSheet';
import { downloadService } from '../services/DownloadService';
import { playbackProgressReporter } from '../services/PlaybackProgressReporter';
import type { AspectMode, PlaybackEvent, PhlixPlayerViewProps, PhlixPlayerCommandName } from '../native/types';
import {
  ASPECT_MODES,
  ASPECT_MODE_LABELS,
  PHLIX_PLAYER_COMMANDS,
  PHLIX_PLAYER_PENDING_COMMANDS,
  SUBTITLE_FONT_SIZE_OPTIONS,
  SUBTITLE_OFFSET_MAX,
} from '../native/types';
import { normalizeSubtitleDelaySeconds } from '../native/subtitleDelay';
import {
  syncPlayService,
  type PlaybackCommand,
  type SyncPlayGroup,
  type SyncPlayMember,
  type SyncPlayQueueEntry,
  type SyncPlayChatMessage,
} from '../syncplay/SyncPlayService';
// MW-123: the StyleSheet in this file reads the token family (see
// src/theme/tokens.ts for the law; ESLint pins it).
import { colors } from '../theme/tokens';
import {
  clampSeekSeconds,
  stepSeekSeconds,
  syncReanchorTargetSeconds,
} from '../syncplay/wireUnits';
import { describeSyncPlayError } from '../syncplay/syncplayErrors';
import { useSyncplayStore } from '../store/syncplayStore';
import { resolveNextEpisodeId } from '../utils/autoplayNextEpisode';
// S-mobile-once-07 (finding mobile-once-005): continuous album play — the
// music queue store owns the 'ended' advance for a queued track, and the
// sibling-track walk is the no-queue fallback on the /music rail.
import {
  useQueueStore,
  nextUserIndex,
  prevUserIndex,
} from '../stores/useQueueStore';
import { resolveNextTrackId } from '../utils/albumTrackWalk';
// S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
// audio/subtitle languages seed the track picks — pure matcher shared with
// the download sheet (same idiom as the pure sibling components/player/quality.ts).
import { seedTrackForLanguage } from '../utils/trackLanguage';
import {
  memberJoinedNotice,
  memberLeftNotice,
  hostChangedNotice,
  queueUpdatedNotice,
} from './syncplayNoticeCopy';
import { SyncPlayModal, SyncPlayOverlay } from '../components/syncplay';
// S-mui-007 (finding mobile-ui-008): the text-scale CEILING law — the fixed
// height player chrome (44pt glyph circles, top-bar/pill labels) carries the
// bounded multiplier as a prop so large text never blows past the geometry
// (src/utils/textScalePolicy.ts). Body copy stays fully scalable by design.
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../utils/textScalePolicy';

/** Window in which an identical SyncPlay failure is Alerted once, not per
 * frame (review mobile__casualgamer m12). Distinct failures are unaffected. */
const ERROR_ALERT_COALESCE_MS = 5000;

/** How long a membership announcement (joined/left/host) rides the SyncPlay
 * overlay before the line falls back to the connection rail / member
 * count (MW-101 — the rails were write-only: no viewer ever saw a
 * departure, a arrival, or the fact that the party socket had dropped). */
const MEMBERSHIP_NOTICE_MS = 4000;

/** S-mobile-once-55 (finding phlix-mobile-once-056): how long the level pill
 * rides the screen after a slide gesture ends. */
const GESTURE_HUD_FADE_MS = 500;
/** How long a staged-arm named-refusal note rides (same family as the
 * membership notice — a one-shot explanation, not a persistent banner). */
const NATIVE_NOTE_MS = 4000;
const BRIGHTNESS_UNARMED_NOTE =
  'Brightness remembered — the native brightness arm is not live on this build';
const ASPECT_UNARMED_NOTE =
  'Aspect choice remembered — the native video-gravity arm is not live on this build';

// M-MOBILE-90 (review mobile__crossfe Minor 17): the local
// `NativePhlixPlayerProps` shadow — every event typed `any`, duplicating what
// src/native/types.ts already ships — is deleted; the screen now consumes the
// canonical PhlixPlayerViewProps (NativeSyntheticEvent-typed handlers, style).
// The ref seam is the requireNativeComponent typing gap (v0.85 has no ref in
// the generated component type), kept as an explicit local intersection.
type PhlixPlayerComponentProps = PhlixPlayerViewProps & {
  ref?: React.RefObject<any>;
};

// Native player component - only works when native module is properly linked
let PhlixPlayerView: React.ComponentType<PhlixPlayerComponentProps> | null = null;
try {
  PhlixPlayerView = requireNativeComponent('PhlixPlayerView');
} catch {
  console.warn('PhlixPlayerView native module not available, using placeholder');
}

// Helper to dispatch commands to the native player view. `command` is typed
// against PHLIX_PLAYER_COMMANDS (src/native/types.ts) — the honest surface
// both managers implement — so a fabricated command name cannot compile, and
// NativeAudioSelectionBoundary.test.ts asserts the surface against the real
// iOS/Android bridge sources at runtime. Under the new architecture the bridge
// routes each command to the manager method by name with the view's reactTag
// prepended (S-native-01: every iOS RCT_EXTERN_METHOD now takes `reactTag:`).
//
// S-mobile-once-10 (finding mobile-once-010) provisioned the typed surface
// with PENDING names (interface ahead of native legs); S-mobile-once-10b
// landed setAudioTrack on both bridges and emptied the roster; S-mobile-once-
// 55 re-staged setBrightness + setVideoGravity for its companion native step
// S-mobile-once-55b, which landed the arms and returned the roster to EMPTY.
// The mechanism stays: a pending command is a programming error to dispatch — no
// manager has a branch for it, so the call would vanish into the bridge. Fail
// loudly instead of silently no-op; the next staged name rides this guard.
const dispatchPlayerCommand = (
  ref: React.RefObject<any>,
  command: PhlixPlayerCommandName,
  args?: any[],
) => {
  if (PHLIX_PLAYER_PENDING_COMMANDS.includes(command)) {
    throw new Error(
      `dispatchPlayerCommand: '${command}' is declared on the player interface but not yet ` +
        'implemented on the native bridges (see PHLIX_PLAYER_PENDING_COMMANDS). ' +
        'Dispatching it would be silently dropped — graduate it in its owning native step first.',
    );
  }
  if (ref.current) {
    const nodeHandle = findNodeHandle(ref.current);
    if (nodeHandle) {
      // The RN typed surface wants a NUMERIC command id (legacy bridge); the
      // new architecture dispatches by NAME (S-native-01) — S-ui-07 hoisted
      // the module-scope require into a typed import, so name the string
      // dispatch explicitly here instead of losing it to `any`.
      const dispatch = UIManager.dispatchViewManagerCommand as unknown as (
        reactTag: number,
        commandName: string,
        commandArgs?: unknown[],
      ) => void;
      dispatch(nodeHandle, command, args);
    }
  }
};

/**
 * S-mobile-once-55 (finding phlix-mobile-once-056): dispatch a STAGED command
 * only once its native arms have graduated (the name left
 * PHLIX_PLAYER_PENDING_COMMANDS). While pending the call returns false and
 * NOTHING is dispatched (dispatchPlayerCommand would throw by law); the UI
 * still holds the user's choice and shows the named-refusal note. When
 * S-mobile-once-55b landed the arms and removed the names from the roster —
 * these call-sites went live with zero further JS edits, exactly as staged. The names are
 * referenced through the typed map — never as a quoted literal inside a
 * dispatchPlayerCommand call — so NativeAudioSelectionBoundary's static
 * "pending names must not ship as call-sites" scan keeps its teeth.
 */
const dispatchStagedPlayerCommand = (
  ref: React.RefObject<any>,
  command: PhlixPlayerCommandName,
  args: any[],
): boolean => {
  if (PHLIX_PLAYER_PENDING_COMMANDS.includes(command)) {
    return false;
  }
  dispatchPlayerCommand(ref, command, args);
  return true;
};

// S293: SyncPlay wire positions are MILLISECONDS (phlix-syncplay SPEC.md:91).
// The internal playback clock (currentPositionRef / the S-ui-07 tick) is
// SECONDS — convert at the SEND boundary only; the seconds clock and the
// native player keep seconds.
const toSyncPlayPositionMs = (seconds: number): number => seconds * 1000;

// S-mobile-once-12 (finding phlix-mobile-once-012): playback-speed menu.
// The bridge gained a REAL cross-platform `setPlaybackRate` arm (iOS
// AVPlayer.rate, Android Media3 PlaybackParameters), so the UI now exposes
// the 0.5x..3x ladder. The sheet lives INLINE in this file on purpose: the
// step's lock set is {types.ts, PlayerScreen.tsx} and components/player/*
// files belong to sibling lanes — QualityMenu.tsx is the shape template,
// not an edit target.
const SPEED_OPTIONS: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const formatPlaybackRate = (rate: number): string => `${rate}×`;

const SpeedMenu: React.FC<{
  visible: boolean;
  selectedRate: number;
  onSelect: (rate: number) => void;
  onClose: () => void;
}> = ({ visible, selectedRate, onSelect, onClose }) => {
  // M-MOBILE-81: the content view swallows touches (onStartShouldSetResponder)
  // so taps inside the sheet never fall through to the scrim-close.
  const sheetBottomPad = useSheetBottomPad();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.speedScrim}
        activeOpacity={1}
        onPress={onClose}
      >
        <View
          style={[styles.speedSheet, { paddingBottom: sheetBottomPad }]}
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.speedSheetHeader}>
            <Text style={styles.speedSheetTitle}>Playback speed</Text>
            <CloseGlyph
              onPress={onClose}
              accessibilityLabel="Close playback speed menu"
            />
          </View>
          <ScrollView style={styles.speedList}>
            {SPEED_OPTIONS.map((rate) => {
              const isSelected = rate === selectedRate;
              return (
                <TouchableOpacity
                  key={rate}
                  style={styles.speedRow}
                  onPress={() => onSelect(rate)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Speed ${formatPlaybackRate(rate)}`}
                >
                  <Text style={styles.speedRowText}>
                    {formatPlaybackRate(rate)} {isSelected ? '✓' : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

// S-mobile-once-55 (finding phlix-mobile-once-056): aspect-fill selector.
// Same inline-sheet shape as SpeedMenu (lock-set law: components/player/*
// belongs to sibling lanes). The rows set the session AspectMode and fire the
// setVideoGravity command via the onSelect callback — LIVE since 55b
// graduated the arm; selectAspect still routes the roster guard, so a
// future re-stage stores the choice and shows the named-refusal note
// (see selectAspect).
const AspectMenu: React.FC<{
  visible: boolean;
  selected: AspectMode;
  onSelect: (mode: AspectMode) => void;
  onClose: () => void;
}> = ({ visible, selected, onSelect, onClose }) => {
  const sheetBottomPad = useSheetBottomPad();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.speedScrim}
        activeOpacity={1}
        onPress={onClose}
      >
        <View
          style={[styles.speedSheet, { paddingBottom: sheetBottomPad }]}
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.speedSheetHeader}>
            <Text style={styles.speedSheetTitle}>Aspect ratio</Text>
            <CloseGlyph
              onPress={onClose}
              accessibilityLabel="Close aspect ratio menu"
            />
          </View>
          <ScrollView style={styles.speedList}>
            {ASPECT_MODES.map((mode) => {
              const isSelected = mode === selected;
              return (
                <TouchableOpacity
                  key={mode}
                  style={styles.speedRow}
                  onPress={() => onSelect(mode)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`Aspect ${ASPECT_MODE_LABELS[mode]}`}
                >
                  <Text style={styles.speedRowText}>
                    {ASPECT_MODE_LABELS[mode]} {isSelected ? '✓' : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

/**
 * S407 NAMED REFUSAL (audio tracks) — RETIRED by S-mobile-once-10b (finding
 * mobile-once-010). S-mobile-once-10 staged this deferral: the typed bridge
 * interface declared `setAudioTrack` while NEITHER manager implemented it, so
 * the picker persisted the choice and stated the refusal visibly (the retired
 * AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE copy). This step landed both native
 * arms (iOS selectMediaOption on the audible AVMediaSelectionGroup / Android
 * Media3 setTrackSelectionOverride) and the dispatch call site below;
 * NativeAudioSelectionBoundary.test.ts now pins the LIVE contract. The
 * selection stays per loaded title (the rails reset on every media load —
 * no account persistence; that scoping law survives the graduation).
 */

/**
 * P5-S5 (w36L4-MAJOR-1 cure): detect the server's playback-lane access denials —
 * 403 `access.scheduled` and 429 `stream.limit_exceeded` — and map them to a
 * friendly Alert sentence. Returns { isAccessError, message } when detected,
 * otherwise null.
 *
 * Wire-contract law: the STABLE registered error CODE (phlix-contracts
 * dist/error-codes.json) is the primary key; the server's English `error`
 * text is a legacy fallback for pre-code servers only. Same code-primary /
 * text-fallback shape as @phlix/ui's src/pages/playerErrors.ts.
 *
 * Provenance of the frozen bytes (server, at this wave's tips):
 *  - 403: src/Server/Http/Middleware/AccessScheduleMiddleware.php :112/:122/:130
 *    ->error(403, 'access.scheduled', 'AccessScheduled', ['message' => …])
 *    (Response::error renders {error: <message>, code: <code>, …extra}).
 *  - 429: src/Server/Http/Middleware/StreamLimitMiddleware.php :139 and
 *    src/Server/Http/FastPath/PreRouterFastPaths.php :599-606 both emit
 *    {error:'StreamLimitExceeded', code:'stream.limit_exceeded', …}.
 *
 * History: the original arm strict-matched `error === 'AccessSchedule'` — a
 * byte string NO server ever emitted (the middleware ships 'AccessScheduled'),
 * so the friendly access-denied Alert was a born-broken dead branch. The cure
 * keys on the code and keeps the EXACT server text as the only legacy match.
 */
function detectAccessStreamError(error: unknown): { isAccessError: boolean; message: string } | null {
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as {
      response?: { status?: number; data?: { error?: string; code?: string } };
    };
    const status = axiosError.response?.status;
    const data = axiosError.response?.data;
    // 403 access schedule — code is the contract; 'AccessScheduled' is the
    // server's exact legacy message text (fallback for payloads without code).
    if (status === 403 && (data?.code === 'access.scheduled' || data?.error === 'AccessScheduled')) {
      return { isAccessError: true, message: 'Playback blocked by access schedule. Try again during allowed hours.' };
    }
    // 429 stream limit — same code-primary / legacy-text-fallback law.
    if (status === 429 && (data?.code === 'stream.limit_exceeded' || data?.error === 'StreamLimitExceeded')) {
      return { isAccessError: true, message: 'Stream limit reached. Stop another stream to continue watching.' };
    }
  }
  return null;
}

/**
 * S-ui-18 (phlix-mobile-ui-022): dedicated marker for locally-played media.
 * A downloaded file plays from disk — it is NOT an HTTP direct-play source,
 * but `StreamInfo.protocol` (src/types/playback.ts) only admits the network
 * values 'hls' | 'http', so the local synthesis in loadPlaybackInfo carries
 * this PlayerScreen-owned `isLocal` flag instead of mislabelling the disk
 * path as network transport. The flag rides the StreamInfo object itself (no
 * parallel state to desync): every source replacement — transcode fallback,
 * quality swap, fresh load — retires it automatically. The transcode-fallback
 * gate in handlePlayerError refuses to fire for a local StreamInfo: a broken
 * download must surface its error, never round-trip to the server's
 * transcode lifecycle behind an "Offline" badge.
 */
interface LocalMarkedStream extends StreamInfo {
  readonly isLocal: true;
}

const isLocalStreamInfo = (info: StreamInfo | null): boolean =>
  (info as LocalMarkedStream | null)?.isLocal === true;

const PlayerScreen: React.FC = () => {
  // MW-014 (review mobile__crossfe): typed by the GLOBAL RootStackParamList
  // — 'Player' is registered on the root stack (RootNavigator.tsx:530). The
  // deleted local twin duplicated the identical shape and could drift from
  // the navigator without any compiler noticing; the E8 additive live
  // fields (streamUrl/liveTitle) now ride the single declaration in
  // src/types/navigation.ts:20-25.
  const route = useRoute<RouteProp<RootStackParamList, 'Player'>>();
  const navigation = useNavigation();
  // S-mui-029 (finding mobile-ui-037): `autoPlayStart` is the ROOM's playback
  // verdict carried across a SyncPlay media change (the group-follow replace()
  // below is its only writer). When present it outranks the personal Autoplay
  // setting for this mount — the party owns playback while a group is live
  // (M-MOBILE-15 law), and a paused room must not flash playing-then-paused
  // on its new title. Absent everywhere else: M-MOBILE-01 holds unchanged.
  const { itemId, startPosition = 0, streamUrl: directStreamUrl, liveTitle, autoPlayStart } =
    route.params;
  // E8: live-stream mode is driven SOLELY by a present `streamUrl` param — the
  // existing itemId playback path is untouched when this is absent.
  const isLiveStream = typeof directStreamUrl === 'string' && directStreamUrl !== '';

  // M-MOBILE-44: the chrome never said WHAT is playing. Live streams carry
  // their display title as a route param (liveTitle — previously dead copy);
  // on-demand titles are resolved in-player from itemId so no caller has to
  // thread the string through every navigate() site. Fail-soft: an offline
  // download or a failed lookup simply renders no title, never an error.
  const [mediaTitle, setMediaTitle] = useState<string | null>(liveTitle ?? null);
  // S-mobile-once-16: the row's cast entry hands the Cast screen the same
  // poster the detail page shows — captured from the ONE title read below (no
  // extra wire call; the live lane stays read-free, M-MOBILE-15 law holds).
  const [castPoster, setCastPoster] = useState<string | undefined>(undefined);
  // S-mobile-once-07 (finding mobile-once-005): the boot title read already
  // fetches the detail row — capture its TYPE so the 'ended' seam can pick the
  // right resolver (track → the /music sibling walk, everything else → the
  // episode walk) with ZERO new wire reads (M-MOBILE-15 read discipline).
  // Declared here: the boot effect below is its writer, the advance seam is
  // its reader.
  const autoplayItemTypeRef = useRef<string | null>(null);
  useEffect(() => {
    if (liveTitle || isLiveStream || !itemId) return undefined;
    // S-mobile-once-07: a new item re-arms the type capture — a stale 'track'
    // from the previous item must not route the next 'ended' into the music
    // walk.
    autoplayItemTypeRef.current = null;
    let cancelled = false;
    Promise.resolve()
      .then(() => libraryManager.getMediaItem(itemId))
      .then((item) => {
        if (!cancelled && item) {
          if (typeof item.type === 'string' && item.type) {
            autoplayItemTypeRef.current = item.type;
          }
          if (typeof item.name === 'string' && item.name) {
            setMediaTitle(item.name);
          }
          if (typeof item.poster_url === 'string' && item.poster_url) {
            setCastPoster(item.poster_url);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [itemId, liveTitle, isLiveStream]);

  // MW-107 (review mobile__gameux #7): the chrome's geometry must come from
  // the LIVE safe-area insets, not hardcoded edges. The status bar is hidden
  // in this fullScreenModal, so the insets are all the chrome has to stand
  // on — and they rotate: in landscape the cutout lands on the leading/
  // trailing edge (M-MOBILE-39 lesson: never assume the notch sits at the
  // top), which the old fixed 20pt paddings ignored entirely.
  const insets = useSafeAreaInsets();

  // Player state
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(true);
  // S-ui-07: the 1 Hz native position is NOT screen state anymore. It lives in
  // a plain observable tick that PlayerScreen publishes into synchronously;
  // only the PlaybackTicker islands (skip buttons + seek bar) subscribe, so a
  // progress tick re-renders a handful of elements instead of the whole
  // screen. currentPositionRef remains the synchronous live clock readers
  // (sync-play anchors, quality swaps, resume reports) use.
  const currentPositionRef = useRef(startPosition);
  const tickRef = useRef<PlaybackTick | null>(null);
  if (!tickRef.current) {
    tickRef.current = createPlaybackTick(startPosition);
  }
  const tick = tickRef.current;
  const publishPosition = useCallback((position: number) => {
    currentPositionRef.current = position;
    tickRef.current?.set(position);
  }, []);
  // G3 finding 1: the position the native player (re)starts from. Seeded from the
  // route param on mount, then re-pointed at the LIVE playback position on every
  // quality swap so swapping `src` resumes near the current spot instead of
  // restarting from 0 / the mount-time position.
  const [playerStartPosition, setPlayerStartPosition] = useState(startPosition);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  // C17 (review mobile__gameux): live mirrors of duration/isPlaying so the
  // resume reporter can read truth at event boundaries (forced pause report,
  // unmount flush) without stale closures — same pattern as currentPositionRef.
  const durationRef = useRef(0);
  /** m12 — per-failure Alert timestamps (identical code+sentence inside the
   * coalescing window are logged, not stacked). */
  const errorAlertTimesRef = useRef<Map<string, number>>(new Map());
  // MW-101: the transient membership sentence shown on the overlay pill.
  const [membershipNotice, setMembershipNotice] = useState<string | null>(null);
  const membershipNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPlayingRef = useRef(false);
  // E4: offline-mode flag — true when playing a local downloaded file. Surfaces
  // a small "Offline" badge in the top bar.
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  // M3 (deferred lane): live cellular verdict for the data-plan banner — the
  // viewer can now SEE that playback is spending mobile data (the old app
  // had no network-type API at all, which is why the Wi-Fi-only setting was
  // removed as theater in M-MOBILE-01). Downloads have the hard gate; a video
  // in progress must never be killed mid-watch, so the player guards with a
  // NOTICE, not a block.
  const onCellular = useCellularConnection();

  // ── M14 (deferred lane): the playback-notification methods on
  // notificationService were DEAD code (zero call sites). Wired here to the
  // native 'play'/'pause'/'ended' events; the enableNotifications setting is
  // what makes the toggle real for this lane too. Android gets the ongoing
  // LOW-importance notification; media3 AudioFocus + wake mode are set on the
  // native side (PhlixPlayerView.kt).
  //
  // S-mnative-015 (finding mobile-native-015) closes the companion follow-up
  // this comment used to disclose: the media-session surface is LIVE on both
  // platforms — Android's media3 MediaSessionService (lock-screen /
  // notification card + remote control + the headphone-unplug stop that was
  // finding 017) and iOS's MPNowPlayingInfoCenter + MPRemoteCommandCenter —
  // fed by the setNowPlaying forward below. That surface is the SYSTEM's card;
  // the notifee lane here stays the app's own in-app ongoing notification, and
  // it remains Android-only for the reason Review Major 2 cured: a bare notifee
  // displayNotification on iOS posts a REAL UNUserNotificationCenter banner (the
  // ongoing/channelId fields are Android-only; presentation is not) and
  // requestPermissions() prompts the OS at first play — so iOS would get a
  // permission alert plus a "Now Playing"/"Paused" banner on every transition
  // ON TOP of its now-live lock-screen card. The Platform guard below stays
  // load-bearing, and Jest pins BOTH platforms (PlayerScreen.test.tsx): the
  // iOS no-display pin measured red pre-cure.
  const playbackNotifAskedRef = useRef(false);
  const playbackNotifVisibleRef = useRef(false);
  // Review Minor 2 cure: generation counter for the in-flight first-ask.
  // Every transition after the requestPermissions() prompt opened bumps it,
  // so a late grant resolve may only display while its generation is still
  // current — pausing during the OS prompt used to resurrect a "Now Playing"
  // banner for paused media (the pending .then only re-read visibleRef, which
  // the pause arm never clears).
  const playbackNotifGenRef = useRef(0);
  const updatePlaybackNotification = useCallback((playing: boolean) => {
    if (Platform.OS !== 'android') {
      return; // M14 is an Android-only lane until NowPlaying lands (see above)
    }
    if (!useSettingsStore.getState().enableNotifications) {
      return; // toggle OFF == no playback notification, same doctrine as downloads
    }
    const title = mediaTitle ?? 'Phlix';
    if (playing) {
      playbackNotifVisibleRef.current = true;
      if (playbackNotifAskedRef.current) {
        notificationService.showPlaybackNotification(title, true);
        return;
      }
      // M-MOBILE-72 doctrine: ask at the first moment the notification matters.
      playbackNotifAskedRef.current = true;
      const generation = ++playbackNotifGenRef.current;
      notificationService
        .requestPermissions()
        .then((granted) => {
          if (
            granted &&
            playbackNotifVisibleRef.current &&
            playbackNotifGenRef.current === generation
          ) {
            notificationService.showPlaybackNotification(title, true);
          }
        })
        .catch(() => undefined);
      return;
    }
    playbackNotifGenRef.current += 1; // void any in-flight first-ask resolve
    if (playbackNotifVisibleRef.current) {
      notificationService.showPlaybackNotification(title, false);
    }
  }, [mediaTitle]);
  const dismissPlaybackNotification = useCallback(() => {
    if (!playbackNotifVisibleRef.current) {
      return;
    }
    playbackNotifVisibleRef.current = false;
    notificationService.cancelPlaybackNotification();
  }, []);
  useEffect(
    () => () => {
      // Screen teardown (back / autoplay replace / app quit) must not leave a
      // stale ongoing "Now Playing" behind.
      if (playbackNotifVisibleRef.current) {
        playbackNotifVisibleRef.current = false;
        notificationService.cancelPlaybackNotification();
      }
    },
    [],
  );

  // ── E3: transcode lifecycle ──────────────────────────────────────────────
  const [preparingTranscode, setPreparingTranscode] = useState(false);
  const [transcodeProgress, setTranscodeProgress] = useState(0);
  // Guards against falling back to transcode more than once per load.
  const transcodeAttempted = useRef(false);
  // S-mnative-034 (finding mobile-native-036): one signed-URL re-mint retry
  // per error generation (a generation spans one load — reset alongside
  // transcodeAttempted in loadPlaybackInfo). The first direct-play failure
  // re-mints via the resolveStreamUrl seam and retries once; the transcode
  // fallback is only spent after that retry fails.
  const remintAttempted = useRef(false);
  // Active prepare handle so we can cancel polling on unmount / re-load.
  const prepareHandleRef = useRef<PrepareHandle | null>(null);
  // S-mdata-038 (finding mobile-data-034): the SETTLED fallback handle, kept
  // so a mid-play master expiry (the signed HLS master itself 404/403s once
  // its TTL passes) can re-stamp fresh bytes through the rePrepare() seam
  // instead of sticking the error until remount. Guarded by the one-shot
  // below — same per-load generation law as remintAttempted/transcodeAttempted
  // (an "expiry episode" is one load generation; a second expiry error after
  // the single cure surfaces rather than storming the server).
  const masterHandleRef = useRef<PrepareHandle | null>(null);
  const hlsRemintAttempted = useRef(false);

  // ── E3: markers (SECONDS) ────────────────────────────────────────────────
  const [introMarker, setIntroMarker] = useState<Marker | null>(null);
  const [outroMarker, setOutroMarker] = useState<Marker | null>(null);
  // ── S-monce-045 (finding mobile-once-062): the typed chapter rail ────────
  // Fed by the SAME playback-info call as the skip markers (loadMarkers is the
  // one feeder — no second request). Empty is today's surface: a no-marker
  // title, a live stream (markers never load) or a failed rail renders a bar
  // with no ticks and no arrows.
  const [chapters, setChapters] = useState<Chapter[]>([]);
  // ── S-monce-030: the item's trickplay sheet for the scrub band ───────────
  // Null is the whole degradation story: no rail on this server, an unreadable
  // sheet, a live stream or a fetch that failed all leave the SeekBar on its
  // time-only preview (the prop is simply absent, so the band renders nothing).
  const [trickplayPreview, setTrickplayPreview] = useState<TrickplayPreview | null>(
    null,
  );

  // ── S-mui-026 (finding mobile-ui-034): measured top-bar height ───────────
  // The skip cluster used to park at `insets.top + 60` — a FIXED assumption
  // that the bar is exactly one 44pt row (8 crown + 44 + 8 gap). The
  // M-MOBILE-14 degradation law lets the right cluster WRAP, and the bar
  // grows downward a second row (the ✕ top-aligns); the pills then landed
  // ON the chrome. The bar reports its height via onLayout and the cluster
  // rides below the measured bottom edge. The reported height already
  // carries the bar's own crown padding (insets.top + 8), so
  // `measured + 8` reproduces the old 60 geometry for a single-row bar and
  // follows the wrap for a taller one.
  const [topBarHeight, setTopBarHeight] = useState<number | null>(null);
  const handleTopBarLayout = useCallback((event: LayoutChangeEvent) => {
    const h = event.nativeEvent.layout.height;
    setTopBarHeight((prev) => (prev === h ? prev : h));
  }, []);

  // ── G3: quality selection (ABR ladder) ───────────────────────────────────
  // Variants become available once a transcode job resolves (server A7). Auto =
  // native ABR on the multi-variant master; a pinned rung plays that rung's own
  // media playlist. `defaultQuality` (persisted setting) seeds the pick.
  const defaultQuality = useSettingsStore((state) => state.defaultQuality);
  const setDefaultQuality = useSettingsStore((state) => state.setDefaultQuality);
  // M-MOBILE-01 (review mobile__casualgamer): the Autoplay setting used to be
  // theater — persisted, rendered, read by nothing while the view below
  // hardcoded autoPlay={true}. It now owns the native start-immediately prop
  // (default ON == the old hardcoded truth; flipping it means manual start).
  const autoplayEnabled = useSettingsStore((state) => state.autoplay);
  // S-mnative-018 (finding mobile-native-019): the Home-button PiP parity
  // switch. The iOS view used to claim canStartPictureInPictureAutomatically
  // FromInline unconditionally (press Home → the tile floats) while Android's
  // onHostPause paused — opposite postures, undocumented. The owner ruling
  // (n22) keeps the shipped iOS default (true) and gates it behind this
  // setting; false pauses on background for Android parity. The value rides the
  // native prop on both platforms — Android's manager has no @ReactProp for it
  // and RN drops it inertly; the Settings row that reaches it is iOS-gated.
  const autoPictureInPicture = useSettingsStore((state) => state.autoPictureInPicture);
  const [qualityVariants, setQualityVariants] = useState<Rendition[]>([]);
  const [qualityMasterUrl, setQualityMasterUrl] = useState('');
  const [selectedQuality, setSelectedQuality] = useState<QualitySelection>(AUTO_QUALITY);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  // S-ui-07: the ladder rebuild and the marker bound-pairs were recomputed on
  // EVERY render (including the old per-second position ticks). Memoized so
  // the menu/skip elements keep stable prop identities while nothing relevant
  // changed.
  const qualityOptions = useMemo(
    () => buildQualityOptions(qualityVariants, qualityMasterUrl),
    [qualityVariants, qualityMasterUrl],
  );
  const introMarkerBounds = useMemo(
    () => (introMarker ? { start: introMarker.start_seconds, end: introMarker.end_seconds } : null),
    [introMarker],
  );
  const outroMarkerBounds = useMemo(
    () => (outroMarker ? { start: outroMarker.start_seconds, end: outroMarker.end_seconds } : null),
    [outroMarker],
  );

  // ── E3 + S407: track rails — ONE source of truth: the player store ───────
  // S407 killed the dead local mirrors that used to sit here: the pickers read
  // the SAME store lists the buttons gate on and the subtitleUrl find() resolves
  // against (feeding the modal a different list was the CC-button/picker duality
  // bug — the button appeared while the picker stayed empty). Never reintroduce
  // a parallel list.
  const subtitleTracksState = usePlayerStore((state) => state.subtitleTracks);
  const selectedSubtitleId = usePlayerStore((state) => state.currentSubtitleTrackId);
  const setSelectedSubtitleId = usePlayerStore((state) => state.setCurrentSubtitleTrackId);
  const [showSubtitlePicker, setShowSubtitlePicker] = useState(false);

  const audioTracksState = usePlayerStore((state) => state.audioTracks);
  const selectedAudioTrackId = usePlayerStore((state) => state.currentAudioTrackId);
  const setSelectedAudioTrackId = usePlayerStore((state) => state.setCurrentAudioTrackId);
  const [showAudioPicker, setShowAudioPicker] = useState(false);

  // ── S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
  // languages are now READ. SettingsScreen persisted them (mirroring the
  // server's preferred_audio_language/preferred_subtitle_language) and no
  // playback code consumed them — pure theater. The rails above seed from
  // them the moment they land without a user choice (see loadMarkers and the
  // effect below); a non-matching preference falls back exactly as before
  // (subtitle Off, audio on the server-promoted default row).
  const defaultSubtitleLanguage = useSettingsStore(
    (state) => state.defaultSubtitleLanguage,
  );
  const defaultAudioLanguage = useSettingsStore(
    (state) => state.defaultAudioLanguage,
  );
  // The language pair already seeded for THESE rails. The rail setters hand
  // out fresh arrays on every load, so the token resets with each load; while
  // it matches the current pair, the seeding effect runs at most once per
  // (rails, language) state — a deliberate user pick (or an explicit Off)
  // inside one load is never silently re-seeded over.
  const seededLanguagesRef = useRef<[string, string] | null>(null);
  // Mirror of selectedAudioTrackId for the 'ready' re-arm — the same
  // callback-law idiom as playbackRateRef/currentPositionRef above: the
  // audio switch rides the command channel on the player INSTANCE, so a
  // recreation must re-dispatch the CURRENT pick, not a closed-over one.
  const selectedAudioTrackIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedAudioTrackIdRef.current = selectedAudioTrackId;
  }, [selectedAudioTrackId]);

  // Belt for the seeding law: loadMarkers applies the seed synchronously
  // with its rail write, so the normal playback-info path never needs this
  // effect (the token is already spent); it covers any rails state that
  // arrives without its own seed (e.g. rails present before the screen
  // mounted around them) and a settings change landing mid-load.
  useEffect(() => {
    const pair: [string, string] = [defaultSubtitleLanguage, defaultAudioLanguage];
    if (
      seededLanguagesRef.current !== null &&
      seededLanguagesRef.current[0] === pair[0] &&
      seededLanguagesRef.current[1] === pair[1]
    ) {
      return;
    }
    if (subtitleTracksState.length > 0 && selectedSubtitleId === null) {
      const seeded = seedTrackForLanguage(subtitleTracksState, pair[0]);
      if (seeded) {
        setSelectedSubtitleId(seeded.id);
      }
    }
    // 'no user choice yet' for audio is Off (null) or the server's own
    // promoted-default row — the pre-existing behavior a seed may replace.
    const audioOnServerDefault =
      selectedAudioTrackId === null ||
      audioTracksState.find((t) => t.id === selectedAudioTrackId)?.default === true;
    if (audioTracksState.length > 0 && audioOnServerDefault) {
      const seeded = seedTrackForLanguage(audioTracksState, pair[1]);
      if (seeded) {
        setSelectedAudioTrackId(seeded.id);
        // Same command-channel law as the loadMarkers seed — the store write
        // alone would be the theater this finding indicts.
        dispatchPlayerCommand(playerRef, 'setAudioTrack', [seeded.index]);
      }
    }
    seededLanguagesRef.current = pair;
  }, [
    subtitleTracksState,
    audioTracksState,
    selectedSubtitleId,
    selectedAudioTrackId,
    defaultSubtitleLanguage,
    defaultAudioLanguage,
    setSelectedSubtitleId,
    setSelectedAudioTrackId,
  ]);

  const controlsOpacity = useRef(new Animated.Value(1)).current;
  const hideControlsTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // S-ui-36 (phlix-mobile-ui-057): generation token for the chrome fade —
  // see showControlsTemporarily/hideControls for the race this voids.
  const hideControlsGeneration = useRef(0);
  const playerRef = useRef<any>(null);

  // S-mobile-once-12 (finding phlix-mobile-once-012): playback speed.
  // playbackRateRef is the dispatch-time read (callback-law per the
  // isPlayingRef idiom above) so the 'ready' re-arm never closes over a
  // stale rate; the state value only drives the button label/active pill.
  const [playbackRate, setPlaybackRateState] = useState<number>(1);
  const playbackRateRef = useRef(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const selectPlaybackRate = useCallback((rate: number) => {
    // Mirror the native clamp (iOS/Android both coerce to 0.5..3.0) so the
    // label and the bridge can never disagree on an out-of-range dispatch.
    const clamped = Math.max(0.5, Math.min(3, rate));
    playbackRateRef.current = clamped;
    setPlaybackRateState(clamped);
    dispatchPlayerCommand(playerRef, 'setPlaybackRate', [clamped]);
    setShowSpeedMenu(false);
  }, []);

  // ── S-mobile-once-14/14b (finding phlix-mobile-once-032): subtitle
  // appearance forwarding. The store owns persistence; this seam owns the
  // bridge. The Android view stores the style and re-adopts it across a
  // PlayerView recreation (PhlixPlayerView.kt applySubtitleStyle), so ONE
  // forward per change is the whole contract — no ready-event re-arm needed
  // (unlike the rate arm, which rides the player INSTANCE, not the view).
  const subtitleFontSize = useSettingsStore((state) => state.subtitleFontSize);
  const subtitleFontColor = useSettingsStore((state) => state.subtitleFontColor);
  const subtitleBackgroundMode = useSettingsStore(
    (state) => state.subtitleBackgroundMode,
  );
  const subtitleOffset = useSettingsStore((state) => state.subtitleOffset);
  const forwardSubtitleStyle = useCallback(() => {
    // The command is the labeled ANDROID_ONLY roster in native/types.ts —
    // dispatching it on iOS would be the silently-dropped class the pending
    // law exists to prevent, so this guard is load-bearing (the tripwire
    // pins the guarded shape).
    if (Platform.OS !== 'android') {
      return;
    }
    const matched = SUBTITLE_FONT_SIZE_OPTIONS.find(
      (option) => option.value === subtitleFontSize,
    );
    dispatchPlayerCommand(playerRef, 'setSubtitleStyle', [
      {
        fontSizeFraction: matched?.textHeightFraction ?? 0.0533,
        fontColor: subtitleFontColor,
        backgroundMode: subtitleBackgroundMode,
        offsetFraction: Math.max(0, Math.min(SUBTITLE_OFFSET_MAX, subtitleOffset)),
      },
    ]);
  }, [subtitleFontSize, subtitleFontColor, subtitleBackgroundMode, subtitleOffset]);

  useEffect(() => {
    forwardSubtitleStyle();
  }, [forwardSubtitleStyle]);

  // ── S-monce-049 (finding phlix-mobile-once-066): subtitle render-delay
  // forwarding. The store owns persistence (±10 s on a 0.1 s grid, web's
  // law — src/native/subtitleDelay.ts); this seam owns the bridge. The
  // command is ANDROID_ONLY like the style arm (AVPlayer's WebVTT layer
  // exposes no public cue-timing API), so the same Platform guard shape is
  // load-bearing; the Android view re-stamps the sidecar's cue table at the
  // next load (SubtitleDelayDataSource.kt — the mobile twin of web's
  // captionRenderTime window law). Normalize at the door so the bridge and
  // the persisted value can never disagree on an off-scale number.
  const subtitleDelaySeconds = useSettingsStore(
    (state) => state.subtitleDelaySeconds,
  );
  const forwardSubtitleDelay = useCallback(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    dispatchPlayerCommand(playerRef, 'setSubtitleDelay', [
      normalizeSubtitleDelaySeconds(subtitleDelaySeconds),
    ]);
  }, [subtitleDelaySeconds]);

  useEffect(() => {
    forwardSubtitleDelay();
  }, [forwardSubtitleDelay]);

  // ── S-mnative-015 (finding mobile-native-015): the now-playing forward ────
  // The platform media-session surface (Android's media3 MediaSessionService,
  // iOS's MPNowPlayingInfoCenter + MPRemoteCommandCenter) cannot know WHAT is
  // playing or WHERE the queue can move: the title resolves from metadata that
  // arrives AFTER `src` (M-MOBILE-44), the poster rides that same read, and the
  // advance law lives in useQueueStore. So JS owns the four fields and pushes
  // them through the CROSS_PLATFORM `setNowPlaying` command; both natives store
  // the payload and re-post their card (the S-native-02 prop-order law — a
  // command can land before the item is loaded, so the arm stores first).
  //
  // A COMMAND, deliberately not a prop and never folded into the MediaItem:
  // anything that re-writes what the player is loading would re-prepare the
  // stream and drop out mid-playback (the S-mnative-012 law), and the title is
  // not known at load time anyway.
  const queueTracks = useQueueStore((state) => state.tracks);
  const queueIndex = useQueueStore((state) => state.currentIndex);
  const queueShuffleOrder = useQueueStore((state) => state.shuffleOrder);
  const queueRepeat = useQueueStore((state) => state.repeat);
  // The skip flags ARE the store's advance law, not a guess about it:
  // nextUserIndex answers null exactly where the dock's next stops (tail with
  // repeat 'off'), and prevUserIndex answers null only without a live cursor
  // (prev at the front restarts the front row). So the lock screen can never
  // offer a move the in-app dock refuses, nor hide one it allows — the two
  // surfaces read one law. (The requests themselves are handled in
  // handlePlaybackEvent's 'skipNext'/'skipPrevious' arms.)
  const canSkipNext =
    nextUserIndex(queueIndex, queueTracks.length, queueShuffleOrder, queueRepeat) !==
    null;
  const canSkipPrevious =
    prevUserIndex(queueIndex, queueTracks.length, queueShuffleOrder) !== null;
  const forwardNowPlaying = useCallback(() => {
    dispatchPlayerCommand(playerRef, PHLIX_PLAYER_COMMANDS.setNowPlaying, [
      {
        title: mediaTitle ?? 'Phlix',
        // The card wants an ABSOLUTE uri — media3 fetches setArtworkUri itself
        // and iOS decodes the bytes it downloads — while the wire row is
        // server-relative: the same absolutizeApiPath boundary the subtitle URL
        // crosses. '' means "no art", which both natives render as absent
        // rather than as a broken image.
        artworkUri: castPoster ? absolutizeApiPath(castPoster) : '',
        canSkipNext,
        canSkipPrevious,
      },
    ]);
  }, [mediaTitle, castPoster, canSkipNext, canSkipPrevious]);

  useEffect(() => {
    forwardNowPlaying();
  }, [forwardNowPlaying]);

  // ── S-mobile-once-55 (finding phlix-mobile-once-056): slide gestures +
  // aspect selector ──────────────────────────────────────────────────────────
  // Volume rides the LIVE `volume` PROP (both bridges apply it view-side and
  // re-apply it across a player reload — the old hardcoded volume={1.0} is
  // now only the DEFAULT). Brightness and gravity ride the once-STAGED
  // commands — S-mobile-once-55b graduated both arms, so releases/picks
  // dispatch live. dispatchStagedPlayerCommand's roster check and the named-
  // refusal note stay in place (the once-10 idiom) for any future staged
  // name. Refs mirror the playbackRate callback law: the gesture
  // reads LATEST values at dispatch time, state drives the labels/prop.
  const [volume, setVolumeState] = useState<number>(1);
  const volumeRef = useRef(1);
  // No native read exists (that would be an arm too), so brightness has no
  // "current system value" in JS: the first drag adopts the mid-range
  // baseline and later gestures continue from the session value. There is no
  // label to render it (the HUD reads the live swipe), so a ref is enough —
  // the same callback-law reasoning as playbackRateRef above.
  const brightnessRef = useRef(0.5);
  // 'fit' is today's IMPLICIT native behavior on both players (aspect-preserving
  // letterbox), so the default session value cannot disagree with the bridge.
  const [aspect, setAspectState] = useState<AspectMode>('fit');
  const [showAspectMenu, setShowAspectMenu] = useState(false);
  const [gestureHud, setGestureHud] = useState<VerticalSwipe | null>(null);
  const [nativeNote, setNativeNote] = useState<string | null>(null);
  const nativeNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gestureHudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeOrigin = useRef<{
    identifier: string;
    x: number;
    y: number;
    width: number;
    height: number;
    startVolume: number;
    startBrightness: number;
  } | null>(null);
  const gestureSurfaceSize = useRef<{ width: number; height: number } | null>(null);

  const selectAspect = (mode: AspectMode) => {
    setAspectState(mode);
    const applied = dispatchStagedPlayerCommand(
      playerRef,
      PHLIX_PLAYER_COMMANDS.setVideoGravity,
      [mode],
    );
    if (!applied) {
      if (nativeNoteTimer.current) clearTimeout(nativeNoteTimer.current);
      setNativeNote(ASPECT_UNARMED_NOTE);
      nativeNoteTimer.current = setTimeout(() => {
        nativeNoteTimer.current = null;
        setNativeNote(null);
      }, NATIVE_NOTE_MS);
    }
    setShowAspectMenu(false);
  };

  // Store actions
  const setPlayerStreamInfo = usePlayerStore((state) => state.setStreamInfo);
  const setSubtitleTracks = usePlayerStore((state) => state.setSubtitleTracks);
  const setAudioTracks = usePlayerStore((state) => state.setAudioTracks);
  const playerSetDuration = usePlayerStore((state) => state.setDuration);
  const playerSetIsPlaying = usePlayerStore((state) => state.setIsPlaying);
  // MOB-10: buffering feedback — the store rail's one real reader (drives the
  // stall spinner below); written by the native 'buffering' event.
  const isBuffering = usePlayerStore((state) => state.isBuffering);
  const playerSetIsBuffering = usePlayerStore((state) => state.setIsBuffering);

  // SyncPlay state
  const [showSyncPlayOverlay, setShowSyncPlayOverlay] = useState(false);
  const currentGroup = useSyncplayStore((state) => state.currentGroup);
  const isHost = useSyncplayStore((state) => state.isHost);
  const updatePlaybackState = useSyncplayStore((state) => state.updatePlaybackState);

  // ── P3-S4: Sleep Timer state ─────────────────────────────────────────────
  // S-mui-006 (finding phlix-mobile-ui-007): the screen no longer holds the
  // 1 Hz countdown value — it destructures only the tick OBSERVABLE and the
  // `running` arm flag (flips on arm/disarm, never per second). The badge
  // below self-subscribes to the tick, so an armed countdown repaints the
  // SleepTimerDisplay island, not this 2874-line tree.
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const { tick: sleepTick, running: sleepArmed, startTimer, clearTimer } = useSleepTimer(() => {
    // Fire: pause playback when timer expires
    dispatchPlayerCommand(playerRef, 'pause');
    setIsPlaying(false);
    playerSetIsPlaying(false);
  });

  // ── P3-S4: Picture-in-Picture ─────────────────────────────────────────────
  const handleStartPiP = () => {
    dispatchPlayerCommand(playerRef, 'startPiP');
  };

  // SyncPlay effect - attach command/error listeners and (only when a group
  // exists) keep the socket warm for this item.
  useEffect(() => {
    // Real authenticated identity (audit H4): the server derives membership
    // from the JWT subject and answers group_state with `your_id`; the old
    // fabricated `mobile_${itemId}` string could NEVER match the host id, so
    // mobile users were permanently non-host. `yourId` in the service is
    // authoritative once a snapshot lands; this is the pre-snapshot claim.
    const memberId = useAuthStore.getState().user?.id ?? '';

    // Set up SyncPlay event handlers.
    //
    // C2 (review mobile__asphp): the host check reads the store AT DISPATCH
    // TIME. The old code closed over the render-time `isHost` from the single
    // mount run of this effect ([itemId] deps), so a viewer who joined the
    // group later — or was promoted by the host-elect — followed commands
    // forever as if frozen, and a demoted host kept ignoring them. The store
    // subscription below still drives the UI's isHost rendering; this is the
    // command-path authority the same frame of truth.
    const handleSyncPlayCommand = (cmd: PlaybackCommand) => {
      if (!useSyncplayStore.getState().isHost) {
        // Non-host members follow playback commands from host
        //
        // MW-118 (review mobile__crossfe Critical): every room command
        // carries the authoritative position — play/pause included, not just
        // explicit seeks. The old play/pause arms dropped it, so the
        // playback_sync echo and the directed S446 nudge never moved the
        // native player (the noteLocalPosition loop that feeds
        // reportPosition — the drift source — was meanwhile keeping the
        // LOCAL clock looking healthy). Re-anchor first, then apply the
        // state change: resume happens AT the room position, in that order.
        // Group echoes seek only past the tolerance window (small local
        // deltas are in-sync by the server's own law — no audible churn);
        // a forceReanchor (nudge) command seeks unconditionally. The target
        // passes the SAME M-MOBILE-27 clamp the seek arm uses — this is the
        // last stop before the native module.
        const reanchorSeconds =
          cmd.type === 'seek'
            ? null
            : syncReanchorTargetSeconds(
                cmd.position,
                currentPositionRef.current,
                cmd.forceReanchor === true
              );
        if (reanchorSeconds !== null) {
          const anchorTarget = clampSeekSeconds(reanchorSeconds, durationRef.current);
          dispatchPlayerCommand(playerRef, 'seekTo', [anchorTarget]);
          publishPosition(anchorTarget);
        }
        switch (cmd.type) {
          case 'play':
            dispatchPlayerCommand(playerRef, 'play');
            setIsPlaying(true);
            playerSetIsPlaying(true);
            break;
          case 'pause':
            dispatchPlayerCommand(playerRef, 'pause');
            setIsPlaying(false);
            playerSetIsPlaying(false);
            break;
          case 'seek':
            // S441 — `cmd.position` arrives in app-internal SECONDS: the wire's
            // ms were decoded once at the SyncPlayService boundary, so it feeds
            // the native `seekTo` (a seconds API) with no unit math here.
            // M-MOBILE-27: decoded is not the same as HONORABLE — a hostile or
            // buggy host can send a finite-but-absurd position (1e303), which
            // iOS turns into an invalid CMTime (stall) and Android into a
            // saturating Long. Clamp against the known duration at THIS
            // boundary; it is the last stop before the native module.
            {
              const seekTarget = clampSeekSeconds(cmd.position, durationRef.current);
              dispatchPlayerCommand(playerRef, 'seekTo', [seekTarget]);
              publishPosition(seekTarget);
            }
            break;
        }
      }
    };

    // m12 (review mobile__casualgamer): a flapping group can emit the SAME
    // failure every reconnect tick — an Alert per frame is an unusable modal
    // machine-gun. Identical code+sentence within the coalescing window are
    // logged, not stacked; distinct failures still surface immediately.
    const handleSyncPlayError = (code: string, message: string) => {
      console.warn(`SyncPlay error [${code}]: ${message}`);
      // Error-code-first doctrine: surface the failure to the viewer through
      // the repo's transient-feedback idiom (Alert, as used by the access-
      // schedule / stream-limit denial arms in this file). The catalog
      // picks the sentence from the stable wire code; the server's English
      // text is only a fallback (and quarantined — review mobile__exploiter
      // M7 — inside describeSyncPlayError).
      const sentence = describeSyncPlayError(code, message);
      const key = `${code}\u0000${sentence}`;
      const now = Date.now();
      const last = errorAlertTimesRef.current.get(key);
      if (last !== undefined && now - last < ERROR_ALERT_COALESCE_MS) {
        return; // already on screen for this exact failure
      }
      errorAlertTimesRef.current.set(key, now);
      Alert.alert('SyncPlay error', sentence);
    };

    // MW-101: membership visibility. These three events were emitted by the
    // service into the void — the party saw NOBODY leave, join, or change
    // host, and could not tell a flapping connection from a quiet room.
    // One notice rides the overlay pill at a time; a later event replaces
    // the sentence AND restarts the expiry clock.
    const showMembershipNotice = (sentence: string) => {
      if (membershipNoticeTimerRef.current !== null) {
        clearTimeout(membershipNoticeTimerRef.current);
      }
      setMembershipNotice(sentence);
      membershipNoticeTimerRef.current = setTimeout(() => {
        membershipNoticeTimerRef.current = null;
        setMembershipNotice(null);
      }, MEMBERSHIP_NOTICE_MS);
    };
    const handleMemberJoin = (member: SyncPlayMember) => {
      showMembershipNotice(memberJoinedNotice(member.name));
    };
    const handleMemberLeft = (_memberId: string, memberName: string) => {
      showMembershipNotice(memberLeftNotice(memberName));
    };
    const handleHostChanged = (newHostId: string) => {
      // The NEW snapshot is already in the store at emit time, so this is
      // the one roster lookup that CAN read names.
      const host = useSyncplayStore
        .getState()
        .currentGroup?.members.find((m) => m.id === newHostId);
      showMembershipNotice(hostChangedNotice(host ? host.name : null));
    };

    // MW-125 (review mobile__crossfe #2): the autoplay guard below says out
    // loud that "the SyncPlay group owns media selection, not this screen" —
    // but until now nothing on the screen ACTED on that ownership. The host
    // changing the party's title decoded into the store and fired
    // onGroupStateUpdate into a void. The phone follows through the same
    // replace() seam autoplay-next uses: Back does not stack one hop per
    // media change, and the room's position anchors the new title.
    const handleGroupMediaChange = (group: SyncPlayGroup) => {
      // null = the room carries no media (server omitted the field — an
      // empty room); equal = we are already watching it (the ~5s group echo
      // is a re-broadcast, not a change). Only a genuine difference follows.
      if (group.currentMediaId === null || group.currentMediaId === itemId) {
        return;
      }
      const nav = navigation as {
        replace?: (name: string, params: RootStackParamList['Player']) => void;
      };
      // S441: the store speaks SECONDS and the route param speaks SECONDS —
      // the snapshot anchor is already decoded at the service boundary, so it
      // threads through untouched; no re-conversion here.
      // S-mui-029 (finding mobile-ui-037): the room's PLAYBACK verdict rides
      // too. Without it the new title mounted under the personal Autoplay
      // setting and a paused party flashed playing-then-paused on every media
      // change. Only 'playing' starts the mount; buffering/stopped/paused all
      // hold still and the next command (or the room echo) drives the state.
      // One line: the MW-125 source pins key on the call's exact shape.
      nav.replace?.('Player', { itemId: group.currentMediaId, startPosition: group.playbackPosition, autoPlayStart: group.playbackState === 'playing' });
    };

    // The queue snapshot rides the overlay notice rail — mobile has no queue
    // surface yet; one replaced sentence on the MW-101 clock is the honest
    // disclosure, and the store rail keeps the FULL list for whoever mounts
    // one (the event→store write happened in the service before this fires).
    const handleQueueUpdate = (entries: SyncPlayQueueEntry[]) => {
      if (entries.length === 0) {
        showMembershipNotice('Queue cleared');
        return;
      }
      const next = entries[0];
      const label = next.name ?? `${next.mediaId.slice(0, 8)}…`;
      showMembershipNotice(queueUpdatedNotice(entries.length, label));
    };

    // Chat lines ride the same rail, sender resolved from the roster AT EVENT
    // TIME — the MW-101/handleHostChanged law (the emitting snapshot is
    // already in the store; the wire member_id is meaningless to a viewer).
    const handleChatMessage = (chat: SyncPlayChatMessage) => {
      const sender = useSyncplayStore.getState().currentGroup?.members.find((m) => m.id === chat.memberId);
      const text = chat.message.length > 60 ? `${chat.message.slice(0, 59)}…` : chat.message;
      showMembershipNotice(`${sender?.name ?? 'Unknown'}: ${text}`);
    };

    syncPlayService.on('onPlaybackCommand', handleSyncPlayCommand);
    syncPlayService.on('onError', handleSyncPlayError);
    syncPlayService.on('onMemberJoined', handleMemberJoin);
    syncPlayService.on('onMemberLeft', handleMemberLeft);
    syncPlayService.on('onHostChanged', handleHostChanged);
    syncPlayService.on('onGroupStateUpdate', handleGroupMediaChange);
    syncPlayService.on('onQueueUpdate', handleQueueUpdate);
    syncPlayService.on('onChatMessage', handleChatMessage);

    // Gate (audit M5): opening a player is not joining a group. The socket
    // must ONLY exist while a SyncPlay group is active — group join/create
    // connect through `SyncPlayModal` → `connectWithRoom`. Previously every
    // mount dialed the SyncPlay listener for a roomless session.
    if (memberId !== '' && useSyncplayStore.getState().currentGroup !== null) {
      syncPlayService.connect(memberId);
    }

    return () => {
      // C4 (review mobile__asphp): handlers unregister by IDENTITY, so this
      // unmount cannot evict a successor screen's freshly-registered pair,
      // and the SOCKET only comes down when the viewer is truly out of the
      // group. The old unconditional disconnect() wiped the store mid-
      // party whenever the player remounted (rotate→relaunch, episode
      // advance): the member lost their own watch party.
      syncPlayService.off('onPlaybackCommand', handleSyncPlayCommand);
      syncPlayService.off('onError', handleSyncPlayError);
      syncPlayService.off('onMemberJoined', handleMemberJoin);
      syncPlayService.off('onMemberLeft', handleMemberLeft);
      syncPlayService.off('onHostChanged', handleHostChanged);
      syncPlayService.off('onGroupStateUpdate', handleGroupMediaChange);
      syncPlayService.off('onQueueUpdate', handleQueueUpdate);
      syncPlayService.off('onChatMessage', handleChatMessage);
      if (membershipNoticeTimerRef.current !== null) {
        clearTimeout(membershipNoticeTimerRef.current);
        membershipNoticeTimerRef.current = null;
      }
      if (useSyncplayStore.getState().currentGroup === null) {
        syncPlayService.disconnect();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  // Update store when syncplay state changes
  useEffect(() => {
    if (currentGroup) {
      updatePlaybackState(currentGroup.playbackState, currentGroup.playbackPosition);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentGroup?.playbackState, currentGroup?.playbackPosition]);

  useEffect(() => {
    loadPlaybackInfo();
    // Markers are an item concept; a live stream has none.
    if (!isLiveStream) {
      loadMarkers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  /**
   * S-monce-030 (finding mobile-once-031): fetch this item's trickplay sheet
   * for the scrub band. A live stream has none (the same law as the markers
   * above), and every failure mode resolves to null INSIDE the manager, so
   * this effect has no error branch by design — a missing preview is the
   * pre-existing time-only display, not a state the viewer can be stuck in.
   * The `cancelled` flag is the stale-write law the other item-scoped loaders
   * obey: a sheet that resolves after the viewer moved on paints nothing.
   */
  useEffect(() => {
    if (isLiveStream) {
      setTrickplayPreview(null);
      return;
    }
    let cancelled = false;
    trickplayManager
      .getPreview(itemId)
      .then((preview) => {
        if (!cancelled) {
          setTrickplayPreview(preview);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTrickplayPreview(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, isLiveStream]);

  // Stop transcode polling when the screen unmounts or the item changes.
  useEffect(() => {
    return () => {
      prepareHandleRef.current?.cancel();
      prepareHandleRef.current = null;
    };
  }, [itemId]);

  // G3 finding 1 / S-ui-07: the position ref IS the live clock — publishPosition
  // writes it synchronously on every source (progress, ready, seek, syncplay),
  // so a quality swap can seed the new `src`'s start position from where the
  // viewer actually is. No mirror effect: the 1 Hz value no longer exists as
  // screen state to mirror.
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // C17 (review mobile__gameux): quitting mid-play must not lose the tail the
  // 15s throttle has not checkpointed yet. The reporter flushes its retained
  // snapshot (refreshed from the live refs) on teardown — the phone's final
  // position reaches the server so Resume/Continue-Watching see it. Live TV has
  // no VOD resume semantics, so the whole lifecycle is skipped there.
  useEffect(() => {
    return () => {
      if (isLiveStream) {
        return;
      }
      playbackProgressReporter
        .flush({
          mediaItemId: itemId,
          positionSeconds: currentPositionRef.current,
          durationSeconds: durationRef.current,
          paused: !isPlayingRef.current,
        })
        .catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  // M-MOBILE-44 first clause (r2): what hides at 3s is the CHROME — top bar,
  // center controls, scrim. The progress rail (styles.progressRail, rendered
  // outside this gate below) deliberately SURVIVES the auto-hide: the finding
  // was that the bar was "part of what hides", leaving the player with zero
  // progress indication while playing.
  useEffect(() => {
    if (showControls && isPlaying) {
      hideControlsTimeout.current = setTimeout(() => {
        hideControls();
      }, 3000);
    }
    return () => {
      if (hideControlsTimeout.current) {
        clearTimeout(hideControlsTimeout.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showControls, isPlaying]);

  // S-ui-07: referentially stable (was recreated on EVERY render). Reads only
  // route/store inputs + stable setters; the effect below and the ErrorView
  // retry both hold the same function across re-renders now.
  const loadPlaybackInfo = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      // Cancel any in-flight transcode prepare from a prior load.
      prepareHandleRef.current?.cancel();
      prepareHandleRef.current = null;
      transcodeAttempted.current = false;
      remintAttempted.current = false;
      // S-mdata-038: a fresh load is a new error generation — the master
      // re-mint budget resets with the siblings above, and the settled
      // fallback handle from the prior load is dropped (the cancel() at the
      // top of this try only covers an in-flight one; a settled handle is
      // harmless but must never re-mint into a new item).
      masterHandleRef.current = null;
      hlsRemintAttempted.current = false;
      setPreparingTranscode(false);
      setTranscodeProgress(0);
      // S407: every load starts from empty rails; playback-info (loadMarkers)
      // is the one direct-play feeder and a transcode replaces the subtitle
      // rail. Clearing here (not mid-stream) keeps a single writer per phase.
      setSubtitleTracks([]);
      setAudioTracks([]);
      setSelectedSubtitleId(null);
      setSelectedAudioTrackId(null);
      // S-mobile-once-22: a fresh load re-opens the seeding window — the new
      // rails get seeded by loadMarkers (or by the effect, if a rail write
      // ever lands without its own seed).
      seededLanguagesRef.current = null;
      // G3: a fresh load has no ladder yet (only a transcode job produces one).
      setQualityVariants([]);
      setQualityMasterUrl('');
      setSelectedQuality(AUTO_QUALITY);
      setShowQualityMenu(false);

      // ── E8 Live TV: a direct stream URL was passed — play it verbatim and
      // SKIP the itemId detail-fetch / transcode lifecycle entirely. This branch
      // is reached ONLY when `streamUrl` is present, so the itemId path below is
      // unaffected for normal/Cast playback. ──────────────────────────────────
      if (isLiveStream && directStreamUrl) {
        const liveStreamInfo: StreamInfo = {
          url: directStreamUrl,
          stream_url: directStreamUrl,
          protocol: 'hls',
          container: 'hls',
          size: 0,
          bitrate: 0,
          duration_seconds: 0,
        };
        setStreamInfo(liveStreamInfo);
        setSubtitleTracks([]);
        setAudioTracks([]);
        setSelectedSubtitleId(null);
        setIsOfflineMode(false);
        setIsLoading(false);
        setPlayerStreamInfo(liveStreamInfo);
        return;
      }

      // ── Offline-first: check if item has a local download ──────────────────
      const localPath = downloadService.getItemLocalPath(itemId);
      if (localPath) {
        // S-ui-18 (phlix-mobile-ui-022): honest local marker — this StreamInfo
        // describes a disk file, not an http direct-play source, so the
        // transcode-fallback gate must not fire for it (see LocalMarkedStream;
        // protocol 'http' here is the union's only non-hls value and is read
        // solely by that gate).
        const offlineStreamInfo: LocalMarkedStream = {
          url: localPath,
          isLocal: true,
          protocol: 'http',
          container: 'mp4',
          size: 0,
          bitrate: 0,
          duration_seconds: 0,
        };
        setStreamInfo(offlineStreamInfo);
        setIsOfflineMode(true);
        setIsLoading(false);
        setPlayerStreamInfo(offlineStreamInfo);
        return;
      }

      setIsOfflineMode(false);

      // ── Online: resolve the signed direct-play URL from media detail ───────
      // (`stream_url` on GET /api/v1/media/{id}). The native player consumes it
      // directly. The server selects the transcode profile from the
      // X-Phlix-Device-Type header (sent on every request by the API client).
      // If direct play fails to load (onError → handlePlayerError), we fall back
      // to the transcode lifecycle (POST /media/{id}/transcode → poll status).
      const streamUrl = await playbackManager.getStreamUrl(itemId);
      if (!streamUrl) {
        throw new Error('No playable stream available for this item');
      }

      const onlineStreamInfo: StreamInfo = {
        url: streamUrl,
        stream_url: streamUrl,
        protocol: 'http',
        container: '',
        size: 0,
        bitrate: 0,
        duration_seconds: 0,
      };

      setStreamInfo(onlineStreamInfo);
      // S407: no rail writes here. The direct-play rails come from the
      // playback-info response loadMarkers feeds into the store; the old `[]`
      // writes here raced that feeder and are why the pickers stayed empty.
      setPlayerStreamInfo(onlineStreamInfo);
    } catch (err) {
      // P5-S5: Check for access-schedule / stream-limit errors first.
      const accessError = detectAccessStreamError(err);
      if (accessError) {
        // S-ui-36 (phlix-mobile-ui-051): land the friendly message in the
        // error UI too — without this the Alert dismisses into the raw
        // "Video Player (Native module required)" placeholder behind it.
        setError(accessError.message);
        Alert.alert('Playback error', accessError.message, [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
        return;
      }
      setError(apiErrorMessage(err, 'Failed to load video.'));
    } finally {
      setIsLoading(false);
    }
  }, [
    itemId,
    isLiveStream,
    directStreamUrl,
    navigation,
    setPlayerStreamInfo,
    setSubtitleTracks,
    setAudioTracks,
    setSelectedSubtitleId,
    setSelectedAudioTrackId,
  ]);

  /**
   * Fetch intro/outro markers (SECONDS) for the SkipButton overlay via the
   * one-call playback-info route. Non-fatal: a failure just means no skip UI.
   *
   * S407: the SAME response carries `audio_tracks`/`subtitle_tracks` (the
   * server always emits both keys — MediaItemController::getPlaybackInfo
   * verified at 01340633, re-verified at the v0.5.7-era server a63dc0db), so
   * this is the direct-play rails' ONE feeder —
   * consume it here, do not re-fetch elsewhere. Precedence: a transcode rail
   * (synth rows from the job's VTT set, see startTranscodeFallback) OWNS the
   * subtitle list once the job started — a late playback-info response must not
   * roll it back to rows describing the container that failed to direct-play.
   * Audio rails have no transcode counterpart: this feeder owns them outright,
   * including the clear on failure (stale previous-item rows must not linger).
   */
  const loadMarkers = async () => {
    try {
      const info = await markerManager.getPlaybackInfo(itemId);
      setIntroMarker(info.intro_marker);
      setOutroMarker(info.outro_marker);
      // S-monce-045: the chapter rail rides the SAME response (the one-feeder
      // law above) and feeds the SeekBar ticks + skip arrows.
      setChapters(info.chapters);
      setAudioTracks(info.audio_tracks);
      if (!transcodeAttempted.current) {
        setSubtitleTracks(info.subtitle_tracks);
      }
      // S-mobile-once-22: seed the picks from the stored defaults in the
      // SAME breath as the rail write (no intermediate render can observe
      // rails without their seed). The playback-info wire carries no
      // per-item user choice, so "no choice yet" is the null Off state
      // loadPlaybackInfo just installed; a preference matching no row
      // leaves it untouched (seedTrackForLanguage returns null).
      if (!transcodeAttempted.current) {
        const seededSubtitle = seedTrackForLanguage(
          info.subtitle_tracks,
          useSettingsStore.getState().defaultSubtitleLanguage,
        );
        if (seededSubtitle) {
          setSelectedSubtitleId(seededSubtitle.id);
        }
      }
      const seededAudio = seedTrackForLanguage(
        info.audio_tracks,
        useSettingsStore.getState().defaultAudioLanguage,
      );
      if (seededAudio) {
        setSelectedAudioTrackId(seededAudio.id);
        // The store pick is only half the cure: the audio switch rides the
        // command channel (picker law), so the seed dispatches it too. The
        // ordinal join is the wire `index`, never the uuid `id` — same law
        // as the picker call-site. If the player is not mounted yet this
        // no-ops and the 'ready' re-arm above applies it.
        dispatchPlayerCommand(playerRef, 'setAudioTrack', [seededAudio.index]);
      }
      // The token is spent for this (rails, language) state whether or not a
      // row matched — the effect must not re-litigate a load it did not seed.
      seededLanguagesRef.current = [
        useSettingsStore.getState().defaultSubtitleLanguage,
        useSettingsStore.getState().defaultAudioLanguage,
      ];
    } catch {
      setIntroMarker(null);
      setOutroMarker(null);
      setChapters([]); // S-monce-045: a failed rail must not keep stale ticks
      setAudioTracks([]);
      if (!transcodeAttempted.current) {
        setSubtitleTracks([]);
      }
    }
  };

  /**
   * S-mdata-038 (finding mobile-data-034): THE shared ladder path — the
   * first transcode fallback and a mid-play master re-mint both land here,
   * so every swap obeys the same G3 finding-1 resume law, rebuilds the same
   * rails, and leaves the same settled handle behind. AVOIDS the two-call-site
   * drift the fallback used to carry: one body, two thin callers below.
   * The settled handle is retained in `masterHandleRef` so the error rail
   * can reach the `rePrepare()` seam when the signed master 404/403s later.
   */
  const applyTranscodeLadder = useCallback(
    async (handle: PrepareHandle): Promise<void> => {
      try {
        const { masterUrl, subtitles, variants } = await handle.promise;

        // G3: seed the quality pick from the persisted default, then pick the URL
        // to play — the master for Auto (native ABR), or a pinned rung's own
        // media playlist. `defaultQuality` is thereby actually READ + APPLIED.
        const seeded = seedQualitySelection(defaultQuality, variants);
        const playUrl = resolveQualityUrl(variants, seeded, masterUrl);
        setQualityVariants(variants);
        setQualityMasterUrl(masterUrl);
        setSelectedQuality(seeded);

        const hlsStreamInfo: StreamInfo = {
          url: playUrl,
          stream_url: playUrl,
          protocol: 'hls',
          container: 'hls',
          size: 0,
          bitrate: 0,
          duration_seconds: 0,
        };
        // playjump incident class: the fallback swap obeys the SAME G3 finding-1
        // law `handleQualitySelect` owns — a native player restarts the item from
        // `startPosition` on a `src` change, so re-point it at the LIVE playback
        // position read from `currentPositionRef` BEFORE swapping. Without this a
        // mid-play direct→transcode flip (e.g. an expired signed URL) jumped back
        // to the mount-time resume point, or to 0 on a fresh play.
        const resumeAt = Math.max(0, currentPositionRef.current || 0);
        setPlayerStartPosition(resumeAt);
        setStreamInfo(hlsStreamInfo);
        setPlayerStreamInfo(hlsStreamInfo);
        // S-ui-18 (phlix-mobile-ui-022): belt-and-braces reset — the source is
        // now a SERVER ladder, so no offline claim may survive this swap (the
        // Offline badge and the suppressed cellular notice must never describe
        // a streaming source). Post-gate-cure a local file cannot reach here;
        // this pins the invariant for any future route into the fallback.
        setIsOfflineMode(false);

        // Expose the signed VTT tracks from the transcode response as a picker.
        // S404: rows carry the honest wire `SubtitleTrack` shape (the
        // StreamTrackShaper emission; re-verified at contracts v0.5.7's
        // wire-truth rewrite — every subtitle row the server shapes carries
        // `delivery: 'external'` (S507/AD-8: subtitles reach the player as
        // signed sidecar URLs, never muxed), so these rows do too).
        // These particular rows are client-synthesised from the transcode
        // `subtitles[]` envelope (`{language,url}`): ordinals are positional,
        // `label` takes the server's display-string slot (exactly what the old
        // fictional `display_title` held — display behavior unchanged), and
        // `source` marks the client-side provenance.
        // S407 reconciliation (the handoff note above is now resolved): a
        // transcode REPLACES the playback-info subtitle rail, it does not merge
        // with it — the playable source is now the HLS master and only THESE
        // rows describe its subtitles. loadMarkers honours this precedence
        // (skips its subtitle feed once `transcodeAttempted.current` is set).
        const tracks: SubtitleTrack[] = subtitles.map((s, i) => ({
          id: `tx-${i}`,
          index: i,
          stream_index: i,
          language: s.language,
          label: s.language,
          codec: 'vtt',
          source: 'transcode',
          delivery: 'external',
          hearing_impaired: false,
          url: s.url,
        }));
        setSubtitleTracks(tracks);
        // S-mobile-once-22: the transcode synth rail seeds from the stored
        // default exactly like the playback-info rail — a matching VTT row is
        // picked, no match keeps today's Off (null).
        const seededTranscode = seedTrackForLanguage(
          tracks,
          useSettingsStore.getState().defaultSubtitleLanguage,
        );
        setSelectedSubtitleId(seededTranscode ? seededTranscode.id : null);
        seededLanguagesRef.current = [
          useSettingsStore.getState().defaultSubtitleLanguage,
          useSettingsStore.getState().defaultAudioLanguage,
        ];
        // S-mdata-038: the ladder is now the LIVE source — retain the settled
        // handle so a later master expiry has a re-mint seam to re-stamp
        // through. Set only on success: a failed/cancelled ladder must not
        // hand the rail a dead handle.
        masterHandleRef.current = handle;
      } catch (err) {
        // P5-S5: Check for access-schedule / stream-limit errors first.
        const accessError = detectAccessStreamError(err);
        if (accessError) {
          // S-ui-36 (phlix-mobile-ui-051): same law as the loadPlaybackInfo
          // arm — the Alert must not dismiss into the bare placeholder.
          setError(accessError.message);
          Alert.alert('Playback error', accessError.message, [
            { text: 'OK', onPress: () => navigation.goBack() },
          ]);
          return;
        }
        // A cancel (unmount) should not surface an error to the user.
        const message = apiErrorMessage(err, 'Transcode failed.');
        if (message !== 'Transcode preparation cancelled') {
          setError(message);
        }
      } finally {
        prepareHandleRef.current = null;
        setPreparingTranscode(false);
      }
    },
    [defaultQuality, setSubtitleTracks, setSelectedSubtitleId, setPlayerStreamInfo, navigation],
  );

  /**
   * Transcode fallback: start the HLS transcode and poll until the playlist is
   * ready, then swap the player `src` to the signed master URL. Triggered when
   * direct play errors out (once per load). Polling is cancelled on unmount.
   */
  const startTranscodeFallback = useCallback(async () => {
    if (transcodeAttempted.current) {
      return;
    }
    transcodeAttempted.current = true;
    setError(null);
    setPreparingTranscode(true);
    setTranscodeProgress(0);

    const handle = transcodeManager.prepare(itemId, {
      onProgress: (p) => setTranscodeProgress(p),
    });
    prepareHandleRef.current = handle;

    await applyTranscodeLadder(handle);
  }, [itemId, applyTranscodeLadder]);

  /**
   * S-mdata-038 (finding mobile-data-034): mid-play master re-mint. When the
   * signed HLS master ITSELF expires (its TTL passing under a longer watch —
   * the honest conditionality is recorded in the lane report: this only bites
   * when the server's playlist TTL is shorter than the watch time), the
   * settled fallback handle re-stamps fresh master + rendition bytes through
   * the `rePrepare()` seam. The server reuses the finished job, so this is
   * normally one POST with no re-encode. The CALLER (handlePlayerError)
   * spends the one-shot `hlsRemintAttempted` guard before invoking this, so
   * an expiry episode gets AT MOST one re-mint; a second expiry error
   * surfaces to the viewer instead of storming the server.
   */
  const remintHlsMaster = useCallback(
    async (source: PrepareHandle): Promise<void> => {
      setError(null);
      setPreparingTranscode(true);
      setTranscodeProgress(0);

      const handle = source.rePrepare();
      prepareHandleRef.current = handle;

      await applyTranscodeLadder(handle);
    },
    [applyTranscodeLadder],
  );

  /**
   * G3: apply a quality pick. Persists the choice to `defaultQuality` and swaps
   * the player `src` — the master playlist for `Auto` (native ABR) or the
   * chosen rung's own media playlist (a hard pin). Native players restart the
   * item from `startPosition` on a `src` change (an AVPlayer/ExoPlayer detail),
   * so we re-point `playerStartPosition` at the LIVE playback position captured
   * from `currentPositionRef` at the moment of the switch — otherwise every
   * Auto↔pin / rung↔rung switch would restart the video from the mount-time
   * position (0 for a fresh play), a device-independent UX regression (finding 1).
   */
  const handleQualitySelect = useCallback(
    (value: QualitySelection) => {
      // Snapshot where the viewer actually is BEFORE the src swap so the reload
      // resumes there. Read the ref (live source of truth), never the possibly
      // stale mount-time `startPosition`.
      const resumeAt = Math.max(0, currentPositionRef.current || 0);
      setSelectedQuality(value);
      setDefaultQuality(value);
      const playUrl = resolveQualityUrl(qualityVariants, value, qualityMasterUrl);
      const swapped: StreamInfo = {
        url: playUrl,
        stream_url: playUrl,
        protocol: 'hls',
        container: 'hls',
        size: 0,
        bitrate: 0,
        duration_seconds: 0,
      };
      setPlayerStartPosition(resumeAt);
      setStreamInfo(swapped);
      setPlayerStreamInfo(swapped);
    },
    [qualityVariants, qualityMasterUrl, setDefaultQuality, setPlayerStreamInfo],
  );

  // S-mobile-once-16: cast entry in the control row. Live streams carry their
  // route URL; on-demand items resolve their source at press time (a detail
  // payload's URL can be stale mid-watch). S-monce-047 (finding
  // mobile-once-064): that resolution is device-decodability aware — while
  // the phone plays a server-transcoded HLS ladder the handoff sends the
  // phone's ACTIVE rendition URL (getStreamUrl mints the raw signed
  // direct-play bytes the fallback title exists because of), otherwise the
  // press-time direct-play mint stands unchanged. Item-level handoff — the
  // server send routes carry no start position, so no resume offset is
  // threaded.
  const handleCast = useCastLauncher({
    mediaItemId: itemId ?? '',
    streamUrl: isLiveStream ? directStreamUrl : undefined,
    resolveStreamUrl:
      isLiveStream || !itemId
        ? undefined
        : () => castSourceUrl(streamInfo, () => playbackManager.getStreamUrl(itemId)),
    title: mediaTitle ?? undefined,
    thumbnail: castPoster,
    durationSecs: duration > 0 ? duration : undefined,
  });

  const showControlsTemporarily = () => {
    // S-ui-36 (phlix-mobile-ui-057): token the in-flight fade BEFORE touching
    // the value. stopAnimation() synchronously fires the running timing's
    // start-callback with {finished:false} (TimingAnimation.stop), so the
    // generation bump must come first — it makes that stale completion a
    // no-op instead of an immediate re-hide of the chrome we just revealed.
    hideControlsGeneration.current += 1; // void any in-flight fade (W-07 idiom)
    controlsOpacity.stopAnimation();
    setShowControls(true);
    controlsOpacity.setValue(1);
  };

  const hideControls = () => {
    const generation = hideControlsGeneration.current;
    Animated.timing(controlsOpacity, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      // A re-show bumped the token while this fade was in flight: the tap
      // owns the outcome, not this stale completion.
      if (hideControlsGeneration.current === generation) {
        setShowControls(false);
      }
    });
  };

  const toggleControls = () => {
    if (showControls) {
      hideControls();
    } else {
      showControlsTemporarily();
    }
  };

  // MOB-S25 (MOB-43): double-tap an edge of the surface = seek -/+10s. An edge
  // tap is deferred so a second tap can promote it; centre taps toggle at once.
  // The controller outlives renders; it reads the LATEST closures (toggle
  // closes over showControls, seek over duration) through this ref.
  const tapDeps = {
    toggle: toggleControls,
    seek: (delta: number) => {
      handleSeek(stepSeekSeconds(currentPositionRef.current, delta, durationRef.current));
    },
    isLive: isLiveStream,
  };
  const tapDepsRef = useRef(tapDeps);
  tapDepsRef.current = tapDeps;
  const tapControllerRef = useRef<TapController | null>(null);
  if (tapControllerRef.current === null) {
    tapControllerRef.current = createTapController({
      getWidth: () => Dimensions.get('window').width,
      onToggle: () => tapDepsRef.current.toggle(),
      onSeek: (delta) => tapDepsRef.current.seek(delta),
      isLive: () => tapDepsRef.current.isLive,
    });
  }
  useEffect(() => () => tapControllerRef.current?.dispose(), []);
  const handleSurfaceTap = (e?: GestureResponderEvent) => {
    tapControllerRef.current?.handleTap(e?.nativeEvent?.pageX);
  };

  // S-mobile-once-55: vertical edge-swipe responder law. The overlay BELOW
  // starts non-claiming (a plain tap falls through to the chrome toggle), and
  // RN re-runs move-negotiation for every touch-move; once classifyVertical-
  // Swipe says the drag is vertical-dominant, the overlay takes the responder
  // — the touchable's press is terminated, so a swipe never toggles chrome.
  // The origin is the first move sample of a touch sequence, re-seeded when
  // the touch identifier changes (a swipe that never claimed leaves its seed
  // behind; the next touch's different id clears it).
  const handleSurfaceLayout = (e: LayoutChangeEvent) => {
    gestureSurfaceSize.current = e.nativeEvent.layout;
  };
  const gestureBox = () => gestureSurfaceSize.current ?? Dimensions.get('window');

  const trackOrClassify = (e: GestureResponderEvent): VerticalSwipe | null => {
    const { pageX, pageY } = e.nativeEvent;
    // RN types the touch identifier as a number; the sequence-key comparison
    // below is string-based (and a synthesized test event may carry a string
    // or omit it) — normalise once, here, so both shapes compare correctly.
    const identifier = String(
      (e.nativeEvent as unknown as { identifier?: number | string }).identifier ?? '',
    );
    if (
      swipeOrigin.current &&
      (!identifier || swipeOrigin.current.identifier === identifier)
    ) {
      const o = swipeOrigin.current;
      return classifyVerticalSwipe({
        startX: o.x,
        startY: o.y,
        pageX,
        pageY,
        width: o.width,
        height: o.height,
        startValue:
          swipeChannel(o.x, o.width) === 'volume' ? o.startVolume : o.startBrightness,
      });
    }
    const box = gestureBox();
    swipeOrigin.current = {
      identifier,
      x: pageX,
      y: pageY,
      width: box.width,
      height: box.height,
      startVolume: volumeRef.current,
      startBrightness: brightnessRef.current,
    };
    return null;
  };

  const applySwipe = (swipe: VerticalSwipe) => {
    if (swipe.channel === 'volume') {
      volumeRef.current = swipe.value;
      setVolumeState(swipe.value);
    } else {
      brightnessRef.current = swipe.value;
    }
    if (gestureHudTimer.current) clearTimeout(gestureHudTimer.current);
    setGestureHud(swipe);
  };

  const handleGestureShouldClaim = (e: GestureResponderEvent): boolean =>
    trackOrClassify(e) !== null;

  const handleGestureMove = (e: GestureResponderEvent) => {
    const swipe = trackOrClassify(e);
    if (swipe) applySwipe(swipe);
  };

  const endGesture = () => {
    swipeOrigin.current = null;
    if (gestureHudTimer.current) clearTimeout(gestureHudTimer.current);
    gestureHudTimer.current = setTimeout(() => {
      gestureHudTimer.current = null;
      setGestureHud(null);
    }, GESTURE_HUD_FADE_MS);
  };

  const handleGestureRelease = (e: GestureResponderEvent) => {
    const swipe = trackOrClassify(e);
    if (swipe) {
      applySwipe(swipe);
      if (swipe.channel === 'brightness') {
        const applied = dispatchStagedPlayerCommand(
          playerRef,
          PHLIX_PLAYER_COMMANDS.setBrightness,
          [swipe.value],
        );
        if (!applied) {
          if (nativeNoteTimer.current) clearTimeout(nativeNoteTimer.current);
          setNativeNote(BRIGHTNESS_UNARMED_NOTE);
          nativeNoteTimer.current = setTimeout(() => {
            nativeNoteTimer.current = null;
            setNativeNote(null);
          }, NATIVE_NOTE_MS);
        }
      }
    }
    endGesture();
  };

  // Interception (e.g. the chrome stealing a started gesture) must leave no
  // half-active swipe behind: same cleanup, no commit.
  const handleGestureTerminate = () => endGesture();

  useEffect(
    () => () => {
      if (gestureHudTimer.current) clearTimeout(gestureHudTimer.current);
      if (nativeNoteTimer.current) clearTimeout(nativeNoteTimer.current);
    },
    [],
  );

  // ── M-MOBILE-15: Autoplay-next-episode — the toggle's ONLY reader ────────
  // The setting persisted at SettingsScreen since its birth but nothing ever
  // consumed it (settings theater). On a real 'ended' of a normal VOD item we
  // resolve the positional next episode (utils/autoplayNextEpisode, a pure
  // mirror of the server NextUpSelector ordering law over the existing
  // /media/{id} + /media?parentId= wire — no new endpoints, no new codes) and
  // replace() into it. Every guard lives here; ANY failure degrades to the
  // stop-behavior this screen had before (that IS the toggle-off behavior).
  //
  // S-monce-045 (finding mobile-once-062): the replace() is no longer silent.
  // A resolved advance now OPENS the countdown sheet (AutoplayCountdownSheet,
  // 5 s, cancel + play-now legs) and the navigation happens only when the
  // countdown confirms. Every guard above still runs BEFORE the sheet opens —
  // a refused advance never shows anything — and a cancel is exactly the old
  // stop-behavior. The repeat-'one' arm keeps its immediate in-place restart:
  // the mode IS the explicit intent, and replace()-onto-the-same-id does not
  // remount the param (the discovery that made that arm drive the bridge).
  //
  // One-shot keyed by itemId: the resolution attempt is registered BEFORE the
  // async fetch, so a failed next-load can never retry-storm (a second
  // 'ended' for the same item is refused; arriving at the next item re-arms
  // because its id differs). Reads go through getState() at event time — no
  // new subscription, no re-render coupling.
  const autoplayAttemptedForRef = useRef<string | null>(null);
  // S-monce-045: the announced-but-unconfirmed advance. 'queue' carries only
  // the display title — the CURSOR is the truth, so the confirm leg re-derives
  // the row through advanceAtEnd() (a cancel never moves the cursor; the
  // ended-time read is the pure peekNextAtEnd). 'walk' carries the resolved
  // id plus its fail-soft announcement title.
  const [pendingAutoplay, setPendingAutoplay] = useState<
    | { kind: 'queue'; title: string | null; forItem: string }
    | { kind: 'walk'; itemId: string; title: string | null; forItem: string }
    | null
  >(null);
  // The countdown belongs to the title that ended: any item change (including
  // the confirm's own replace) closes the sheet.
  useEffect(() => {
    setPendingAutoplay(null);
  }, [itemId]);
  const maybeAutoplayNextEpisode = useCallback(() => {
    if (isLiveStream) {
      return; // live / direct-URL streams have no "next"
    }
    if (useSyncplayStore.getState().currentGroup !== null) {
      return; // the SyncPlay group owns media selection, not this screen
    }
    // S-mobile-once-07: the music queue owns the advance AHEAD of the episode
    // toggle — the tap that built the queue is an explicit intent to play the
    // album through, whatever the VOD toggle says. The one-shot guard is
    // shared: any consumption of an 'ended' disarms the walk for this item.
    const queue = useQueueStore.getState();
    if (queue.ownsItem(itemId)) {
      if (autoplayAttemptedForRef.current === itemId) {
        return; // already tried for this item: no retry storm
      }
      autoplayAttemptedForRef.current = itemId;
      // S-monce-045: the ENDED read is the pure PEEK — the cursor moves only
      // when the countdown confirms, so a cancel leaves the queue exactly
      // where it was (advanceAtEnd here would strand the viewer mid-album).
      const next = queue.peekNextAtEnd();
      if (next === null) {
        return; // end of album with repeat 'off': the disclosed stop
      }
      if (next.id === itemId) {
        // repeat 'one': restart in place — and stays IMMEDIATE (no sheet): a
        // replace() onto the SAME id does not remount the route param, so the
        // bridge is what drives it, and the mode IS the explicit intent. The
        // one-shot re-arms because a genuine repeat must answer the NEXT
        // 'ended' too (the anti-retry-storm law guards a failed resolve, not
        // a mode that fires every track).
        autoplayAttemptedForRef.current = null;
        dispatchPlayerCommand(playerRef, 'seekTo', [0]);
        dispatchPlayerCommand(playerRef, 'play');
        return;
      }
      setPendingAutoplay({ kind: 'queue', title: next.name, forItem: itemId });
      return;
    }
    if (useSettingsStore.getState().autoPlayNextEpisode !== true) {
      return; // toggle OFF (or a legacy snapshot without the key): stop
    }
    if (autoplayAttemptedForRef.current === itemId) {
      return; // already tried for this item: no retry storm
    }
    autoplayAttemptedForRef.current = itemId;
    // S-monce-045: the walk's announce carries NO title — the resolver hands
    // back an id only, and reading the next row's name would be a NEW wire
    // read at episode end, which the M-MOBILE-15 read-discipline law
    // forbids. The sheet degrades to its untitled form (heading + clock).
    // S-mobile-once-07: a TRACK with no queue behind it (search play, hub-
    // relay frame, deep link) continues through its album via the sibling-
    // track walk on the /music rail. Every other type keeps the episode
    // walk byte-for-byte.
    const resolvedNext: Promise<string | null> =
      autoplayItemTypeRef.current === 'track'
        ? resolveNextTrackId(itemId)
        : resolveNextEpisodeId(itemId);
    resolvedNext
      .then((nextId) => {
        if (nextId === null) {
          return; // movie / finale / unanchored: the old stop-behavior
        }
        setPendingAutoplay({ kind: 'walk', itemId: nextId, title: null, forItem: itemId });
      })
      .catch(() => undefined); // wire failure → silent stop, never an Alert ambush at episode end
  }, [isLiveStream, itemId]);

  /**
   * S-monce-045: the countdown's CONFIRM leg — the moment the silent replace()
   * used to happen. The queue arm re-derives its row through advanceAtEnd()
   * (the cursor moves NOW, and a queue that moved underneath the countdown is
   * honoured, not overridden); the walk arm navigates the resolved id. A
   * pending stamped for a different item (a late resolve racing a navigation)
   * is dropped — the countdown belongs to the title that ended.
   */
  const handleAutoplayConfirm = useCallback(() => {
    const pending = pendingAutoplay;
    setPendingAutoplay(null);
    if (pending === null || pending.forItem !== itemId) {
      return;
    }
    const nav = navigation as {
      replace?: (name: string, params: RootStackParamList['Player']) => void;
    };
    if (pending.kind === 'queue') {
      const next = useQueueStore.getState().advanceAtEnd();
      if (next === null || next.id === itemId) {
        return; // the queue moved (or repeat-one took the bridge path): stop
      }
      nav.replace?.('Player', { itemId: next.id, startPosition: 0 });
      return;
    }
    // replace() (not push): the finished episode leaves the stack, so Back
    // returns to where the viewer came from, across one-episode-at-a-time
    // binges. Typed via the route params; optional-call keeps any container
    // shape safe.
    nav.replace?.('Player', { itemId: pending.itemId, startPosition: 0 });
  }, [pendingAutoplay, itemId, navigation]);

  /**
   * S-monce-045: the CANCEL leg — drop the announced advance and stay exactly
   * where the stop-behavior left the player (paused at the end, queue cursor
   * unmoved). The one-shot stays spent: a cancel is final for this item, and
   * a second 'ended' must not nag.
   */
  const handleAutoplayCancel = useCallback(() => {
    setPendingAutoplay(null);
  }, []);

  /**
   * S-mnative-015 (finding mobile-native-015): the lock-screen / headset skip
   * seam. A 'skipNext' / 'skipPrevious' request arrives from the platform media
   * session — Android's PhlixSessionPlayer seek-to-next/previous arms, iOS's
   * MPRemoteCommandCenter next/prevTrackCommand — and the queue is JS state, so
   * the native side can only ASK. The move itself is MiniPlayerDock's exact
   * idiom (nextTrack()/previousTrack(), then re-route onto the picked row), with
   * the autoplay seam's replace() rather than a push(): a skip performed on the
   * lock screen must not stack a second Player behind the current one, and Back
   * still returns to wherever the viewer came from.
   *
   * Every refusal is a silent no-op, never an error toast: the flags that gate
   * the buttons on both bridges come from the SAME store law, so a request that
   * reaches a queue which moved in the meantime (an 'ended' advance racing a
   * headset press) simply has nowhere to go.
   */
  const handleQueueSkip = useCallback(
    (direction: 'next' | 'previous') => {
      if (isLiveStream) {
        return; // live / direct-URL streams have no queue to skip through
      }
      const queue = useQueueStore.getState();
      if (!queue.ownsItem(itemId)) {
        return; // this screen is not playing out of an active queue
      }
      const target =
        direction === 'next' ? queue.nextTrack() : queue.previousTrack();
      if (target === null) {
        return; // end-of-album: the disclosed stop, same as the dock's
      }
      if (target.id === itemId) {
        // The queue picked the row already playing (prev at the front, or a
        // one-row queue). replace() onto the SAME id does not remount the route
        // param — the autoplay seam's discovery (PlayerScreen repeat-'one'
        // arm) — so drive the bridge and restart in place.
        dispatchPlayerCommand(playerRef, 'seekTo', [0]);
        dispatchPlayerCommand(playerRef, 'play');
        return;
      }
      const skipNav = navigation as {
        replace?: (name: string, params: RootStackParamList['Player']) => void;
      };
      skipNav.replace?.('Player', { itemId: target.id, startPosition: 0 });
    },
    [isLiveStream, itemId, navigation],
  );

  const handlePlaybackEvent = useCallback((event: NativeSyntheticEvent<PlaybackEvent>) => {
    const { event: playbackEvent, currentTime: ct, duration: dur } = event.nativeEvent;
    // MOB-10: every non-buffering event means the stall (if any) is over.
    playerSetIsBuffering(playbackEvent === 'buffering');
    switch (playbackEvent) {
      case 'ready':
        if (dur && dur > 0) {
          setDuration(dur);
          playerSetDuration(dur);
        }
        // S-mobile-once-12: the native rate lives on the player INSTANCE,
        // so a recreation (src/quality swap reload) silently resets it to
        // 1x. Re-apply the selection on every ready when it is non-default.
        if (playbackRateRef.current !== 1) {
          dispatchPlayerCommand(playerRef, 'setPlaybackRate', [
            playbackRateRef.current,
          ]);
        }
        // S-mobile-once-22: same instance law as the rate arm above — the
        // audio switch lives on the player instance, so a seeded or user-
        // picked track is re-dispatched on every ready. Resolved against
        // the CURRENT rail by id (the picker's ordinal join, never the
        // uuid-blind path); an id that no longer resolves dispatches nothing
        // rather than selecting a stale ordinal.
        const rearmTrackId = selectedAudioTrackIdRef.current;
        if (rearmTrackId !== null) {
          const rearmTrack = audioTracksState.find((t) => t.id === rearmTrackId);
          if (rearmTrack) {
            dispatchPlayerCommand(playerRef, 'setAudioTrack', [rearmTrack.index]);
          }
        }
        // S-mnative-015: the same instance law the rate and audio arms above
        // follow. dispatchPlayerCommand no-ops while the ref is unmounted, so a
        // setNowPlaying that rode the metadata read BEFORE the native view
        // existed was dropped, and the card stayed blank until the next title
        // change. Re-posting on every 'ready' costs one dictionary per load.
        forwardNowPlaying();
        break;
      case 'play':
        setIsPlaying(true);
        playerSetIsPlaying(true);
        // M14 (deferred lane): ongoing "Now Playing" notification (settings-gated).
        updatePlaybackNotification(true);
        // C17: a resumed tick bypasses the throttle so the server row flips
        // out of `paused` at the transition, not at the next 15s window.
        if (!isLiveStream) {
          playbackProgressReporter
            .report(
              {
                mediaItemId: itemId,
                positionSeconds: ct ?? currentPositionRef.current,
                durationSeconds: dur ?? durationRef.current,
                paused: false,
              },
              true,
            )
            .catch(() => undefined);
        }
        break;
      case 'pause':
        setIsPlaying(false);
        playerSetIsPlaying(false);
        updatePlaybackNotification(false);
        // C17: a pause is the resume point — capture it immediately.
        if (!isLiveStream) {
          playbackProgressReporter
            .report(
              {
                mediaItemId: itemId,
                positionSeconds: ct ?? currentPositionRef.current,
                durationSeconds: dur ?? durationRef.current,
                paused: true,
              },
              true,
            )
            .catch(() => undefined);
        }
        break;
      case 'ended':
        setIsPlaying(false);
        playerSetIsPlaying(false);
        dismissPlaybackNotification();
        // C17: the explicit finish signal (POST /sessions/{id}/complete,
        // reached_end=true) — the only thing that marks the item watched,
        // drops it from Continue Watching, and finalizes watch-time stats.
        if (!isLiveStream) {
          playbackProgressReporter.complete(itemId).catch(() => undefined);
          // M-MOBILE-15: the Auto-play-next toggle's one and only reader. The
          // guards (toggle/live/group/one-shot) live in the callback; the
          // fallback for every refusal is exactly the stop-behavior above.
          maybeAutoplayNextEpisode();
        }
        break;
      case 'buffering':
        // Spinner is rendered from the store's isBuffering (set above).
        break;
      case 'skipNext':
      case 'skipPrevious':
        // S-mnative-015 (finding mobile-native-015): a REQUEST, not a state
        // edge — deliberately outside the isPlaying / progress-reporter arms
        // above. A lock-screen skip flips nothing about this player's own
        // playing state (the next row's load mints its own honest 'play'
        // through the native edge grammar) and reports nothing to the server,
        // so the only thing it does is ask the queue to move.
        handleQueueSkip(playbackEvent === 'skipNext' ? 'next' : 'previous');
        break;
    }
    if (ct !== undefined) {
      // S-ui-07: publish instead of screen-state — the islands re-render, the
      // screen does not.
      publishPosition(ct);
    }
  }, [isLiveStream, itemId, playerSetDuration, playerSetIsPlaying, playerSetIsBuffering, maybeAutoplayNextEpisode, handleQueueSkip, forwardNowPlaying, updatePlaybackNotification, dismissPlaybackNotification, publishPosition, audioTracksState]);

  const handleProgress = useCallback((event: NativeSyntheticEvent<{ currentTime: number; duration: number }>) => {
    const { currentTime: ct, duration: dur } = event.nativeEvent;
    publishPosition(ct);
    if (dur > 0 && dur !== duration) {
      setDuration(dur);
      playerSetDuration(dur);
    }
    // C17: every tick feeds the reporter; the session/throttle logic lives in
    // the reporter (sub-floor and in-flight ticks are cheap no-ops there).
    if (!isLiveStream) {
      playbackProgressReporter
        .report({
          mediaItemId: itemId,
          positionSeconds: ct,
          durationSeconds: dur,
          paused: !isPlayingRef.current,
        })
        .catch(() => undefined);
      // C3 (review mobile__asphp): the SAME tick is the only place the phone
      // knows where its video sits, and until now that never reached the
      // group — reportPosition had zero callers, so this member's drift was
      // invisible to the host re-anchor (S291) and the S446 policy. The
      // service owns the cadence (≥2 s); this arm just feeds it wire-ms
      // (S293: convert once at the send boundary).
      syncPlayService.noteLocalPosition(toSyncPlayPositionMs(ct));
    }
  }, [duration, isLiveStream, itemId, playerSetDuration, publishPosition]);

  /**
   * S-mnative-034 (finding mobile-native-036): re-mint the signed direct-play
   * URL through the resolveStreamUrl seam (`castSourceUrl` over the
   * `playbackManager.getStreamUrl` mint — the same choke point the cast
   * handoff uses; the error gate guarantees the direct-play arm of it) and
   * swap the player onto the fresh bytes. A mid-play direct-play failure is
   * most often the short-lived HMAC signature going stale (an expired-URL
   * 401), and a fresh mint costs one GET — so it is spent BEFORE the
   * transcode fallback. The swap obeys the same G3 finding-1 resume law as
   * startTranscodeFallback: native players restart the item from
   * `startPosition` on a `src` change, so the LIVE position is re-pointed
   * first. When the mint rejects, yields nothing, or hands back the very URL
   * that just errored, there are no fresh bytes to retry — the transcode
   * fallback engages there and then.
   */
  const remintDirectPlayRetry = useCallback(
    async (failedUrl: string) => {
      try {
        const freshUrl = await castSourceUrl(streamInfo, () =>
          playbackManager.getStreamUrl(itemId),
        );
        if (!freshUrl || freshUrl === failedUrl) {
          // eslint-disable-next-line no-void -- intentional fire-and-forget; the fn owns its errors
          void startTranscodeFallback();
          return;
        }
        const resumeAt = Math.max(0, currentPositionRef.current || 0);
        setPlayerStartPosition(resumeAt);
        const retryStreamInfo: StreamInfo = {
          url: freshUrl,
          stream_url: freshUrl,
          protocol: 'http',
          container: '',
          size: 0,
          bitrate: 0,
          duration_seconds: 0,
        };
        setStreamInfo(retryStreamInfo);
        setPlayerStreamInfo(retryStreamInfo);
      } catch {
        // eslint-disable-next-line no-void -- intentional fire-and-forget; the fn owns its errors
        void startTranscodeFallback();
      }
    },
    [itemId, streamInfo, startTranscodeFallback, setPlayerStreamInfo],
  );

  const handlePlayerError = useCallback((event: NativeSyntheticEvent<{ error: string }>) => {
    const { error: errorMessage } = event.nativeEvent;
    // S-mdata-038 (finding mobile-data-034): the master-expiry leg runs
    // BEFORE the direct-play gate. A failure while the LIVE source is the
    // server HLS ladder is most often the signed master's own TTL passing
    // mid-play; the settled fallback handle (masterHandleRef — only non-null
    // after a ladder actually resolved) re-stamps fresh bytes through the
    // rePrepare() seam, AT MOST once per expiry episode (hlsRemintAttempted
    // is the sequence guard, reset per load with its siblings). A second
    // expiry in the same generation falls through: the direct-play gate
    // cannot fire for a protocol 'hls' source, so the error surfaces to the
    // viewer — no storm. The native bridge hands JS a prose string with no
    // reliable status field (S-native-20 scrubs the signed query off the
    // message), so — same law as the S-mnative-034 direct-play arm — the
    // cure is keyed on the SOURCE, not on parsing the error text.
    if (
      !isLiveStream &&
      streamInfo?.protocol === 'hls' &&
      masterHandleRef.current !== null &&
      !hlsRemintAttempted.current
    ) {
      hlsRemintAttempted.current = true;
      const source = masterHandleRef.current;
      // eslint-disable-next-line no-void -- intentional fire-and-forget; the fn owns its errors
      void remintHlsMaster(source);
      return;
    }
    // First direct-play failure of an error generation re-mints the signed
    // URL and retries once (S-mnative-034: an expired-HMAC 401 is cured by
    // fresh bytes, not by a server transcode); the retry's own failure
    // re-enters this arm with the token spent and lands on the transcode
    // fallback. Subsequent failures (or transcode failures) bubble up via
    // startTranscodeFallback's own error handling. Live streams (E8) have no
    // itemId transcode path, so errors surface directly.
    // S-ui-18 (phlix-mobile-ui-022): local downloads are excluded as well —
    // the local synthesis carries protocol 'http' (the union has no local
    // value), so before the isLocal marker a failing disk file satisfied this
    // gate and silently started a server transcode behind the Offline badge.
    if (
      !isLiveStream &&
      !transcodeAttempted.current &&
      !isLocalStreamInfo(streamInfo) &&
      streamInfo?.protocol === 'http'
    ) {
      if (!remintAttempted.current) {
        remintAttempted.current = true;
        // eslint-disable-next-line no-void -- intentional fire-and-forget; the fn owns its errors
        void remintDirectPlayRetry(streamInfo.url);
        return;
      }
      // eslint-disable-next-line no-void -- intentional fire-and-forget; the fn owns its errors
      void startTranscodeFallback();
      return;
    }
    setError(errorMessage || 'Playback error');
  }, [isLiveStream, startTranscodeFallback, remintHlsMaster, streamInfo, remintDirectPlayRetry]);

  // MOB-15: a grouped member's pause/play is LOCAL only; say so at the
  // button (mirrors the seek bar's member hint) for a few seconds.
  const [memberPauseHint, setMemberPauseHint] = useState(false);
  const memberPauseHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (memberPauseHintTimer.current) clearTimeout(memberPauseHintTimer.current);
    },
    [],
  );

  const handlePlayPause = () => {
    // MOB-53: light tick on play/pause toggle (Android; iOS no-op per haptics.ts).
    fireHaptic('light');
    if (isHost) {
      // Host controls directly and broadcasts to group
      if (isPlaying) {
        dispatchPlayerCommand(playerRef, 'pause');
        setIsPlaying(false);
        playerSetIsPlaying(false);
        syncPlayService.sendPause(toSyncPlayPositionMs(currentPositionRef.current));
      } else {
        dispatchPlayerCommand(playerRef, 'play');
        setIsPlaying(true);
        playerSetIsPlaying(true);
        syncPlayService.sendPlay(toSyncPlayPositionMs(currentPositionRef.current));
      }
    } else {
      // Non-hosts just control locally (playback is controlled by host)
      if (currentGroup !== null) {
        setMemberPauseHint(true);
        if (memberPauseHintTimer.current) clearTimeout(memberPauseHintTimer.current);
        memberPauseHintTimer.current = setTimeout(() => setMemberPauseHint(false), 4000);
      }
      if (isPlaying) {
        dispatchPlayerCommand(playerRef, 'pause');
        setIsPlaying(false);
        playerSetIsPlaying(false);
      } else {
        dispatchPlayerCommand(playerRef, 'play');
        setIsPlaying(true);
        playerSetIsPlaying(true);
      }
    }
  };

  /**
   * THE single seek choke point — every seek surface (the M-MOBILE-13 scrub bar
   * commit, the ±15 buttons, SkipButton intro/outro jumps) lands here, so the
   * SyncPlay group law is enforced exactly once:
   *  - Ungrouped: plain local seek (native `seekTo` is a SECONDS API).
   *  - Grouped host: the group timeline is ours to move — apply locally AND
   *    broadcast `syncplay_playback_seek`; positions go on the wire in
   *    MILLISECONDS via `toSyncPlayPositionMs` (S293: convert at the send
   *    boundary only).
   *  - Grouped NON-host: seeking is a HOST-ONLY wire command (phlix-syncplay
   *    SPEC.md §9 item 2 — the server authorizes it by the connection's host
   *    identity), and a member-local seek would desync from the group clock,
   *    so the seek is REFUSED outright. The scrub bar additionally renders
   *    non-capturing for members (`canSeek` below); this early exit is the
   *    belt for the button/skip surfaces sharing the choke point.
   */
  // MOB-18: referentially stable (reads the live position from
  // currentPositionRef) so the memoized SeekBar/SkipButton children are not
  // re-rendered by unrelated parent state changes.
  const handleSeek = useCallback((position: number) => {
    if (currentGroup && !isHost) {
      return;
    }
    dispatchPlayerCommand(playerRef, 'seekTo', [position]);
    // Capture the pre-seek position BEFORE publishing: publishPosition writes
    // the ref synchronously (the old mirror effect lagged to the next commit,
    // so the pre-seek value was still in it at this line — keep that law).
    const preSeekPosition = currentPositionRef.current;
    publishPosition(position);
    if (currentGroup && isHost) {
      syncPlayService.sendSeek(
        toSyncPlayPositionMs(preSeekPosition),
        toSyncPlayPositionMs(position),
      );
    }
  }, [currentGroup, isHost, publishPosition]);

  // MOB-30: both skip legs go through stepSeekSeconds (the clampSeekSeconds
  // arm). The old forward `Math.min(duration, …)` jumped to 0 while the
  // duration was still unknown (0) — and always on live streams. S-ui-07: the
  // live position comes from currentPositionRef (synchronously published by
  // every source), not from a screen-state value that would lag a tick.
  const handleSeekBackward = () => {
    handleSeek(stepSeekSeconds(currentPositionRef.current, -15, durationRef.current));
  };

  const handleSeekForward = () => {
    handleSeek(stepSeekSeconds(currentPositionRef.current, 15, durationRef.current));
  };

  // Resolve the absolute signed VTT URL for the selected subtitle track ('' = off).
  // Playback-info rows carry a server-relative SIGNED path; the native player is
  // handed a bare URI, so absolutize at this single prop boundary
  // (`absolutizeApiPath` passes already-absolute transcode rows through).
  const selectedSubtitleWireUrl =
    subtitleTracksState.find((t) => t.id === selectedSubtitleId)?.url ?? '';
  const selectedSubtitleUrl = selectedSubtitleWireUrl
    ? absolutizeApiPath(selectedSubtitleWireUrl)
    : '';

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.textPrimary} />
      </View>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.errorContainer}>
        <ErrorView message={error} onRetry={loadPlaybackInfo} />
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar hidden />

      {/* Video Player Area */}
      <TouchableOpacity
        activeOpacity={1}
        onPress={handleSurfaceTap}
        style={styles.playerWrapper}
      >
        {PhlixPlayerView && streamInfo?.url ? (
          <PhlixPlayerView
            ref={playerRef}
            style={styles.player}
            // Prefer the server's signed stream URL: the stream route is gated and
            // the native player gets a bare URI (no Authorization header). Falls
            // back to the unsigned url for older servers.
            src={streamInfo.stream_url || streamInfo.url}
            // S-mui-029: on a group-follow mount the ROOM's verdict owns the
            // start (autoPlayStart rides the replace params); every other
            // entry leaves autoPlayStart undefined and M-MOBILE-01's personal
            // Autoplay setting holds byte-for-byte.
            autoPlay={autoPlayStart ?? autoplayEnabled}
            startPosition={playerStartPosition}
            // S-mobile-once-55 (finding phlix-mobile-once-056): the right-half
            // vertical swipe drives this LIVE prop (1.0 stays the default);
            // both bridges apply it view-side and re-apply it on reload.
            volume={volume}
            muted={false}
            // E3: selected subtitle VTT URL ('' = off). Native rendering is
            // UNTESTED in CI (no device/sim build) — see src/native/types.ts.
            subtitleUrl={selectedSubtitleUrl}
            // S-mnative-018 (finding mobile-native-019): the Home-button PiP
            // parity gate (iOS auto-enters PiP, Android pauses — the switch
            // lets viewers choose Android's posture). Default true keeps the
            // shipped behavior; see the store field and types.ts.
            autoPictureInPicture={autoPictureInPicture}
            onPlaybackEvent={handlePlaybackEvent}
            onProgress={handleProgress}
            onError={handlePlayerError}
          />
        ) : (
          <View style={styles.playerPlaceholder}>
            <Text style={styles.playerPlaceholderText}>
              Video Player{'\n'}(Native module required)
            </Text>
            <Text style={styles.streamUrlText}>
              {streamInfo?.url || 'No stream URL'}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {/* S-mobile-once-55 (finding phlix-mobile-once-056): the vertical
          edge-swipe surface. Painted above the tap layer but under every
          chrome rail (later siblings hit-test first); it never claims the
          responder at touch start, so taps still toggle the chrome and only a
          classifier-approved vertical drag is consumed as a level gesture
          (left half = brightness, right half = volume, up = raise). */}
      <View
        testID="edgeGestureSurface"
        style={styles.gestureSurface}
        onLayout={handleSurfaceLayout}
        onStartShouldSetResponder={() => false}
        onMoveShouldSetResponder={handleGestureShouldClaim}
        onResponderGrant={handleGestureMove}
        onResponderMove={handleGestureMove}
        onResponderRelease={handleGestureRelease}
        onResponderTerminate={handleGestureTerminate}
      />
      {gestureHud && (
        <View
          style={[
            styles.gestureHud,
            // Sit the pill on the side the gesture owns (like the skip pills).
            gestureHud.channel === 'volume' ? styles.gestureHudRight : styles.gestureHudLeft,
          ]}
          pointerEvents="none"
          testID="gestureHud"
        >
          <Text style={styles.gestureHudText}>
            {gestureHud.channel === 'brightness' ? '🔅' : '🔊'}{' '}
            {Math.round(gestureHud.value * 100)}%
          </Text>
        </View>
      )}
      {nativeNote !== null && (
        <View style={styles.nativeNote} pointerEvents="none" testID="nativeNote">
          <Text style={styles.nativeNoteText}>{nativeNote}</Text>
        </View>
      )}

      {/* MOB-10: mid-playback stall indicator (non-blocking). */}
      {isBuffering && !preparingTranscode && (
        <View style={styles.bufferingOverlay} pointerEvents="none" testID="bufferingIndicator">
          <ActivityIndicator size="large" color={colors.textPrimary} />
        </View>
      )}

      {/* Transcode "Preparing…" overlay */}
      {preparingTranscode && (
        <View style={styles.preparingOverlay} pointerEvents="auto">
          <ActivityIndicator size="large" color={colors.textPrimary} />
          <Text style={styles.preparingText}>Preparing…</Text>
          {transcodeProgress > 0 && (
            <Text style={styles.preparingProgressText}>
              {Math.round(transcodeProgress)}%
            </Text>
          )}
        </View>
      )}

      {/* Skip Intro / Skip Outro overlay (positions in SECONDS).
          MOB-29: geometry from the LIVE insets (MW-107 law), not a
          SafeAreaView. A SafeAreaView pads by the insets of its OWN frame,
          so an absolute box parked at top 60 under a 47-59pt cutout got
          ~0 top padding and the pills landed on the top-bar row; in
          landscape the trailing cutout was only honoured by accident.
          S-mui-026 (finding mobile-ui-034): the crown is the MEASURED
          top-bar height + 8 gap — the bar reports its onLayout height
          (which already carries the top inset + 8 crown padding), so a
          wrapped two-row bar pushes the pills clear of the chrome instead
          of landing under the old fixed `insets.top + 60` single-row
          assumption. Until the first layout pass the single-row geometry
          stands as the fallback. Trailing edge = right inset + 20,
          matching the top bar's own side padding. */}
      <View
        testID="skipButtonsLayer"
        style={[
          styles.skipButtonsContainer,
          {
            top: topBarHeight !== null ? topBarHeight + 8 : insets.top + 60,
            right: insets.right + 20,
          },
        ]}
        pointerEvents="box-none"
      >
        {/* S-ui-07: the skip pills are the only children that care about the
            playback clock — they ride the tick island so 1 Hz progress never
            re-renders the screen around them. */}
        <PlaybackTicker tick={tick}>
          {(position) => (
            <>
              <SkipButton
                type="intro"
                marker={introMarkerBounds}
                currentTime={position}
                onSkip={handleSeek}
              />
              <SkipButton
                type="outro"
                marker={outroMarkerBounds}
                currentTime={position}
                onSkip={handleSeek}
              />
            </>
          )}
        </PlaybackTicker>
      </View>

      {/* Overlay Controls */}
      {/* MOB-18: always mounted; the fade is the native-driven opacity and
       * showControls only gates touches (pointerEvents), so toggling never
       * remounts the control subtree. */}
      <Animated.View
          testID="controlsOverlay"
          style={[styles.controlsOverlay, { opacity: controlsOpacity }]}
          pointerEvents={showControls ? 'box-none' : 'none'}
          importantForAccessibility={showControls ? 'auto' : 'no-hide-descendants'}
          accessibilityElementsHidden={!showControls}
        >
          <View
            testID="playerTopBar"
            onLayout={handleTopBarLayout}
            style={[
              styles.topBar,
              {
                // MW-107: crown by the TOP inset + 8, sides by the ACTIVE
                // edge insets — the fixed 20/20 is the fallback style only.
                paddingTop: insets.top + 8,
                paddingLeft: insets.left + 20,
                paddingRight: insets.right + 20,
              },
            ]}
          >
            <TouchableOpacity
              style={styles.closeButton}
              onPress={() => navigation.goBack()}
              accessibilityLabel="Close player"
            >
              <Text style={styles.closeButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>✕</Text>
            </TouchableOpacity>

            {mediaTitle ? (
              <Text testID="playerMediaTitle" style={styles.topBarTitle} numberOfLines={1} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                {mediaTitle}
              </Text>
            ) : null}

            <View style={styles.topBarRight}>
              {/* M3 (deferred lane): data-plan notice — mirrors the offline
                  badge, shown whenever the active connection is cellular and
                  playback is NOT a local file (which consumes no data). */}
              {onCellular && !isOfflineMode && (
                <View style={styles.cellularBadge} accessibilityLabel="Playing over mobile data">
                  <Text style={styles.cellularBadgeText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                    ⚠ Mobile data
                  </Text>
                </View>
              )}
              {/* E4: offline badge — shown when playing a local downloaded file */}
              {isOfflineMode && (
                <View style={styles.offlineBadge} accessibilityLabel="Playing offline">
                  {/* mobile-ui-054 (S-mui-041) r1 (major): the ⤓ arm the seat
                      mis-cited to DownloadsScreen — the only ⤓ in src lives
                      here. The glyph duplicates the "Offline" word and the
                      View's own label, so it rides as a presentation-marked
                      nested child (the PasskeysScreen idiom); marking the
                      outer Text would silence "Offline" too. */}
                  <Text style={styles.offlineBadgeText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                    <Text accessibilityRole="presentation">⤓ </Text>Offline
                  </Text>
                </View>
              )}

              {/* G3: Quality picker — only when a real ladder (>1 choice) exists */}
              {qualityOptions.length > 1 && (
                <TouchableOpacity
                  style={[
                    styles.qualityButton,
                    selectedQuality !== AUTO_QUALITY && styles.qualityButtonActive,
                  ]}
                  onPress={() => setShowQualityMenu(true)}
                  accessibilityLabel="Video quality"
                >
                  <Text style={styles.qualityButtonText} numberOfLines={1} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                    {activeQualityLabel(qualityOptions, selectedQuality)}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Subtitle (CC) picker — only when tracks are available */}
              {subtitleTracksState.length > 0 && (
                <TouchableOpacity
                  style={[
                    styles.syncPlayButton,
                    selectedSubtitleId && styles.syncPlayButtonActive,
                  ]}
                  onPress={() => setShowSubtitlePicker(true)}
                  accessibilityLabel="Subtitles"
                >
                  <Text style={styles.syncPlayButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>CC</Text>
                </TouchableOpacity>
              )}

              {/* P3B-S7 + S407: Audio track picker — gated on the SAME store rail the modal reads */}
              {audioTracksState.length > 0 && (
                <TouchableOpacity
                  style={[
                    styles.syncPlayButton,
                    selectedAudioTrackId && styles.syncPlayButtonActive,
                  ]}
                  onPress={() => setShowAudioPicker(true)}
                  accessibilityLabel="Audio tracks"
                >
                  <Text style={styles.syncPlayButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>🎧</Text>
                </TouchableOpacity>
              )}

              {/* S-mobile-once-12 (finding phlix-mobile-once-012): playback-
                  speed pill — a REAL native arm now exists on both bridges
                  (AVPlayer.rate / Media3 PlaybackParameters, 0.5..3.0 clamp
                  view-side). Text-pill shape follows the quality button:
                  rate labels vary in width and the fixed 44px circle class
                  is glyph-only (M-MOBILE-14 wrap law keeps the row intact). */}
              <TouchableOpacity
                style={[
                  styles.qualityButton,
                  playbackRate !== 1 && styles.qualityButtonActive,
                ]}
                onPress={() => setShowSpeedMenu(true)}
                accessibilityLabel="Playback speed"
              >
                <Text style={styles.qualityButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>
                  {formatPlaybackRate(playbackRate)}
                </Text>
              </TouchableOpacity>

              {/* S-mobile-once-55 (finding phlix-mobile-once-056): aspect-fill
                  selector pill — text-pill shape follows the quality/speed
                  buttons (M-MOBILE-14 wrap law). Opens the sheet below; the
                  active tint marks any non-default stance. */}
              <TouchableOpacity
                style={[
                  styles.qualityButton,
                  aspect !== 'fit' && styles.qualityButtonActive,
                ]}
                onPress={() => setShowAspectMenu(true)}
                accessibilityLabel="Aspect ratio"
              >
                <Text style={styles.qualityButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>⛶</Text>
              </TouchableOpacity>

              {/* SyncPlay entry (MW-117, review mobile__gameux #2): while IN a
                  room the pill is room STATE, not chrome — it lives on its own
                  always-on layer below the overlay so the control fade can no
                  longer erase it. The chrome keeps only the plain entry glyph
                  for users not in a room. */}
              {!currentGroup && (
                <TouchableOpacity
                  style={styles.syncPlayButton}
                  onPress={() => setShowSyncPlayOverlay(true)}
                  accessibilityLabel="SyncPlay"
                >
                  <Text style={styles.syncPlayButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>👥</Text>
                </TouchableOpacity>
              )}

              {/* P3-S4: Sleep Timer — badge when running, button to set/change.
                  S-mui-006: the badge mounts on the ARMED flag and reads the
                  countdown itself; the screen never sees the per-second value. */}
              {sleepArmed ? (
                <SleepTimerDisplay onPress={() => setShowSleepTimer(true)} tick={sleepTick} />
              ) : (
                <TouchableOpacity
                  style={styles.syncPlayButton}
                  onPress={() => setShowSleepTimer(true)}
                  accessibilityLabel="Sleep timer"
                >
                  <Text style={styles.syncPlayButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>🌙</Text>
                </TouchableOpacity>
              )}

              {/* S-mobile-once-16: cast entry in the row (was detail-page
                  only, finding mobile-once-029). Server-mediated, so it shows
                  on both platforms; gated on itemId because the Cast handoff
                  is item-level. */}
              {itemId && (
                <CastButton
                  compact
                  style={styles.castButton}
                  mediaItemId={itemId}
                  streamUrl={isLiveStream ? directStreamUrl : undefined}
                  resolveStreamUrl={
                    isLiveStream || !itemId
                      ? undefined
                      : () => castSourceUrl(streamInfo, () => playbackManager.getStreamUrl(itemId))
                  }
                  title={mediaTitle ?? undefined}
                  thumbnail={castPoster}
                  durationSecs={duration > 0 ? duration : undefined}
                  onPress={handleCast}
                />
              )}

              {/* P3-S4: Picture-in-Picture button. M-MOBILE-02 (review
                  mobile__casualgamer) once hid this on Android because its
                  native receiveCommand had no PiP branch — a tap there
                  dispatched a command nothing matched, making the control
                  decorative. S-mobile-once-13 (finding mobile-once-031)
                  shipped the real Android arms (receiveCommand
                  startPiP/stopPiP -> PhlixPlayerView ->
                  MainActivity.enterPhlixPictureInPicture + the manifest
                  supportsPictureInPicture declaration), so the control now
                  renders on BOTH platforms where PiP genuinely exists. The
                  Android background/MediaSession story stays feature-scale
                  and is disclosed in the README. */}
              <TouchableOpacity
                style={styles.syncPlayButton}
                onPress={handleStartPiP}
                accessibilityLabel="Picture in picture"
              >
                <Text style={styles.syncPlayButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>📺</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.centerControls}>
            <TouchableOpacity
              style={styles.seekButton}
              onPress={handleSeekBackward}
              accessibilityLabel="Rewind 15 seconds"
            >
              <Text style={styles.seekButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>-15</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.playPauseButton}
              onPress={handlePlayPause}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
            >
              <Text style={styles.playPauseButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>{isPlaying ? '⏸' : '▶'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.seekButton}
              onPress={handleSeekForward}
              accessibilityLabel="Forward 15 seconds"
            >
              <Text style={styles.seekButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>+15</Text>
            </TouchableOpacity>
          </View>
          {memberPauseHint && currentGroup !== null && !isHost && (
            <Text testID="memberPauseHint" style={styles.memberTimelineHint}>
              The host controls playback — this only pauses your own screen
            </Text>
          )}

          {/* The SeekBar row used to live here, inside the auto-hiding
              overlay — M-MOBILE-44 r2 moved it to the persistent rail below
              the overlay. This fixed-height slot keeps the overlay's
              space-between geometry (top bar at top, buttons centered)
              EXACTLY as every earlier era measured it. Keep its height in
              sync with the rail's rendered box. */}
          <View style={styles.bottomControlsSpacer} />
        </Animated.View>

      {/* MW-117 (review mobile__gameux #2): the in-group SyncPlay pill on an
          ALWAYS-ON layer — it used to fade with the chrome, silently leaving
          an active member without any reminder of the room (or of the sync
          state this pill is the only surface for). Box-none, so every tap
          but the pill's own still falls through to the video surface and
          reveals the controls; the pill keeps its historic top-right home,
          inset-padded per MW-107. */}
      {currentGroup && (
        <View
          testID="syncPlayPillLayer"
          pointerEvents="box-none"
          style={[
            styles.pillLayer,
            { top: insets.top + 8, paddingRight: insets.right + 20 },
          ]}
        >
          <SyncPlayOverlay
            onPress={() => setShowSyncPlayOverlay(true)}
            notice={membershipNotice}
          />
        </View>
      )}

      {/* M-MOBILE-44 first clause (review mobile__gameux, r2 cure): a
          persistent progress rail OUTSIDE the auto-hide gate. The bar stays
          on screen after the chrome fades; while the chrome is hidden the
          rail is display-only (pointerEvents='none'), so a tap on it falls
          through to the video surface and REVEALS the controls instead of
          risking an unintended seek — with the chrome up it is the same
          interactive scrubber it has been since M-MOBILE-13. Live TV keeps
          no rail: with no duration clock its bar was always a 0:00 artifact,
          and there the old behavior (hide everything with the chrome) is the
          honest one. */}
      {!isLiveStream && (
        <View
          testID="playerProgressRail"
          style={[
            styles.progressRail,
            {
              // MW-107: the rail keeps its 40pt floor but lifts above a real
              // home indicator, and the side padding tracks the ACTIVE
              // (rotated) edge.
              paddingLeft: insets.left + 20,
              paddingRight: insets.right + 20,
              paddingBottom: Math.max(40, insets.bottom + 16),
            },
          ]}
          pointerEvents={showControls ? 'auto' : 'none'}
        >
          {/* S-ui-07: the thumb position rides the tick island; the rail View,
              padding law and member hint stay at screen level. */}
          <PlaybackTicker tick={tick}>
            {(position) => (
              <SeekBar
                currentTime={position}
                duration={duration}
                onSeek={handleSeek}
                // S-monce-030: the sprite tile for the scrubbed instant while a
                // drag is in flight; null keeps the time-only preview.
                trickplay={trickplayPreview}
                // S-monce-045: the typed chapter rail — ticks on the bar plus
                // the next/prev arrows (the arrows obey canSeek inside).
                chapters={chapters}
                // Members follow the host timeline (host-only wire command,
                // SPEC §9) — the bar goes display-only for them.
                canSeek={currentGroup === null || isHost}
              />
            )}
          </PlaybackTicker>
          {/* m4 (review mobile__gameux): the bar going dead for members was
           * explained only inside the SyncPlay modal — on the viewing surface
           * it read as a broken scrubber. One honest line at the bar itself. */}
          {currentGroup !== null && !isHost && (
            <Text style={styles.memberTimelineHint}>
              The host controls the timeline — your playback follows theirs
            </Text>
          )}
        </View>
      )}

      {/* S-ui-07: the six sheets below used to ride EVERY screen render as
          always-mounted elements (the old 1 Hz tick churned them) and each
          kept an RN <Modal> alive while closed. They now mount on demand —
          the open transition IS the mount, and every internal effect keyed on
          `visible` still runs on mount (visible is true from frame one). */}
      {/* SyncPlay Modal */}
      {showSyncPlayOverlay && (
        <SyncPlayModal
          visible
          onClose={() => setShowSyncPlayOverlay(false)}
          itemId={itemId}
        />
      )}

      {/* P3B-S7 + S407: Subtitle picker fed the SAME store rail the CC button gates on */}
      {showSubtitlePicker && (
        <SubtitleTrackList
          visible
          tracks={subtitleTracksState}
          selected={selectedSubtitleId}
          onSelect={(trackId) => {
            // S-mobile-once-22: an explicit pick (a row, or the Off row) is
            // a user choice — spend the seeding token for the current
            // (rails, language) state so the effect cannot re-seed over it.
            seededLanguagesRef.current = [defaultSubtitleLanguage, defaultAudioLanguage];
            setSelectedSubtitleId(trackId);
          }}
          onClose={() => setShowSubtitlePicker(false)}
        />
      )}

      {/* P3B-S7 + S407 + S-mobile-once-10/10b: Audio picker fed the store rail.
          LIVE since 10b: selecting a row both persists the choice for the
          loaded title AND dispatches setAudioTrack to the native player, keyed
          by the track's numeric per-type ordinal `index` (the server's
          media_a{index}.m3u8 numbering). The wire `id` is a DB uuid that never
          reaches the manifest — dispatching it would select nothing, so the id
          resolves to its rail row here, and an unknown id is ignored rather
          than persisted (rails and player must not drift). No audio-bearing
          PROP may reach the native element: the switch rides the command
          channel only (NativeAudioSelectionBoundary.test.ts pins both).
          S-ui-07: mount-gated — closed means unmounted. */}
      {showAudioPicker && (
        <AudioTrackList
          visible
          tracks={audioTracksState}
          selected={selectedAudioTrackId}
          onSelect={(trackId) => {
            const track = audioTracksState.find((t) => t.id === trackId);
            if (!track) {
              return;
            }
            // S-mobile-once-22: an explicit pick (a row, or Off) is a user
            // choice — spend the seeding token for the current (rails,
            // language) state so the effect cannot re-seed over it.
            seededLanguagesRef.current = [defaultSubtitleLanguage, defaultAudioLanguage];
            dispatchPlayerCommand(playerRef, 'setAudioTrack', [track.index]);
            setSelectedAudioTrackId(trackId);
          }}
          onClose={() => setShowAudioPicker(false)}
        />
      )}

      {/* G3: Quality picker */}
      {showQualityMenu && (
        <QualityMenu
          visible
          options={qualityOptions}
          selected={selectedQuality}
          onSelect={handleQualitySelect}
          onClose={() => setShowQualityMenu(false)}
        />
      )}

      {/* P3-S4: Sleep Timer picker. S-ui-09 (phlix-mobile-ui-012): 'Cancel
          Timer' rides the hook's clearTimer — a distinct path that disarms
          the countdown WITHOUT firing the terminal pause; expiry is the only
          route through the onFire callback. */}
      {showSleepTimer && (
        <SleepTimerMenu
          visible
          onSelect={(minutes) => {
            startTimer(minutes);
          }}
          onCancel={clearTimer}
          onClose={() => setShowSleepTimer(false)}
        />
      )}

      {/* S-mobile-once-12: speed sheet (rows dispatch setPlaybackRate). */}
      {showSpeedMenu && (
        <SpeedMenu
          visible
          selectedRate={playbackRate}
          onSelect={selectPlaybackRate}
          onClose={() => setShowSpeedMenu(false)}
        />
      )}

      {/* S-monce-045 (finding mobile-once-062): the autoplay countdown sheet —
          the moment the silent replace() used to steal. Mount-gated per the
          S-ui-07 law (closed means UNMOUNTED, so its 1 Hz repaint never
          reaches the screen): it exists exactly while an advance is announced
          but unconfirmed. Cancel keeps today's stop-behavior. */}
      {pendingAutoplay !== null && (
        <AutoplayCountdownSheet
          visible
          nextTitle={pendingAutoplay.title}
          onConfirm={handleAutoplayConfirm}
          onCancel={handleAutoplayCancel}
        />
      )}

      {/* S-mobile-once-55: aspect sheet (rows store the session mode and fire
          the setVideoGravity command — arm live since S-mobile-once-55b).
          NOT one of the S-ui-07 sheets — left mounted per its own lane. */}
      <AspectMenu
        visible={showAspectMenu}
        selected={aspect}
        onSelect={selectAspect}
        onClose={() => setShowAspectMenu(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.black,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.black,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: colors.black,
  },
  playerWrapper: {
    flex: 1,
  },
  player: {
    flex: 1,
    backgroundColor: colors.black,
  },
  playerPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.inputBackground,
  },
  playerPlaceholderText: {
    // MW-104 promotion: this was the retired 666-gray (2.97:1-class — below
    // both floors). The census rotation of PlayerScreen off the survivor
    // list is EARNED by this promotion, not by moving the literal into a
    // token name.
    color: colors.textSecondary,
    fontSize: 16,
    textAlign: 'center',
  },
  streamUrlText: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 10,
    textAlign: 'center',
  },
  controlsOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  // M-MOBILE-14 (review mobile__gameux): the right cluster packs up to seven
  // fixed-size targets (✕ + offline/quality pill + CC + audio + sync + sleep +
  // PiP). At 320pt the max ONLINE set (offline and the quality ladder are
  // mutually exclusive by load path) needs ≈400pt in a single flex-end row —
  // RN's default flexShrink is 0, so the row overflowed and `flex-end` packed
  // it against the RIGHT edge: the ✕ (the exit affordance) was what clipped
  // off-screen, worst exactly during a SyncPlay group (overlay minWidth 80).
  // THE DEGRADATION LAW: the cluster WRAPS (bar grows downward — it lives in
  // the absolute-positioned controls overlay, so a second chrome row simply
  // floats over the video) while every target keeps its 44pt footprint
  // (flexShrink: 0 — targets never squish). A horizontal ScrollView inside the
  // bar is FORBIDDEN here: the M-MOBILE-13 fix made the player chrome host a
  // responder-capturing surface (SeekBar track captures the RN core responder
  // system, src/components/player/SeekBar.tsx header @2666d4f); a scroll view
  // in the same overlay reintroduces touch-stealing next to it.
  // `alignItems: 'flex-start'` top-aligns the ✕ with the first cluster row once
  // wrapping fires (identical render while single-line — every row is 44 tall).
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    paddingHorizontal: 20, // MW-107 fallback; live insets override inline
    paddingTop: 20,
    gap: 12,
  },
  // MW-117: always-on host for the in-group pill (top/right arrive inline
  // from the live insets). Row-end aligned so the pill sits exactly where
  // it did inside the chrome.
  pillLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 0,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  topBarTitle: {
    flex: 1,
    marginTop: 10,
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  closeButtonText: {
    color: colors.textPrimary,
    fontSize: 20,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    // The cluster box itself must be SHRINKABLE (RN default flexShrink is 0):
    // only a clamped inline width lets flexWrap break lines instead of pushing
    // the whole row off the left edge. This is the fix's hinge.
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  syncPlayButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  syncPlayButtonActive: {
    backgroundColor: 'rgba(0,102,204,0.8)',
  },
  syncPlayButtonText: {
    color: colors.textPrimary,
    fontSize: 18,
  },
  // S-mobile-once-16: row-scoped cast glyph — same 44pt non-shrinking circle
  // as its top-bar siblings (the element carries it so the cluster geometry
  // laws read the row's own style, same as CC/audio/SyncPlay/PiP).
  castButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  qualityButton: {
    height: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  qualityButtonActive: {
    backgroundColor: 'rgba(0,102,204,0.8)',
  },
  qualityButtonText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  offlineBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(0,102,204,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  offlineBadgeText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  // M3 (deferred lane): amber so it reads as a CAUTION, distinct from the
  // blue "Offline" badge it shares the top-bar slot with.
  cellularBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(191,121,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
    marginRight: 8,
  },
  cellularBadgeText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  centerControls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 40,
  },
  seekButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  seekButtonText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  playPauseButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.link,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playPauseButtonText: {
    color: colors.textPrimary,
    fontSize: 32,
  },
  // M-MOBILE-44 r2: the persistent progress rail — the SeekBar's post-auto-hide
  // home, OUTSIDE the fading overlay. Geometry mirrors the old in-overlay
  // bottomControls box (20pt side padding, 40pt bottom padding, row height 30
  // driven by the SeekBar's sliderContainer) so the chrome-up render is
  // unchanged; bottomControlsSpacer reserves the same box inside the overlay
  // (30 + 40 = 70).
  progressRail: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  // m4 — the on-bar "host drives the timeline" line for members: quiet,
  // caption-grade, never competing with the scrubber it explains.
  memberTimelineHint: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12, // M-MOBILE-45 floor (12pt) — captions obey it too
    textAlign: 'center',
    marginTop: 6,
  },
  bottomControlsSpacer: {
    height: 70,
  },
  // MOB-29: top/right are FALLBACKS only — the live insets override inline
  // (S-mui-026: top = measured top-bar height + 8 once onLayout reports,
  // pre-layout insets.top + 60; right = insets.right + 20).
  skipButtonsContainer: {
    position: 'absolute',
    top: 60,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bufferingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  preparingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  preparingText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '600',
    marginTop: 16,
  },
  preparingProgressText: {
    color: colors.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },

  // S-mobile-once-12: speed sheet chrome (MW-123 token family; the scrim
  // rgba matches the controlsOverlay/syncPlayButton raw-rgba precedent in
  // this same StyleSheet — both fonts ride at/above the M-MOBILE-45 12pt
  // floor: 20pt title, 16pt rows).
  speedScrim: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  speedSheet: {
    backgroundColor: colors.sheetBackground,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '70%',
  },
  speedSheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  speedSheetTitle: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: '600',
  },
  speedList: {
    maxHeight: 300,
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardSurface,
  },
  speedRowText: {
    color: colors.textPrimary,
    fontSize: 16,
  },
  // S-mobile-once-55 (finding phlix-mobile-once-056): gesture chrome.
  // The surface itself is invisible — it only negotiates the responder.
  // Explicit four-corner fill (this RN's type exports carry no
  // absoluteFillObject; same shape as bufferingOverlay above).
  gestureSurface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  gestureHud: {
    position: 'absolute',
    top: '40%',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  gestureHudLeft: {
    left: 16,
  },
  gestureHudRight: {
    right: 16,
  },
  gestureHudText: {
    // M-MOBILE-45: 12pt readability floor for on-screen copy.
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  nativeNote: {
    position: 'absolute',
    bottom: '30%',
    left: 24,
    right: 24,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  nativeNoteText: {
    color: colors.textPrimary,
    fontSize: 13,
    textAlign: 'center',
  },
});

export default PlayerScreen;
