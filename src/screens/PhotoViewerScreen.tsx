/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/PhotoViewerScreen.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  Image,
  Alert,
  useWindowDimensions,
  type FlatListProps,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { photoManager } from '../api/PhotoManager';
import { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003): single error door
import type { RootStackParamList } from '../types/navigation';
import type { Photo, PhotoExif } from '../types/photo';
import { formatExifSummary } from '../types/photo';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';
import CloseGlyph from '../components/ui/CloseGlyph'; // MW-103 / ui-002
import { clampIndex, nextSlideIndex } from './photos/photoScreenHelpers';
import { useAppActiveInterval } from '../utils/useAppActiveInterval';
// S-monce-026 (finding mobile-once-027): save-to-gallery + system share over
// the native PhlixPhotoSaver module (no npm dependency — see the seam file
// for why RN core Share cannot carry a photo file on Android).
import {
  PhotoSaverError,
  deriveSaveFileName,
  photoSaverAvailable,
  savePhotoToGallery,
  sharePhotoFile,
} from '../native/PhlixPhotoSaver';

type PhotoViewerRouteProp = RouteProp<RootStackParamList, 'PhotoViewer'>;

// RN 0.88's strict types no longer export `ViewToken`; derive it from the list prop.
type ViewToken = Parameters<
  NonNullable<FlatListProps<unknown>['onViewableItemsChanged']>
>[0]['viewableItems'][number];

const SLIDESHOW_DEFAULT_INTERVAL = 5;

interface PhotoPageProps {
  item: Photo;
  width: number;
  height: number;
  onToggleInfo: () => void;
}

/**
 * S-mui-023 (mobile-ui-029): one pager page is a pure function of
 * (item, width, height, onToggleInfo). It used to be an inline arrow inside
 * the screen body, so EVERY parent re-render (info toggle, counter, EXIF
 * arrival) rebuilt the page elements of every mounted photo. React.memo
 * short-circuits those: with a stable renderItem and stable toggle handler,
 * only a genuinely new item (or a viewport resize) re-renders a page.
 */
const PhotoPage: React.FC<PhotoPageProps> = ({
  item,
  width,
  height,
  onToggleInfo,
}) => (
  <TouchableOpacity
    activeOpacity={1}
    style={[styles.page, { width, height }]}
    onPress={onToggleInfo}
  >
    <Image
      source={{ uri: item.full_url }}
      style={[styles.image, { width, height }]}
      resizeMode="contain"
      // M-MOBILE-75 downscale law (fix-plan MOB-S5 / MOB-6): `full_url` is
      // the ORIGINAL photo — a 24MP camera JPEG decodes to ~96MB of ARGB.
      // Android's default resizeMethod ("auto") may full-decode it before
      // scaling; "resize" decodes at the page's on-screen size instead.
      resizeMethod="resize"
    />
  </TouchableOpacity>
);

const MemoPhotoPage = React.memo(PhotoPage);

