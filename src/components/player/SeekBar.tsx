/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/SeekBar.tsx
//
// M-MOBILE-13 (review mobile__gameux): this bar used to be decorative — the
// component destructured `onSeek` as `_onSeek` and every surface here was a
// plain View with no responder, so a drag did nothing. It is now a real
// scrubber, dependency-free:
//
//  - The track captures the RN core RESPONDER system (onStartShouldSetResponder
//    / grant / move / release) — the same no-extra-package idiom the repo's
//    modal surfaces already lean on (the unused @react-native-community/slider
//    dependency was dropped in MOB-S24; this hand-rolled scrubber is the
//    ratified surface).
//  - While a drag is in flight the bar renders the DRAG position, not the
//    ticker: the native `onProgress` stream keeps repainting `currentTime`
//    several times a second and would fight the finger. The ticker is only
//    visually paused here — PlayerScreen keeps receiving real position events
//    (the resume reporter feeds on them); nothing but this display defers.
//  - MOB-44: the drag PREVIEW (thumb + progress fill) is driven by Reanimated
//    shared values and an animated style, so per-move repaints run on the UI
//    thread with no React re-render. Only the whole-second time label rides
//    React state (it re-renders once per displayed second, not per pixel).
//  - The seek COMMITS EXACTLY ONCE, on release. Move events are preview-only;
//    seeking per-pixel is a native seek-thrash bug class.
//  - Units: SECONDS end to end. `currentTime`/`duration` are the internal
//    seconds clock and `onSeek` fires seconds — the native `seekTo` is a
//    seconds API (src/native/types.ts; the Android impl multiplies by 1000 at
//    its own boundary). SyncPlay wire milliseconds are converted ONLY at the
//    PlayerScreen send boundary (`toSyncPlayPositionMs`); never in here.
//
// S-monce-030 (review mobile-once-031): the drag band now carries a TRICKPLAY
// PREVIEW — while a drag is in flight the scrubbed instant is shown as the
// sprite tile the server pre-generated for it, not just as a time. Everything
// about it is opt-in on the `trickplay` prop:
//
//  - Absent (no rail on this server for this item, a rail whose sheet could
//    not be measured, or a caller that never fetched one) renders EXACTLY the
//    previous surface — the time-only display. The degradation is the absence
//    of a node, not a fallback branch inside one, so the pre-existing drag
//    laws above cannot be disturbed by this feature being broken.
//  - Present: the tile for the DRAG position (never the ticker — same pause
//    rule as the thumb) is cropped out of the sheet by translating the whole
//    sheet inside a clipped window. The crop math is pure and unit-tested in
//    src/utils/trickplay.ts; nothing in here decides geometry.
//  - The sheet URL is the server's MINTED signed path, absolutized by the
//    fetch layer (`absolutizeApiPathAsync`) before it ever reaches this file.
//    SeekBar never rewrites it: the `exp`/`sig`/`pid` query IS the credential
//    (server S-http-03), so a re-written path would HMAC-fail.
//  - The band is `pointerEvents="none"`: it is a preview, and it must never
//    take the responder away from the track mid-drag.
//
// Grouped (SyncPlay) disposition lives with the caller via `canSeek`: the wire
// makes seeking a HOST-ONLY command (phlix-syncplay SPEC.md §9 item 2 —
// `syncplay_playback_seek` is authorized by the server against the connection's
// identity), and a member-local seek desyncs from the group clock. PlayerScreen
// therefore passes `canSeek={false}` while the viewer is a non-host member and
// this bar renders as a live, non-capturing progress display.
//
// S-mui-020 (review mobile-ui-023): the bar is now a SLIDER to assistive tech,
// not just to thumbs. The responder surface carries accessibilityValue
// {min:0, max:duration, now:currentTime} on every render (a grouped member can
// HEAR where the playhead sits even though the bar is display-only for them),
// and while a local seek is authorized it also carries
// accessibilityRole="adjustable" plus the iOS increment/decrement actions —
// each one step of `DOUBLE_TAP_SEEK_SECONDS` (the repo's own relative-seek
// law, src/utils/doubleTapSeek.ts) run through `stepSeekSeconds` (the same
// clamp as every other seek: back floors at 0, forward caps AT the duration).
// The step math never consults the measured track, so — unlike touch capture
// — the adjustable semantics are deliberately NOT gated on `trackWidth`: a
// VoiceOver user can seek before the first onLayout lands. The responder band
// (sliderContainer, which the absolute scrub surface stretches over) is >=
// the repo's 44pt platform floor (searchRailTouchTargets law); the visual
// track stays thin inside it.

