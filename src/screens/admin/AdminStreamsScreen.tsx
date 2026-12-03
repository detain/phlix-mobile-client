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
import React, { useCallback, useEffect, useState } from 'react';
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
import type { ActiveStream } from '../../types/admin';
import { activeStreamLabel } from './adminScreenHelpers';

const AdminStreamsScreen: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isAdmin = !!user?.is_admin;

  const activeStreams = useAdminStore((state) => state.activeStreams);
  const activeStreamsLoading = useAdminStore((state) => state.activeStreamsLoading);
  const activeStreamsError = useAdminStore((state) => state.activeStreamsError);
  const loadActiveStreams = useAdminStore((state) => state.loadActiveStreams);

  const [profileId, setProfileId] = useState('');

  const fetchStreams = useCallback(
    (id: string) => {
      const trimmed = id.trim();
      if (isAdmin && trimmed !== '') {
        loadActiveStreams(trimmed);
      }
    },
    [isAdmin, loadActiveStreams]
  );

  // Keep the list fresh while a profile is loaded (streams are live state).
  useEffect(() => {
    if (!isAdmin || activeStreams.length === 0) {
      return;
    }
    const timer = setInterval(() => fetchStreams(profileId), 10000);
    return () => clearInterval(timer);
  }, [isAdmin, activeStreams.length, profileId, fetchStreams]);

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

      {activeStreamsLoading && activeStreams.length === 0 ? (
        <LoadingSpinner fullScreen />
      ) : null}

      {profileId.trim() === '' && !activeStreamsLoading ? (
        <EmptyState
          icon="📡"
          title="Pick a profile"
          message="Enter a profile ID to see its live streams."
        />
      ) : null}

      {activeStreamsError && (
        <ErrorView message={activeStreamsError} onRetry={() => fetchStreams(profileId)} />
      )}

      {profileId.trim() !== '' && !activeStreamsLoading && !activeStreamsError && activeStreams.length === 0 ? (
        <EmptyState
          icon="📡"
          title="No active streams"
          message="This profile has nothing playing right now."
        />
      ) : null}

      <FlatList
        data={activeStreams}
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
