/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/HomeScreen.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  RefreshControl,
  useWindowDimensions,
  TouchableOpacity,
  Text,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { libraryManager } from '../api/LibraryManager';
import { userManager } from '../api/UserManager';
import { apiErrorMessage } from '../api/client'; // S-ui-03 (phlix-mobile-ui-003): single error door
import { notificationService } from '../services/NotificationService';
import { Library, MediaItem } from '../types/media';
import { ticksToSeconds } from '../utils/resumePositions';
import { useAppActiveInterval } from '../utils/useAppActiveInterval';
import { useFocusRefetch } from '../utils/useFocusRefetch';
import { useSequencedLoader } from '../utils/useSequencedLoader';
import { useAuthStore } from '../stores/useAuthStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { SafeContainer } from '../components/layout';
import { MediaList } from '../components/media/MediaList';
import { ContinueWatching } from '../components/media/ContinueWatching';
import { ErrorView } from '../components/ui/ErrorView';
import { EmptyState } from '../components/ui/EmptyState';
import { homeShowsEmptyState } from './homeEmptyState';
import {
  homeServerBlackout,
  HOME_SERVER_BLACKOUT_MESSAGE,
} from './homeFailurePolicy';
import { GridSkeleton } from '../components/ui/ContentSkeleton';
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../utils/textScalePolicy';

// M-MOBILE-39 (review mobile__gameux m5): poster geometry used to be frozen
// at module scope from `Dimensions.get('window')` — foldables/tablets/
// landscape never re-laid out. It now follows `useWindowDimensions()` per
// render, the pattern the Photos screens already demonstrate.

type HomeNavigationProp = NativeStackNavigationProp<any>;

// S-mobile-once-56 (finding phlix-mobile-once-057): full push (FCM/APNs) is a
// DELIBERATE SKIP until the owner provisions the notification infra — see
// README "Push posture". The interim substitute is this poll: while Home is
// mounted and the app is active, re-read the Recently Added rail and let
// NotificationService announce rows above its high-water mark locally. 60 s
// is deliberately coarse — the rail itself refreshes on mount/focus/pull —
// this only has to catch arrivals made while the screen sits open, and
// useAppActiveInterval never ticks a backgrounded app.
// S-mui-018 (phlix-mobile-ui-020): the cadence is a named EXPORT handed to the
// seam, not a private literal — HomeScreen cannot be rendered in this repo's
// harness, so recentlyAddedPollPins.test.ts reads the export as the seam a
// future fake-timer test imports instead of mirroring 60_000.
export const RECENTLY_ADDED_POLL_MS = 60_000;

