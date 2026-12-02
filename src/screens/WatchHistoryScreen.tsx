/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/WatchHistoryScreen.tsx
//
// Watch history screen (P4-S6). A 2-col MediaCard grid of the user's recently
// watched items with pull-to-refresh and swipe-to-delete. Tap → MediaDetail.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  Text,
  Alert,
  Pressable,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useWatchHistoryStore } from '../stores/useWatchHistoryStore';
import { apiErrorMessage } from '../api/client';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { fireHaptic } from '../utils/haptics';
import type { MediaItem } from '../types/media';
import { SafeContainer } from '../components/layout';
import { MediaCard } from '../components/media/MediaCard';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

// S-ui-33: module scope — a stable keyExtractor keeps FlatList's per-cell
// prop bookkeeping free of fresh closures on every parent render.
const keyExtractor = (item: MediaItem) => item.id;

const WatchHistoryScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<any>>();

  const items = useWatchHistoryStore((s) => s.items);
  const loading = useWatchHistoryStore((s) => s.loading);
  const error = useWatchHistoryStore((s) => s.error);
  const loadHistory = useWatchHistoryStore((s) => s.loadHistory);
  const deleteItem = useWatchHistoryStore((s) => s.deleteItem);
  const clearHistory = useWatchHistoryStore((s) => s.clearHistory);

  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadHistory();
    setIsRefreshing(false);
  };

  // M-MOBILE-17: TV/other-device watches extend history while this screen is
  // backgrounded; the store re-fetch is reentrant-guarded and never clears
  // existing rows, so re-focus refreshes the list without a spinner flash.
  useFocusRefetch(() => loadHistory());

  // S-ui-33: the Library/Search exemplar seam — stable handlers + stable
  // renderItem so MediaCard's React.memo can bail out on a parent re-render
  // (per-cell arrow onPress used to defeat the memo on every commit). The
  // hold-to-remove Pressable law (M-MOBILE-40/S-ui-47) is unchanged.
  const handleItemPress = useCallback(
    (item: MediaItem) => {
      navigation.navigate('MediaDetail', { itemId: item.id });
    },
    [navigation]
  );

  const handleDeleteItem = useCallback(
    (item: MediaItem) => {
      Alert.alert(
        'Remove from History',
        `Remove "${item.name}" from your watch history?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: async () => {
              try {
                await deleteItem(item.id);
              } catch (err) {
                // phlix-mobile-ui-030: the store records the failure in `error`,
                // but the ErrorView gate below only renders it when the list is
                // EMPTY — a rejected delete over an intact list was silently
                // swallowed here. Surface it as an Alert; the rows stay, the
                // user learns the remove failed.
                Alert.alert(
                  'Remove Failed',
                  apiErrorMessage(err, 'Could not remove that item from your watch history.'),
                );
              }
            },
          },
        ],
      );
    },
    [deleteItem]
  );

  const handleClearAll = () => {
    if (items.length === 0) {
      return;
    }
    Alert.alert(
      'Clear Watch History',
      'Remove all items from your watch history? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            try {
              await clearHistory();
            } catch (err) {
              // phlix-mobile-ui-030: same store-error gate blind spot as the
              // per-item delete — while any rows remain, the store's `error`
              // never reaches the screen. The failure must be visible here.
              Alert.alert(
                'Clear Failed',
                apiErrorMessage(err, 'Could not clear your watch history.'),
              );
            }
          },
        },
      ],
    );
  };

  const renderItem = useCallback(
    ({ item }: { item: MediaItem }) => (
      <Pressable
        onLongPress={() => {
          // M-MOBILE-40 (review mobile__gameux m6): the long-press that STARTS
          // a destructive action now lands with a destructive impact (Android).
          fireHaptic('destructive');
          handleDeleteItem(item);
        }}
        delayLongPress={500}
      >
        <MediaCard
          item={item}
          onPressItem={handleItemPress}
        />
      </Pressable>
    ),
    [handleItemPress, handleDeleteItem]
  );

  if (loading && items.length === 0 && !isRefreshing) {
    return <LoadingSpinner fullScreen />;
  }

  if (error && items.length === 0) {
    return <ErrorView message={error} onRetry={loadHistory} />;
  }

  return (
    <SafeContainer edges={['top']}>
      {items.length > 0 && (
        <View style={styles.headerActions}>
          {/* M-MOBILE-41: long-press-delete was undiscoverable — the ONLY
              affordance was a 500ms hold nobody would find by accident.
              The gesture stays, the discovery ships.
              S-ui-40 (phlix-mobile-ui-063): dropped the iOS-voiced "Press
              and" prefix — the hint now reads the same on both platforms. */}
          <Text style={styles.deleteHint}>Hold an item to remove it</Text>
          <TouchableOpacity
            style={styles.clearButton}
            onPress={handleClearAll}
          >
            <Text style={styles.clearButtonText}>Clear All</Text>
          </TouchableOpacity>
        </View>
      )}
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        numColumns={2}
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.columnWrapper}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#fff"
          />
        }
        ListFooterComponent={
          loading && items.length > 0 ? (
            <View style={styles.footer}>
              <LoadingSpinner />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          !loading ? (
            <EmptyState
              icon="📺"
              title="No watch history"
              message="Your recently watched shows and movies will appear here."
            />
          ) : undefined
        }
      />
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 5,
  },
  deleteHint: {
    color: '#888888',
    fontSize: 12,
  },
  clearButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  clearButtonText: {
    color: '#ff4444',
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    flexGrow: 1,
    padding: 20,
  },
  columnWrapper: {
    justifyContent: 'space-between',
  },
  footer: {
    paddingVertical: 16,
  },
});

export default WatchHistoryScreen;