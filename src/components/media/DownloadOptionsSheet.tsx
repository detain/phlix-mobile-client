/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/media/DownloadOptionsSheet.tsx
//
// S-mobile-once-17 (finding phlix-mobile-once-030, medium): every download
// silently took the original direct-play file with no say at creation time —
// no quality pick, no subtitle pick. This sheet is THE creation-time pick: a
// quality section (the server's ladder rungs over an 'Original' first row)
// and a subtitle section (the playback-info rows over a 'None' first row),
// collected into a DownloadOptions object that rides the download task
// through DownloadService.startDownload / downloadStore.addDownload.
//
// Honest scope of the plumbing, restated to the shipped law by S-monce-021
// (finding phlix-mobile-once-022): the single-file native bridge fetches the
// original bytes today (the server exposes no quality-parameterized file
// route and the bridge is single-URL). The sheet therefore GATES every pick
// the bridge cannot honor: non-Original quality rungs and every subtitle
// track are disabled and carry a visible "server support needed" note, and
// each quality row shows an estimated-bytes readout (rung peak BANDWIDTH ×
// item duration) so the size trade-off is legible before the server lane
// lands. The selections still ride the task — surviving queue, retry and
// persistence — for the rung-file / subtitle-sidecar lanes to consume, and
// the unit tests pin exactly this payload contract.
//
// Data-in / presentational: callers resolve `ladder` (playback-info
// quality_ladder rows) and `subtitleTracks` (playback-info subtitle_tracks)
// and pass them through; the component performs no fetching, keeping it
// testable through the repo's controlled hook host (no React renderer
// exists in this repo — see AddToCollectionSheet.test.tsx's rationale).
// One deliberate exception to data-in (S-mobile-once-22, finding
// phlix-mobile-once-023): the sheet reads `defaultSubtitleLanguage` from
// useSettingsStore to seed the subtitle pick. No production caller renders
// this sheet yet, and a prop nobody passes would keep the stored default
// exactly the theater the finding indicts — the seed lives HERE so the
// first caller gets it for free.

import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  StyleSheet,
} from 'react-native';
import type { Rendition, SubtitleTrack } from '../../types/playback';
import type { DownloadOptions } from '../../store/downloadStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
// S-monce-021 (finding phlix-mobile-once-022): the per-option size estimate
// renders through the app-wide byte formatter — no local MB/GB math.
import { formatFileSize } from '../../utils/formatters';
// S-mobile-once-22 (finding phlix-mobile-once-023): the stored default
// subtitle language now seeds this sheet's pick too — the same matcher the
// player rails seed with, so the two surfaces can never disagree.
import { languageMatches } from '../../utils/trackLanguage';
import ModalSheet from '../ui/ModalSheet';

/** The source-passthrough rung — 'Original'. The server's ladder carries it
 * as a REAL rendition id (contracts `CanonicalRenditionId`), so the builders
 * dedupe by id rather than trusting ladder order. */
export const ORIGINAL_QUALITY = 'original';
/** The subtitle "None" choice — id null rides the task unchanged. */
export const NO_SUBTITLE: string | null = null;

/** S-monce-021: the one phrase the interim gate shows on every pick the
 * single-file bridge cannot honor today. The server lane (quality-
 * parameterized download route / pre-resolved rung file ids + subtitle
 * sidecar delivery) is what retires this copy. */
export const SERVER_SUPPORT_NOTE = 'server support needed';

/** One selectable row in the sheet. `id` null only ever appears for 'None'.
 * S-monce-021 additions: `gated` marks a row the current download bridge
 * cannot honor (a non-Original rung, or any subtitle track) — the row is
 * visible and labelled but NOT selectable; `estimatedBytes` is the rung's
 * advertised peak bandwidth over the item's duration, shown so the size
 * trade-off is legible even while the pick is gated. Both stay ABSENT
 * (never `false`/`undefined`-valued noise) on rows the bridge honors. */
export interface DownloadChoice {
  id: string | null;
  label: string;
  gated?: boolean;
  estimatedBytes?: number;
}

/**
 * S-monce-021: estimated bytes for one ladder rung — peak BANDWIDTH (bps,
 * the contracts `Rendition.bitrate` law) over the item duration. Returns
 * undefined for a missing/zero/non-finite input: the sheet NEVER invents a
 * size it does not have.
 */