const HomeScreen: React.FC = () => {
  const navigation = useNavigation<HomeNavigationProp>();
  const { width: screenWidth } = useWindowDimensions();
  const posterWidth = (screenWidth - 60) / 3;
  const posterHeight = posterWidth * 1.5;
  const user = useAuthStore((state) => state.user);

  const [recentlyAdded, setRecentlyAdded] = useState<MediaItem[]>([]);
  const [continueWatching, setContinueWatching] = useState<MediaItem[]>([]);
  // S-mobile-once-36 (priority 2): the two home tails the server had always
  // served but mobile never called. Partial-failure rails — a failing
  // next-up/most-watched request yields [] and simply hides the section;
  // they do NOT feed the blackout predicate (its three-key shape is law).
  const [nextUp, setNextUp] = useState<MediaItem[]>([]);
  const [mostWatched, setMostWatched] = useState<MediaItem[]>([]);
  // S-mui-027 (finding mobile-ui-035): the libraries rail is typed
  // `Library[]` (from types/media) instead of `any[]`, so tsc polices the
  // rail mapping (`lib.id`/`lib.name` below, the HomeLibraryLike door in
  // homeEmptyState.ts) — zero `any` left in this screen's state declarations.
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [libraryItems, setLibraryItems] = useState<Record<string, MediaItem[]>>({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // S-ui-20 (phlix-mobile-ui-025): the generation-ref guard, shared with
  // LibraryScreen's pager (MOB-7) and SyncPlayModal's room list (MW-023).
  const homeDataLoader = useSequencedLoader();

  useEffect(() => {
    loadHomeData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadHomeData = async () => {
    // S-ui-20: every invocation opens a new generation — Home refetches from
    // three doors (mount, focus refetch, pull-to-refresh) and the slowest
    // response used to win.
    const generation = homeDataLoader.nextGeneration();
    try {
      setError(null);
      // M-MOBILE-02 (review mobile__casualgamer #2): each rail's catch no
      // longer silently swallows — it RECORDS the failure so the blackout
      // law can fire. A fully unreachable server must surface the
      // connection-error view (with retry), not a cheerful empty
      // shelf-world; partial failure stays graceful by design.
      let recentFailed = false;
      let continueFailed = false;
      let librariesFailed = false;
      const [recent, continueList, nextList, watchedList, libs] = await Promise.all([
        libraryManager.getRecentlyAdded(20).catch(() => {
          recentFailed = true;
          return [];
        }),
        user
          ? userManager.getContinueWatching().catch(() => {
              continueFailed = true;
              return [];
            })
          : Promise.resolve([]),
        // S-mobile-once-36 (priority 2): the two rails join the fan-out on the
        // same signed-in gate as continue-watching (both endpoints are
        // AuthMiddleware server-side). Their failure stays graceful by design
        // and is deliberately NOT fed to the blackout policy: the M-MOBILE-02
        // law below is a sealed three-key shape (homeFailurePolicy.ts), and a
        // home that reached both original rails but not these additive
        // discovery rails has a healthy server — the section just renders
        // nothing.
        user
          ? userManager.getNextUp().catch(() => {
              return [];
            })
          : Promise.resolve([]),
        user
          ? userManager.getMostWatched().catch(() => {
              return [];
            })
          : Promise.resolve([]),
        libraryManager.getLibraries().catch(() => {
          librariesFailed = true;
          return [];
        }),
      ]);

      if (!homeDataLoader.isCurrent(generation)) {
        return; // A newer load owns the rails now; this response is discarded.
      }

      if (
        homeServerBlackout(
          {
            recentlyAdded: recentFailed,
            continueWatching: continueFailed,
            libraries: librariesFailed,
          },
          Boolean(user)
        )
      ) {
        setError(HOME_SERVER_BLACKOUT_MESSAGE);
        return; // `finally` still clears the spinner; ErrorView carries retry.
      }

      setRecentlyAdded(recent);
      setContinueWatching(continueList);
      setNextUp(nextList);
      setMostWatched(watchedList);
      setLibraries(libs);

      // Load items for each library (first page)
      const itemsPromises = libs.slice(0, 3).map(async (lib) => {
        try {
          const items = await libraryManager.getLibraryItems(lib.id, { limit: 10 });
          return { [lib.id]: items.items };
        } catch {
          return { [lib.id]: [] };
        }
      });

      const itemsResults = await Promise.all(itemsPromises);
      if (!homeDataLoader.isCurrent(generation)) {
        return; // Library pages landed after a newer load began.
      }
      const itemsMap = itemsResults.reduce((acc, curr) => ({ ...acc, ...curr }), {});
      setLibraryItems(itemsMap);
    } catch (err) {
      if (!homeDataLoader.isCurrent(generation)) {
        return; // A superseded failure must not surface over the newer load.
      }
      setError(apiErrorMessage(err, 'Failed to load home data.'));
    } finally {
      // A superseded request must not clear the spinner a newer one owns.
      if (homeDataLoader.isCurrent(generation)) {
        setIsLoading(false);
      }
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadHomeData();
    setIsRefreshing(false);
  };

  // M-MOBILE-17 (gameux M-F): a show started on the TV changes this screen's
  // rails; refetch on re-focus (gate skips mount-focus and fresh data, so
  // tab-hopping cannot stampede the server). Pull-to-refresh stays manual.
  useFocusRefetch(loadHomeData);

  // S-mobile-once-56: the interim push substitute. The poll gate is the same
  // **Notifications** switch every other notification honours — flipping it
  // OFF disarms the interval AND resets the service's high-water mark (the
  // effect below). That reset is what makes re-enabling RE-BASELINE silently:
  // the first observation after re-enable hits the service's unestablished
  // arm and treats the OFF-period backlog as history, so no summary burst
  // fires (r1 review MAJOR cure — a frozen watermark would have announced it).
  // The OS permission itself is asked by the Settings
  // toggle, never from this background path (M-MOBILE-72 discipline).
  const enableNotifications = useSettingsStore(
    (state) => state.enableNotifications
  );

  useEffect(() => {
    if (!enableNotifications) {
      // Disable edge: drop the watermark so the next first observation after
      // re-enabling re-baselines silently instead of announcing everything
      // that landed while notifications were off. Runs harmlessly on mount
      // with the switch off (nothing to reset; the poll never ticks).
      notificationService.resetNewArrivalsBaseline();
    }
  }, [enableNotifications]);

  const pollRecentlyAdded = useCallback(async () => {
    // currentGeneration (not nextGeneration): the tick must not SUPERSEDE a
    // full load in flight — it only skips its own paint if a newer full load
    // started after it read.
    const generation = homeDataLoader.currentGeneration();
    try {
      const recent = await libraryManager.getRecentlyAdded(20);
      // Announce first: the watermark moves whether or not this tick still
      // owns the paint (a superseded tick announced its arrivals too).
      notificationService.notifyRecentlyAdded(recent);
      if (!homeDataLoader.isCurrent(generation)) {
        return; // A full load owns the rails now.
      }
      setRecentlyAdded(recent);
    } catch {
      // Silent by law: a failed tick announces nothing, and the home
      // blackout policy (homeFailurePolicy) stays the ONLY door that
      // surfaces connection errors — a background poll must never flip an
      // open screen to ErrorView.
    }
  }, [homeDataLoader]);

  useAppActiveInterval(
    () => {
      // eslint-disable-next-line no-void -- fire-and-forget; pollRecentlyAdded owns its errors
      void pollRecentlyAdded();
    },
    RECENTLY_ADDED_POLL_MS,
    enableNotifications
  );

  // M-MOBILE-69 (review mobile__crossfe Major 15): stable handlers — the rails
  // below feed memoized cards, whose bail-out dies with per-render arrows.
  const handleMediaPress = useCallback(
    (item: MediaItem) => {
      navigation.navigate('MediaDetail', { itemId: item.id });
    },
    [navigation]
  );

  // MOB-1: serves BOTH the card press and the ▶ button on the rail, so every
  // Continue Watching entry point resumes instead of restarting from 0.
  const handleContinueWatchingPress = useCallback(
    (item: MediaItem) => {
      // C17: `position_ticks` (100ns) is the ONLY resume field the server's
      // continue-watching rail emits — the
      // `user_data.resume_position_ticks` fallback this used to carry is a
      // phantom the wire never sends.
      navigation.navigate('Player', {
        itemId: item.id,
        startPosition: ticksToSeconds(item.position_ticks ?? 0),
      });
    },
    [navigation]
  );

  // S-mobile-once-15 (finding phlix-mobile-once-028): the 'Recommendations'
  // route was registered (RootNavigator + linking) but had ZERO navigate()
  // callers — "For You" was unreachable inside the app. This row is the
  // entry point. It follows the same signed-in gate as the Continue Watching
  // rail (the endpoint is a /me/ route) and is a whole-target link per the
  // ui-35 press-target law — the row itself presses, nothing hides a small
  // child target inside it.
  const handleForYouPress = useCallback(() => {
    navigation.navigate('Recommendations');
  }, [navigation]);

  if (isLoading) {
    // M-MOBILE-43 (review mobile__gameux m9): layout-shaped skeleton on the
    // cold load instead of a lone spinner in the void.
    return <GridSkeleton rows={3} />;
  }

  if (error) {
    return <ErrorView message={error} onRetry={loadHomeData} />;
  }

  return (
    <SafeContainer>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Hello, {user?.display_name || 'User'}</Text>
          <Text style={styles.subtitle}>What would you like to watch?</Text>
        </View>
        <TouchableOpacity
          style={styles.profilesButton}
          onPress={() => navigation.navigate('Profiles')}
          accessibilityLabel="Switch profile"
          accessibilityRole="button"
        >
          <Text style={styles.profilesButtonText} maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}>👤</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#fff"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Continue Watching */}
        {continueWatching.length > 0 && (
          <ContinueWatching
            items={continueWatching}
            onItemPress={handleContinueWatchingPress}
            onItemPlay={handleContinueWatchingPress}
          />
        )}

        {/* S-mobile-once-36 (priority 2): Next Up — the server's per-series
            upcoming-episode rail, wire-shaped like continue-watching
            (position_ticks reset to 0). Pressing uses the same resume door as
            Continue Watching, so behavior stays uniform across the rails. */}
        {nextUp.length > 0 && (
          <MediaList
            title="Next Up"
            items={nextUp}
            onItemPress={handleContinueWatchingPress}
            cardWidth={posterWidth}
            cardHeight={posterHeight}
          />
        )}

        {/* S-mobile-once-15 (finding phlix-mobile-once-028): "For You" entry.
            Mounted on the signed-in gate (the rail it opens calls a /me/
            endpoint); the chevron is decorative, so the announcement is the
            row's label alone (M-MOBILE-68 idiom). */}
        {user && (
          <TouchableOpacity
            style={styles.forYouRow}
            onPress={handleForYouPress}
            accessibilityRole="link"
            accessibilityLabel="For You recommendations"
            accessibilityHint="Opens your personalized watch suggestions"
          >
            <Text style={styles.forYouTitle}>For You</Text>
            <Text style={styles.forYouChevron} accessible={false}>
              →
            </Text>
          </TouchableOpacity>
        )}

        {/* Recently Added */}
        {recentlyAdded.length > 0 && (
          <MediaList
            title="Recently Added"
            items={recentlyAdded}
            onItemPress={handleMediaPress}
            cardWidth={posterWidth}
            cardHeight={posterHeight}
          />
        )}

        {/* S-mobile-once-36 (priority 2): Most Watched — global trending by
            play_count on the server. Browsable rows like Recently Added, so
            they open detail (not the resume door). */}
        {mostWatched.length > 0 && (
          <MediaList
            title="Most Watched"
            items={mostWatched}
            onItemPress={handleMediaPress}
            cardWidth={posterWidth}
            cardHeight={posterHeight}
          />
        )}

        {/* Library Rows */}
        {libraries.slice(0, 3).map((library) => (
          <MediaList
            key={library.id}
            title={library.name}
            items={libraryItems[library.id] || []}
            onItemPress={handleMediaPress}
            cardWidth={posterWidth}
            cardHeight={posterHeight}
          />
        ))}

        {/* M-MOBILE-37 (review mobile__gameux): the day-one void gets
            guidance. The rails above render nothing when empty (that is the
            law of each section), so a fresh profile used to see ONLY the
            greeting. The predicate mirrors this render window (slice(0, 3))
            — pair law, see src/screens/homeEmptyState.ts. */}
        {homeShowsEmptyState(continueWatching, recentlyAdded, libraries, libraryItems) && (
          <EmptyState
            icon="🎬"
            title="Nothing here yet"
            message="When your server has media, your library and Continue Watching rows appear here."
            actionLabel="Browse library"
            onAction={() => navigation.navigate('Library')}
          />
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 15,
  },
  greeting: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
  },
  subtitle: {
    fontSize: 14,
    color: '#888',
    marginTop: 4,
  },
  // M-MOBILE-38 (review mobile__gameux): 40pt sat below the platform's 44pt
  // touch minimum.
  profilesButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#2d2d44',
    justifyContent: 'center',
    alignItems: 'center',
  },
  profilesButtonText: {
    fontSize: 20,
  },
  // S-mobile-once-15: whole-row press target (>= 44pt tall with the padding,
  // per the M-MOBILE-38 touch-minimum law); colors echo the rail-header /
  // link-ink pair MediaList ships.
  forYouRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 24,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: '#2d2d44',
  },
  forYouTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  forYouChevron: {
    color: '#0066cc',
    fontSize: 18,
    fontWeight: '700',
  },
  scrollView: {
    flex: 1,
  },
  bottomPadding: {
    height: 100,
  },
});

export default HomeScreen;
