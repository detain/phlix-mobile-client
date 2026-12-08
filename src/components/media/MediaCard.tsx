/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/media/MediaCard.tsx
import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { MediaItem, MOBILE_UNSUPPORTED_LABEL, isMobileUnsupportedType } from '../../types/media';
import { firstUsableUri } from '../../utils/mediaFallback';
import { fireHaptic } from '../../utils/haptics';
import AddToCollectionSheet from '../collections/AddToCollectionSheet';
import { LocalPlaceholder } from '../ui/LocalPlaceholder';

interface MediaCardProps {
  item: MediaItem;
  /** Bound per-cell (legacy call sites). */
  onPress?: () => void;
  /** M-MOBILE-69: stable unbound handler — see PosterCard's docblock. */
  onPressItem?: (item: MediaItem) => void;
  cardWidth?: number;
}

const MediaCardInner: React.FC<MediaCardProps> = ({
  item,
  onPress,
  onPressItem,
  cardWidth: cardWidthProp,
}) => {
  // M-MOBILE-39 (review mobile__gameux m5): the 2-up default width follows
  // the LIVE window (useWindowDimensions) — landscape/foldables/tablets
  // re-layout now instead of shipping the import-time snapshot forever.
  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = cardWidthProp ?? (screenWidth - 48) / 2;
  const cardHeight = cardWidth * 0.7;
  // M-MOBILE-42: missing art is a LOCAL tile now — no third-party uri.
  const posterUri = firstUsableUri(item.backdrop_url, item.poster_url);
  const handlePress = () => (onPress ? onPress() : onPressItem?.(item));
  // S-mobile-once-08 (phlix-mobile-once-008): book/audiobook items are honest
  // browse targets but have no mobile reader yet — badge the card so the
  // unplayable class is visible BEFORE the detail dead-end, and carry the
  // same disclosure in the speakable label.
  const unsupported = isMobileUnsupportedType(item.type);
  const cardLabel = item.year ? `${item.name}, ${item.year}` : item.name;
  // M-MOBILE-74 (review mobile__casualgamer Minor 3): dead url → local
  // placeholder instead of the silent grey void (see PosterCard for law).
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // S-mobile-once-11 (finding phlix-mobile-once-011): card long-press is the
  // add-to-collection gesture. The sheet is mounted ONLY while open — a grid
  // of N cards must not hold N live Modals.
  const [showAddSheet, setShowAddSheet] = useState(false);

  return (
    <>
    <TouchableOpacity
      style={[styles.container, { width: cardWidth, height: cardHeight + 50 }]}
      onPress={handlePress}
      onLongPress={() => {
        fireHaptic('medium');
        setShowAddSheet(true);
      }}
      activeOpacity={0.8}
      // S-ui-35 (phlix-mobile-ui-056): the card itself was announced as
      // nothing — no role, no combined name (the PosterCard/RecommendationCard
      // M-MOBILE-68 label law). The caption Texts stay rendered; the label is
      // the single speakable name of the whole press target.
      accessibilityRole="button"
      accessibilityLabel={
        unsupported ? `${cardLabel}, ${MOBILE_UNSUPPORTED_LABEL}` : cardLabel
      }
      // S-mobile-once-11 hold law (untouched): the long-press affordance text.
      accessibilityHint="Press and hold to add to a collection"
    >
      {posterUri !== undefined && failedUri !== posterUri ? (
        <Image
          source={{ uri: posterUri }}
          style={[styles.backdrop, { width: cardWidth, height: cardHeight }]}
          resizeMode="cover"
          // M-MOBILE-75 (review mobile__crossfe Minor 15): decode-at-size.
          resizeMethod="resize"
          onError={() => setFailedUri(posterUri)}
          // S-ui-35: decorative once the card is labeled (PosterCard:74 law).
          accessible={false}
        />
      ) : (
        <LocalPlaceholder
          style={[styles.backdrop, { width: cardWidth, height: cardHeight }]}
        />
      )}
      {/* S-mobile-once-08: corner pill over the art — visible in every grid
          that renders this card, without stealing row space. */}
      {unsupported && (
        <View style={styles.unsupportedBadge} pointerEvents="none">
          <Text style={styles.unsupportedBadgeText}>{MOBILE_UNSUPPORTED_LABEL}</Text>
        </View>
      )}
      <View style={styles.infoContainer}>
        <Text style={styles.title} numberOfLines={2}>
          {item.name}
        </Text>
        {item.year && <Text style={styles.meta}>{item.year}</Text>}
      </View>
    </TouchableOpacity>
    {showAddSheet && (
      <AddToCollectionSheet
        visible
        mediaItemIds={[item.id]}
        onClose={() => setShowAddSheet(false)}
      />
    )}
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    marginRight: 12,
    marginBottom: 12,
  },
  backdrop: {
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  // S-mobile-once-08: overlay pill on the art (absolute — no row reflow).
  unsupportedBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  unsupportedBadgeText: {
    color: '#fff',
    // CI-sweep-1208: raised to the M-MOBILE-45 floor (was 10) — the law test
    // scans all of src/ and admits no sub-12 text.
    fontSize: 12,
    fontWeight: '600',
  },
  infoContainer: {
    marginTop: 8,
  },
  title: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  meta: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
  },
});

// M-MOBILE-69: memo on the NAMED export too — every screen that imports
// { MediaCard } gets the bail-out without changing its import.
export const MediaCard = React.memo(MediaCardInner);
// M-MOBILE-69: see PosterCard — memo with the stable onPressItem seam.
export default MediaCard;