import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import type {
  AccessibilityActionEvent,
  GestureResponderEvent,
  LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { fireHaptic } from '../../utils/haptics';
import { DOUBLE_TAP_SEEK_SECONDS } from '../../utils/doubleTapSeek';
import { stepSeekSeconds } from '../../syncplay/wireUnits';
import {
  TRICKPLAY_PREVIEW_WIDTH,
  trickplayPreviewLayout,
  type TrickplayPreview,
} from '../../utils/trickplay';

interface SeekBarProps {
  /** Live playback clock in SECONDS (fed by the native progress ticker). */
  currentTime: number;
  /** Total length in SECONDS; 0 until the player reports metadata. */
  duration: number;
  /** Commit callback — fires EXACTLY ONCE on drag release, in SECONDS. */
  onSeek: (position: number) => void;
  /**
   * False renders the bar as display-only (no drag capture): grouped members
   * follow the host timeline — see the header for the wire law behind it.
   */
  canSeek: boolean;
  /**
   * S-monce-030: the item's trickplay sheet (minted sprite URL + measured
   * grid), resolved by the caller through `trickplayManager.getPreview`.
   * Null/absent — no rail on this server, an unmeasurable sheet, or a caller
   * that never asked — renders the previous time-only drag display.
   */
  trickplay?: TrickplayPreview | null;
}

/**
 * Pure touch→seconds mapping: clamps a track-relative X to [0, trackWidth]
 * and scales it onto the duration. Unit-testable in isolation; an unmeasured
 * track (width 0) or unknown duration can only produce 0, never NaN.
 */
export function scrubSecondsFromLocation(
  locationX: number,
  trackWidth: number,
  duration: number,
): number {
  if (trackWidth <= 0 || duration <= 0) {
    return 0;
  }
  const fraction = Math.min(Math.max(locationX / trackWidth, 0), 1);
  return fraction * duration;
}

function formatTime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const SeekBarImpl: React.FC<SeekBarProps> = ({
  currentTime,
  duration,
  onSeek,
  canSeek,
  trickplay = null,
}) => {
  // Non-null while a drag is in flight: the preview position in SECONDS.
  // Doubles as the "ticker visually paused" flag (see header).
  const [dragSeconds, setDragSeconds] = React.useState<number | null>(null);
  // Measured track width; 0 until the first onLayout, which is exactly why
  // responder capture is gated on it — an unmapped track must never commit a
  // bogus position-0 seek.
  const [trackWidth, setTrackWidth] = React.useState(0);

  // UI-thread preview: `dragActive` gates the override, `dragFraction` is the
  // 0..1 thumb position. Moves write these directly (no setState per move).
  const dragActive = useSharedValue(0);
  const dragFraction = useSharedValue(0);

  const isScrubbing = canSeek && duration > 0 && trackWidth > 0;
  // S-mui-020: the adjustable (screen-reader) semantics deliberately SKIP the
  // trackWidth gate touch capture needs — an increment/decrement step is pure
  // time arithmetic, so VoiceOver can seek before the first onLayout lands.
  const isAdjustable = canSeek && duration > 0;
  const displayedSeconds = dragSeconds ?? currentTime;
  const fraction = duration > 0 ? displayedSeconds / duration : 0;

  const previewStyle = useAnimatedStyle(() => {
    'worklet';
    return dragActive.value === 1
      ? { width: `${dragFraction.value * 100}%` as `${number}%` }
      : {};
  });
  const thumbPreviewStyle = useAnimatedStyle(() => {
    'worklet';
    return dragActive.value === 1
      ? { left: dragFraction.value * trackWidth }
      : {};
  });

  /** Preview-only: shared value on the UI thread + whole-second label state. */
  const previewAt = (event: GestureResponderEvent): void => {
    const seconds = secondsFromEvent(event);
    dragFraction.value = duration > 0 ? seconds / duration : 0;
    dragActive.value = 1;
    setDragSeconds(Math.floor(seconds));
  };

  const endPreview = (): void => {
    dragActive.value = 0;
    setDragSeconds(null);
  };

  const secondsFromEvent = (event: GestureResponderEvent): number =>
    scrubSecondsFromLocation(event.nativeEvent.locationX, trackWidth, duration);

  const handleLayout = (event: LayoutChangeEvent): void => {
    setTrackWidth(event.nativeEvent.layout.width);
  };

  const handleResponderRelease = (event: GestureResponderEvent): void => {
    const targetSeconds = secondsFromEvent(event);
    endPreview();
    // MOB-53: light tick on scrub commit (Android; iOS no-op per haptics.ts).
    fireHaptic('light');
    onSeek(targetSeconds);
  };

  /**
   * S-mui-020 (finding mobile-ui-023): iOS increment/decrement actions (and
   * the Android adjustable equivalent) step the playhead by the repo's own
   * relative-seek law (`DOUBLE_TAP_SEEK_SECONDS`, src/utils/doubleTapSeek.ts)
   * through the shared clamp seam (`stepSeekSeconds`) — the same arithmetic
   * every other relative seek in the player runs, from the ANNOUNCED position.
   */
  const handleAccessibilityAction = (event: AccessibilityActionEvent): void => {
    const { actionName } = event.nativeEvent;
    if (actionName !== 'increment' && actionName !== 'decrement') {
      return;
    }
    const delta =
      actionName === 'increment'
        ? DOUBLE_TAP_SEEK_SECONDS
        : -DOUBLE_TAP_SEEK_SECONDS;
    // Same commit tick as a drag release — a step IS a seek commit.
    fireHaptic('light');
    onSeek(stepSeekSeconds(displayedSeconds, delta, duration));
  };

  // S-monce-030 (finding mobile-once-031): the sprite tile for the DRAG
  // position. Derived from the SAME whole-second state the time label rides,
  // so a drag recomputes it once per displayed second — not per pixel — and
  // the preview follows the finger under the same ticker-pause rule as the
  // thumb. Null the instant the drag ends, and null whenever there is no
  // sheet: the band below is then absent, not empty.
  const dragPreview =
    dragSeconds !== null && trickplay !== null
      ? {
          spriteUrl: trickplay.spriteUrl,
          layout: trickplayPreviewLayout(
            trickplay.sheet,
            dragSeconds,
            TRICKPLAY_PREVIEW_WIDTH,
          ),
        }
      : null;

  const adjustableHandlers = isAdjustable
    ? {
        accessibilityRole: 'adjustable' as const,
        accessibilityActions: [
          { name: 'increment', label: 'Skip forward' },
          { name: 'decrement', label: 'Skip backward' },
        ],
        onAccessibilityAction: handleAccessibilityAction,
      }
    : {};

  const scrubbingHandlers = isScrubbing
    ? {
        onStartShouldSetResponder: () => true,
        onResponderGrant: previewAt,
        onResponderMove: previewAt,
        onResponderRelease: handleResponderRelease,
        // System takeover (e.g. a notification steal): drop the preview,
        // NEVER commit an abandoned drag.
        onResponderTerminate: endPreview,
      }
    : {};

  return (
    <View style={styles.wrapper}>
      {dragPreview !== null && dragPreview.layout !== null && (
        /* The drag band: a clipped window onto the sprite sheet, positioned by
           translating the WHOLE sheet so the wanted tile fills the window. No
           per-tile image exists on the wire, and cropping client-side keeps the
           signed URL untouched (the token is in its query). */
        <View
          style={styles.previewBand}
          testID="seek-trickplay"
          accessibilityElementsHidden
          pointerEvents="none"
        >
          <View
            style={[
              styles.previewWindow,
              {
                width: dragPreview.layout.windowWidth,
                height: dragPreview.layout.windowHeight,
              },
            ]}
          >
            <Image
              source={{ uri: dragPreview.spriteUrl }}
              style={[
                styles.previewImage,
                {
                  width: dragPreview.layout.imageWidth,
                  height: dragPreview.layout.imageHeight,
                  left: dragPreview.layout.offsetX,
                  top: dragPreview.layout.offsetY,
                },
              ]}
              resizeMode="stretch"
            />
          </View>
          <Text style={styles.previewTime}>{formatTime(displayedSeconds)}</Text>
        </View>
      )}
      <View style={styles.container}>
        <Text style={styles.timeText}>{formatTime(displayedSeconds)}</Text>
        <View style={styles.sliderContainer}>
          <View style={styles.sliderTrack}>
            <Animated.View
              style={[
                styles.sliderProgress,
                { width: `${fraction * 100}%` },
                previewStyle,
              ]}
            />
          </View>
          <Animated.View
            style={[
              styles.sliderThumb,
              { left: fraction * trackWidth },
              thumbPreviewStyle,
            ]}
            pointerEvents="none"
          />
          {/* Measurement lives on the ALWAYS-rendered surface: without a width
              the bar cannot map a touch, and capture is gated on exactly that
              width being known (isScrubbing) — no bogus position-0 commits. */}
          <View
            style={styles.scrubSurface}
            testID="seek-track"
            onLayout={handleLayout}
            accessibilityLabel="Seek"
            /* S-mui-020: the value is carried on EVERY render — a grouped
               member (canSeek=false) can HEAR where the playhead sits even
               though the bar is display-only for them. */
            accessibilityValue={{
              min: 0,
              max: Math.floor(duration),
              now: Math.floor(displayedSeconds),
            }}
            {...adjustableHandlers}
            {...scrubbingHandlers}
          />
        </View>
        <Text style={styles.timeText}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // S-monce-030: the band column sits ABOVE the row, so the scrubber's own
  // geometry (and every touch law keyed on it) is what it was. The rail parent
  // is a stretch column, so this wrapper spans the same width the row always
  // did and the inner `flex: 1` slider keeps its locationX math.
  wrapper: {
    flexDirection: 'column',
  },
  previewBand: {
    alignItems: 'center',
    gap: 4,
    marginBottom: 8,
  },
  previewWindow: {
    overflow: 'hidden',
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  // Absolute inside the clipped window: the offsets are negative, which is how
  // the wanted tile is slid into view.
  previewImage: {
    position: 'absolute',
  },
  previewTime: {
    color: '#fff',
    fontSize: 12,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  timeText: {
    color: '#fff',
    fontSize: 12,
    minWidth: 50,
  },
  // S-mui-020 (finding mobile-ui-023): this container IS the responder band —
  // the absolute scrub surface stretches over it (top/bottom 0), so its height
  // is the touch target. It must clear the repo's own 44pt platform floor
  // (searchRailTouchTargets law); the visual track stays 4px inside it.
  sliderContainer: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.3)',
    borderRadius: 2,
  },
  sliderProgress: {
    height: '100%',
    backgroundColor: '#0066cc',
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#fff',
    marginLeft: -8,
    // Centred on the 44pt band: track mid 22 − half-thumb 8 (S-mui-020).
    top: 14,
  },
  // Transparent full-height capture layer over the track: the responder
  // surface is deliberately larger than the 4px visual track — a thumb you
  // can hit with a thumb. pointerEvents="none" on the decorative thumb keeps
  // locationX math on this layer's own frame.
  scrubSurface: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
});

export const SeekBar = React.memo(SeekBarImpl);

export default SeekBar;
