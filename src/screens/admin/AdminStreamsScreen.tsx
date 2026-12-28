/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/AdminStreamsScreen.tsx
//
// Admin parity slice (S-mobile-once-37): live stream list per profile, the
// mobile counterpart of the web portal's active-streams admin view. The
// server exposes streams only per profile (`GET /admin/profiles/{id}/
// active-streams`), so the profile id is an explicit input — list all
// profiles via the Users surface and drill in from there.
//
// S-mui-005 (findings mobile-ui-005 + mobile-ui-006): the store rail is one
// shared slot, so every surface that reads it must know which query its rows
// belong to — the screen stamps `loadedId` when a load settles and shows the
// rows only while the input still names that profile. And the refresh rides
// the shared app-active seam instead of a raw background-ticking timer.
import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { SafeContainer } from '../../components/layout';
import { LoadingSpinner, ErrorView, EmptyState } from '../../components/ui';
import { useAuthStore } from '../../stores/useAuthStore';
import { useAdminStore } from '../../stores/useAdminStore';
import { useAppActiveInterval } from '../../utils/useAppActiveInterval';
import type { ActiveStream } from '../../types/admin';
import { activeStreamLabel } from './adminScreenHelpers';

/**
 * S-mui-018 (phlix-mobile-ui-020) cadence-export law: the poll period is an
 * EXPORT so a fake-timer test imports the seam's real value instead of
 * mirroring a literal that can drift away from the screen.
 */
export const STREAMS_POLL_MS = 10000;

const AdminStreamsScreen: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isAdmin = !!user?.is_admin;

  const activeStreams = useAdminStore((state) => state.activeStreams);
  const activeStreamsLoading = useAdminStore((state) => state.activeStreamsLoading);
  const activeStreamsError = useAdminStore((state) => state.activeStreamsError);
  const loadActiveStreams = useAdminStore((state) => state.loadActiveStreams);

  const [profileId, setProfileId] = useState('');
  // S-mui-005 (mobile-ui-005): the profile the rows currently in the shared
  // store slot were actually loaded for. Stamped only when a load SETTLES, so
  // rows and their provenance land in the same frame — while a fresh query is
  // in flight loadedId still names the last completed one and its rows stay
  // hidden under a different input.
  const [loadedId, setLoadedId] = useState('');

  const fetchStreams = useCallback(
    async (id: string) => {
      const trimmed = id.trim();
      if (isAdmin && trimmed !== '') {
        await loadActiveStreams(trimmed);
        // loadActiveStreams catches its own failures (the error rail, not a
        // throw), so this resume runs on success AND on error — the settled
        // rows/error pair always belong to the id we stamp here.
        setLoadedId(trimmed);
      }
    },
    [isAdmin, loadActiveStreams]
  );

  // S-mui-005 (mobile-ui-005): the displayed rows are the loaded profile's
  // only while the input still names it. The `loadedId !== ''` arm closes the
  // remount case: the Zustand slot survives a native-stack pop, so a fresh
  // mount would otherwise match empty-on-empty and paint the previous
  // profile's rows (or its error) under "Pick a profile".
  const rowsForInput = loadedId !== '' && profileId.trim() === loadedId;

  // Keep the list fresh while a profile is loaded (streams are live state).
  // S-mui-005 (mobile-ui-006): the tick rides the shared app-active seam —
  // backgrounded tears it down, foreground resumes it — and it only arms for
  // the profile whose rows are on screen.
  useAppActiveInterval(
    () => fetchStreams(loadedId),
    STREAMS_POLL_MS,
    isAdmin && rowsForInput && activeStreams.length > 0
  );

  const renderItem = useCallback(
    ({ item }: { item: ActiveStream }) => (
      <View style={styles.item}>
        <Text style={styles.itemTitle}>{activeStreamLabel(item.device_id, item.stream_type)}</Text>
        <Text style={styles.muted}>Session: {item.session_id}</Text>
        <Text style={styles.muted}>Started: {item.started_at}</Text>
        <Text style={styles.muted}>Last heartbeat: {item.last_heartbeat_at}</Text>
      </View>
    ),
    []
  );

  if (!isAdmin) {
    return (
      <SafeContainer>
        <ErrorView message="Administrator access is required to view active streams." />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer>
      <View style={styles.searchRow}>
        <TextInput
          style={styles.input}
          placeholder="Profile ID"
          placeholderTextColor="#8a8a99"
          autoCapitalize="none"
          autoCorrect={false}
          value={profileId}
          onChangeText={setProfileId}
          onSubmitEditing={() => fetchStreams(profileId)}
          returnKeyType="search"
        />
        <TouchableOpacity
          style={styles.goButton}
          onPress={() => fetchStreams(profileId)}
        >
          <Text style={styles.goButtonText}>Load</Text>
        </TouchableOpacity>
      </View>

      {activeStreamsLoading && (activeStreams.length === 0 || !rowsForInput) ? (
        <LoadingSpinner fullScreen />
      ) : null}

      {profileId.trim() === '' && !activeStreamsLoading ? (
        <EmptyState
          icon="📡"
          title="Pick a profile"
          message="Enter a profile ID to see its live streams."
        />
      ) : null}

      {rowsForInput && activeStreamsError && (
        <ErrorView message={activeStreamsError} onRetry={() => fetchStreams(profileId)} />
      )}

      {profileId.trim() !== '' && rowsForInput && !activeStreamsLoading && !activeStreamsError && activeStreams.length === 0 ? (
        <EmptyState
          icon="📡"
          title="No active streams"
          message="This profile has nothing playing right now."
        />
      ) : null}

      <FlatList
        data={rowsForInput ? activeStreams : []}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        refreshControl={
          <RefreshControl
            refreshing={activeStreamsLoading}
            onRefresh={() => fetchStreams(profileId)}
          />
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', padding: 12, gap: 8 },
  input: {
    flex: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#1c1c28',
    fontSize: 14,
  },
  goButton: {
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 6,
    backgroundColor: '#2b2b3d',
  },
  goButtonText: { fontSize: 14, fontWeight: '600' },
  item: {
    marginHorizontal: 12,
    marginVertical: 5,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#12121a',
  },
  itemTitle: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  muted: { color: '#8a8a99', fontSize: 12 },
});

export default AdminStreamsScreen;
