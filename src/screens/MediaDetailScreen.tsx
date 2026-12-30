/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/MediaDetailScreen.tsx
import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  TouchableOpacity,
  Text,
  Image,
  Platform,
  Alert,
  Linking,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import type { MediaRatings } from '@phlix/contracts';
import { libraryManager } from '../api/LibraryManager';
import { favoritesManager } from '../api/FavoritesManager';
import { markerManager } from '../api/MarkerManager';
import { userManager } from '../api/UserManager';
import { playbackManager } from '../api/PlaybackManager';
import { apiErrorMessage } from '../api/client';
// S-monce-028: the e-book hand-off joins its server-relative reader path
// through the client's single server-root choke point. Kept as its OWN import
// line — MW-098's structural pin (src/__tests__/screens/w09L1ErrorRouting.test.ts)
// asserts the apiErrorMessage line byte-exactly, and a pin that catches a real
// drift is not something to widen for a new sibling import.
import { absolutizeApiPath } from '../api/client';
import { buildResumeMap, ticksToSeconds } from '../utils/resumePositions';
import { resolveSeriesPlaybackTarget } from '../utils/autoplayNextEpisode';
import {
  MediaItem,
  Season,
  Episode,
  Trailer,
  SimilarItem,
  MOBILE_UNSUPPORTED_LABEL,
  MOBILE_LISTENER_LABEL,
  isMobileUnsupportedType,
  isMobileListenerType,
} from '../types/media';
import {
  effectiveEpisodeLimit,
  growEpisodeWindow,
  initialEpisodeWindow,
  remainingEpisodes,
  visibleEpisodes,
} from '../utils/episodeWindow';
import type { Chapter } from '../types/playback';
import type { HomeStackParamList, LibraryStackParamList } from '../types/navigation';
import {
  starsFromRating,
  ratingForStar,
  isClearTap,
  nextFavoriteState,
  STAR_COUNT,
} from './favorites/favoritesHelpers';
import { PosterCard } from '../components/media/PosterCard';
import { ErrorView } from '../components/ui/ErrorView';
import { LocalPlaceholder } from '../components/ui/LocalPlaceholder';
import { firstUsableUri } from '../utils/mediaFallback';
import { CastButton } from '../components/cast';
// MW-117 (review mobile__gameux #2): the watch-party modal — same component
// the player chrome mounts — gets a detail-page entry so the feature is
// findable BEFORE playback (finding: a bare glyph in chrome that fades after
// 3s was the only SyncPlay surface in the whole app).
import { SyncPlayModal } from '../components/syncplay';
import AddToCollectionSheet from '../components/collections/AddToCollectionSheet';
import { RatingBadgeFromMediaRatings } from '../components/RatingBadge';
// M-MOBILE-48: the UserRatingPicker import is gone with its duplicate-
// rating section — one rating UI per screen (the inline row above).
import { downloadService } from '../services/DownloadService';
import type { DownloadTask } from '../store/downloadStore';
import { formatFileSize } from '../utils/formatters';
import { isDownloadableType, isPlayableType } from '../utils/mediaType';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { useSequencedLoader } from '../utils/useSequencedLoader';
import { DetailSkeleton } from '../components/ui/ContentSkeleton';

// M-MOBILE-39 (review mobile__gameux m5): hero/poster geometry reads the
// LIVE window via useWindowDimensions (below) instead of a module-scope
// `Dimensions.get('window')` frozen at import.

// MW-014 (review mobile__crossfe): this screen mounts on BOTH the Home and
// Library stacks (RootNavigator.tsx:144 and :166), whose param lists each
// declare `MediaDetail: { itemId: string }`. The deleted local twin
// re-declared that shape privately and could drift from the two navigators
// without the compiler noticing; the union below derives the route type
// from the SAME global declarations the navigators are built from.
type MediaDetailRouteProp = RouteProp<HomeStackParamList | LibraryStackParamList, 'MediaDetail'>;

type DetailNavigationProp = NativeStackNavigationProp<any>;