export function estimateRungBytes(
  bitrateBps: number | undefined,
  durationSeconds: number | null | undefined,
): number | undefined {
  if (
    typeof bitrateBps !== 'number' ||
    !Number.isFinite(bitrateBps) ||
    bitrateBps <= 0 ||
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return undefined;
  }
  return Math.round((bitrateBps / 8) * durationSeconds);
}

/**
 * Quality rows: 'Original' always leads (it is the one guaranteed lane);
 * ladder rungs follow in the server's highest-first order, labels preferring
 * the server's human `label`, falling back to `${height}p` then the raw id.
 * Duplicate ids (a ladder carrying its own `original` rung) collapse to the
 * leading row. A missing ladder (older server / fetch not yet landed) yields
 * exactly the single Original choice — honest, never invented rungs.
 *
 * S-monce-021: every non-Original rung comes back GATED (the single-file
 * bridge fetches original bytes until the server lane lands), and with a
 * `durationSeconds` every row that has a bitrate carries `estimatedBytes` —
 * including the leading Original row when the ladder names its own original
 * rung (its bandwidth is the source's).
 */
export function buildQualityChoices(
  ladder?: readonly Rendition[] | null,
  durationSeconds?: number | null,
): DownloadChoice[] {
  const rungs = ladder ?? [];
  // The ladder's own original rung (deduped into the leading row below) is
  // the only honest source for the Original row's size estimate.
  const originalRung = rungs.find((rung) => rung.id === ORIGINAL_QUALITY);
  const choices: DownloadChoice[] = [
    {
      id: ORIGINAL_QUALITY,
      label: 'Original',
      estimatedBytes: estimateRungBytes(originalRung?.bitrate, durationSeconds),
    },
  ];
  const seen = new Set<string>([ORIGINAL_QUALITY]);
  for (const rung of rungs) {
    if (seen.has(rung.id)) {
      continue;
    }
    seen.add(rung.id);
    choices.push({
      id: rung.id,
      label: rung.label || (rung.height > 0 ? `${rung.height}p` : rung.id),
      gated: true,
      estimatedBytes: estimateRungBytes(rung.bitrate, durationSeconds),
    });
  }
  return choices;
}

/**
 * Subtitle rows: 'None' always leads; playback-info rows follow in wire
 * order, labeled by the server's curated `label`, falling back to the BCP-47
 * `language` then the raw id.
 *
 * S-mobile-once-22: with a `preferredLanguage` (the stored default subtitle
 * language) whose rows exist on the rail, the matching rows are PROMOTED to
 * the front of the track block — the user's language sits under the finger
 * instead of buried in wire order. 'None' still leads and the pick still
 * defaults to None; a preference matching nothing (or absent) leaves the
 * wire order untouched. The seed law matches the player rails exactly.
 *
 * S-monce-021: every track row is GATED — the single-URL bridge delivers no
 * subtitle sidecar today, so 'None' is the only selectable pick. The seed
 * still records a matching preference on the task (the ride-through contract
 * from S-mobile-once-17), visibly flagged as awaiting server support.
 */
export function buildSubtitleChoices(
  tracks?: readonly SubtitleTrack[] | null,
  preferredLanguage?: string | null,
): DownloadChoice[] {
  const choices: DownloadChoice[] = [{ id: NO_SUBTITLE, label: 'None' }];
  for (const track of orderTracksByPreferredLanguage(tracks, preferredLanguage)) {
    choices.push({
      id: track.id,
      label: track.label || track.language || track.id,
      gated: true,
    });
  }
  return choices;
}

/**
 * Re-exported seed predicate for the sheet's initial pick: the id of the
 * FIRST rail row matching the stored default language, or `NO_SUBTITLE`
 * when the preference is absent/blank or matches nothing — 'None' remains
 * today's honest default either way (the finding's fallback clause).
 */
export function seedSubtitleChoiceForLanguage(
  tracks?: readonly SubtitleTrack[] | null,
  preferredLanguage?: string | null,
): string | null {
  if (
    typeof preferredLanguage !== 'string' ||
    preferredLanguage.trim() === '' ||
    !Array.isArray(tracks)
  ) {
    return NO_SUBTITLE;
  }
  return (
    tracks.find((track) => languageMatches(preferredLanguage, track.language))?.id ??
    NO_SUBTITLE
  );
}

