/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/search/MediaFilterControls.tsx
//
// S-mobile-once-54 (finding phlix-mobile-once-055): the filter/sort controls
// lived ONLY inside SearchScreen, so LibraryScreen had no way to offer them.
// This module owns that machinery — the draft-state hook plus element
// factories for the toolbar button and the bottom sheet — extracted VERBATIM
// from SearchScreen (same elements, same handlers, same styles), so the
// screen-level laws ride along unchanged:
//   * S-ui-43 late-mount: the sheet body is NULL while the modal is closed
//     (SearchScreen.test.tsx pins it; this file keeps the gate + its law
//     comment where the JSX now lives);
//   * M-MOBILE-47: `padding` keyboard avoidance on both platforms inside the
//     transparent Modal.
// The factories are plain element builders, NOT components: the repo's
// hook-host test venue walks the screen's element tree and only follows
// props.children, so a component boundary would hide the Modal from
// SearchScreen.test.tsx's pins. Both screens call the builders during their
// own render, so the produced elements sit directly in each screen's tree.
//
// SearchScreen keeps its store protocol: it seeds the hook with the live
// filters, and its onApply callback owns every side effect (write-through,
// re-search, rail refresh). LibraryScreen's onApply writes the library store.

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  StyleSheet,
} from 'react-native';
import {
  RATING_OPTIONS,
  SORT_OPTIONS,
  type MediaFilters,
  type SortOption,
  type SortOrder,
} from './searchScreenHelpers';
import { CHIP_TOUCH_LAYOUT } from '../../utils/touchTargets'; // S-mui-021 (phlix-mobile-ui-024)

export interface MediaFilterControls {
  filtersOpen: boolean;
  openFilters: () => void;
  closeFilters: () => void;
  /** Draft filter state — committed to the store only on "Apply". */
  draft: MediaFilters;
  genreText: string;
  setGenreText: (text: string) => void;
  yearFromText: string;
  setYearFromText: (text: string) => void;
  yearToText: string;
  setYearToText: (text: string) => void;
  toggleRating: (rating: string) => void;
  pickSort: (sort: SortOption) => void;
  toggleOrder: () => void;
  clearDraft: () => void;
  applyFilters: () => void;
}

/**
 * Draft-state machine for the filter sheet. `onApply` receives the parsed
 * next filters; all commit/search side effects belong to the caller.
 */
