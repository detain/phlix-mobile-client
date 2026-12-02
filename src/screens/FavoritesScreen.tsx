/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/FavoritesScreen.tsx
//
// Favorites list (slice E10 favorites). A 2-col MediaCard grid of the user's
// favorited items (store-backed, useFavoritesStore) with pull-to-refresh +
// load-more + an EmptyState. Tap → MediaDetail. Reached via Settings → Library
// → Favorites.

import React, { useCallback, useEffect, useState } from 'react';
import { View, FlatList, StyleSheet, RefreshControl } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFavoritesStore } from '../stores/useFavoritesStore';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import type { MediaItem } from '../types/media';
import { SafeContainer } from '../components/layout';
import { MediaCard } from '../components/media/MediaCard';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

// S-ui-33: module scope — a stable keyExtractor keeps FlatList's per-cell
// prop bookkeeping free of fresh closures on every parent render.
const keyExtractor = (item: MediaItem) => item.id;

const FavoritesScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<any>>();

  const items = useFavoritesStore((s) => s.items);
  const loading = useFavoritesStore((s) => s.loading);
  const error = useFavoritesStore((s) => s.error);
  const hasMore = useFavoritesStore((s) => s.hasMore);
  const loadFavorites = useFavoritesStore((s) => s.loadFavorites);

  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    loadFavorites(true);
  }, [loadFavorites]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadFavorites(true);
    setIsRefreshing(false);
  };

  // M-MOBILE-17: favorites toggled on TV/web re-sync on re-focus (reset=true
  // refetches page 1; the store keeps rows until the response lands).
  useFocusRefetch(() => loadFavorites(true));

  const handleEndReached = () => {
    if (!loading && hasMore && items.length > 0) {
      loadFavorites(false);
    }
  };

  // S-ui-33: the Library/Search exemplar seam — stable handler + stable
  // renderItem so MediaCard's React.memo can bail out on a parent re-render
  // (per-cell arrow onPress used to defeat the memo on every commit).
  const handleItemPress = useCallback(
    (item: MediaItem) => {
      navigation.navigate('MediaDetail', { itemId: item.id });
    },
    [navigation]
  );

  const renderItem = useCallback(
    ({ item }: { item: MediaItem }) => (
      <MediaCard item={item} onPressItem={handleItemPress} />
    ),
    [handleItemPress]
  );

  if (loading && items.length === 0 && !isRefreshing) {
    return <LoadingSpinner fullScreen />;
  }

  if (error && items.length === 0) {
    return <ErrorView message={error} onRetry={() => loadFavorites(true)} />;
  }

  return (
    <SafeContainer edges={['top']}>
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        numColumns={2}
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.columnWrapper}
        onEndReached={handleEndReached}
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
              icon="♥"
              title="No favorites yet"
              message="Mark movies and shows as favorites to find them here."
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
  columnWrapper: {
    justifyContent: 'space-between',
  },
  footer: {
    paddingVertical: 16,
  },
});

export default FavoritesScreen;
