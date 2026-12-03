/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/LibraryScreen.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { libraryManager } from '../api/LibraryManager';
import { apiErrorMessage } from '../api/client';
import { MediaItem, Library } from '../types/media';
import { useLibraryStore } from '../stores/useLibraryStore';
import {
  buildBrowseParams,
  hasActiveFilters,
  type MediaFilters,
} from '../types/search';
import {
  useMediaFilterControls,
  renderFilterButton,
  renderMediaFilterSheet,
} from './search/MediaFilterControls';
import { SafeContainer } from '../components/layout';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { MediaCard } from '../components/media/MediaCard';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';

type LibraryNavigationProp = NativeStackNavigationProp<any>;

// S-ui-33: module scope — stable keyExtractors keep FlatList's per-cell prop
// bookkeeping free of fresh closures on every parent render (both the tabs
// rail and the 2-up grid; the M-MOBILE-69 memoized seam already covers cells).
const libraryKeyExtractor = (item: Library) => item.id;
const mediaKeyExtractor = (item: MediaItem) => item.id;

const LibraryScreen: React.FC = () => {
  const navigation = useNavigation<LibraryNavigationProp>();

  const [libraries, setLibraries] = useState<Library[]>([]);
  const [selectedLibrary, setSelectedLibrary] = useState<Library | null>(null);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A failed items page: its copy plus WHICH load failed (page 1 / refresh
  // vs a later page), so Retry re-runs exactly the request that failed.
  const [pageError, setPageError] = useState<{
    message: string;
    reset: boolean;
  } | null>(null);

  // MOB-7: FlatList fires onEndReached more than once per scroll gesture, and
  // React state (isLoadingItems) only flips on the NEXT render — so two
  // events in the same tick both passed the old state-based guard and fetched
  // the SAME offset twice (duplicate cards, then a skipped page). This ref is
  // the synchronous in-flight latch: set BEFORE the await, cleared in finally.
  const loadMoreInFlightRef = useRef(false);
  // Every reset (library switch, pull-to-refresh, focus refetch) opens a new
  // generation; a page that resolves under an older generation is dropped so
  // library A's page can never be appended to library B's grid.
  const itemsGenerationRef = useRef(0);

  // MOB-S6: a reset is in flight from the moment it opens its generation until
  // it settles. A load-more fired in that window would capture the NEW
  // generation but a STALE offset (the closure predates the reset's render) and
  // append onto the reset's page 1, skipping a page — so load-more is refused
  // while this is set. The offset itself lives in a ref (written only when a
  // page lands) so no closure can ever read a stale one.
  const resetInFlightRef = useRef(false);
  const offsetRef = useRef(0);
  // Mirrors items.length for closures that outlive a render (focus refetch).
  const hasItemsRef = useRef(false);
  // MOB-S6: a background refresh (focus refetch / pull-to-refresh) that fails
  // while items are on screen is NON-blocking — the grid stays usable and the
  // auto-pager keeps running; the notice carries its own Retry in the header.
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  // S-mobile-once-54 (phlix-mobile-once-055): the sort/filter set lives in the
  // LIBRARY store — same shape the search screen keeps in useSearchStore — so
  // the grid page-1 loads honor it and the shared sheet round-trips it. The
  // controls are the Search sheet itself (useMediaFilterControls +
  // renderMediaFilterSheet): chosen filters commit to the store and re-run the
  // page-1 load; draft-only edits touch nothing.
  const filters = useLibraryStore((s) => s.filters);
  const setFilters = useLibraryStore((s) => s.setFilters);
  const filtersActive = hasActiveFilters(filters);
  const controls = useMediaFilterControls({ filters, onApply: setFilters });

  const LIMIT = 20;

  useEffect(() => {
    loadLibraries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedLibrary) {
      loadLibraryItems(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLibrary, filters]);

  const loadLibraries = async () => {
    try {
      setError(null);
      // M-MOBILE-02 (phlix-mobile-ui-029): NO inline `.catch(() => [])` here.
      // It swallowed every libraries failure into an empty array, made the
      // outer setError below dead code for this path, and a server hiccup
      // read as "you have no libraries". A rejection now falls into the
      // catch and the render shows the ErrorView retry arm instead.
      const libs = await libraryManager.getLibraries();
      setLibraries(libs);
      // Auto-select the first BROWSABLE library — music + photo libs route to
      // their dedicated screens on tap and have no items grid (E9a/E9b).
      if (libs.length > 0 && !selectedLibrary) {
        const firstBrowsable = libs.find(
          (lib) => lib.type !== 'music' && lib.type !== 'photo'
        );
        if (firstBrowsable) {
          setSelectedLibrary(firstBrowsable);
        }
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load libraries'));
    } finally {
      setIsLoading(false);
    }
  };

  const loadLibraryItems = async (reset = false, active: MediaFilters = filters) => {
    if (!selectedLibrary) {
      return;
    }
    if (!reset) {
      if (loadMoreInFlightRef.current || resetInFlightRef.current) {
        return;
      }
      loadMoreInFlightRef.current = true; // latch BEFORE the await
    }
    const generation = reset
      ? ++itemsGenerationRef.current
      : itemsGenerationRef.current;
    if (reset) {
      resetInFlightRef.current = true;
    }

    try {
      if (reset) {
        setIsLoadingItems(true);
      } else {
        setIsLoadingMore(true);
      }
      setPageError(null);
      setRefreshNotice(null);

      const newOffset = reset ? 0 : offsetRef.current;
      // S-mobile-once-54: the grid now queries the SAME server surface the
      // search browse uses (GET /media scoped by libraryId), because the
      // per-library items endpoint has no sort/filter parameters at all —
      // the chosen filters are honored server-side through these params.
      const response = await libraryManager.browseMedia({
        ...buildBrowseParams('', active),
        libraryId: selectedLibrary.id,
        limit: LIMIT,
        offset: newOffset,
      });

      if (generation !== itemsGenerationRef.current) {
        return; // superseded by a newer reset — never append a stale page
      }

      if (reset) {
        setItems(response.items);
        hasItemsRef.current = response.items.length > 0;
      } else {
        setItems((prev) => [...prev, ...response.items]);
        hasItemsRef.current = hasItemsRef.current || response.items.length > 0;
      }

      // S-mobile-once-54 r2 (review Major 1): /media enforces the parental cap
      // POST-QUERY (WebPortalRouter::getMedia → filterItems) — the SQL LIMIT/
      // OFFSET walk the UNCAPPED set, so a capped profile legitimately gets
      // short (even empty) pages while allowed rows still exist beyond the
      // current window. Page fullness is therefore NOT a reliable end-of-list
      // signal on this endpoint (the /items-era inference silently killed the
      // pager for child accounts), and advancing by SERVED rows re-serves
      // rows. The offset always walks the REQUESTED window (server, pre-gate
      // coordinates); hasMore rides the un-gated `total` /media returns, with
      // the /items-era fullness inference only as a fallback for responses
      // that omit it.
      const nextWindowStart = newOffset + LIMIT;
      offsetRef.current = nextWindowStart;
      setHasMore(
        typeof response.total === 'number'
          ? nextWindowStart < response.total
          : response.items.length === LIMIT
      );
    } catch (err) {
      console.error('Failed to load library items:', err);
      if (generation === itemsGenerationRef.current) {
        if (reset && hasItemsRef.current) {
          // MOB-S6: keep the grid and the pager; surface a non-blocking notice.
          setRefreshNotice(apiErrorMessage(err, 'Could not refresh this library'));
          return;
        }
        // MOB-7: a failed page used to vanish into console.error — the grid
        // just stopped growing. Surface it with an inline retry instead.
        setPageError({
          message: apiErrorMessage(
            err,
            reset ? 'Could not load this library' : 'Could not load more items'
          ),
          reset,
        });
      }
    } finally {
      if (reset) {
        if (generation === itemsGenerationRef.current) {
          resetInFlightRef.current = false;
          setIsLoadingItems(false);
        }
      } else {
        loadMoreInFlightRef.current = false; // finally-clear, success or not
        setIsLoadingMore(false);
      }
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadLibraryItems(true);
    setIsRefreshing(false);
  };

  // M-MOBILE-17: library membership (server-side adds) and new episodes both
  // land here on re-focus; items page-1 reset mirrors pull-to-refresh, and
  // neither loader re-shows the cold-start full-screen spinner.
  useFocusRefetch(() => {
    loadLibraries();
    return loadLibraryItems(true);
  });

  // onEndReached auto-pager. After a page failure it stays quiet (no retry
  // storm on every scroll nudge) — the footer's Retry is the explicit door.
  const handleLoadMore = () => {
    if (
      !isLoadingItems &&
      hasMore &&
      !pageError &&
      !resetInFlightRef.current &&
      !loadMoreInFlightRef.current
    ) {
      loadLibraryItems(false);
    }
  };

  // Inline retry for a failed page: page-1/refresh failures re-run the reset
  // load, later pages re-request the page that failed (offset never advanced).
  const handleRetryItems = () => {
    loadLibraryItems(pageError?.reset ?? items.length === 0);
  };

  // M-MOBILE-69: stable handler so the memoized MediaCard can bail out.
  const handleMediaPress = useCallback(
    (item: MediaItem) => {
      navigation.navigate('MediaDetail', { itemId: item.id });
    },
    [navigation]
  );

  /**
   * Library tab tap. Music and photo libraries are NOT browsed as the items
   * grid — they have dedicated experiences (artists/albums/tracks for music
   * [E9a]; date albums → viewer for photos [E9b]), so route to those screens
   * instead of selecting the library. All other library kinds keep the existing
   * grid behavior unchanged.
   */
  const handleLibraryTabPress = (item: Library) => {
    if (item.type === 'music') {
      navigation.navigate('Music', { libraryId: item.id });
      return;
    }
    if (item.type === 'photo') {
      navigation.navigate('Photos', { libraryId: item.id });
      return;
    }
    setSelectedLibrary(item);
  };

  const renderLibraryTab = ({ item }: { item: Library }) => (
    <TouchableOpacity
      style={[
        styles.libraryTab,
        selectedLibrary?.id === item.id && styles.libraryTabActive,
      ]}
      onPress={() => handleLibraryTabPress(item)}
      // M-MOBILE-68 (review mobile__crossfe Major 16): the name was speakable
      // but the ACTIVE state was color-only — tab semantics + selection state
      // so the screen reader can tell which library is on.
      accessibilityRole="tab"
      accessibilityState={{ selected: selectedLibrary?.id === item.id }}
    >
      <Text
        style={[
          styles.libraryTabText,
          selectedLibrary?.id === item.id && styles.libraryTabTextActive,
        ]}
      >
        {item.name}
      </Text>
    </TouchableOpacity>
  );

  // M-MOBILE-69 (review mobile__crossfe Major 15): hoisted + unbound seam —
  // the 2-up grid rebuilds cells only when their own item/dimensions change.
  const renderItem = useCallback(
    ({ item }: { item: MediaItem }) => (
      <MediaCard item={item} onPressItem={handleMediaPress} />
    ),
    [handleMediaPress]
  );

  if (isLoading) {
    return <LoadingSpinner fullScreen />;
  }

  if (error && libraries.length === 0) {
    return <ErrorView message={error} onRetry={loadLibraries} />;
  }

  if (libraries.length === 0) {
    return (
      <SafeContainer>
        <EmptyState
          icon="📚"
          title="No libraries"
          message="Your server doesn't have any libraries yet."
        />
      </SafeContainer>
    );
  }

  return (
    <SafeContainer edges={['top']}>
      {/* Library Tabs */}
      <View style={styles.tabsContainer}>
        <FlatList
          horizontal
          data={libraries}
          renderItem={renderLibraryTab}
          keyExtractor={libraryKeyExtractor}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsContent}
        />
      </View>

      {/* No browsable (non-music, non-photo) library is selected — e.g. a
          server whose only libraries are music/photos. The grid would
          misleadingly read "No Items", so point the user at the tabs instead. */}
      {!selectedLibrary ? (
        <EmptyState
          icon="🗂️"
          title="Select a library"
          message="Tap a library above to browse its contents."
        />
      ) : (
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={mediaKeyExtractor}
        numColumns={2}
        // M-MOBILE-69 note: the review also asked for getItemType on this
        // 2-up grid; RN 0.85's Lists layer (FlatList.d.ts/VirtualizedList)
        // has no such prop any more (grep across Libraries/Lists: zero
        // hits) — passing it would be theater, so the memoized stable-prop
        // cards carry the re-render defense here instead.
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.columnWrapper}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#fff"
          />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <View style={styles.filterBar}>
            {renderFilterButton({
              filtersActive,
              onOpen: controls.openFilters,
            })}
            {refreshNotice && items.length > 0 ? (
              <View style={styles.pageError}>
              <Text style={styles.pageErrorText} accessibilityLiveRegion="polite">
                {refreshNotice}
              </Text>
                <TouchableOpacity
                  style={styles.pageRetryButton}
                  onPress={handleRefresh}
                  accessibilityRole="button"
                  accessibilityLabel="Retry refreshing library"
                >
                  <Text style={styles.pageRetryText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        }
        ListFooterComponent={
          isLoadingItems || isLoadingMore ? (
            <LoadingSpinner size="small" />
          ) : pageError && items.length > 0 ? (
            <View style={styles.pageError}>
              <Text style={styles.pageErrorText} accessibilityLiveRegion="polite">
                {pageError.message}
              </Text>
              <TouchableOpacity
                style={styles.pageRetryButton}
                onPress={handleRetryItems}
                accessibilityRole="button"
                accessibilityLabel="Retry loading library items"
              >
                <Text style={styles.pageRetryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          isLoadingItems ? undefined : pageError ? (
            <ErrorView message={pageError.message} onRetry={handleRetryItems} />
          ) : (
            <EmptyState
              icon="🎬"
              title="No items"
              message="This library is empty."
            />
          )
        }
      />
      )}
      {renderMediaFilterSheet(controls)}
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  tabsContainer: {
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  tabsContent: {
    paddingHorizontal: 12,
  },
  libraryTab: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginHorizontal: 4,
  },
  libraryTabActive: {
    borderBottomWidth: 2,
    borderBottomColor: '#0066cc',
  },
  libraryTabText: {
    color: '#888',
    fontSize: 14,
    fontWeight: '600',
  },
  libraryTabTextActive: {
    color: '#fff',
  },
  listContent: {
    padding: 20,
  },
  // S-mobile-once-54: the header bar hosting the shared Filters button.
  filterBar: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginBottom: 4,
  },
  columnWrapper: {
    justifyContent: 'space-between',
  },
  pageError: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  pageErrorText: {
    color: '#ccc',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 8,
  },
  pageRetryButton: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: '#0066cc',
    borderRadius: 8,
  },
  pageRetryText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default LibraryScreen;