const formatRuntime = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins} min`;
};

// S-monce-023 (finding mobile-once-024): the trailer card's press door. Only
// an http(s) url arms it (gate at the card below): the system browser is the
// hand-off — the same door AboutScreen's openDocLink uses, refusal surfaced.
const openTrailerUrl = (url: string): void => {
  Linking.openURL(url).catch(() => {
    Alert.alert('Unable to open link', url);
  });
};

// S-monce-028 (finding mobile-once-029): the e-book hand-off door. An e-book
// has no mobile reader, so the gated notice must not stop at "not supported on
// mobile yet" — it names the concrete target and opens it: the server's OWN web
// reader for this exact book, `/app/books/{id}/read` (the Vue SPA route the
// server's legacy `/books/{id}/read` page redirect already answers —
// phlix-server HttpHandler::dispatchBooks). The join goes through
// `absolutizeApiPath`, the client's single server-root choke point, so the
// runtime server URL / build-time PHLIX_BASE_URL / hub-relay tiering is
// respected rather than hand-joined; the opener is the system browser, the same
// door the trailer cards and AboutScreen use, and a refusal surfaces the target
// instead of dropping the tap.
const openBookReader = (bookId: string): void => {
  const url = absolutizeApiPath(`/app/books/${encodeURIComponent(bookId)}/read`);
  Linking.openURL(url).catch(() => {
    Alert.alert('Unable to open link', url);
  });
};

// MOB-20: season episode list is chunked-render (not a nested FlatList: the
// list lives inside the screen's vertical ScrollView, and a FlatList footer
// there would lose virtualization anyway). Memoized row + "show more" growth.

const EpisodeRow = memo(function EpisodeRowImpl({
  episode,
  onPress,
}: {
  episode: Episode;
  onPress: (e: Episode) => void;
}) {
  return (
    <TouchableOpacity style={styles.episodeCard} onPress={() => onPress(episode)}>
      <View style={styles.episodeNumber}>
        <Text style={styles.episodeNumberText}>{episode.episode_number}</Text>
      </View>
      <View style={styles.episodeInfo}>
        <Text style={styles.episodeName} numberOfLines={1}>
          {episode.name}
        </Text>
        {episode.runtime && (
          <Text style={styles.episodeRuntime}>{formatRuntime(episode.runtime)}</Text>
        )}
        {episode.overview && (
          <Text style={styles.episodeOverview} numberOfLines={2}>
            {episode.overview}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
});

const MediaDetailScreen: React.FC = () => {
  const route = useRoute<MediaDetailRouteProp>();
  const navigation = useNavigation<DetailNavigationProp>();
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { itemId } = route.params;

  const [item, setItem] = useState<MediaItem | null>(null);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<Season | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [episodeWindow, setEpisodeWindow] = useState(initialEpisodeWindow);
  const episodeLimit = effectiveEpisodeLimit(episodeWindow, selectedSeason?.id ?? null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // E4: live download state for this item (undefined = not downloading/downloaded).
  const [downloadTask, setDownloadTask] = useState<DownloadTask | undefined>(undefined);
  // MW-117: opens the shared SyncPlay modal from the detail-page entry row.
  const [showWatchParty, setShowWatchParty] = useState(false);
  // S-mobile-once-11: the ids the Add-to-Collection sheet is open for —
  // null closes the sheet. An entry row sets either [itemId] (addItem path)
  // or the shown-episode batch (bulkAdd path).
  const [collectionBatch, setCollectionBatch] = useState<string[] | null>(null);
  // E10 favorites: optimistic local state for THIS item's favorite/rating,
  // seeded from `item.user_data` once loaded. `userDataPresent` gates the whole
  // control — `user_data` is null when unauthenticated (no favorites for guests).
  const [userDataPresent, setUserDataPresent] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  // Guards against firing a second mutation while one is in flight.
  const [favBusy, setFavBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  // P1-S8: aggregate ratings from GET /api/v1/media/{id}/ratings
  const [mediaRatings, setMediaRatings] = useState<MediaRatings | null>(null);
  // P2-S5: chapter markers from getPlaybackInfo()
  const [chapters, setChapters] = useState<Chapter[]>([]);
  // C17 (review mobile__gameux): media id → resume position in 100ns TICKS,
  // indexed from `GET /users/me/continue-watching`. That rail is the ONLY
  // server source of a per-item resume position — the detail payload's
  // `user_data` is favorites/ratings only, and the `resume_position_ticks`
  // this screen used to read was a client-fabricated field the server has
  // never sent, so Resume/`hasResumePosition` were permanently dead.
  const [resumeTicks, setResumeTicks] = useState<Record<string, number>>({});
  // S-mobile-once-36 (priorities 1, 3): manual watched/unwatched state, seeded
  // from `user_data.watched` exactly like the favorite/rating block above
  // (`user_data` is null for guests → the toggle rides `userDataPresent`);
  // and the detail-page trailer/similar tails the server has always served.
  const [isWatched, setIsWatched] = useState(false);
  const [watchedBusy, setWatchedBusy] = useState(false);
  const [trailers, setTrailers] = useState<Trailer[]>([]);
  const [similar, setSimilar] = useState<SimilarItem[]>([]);

  // S-ui-20 (phlix-mobile-ui-025): per-loader generation guards. Details,
  // episodes and chapters paint independent state, so each gets its own
  // guard — one shared guard would let their concurrent mount runs
  // supersede each other's first paints.
  const detailsLoader = useSequencedLoader();
  const episodesLoader = useSequencedLoader();
  const chaptersLoader = useSequencedLoader();
  // S-mobile-once-36: extras/similar paint their own two lists; same law.
  const extrasLoader = useSequencedLoader();

  // Best-effort: logged out / offline simply leaves the map empty (Play, no
  // Resume — honest degradation, matching HomeScreen's rail fetch).
  useEffect(() => {
    userManager
      .getContinueWatching()
      .then((items) => setResumeTicks(buildResumeMap(items)))
      .catch(() => setResumeTicks({}));
  }, [itemId]);

  // S-mobile-once-36 (priority 3): trailers + similar on detail. Same
  // best-effort contract as the resume map above — both endpoints are
  // AuthMiddleware server-side, so a guest run (or any failure) lands as
  // empty sections rather than an error surface.
  useEffect(() => {
    const generation = extrasLoader.nextGeneration();
    Promise.all([
      userManager.getTrailers(itemId).catch(() => [] as Trailer[]),
      userManager.getSimilar(itemId).catch(() => [] as SimilarItem[]),
    ]).then(([trailerList, similarList]) => {
      if (!extrasLoader.isCurrent(generation)) {
        return;
      }
      setTrailers(trailerList);
      setSimilar(similarList);
    });
  }, [itemId, extrasLoader]);

  useEffect(() => {
    loadMediaDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  // E4: subscribe to download-service updates and reflect this item's task
  // (any non-cancelled state — queued/downloading/paused/failed/completed).
  // S-mui-028 (finding mobile-ui-036): getAllDownloads() hands back a fresh
  // array on every service event, so `task` is a new reference even when the
  // selected task is the same object. The prev===task guard below keeps React
  // on its bail-out path (Object.is on the updater result) — without it, a
  // service event at progress cadence storms the whole detail tree.
  useEffect(() => {
    const sync = () => {
      const task = downloadService
        .getAllDownloads()
        .filter((t) => t.itemId === itemId && t.status !== 'cancelled')
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      setDownloadTask((prev) => (prev === task ? prev : task));
    };
    sync();
    const unsubscribe = downloadService.subscribe(() => sync());
    return unsubscribe;
  }, [itemId]);

  useEffect(() => {
    if (selectedSeason) {
      loadEpisodes(selectedSeason.id);
    }
    // S-ui-20 fix: fire-on-season-change only. loadEpisodes is a plain per-render
    // const capturing the stable episodesLoader guard; adding it to deps would
    // re-fire the effect every render (episode-refetch stampede).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeason]);

  // P2-S5: load chapter markers for playable items (movies/episodes).
  useEffect(() => {
    const loadChapters = async () => {
      // S-ui-20: navigating to a different item while this request is in
      // flight must not stamp the new item's detail with the old chapters.
      const generation = chaptersLoader.nextGeneration();
      try {
        const info = await markerManager.getPlaybackInfo(itemId);
        if (!chaptersLoader.isCurrent(generation)) {
          return;
        }
        setChapters(info.chapters ?? []);
      } catch {
        // Chapters are non-critical — silently ignore fetch failures.
        if (!chaptersLoader.isCurrent(generation)) {
          return;
        }
        setChapters([]);
      }
    };
    loadChapters();
    // chaptersLoader is the stable guard object (memoized) — listing it keeps
    // exhaustive-deps satisfied without ever re-arming the effect.
  }, [itemId, chaptersLoader]);

  const loadMediaDetails = async () => {
    // S-ui-20 (phlix-mobile-ui-025): the cold load, the focus refetch and an
    // itemId change all run this loader; a superseded response may no longer
    // paint item, ratings, seasons, or the spinner.
    const generation = detailsLoader.nextGeneration();
    try {
      // M-MOBILE-17: only the cold load owns the full-screen spinner — a
      // re-focus refresh repaints in place instead of blanking the detail.
      setIsLoading(item === null);
      setError(null);
      const mediaItem = await libraryManager.getMediaItem(itemId);
      if (!detailsLoader.isCurrent(generation)) {
        return; // A newer load owns the screen now; discard this payload.
      }
      setItem(mediaItem);

      // E10 favorites: seed optimistic local state from the server's user_data
      // (null when unauthenticated → controls hidden).
      const ud = mediaItem.user_data;
      setUserDataPresent(Boolean(ud));
      setIsFavorite(Boolean(ud?.favorite));
      setRating(ud?.rating ?? null);
      // S-mobile-once-36 (priority 1): the same user_data block carries the
      // server's watched flag — seed the manual mark toggle from it.
      setIsWatched(Boolean(ud?.watched));

      // P1-S8: fetch aggregate ratings (non-critical, silently fail)
      try {
        const ratings = await favoritesManager.getMediaRatings(itemId);
        if (!detailsLoader.isCurrent(generation)) {
          return;
        }
        setMediaRatings(ratings);
      } catch {
        // Ratings unavailable
      }

      if (mediaItem.type === 'series') {
        try {
          const seasonList = await libraryManager.getSeasons(itemId);
          if (!detailsLoader.isCurrent(generation)) {
            return; // Stale seasons must not reset a newer selection.
          }
          setSeasons(seasonList);
          if (seasonList.length > 0) {
            setSelectedSeason(seasonList[0]);
          }
        } catch {
          // Seasons not available
        }
      }
    } catch (err) {
      // MW-098 (review mobile__casualgamer #1): raw `err.message` printed axios
      // text ("Request failed with status code 404") as the entire user-facing
      // failure. The ErrorView below now shows what the apiErrorMessage door
      // returns: catalog copy for a known code, quarantined server prose
      // otherwise, this fallback for junk.
      if (!detailsLoader.isCurrent(generation)) {
        return; // A superseded failure must not blank a newer payload.
      }
      setError(apiErrorMessage(err, 'Failed to load media details.'));
    } finally {
      // A superseded request must not clear the spinner a newer one owns.
      if (detailsLoader.isCurrent(generation)) {
        setIsLoading(false);
      }
    }
  };

  // M-MOBILE-17: back-navigation into a detail whose watch state changed on
  // another device (server progress, favorite toggled elsewhere) refreshes
  // the payload instead of showing the mount-era snapshot.
  useFocusRefetch(loadMediaDetails);

  const loadEpisodes = async (seasonId: string) => {
    // S-ui-20: season taps fire this loader per selection; an episode page
    // for the old season must not land on top of the new one.
    const generation = episodesLoader.nextGeneration();
    try {
      const episodeList = await libraryManager.getEpisodes(seasonId);
      if (!episodesLoader.isCurrent(generation)) {
        return;
      }
      setEpisodes(episodeList);
    } catch {
      if (!episodesLoader.isCurrent(generation)) {
        return;
      }
      setEpisodes([]);
    }
  };

  // S-monce-009 (finding mobile-once-006): a SERIES container has no stream,
  // so its Play/Resume must navigate a RESOLVED EPISODE — never the container
  // id, which dead-ended PlayerScreen on a streamless item. Resolution is the
  // shared engine (server next-up for this series first, else the ordered
  // season/episode walk to S01E01). A resolution failure is surfaced honestly;
  // it must not fall back to the container id either.
  const navigateSeries = async (restart: boolean) => {
    try {
      const target = await resolveSeriesPlaybackTarget(itemId);
      if (!target) {
        Alert.alert('Nothing to play', 'This series has no episodes to start yet.');
        return;
      }
      // Resume follows the server's own progress: the rail row's position
      // ticks lead (the next-up row IS the resume point when one exists),
      // the continue-watching map covers the ordered-walk leg landing on an
      // episode with saved progress. The long-press "start over" arm is 0.
      const episodeTicks =
        target.positionTicks > 0
          ? target.positionTicks
          : resumeTicks[target.itemId] ?? 0;
      navigation.navigate('Player', {
        itemId: target.itemId,
        startPosition: restart ? 0 : ticksToSeconds(episodeTicks),
      });
    } catch (err) {
      Alert.alert('Playback failed', apiErrorMessage(err, 'Could not start playback.'));
    }
  };

  const handlePlay = () => {
    if (item?.type === 'series') {
      // Primary press on a series: the resolver's next-up leg carries the
      // server's own resume point (rail ticks), the walk leg starts S01E01.
      // eslint-disable-next-line no-void -- intentional fire-and-forget
      void navigateSeries(false);
      return;
    }
    navigation.navigate('Player', { itemId, startPosition: 0 });
  };

  // M-MOBILE-48 start-over arm: for a movie this is the old plain Play; for a
  // series it zeroes the resolved episode's position.
  const handleStartOver = () => {
    if (item?.type === 'series') {
      // eslint-disable-next-line no-void -- intentional fire-and-forget
      void navigateSeries(true);
      return;
    }
    navigation.navigate('Player', { itemId, startPosition: 0 });
  };

  const handleResume = () => {
    if (item?.type === 'series') {
      // The series button reads "Resume" off the CONTAINER's rail row, but
      // what resumes is the resolved episode — follow the rail.
      // eslint-disable-next-line no-void -- intentional fire-and-forget
      void navigateSeries(false);
      return;
    }
    // C17: resume position comes from the continue-watching rail ticks (the
    // server's real wire field), converted TICKS → SECONDS at this boundary.
    const resumeTicksForItem = itemId ? resumeTicks[itemId] ?? 0 : 0;
    navigation.navigate('Player', { itemId, startPosition: ticksToSeconds(resumeTicksForItem) });
  };

  const handleEpisodePress = useCallback(
    (episode: Episode) => {
      navigation.navigate('Player', {
        itemId: episode.id,
        // Same rail map: an episode watched (on ANY device) resumes; the old
        // `episode.user_data.resume_position_ticks` read was a phantom field.
        startPosition: ticksToSeconds(resumeTicks[episode.id] ?? 0),
      });
    },
    [navigation, resumeTicks],
  );

  // P2-S5: tap a chapter to seek to that position in the player.
  const handleChapterPress = (chapter: Chapter) => {
    navigation.navigate('Player', {
      itemId,
      startPosition: chapter.start_seconds,
    });
  };

  // E4: start a download for this item (movies/episodes — playable leaf types).
  const handleDownload = () => {
    if (!item) {
      return;
    }
    // eslint-disable-next-line no-void -- intentional fire-and-forget
    void downloadService.startDownload(item);
  };

  // E4: delete a completed download (frees local storage).
  const handleDeleteDownload = () => {
    if (downloadTask) {
      // eslint-disable-next-line no-void -- intentional fire-and-forget
      void downloadService.deleteDownload(downloadTask.id);
    }
  };

  // E4: retry a failed download.
  const handleRetryDownload = () => {
    if (downloadTask) {
      downloadService.retryDownload(downloadTask.id);
    }
  };

  // S-monce-025 (finding mobile-once-026): season "Download all". Every
  // episode of the SELECTED season rides the service's batch door into the
  // EXISTING queue — one dedupe law, one MAX_CONCURRENT_DOWNLOADS serializer
  // (untouched: the pump still owns what runs), and episodes with a completed
  // row are skipped per item by the door itself. The season name is the batch
  // label the Downloads tab groups its progress summary under.
  const handleDownloadAllSeason = () => {
    if (!item || episodes.length === 0) {
      return;
    }
    const batchLabel = selectedSeason?.name ?? item.name;
    // eslint-disable-next-line no-void -- intentional fire-and-forget
    void downloadService.enqueueBatch(episodes, { batch: batchLabel });
  };

  const handleDownloadPress = () => {
    if (!downloadTask) {
      handleDownload();
      return;
    }
    switch (downloadTask.status) {
      case 'completed':
        // phlix-mobile-ui-070 (review mobile__ui): this arm deleted the local
        // file on a SINGLE tap — destructive, unrecoverable, while the
        // Downloads tab gates the exact same action behind a confirm. Same
        // dialog, byte-identical copy, same destructive button on both
        // surfaces from here.
        Alert.alert(
          'Delete download',
          `Remove “${downloadTask.item.name}” from downloads? This will free ${formatFileSize(downloadTask.totalBytes)}.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => handleDeleteDownload() },
          ]
        );
        break;
      case 'failed':
        handleRetryDownload();
        break;
      default:
        // M-MOBILE-48: queued / downloading / paused taps used to be a SILENT
        // no-op — the button looked pressable and did nothing observable.
        // Same destination as before (manage it from the Downloads tab), but
        // now it says so.
        Alert.alert(
          'Already in the queue',
          downloadTask.status === 'paused'
            ? 'This download is paused — manage it from the Downloads tab.'
            : 'This download is in progress — manage it from the Downloads tab.'
        );
        break;
    }
  };

  // E10 favorites: optimistic toggle with revert-on-error.
  const handleToggleFavorite = async () => {
    if (favBusy) {
      return;
    }
    const previous = isFavorite;
    const next = nextFavoriteState(previous);
    setIsFavorite(next);
    setFavBusy(true);
    try {
      if (next) {
        await favoritesManager.setFavorite(itemId);
      } else {
        await favoritesManager.removeFavorite(itemId);
      }
    } catch (err) {
      setIsFavorite(previous); // revert
      Alert.alert(
        'Favorite failed',
        apiErrorMessage(err, 'Could not update favorite.')
      );
    } finally {
      setFavBusy(false);
    }
  };

  // E10 favorites: tapping star N sets rating to N×2 (1–10); re-tapping the
  // current rating clears it. Optimistic with revert-on-error.
  const handleStarPress = async (starIndex: number) => {
    if (rateBusy) {
      return;
    }
    const value = ratingForStar(starIndex);
    const clearing = isClearTap(value, rating);
    const previous = rating;
    setRating(clearing ? null : value);
    setRateBusy(true);
    try {
      if (clearing) {
        await favoritesManager.clearRating(itemId);
      } else {
        await favoritesManager.setRating(itemId, value);
      }
    } catch (err) {
      setRating(previous); // revert
      Alert.alert(
        'Rating failed',
        apiErrorMessage(err, 'Could not update rating.')
      );
    } finally {
      setRateBusy(false);
    }
  };

  // S-mobile-once-36 priority 1: manual watched/unwatched marking
  // (POST /media/{id}/watched and /media/{id}/unwatched, empty body — the
  // server owns both transitions). Optimistic with revert-on-error, the same
  // law as the favorite/rating toggles above.
  const handleToggleWatched = async () => {
    if (watchedBusy) {
      return;
    }
    const previous = isWatched;
    const next = !previous;
    setIsWatched(next);
    setWatchedBusy(true);
    try {
      if (next) {
        await playbackManager.markWatched(itemId);
      } else {
        await playbackManager.markUnwatched(itemId);
      }
    } catch (err) {
      setIsWatched(previous); // revert
      Alert.alert(
        'Watched failed',
        apiErrorMessage(err, 'Could not update watched status.')
      );
    } finally {
      setWatchedBusy(false);
    }
  };

  const downloadButtonLabel = (): string => {
    if (!downloadTask) {
      return 'Download';
    }
    switch (downloadTask.status) {
      case 'completed':
        return 'Downloaded ✓';
      case 'downloading':
        return `Downloading ${Math.round(downloadTask.progress * 100)}%`;
      case 'queued':
        return 'Queued…';
      case 'paused':
        return 'Paused';
      case 'failed':
        return 'Retry download';
      default:
        return 'Download';
    }
  };

  // Server `runtime` is in MINUTES (TMDB metadata). The precise media length in
  // seconds is the separate `duration` field (used by the player scrubber).
  if (isLoading) {
    // M-MOBILE-43 (review mobile__gameux m9): the hero+poster+rails SHAPE
    // on the cold load — a lone spinner told the user nothing about what
    // was coming. (Re-fetches already hold prior content via M-MOBILE-17:
    // `setIsLoading(item === null)` above keeps that law intact.)
    return <DetailSkeleton />;
  }

  if (error || !item) {
    return <ErrorView message={error || 'Media not found'} onRetry={loadMediaDetails} />;
  }

  const isSeries = item.type === 'series';
  // S-mobile-once-08 (phlix-mobile-once-008): the book/audiobook class was
  // gated wholesale because mobile had no way to consume either. S-monce-028
  // (finding mobile-once-029) SPLIT the class along the seam the finding named:
  // an AUDIOBOOK is one signed audio stream, which is exactly what the native
  // player already plays for a music track, so it now rides the ordinary
  // PlayerScreen path (see `listenerOnMobile`). A BOOK is paginated text with
  // page-level progress and no mobile reader at all, so it stays gated — with
  // the notice now naming the concrete browser hand-off instead of a dead end.
  const unsupportedOnMobile = isMobileUnsupportedType(item.type);
  // The listener class: plays through the audio-only PlayerScreen path with the
  // resume position and the chapter/progress rails this screen and that path
  // already read, and carries its own affordance copy ("Listen").
  const listenerOnMobile = isMobileListenerType(item.type);
  // C17: Resume replaces Play only when the server's continue-watching rail
  // actually carries a position for this item (the phantom user_data read this
  // replaces could never be true — nothing in the app ever POSTed progress).
  const hasResumePosition = (resumeTicks[itemId] ?? 0) > 0;
  const stars = starsFromRating(rating);
  // M-MOBILE-42: missing art is a LOCAL tile now — no third-party uri.
  const backdropUri = firstUsableUri(item.backdrop_url, item.poster_url);

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scrollView} bounces={false}>
        {/* Backdrop with Gradient */}
        <View style={styles.backdropContainer}>
          {backdropUri !== undefined ? (
            <Image
              source={{ uri: backdropUri }}
              resizeMethod="resize"
              style={styles.backdrop}
              resizeMode="cover"
            />
          ) : (
            <LocalPlaceholder style={styles.backdrop} />
          )}
          <LinearGradient
            colors={['transparent', '#0f0f1a']}
            style={styles.backdropGradient}
          />
        </View>

        {/* Poster and Info */}
        <View style={styles.infoContainer}>
          <PosterCard
            item={item}
            width={screenWidth * 0.35}
            height={screenWidth * 0.35 * 1.5}
            // M-MOBILE-48: the poster used to sit behind a Pressable whose
            // onPress was `() => {}` — a dead tap on the most expected
            // gesture on the page. Playable items now start/continue
            // playback from the poster (same handler as the primary button,
            // so Resume semantics match); non-playable items keep a no-op
            // because the tap has nothing honest to do.
            onPress={
              isPlayableType(item.type) && !unsupportedOnMobile
                ? hasResumePosition
                  ? handleResume
                  : handlePlay
                : () => {}
            }
          />

          <View style={styles.infoContent}>
            <Text style={styles.title}>{item.name}</Text>

            <View style={styles.metaRow}>
              {item.year && <Text style={styles.year}>{item.year}</Text>}
              {item.rating && (
                <>
                  <Text style={styles.dot}>•</Text>
                  <Text style={styles.rating}>{item.rating}</Text>
                </>
              )}
              {/* P1-S8: aggregate rating badge (e.g., TMDB/IMDb average) */}
              {mediaRatings?.aggregateScore != null && (
                <>
                  <Text style={styles.dot}>•</Text>
                  <RatingBadgeFromMediaRatings ratings={mediaRatings} size="small" />
                </>
              )}
              {item.runtime && (
                <>
                  <Text style={styles.dot}>•</Text>
                  <Text style={styles.runtime}>{formatRuntime(item.runtime)}</Text>
                </>
              )}
            </View>

            {/* E10 favorites: favorite toggle + 1–10 star rating. Shown only
                when authenticated (server sends user_data; null for guests). */}
            {userDataPresent && (
              <View style={styles.favoriteRow}>
                <TouchableOpacity
                  style={styles.favoriteButton}
                  onPress={handleToggleFavorite}
                  disabled={favBusy}
                  // M-MOBILE-46: vertical slop grows the touch rect past 44pt;
                  // horizontal neighbours make x-slop a bleed risk (the
                  // M-MOBILE-19 responder law), so the growth is vertical.
                  hitSlop={{ top: 6, bottom: 6 }}
                  accessibilityLabel={isFavorite ? 'Remove favorite' : 'Add favorite'}
                  accessibilityState={{ selected: isFavorite }}
                >
                  <Text
                    style={[
                      styles.favoriteIcon,
                      isFavorite && styles.favoriteIconActive,
                    ]}
                  >
                    {isFavorite ? '♥' : '♡'}
                  </Text>
                </TouchableOpacity>

                <View style={styles.starsRow}>
                  {stars.map((fill, idx) => (
                    <TouchableOpacity
                      key={idx}
                      style={styles.starButton}
                      onPress={() => handleStarPress(idx + 1)}
                      disabled={rateBusy}
                      // M-MOBILE-46: stars are shoulder-to-shoulder, so the
                      // touch growth is vertical-only (see the rail law).
                      hitSlop={{ top: 10, bottom: 10 }}
                      accessibilityLabel={`Rate ${ratingForStar(idx + 1)} out of ${STAR_COUNT * 2}`}
                    >
                      <Text
                        style={[
                          styles.star,
                          fill !== 'empty' && styles.starActive,
                          // M-MOBILE-79 (review mobile__gameux Minor 27): the
                          // half glyph was U+2BE8 '⯨' — not in the common
                          // Noto fallback set, so several OEM ROMs rendered a
                          // tofu box. A dimmed full star is universal.
                          fill === 'half' && styles.starHalf,
                        ]}
                      >
                        {fill === 'empty' ? '☆' : '★'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {rating != null && (
                    <Text style={styles.ratingValue}>{rating}/10</Text>
                  )}
                </View>

                {/* S-mobile-once-36 priority 1: manual watched mark. The glyph
                    pair is ✓/○ (universally available, per the M-MOBILE-79
                    glyph law); the accessible name carries the meaning. */}
                <TouchableOpacity
                  style={styles.watchedMarkButton}
                  onPress={handleToggleWatched}
                  disabled={watchedBusy}
                  // M-MOBILE-46 sibling: shoulder-to-shoulder neighbours, so
                  // the touch growth is vertical-only.
                  hitSlop={{ top: 6, bottom: 6 }}
                  accessibilityLabel={
                    isWatched ? 'Mark as unwatched' : 'Mark as watched'
                  }
                  accessibilityState={{ selected: isWatched }}
                >
                  <Text
                    style={[
                      styles.watchedMarkText,
                      isWatched && styles.watchedMarkTextActive,
                    ]}
                  >
                    {isWatched ? '✓' : '○'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* S-mobile-once-08 (phlix-mobile-once-008), split by S-monce-028
                (finding mobile-once-029): this branch is now the E-BOOK half of
                the old book/audiobook class. An e-book is paginated text with
                page-level progress and mobile renders none of it, so its
                primary action must not be a Play button that dead-ends in
                PlayerScreen — the honest notice stays. What changed is the
                second half of the finding's ask: the notice no longer ends at
                "not supported", it NAMES and PERFORMS the concrete hand-off
                (the server's own web reader for this book, in the system
                browser). Audiobooks left this branch entirely: they are one
                signed audio stream and play through the audio-only PlayerScreen
                path as the listener class below. */}
            {unsupportedOnMobile ? (
              <>
                <View
                  style={styles.unsupportedNotice}
                  accessibilityRole="text"
                  accessibilityLabel={`Book: ${MOBILE_UNSUPPORTED_LABEL}`}
                >
                  <Text style={styles.unsupportedNoticeIcon}>📖</Text>
                  <Text style={styles.unsupportedNoticeTitle}>{MOBILE_UNSUPPORTED_LABEL}</Text>
                  <Text style={styles.unsupportedNoticeBody}>
                    Phlix has no e-book reader on mobile yet — the web, console
                    and Roku apps do.
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.playButton}
                  onPress={() => openBookReader(item.id)}
                  accessibilityRole="link"
                  accessibilityLabel={`Read ${item.name} in the browser`}
                  accessibilityHint="Opens this book in the Phlix web reader on your server"
                >
                  <Text style={styles.playButtonIcon}>↗</Text>
                  <Text style={styles.playButtonText}>Read in browser</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.playButton, styles.playButtonPrimary]}
                  onPress={hasResumePosition ? handleResume : handlePlay}
                  // M-MOBILE-48: 'Resume' used to REPLACE 'Play' with no path
                  // back to the start. Long-pressing the same button starts
                  // over — and says so in the caption below.
                  // S-monce-009: the arm routes through handleStartOver so a
                  // series zeroes the RESOLVED episode, not the container.
                  onLongPress={hasResumePosition ? handleStartOver : undefined}
                  // S-monce-028: the listener class says LISTEN — same door,
                  // same resume/start-over contract, honest verb.
                  accessibilityLabel={
                    listenerOnMobile
                      ? hasResumePosition
                        ? 'Resume listening'
                        : MOBILE_LISTENER_LABEL
                      : hasResumePosition
                        ? 'Resume playback'
                        : 'Play'
                  }
                  accessibilityHint={hasResumePosition ? 'Hold to start from the beginning' : undefined}
                >
                  <Text style={styles.playButtonIcon}>▶</Text>
                  <Text style={styles.playButtonText}>
                    {hasResumePosition
                      ? 'Resume'
                      : listenerOnMobile
                        ? MOBILE_LISTENER_LABEL
                        : 'Play'}
                  </Text>
                </TouchableOpacity>
                {hasResumePosition && (
                  <Text style={styles.startOverHint}>
                    Hold to start from the beginning
                  </Text>
                )}
              </>
            )}

            {/* E7: Cast — server-mediated; needs the signed stream URL + id.
                S-mobile-once-08 gated audiobook here as part of the
                un-readership class; S-monce-028 split that class, and the cast
                leg rides the class it now belongs to: an audiobook is a
                stream-bearing audio leaf, which is what every cast backend in
                CastManager speaks (Chromecast/Roku media_url, AirPlay
                audio_url, DLNA object.item.audioItem.audioBook server-side).
                The E-BOOK half stays gated. */}
            {!unsupportedOnMobile && isPlayableType(item.type) && item.stream_url ? (
              <CastButton
                mediaItemId={item.id}
                streamUrl={item.stream_url}
                title={item.name}
                thumbnail={item.poster_url}
                durationSecs={item.duration}
              />
            ) : null}

            {/* E4: Download action — playable leaf types only.
                This was `!isSeries`, a NEGATION, despite the comment claiming an
                allowlist: season/album/artist/photo/book all got a Download
                button that dead-ended in DownloadService.
                S-mobile-once-08 gated audiobook here for the same reason it
                gated the class wholesale ("no mobile reader to open a
                downloaded file in"); S-monce-028 removed that reason — the file
                now opens in the listener itself, since a completed download
                plays through the SAME PlayerScreen path (S-ui-18's local-path
                resolve) that streams it online, exactly like a downloaded
                track. E-books keep the refusal: there is still nothing on
                mobile to open a downloaded EPUB/PDF in. */}
            {!unsupportedOnMobile && isDownloadableType(item.type) && (
              <TouchableOpacity
                style={[
                  styles.playButton,
                  downloadTask?.status === 'completed' && styles.downloadButtonDone,
                  downloadTask?.status === 'failed' && styles.downloadButtonFailed,
                ]}
                onPress={handleDownloadPress}
                accessibilityLabel="Download"
              >
                <Text style={styles.playButtonIcon}>
                  {downloadTask?.status === 'completed' ? '🗑' : '↓'}
                </Text>
                <Text style={styles.playButtonText}>{downloadButtonLabel()}</Text>
              </TouchableOpacity>
            )}

            {/* MW-117 (review mobile__gameux #2): watch-party entry on the
                detail page. Same auth gate as the favorite row (user_data is
                null for guests) and the same playable-type gate as Cast —
                SyncPlay is meaningless for photos/books. S-mobile-once-08:
                audiobook passed that gate through the allowlist; it joined the
                unsupported-class refusal there. S-monce-028 releases it back:
                the estate's SyncPlay is position-based and media-type agnostic
                server-side (no type gate anywhere under Session/SyncPlay), and
                a track — the sibling this class now rides — has always been
                offered a party here. Group-listening to an audiobook is the
                same rails as group-listening to an album track. E-books keep
                the refusal. */}
            {userDataPresent && !unsupportedOnMobile && isPlayableType(item.type) && (
              <TouchableOpacity
                style={styles.playButton}
                onPress={() => setShowWatchParty(true)}
                accessibilityLabel="Watch with friends"
              >
                <Text style={styles.playButtonIcon}>👥</Text>
                <Text style={styles.playButtonText}>Watch with friends</Text>
              </TouchableOpacity>
            )}

            {/* S-mobile-once-11 (finding phlix-mobile-once-011): collections
                could be created and emptied but never filled — no add path
                existed. Same auth gate as the favorite row: guests have no
                collections to add into. */}
            {userDataPresent && (
              <TouchableOpacity
                style={styles.playButton}
                onPress={() => setCollectionBatch([itemId])}
                accessibilityLabel="Add to Collection"
                accessibilityHint="Adds this item to one or more of your collections"
              >
                <Text style={styles.playButtonIcon}>🗂️</Text>
                <Text style={styles.playButtonText}>Add to Collection</Text>
              </TouchableOpacity>
            )}
            {userDataPresent && isSeries && episodes.length > 0 && (
              <TouchableOpacity
                style={styles.playButton}
                onPress={() =>
                  setCollectionBatch(
                    visibleEpisodes(episodes, episodeLimit).map((episode) => episode.id)
                  )
                }
                accessibilityLabel="Add shown episodes to Collection"
                accessibilityHint="Adds the episodes shown on screen to one or more of your collections"
              >
                <Text style={styles.playButtonIcon}>🗂️</Text>
                <Text style={styles.playButtonText}>Add Shown Episodes</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Overview */}
        {item.overview && (
          <View style={styles.section}>
            <Text style={styles.overview}>{item.overview}</Text>
          </View>
        )}

        {/* M-MOBILE-48: the second rating UI removed. The authenticated
            inline row above (favorite ♥ + 1–10 stars, optimistic with
            revert) and this UserRatingPicker wrote the SAME endpoint from
            the same screen — two sources of truth a patch apart. The
            inline row stays (it sits with its favorite twin and shows the
            numeric rating); the picker section is gone, and so is the
            now-zero-call-site component file. */}

        {/* Genres */}
        {item.genres && item.genres.length > 0 && (
          <View style={styles.genres}>
            {item.genres.map((genre) => (
              <View key={genre} style={styles.genreTag}>
                <Text style={styles.genreText}>{genre}</Text>
              </View>
            ))}
          </View>
        )}

        {/* S-mobile-once-36 priority 3: trailers (server GET
            /media/{id}/trailers). S-monce-023 (finding mobile-once-024):
            the cards are press doors now — a press hands the url to
            Linking.openURL (system browser, the AboutScreen door). The
            door arms ONLY on an http(s) url: the server's local rows
            carry a file:// disk path (TrailerResolver), which no device
            can open and which the client.ts foreign-scheme law keeps
            away from OS openers — those rows stay informational. */}
        {trailers.length > 0 && (
          <View style={styles.chaptersSection}>
            <Text style={styles.sectionLabel} accessibilityRole="header">
              Trailers
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {trailers.map((trailer) => {
                const meta = [trailer.source, trailer.quality]
                  .filter((part): part is string => Boolean(part))
                  .join(' · ');
                const title = trailer.title || 'Trailer';
                // r1 major cure: `url` is populated for local rows too
                // (`file://` server path), so non-empty is NOT the door
                // test — only an http(s) scheme is.
                const rawTrailerUrl = trailer.url ?? '';
                const trailerUrl = /^https?:\/\//i.test(rawTrailerUrl)
                  ? rawTrailerUrl
                  : '';
                const cardBody = (
                  <>
                    <Text style={styles.trailerTitle} numberOfLines={2}>
                      {title}
                    </Text>
                    {meta !== '' && (
                      <Text style={styles.trailerMeta} numberOfLines={1}>
                        {meta}
                      </Text>
                    )}
                  </>
                );
                if (trailerUrl === '') {
                  return (
                    <View key={trailer.id} style={styles.trailerCard}>
                      {cardBody}
                    </View>
                  );
                }
                return (
                  <TouchableOpacity
                    key={trailer.id}
                    style={styles.trailerCard}
                    onPress={() => openTrailerUrl(trailerUrl)}
                    accessibilityRole="link"
                    accessibilityLabel={`Play trailer ${title}`}
                    accessibilityHint="Opens the trailer in the system browser"
                  >
                    {cardBody}
                    <Text style={styles.trailerPlay}>▶ Watch Trailer</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* S-mobile-once-36 priority 3: similar titles (server GET
            /media/{id}/similar). `posterUrl` camelCase is the wire truth
            here, not the snake_case MediaItem spelling. A card press opens
            that title's detail — the ids are real media ids. */}
        {similar.length > 0 && (
          <View style={styles.chaptersSection}>
            <Text style={styles.sectionLabel} accessibilityRole="header">
              Similar Titles
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {similar.map((row) => {
                const posterUri = firstUsableUri(row.posterUrl);
                return (
                  <TouchableOpacity
                    key={row.id}
                    style={styles.similarCard}
                    onPress={() =>
                      navigation.navigate('MediaDetail', { itemId: row.id })
                    }
                    accessibilityRole="link"
                    accessibilityLabel={`Open similar title ${row.title}`}
                  >
                    {posterUri !== undefined ? (
                      <Image
                        source={{ uri: posterUri }}
                        resizeMethod="resize"
                        style={styles.similarImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <LocalPlaceholder style={styles.similarImage} />
                    )}
                    <Text style={styles.similarTitle} numberOfLines={1}>
                      {row.title}
                    </Text>
                    {row.year != null && (
                      <Text style={styles.similarMeta}>{row.year}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* P2-S5: Chapter markers - shown for playable items with chapters.
            S-monce-028: these are the LISTENER's progress markers — an
            audiobook's chapter rail is what makes resume-by-chapter possible on
            the audio path, and a press seeks the player to that offset (the
            same door PlayerScreen's SeekBar ticks ride). The e-book half of the
            old class is gated too: the server's EPUB spine does surface a
            `chapters` rail on playback-info, and every row here is a press door
            into PlayerScreen — which for a text-only item with no stream is
            precisely the dead end the class notice exists to avoid. */}
        {chapters.length > 0 && !isSeries && !unsupportedOnMobile && (
          <View style={styles.chaptersSection}>
            <Text style={styles.sectionLabel} accessibilityRole="header">
              Chapters
            </Text>
            {chapters.map((chapter, index) => {
              const totalSeconds = Math.floor(chapter.start_seconds);
              const h = Math.floor(totalSeconds / 3600);
              const m = Math.floor((totalSeconds % 3600) / 60);
              const s = totalSeconds % 60;
              const timeStr = h > 0
                ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
                : `${m}:${s.toString().padStart(2, '0')}`;
              return (
                <TouchableOpacity
                  key={index}
                  style={styles.chapterItem}
                  onPress={() => handleChapterPress(chapter)}
                  accessibilityLabel={`Chapter ${index + 1}: ${chapter.title || 'Untitled'} at ${timeStr}`}
                >
                  <Text style={styles.chapterTime}>{timeStr}</Text>
                  <Text style={styles.chapterTitle} numberOfLines={1}>
                    {chapter.title || `Chapter ${index + 1}`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Series Sections */}
        {isSeries && seasons.length > 0 && (
          <>
            <View style={styles.seasonSelector}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {seasons.map((season) => (
                  <TouchableOpacity
                    key={season.id}
                    style={[
                      styles.seasonTab,
                      selectedSeason?.id === season.id && styles.seasonTabActive,
                    ]}
                    onPress={() => setSelectedSeason(season)}
                    // M-MOBILE-46: season tabs sit in a horizontal row —
                    // vertical-only slop, per the neighbour-bleed law.
                    hitSlop={{ top: 8, bottom: 8 }}
                  >
                    <Text
                      style={[
                        styles.seasonTabText,
                        selectedSeason?.id === season.id && styles.seasonTabTextActive,
                      ]}
                    >
                      {season.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            <View style={styles.episodesList}>
              {/* S-monce-025 (finding mobile-once-026): the season batch door.
                  Sits with the episode list it feeds — every episode of the
                  selected season, not just the shown window. */}
              {episodes.length > 0 && (
                <TouchableOpacity
                  style={styles.playButton}
                  testID="seasonDownloadAll"
                  onPress={handleDownloadAllSeason}
                  accessibilityLabel="Download all episodes"
                  accessibilityHint="Adds every episode of this season to the download queue"
                >
                  <Text style={styles.playButtonIcon}>↓</Text>
                  <Text style={styles.playButtonText}>Download all</Text>
                </TouchableOpacity>
              )}
              {visibleEpisodes(episodes, episodeLimit).map((episode) => (
                <EpisodeRow key={episode.id} episode={episode} onPress={handleEpisodePress} />
              ))}
              {episodes.length > episodeLimit && (
                <TouchableOpacity
                  testID="episodesShowMore"
                  accessibilityRole="button"
                  onPress={() => setEpisodeWindow((w) => growEpisodeWindow(w, selectedSeason?.id ?? null))}
                >
                  <Text style={styles.episodeRuntime}>
                    {`Show more episodes (${remainingEpisodes(episodes.length, episodeLimit)} remaining)`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>

      {/* Back Button — M-MOBILE-16: sits BELOW the status bar via the repo's
          standard useSafeAreaInsets idiom (PhotoViewerScreen:255 precedent).
          The old `top: Platform.OS === 'ios' ? 50 : 20` hack buried the button
          under Android's 24-28px status bar and missed notched iOS devices. */}
      <TouchableOpacity
        style={[styles.backButton, { top: insets.top + 8 }]}
        onPress={() => navigation.goBack()}
        accessibilityLabel="Back"
      >
        <Text style={styles.backButtonText}>←</Text>
      </TouchableOpacity>

      {/* MW-117: the SAME SyncPlay modal the player mounts (browse/create/join/
          leave), opened from the detail-page entry row. */}
      <SyncPlayModal
        visible={showWatchParty}
        onClose={() => setShowWatchParty(false)}
        itemId={itemId}
      />

      {/* S-mobile-once-11: fills a collection from the detail page — single
          item or the shown episode batch, through the shared sheet. */}
      <AddToCollectionSheet
        visible={collectionBatch !== null}
        mediaItemIds={collectionBatch ?? []}
        onClose={() => setCollectionBatch(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  scrollView: {
    flex: 1,
  },
  backdropContainer: {
    height: 300,
    position: 'relative',
  },
  backdrop: {
    // M-MOBILE-39: '100%' of the full-bleed container instead of the old
    // module-scope SCREEN_WIDTH snapshot — re-lays out with the window.
    width: '100%',
    height: 300,
  },
  backdropGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 200,
  },
  infoContainer: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    marginTop: -100,
    position: 'relative',
    zIndex: 1,
  },
  infoContent: {
    flex: 1,
    marginLeft: 16,
    paddingTop: 80,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  year: {
    color: '#aaa',
    fontSize: 14,
  },
  dot: {
    color: '#aaa',
    marginHorizontal: 6,
  },
  rating: {
    color: '#aaa',
    fontSize: 14,
  },
  runtime: {
    color: '#aaa',
    fontSize: 14,
  },
  favoriteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
    flexWrap: 'wrap',
  },
  favoriteButton: {
    paddingVertical: 4,
    paddingRight: 12,
  },
  favoriteIcon: {
    fontSize: 26,
    color: '#888',
  },
  favoriteIconActive: {
    color: '#e0245e',
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  starButton: {
    paddingHorizontal: 2,
    paddingVertical: 4,
  },
  star: {
    fontSize: 22,
    color: '#555',
  },
  starActive: {
    color: '#ffc107',
  },
  // M-MOBILE-79: half = full glyph, dimmed — see the star row.
  starHalf: {
    opacity: 0.55,
  },
  ratingValue: {
    color: '#ffc107',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 8,
  },
  playButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    marginBottom: 10,
    backgroundColor: '#2d2d44',
  },
  playButtonPrimary: {
    backgroundColor: '#0066cc',
  },
  // S-mobile-once-08 (phlix-mobile-once-008): honest notice that REPLACES the
  // primary play button for the book/audiobook class. Same footprint as the
  // buttons it stands in for; deliberately inert (no press target).
  unsupportedNotice: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    marginBottom: 10,
    backgroundColor: '#242438',
    borderWidth: 1,
    borderColor: '#2d2d44',
  },
  unsupportedNoticeIcon: {
    fontSize: 20,
    marginBottom: 6,
  },
  unsupportedNoticeTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  unsupportedNoticeBody: {
    color: '#888',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  downloadButtonDone: {
    backgroundColor: '#1a3d1a',
  },
  downloadButtonFailed: {
    backgroundColor: '#5a1a1a',
  },
  playButtonIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  playButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 20,
  },
  overview: {
    color: '#ccc',
    fontSize: 14,
    lineHeight: 22,
  },
  // M-MOBILE-48: the 'start from the beginning' caption under Resume.
  startOverHint: {
    color: '#888',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  sectionLabel: {
    color: '#888',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  genres: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    marginTop: 15,
    gap: 8,
  },
  genreTag: {
    backgroundColor: '#2d2d44',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  genreText: {
    color: '#aaa',
    fontSize: 12,
  },
  seasonSelector: {
    marginTop: 30,
    paddingLeft: 20,
  },
  seasonTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginRight: 8,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  seasonTabActive: {
    backgroundColor: '#0066cc',
  },
  seasonTabText: {
    color: '#888',
    fontSize: 14,
  },
  seasonTabTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  episodesList: {
    paddingHorizontal: 20,
    marginTop: 15,
  },
  episodeCard: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  episodeNumber: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  episodeNumberText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  episodeInfo: {
    flex: 1,
  },
  episodeName: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  episodeRuntime: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
  },
  episodeOverview: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
    lineHeight: 18,
  },
  // P2-S5: chapter list styles
  chaptersSection: {
    paddingHorizontal: 20,
    marginTop: 20,
  },
  chapterItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  chapterTime: {
    color: '#888',
    fontSize: 13,
    width: 60,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  chapterTitle: {
    color: '#ccc',
    fontSize: 14,
    flex: 1,
  },
  bottomPadding: {
    height: 100,
  },
  // M-MOBILE-46 (review mobile__gameux): 44pt floor (was 40).
  // M-MOBILE-16: vertical placement comes from the inline insets style at the
  // use-site (was `top: Platform.OS === 'ios' ? 50 : 20`, an Android status-bar
  // collision).
  backButton: {
    position: 'absolute',
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButtonText: {
    color: '#fff',
    fontSize: 24,
  },
  // S-mobile-once-36 priority 1: watched mark button in the favorite row.
  // Dim glyph for unwatched, bright for watched (mirrors the star/heart idiom).
  watchedMarkButton: {
    paddingVertical: 4,
    paddingLeft: 12,
    justifyContent: 'center',
  },
  watchedMarkText: {
    fontSize: 20,
    color: '#555',
  },
  watchedMarkTextActive: {
    color: '#4caf50',
  },
  // S-mobile-once-36 priority 3: trailer info cards (horizontal rail).
  trailerCard: {
    width: 180,
    marginRight: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  trailerTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  trailerMeta: {
    color: '#888',
    fontSize: 12,
    marginTop: 6,
  },
  // S-monce-023: press affordance on url-carrying trailer cards.
  trailerPlay: {
    color: '#0066cc',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  // S-mobile-once-36 priority 3: similar-title cards (horizontal rail,
  // 2:3 poster aspect like the rest of the app's poster surfaces).
  similarCard: {
    width: 110,
    marginRight: 12,
  },
  similarImage: {
    width: 110,
    height: 165,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  similarTitle: {
    color: '#ccc',
    fontSize: 12,
    marginTop: 6,
  },
  similarMeta: {
    color: '#888',
    fontSize: 12, // CI-sweep-1208: M-MOBILE-45 floor (was 11)
    marginTop: 2,
  },
});

export default MediaDetailScreen;