export function useMediaFilterControls(options: {
  filters: MediaFilters;
  onApply: (next: MediaFilters) => void;
}): MediaFilterControls {
  const { filters, onApply } = options;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<MediaFilters>(filters);
  const [genreText, setGenreText] = useState('');
  const [yearFromText, setYearFromText] = useState('');
  const [yearToText, setYearToText] = useState('');

  const openFilters = () => {
    setDraft(filters);
    setGenreText((filters.genres ?? []).join(', '));
    setYearFromText(filters.yearFrom !== undefined ? String(filters.yearFrom) : '');
    setYearToText(filters.yearTo !== undefined ? String(filters.yearTo) : '');
    setFiltersOpen(true);
  };

  const closeFilters = () => {
    setFiltersOpen(false);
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

  const pickSort = (sort: SortOption) => {
    setDraft((d) => ({ ...d, sort: d.sort === sort ? undefined : sort }));
  };

  const toggleOrder = () => {
    setDraft((d) => {
      const next: SortOrder = d.order === 'desc' ? 'asc' : 'desc';
      return { ...d, order: next };
    });
  };

  const applyFilters = () => {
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
    onApply(next);
    setFiltersOpen(false);
  };

  const clearDraft = () => {
    setDraft({});
    setGenreText('');
    setYearFromText('');
    setYearToText('');
  };

  return {
    filtersOpen,
    openFilters,
    closeFilters,
    draft,
    genreText,
    setGenreText,
    yearFromText,
    setYearFromText,
    yearToText,
    setYearToText,
    toggleRating,
    pickSort,
    toggleOrder,
    clearDraft,
    applyFilters,
  };
}

/** The "⚙ Filters" toolbar button (the bullet marks an active filter set). */
export function renderFilterButton(options: {
  filtersActive: boolean;
  onOpen: () => void;
}): React.ReactElement {
  const { filtersActive, onOpen } = options;
  return (
    <TouchableOpacity
      style={[
        filterStyles.filterButton,
        filtersActive && filterStyles.filterButtonActive,
      ]}
      onPress={onOpen}
    >
      <Text style={filterStyles.filterButtonText}>
        {filtersActive ? '⚙ Filters •' : '⚙ Filters'}
      </Text>
    </TouchableOpacity>
  );
}

/** The full filter sheet Modal — built (not rendered) so the elements land
 *  directly in the calling screen's element tree. */
export function renderMediaFilterSheet(
  controls: MediaFilterControls
): React.ReactElement {
  return (
    <Modal
      visible={controls.filtersOpen}
      animationType="slide"
      transparent
      onRequestClose={controls.closeFilters}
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
      {controls.filtersOpen ? (
        <View style={filterStyles.modalOverlay}>
          {/* M-MOBILE-47 (review mobile__gameux m13): the sheet had no
              keyboard avoidance and its body ScrollView swallowed the first
              tap (keyboard-dismiss) — Apply/year fields could sit under the
              keyboard and the button needed a wasted press. `padding`
              behavior on BOTH platforms: inside a transparent Modal,
              Android's activity-level adjustResize never sees the dialog
              window, and 'height' snaps known layout bugs — padding is the
              portable honest shift. */}
          <KeyboardAvoidingView behavior="padding" style={filterStyles.modalSheet}>
            <View style={filterStyles.modalHeader}>
              <Text style={filterStyles.modalTitle}>Filters</Text>
              {/* S-mui-021 (phlix-mobile-ui-024): this control was BARE TEXT —
                  no style at all, so its touch target was the 15pt glyph. It
                  now takes the shared 44pt floor and is announced as a named
                  button (destructive action: it wipes the whole draft). */}
              <TouchableOpacity
                style={filterStyles.clearButton}
                onPress={controls.clearDraft}
                accessibilityRole="button"
                accessibilityLabel="Clear all filters"
              >
                <Text style={filterStyles.modalClear}>Clear</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={filterStyles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={filterStyles.fieldLabel}>Genres (comma-separated)</Text>
              <TextInput
                style={filterStyles.input}
                value={controls.genreText}
                onChangeText={controls.setGenreText}
                placeholder="Action, Drama"
                placeholderTextColor="#888"
                autoCapitalize="words"
              />

              <Text style={filterStyles.fieldLabel}>Rating</Text>
              <View style={filterStyles.chipRow}>
                {RATING_OPTIONS.map((rating) => {
                  const active = (controls.draft.ratings ?? []).includes(rating);
                  // S-mui-021 (phlix-mobile-ui-024): selected rode only the
                  // #0066cc fill — the chip now speaks button + selected,
                  // with the state folded into the single spoken label.
                  return (
                    <TouchableOpacity
                      key={rating}
                      style={[filterStyles.chip, active && filterStyles.chipActive]}
                      onPress={() => controls.toggleRating(rating)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={active ? `${rating}, selected` : rating}
                    >
                      <Text
                        style={[filterStyles.chipText, active && filterStyles.chipTextActive]}
                      >
                        {rating}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={filterStyles.fieldLabel}>Year range</Text>
              <View style={filterStyles.yearRow}>
                <TextInput
                  style={[filterStyles.input, filterStyles.yearInput]}
                  value={controls.yearFromText}
                  onChangeText={controls.setYearFromText}
                  placeholder="From"
                  placeholderTextColor="#888"
                  keyboardType="number-pad"
                />
                <TextInput
                  style={[filterStyles.input, filterStyles.yearInput]}
                  value={controls.yearToText}
                  onChangeText={controls.setYearToText}
                  placeholder="To"
                  placeholderTextColor="#888"
                  keyboardType="number-pad"
                />
              </View>

              <Text style={filterStyles.fieldLabel}>Sort by</Text>
              <View style={filterStyles.chipRow}>
                {SORT_OPTIONS.map((sort) => {
                  const active = controls.draft.sort === sort;
                  // S-mui-021 (phlix-mobile-ui-024): same chip law as the
                  // ratings above — role, spoken selected state.
                  return (
                    <TouchableOpacity
                      key={sort}
                      style={[filterStyles.chip, active && filterStyles.chipActive]}
                      onPress={() => controls.pickSort(sort)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={active ? `${sort}, selected` : sort}
                    >
                      <Text
                        style={[filterStyles.chipText, active && filterStyles.chipTextActive]}
                      >
                        {sort}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={filterStyles.fieldLabel}>Order</Text>
              {/* S-mui-021 (phlix-mobile-ui-024): the ink leads with a ↓/↑
                  arrow VoiceOver reads as noise; the spoken label states the
                  order in words. */}
              <TouchableOpacity
                style={filterStyles.orderToggle}
                onPress={controls.toggleOrder}
                accessibilityRole="button"
                accessibilityLabel={
                  controls.draft.order === 'desc'
                    ? 'Sort order: Descending'
                    : 'Sort order: Ascending'
                }
              >
                <Text style={filterStyles.orderToggleText}>
                  {controls.draft.order === 'desc' ? '↓ Descending' : '↑ Ascending'}
                </Text>
              </TouchableOpacity>
            </ScrollView>

            <View style={filterStyles.modalFooter}>
              <TouchableOpacity
                style={filterStyles.cancelButton}
                onPress={controls.closeFilters}
              >
                <Text style={filterStyles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={filterStyles.applyButton}
                onPress={controls.applyFilters}
              >
                <Text style={filterStyles.applyButtonText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      ) : null}
    </Modal>
  );
}

// Styles moved verbatim from SearchScreen's StyleSheet (the filter/sort half)
// so the shared controls render identically in both screens.
const filterStyles = StyleSheet.create({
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
    // S-mui-021 (phlix-mobile-ui-024): 44pt floor from the shared pure
    // layout — the chip was a ~29pt pill (paddingVertical 8 on 13pt ink).
    ...CHIP_TOUCH_LAYOUT,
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
  // S-mui-021 (phlix-mobile-ui-024): the Clear control was bare text (no
  // style at all) — it now carries the shared 44pt floor.
  clearButton: {
    ...CHIP_TOUCH_LAYOUT,
  },
  orderToggle: {
    // S-mui-021: 44pt floor (was a 39pt pill: paddingVertical 12 on 15pt ink).
    ...CHIP_TOUCH_LAYOUT,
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
