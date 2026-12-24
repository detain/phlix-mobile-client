/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/SharedWithMeScreen.tsx
//
// S-mobile-once-10 (phlix-mobile-once-008): the hub "Shared With Me" surface.
// Lists the INCOMING arm of the hub's `GET /api/v1/me/shares` roster — the
// libraries other hub members have granted to this account — read through the
// existing hub session and fed by the serverScope cascade (a hub server switch
// drops the cached rows in the same frame; M-MOBILE-18 law, wired in
// src/store/serverScope.ts).
//
// The rails speak the HUB (not a media server), so the whole surface is
// gated on a live hub session: with no session the screen renders an honest
// "sign in to the hub" EmptyState rather than firing a bearer-less request.

import React, { useCallback, useEffect, useState } from 'react';
import { View, FlatList, StyleSheet, RefreshControl, Text } from 'react-native';
import { useHubStore } from '../store/hubStore';
import { useSharedWithMeStore } from '../stores/useSharedWithMeStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import type { HubSharedLibrary } from '../hub/HubAuthService';
import { SafeContainer } from '../components/layout';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

// tunnel-033: '' is the hub's ALL-LIBRARIES sentinel — a wildcard grant,
// never an identifier. Render the wildcard copy for it; never re-validate.
const WILDCARD_LIBRARY_LABEL = 'All libraries';

// S-ui-33: module-scope stable keyExtractor (a share row's identity).
const keyExtractor = (item: HubSharedLibrary) => item.shareId;

/** The library label, honoring the '' wildcard sentinel. */
function libraryLabel(item: HubSharedLibrary): string {
  return item.libraryId === '' || item.libraryName === ''
    ? WILDCARD_LIBRARY_LABEL
    : item.libraryName;
}

const SharedWithMeScreen: React.FC = () => {
  const hubUrl = useHubStore((s) => s.hubUrl);
  const session = useHubStore((s) => s.session);

  const shares = useSharedWithMeStore((s) => s.shares);
  const loading = useSharedWithMeStore((s) => s.loading);
  const error = useSharedWithMeStore((s) => s.error);
  const loadShares = useSharedWithMeStore((s) => s.loadShares);

  const [isRefreshing, setIsRefreshing] = useState(false);

  // The roster needs a live hub session; without one there is nothing to
  // fetch (the EmptyState below is the honest surface, not a failed call).
  const signedInToHub = hubUrl !== null && session !== null;

  const reload = useCallback(() => {
    if (hubUrl !== null && session !== null) {
      return loadShares(hubUrl, session);
    }
    return Promise.resolve();
  }, [hubUrl, session, loadShares]);

  useEffect(() => {
    reload();
  }, [reload]);

  // M-MOBILE-17/18: shares granted/revoked elsewhere re-sync on focus, and
  // the serverScope cascade + generation wake-up refetch on a hub switch.
  useFocusRefetch(reload);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await reload();
    setIsRefreshing(false);
  };

  // S-ui-33: stable renderItem. These rows are grants on OTHER members'
  // servers, so there is no in-app detail route to push (the media lives
  // behind the granting server); the row is informational, not tappable.
  const renderItem = useCallback(
    ({ item }: { item: HubSharedLibrary }) => (
      <View style={styles.row}>
        <View style={styles.rowMain}>
          <Text style={styles.libraryName} numberOfLines={1}>
            {libraryLabel(item)}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {item.serverName}
            {item.ownerName === '' ? '' : ` · from ${item.ownerName}`}
          </Text>
        </View>
        <View style={styles.rowAside}>
          <Text style={styles.permission}>{item.permissionLevel}</Text>
          {/* No item count by law: the hub's incoming projection hardcodes
              library_item_count 0 for every row (phlix-hub
              src/Hub/LibrarySharingHandler.php:685), so rendering it would
              state a fabricated fact about someone else's library — the estate
              legislated the same field in phlix-hub
              web-ui/src/utils/shareLiveness.ts:46-47 ("NOT displayed"). */}
        </View>
      </View>
    ),
    []
  );

  if (!signedInToHub) {
    return (
      <SafeContainer edges={['top']}>
        <EmptyState
          icon="🔗"
          title="Not signed in to Hub"
          message="Sign in to the Phlix Hub from Settings to see libraries shared with you."
        />
      </SafeContainer>
    );
  }

  if (loading && shares.length === 0 && !isRefreshing) {
    return <LoadingSpinner fullScreen />;
  }

  if (error && shares.length === 0) {
    return <ErrorView message={error} onRetry={reload} />;
  }

  return (
    <SafeContainer edges={['top']}>
      <FlatList
        data={shares}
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
          loading && shares.length > 0 ? (
            <View style={styles.footer}>
              <LoadingSpinner />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          !loading ? (
            <EmptyState
              icon="🔗"
              title="Nothing shared with you yet"
              message="When another hub member shares a library with you, it appears here."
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
  rowAside: {
    alignItems: 'flex-end',
  },
  libraryName: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  meta: {
    color: '#888',
    fontSize: 12,
    marginTop: 2,
  },
  permission: {
    color: '#0066cc',
    fontSize: 13,
    fontWeight: '600',
  },
  footer: {
    paddingVertical: 16,
  },
});

export default SharedWithMeScreen;
