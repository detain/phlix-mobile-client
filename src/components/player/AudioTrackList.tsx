/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/player/AudioTrackList.tsx
import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import CloseGlyph from '../ui/CloseGlyph'; // MW-103
import type { AudioTrack } from '../../types/playback';
import { useSheetBottomPad } from '../ui/ModalSheet'; // MOB-11

interface AudioTrackListProps {
  visible: boolean;
  /**
   * Selectable audio tracks — the playback-info WIRE shape (contracts
   * playback.ts `AudioTrack`, S404 ruling). The existing row reads
   * (`title ?? language`, `channels`, `bitrate`, `codec`) are already
   * wire-compatible; only the annotation moved off the `Stream*` DB mirror.
   */
  tracks: AudioTrack[];
  /** The currently active track id (null = no track selected / audio off). */
  selected: string | null;
  /** Called with the chosen track id; the caller persists + applies (or refuses) the choice. */
  onSelect: (trackId: string) => void;
  /**
   * S407: optional honest footnote shown in the sheet — the player screen uses
   * it for the named audio-application refusal (selection persists; the native
   * bridge has no audio-track switching surface yet).
   */
  note?: string;
  onClose: () => void;
}

/**
 * Bottom-sheet audio track picker for the native player. Displays
 * wire `AudioTrack[]` rows with language, codec, channel count, and bitrate.
 * Uses BCP 47 language tags from the server's `bc_p47_language` column.
 */
export const AudioTrackList: React.FC<AudioTrackListProps> = ({
  visible,
  tracks,
  selected,
  onSelect,
  note,
  onClose,
}) => {
  const sheetBottomPad = useSheetBottomPad(); // MOB-11
  const formatChannels = (channels: number): string => {
    if (channels === 1) return 'Mono';
    if (channels === 2) return 'Stereo';
    return `${channels} ch`;
  };

  // The audio wire carries `bitrate` ALWAYS present, nullable (S404 ruling).
  const formatBitrate = (bitrate: number | null): string => {
    if (!bitrate) return '';
    if (bitrate >= 1000000) return `${(bitrate / 1000000).toFixed(1)} Mbps`;
    if (bitrate >= 1000) return `${(bitrate / 1000).toFixed(0)} kbps`;
    return `${bitrate} bps`;
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.content, { paddingBottom: sheetBottomPad }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Audio</Text>
            <CloseGlyph onPress={onClose} accessibilityLabel="Close audio menu" />
          </View>

          {note ? <Text style={styles.noteText}>{note}</Text> : null}

          <ScrollView style={styles.list}>
            {tracks.length === 0 && (
              <Text style={styles.emptyText}>No audio tracks available</Text>
            )}
            {tracks.map((track) => {
              const isSelected = track.id === selected;
              const bitrateStr = formatBitrate(track.bitrate);
              return (
                <TouchableOpacity
                  key={track.id}
                  style={styles.row}
                  onPress={() => {
                    onSelect(track.id);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  // M-MOBILE-70 (review mobile__casualgamer Major 2): the row
                  // really does record a preference; what it cannot do is
                  // touch the live stream. Say which, where screen readers
                  // announce it. S-ui-40 (phlix-mobile-ui-065): the wording
                  // now echoes the visible note above the list ("the audio
                  // you are hearing"), so the announced and rendered copy
                  // never describe the limitation differently.
                  accessibilityHint="Remembers this track as your preference; the audio you are hearing does not change."
                  accessibilityLabel={`${track.title || track.language} ${formatChannels(track.channels)} ${bitrateStr}`}
                >
                  <View style={styles.rowContent}>
                    <Text style={styles.rowText}>
                      {track.title || track.language}
                    </Text>
                    <Text style={styles.rowMeta}>
                      {[track.codec, formatChannels(track.channels), bitrateStr]
                        .filter(Boolean)
                        .join(' • ')}
                    </Text>
                  </View>
                  {isSelected && (
                    <Text style={styles.checkmark}>✓</Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  content: {
    backgroundColor: '#1a1a2e',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '70%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  list: {
    maxHeight: 300,
  },
  noteText: {
    color: '#c9a227',
    fontSize: 12,
    marginBottom: 10,
  },
  emptyText: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2d44',
  },
  rowContent: {
    flex: 1,
  },
  rowText: {
    color: '#fff',
    fontSize: 16,
  },
  rowMeta: {
    color: '#888',
    fontSize: 13,
    marginTop: 2,
  },
  checkmark: {
    color: '#0066cc',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default AudioTrackList;
