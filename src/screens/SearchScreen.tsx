/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/SearchScreen.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSearchStore } from '../stores/useSearchStore';
import { MediaItem } from '../types/media';
import { SafeContainer } from '../components/layout';
import { SearchBar } from '../components/ui/SearchBar';
import { MediaCard } from '../components/media/MediaCard';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { GridSkeleton } from '../components/ui/ContentSkeleton';
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../utils/textScalePolicy';
import { ErrorView } from '../components/ui/ErrorView';
import {
  RAIL_LETTERS,
  RAIL_BUTTON_LAYOUT,
  railLetterTouchRect,
  activeLetters,
  hasActiveFilters,
  searchGridColumns,
} from './search/searchScreenHelpers';
import {
  useMediaFilterControls,
  renderFilterButton,
  renderMediaFilterSheet,
} from './search/MediaFilterControls';

type SearchNavigationProp = NativeStackNavigationProp<any>;

// M-MOBILE-19 (r2 wiring law): the screen computes its rail touch geometry
// THROUGH the helper seam — railLetterTouchRect() is the single source of
// truth for what a letter occupies on screen; the StyleSheet below never
// copies raw constants. The screen-level test (SearchScreen.test.tsx) pins
// the flattened footprint of the RENDERED tree, so ripping this binding out
// (feeding the styles from raw literals instead) turns that test red —
// the r1 review's M2b mutation could previously ship silently. Values are
// identical to the r1-shipped geometry (44x44pt); only the conduit changed.
const RAIL_LETTER_TOUCH = railLetterTouchRect();

// mobile-ui-009 (S-mui-008): module scope — a stable keyExtractor keeps
// FlatList's per-cell prop bookkeeping free of fresh closures on every
// parent render (the S-ui-33 pattern; the inline arrow re-minted one per
// keystroke).
const keyExtractor = (item: MediaItem) => item.id;

