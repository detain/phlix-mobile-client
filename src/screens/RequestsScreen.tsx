/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/RequestsScreen.tsx
//
// S-mobile-once-10 (phlix-mobile-once-008): the hub media-request queue.
// Lists `GET /api/v1/admin/requests?status=pending` and offers the hub's
// approve/deny legs. The action arms are ADMIN-SURFACE hub-side
// (RequestController::requireAdmin), so a member who is not a hub admin
// receives the hub's honest 403 frame through the failure Alert — the
// client never invents a local permission claim (the hub session envelope
// carries no is_admin field to check against).
//
// Mutation-failure law (phlix-mobile-ui-030): a rejected approve/deny over
// an intact list raises a user-visible Alert; the store's `error` slot only
// reaches the ErrorView while the list is empty.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  Text,
  Alert,
} from 'react-native';
import { useHubStore } from '../store/hubStore';
import { useHubRequestsStore } from '../stores/useHubRequestsStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { apiErrorMessage } from '../api/client';
import { fireHaptic } from '../utils/haptics';
import type { HubMediaRequest } from '../hub/HubAuthService';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

// S-ui-33: module-scope stable keyExtractor.
const keyExtractor = (item: HubMediaRequest) => item.id;

/** 'movie' | 'series' on the hub wire; anything else renders the bare title. */
function subtitleOf(item: HubMediaRequest): string {
  const kind = item.type === 'movie' || item.type === 'series' ? item.type : '';
  if (kind === 'series' && item.season !== null) {
    return item.episode !== null
      ? `Series · S${item.season} E${item.episode}`
      : `Series · Season ${item.season}`;
  }
  return kind === 'movie' ? 'Movie' : '';
}

const RequestsScreen: React.FC = () => {
  const hubUrl = useHubStore((s) => s.hubUrl);
  const session = useHubStore((s) => s.session);

  const requests = useHubRequestsStore((s) => s.requests);
  const loading = useHubRequestsStore((s) => s.loading);
  const error = useHubRequestsStore((s) => s.error);
  const pendingId = useHubRequestsStore((s) => s.pendingId);
  const loadRequests = useHubRequestsStore((s) => s.loadRequests);
  const approve = useHubRequestsStore((s) => s.approve);
  const deny = useHubRequestsStore((s) => s.deny);

  const [isRefreshing, setIsRefreshing] = useState(false);

  const signedInToHub = hubUrl !== null && session !== null;

  const reload = useCallback(() => {
    if (hubUrl !== null && session !== null) {
      return loadRequests(hubUrl, session);
    }
    return Promise.resolve();
  }, [hubUrl, session, loadRequests]);

  useEffect(() => {
    reload();
  }, [reload]);

  // M-MOBILE-17/18: the queue is shared admin state — requests raised
  // elsewhere surface on re-focus, and a hub switch drops + refetches.
  useFocusRefetch(reload);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await reload();
    setIsRefreshing(false);
  };

  // The destructive-arm confirmation law (M-MOBILE-40): a DENY needs an
  // explicit confirm (the requester gets a rejection notice hub-side); an
  // APPROVE adds to the server's libraries but is reversible admin work, so
  // it fires directly — the same posture the hub SPA keeps.
  const handleApprove = useCallback(
    async (item: HubMediaRequest) => {
      if (hubUrl === null || session === null) {
        return;
      }
      try {
        await approve(hubUrl, session, item.id);
      } catch (err) {
        Alert.alert(
          'Approve Failed',
          apiErrorMessage(err, 'Could not approve that request.')
        );
      }
    },
    [hubUrl, session, approve]
  );

  const handleDeny = useCallback(
    (item: HubMediaRequest) => {
      if (hubUrl === null || session === null) {
        return;
      }
      Alert.alert('Deny Request', `Deny "${item.title}"?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deny',
          style: 'destructive',
          onPress: async () => {
            try {
              await deny(hubUrl, session, item.id);
            } catch (err) {
              Alert.alert(
                'Deny Failed',
                apiErrorMessage(err, 'Could not deny that request.')
              );
            }
          },
        },
      ]);
    },
    [hubUrl, session, deny]
  );

  const renderItem = useCallback(
    ({ item }: { item: HubMediaRequest }) => {
      const busy = pendingId !== null;
      const subtitle = subtitleOf(item);
      return (
        <View style={styles.row}>
          <View style={styles.rowMain}>
            <Text style={styles.title} numberOfLines={1}>
              {item.title}
            </Text>
            {subtitle !== '' && <Text style={styles.meta}>{subtitle}</Text>}
          </View>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.actionButton, styles.approveButton, busy && styles.actionDisabled]}
              disabled={busy}
              onPress={() => handleApprove(item)}
            >
              <Text style={styles.approveText}>Approve</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, styles.denyButton, busy && styles.actionDisabled]}
              disabled={busy}
              onPress={() => {
                // M-MOBILE-40: a destructive press lands with a destructive
                // impact before the confirm dialog opens.
                fireHaptic('destructive');
                handleDeny(item);
              }}
            >
              <Text style={styles.denyText}>Deny</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    },
    [pendingId, handleApprove, handleDeny]
  );

  if (!signedInToHub) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="📥"
          title="Not signed in to Hub"
          message="Sign in to the Phlix Hub from Settings to review its request queue."
        />
      </SafeContainer>
    );
  }

  if (loading && requests.length === 0 && !isRefreshing) {
    return <LoadingSpinner fullScreen />;
  }

  if (error && requests.length === 0) {
    return <ErrorView message={error} onRetry={reload} />;
  }

  return (
    <SafeContainer edges={['top']}>
      <FlatList
        data={requests}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#fff"
          />
        }
        ListFooterComponent={
          loading && requests.length > 0 ? (
            <View style={styles.footer}>
              <LoadingSpinner />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          !loading ? (
            <EmptyState
              icon="📥"
              title="No pending requests"
              message="Media requests from members appear here for approval."
            />
          ) : undefined
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  listContent: {
    flexGrow: 1,
    padding: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
  },
  rowMain: {
    flex: 1,
    paddingRight: 12,
  },
  title: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  meta: {
    color: '#888',
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginLeft: 8,
    borderWidth: 1,
  },
  approveButton: {
    borderColor: '#0066cc',
  },
  denyButton: {
    borderColor: '#ff4444',
  },
  actionDisabled: {
    opacity: 0.4,
  },
  approveText: {
    color: '#0066cc',
    fontSize: 13,
    fontWeight: '600',
  },
  denyText: {
    color: '#ff4444',
    fontSize: 13,
    fontWeight: '600',
  },
  footer: {
    paddingVertical: 16,
  },
});

export default RequestsScreen;
