/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/cast/CastButton.tsx
import React, { useCallback, useRef } from 'react';
import { TouchableOpacity, Text, StyleSheet, Alert } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

/**
 * Cast entry button (slice E7). Navigates to the server-mediated Cast screen,
 * passing the current item's id + its signed stream URL (and optional
 * title/thumbnail/duration). Cast is server-mediated — see CastManager.
 *
 * S-mobile-once-16: the player control row needs the same entry mid-playback.
 * A detail payload's URL can go stale during a long watch, so callers may hand
 * a `resolveStreamUrl` mint instead — it runs on PRESS, never on mount — and
 * the row uses the compact glyph variant sized to the other 44pt controls.
 * `onPress`/`style` stay settable so a row composes its own handler without
 * the button needing to know where the URL comes from. With no extras passed
 * (the detail-page call shape) the button renders and behaves exactly as the
 * original pill.
 */
export interface CastButtonProps {
  mediaItemId: string;
  /**
   * Stream URL to hand the device (detail payload or live route param) —
   * normally the signed direct-play URL. S-monce-047: a player-row host
   * instead passes the phone's ACTIVE rendition URL once a transcode
   * fallback is in play, so the device never receives bytes the phone
   * already failed to decode (see castSource).
   */
  streamUrl?: string;
  /**
   * Press-time mint used only when `streamUrl` is absent (player rows).
   * S-monce-047: the mint may itself consult the phone's active source
   * before falling back to the raw direct-play URL.
   */
  resolveStreamUrl?: () => Promise<string | undefined>;
  /** Glyph-only 44pt variant for the player control row. */
  compact?: boolean;
  /** Extra style merged onto the root (row geometry lives with the row). */
  style?: StyleProp<ViewStyle>;
  /** Override press handler (row-assembly idiom); defaults to the launcher. */
  onPress?: () => void;
  title?: string;
  thumbnail?: string;
  durationSecs?: number;
}

type CastNavigationProp = NativeStackNavigationProp<any>;

const CAST_UNREACHABLE_TITLE = 'Cast';
const CAST_UNREACHABLE_MESSAGE = 'Could not reach the server to start casting.';

/**
 * Build the cast navigation handler: use the given URL, else mint one at
 * press time; a mint that fails degrades to a one-line Alert, never a dead
 * tap. Shared by the button and by any row that hosts its own glyph.
 *
 * S-mobile-once-16 fix (review r1 #3): the mint arm is async, so a double
 * tap while getStreamUrl is in flight used to push two Cast screens. The
 * mint branch carries an in-flight ref — presses arriving mid-mint are
 * ignored, cleared on settle. The sync arms (live URL / no-source Alert)
 * stay press-for-press identical to the original pill.
 */
export function useCastLauncher(props: CastButtonProps): () => void {
  const navigation = useNavigation<CastNavigationProp>();
  const { mediaItemId, streamUrl, resolveStreamUrl, title, thumbnail, durationSecs } = props;
  const mintInFlight = useRef(false);

  return useCallback(() => {
    const go = (url: string) => {
      navigation.navigate('Cast', {
        mediaItemId,
        streamUrl: url,
        title,
        thumbnail,
        durationSecs,
      });
    };
    if (streamUrl) {
      go(streamUrl);
      return;
    }
    if (!resolveStreamUrl) {
      Alert.alert(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
      return;
    }
    if (mintInFlight.current) {
      return;
    }
    mintInFlight.current = true;
    resolveStreamUrl()
      .then((url) => {
        if (url) {
          go(url);
        } else {
          Alert.alert(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
        }
      })
      .catch(() => {
        Alert.alert(CAST_UNREACHABLE_TITLE, CAST_UNREACHABLE_MESSAGE);
      })
      .finally(() => {
        mintInFlight.current = false;
      });
  }, [navigation, mediaItemId, streamUrl, resolveStreamUrl, title, thumbnail, durationSecs]);
}

export const CastButton: React.FC<CastButtonProps> = (props) => {
  const { mediaItemId, streamUrl, resolveStreamUrl, compact, style, onPress, title, thumbnail, durationSecs } =
    props;

  const defaultPress = useCastLauncher({
    mediaItemId,
    streamUrl,
    resolveStreamUrl,
    title,
    thumbnail,
    durationSecs,
  });

  return (
    <TouchableOpacity
      style={[compact ? styles.compactButton : styles.button, style]}
      onPress={onPress ?? defaultPress}
      accessibilityLabel="Cast"
    >
      <Text style={compact ? styles.compactIcon : styles.icon}>📡</Text>
      {!compact && <Text style={styles.text}>Cast</Text>}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    marginBottom: 10,
    backgroundColor: '#2d2d44',
  },
  icon: {
    fontSize: 16,
    marginRight: 8,
  },
  text: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  // S-mobile-once-16: glyph-only row variant — a self-contained 44pt circle
  // mirroring the other player top-bar controls (compact geometry law).
  compactButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  compactIcon: {
    fontSize: 18,
  },
});

export default CastButton;