/** Matching rows first (wire order preserved inside the group), then every
 * other row untouched. See `buildSubtitleChoices` for the law. */
function orderTracksByPreferredLanguage(
  tracks: readonly SubtitleTrack[] | null | undefined,
  preferredLanguage: string | null | undefined,
): readonly SubtitleTrack[] {
  const rows = tracks ?? [];
  if (
    typeof preferredLanguage !== 'string' ||
    preferredLanguage.trim() === '' ||
    rows.length === 0
  ) {
    return rows;
  }
  const preferred = rows.filter((track) =>
    languageMatches(preferredLanguage, track.language),
  );
  if (preferred.length === 0) {
    return rows;
  }
  const rest = rows.filter(
    (track) => !languageMatches(preferredLanguage, track.language),
  );
  return [...preferred, ...rest];
}

/** The defaults an open sheet starts on — Original + the stored default
 * subtitle language's row (None when it matches nothing; S-mobile-once-22).
 * The two optional args keep the old no-arg shape honest: no rails or no
 * preference ⇒ Original + None, exactly as before. */
export function defaultDownloadOptions(
  subtitleTracks?: readonly SubtitleTrack[] | null,
  preferredSubtitleLanguage?: string | null,
): DownloadOptions {
  return {
    quality: ORIGINAL_QUALITY,
    subtitleTrackId: seedSubtitleChoiceForLanguage(
      subtitleTracks,
      preferredSubtitleLanguage,
    ),
  };
}

export interface DownloadOptionsSheetProps {
  visible: boolean;
  /** Item name for the title — presentation only, never round-tripped. */
  itemName: string;
  /** Server ladder rows (playback-info `quality_ladder`); absent = Original only. */
  ladder?: readonly Rendition[] | null;
  /** Server subtitle rows (playback-info `subtitle_tracks`); absent = None only. */
  subtitleTracks?: readonly SubtitleTrack[] | null;
  /** S-monce-021: item duration in SECONDS (the `MediaItem.runtime` unit) —
   * drives the per-rung estimated-bytes readout. Absent/invalid = no sizes
   * shown; the sheet never guesses a duration. */
  durationSeconds?: number | null;
  onCancel: () => void;
  onConfirm: (options: DownloadOptions) => void;
}

