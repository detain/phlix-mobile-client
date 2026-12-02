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
  Modal,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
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
  RATING_OPTIONS,
  SORT_OPTIONS,
  RAIL_LETTERS,
  RAIL_BUTTON_LAYOUT,
  railLetterTouchRect,
  activeLetters,
  hasActiveFilters,
  searchGridColumns,
  type MediaFilters,
  type SortOption,
  type SortOrder,
} from './search/searchScreenHelpers';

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
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Draft filter state for the modal — committed on "Apply".
  const [draft, setDraft] = useState<MediaFilters>(filters);
  const [genreText, setGenreText] = useState('');
  const [yearFromText, setYearFromText] = useState('');
  const [yearToText, setYearToText] = useState('');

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
  const openFilters = () => {
    setDraft(filters);
    setGenreText((filters.genres ?? []).join(', '));
    setYearFromText(filters.yearFrom !== undefined ? String(filters.yearFrom) : '');
    setYearToText(filters.yearTo !== undefined ? String(filters.yearTo) : '');
    setFiltersOpen(true);
  };

  const toggleRating = (rating: string) => {
    setDraft((d) => {
      const current = d.ratings ?? [];
      const next = current.includes(rating)
        ? current.filter((r) => r !== rating)
        : [...current, rating];
      return { ...d, ratings: next.length > 0 ? next : undefined };
    });
  };

  const setSort = (sort: SortOption) => {
    setDraft((d) => ({ ...d, sort: d.sort === sort ? undefined : sort }));
  };

  const toggleOrder = () => {
    setDraft((d) => {
      const next: SortOrder = d.order === 'desc' ? 'asc' : 'desc';
      return { ...d, order: next };
    });
  };

  const applyFilters = async () => {
    const genres = genreText
      .split(',')
      .map((g) => g.trim())
      .filter((g) => g !== '');
    const yearFrom = parseInt(yearFromText, 10);
    const yearTo = parseInt(yearToText, 10);
    const next: MediaFilters = {
      ...draft,
      genres: genres.length > 0 ? genres : undefined,
      yearFrom: Number.isFinite(yearFrom) ? yearFrom : undefined,
      yearTo: Number.isFinite(yearTo) ? yearTo : undefined,
    };
    setFilters(next);
    setFiltersOpen(false);
    setHasSearched(true);
    // Re-run with the new filters (browse mode also refreshes the rail).
    await runSearch(true);
    if (query.trim() === '') {
      await loadLetterIndex();
    }
  };

  const clearFilters = () => {
    setDraft({});
    setGenreText('');
    setYearFromText('');
    setYearToText('');
  };

  const filtersActive = hasActiveFilters(filters);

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
              ? `No results found for "${query.trim()}"`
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
          keyExtractor={(item) => item.id}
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
        placeholder="Search movies, shows…"
        onSubmit={performSearch}
        onClear={handleClear}
        autoFocus
      />

      <View style={styles.toolbar}>
        <TouchableOpacity
          style={[styles.filterButton, filtersActive && styles.filterButtonActive]}
          onPress={openFilters}
        >
          <Text style={styles.filterButtonText}>
            {filtersActive ? '⚙ Filters •' : '⚙ Filters'}
          </Text>
        </TouchableOpacity>
        {total > 0 && (
          <Text style={styles.resultCount}>{total} results</Text>
        )}
      </View>

      {renderResults()}

      <Modal
        visible={filtersOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setFiltersOpen(false)}
      >
        {/* S-ui-43 (phlix-mobile-ui-074): late-mount law — the sheet body is
            NULL while the modal is closed. The Modal used to carry the whole
            form inline (~120 nodes: genre field, rating/sort chip maps, year
            inputs, footer), so every keystroke and draft-driven parent render
            rebuilt that JSX behind a closed sheet nothing could see. Gating on
            filtersOpen makes the closed state free; the draft round-trip
            (openFilters seeds draft/genre/year from the store BEFORE
            setFiltersOpen(true)) lands children and visible=true in the same
            commit, so the slide-IN plays in full. Pinned trade-off: closing
            clears the children in the same commit as the visible=false flip,
            so the slide-OUT carries an emptied container — accepted for a
            bottom sheet whose content is meaningless the moment Cancel/Apply
            has resolved. SearchScreen.test.tsx reddens if either law drifts. */}
        {filtersOpen ? (
          <View style={styles.modalOverlay}>
            {/* M-MOBILE-47 (review mobile__gameux m13): the sheet had no
                keyboard avoidance and its body ScrollView swallowed the first
                tap (keyboard-dismiss) — Apply/year fields could sit under the
                keyboard and the button needed a wasted press. `padding`
                behavior on BOTH platforms: inside a transparent Modal,
                Android's activity-level adjustResize never sees the dialog
                window, and 'height' snaps known layout bugs — padding is the
                portable honest shift. */}
            <KeyboardAvoidingView behavior="padding" style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Filters</Text>
                <TouchableOpacity onPress={clearFilters}>
                  <Text style={styles.modalClear}>Clear</Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.modalBody}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={styles.fieldLabel}>Genres (comma-separated)</Text>
                <TextInput
                  style={styles.input}
                  value={genreText}
                  onChangeText={setGenreText}
                  placeholder="Action, Drama"
                  placeholderTextColor="#888"
                  autoCapitalize="words"
                />

                <Text style={styles.fieldLabel}>Rating</Text>
                <View style={styles.chipRow}>
                  {RATING_OPTIONS.map((rating) => {
                    const active = (draft.ratings ?? []).includes(rating);
                    return (
                      <TouchableOpacity
                        key={rating}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => toggleRating(rating)}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {rating}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>Year range</Text>
                <View style={styles.yearRow}>
                  <TextInput
                    style={[styles.input, styles.yearInput]}
                    value={yearFromText}
                    onChangeText={setYearFromText}
                    placeholder="From"
                    placeholderTextColor="#888"
                    keyboardType="number-pad"
                  />
                  <TextInput
                    style={[styles.input, styles.yearInput]}
                    value={yearToText}
                    onChangeText={setYearToText}
                    placeholder="To"
                    placeholderTextColor="#888"
                    keyboardType="number-pad"
                  />
                </View>

                <Text style={styles.fieldLabel}>Sort by</Text>
                <View style={styles.chipRow}>
                  {SORT_OPTIONS.map((sort) => {
                    const active = draft.sort === sort;
                    return (
                      <TouchableOpacity
                        key={sort}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setSort(sort)}
                      >
                        <Text
                          style={[styles.chipText, active && styles.chipTextActive]}
                        >
                          {sort}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>Order</Text>
                <TouchableOpacity style={styles.orderToggle} onPress={toggleOrder}>
                  <Text style={styles.orderToggleText}>
                    {draft.order === 'desc' ? '↓ Descending' : '↑ Ascending'}
                  </Text>
                </TouchableOpacity>
              </ScrollView>

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.cancelButton}
                  onPress={() => setFiltersOpen(false)}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.applyButton} onPress={applyFilters}>
                  <Text style={styles.applyButtonText}>Apply</Text>
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </View>
        ) : null}
      </Modal>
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
  filterButton: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  filterButtonActive: {
    backgroundColor: '#0066cc',
  },
  filterButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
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
  // Filter modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#1a1a2e',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  modalTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  modalClear: {
    color: '#0066cc',
    fontSize: 15,
    fontWeight: '600',
  },
  modalBody: {
    paddingHorizontal: 20,
  },
  fieldLabel: {
    color: '#888',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#2d2d44',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 15,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  chip: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 8,
  },
  chipActive: {
    backgroundColor: '#0066cc',
  },
  chipText: {
    color: '#888',
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#fff',
  },
  yearRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  yearInput: {
    flex: 1,
    marginRight: 8,
  },
  orderToggle: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  orderToggleText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#2d2d44',
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#2d2d44',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginRight: 8,
  },
  cancelButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  applyButton: {
    flex: 1,
    backgroundColor: '#0066cc',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginLeft: 8,
  },
  applyButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default SearchScreen;
