/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/AutoplayCountdownSheet.tsx
//
// S-monce-045 (finding mobile-once-062): the autoplay advance used to be a
// SILENT navigation — when a title ended with the Auto-play-next toggle on,
// PlayerScreen resolved the next episode (or the next album track) and
// replace()d into it the instant the wire answered. The viewer got no moment
// to object: the next title's chrome booted mid-thought. This sheet is that
// moment: a bottom card announcing the upcoming title with a 5-second
// countdown, a "Play now" leg that skips the wait, and a Cancel leg that
// keeps today's stop-behavior.
//
// The countdown is pure JS riding the shared AppState-aware 1 Hz tick
// (`useAppActiveInterval`, the S-ui-41 idiom the sleep timer uses): a
// backgrounded app PAUSES the countdown rather than burning seconds the
// viewer never saw, and the sheet's expiry fires `onConfirm` EXACTLY ONCE —
// the same still-armed-handle law MW-015 pins for the sleep timer's terminal
// pause. The sheet is MOUNT-GATED by its caller (S-ui-07 law): closed means
// unmounted, so the 1 Hz repaint never reaches the screen and each open
// starts from a full `AUTOPLAY_COUNTDOWN_SECONDS`.
//
// Cancel is NOT a confirm: it clears the pending advance and the player stays
// stopped — the exact pre-step behavior. Dismissing the sheet by tapping the
// scrim or the Android back button is a cancel too (the M-MOBILE-81 dismiss
// law), never an accidental advance.

import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useAppActiveInterval } from '../../utils/useAppActiveInterval';
import { useSheetBottomPad } from '../ui/ModalSheet'; // MOB-11

/** Seconds the viewer gets to object before the advance lands. */
export const AUTOPLAY_COUNTDOWN_SECONDS = 5;

interface AutoplayCountdownSheetProps {
  /** Mount-gated by the caller; kept for the repo sheet signature (Modal law). */
  visible: boolean;
  /** Displayed next to "Up next" — the resolved title, null on a failed read. */
  nextTitle: string | null;
  /** Countdown reached 0 (or "Play now" pressed): perform the advance. */
  onConfirm: () => void;
  /** Cancel / scrim / back: drop the pending advance, stay stopped. */
  onCancel: () => void;
}

/**
 * The countdown state machine, isolated for the screen harness (and its own
 * suite): remaining decrements once per active-app second; the transition to
 * 0 confirms exactly once and stays confirmed.
 *
 * The terminal decision rides the TICK, not a render effect: the decrement
 * happens on a ref, and the state mirror exists only to repaint the number.
 * That keeps the fire-once law independent of commit timing (the repo's
 * renderer-free harnesses re-invoke components by hand) and matches the
 * sleep timer's terminal-pause law (MW-015's still-armed-handle guard).
 * `confirmNow` — the "Play now" leg — shares the SAME confirmedRef latch, so
 * a press racing the terminal tick can never advance twice.
 */
export function useAutoplayCountdown(
  onConfirm: () => void,
  enabled: boolean,
): { remaining: number; confirmNow: () => void } {
  const remainingRef = React.useRef(AUTOPLAY_COUNTDOWN_SECONDS);
  const confirmedRef = React.useRef(false);
  const [, setDisplayTick] = React.useState(0);

  useAppActiveInterval(() => {
    if (confirmedRef.current) {
      return; // already fired: dead ticks never re-dispatch
    }
    remainingRef.current = Math.max(0, remainingRef.current - 1);
    if (remainingRef.current === 0) {
      confirmedRef.current = true;
      onConfirm();
    }
    // Repaint the number for the real app; harnesses read the ref-backed
    // value through the returned getter instead.
    setDisplayTick((n) => n + 1);
  }, 1000, enabled);

  const confirmNow = React.useCallback(() => {
    if (confirmedRef.current) {
      return;
    }
    confirmedRef.current = true;
    remainingRef.current = 0;
    onConfirm();
  }, [onConfirm]);

  return { remaining: remainingRef.current, confirmNow };
}

export const AutoplayCountdownSheet: React.FC<AutoplayCountdownSheetProps> = ({
  visible,
  nextTitle,
  onConfirm,
  onCancel,
}) => {
  const sheetBottomPad = useSheetBottomPad(); // MOB-11
  const { remaining, confirmNow } = useAutoplayCountdown(onConfirm, visible);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onCancel}
    >
      {/* Scrim press is a CANCEL (M-MOBILE-81 dismiss law), never an advance. */}
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={onCancel}
      >
        <View
          style={[styles.content, { paddingBottom: sheetBottomPad }]}
          testID="autoplay-countdown-sheet"
          onStartShouldSetResponder={() => true}
        >
          <Text style={styles.heading}>Up next</Text>
          {nextTitle !== null && (
            <Text testID="autoplay-countdown-title" style={styles.title} numberOfLines={1}>
              {nextTitle}
            </Text>
          )}
          <Text testID="autoplay-countdown-seconds" style={styles.count}>
            {remaining}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.cancelButton}
              testID="autoplay-countdown-cancel"
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel="Cancel autoplay"
              accessibilityHint="Stay on this title; nothing plays next"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playButton}
              testID="autoplay-countdown-now"
              onPress={confirmNow}
              accessibilityRole="button"
              accessibilityLabel="Play now"
              accessibilityHint="Skip the countdown and start the next title"
            >
              <Text style={styles.playText}>Play now</Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  content: {
    backgroundColor: '#1a1a2e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    alignItems: 'center',
  },
  heading: {
    color: '#888',
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  title: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
    maxWidth: '100%',
  },
  count: {
    color: '#0066cc',
    fontSize: 32,
    fontWeight: '700',
    marginTop: 8,
    minHeight: 40,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  // Both legs clear the 44pt platform floor (searchRailTouchTargets law).
  cancelButton: {
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  playButton: {
    minHeight: 44,
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 22,
    backgroundColor: '#0066cc',
  },
  cancelText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  playText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default AutoplayCountdownSheet;