const PhotoViewerScreen: React.FC = () => {
  const route = useRoute<PhotoViewerRouteProp>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { albumId, libraryId, startIndex } = route.params;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [photos, setPhotos] = useState<Photo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [exif, setExif] = useState<Partial<PhotoExif> | null>(null);
  const [slideshowOn, setSlideshowOn] = useState(false);
  const [slideIntervalMs, setSlideIntervalMs] = useState(
    SLIDESHOW_DEFAULT_INTERVAL * 1000
  );
  // S-monce-026 (finding mobile-once-027): one in-flight photo action at a
  // time — a second tap while a save/share fetch is running is DROPPED,
  // never stacked. The gate is a REF, not state: the ui-024 law in this
  // file (the slideshow arm) — two quick taps both read the STALE state
  // closure, so a state gate admits the race it exists to prevent.
  const photoActionInFlight = useRef(false);
  // The native save/share arms exist only on a real build; under Jest or a
  // build whose module registration failed the buttons are HIDDEN rather
  // than offered dead (photoSaverAvailable law, same stance as the
  // passkey seam's unavailable message).
  const saverReady = photoSaverAvailable();

  const listRef = useRef<FlatList<Photo>>(null);
  // mobile-ui-045: the 50 ms scroll-retry below is this screen's only
  // hand-owned timeout, and it used to be fire-and-forget — leaving the viewer
  // inside the retry window kept a pending timer scheduled against a tree that
  // was already gone. The handle lives in a ref so the unmount effect can clear
  // it (house cleanup law: zero pending timers after unmount).
  const scrollRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ui-024: the slideshow start gate is a REF, not the state closure. Two
  // quick ON taps used to both read the stale `slideshowOn === false` and
  // each installed an interval — the first id was overwritten without a
  // clear, leaking a stop-immune auto-advance. Arming synchronously before
  // the settings await admits exactly one starter; the post-await re-check
  // honors a stop (or unmount) that landed while the fetch was in flight.
  const slideshowArmed = useRef(false);
  const mountedRef = useRef(true);
  // Keep refs of mutable values the interval reads, so the interval callback
  // never goes stale and we don't churn the timer.
  const indexRef = useRef(0);
  const lenRef = useRef(0);

  const stopSlideshow = useCallback(() => {
    slideshowArmed.current = false;
    // S-ui-41: flipping the state disarms the shared tick hook below — the
    // interval is never hand-owned here, so there is no id to clear.
    setSlideshowOn(false);
  }, []);

  const loadAlbum = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const album = await photoManager.getAlbum(albumId, libraryId);
      const list = album.photos ?? [];
      setPhotos(list);
      lenRef.current = list.length;
      const start = clampIndex(startIndex ?? 0, list.length);
      setCurrentIndex(start);
      indexRef.current = start;
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load photos.'));
    } finally {
      setIsLoading(false);
    }
  }, [albumId, libraryId, startIndex]);

  useEffect(() => {
    loadAlbum();
  }, [loadAlbum]);

  // Tear down the slideshow on unmount (and mark the screen dead so a settings
  // fetch still in flight cannot start it into a gone tree). The interval is
  // owned by the shared hook below — its cleanup covers unmount (S-ui-41).
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      slideshowArmed.current = false;
      // mobile-ui-045: a retry still in flight dies with the screen.
      if (scrollRetryRef.current !== null) {
        clearTimeout(scrollRetryRef.current);
        scrollRetryRef.current = null;
      }
    };
  }, []);

  // Lazily fetch full EXIF for the focused photo whenever the info overlay is
  // open and the current photo changes.
  useEffect(() => {
    let cancelled = false;
    if (!showInfo) {
      return;
    }
    const photo = photos[currentIndex];
    if (!photo) {
      return;
    }
    // Reset to this photo's list metadata immediately (null if it has none) so
    // we never flash the PREVIOUS photo's EXIF while getPhoto is in flight,
    // then refine with the full detail.
    setExif(photo.metadata ?? null);
    photoManager
      .getPhoto(photo.id)
      .then((detail) => {
        if (!cancelled) {
          setExif(detail.exif ?? detail.metadata);
        }
      })
      .catch(() => {
        // Keep whatever list metadata we already have; EXIF is best-effort.
      });
    return () => {
      cancelled = true;
    };
  }, [showInfo, currentIndex, photos]);

  const scrollToIndex = useCallback(
    (index: number) => {
      const safe = clampIndex(index, lenRef.current);
      listRef.current?.scrollToIndex({ index: safe, animated: true });
      setCurrentIndex(safe);
      indexRef.current = safe;
    },
    []
  );

  // S-ui-41 (phlix-mobile-ui-072): the slideshow advance is the shared
  // AppState-aware tick — paused when the app backgrounds, resumed on
  // foreground, gone with the tree. indexRef/lenRef keep the closure fresh.
  useAppActiveInterval(
    () => scrollToIndex(nextSlideIndex(indexRef.current, lenRef.current)),
    slideIntervalMs,
    slideshowOn
  );

  const handleToggleSlideshow = useCallback(async () => {
    if (slideshowArmed.current) {
      // Covers both "running → stop" and "start still awaiting settings →
      // cancel the pending start".
      stopSlideshow();
      return;
    }
    slideshowArmed.current = true;
    let interval = SLIDESHOW_DEFAULT_INTERVAL;
    try {
      const res = await photoManager.getSlideshow(libraryId, {
        albumId,
        interval: SLIDESHOW_DEFAULT_INTERVAL,
      });
      if (typeof res.interval === 'number' && res.interval > 0) {
        interval = res.interval;
      }
    } catch {
      // Fall back to the default interval; the album photos already loaded.
    }
    if (!mountedRef.current || !slideshowArmed.current) {
      // Unmounted, or the user toggled off while the fetch was in flight.
      return;
    }
    if (lenRef.current <= 1) {
      stopSlideshow();
      return;
    }
    // S-ui-41: start is pure state now — the shared hook owns the interval, so
    // there is no id to clear or overwrite here (the ui-024 leak window is
    // closed by construction; the arm ref above still admits one starter).
    setSlideIntervalMs(interval * 1000);
    setSlideshowOn(true);
  }, [stopSlideshow, libraryId, albumId]);

  // S-monce-026 (finding mobile-once-027): Save writes the CURRENT photo's
  // signed full_url into the device gallery; Share hands the same bytes to
  // the system chooser. Both read the focused photo at PRESS time (not
  // render time) so a mid-flight swipe can never save the wrong frame.
  // Denial handling: the seam throws a typed PhotoSaverError whose message
  // is already honest user copy (permission denials name the Settings
  // path); anything else falls back through the one error door's shape.
  const runPhotoAction = useCallback(
    async (
      action: (url: string, fileName: string) => Promise<unknown>,
      failureFallback: string
    ): Promise<void> => {
      if (photoActionInFlight.current) {
        return;
      }
      const photo = photos[currentIndex];
      if (!photo) {
        return;
      }
      photoActionInFlight.current = true;
      try {
        await action(
          photo.full_url,
          deriveSaveFileName(photo.name, photo.id)
        );
      } catch (err) {
        Alert.alert(
          failureFallback,
          err instanceof PhotoSaverError
            ? err.message
            : 'Something went wrong. Please try again.'
        );
      } finally {
        photoActionInFlight.current = false;
      }
    },
    [photos, currentIndex]
  );

  const handleSavePhoto = useCallback(async (): Promise<void> => {
    await runPhotoAction(
      async (url, fileName) => {
        await savePhotoToGallery(url, fileName);
        Alert.alert('Saved', 'The photo was saved to your device gallery.');
      },
      'Could not save'
    );
  }, [runPhotoAction]);

  const handleSharePhoto = useCallback(async (): Promise<void> => {
    await runPhotoAction(
      (url, fileName) => sharePhotoFile(url, fileName),
      'Could not share'
    );
  }, [runPhotoAction]);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const first = viewableItems[0];
      if (first && typeof first.index === 'number') {
        setCurrentIndex(first.index);
        indexRef.current = first.index;
      }
    }
  ).current;

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;

  const getItemLayout = useCallback(
    (_: ArrayLike<Photo> | null | undefined, index: number) => ({
      length: width,
      offset: width * index,
      index,
    }),
    [width]
  );

  // S-mui-023 (mobile-ui-029): the toggle handler is stable (functional setState
  // needs no closure state), so the memoized page below never sees a new prop
  // identity from it.
  const toggleInfo = useCallback(() => setShowInfo((v) => !v), []);

  const renderItem = useCallback(
    ({ item }: { item: Photo }) => (
      <MemoPhotoPage item={item} width={width} height={height} onToggleInfo={toggleInfo} />
    ),
    [width, height, toggleInfo]
  );

  if (isLoading && photos.length === 0) {
    return (
      <View style={styles.black}>
        <LoadingSpinner fullScreen />
      </View>
    );
  }
  if (error && photos.length === 0) {
    return (
      <View style={styles.black}>
        <ErrorView message={error} onRetry={loadAlbum} />
      </View>
    );
  }
  if (photos.length === 0) {
    return (
      <View style={styles.black}>
        <EmptyState
          icon="🖼️"
          title="No photos"
          message="This album has no photos."
        />
      </View>
    );
  }

  const exifLines = exif ? formatExifSummary(exif) : [];

  return (
    <View style={styles.black}>
      <FlatList
        ref={listRef}
        data={photos}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        getItemLayout={getItemLayout}
        initialScrollIndex={clampIndex(startIndex ?? 0, photos.length)}
        onScrollToIndexFailed={(info) => {
          // ui-047: retry the FAILED index (the RN-documented remedy) — a
          // failed swipe-to-next mid-album used to snap the user back to the
          // first-opened photo because the retry re-read the route's mount
          // index. getItemLayout is wired, so the retry lands once layout
          // exists.
          const failedIndex = info.index;
          // mobile-ui-045: one retry in flight at a time — a fresh failure
          // drops the stale pending one instead of stacking a second timer,
          // and the handle is stored so unmount above can clear it.
          if (scrollRetryRef.current !== null) {
            clearTimeout(scrollRetryRef.current);
          }
          scrollRetryRef.current = setTimeout(() => {
            scrollRetryRef.current = null;
            listRef.current?.scrollToIndex({
              index: clampIndex(failedIndex, lenRef.current),
              animated: false,
            });
          }, 50);
        }}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        // Pager window caps (M-MOBILE-75 / MOB-S5): each page is a full-screen
        // decoded photo, so FlatList's defaults (windowSize 21, 10 initial,
        // 10 per batch) would keep ~21 full-screen bitmaps mounted. Keep the
        // focused page plus one neighbour either side, and mount one page up
        // front (getItemLayout + initialScrollIndex place it directly).
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={1}
      />

      {/* Top bar: counter + slideshow toggle + explicit close (ui-002) */}
      <View
        style={[styles.topBar, { paddingTop: insets.top }]}
        pointerEvents="box-none"
      >
        <View style={styles.topBarRow} pointerEvents="box-none">
          <Text style={styles.counter}>
            {currentIndex + 1} / {photos.length}
          </Text>
          <View style={styles.topBarActions} pointerEvents="box-none">
            {/* S-monce-026 (finding mobile-once-027): Save (camera roll /
                Files) + Share for the CURRENT photo. Rendered only when the
                native arm exists — a dead button is worse than none. */}
            {saverReady && (
              <TouchableOpacity
                style={styles.slideshowBtn}
                onPress={handleSavePhoto}
                accessibilityRole="button"
                accessibilityLabel="Save photo to device"
              >
                <Text style={styles.slideshowBtnText}>Save</Text>
              </TouchableOpacity>
            )}
            {saverReady && (
              <TouchableOpacity
                style={styles.slideshowBtn}
                onPress={handleSharePhoto}
                accessibilityRole="button"
                accessibilityLabel="Share photo"
              >
                <Text style={styles.slideshowBtnText}>Share</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.slideshowBtn}
              onPress={handleToggleSlideshow}
            >
              <Text style={styles.slideshowBtnText}>
                {slideshowOn ? '⏸ Stop' : '▶ Slideshow'}
              </Text>
            </TouchableOpacity>
            <CloseGlyph
              onPress={() => navigation.goBack()}
              accessibilityLabel="Close photo viewer"
            />
          </View>
        </View>
      </View>

      {/* Info overlay (toggled by tapping the image) */}
      {showInfo && (
        <View style={styles.infoOverlay} pointerEvents="none">
          <Text style={styles.infoTitle} numberOfLines={1}>
            {photos[currentIndex]?.name ?? ''}
          </Text>
          {exifLines.length > 0 ? (
            exifLines.map((line, i) => (
              <Text key={`${line}-${i}`} style={styles.infoLine}>
                {line}
              </Text>
            ))
          ) : (
            <Text style={styles.infoLine}>No photo details</Text>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  black: {
    flex: 1,
    backgroundColor: '#000',
  },
  page: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  image: {
    backgroundColor: '#000',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  topBarRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  topBarActions: {
    // ui-002: slideshow toggle + close share the trailing slot; the glyph
    // keeps its own 44pt hitSlop region (MW-103), so the gap only spaces ink.
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  counter: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  slideshowBtn: {
    backgroundColor: '#0066cc',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  slideshowBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  infoOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.75)',
    padding: 16,
    paddingBottom: 28,
  },
  infoTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  infoLine: {
    color: '#ccc',
    fontSize: 13,
    marginTop: 2,
  },
});

export default PhotoViewerScreen;
