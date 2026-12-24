/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/CastScreen.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner, ErrorView, EmptyState } from '../components/ui';
import { useCastStore } from '../stores/useCastStore';
import {
  CAST_BACKENDS,
  backendLabel,
  canResume,
  canSeek,
  canStop,
  type CastBackend,
  type CastDevice,
} from '../types/cast';
import { apiErrorMessage } from '../api/client';
import type { RootStackParamList } from '../types/navigation';
import { formatTime, pluralize, transportLabels } from '../utils/formatters';
import { useAppActiveInterval } from '../utils/useAppActiveInterval';

const POLL_INTERVAL_MS = 2500;
const SEEK_STEP_MS = 15000;

/**
 * Human copy for the cast transport state vocabulary (phlix-mobile-ui-032 /
 * S-ui-25). Keys are lowercased because the wire is mixed-case by backend:
 * ChromaCast/DLNA pass through `NO_MEDIA`/`PAUSED_PLAYBACK` style tokens and
 * some UPnP devices report uppercase `PLAYING`/`TRANSITIONING`. Unknown (or
 * future) states read as "Unknown" rather than leaking the wire token.
 */
const TRANSPORT_STATE_LABELS: Record<string, string> = {
  playing: 'Playing',
  paused: 'Paused',
  paused_playback: 'Paused',
  buffering: 'Buffering',
  transitioning: 'Buffering',
  stopped: 'Stopped',
  idle: 'Idle',
  no_media: 'Idle',
};

const transportStateLabel = (state: string): string =>
  TRANSPORT_STATE_LABELS[state.toLowerCase()] ?? 'Unknown';

// MW-098 (review mobile__casualgamer #1): this file used to carry a local
// `errText` helper that echoed `err.message` — raw axios text ("Network
// Error", "Request failed with status code 404") straight into the user's
// Alert. Every failure surface here now rides the repo's single REST error
// door, apiErrorMessage: catalog copy for a known code, quarantined server
// prose otherwise, transport-class guidance for response-less failures.

type CastNavigationProp = NativeStackNavigationProp<RootStackParamList, 'Cast'>;

const CastScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, 'Cast'>>();
  const navigation = useNavigation<CastNavigationProp>();
  const { mediaItemId, streamUrl, title, thumbnail, durationSecs } = route.params;

  const devices = useCastStore((s) => s.devices);
  const isDiscovering = useCastStore((s) => s.isDiscovering);
  const discoverError = useCastStore((s) => s.discoverError);
  const activeDevice = useCastStore((s) => s.activeDevice);
  const activeMedia = useCastStore((s) => s.activeMedia);
  const transport = useCastStore((s) => s.transport);

  const discover = useCastStore((s) => s.discover);
  const castTo = useCastStore((s) => s.castTo);
  const pause = useCastStore((s) => s.pause);
  const resume = useCastStore((s) => s.resume);
  const seek = useCastStore((s) => s.seek);
  const refreshStatus = useCastStore((s) => s.refreshStatus);
  const setScreenVisible = useCastStore((s) => s.setScreenVisible);
  const disconnect = useCastStore((s) => s.disconnect);
  const stopAndDisconnect = useCastStore((s) => s.stopAndDisconnect);

  const [connecting, setConnecting] = useState(false);
  // Local scrub position (ms) for the seek controls (server gives no live ms).
  // phlix-mobile-ui-023: it is an OPTIMISTIC tally — a rejected seek rolls it
  // back (see handleSeek). Live position sync lands with the data-group leg
  // that carries session_position through CastManager.normalizeStatus.
  const [positionMs, setPositionMs] = useState(0);

  // Status poll liveness flag only; the interval itself is the shared
  // AppState-aware hook (S-ui-41 / phlix-mobile-ui-072) keyed off
  // `activeDevice` — no leaked timers on unmount OR when the device clears,
  // and a backgrounded app performs ZERO poll work.
  const mountedRef = useRef(true);

  // Publish mount state so the root-mounted CastSessionPill stands down while
  // this controller is on screen and re-appears on ANY exit (Done link or the
  // native header back, which always bypassed the in-screen handler).
  useEffect(() => {
    setScreenVisible(true);
    return () => setScreenVisible(false);
  }, [setScreenVisible]);

  // Discover on mount.
  useEffect(() => {
    // eslint-disable-next-line no-void -- fire-and-forget; discover owns its errors
    void discover();
  }, [discover]);

  // Void-returning wrapper so RefreshControl/ErrorView callbacks don't surface
  // a dangling promise (discover owns its own errors).
  const handleDiscover = useCallback(() => {
    // eslint-disable-next-line no-void -- fire-and-forget; discover owns its errors
    void discover();
  }, [discover]);

  // Drive the status poll off `activeDevice`: an immediate read when a device
  // becomes active (badge appears without waiting a full tick), then the
  // shared AppState-aware interval — torn down on unmount, when the active
  // device clears, AND while the app is backgrounded.
  useEffect(() => {
    if (!activeDevice) {
      return;
    }
    // eslint-disable-next-line no-void -- fire-and-forget; refreshStatus owns its errors
    void refreshStatus();
  }, [activeDevice, refreshStatus]);

  useAppActiveInterval(
    // eslint-disable-next-line no-void -- fire-and-forget; refreshStatus owns its errors
    () => void refreshStatus(),
    POLL_INTERVAL_MS,
    !!activeDevice
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleSelect = async (device: CastDevice) => {
    setConnecting(true);
    try {
      await castTo(device, {
        mediaItemId,
        mediaUrl: streamUrl,
        title,
        thumbnail,
        durationSecs,
      });
      setPositionMs(0);
    } catch (err) {
      Alert.alert('Cast failed', apiErrorMessage(err, 'Could not cast to this device.'));
    } finally {
      if (mountedRef.current) {
        setConnecting(false);
      }
    }
  };

  const handlePauseResume = async () => {
    const playing = transport?.state !== 'paused';
    try {
      if (playing) {
        await pause();
      } else {
        await resume();
      }
    } catch (err) {
      // M-MOBILE-87 (review mobile__writer Minor 33): 'Transport' was internal
      // vocabulary leaking to users.
      Alert.alert('Playback control failed', apiErrorMessage(err, 'Could not change playback.'));
    }
  };

  const handleSeek = async (deltaMs: number) => {
    // phlix-mobile-ui-023: the counter moves optimistically so the UI answers
    // the tap immediately — but the DEVICE has only moved if the transport
    // call succeeds. On rejection the tally must return to the pressed-from
    // value, or every refused ±15s tap permanently desyncs it from playback.
    // S-mui-033 (finding mobile-ui-043): the rollback is GUARDED. Two rapid
    // taps race (seek(B) then seek(C)); when B rejects AFTER C landed, an
    // unguarded setPositionMs(prev) rewinds the counter to A — clobbering
    // C's accepted position. The functional setter is the equality check:
    // revert only while the tally still reads `next` (what THIS operation
    // wrote); a newer write leaves it standing.
    const prev = positionMs;
    const next = Math.max(0, prev + deltaMs);
    setPositionMs(next);
    try {
      await seek(next);
    } catch (err) {
      setPositionMs((current) => (current === next ? prev : current));
      Alert.alert('Seek failed', apiErrorMessage(err, 'Could not seek.'));
    }
  };

  const handleStop = async () => {
    try {
      // Clearing the stored active device disarms the poll hook above.
      await stopAndDisconnect();
    } catch (err) {
      Alert.alert('Stop failed', apiErrorMessage(err, 'Could not stop playback.'));
    }
  };

  // "Done" only closes THIS screen (M-MOBILE-16). The session deliberately
  // survives in the store: the device keeps playing AND stays controllable —
  // the cast transport is server-mediated HTTP keyed by device id, so keeping
  // `activeDevice` is all re-entry needs. The root CastSessionPill becomes the
  // reachability surface; stopping remains possible from it (re-open → Stop).
  const handleDone = () => {
    navigation.goBack();
  };

  const renderDevice = ({ item }: { item: CastDevice }) => (
    <TouchableOpacity
      style={styles.deviceCard}
      onPress={() => handleSelect(item)}
      disabled={connecting}
    >
      <View style={styles.deviceIdentity}>
        <Text style={styles.deviceName} numberOfLines={1}>
          {item.name}
        </Text>
        {item.detail ? (
          <Text style={styles.deviceMeta} numberOfLines={1}>
            {item.detail}
          </Text>
        ) : null}
      </View>
      <Text style={styles.deviceBackend}>{backendLabel(item.backend)}</Text>
    </TouchableOpacity>
  );

  // ── Transport view (a device is active) ──
  if (activeDevice) {
    const backend: CastBackend = activeDevice.backend;
    const playing = transport?.state !== 'paused';
    return (
      <SafeContainer edges={['top']}>
        <View style={styles.transportContainer}>
          {/* Session truth, not route params: re-entry can happen from ANY
              title's detail page while this cast runs another one. */}
          <Text style={styles.transportTitle} numberOfLines={2}>
            {activeMedia?.title ?? 'Now Casting'}
          </Text>
          <Text style={styles.transportDevice}>
            {activeDevice.name} · {backendLabel(backend)}
          </Text>

          <View style={styles.statusBadgeRow}>
            <Text style={styles.statusBadge}>
              {transport?.active === false
                ? transportStateLabel('idle')
                : transport?.state
                  ? transportStateLabel(transport.state)
                  : 'Connecting…'}
            </Text>
          </View>

          {canSeek(backend) ? (
            <View style={styles.seekRow}>
              <TouchableOpacity
                style={styles.seekButton}
                onPress={() => handleSeek(-SEEK_STEP_MS)}
                accessibilityLabel={transportLabels.rewind.spoken}
              >
                <Text style={styles.seekText}>{transportLabels.rewind.visible}</Text>
              </TouchableOpacity>
              <Text style={styles.seekPosition}>
                {/* M-MOBILE-78 (review mobile__gameux Minor 28): "7245s" was a
                    second clock in the same product — h:mm:ss like everywhere
                    else now. */}
                {formatTime(positionMs / 1000)}
              </Text>
              <TouchableOpacity
                style={styles.seekButton}
                onPress={() => handleSeek(SEEK_STEP_MS)}
                accessibilityLabel={transportLabels.forward.spoken}
              >
                <Text style={styles.seekText}>{transportLabels.forward.visible}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.controlsRow}>
            {/* Pause always supported; resume gated (DLNA can't resume). */}
            <TouchableOpacity
              style={[styles.controlButton, styles.controlPrimary]}
              onPress={handlePauseResume}
              disabled={!playing && !canResume(backend)}
              accessibilityLabel={
                playing
                  ? transportLabels.pause.spoken
                  : transportLabels.resume.spoken
              }
            >
              <Text style={styles.controlText}>
                {playing
                  ? transportLabels.pause.visible
                  : transportLabels.resume.visible}
              </Text>
            </TouchableOpacity>

            {canStop(backend) ? (
              <TouchableOpacity
                style={[styles.controlButton, styles.controlDanger]}
                onPress={handleStop}
                accessibilityLabel={transportLabels.stop.spoken}
              >
                <Text style={styles.controlText}>
                  {transportLabels.stop.visible}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.sessionLinks}>
            {/* Explicit detach: forgets the session on the PHONE (the device
                keeps playing) and returns to the picker — the deliberate,
                labelled version of what "Done" used to do silently. */}
            <TouchableOpacity style={styles.backLink} onPress={disconnect}>
              <Text style={styles.backLinkText}>
                Switch device (leaves {activeDevice.name} playing)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.backLink} onPress={handleDone}>
              <Text style={styles.backLinkText}>
                Done — keep casting to {activeDevice.name}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeContainer>
    );
  }

  // ── Discovery picker (no active device) ──
  if (isDiscovering && devices.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <LoadingSpinner fullScreen />
      </SafeContainer>
    );
  }

  if (discoverError && devices.length === 0) {
    return (
      <SafeContainer edges={['top']}>
        <ErrorView message={discoverError} onRetry={handleDiscover} />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Cast to a device</Text>
        <Text style={styles.headerSubtitle}>
          {pluralize(devices.length, 'device')} found
        </Text>
      </View>

      <FlatList
        data={devices}
        keyExtractor={(item) => `${item.backend}:${item.id}`}
        renderItem={renderDevice}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isDiscovering}
            onRefresh={handleDiscover}
            tintColor="#0066cc"
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon="📡"
            title="No cast devices found"
            message={`Searched ${CAST_BACKENDS.map(backendLabel).join(
              ', '
            )} on your network. Pull to refresh.`}
          />
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#888',
    fontSize: 14,
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    flexGrow: 1,
  },
  deviceCard: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    marginBottom: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  deviceIdentity: {
    flex: 1,
    marginRight: 8,
  },
  deviceName: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  deviceMeta: {
    color: '#888',
    fontSize: 13,
    marginTop: 4,
  },
  deviceBackend: {
    color: '#0066cc',
    fontSize: 13,
    fontWeight: '600',
  },
  // Transport view
  transportContainer: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  transportTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '700',
  },
  transportDevice: {
    color: '#888',
    fontSize: 15,
    marginTop: 6,
  },
  statusBadgeRow: {
    marginTop: 20,
    alignItems: 'flex-start',
  },
  statusBadge: {
    color: '#0066cc',
    fontSize: 15,
    fontWeight: '600',
    backgroundColor: '#2d2d44',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    textTransform: 'capitalize',
  },
  seekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 28,
  },
  seekButton: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  seekText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  seekPosition: {
    color: '#888',
    fontSize: 14,
  },
  controlsRow: {
    flexDirection: 'row',
    marginTop: 28,
    gap: 12,
  },
  controlButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  controlPrimary: {
    backgroundColor: '#0066cc',
  },
  controlDanger: {
    backgroundColor: '#5a1a1a',
  },
  controlText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  backLink: {
    paddingVertical: 14,
    alignItems: 'center',
  },
  sessionLinks: {
    marginTop: 'auto',
    paddingBottom: 8,
  },
  backLinkText: {
    color: '#888',
    fontSize: 15,
  },
});

export default CastScreen;
