/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/MiniPlayerDock.tsx
//
// S-mobile-once-07 (finding mobile-once-005): the mini-player dock — the
// always-visible surface for the music queue OUTSIDE the player screen. The
// queue store is the state; this is its remote: explicit next/prev over the
// queue, the shuffle + repeat mode buttons, a tap back into the Player, and
// the honest end-of-album disclosure ("ends after this track" when repeat is
// off at the tail — the stop is a decision, not a dead end).
//
// It renders ONLY while a queue is active and the full Player screen is NOT
// the focused route (the player has its own chrome; stacking a dock on it
// would be the same title twice). Focus is read off the navigation container
// ('state'/'ready' listeners — the ref buffers listeners registered before
// mount, so boot order cannot strand the first transition).
//
// S-mnative-015 (finding mobile-native-015) shipped the lock-screen half of
// this surface for real: Android's media3 MediaSessionService and iOS's
// MPNowPlayingInfoCenter/MPRemoteCommandCenter, fed by the setNowPlaying
// command, with next/prev on the lock screen routed back through the SAME store
// laws this dock uses. That does not make this dock redundant — it is the
// IN-APP control and stays deliberately silent when the app is not foreground,
// while the system surface owns the lock screen. Background AUDIO remains a
// separate disclosed divergence (README law): iOS keeps playing behind a closed
// app on its .playback session; Android's M14 onHostPause hard-pause is
// unchanged by this step and its revisit is a separate owner call.

import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from '../../navigation';
import { useQueueStore, nextRepeatMode, type RepeatMode } from '../../stores/useQueueStore';
import { colors } from '../../theme/tokens';

const REPEAT_GLYPH = '🔁';
const REPEAT_ONE_GLYPH = '🔂';
const SHUFFLE_GLYPH = '🔀';

/** The mode button's disclosure copy (tests pin the map). */
export const repeatModeLabel = (mode: RepeatMode): string => {
  if (mode === 'all') {
    return 'Repeat: all';
  }
  return mode === 'one' ? 'Repeat: one' : 'Repeat: off';
};

/** Is the full Player the focused route right now? (Fail-safe false pre-ready.) */
const readPlayerFocus = (): boolean => {
  const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
  return route?.name === 'Player';
};

const MiniPlayerDock: React.FC = () => {
  const tracks = useQueueStore((state) => state.tracks);
  const currentIndex = useQueueStore((state) => state.currentIndex);
  const shuffle = useQueueStore((state) => state.shuffle);
  const repeat = useQueueStore((state) => state.repeat);
  const source = useQueueStore((state) => state.source);

  // Hide while the full Player owns the screen. The INITIAL read is
  // synchronous (not effect-deferred): a dock that renders one frame on top
  // of the player before its focus effect lands is the bug the effect would
  // only ever discover. The listeners re-read on every transition after.
  const [onPlayer, setOnPlayer] = useState(readPlayerFocus);
  useEffect(() => {
    const read = () => setOnPlayer(readPlayerFocus());
    const unsubscribers = [
      navigationRef.addListener('state', read),
      navigationRef.addListener('ready', read),
    ];
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  // The dock sits on the home indicator — bottom inset padding is its job
  // (MW-107 law: geometry from LIVE insets, never a hardcoded constant).
  const insets = useSafeAreaInsets();

  const current =
    currentIndex >= 0 && currentIndex < tracks.length ? tracks[currentIndex] : null;
  if (current === null || onPlayer) {
    return null;
  }

  const meta = current.artist ?? current.album ?? source ?? '';
  // End-of-album disclosure: the next 'ended' stops when repeat is off and
  // there is no ordered successor — linearly at the tail, or in shuffle at
  // the permutation's last slot (indexOf is the store's own law).
  const atTail = shuffle
    ? useQueueStore.getState().shuffleOrder?.indexOf(currentIndex) === tracks.length - 1
    : currentIndex === tracks.length - 1;
  const endsAfterThis = atTail && repeat === 'off';

  const open = () => {
    if (navigationRef.isReady()) {
      navigationRef.navigate('Player', { itemId: current.id });
    }
  };
  const goNext = () => {
    const next = useQueueStore.getState().nextTrack();
    if (next && navigationRef.isReady()) {
      navigationRef.navigate('Player', { itemId: next.id });
    }
  };
  const goPrevious = () => {
    const previous = useQueueStore.getState().previousTrack();
    if (previous && navigationRef.isReady()) {
      navigationRef.navigate('Player', { itemId: previous.id });
    }
  };
  const toggleShuffle = () => useQueueStore.getState().toggleShuffle();
  const cycleRepeat = () => useQueueStore.getState().setRepeat(nextRepeatMode(repeat));
  const clearQueue = () => useQueueStore.getState().clear();

  return (
    <View style={[styles.dock, { paddingBottom: 8 + insets.bottom }]} testID="mini-player-dock">
      <TouchableOpacity
        style={styles.info}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Open player — ${current.name}`}
      >
        <Text style={styles.glyph}>💿</Text>
        <View style={styles.textBlock}>
          <Text style={styles.title} numberOfLines={1}>
            {current.name}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {`${currentIndex + 1}/${tracks.length}${meta !== '' ? ` · ${meta}` : ''}${
              endsAfterThis ? ' · ends after this track' : ''
            }`}
          </Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.control}
        onPress={toggleShuffle}
        accessibilityRole="button"
        accessibilityLabel={shuffle ? 'Shuffle on' : 'Shuffle off'}
      >
        <Text style={[styles.controlGlyph, shuffle && styles.controlActive]}>
          {SHUFFLE_GLYPH}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.control}
        onPress={cycleRepeat}
        accessibilityRole="button"
        accessibilityLabel={repeatModeLabel(repeat)}
      >
        <Text
          style={[
            styles.controlGlyph,
            repeat !== 'off' && styles.controlActive,
          ]}
        >
          {repeat === 'one' ? REPEAT_ONE_GLYPH : REPEAT_GLYPH}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.control}
        onPress={goPrevious}
        accessibilityRole="button"
        accessibilityLabel="Previous track"
      >
        <Text style={styles.controlGlyph}>⏮</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.control}
        onPress={goNext}
        accessibilityRole="button"
        accessibilityLabel="Next track"
      >
        <Text style={styles.controlGlyph}>⏭</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.control}
        onPress={clearQueue}
        accessibilityRole="button"
        accessibilityLabel="Clear queue"
      >
        <Text style={styles.controlMuted}>✕</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sheetBackground,
    borderTopColor: colors.cardSurface,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  glyph: {
    fontSize: 18,
    marginRight: 8,
  },
  textBlock: {
    flex: 1,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 1,
  },
  control: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  controlGlyph: {
    fontSize: 16,
    // Mode glyphs are emoji — they ignore `color` — so the active/inactive
    // distinction rides opacity, which every glyph family honors.
    opacity: 0.55,
  },
  controlActive: {
    opacity: 1,
  },
  controlMuted: {
    fontSize: 14,
    color: colors.textSecondary,
  },
});

export default MiniPlayerDock;