const SearchScreen: React.FC = () => {
  const navigation = useNavigation<SearchNavigationProp>();
  // M-MOBILE-39 (review mobile__gameux m5): column count follows the LIVE
  // window width via the pure seam `searchGridColumns` (was frozen at
  // module-scope Dimensions + a hardcoded two-column grid).
  const { width: windowWidth } = useWindowDimensions();

  const query = useSearchStore((s) => s.query);
  const filters = useSearchStore((s) => s.filters);
  const results = useSearchStore((s) => s.results);
  const total = useSearchStore((s) => s.total);
  const loading = useSearchStore((s) => s.loading);
  const error = useSearchStore((s) => s.error);
  const letterIndex = useSearchStore((s) => s.letterIndex);

  const setQuery = useSearchStore((s) => s.setQuery);
  const setFilters = useSearchStore((s) => s.setFilters);
  const runSearch = useSearchStore((s) => s.search);
  const loadLetterIndex = useSearchStore((s) => s.loadLetterIndex);
  const jumpToLetter = useSearchStore((s) => s.jumpToLetter);
  const resetStore = useSearchStore((s) => s.reset);

  const [hasSearched, setHasSearched] = useState(false);

  // Rail visibility: only in BROWSE mode (no text query) AND when results are
  // name-sorted (server letter-index is name-asc; with a text query the server
  // ignores topLevel and the rail's offsets no longer line up).
  const isTextSearch = query.trim() !== '';
  const isNameSorted = filters.sort === undefined || filters.sort === 'name';
  const showRail = !isTextSearch && isNameSorted && results.length > 0;
  const enabledLetters = useMemo(
    () => activeLetters(letterIndex),
    [letterIndex]
  );

  const performSearch = useCallback(async () => {
    setHasSearched(true);
    await runSearch(true);
    // Refresh the rail index alongside browse-mode results.
    if (query.trim() === '') {
      await loadLetterIndex();
    }
  }, [runSearch, loadLetterIndex, query]);

  const handleChangeText = (text: string) => {
    setQuery(text);
  };

  // M-MOBILE-80 (review mobile__gameux Minor 25): typing used to change
  // nothing on screen until Enter — users typed, looked up, and saw the stale
  // browse grid. Run the search after a short silence; Enter-submit still
  // works and the clear button keeps its own (resetting) lane, so empty text
  // is deliberately NOT auto-run here.
  const firstQueryEffectRef = useRef(true);
  useEffect(() => {
    if (firstQueryEffectRef.current) {
      firstQueryEffectRef.current = false; // mount must not auto-search
      return;
    }
    if (query.trim() === '') {
      return;
    }
    const timer = setTimeout(() => {
      performSearch().catch(() => undefined);
    }, 350);
    return () => clearTimeout(timer);
  }, [query, performSearch]);

  const handleClear = () => {
    setQuery('');
    setHasSearched(false);
    resetStore();
  };

  // M-MOBILE-69: stable handler so the memoized MediaCard can bail out.
  const handleMediaPress = useCallback(
    (item: MediaItem) => {
      navigation.navigate('MediaDetail', { itemId: item.id });
    },
    [navigation]
  );

  const handleLoadMore = () => {
    if (!loading && results.length < total) {
      runSearch(false);
    }
  };

  // ----- Filter modal -----
  // S-mobile-once-54: the sheet's draft/parse state and late-mounted body
  // live in the shared useMediaFilterControls/MediaFilterControls pair so
  // LibraryScreen's header bar drives the exact same controls (search
  // screen's behaviour is unchanged: store commit + immediate re-search +
  // rail refresh, still owned by the handlers below).
  const filtersActive = hasActiveFilters(filters);
  const controls = useMediaFilterControls({
    filters,
    onApply: async (next) => {
      setFilters(next);
      setHasSearched(true);
      // Re-run with the new filters (browse mode also refreshes the rail).
      await runSearch(true);
      if (query.trim() === '') {
        await loadLetterIndex();
      }
    },
  });

  // M-MOBILE-69 (review mobile__crossfe Major 15; LibraryScreen precedent):
  // hoisted + unbound seam — a per-cell `() => handleMediaPress(item)` arrow
  // minted a fresh onPress on every screen render (each keystroke, each
  // page landing), defeating MediaCard's React.memo across the whole grid.
  // The memo-law pin in SearchScreen.test.tsx reddens if this drifts back.
  const renderItem = useCallback(
    ({ item }: { item: MediaItem }) => (
      <MediaCard item={item} onPressItem={handleMediaPress} />
    ),
    [handleMediaPress]
  );

  // S-ui-43 (phlix-mobile-ui-074): the rail is built ONCE per letter-index
  // change, not once per parent render. Its only inputs are `enabledLetters`
  // (memoized off the store's letterIndex object) and the referentially
  // stable `jumpToLetter` store action, so every other screen render —
  // each keystroke, each filter draft toggle, each pagination flag flip —
  // hands React the IDENTICAL element and reconciliation skips the whole
  // 27-button subtree. Element memo rather than a memoized child component
  // on purpose: the M-MOBILE-19 r2 geometry law is pinned on the RENDERED
  // tree of this screen (SearchScreen.test.tsx has no component-rendering
  // venue), and a separate component would step outside that pin; the
  // screen-level test's identity probe (railBefore === railAfter) reddens
  // if this memo is ripped back out into a per-render renderRail() call.
  //
  // Touch-target law (M-MOBILE-19): each letter occupies a full 44x44pt laid-
  // out square, computed once via railLetterTouchRect() into RAIL_LETTER_TOUCH
  // (no hitSlop, so neighbours can never overlap), and the 27-square column —
  // 27 × touch-height = 1188pt, taller than any phone viewport — scrolls
  // inside the space it is given.
  // The scroll indicator stays visible: it is the affordance that announces
  // "more letters below". Feedback honesty: TouchableOpacity's built-in
  // activeOpacity press state is honest and needs no onPressOut handler.
  // a11y: the letter IS the label (a single A–Z/"#" glyph — alphabet, not UI
  // copy, so no message-catalog entry is needed and none would be correct in
  // any locale); the role makes screen readers announce it as a button and
  // accessibilityState mirrors the disabled (no-entry) letters.
  const railElement = useMemo(
    () => (
      <ScrollView
        style={styles.rail}
        contentContainerStyle={styles.railContent}
        decelerationRate="fast"
      >
        {RAIL_LETTERS.map((letter) => {
          const enabled = enabledLetters.has(letter);
          return (
            <TouchableOpacity
              key={letter}
              disabled={!enabled}
              onPress={() => jumpToLetter(letter)}
              style={styles.railButton}
              accessibilityRole="button"
              accessibilityLabel={letter}
              accessibilityState={{ disabled: !enabled }}
            >
              <Text
                style={[styles.railText, !enabled && styles.railTextDisabled]}
                maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
              >
                {letter}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    ),
    [enabledLetters, jumpToLetter]
  );

  const renderResults = () => {
    if (loading && results.length === 0) {
      // M-MOBILE-43 (review mobile__gameux m9): grid-shaped skeleton on the
      // first query; pagination keeps the small spinner below.
      return <GridSkeleton rows={3} />;
    }
    if (error && results.length === 0) {
      return <ErrorView message={error} onRetry={() => runSearch(true)} />;
    }
    if (hasSearched && results.length === 0) {
      return (
        <EmptyState
          icon="🔍"
          title="No results"
          message={
            isTextSearch
              ? `No results found for “${query.trim()}”`
              : 'No results match these filters'
          }
        />
      );
    }
    if (!hasSearched) {
      return (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>
            Search for movies, TV shows, and more — or tap Filters to browse.
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.resultsRow}>
        <FlatList
          style={styles.flex}
          data={results}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          // mobile-ui-009: without this the FIRST tap on a result only
          // dismissed the keyboard — the press was swallowed. "handled"
          // (the LoginScreen/AdminPluginsScreen idiom) lets the tap land
          // while the keyboard is going down.
          keyboardShouldPersistTaps="handled"
          numColumns={searchGridColumns(windowWidth)}
          contentContainerStyle={styles.listContent}
          columnWrapperStyle={styles.columnWrapper}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            loading && results.length > 0 ? (
              <LoadingSpinner size="small" />
            ) : undefined
          }
        />
        {showRail && railElement}
      </View>
    );
  };

  return (
    <SafeContainer edges={['top']}>
      <SearchBar
        value={query}
        onChangeText={handleChangeText}
        placeholder="Search movies, TV shows…"
        onSubmit={performSearch}
        onClear={handleClear}
        autoFocus
      />

      <View style={styles.toolbar}>
        {renderFilterButton({ filtersActive, onOpen: controls.openFilters })}
        {total > 0 && (
          <Text style={styles.resultCount}>{total} results</Text>
        )}
      </View>

      {renderResults()}

      {renderMediaFilterSheet(controls)}
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  resultCount: {
    color: '#888',
    fontSize: 13,
  },
  resultsRow: {
    flex: 1,
    flexDirection: 'row',
  },
  listContent: {
    padding: 20,
    flexGrow: 1,
  },
  columnWrapper: {
    justifyContent: 'space-between',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    color: '#888',
    fontSize: 16,
    textAlign: 'center',
  },
  // A–Z rail — see railElement + searchScreenHelpers for the 44pt law. The
  // dimensions below come from RAIL_LETTER_TOUCH (the seam), not from raw
  // constants; RAIL_BUTTON_LAYOUT contributes the centering shape.
  rail: {
    width: RAIL_LETTER_TOUCH.width,
  },
  railContent: {
    // When a viewport is taller than the 27-square column (tablets), centre
    // it; on phones the column overflows and the ScrollView takes over.
    minHeight: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  railButton: {
    ...RAIL_BUTTON_LAYOUT,
    width: RAIL_LETTER_TOUCH.width,
    minHeight: RAIL_LETTER_TOUCH.height,
  },
  railText: {
    color: '#0066cc',
    fontSize: 12,
    fontWeight: '700',
  },
  railTextDisabled: {
    color: '#444',
  },
});

export default SearchScreen;
