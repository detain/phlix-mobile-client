/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/SleepTimer.tsx
import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useSheetBottomPad } from '../ui/ModalSheet'; // MOB-11
import CloseGlyph from '../ui/CloseGlyph'; // MW-103
import { useAppActiveInterval } from '../../utils/useAppActiveInterval';
import { pluralize } from '../../utils/formatters';

const PRESET_MINUTES = [15, 30, 45, 60, 90, 120];

interface SleepTimerProps {
  visible: boolean;
  /** Called when the user picks a duration (minutes > 0). */
  onSelect: (minutes: number) => void;
  /**
   * S-ui-09 (phlix-mobile-ui-012): 'Cancel Timer' routes here — a DISTINCT
   * clear path that disarms the countdown without firing the terminal pause.
   * It used to travel as `onSelect(0)` into startTimer's fire arm, so the
   * button labelled "Cancel" paused the media it had just unscheduled.
   */
  onCancel: () => void;
  onClose: () => void;
}

/**
 * Bottom-sheet sleep-timer picker. Shows preset durations and an active
 * countdown when a timer is running. Honors `onClose` to dismiss without
 * changing the timer.
 */
export const SleepTimerMenu: React.FC<SleepTimerProps> = ({
  visible,
  onSelect,
  onCancel,
  onClose,
}) => {
  const sheetBottomPad = useSheetBottomPad(); // MOB-11
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.content, { paddingBottom: sheetBottomPad }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Sleep Timer</Text>
            <CloseGlyph onPress={onClose} accessibilityLabel="Close sleep timer" />
          </View>

          <View style={styles.presetGrid}>
            {PRESET_MINUTES.map((minutes) => (
              <TouchableOpacity
                key={minutes}
                style={styles.presetButton}
                onPress={() => {
                  onSelect(minutes);
                  onClose();
                }}
                accessibilityRole="button"
                // S-ui-26 (phlix-mobile-ui-009): the count phrase comes from
                // the app's real plural helper — a custom `minutes` of 1 used
                // to be announced 'Set sleep timer for 1 minutes'.
                accessibilityLabel={`Set sleep timer for ${pluralize(minutes, 'minute')}`}
              >
                <Text style={styles.presetText}>{minutes}m</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => {
              // S-ui-09: distinct clear path. The old `onSelect(0)` landed in
              // startTimer's fire arm and paused the media it unscheduled.
              onCancel();
              onClose();
            }}
            accessibilityRole="button"
            accessibilityLabel="Cancel sleep timer"
          >
            <Text style={styles.cancelText}>Cancel Timer</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

interface SleepTimerDisplayProps {
  remainingSeconds: number;
  onPress: () => void;
}

/**
 * Compact inline display of the running sleep-timer countdown.
 * Rendered in the player's top bar. Hidden when `remainingSeconds <= 0`.
 */
export const SleepTimerDisplay: React.FC<SleepTimerDisplayProps> = ({
  remainingSeconds,
  onPress,
}) => {
  if (remainingSeconds <= 0) return null;

  const mm = Math.floor(remainingSeconds / 60);
  const ss = remainingSeconds % 60;
  const label = `${mm}:${ss.toString().padStart(2, '0')}`;

  return (
    <TouchableOpacity
      style={styles.displayBadge}
      onPress={onPress}
      accessibilityLabel={`Sleep timer: ${label} remaining. Tap to change.`}
    >
      <Text style={styles.displayBadgeText}>🌙 {label}</Text>
    </TouchableOpacity>
  );
};

/** Hook: manages sleep-timer countdown, calls `onFire` when it expires. */
export const useSleepTimer = (onFire: () => void) => {
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  // S-ui-41 (phlix-mobile-ui-072): the 1 Hz countdown runs on the shared
  // AppState-aware tick — backgrounding the app stops burning wake cycles on
  // a frozen countdown and foregrounding resumes it. `running` is the armed
  // flag; like the old still-armed handle it separates EXPIRY from CANCEL.
  const [running, setRunning] = useState(false);

  // Clear timer helper
  const clearTimer = () => {
    setRunning(false);
    setRemainingSeconds(0);
  };

  const startTimer = (minutes: number) => {
    if (minutes <= 0) {
      // S-ui-09 (phlix-mobile-ui-012): a non-positive duration is a CANCEL,
      // not an expiry. Disarming `running` (and resetting the countdown) in
      // the same batch keeps the terminal transition guard below inert — so
      // cancelling never dispatches the pause. The old arm called onFire()
      // here, making the historic 'Cancel Timer' route (onSelect(0) →
      // startTimer(0)) pause the media it had just unscheduled. Natural
      // expiry fires ONLY from the transition effect below.
      setRunning(false);
      setRemainingSeconds(0);
      return;
    }
    const total = minutes * 60;
    setRemainingSeconds(total);
    setRunning(true);
  };

  // MW-015 (review mobile__crossfe): the tick stays a PURE decrement — React
  // 19 StrictMode double-invokes updater functions in development, so side
  // effects belong in the effect below, which commits once per transition.
  useAppActiveInterval(
    () => setRemainingSeconds((prev) => Math.max(0, prev - 1)),
    1000,
    running
  );

  // Terminal arm (MW-015): watches the countdown's transition to zero and
  // disarms + fires ONCE, after the commit. The `running` flag separates
  // EXPIRY (the tick reached 0 while the countdown is still armed) from an
  // explicit cancel (startTimer(0)/clearTimer have already disarmed it), so
  // cancelling never fires the pause and an expiry never double-fires.
  useEffect(() => {
    if (remainingSeconds === 0 && running) {
      setRunning(false);
      onFire();
    }
    // Fresh `onFire` closes over the committing render; a mid-countdown
    // identity change re-runs this effect and the `running` guard below keeps
    // the re-run inert — only the expiry transition itself fires the pause.
  }, [remainingSeconds, running, onFire]);

  return { remainingSeconds, startTimer, clearTimer };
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
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
  },
  presetButton: {
    width: '30%',
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#2d2d44',
    alignItems: 'center',
  },
  presetText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  cancelButton: {
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#3d1a1a',
    alignItems: 'center',
  },
  cancelText: {
    color: '#ff6b6b',
    fontSize: 16,
    fontWeight: '600',
  },
  // MOB-28: the running-timer badge sits in the player top bar beside the
  // 44x44 circle controls and is itself a button (tap to change). 6pt
  // padding on 13pt ink measured ~28pt — under the 44pt floor and visibly
  // shorter than its row-mates. minHeight 44 + centred ink matches the
  // row geometry; flexShrink 0 keeps a wrapping bar from squeezing it.
  displayBadge: {
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    minHeight: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  displayBadgeText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
});

export default SleepTimerMenu;