const DownloadOptionsSheet: React.FC<DownloadOptionsSheetProps> = ({
  visible,
  itemName,
  ladder,
  subtitleTracks,
  durationSeconds,
  onCancel,
  onConfirm,
}) => {
  const [quality, setQuality] = useState<string>(ORIGINAL_QUALITY);
  const [subtitleTrackId, setSubtitleTrackId] = useState<string | null>(NO_SUBTITLE);
  // S-mobile-once-22: the stored default subtitle language seeds the pick on
  // every open (same matcher as the player rails); no match ⇒ None, as
  // today. Read at open time only — a mid-sheet settings change must not
  // yank a choice out from under a half-open sheet.
  const defaultSubtitleLanguage = useSettingsStore(
    (state) => state.defaultSubtitleLanguage,
  );

  // Opening is a fresh session: the selection resets to Original + the
  // seeded subtitle pick so a cancelled sheet can never leak last time's
  // picks into the next item.
  useEffect(() => {
    if (!visible) {
      return;
    }
    setQuality(ORIGINAL_QUALITY);
    setSubtitleTrackId(seedSubtitleChoiceForLanguage(subtitleTracks, defaultSubtitleLanguage));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on `visible` on purpose: the reset is the OPEN transition, and re-running it when the rails or settings shift mid-sheet would overwrite the user's live picks.
  }, [visible]);

  const qualityChoices = buildQualityChoices(ladder, durationSeconds);
  const subtitleChoices = buildSubtitleChoices(subtitleTracks, defaultSubtitleLanguage);

  const handleConfirm = () => {
    onConfirm({ quality, subtitleTrackId });
  };

  const renderRow = (
    section: 'quality' | 'subtitle',
    choice: DownloadChoice,
    selected: boolean,
    onSelect: () => void
  ) => (
    <TouchableOpacity
      key={`${section}-${choice.id ?? 'none'}`}
      testID={`download-option-${section}-${choice.id ?? 'none'}`}
      style={[styles.row, selected && styles.rowSelected, choice.gated && styles.rowGated]}
      // S-monce-021: a gated row is visible but NOT selectable — pressing it
      // must not move the pick the bridge cannot honor. The no-op lives on
      // the row, not only the style, so the law holds for every caller.
      onPress={choice.gated ? undefined : onSelect}
      disabled={choice.gated}
      accessibilityRole="button"
      accessibilityLabel={
        choice.gated
          ? `${section === 'quality' ? 'Quality' : 'Subtitle'}: ${choice.label} — ${SERVER_SUPPORT_NOTE}`
          : `${section === 'quality' ? 'Quality' : 'Subtitle'}: ${choice.label}`
      }
      accessibilityState={{ selected, disabled: !!choice.gated }}
    >
      <View style={styles.rowMain}>
        <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]}>{choice.label}</Text>
        {choice.gated ? (
          <Text
            style={styles.rowNote}
            testID={`download-option-note-${section}-${choice.id ?? 'none'}`}
          >
            {SERVER_SUPPORT_NOTE}
          </Text>
        ) : null}
      </View>
      {typeof choice.estimatedBytes === 'number' ? (
        <Text
          style={styles.rowEstimate}
          testID={`download-option-estimate-${section}-${choice.id ?? 'none'}`}
        >
          {`~${formatFileSize(choice.estimatedBytes)}`}
        </Text>
      ) : null}
      {selected ? <Text style={styles.checkmark}>✓</Text> : null}
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <TouchableOpacity
        style={styles.overlay}
        activeOpacity={1}
        onPress={onCancel}
        accessibilityLabel="Dismiss download options"
      >
        <ModalSheet>
          {/* Keep taps inside the card from dismissing the sheet. */}
          <View style={styles.card} onStartShouldSetResponder={() => true}>
            <Text style={styles.title}>Download Options</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {itemName}
            </Text>

            <ScrollView style={styles.list} testID="download-options-scroll">
              <Text style={styles.sectionHeader}>Quality</Text>
              {qualityChoices.map((choice) =>
                renderRow('quality', choice, choice.id === quality, () =>
                  setQuality(choice.id ?? ORIGINAL_QUALITY)
                )
              )}

              <Text style={styles.sectionHeader}>Subtitles</Text>
              {subtitleChoices.map((choice) =>
                renderRow('subtitle', choice, choice.id === subtitleTrackId, () =>
                  setSubtitleTrackId(choice.id)
                )
              )}
            </ScrollView>

            <View style={styles.actions}>
              <TouchableOpacity
                testID="download-options-cancel"
                style={styles.cancelButton}
                onPress={onCancel}
                accessibilityRole="button"
                accessibilityLabel="Cancel download"
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="download-options-confirm"
                style={styles.confirmButton}
                onPress={handleConfirm}
                accessibilityRole="button"
                accessibilityLabel="Start download"
              >
                <Text style={styles.confirmText}>Download</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ModalSheet>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: '#1a1a2e',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 20,
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  title: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 2,
  },
  subtitle: {
    color: '#aaa',
    fontSize: 14,
    marginBottom: 12,
  },
  list: {
    maxHeight: 320,
    marginBottom: 12,
  },
  sectionHeader: {
    color: '#888',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 8,
    minHeight: 44,
    borderRadius: 8,
  },
  rowSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  // S-monce-021: a gated row stays legible but visibly dimmed — the pick is
  // recorded for the future server lane, not offered as today's behavior.
  rowGated: {
    opacity: 0.55,
  },
  rowMain: {
    flex: 1,
    paddingRight: 8,
  },
  rowNote: {
    // M-MOBILE-45 floor law: 12pt is the app minimum — the gate note stays
    // meta-sized, never smaller.
    color: '#c9a227',
    fontSize: 12,
    marginTop: 2,
  },
  rowEstimate: {
    color: '#888',
    fontSize: 12,
    marginRight: 8,
  },
  rowLabel: {
    color: '#ddd',
    fontSize: 15,
  },
  rowLabelSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  checkmark: {
    color: '#4a9eff',
    fontSize: 16,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: '#ddd',
    fontSize: 15,
  },
  confirmButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: '#4a9eff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
});

export default DownloadOptionsSheet;
