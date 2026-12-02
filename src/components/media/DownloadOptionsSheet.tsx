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
// Honest scope of the plumbing: the single-file native bridge fetches the
// original bytes today (the server exposes no quality-parameterized file
// route and the bridge is single-URL); the selections are stored on the task
// — surviving queue, retry and persistence — for the rung-file /
// subtitle-sidecar lanes to consume. The sheet never claims more, and its
// unit tests pin exactly this payload contract.
//
// Data-in / presentational: callers resolve `ladder` (playback-info
// quality_ladder rows) and `subtitleTracks` (playback-info subtitle_tracks)
// and pass them through; the component performs no fetching, keeping it
// testable through the repo's controlled hook host (no React renderer
// exists in this repo — see AddToCollectionSheet.test.tsx's rationale).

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
import ModalSheet from '../ui/ModalSheet';

/** The source-passthrough rung — 'Original'. The server's ladder carries it
 * as a REAL rendition id (contracts `CanonicalRenditionId`), so the builders
 * dedupe by id rather than trusting ladder order. */
export const ORIGINAL_QUALITY = 'original';
/** The subtitle "None" choice — id null rides the task unchanged. */
export const NO_SUBTITLE: string | null = null;

/** One selectable row in the sheet. `id` null only ever appears for 'None'. */
export interface DownloadChoice {
  id: string | null;
  label: string;
}

/**
 * Quality rows: 'Original' always leads (it is the one guaranteed lane);
 * ladder rungs follow in the server's highest-first order, labels preferring
 * the server's human `label`, falling back to `${height}p` then the raw id.
 * Duplicate ids (a ladder carrying its own `original` rung) collapse to the
 * leading row. A missing ladder (older server / fetch not yet landed) yields
 * exactly the single Original choice — honest, never invented rungs.
 */
export function buildQualityChoices(ladder?: readonly Rendition[] | null): DownloadChoice[] {
  const choices: DownloadChoice[] = [{ id: ORIGINAL_QUALITY, label: 'Original' }];
  const seen = new Set<string>([ORIGINAL_QUALITY]);
  for (const rung of ladder ?? []) {
    if (seen.has(rung.id)) {
      continue;
    }
    seen.add(rung.id);
    choices.push({
      id: rung.id,
      label: rung.label || (rung.height > 0 ? `${rung.height}p` : rung.id),
    });
  }
  return choices;
}

/**
 * Subtitle rows: 'None' always leads; playback-info rows follow in wire
 * order, labeled by the server's curated `label`, falling back to the BCP-47
 * `language` then the raw id.
 */
export function buildSubtitleChoices(tracks?: readonly SubtitleTrack[] | null): DownloadChoice[] {
  const choices: DownloadChoice[] = [{ id: NO_SUBTITLE, label: 'None' }];
  for (const track of tracks ?? []) {
    choices.push({ id: track.id, label: track.label || track.language || track.id });
  }
  return choices;
}

/** The defaults an open sheet starts on — Original + None. */
export function defaultDownloadOptions(): DownloadOptions {
  return { quality: ORIGINAL_QUALITY, subtitleTrackId: NO_SUBTITLE };
}

export interface DownloadOptionsSheetProps {
  visible: boolean;
  /** Item name for the title — presentation only, never round-tripped. */
  itemName: string;
  /** Server ladder rows (playback-info `quality_ladder`); absent = Original only. */
  ladder?: readonly Rendition[] | null;
  /** Server subtitle rows (playback-info `subtitle_tracks`); absent = None only. */
  subtitleTracks?: readonly SubtitleTrack[] | null;
  onCancel: () => void;
  onConfirm: (options: DownloadOptions) => void;
}

const DownloadOptionsSheet: React.FC<DownloadOptionsSheetProps> = ({
  visible,
  itemName,
  ladder,
  subtitleTracks,
  onCancel,
  onConfirm,
}) => {
  const [quality, setQuality] = useState<string>(ORIGINAL_QUALITY);
  const [subtitleTrackId, setSubtitleTrackId] = useState<string | null>(NO_SUBTITLE);

  // Opening is a fresh session: the selection resets to Original + None so a
  // cancelled sheet can never leak last time's picks into the next item.
  useEffect(() => {
    if (!visible) {
      return;
    }
    setQuality(ORIGINAL_QUALITY);
    setSubtitleTrackId(NO_SUBTITLE);
  }, [visible]);

  const qualityChoices = buildQualityChoices(ladder);
  const subtitleChoices = buildSubtitleChoices(subtitleTracks);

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
      style={[styles.row, selected && styles.rowSelected]}
      onPress={onSelect}
      accessibilityRole="button"
      accessibilityLabel={`${section === 'quality' ? 'Quality' : 'Subtitle'}: ${choice.label}`}
      accessibilityState={{ selected }}
    >
      <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]}>{choice.label}</Text>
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
