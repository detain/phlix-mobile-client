/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/RootNavigator.tsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View, Text, StyleSheet, Alert, BackHandler, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuthStore } from '../stores/useAuthStore';
// phlix-mobile-ui-038 (review mobile__ui PERF R-003): the 8 eager barrel
// imports this file used to carry (`import { HomeScreen, ... } from
// '../screens'`) contradicted the MOB-17 lazy law below — the barrel re-
// exports every screen module, so pulling it in eagerly dragged all
// non-Launch screens into the boot graph. Every screen route now resolves
// through an inline-require getComponent factory; do NOT re-add barrel
// imports here.
import { LoadingSpinner } from '../components/ui';
import { RootStackParamList, TabParamList, HomeStackParamList, LibraryStackParamList } from '../types/navigation';
// M-MOBILE-67 (review mobile__gameux Major 9): the container no longer takes
// the bare PHLIX_LINKING — deepLinkGate wraps the SAME prefixes/config with a
// park-and-replay gate so a link that arrives signed-out survives sign-in.
import {
  createGatedLinking,
  DEEP_LINK_NOTICE_MS,
  DEEP_LINK_NOTICE_TEXT,
  RN_DEEP_LINK_SOURCE,
  replayDeepLinkUrl,
  takePendingDeepLink,
  clearPendingDeepLink,
} from './deepLinkGate';

/** Drain the park slot against this module's container. 'replayed' = the
 *  reset landed; 'empty' = nothing was parked (silence is honest — there
 *  was no link to speak of); 'failed' = a URL WAS drained and could not be
 *  replayed (ref not ready, or an unmapped/foreign path). S-mui-032
 *  (finding mobile-ui-042): the drop law is unchanged — an unmapped path
 *  still resolves to nothing, never a phantom route — but it no longer
 *  dies mute: the caller raises the one-time notice on 'failed'. */
function replayPendingDeepLink(): 'replayed' | 'empty' | 'failed' {
  const url = takePendingDeepLink();
  if (url === null) {
    return 'empty';
  }
  if (!navigationRef.isReady()) {
    return 'failed';
  }
  return replayDeepLinkUrl(url, (action) => navigationRef.dispatch(action))
    ? 'replayed'
    : 'failed';
}
import { CastSessionPill } from '../components/cast';
import { InsecureConnectionBanner } from '../components/ui/InsecureConnectionBanner';
import { createExitGuardHandler, EXIT_CONFIRM } from '../utils/exitGuard';
import { fireHaptic } from '../utils/haptics';
import { TEXT_MAX_FONT_SIZE_MULTIPLIER } from '../utils/textScalePolicy';
// S-mui-019 (findings mobile-ui-021/022/025): the navigator chrome now reads
// the LIVE theme palette (memoized per theme) instead of the hand-copied
// sheet/accent gray literals; the module-level pill/notice styles consume the
// static tokens (the MW-123 ratchet roster covers this file — no raw hex
// literal may return).
import { colors } from '../theme/tokens';
import { useThemePalette } from '../theme/useTheme';
import type { MobilePalette } from '../theme/serverTheme';
// phlix-mobile-ui-060: the root offline pill consumes the SAME NetInfo seam
// the download gate (DownloadService) trusts — one classifier, one listener
// contract. See the component's docblock below.
import { onNetworkChange } from '../utils/networkState';

// MOB-17 (widened by phlix-mobile-ui-038): EVERY screen route — root stack
// and the nested stacks/tabs alike, Login included — resolves lazily through
// react-navigation's `getComponent` with INLINE require factories, so Metro
// (inlineRequires) defers each screen module until first navigation. Only the
// locally-defined navigators (Main/TabNavigator, the stack shells) stay as
// plain component props. Do not hoist these requires or re-add barrel
// imports.
const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const LibraryStack = createNativeStackNavigator<LibraryStackParamList>();

// S298 — navigation ref for the hub-relay pending-command router. The consumer
// (src/syncplay/HubRelayConsumer.ts) runs OUTSIDE the navigator tree (booted
// from App.tsx), so it cannot use `useNavigation`; this ref is the seam that
// lets a delivered `pending_command` navigate the player to the media id.
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

// Tab Bar Icon Component
//
// M29 (deferred lane): the tab icons were raw EMOJI rendered as Text —
// OS-dependent glyphs that cannot be tinted by focus state and break down
// where color fonts are disabled. @react-native-vector-icons/material-icons
// (the maintained successor of the deprecated react-native-vector-icons)
// ships real vector glyphs; the family gradle plugin copies the TTF into
// Android assets automatically, iOS delivers it via the pod's font resource
// plus the Info.plist UIAppFonts entry. The '/static' subpath is deliberate:
// the package default export's dynamic variant picker reaches for
// expo-modules-core, which this bare-RN app does not have.
import MaterialIcons from '@react-native-vector-icons/material-icons/static';

const TAB_ICONS = {
  Home: 'home',
  Library: 'library-books',
  Search: 'search',
  Downloads: 'file-download',
  Settings: 'settings',
} as const;

/**
 * S-mui-019 (findings mobile-ui-021/022/025): the one derivation every
 * navigator chrome reads — header ground/ink and tabBar ground/border/tints
 * all come from the palette's slots, so a theme change repaints the chrome
 * (each navigator memoizes this per palette). The retired #0066cc active tint
 * lives on as the accent's TEXT role (palette.accentText, the package's
 * --accent-text): 8.36 on this app's sheet, 9.07 on Nocturne's, 6.28 on
 * Daylight's — where the FILL amber would measure 2.01 as ink (r1 verdict
 * major: --accent and --accent-text are separate package roles precisely
 * because the light ground cannot carry the fill as text).
 * Exported PURE (no hooks) so the gate test can drive it with both built-in
 * palettes without a renderer.
 */
export function navigatorChrome(palette: MobilePalette) {
  return {
    header: {
      headerStyle: { backgroundColor: palette.sheetBackground },
      headerTintColor: palette.textPrimary,
    },
    tabBar: {
      tabBarStyle: {
        backgroundColor: palette.sheetBackground,
        borderTopColor: palette.cardSurface,
      },
      tabBarActiveTintColor: palette.accentText,
      tabBarInactiveTintColor: palette.textSecondary,
    },
  };
}

const TabIcon = ({
  name,
  focused,
  palette,
}: {
  name: string;
  focused: boolean;
  palette: MobilePalette;
}) => {
  const glyph = TAB_ICONS[name as keyof typeof TAB_ICONS] ?? 'help-outline';
  // S-mui-019 r1 (verdict minor): the focused pill's WASH follows the theme
  // too. The retired CON-23 blue composite sat in styles.tabIconFocused
  // through r0 — legal as an rgba() literal under the MW-123 scope note, but
  // still the convicted brand under an amber glyph. The package's own
  // --accent-soft role rides palette.accentSoft; hoisted out of the JSX so
  // the repo's lint budget gains no new no-inline-styles warning. (The
  // retired composite is deliberately not quoted here — the r1 census leg in
  // navigatorChrome.contract.test.ts convicts it anywhere in this file,
  // prose included.)
  const iconStyle = focused
    ? [styles.tabIcon, styles.tabIconFocused, { backgroundColor: palette.accentSoft }]
    : styles.tabIcon;
  return (
    <View style={iconStyle}>
      <MaterialIcons
        name={glyph}
        size={20}
        color={focused ? palette.accentText : palette.textSecondary}
        maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
      />
    </View>
  );
};

// Home Stack
const HomeStackNavigator = () => {
  const palette = useThemePalette();
  const chrome = useMemo(() => navigatorChrome(palette), [palette]);
  return (
  <HomeStack.Navigator
    id={undefined}
    screenOptions={{
      ...chrome.header,
      headerTitleStyle: { fontWeight: '600' },
    }}
  >
    <HomeStack.Screen
      name="HomeMain"
      getComponent={() => require('../screens/HomeScreen').default}
      options={{ headerShown: false }}
    />
    <HomeStack.Screen
      name="Recommendations"
      getComponent={() => require('../screens/RecommendationsScreen').default}
      options={{ title: 'For You' }}
    />
    <HomeStack.Screen
      name="MediaDetail"
      getComponent={() => require('../screens/MediaDetailScreen').default}
      options={{ headerShown: false }}
    />
  </HomeStack.Navigator>
  );
};

// Library Stack
const LibraryStackNavigator = () => {
  const palette = useThemePalette();
  const chrome = useMemo(() => navigatorChrome(palette), [palette]);
  return (
  <LibraryStack.Navigator
    id={undefined}
    screenOptions={chrome.header}
  >
    {/* S-ui-40 (phlix-mobile-ui-064): header now matches the tab label
        'Library' — one concept, one name across the chrome. */}
    <LibraryStack.Screen
      name="LibraryMain"
      getComponent={() => require('../screens/LibraryScreen').default}
      options={{ title: 'Library' }}
    />
    <LibraryStack.Screen
      name="MediaDetail"
      getComponent={() => require('../screens/MediaDetailScreen').default}
      options={{ headerShown: false }}
    />
  </LibraryStack.Navigator>
  );
};

// Tab Navigator
// M-MOBILE-36 (review mobile__gameux): the fixed 60/8 box ignored the device
// bottom inset, so on gesture-home phones the home indicator sat ON the tab
// labels and clipped the lowest points of the targets. The bar now GROWS by
// the inset (paddingBottom carries it; height follows) instead of fighting it.
const TabNavigator = () => {
  const insets = useSafeAreaInsets();
  const palette = useThemePalette();
  const chrome = useMemo(() => navigatorChrome(palette), [palette]);
  return (
  <Tab.Navigator
    id={undefined}
    screenOptions={({ route }) => ({
      headerShown: false,
      ...chrome.tabBar,
      // M-MOBILE-36 geometry law: the bar GROWS by the bottom inset — the
      // chrome object carries only the palette colors, the box rides here.
      tabBarStyle: {
        ...chrome.tabBar.tabBarStyle,
        height: 60 + Math.max(0, insets.bottom - 8),
        paddingBottom: Math.max(8, insets.bottom),
        paddingTop: 8,
      },
      // eslint-disable-next-line react/no-unstable-nested-components
      tabBarIcon: ({ focused }) => (
        <TabIcon name={route.name} focused={focused} palette={palette} />
      ),
      // M-MOBILE-40 (review mobile__gameux m6): tab switches get the light
      // impact the platform convention expects (Android; see haptics.ts for
      // the iOS venue law).
      listeners: () => ({
        tabPress: () => fireHaptic('light'),
      }),
    })}
  >
    <Tab.Screen name="Home" component={HomeStackNavigator} />
    <Tab.Screen name="Library" component={LibraryStackNavigator} />
    <Tab.Screen
      name="Search"
      getComponent={() => require('../screens/SearchScreen').default}
      options={{ headerShown: false }}
    />
    <Tab.Screen
      name="Downloads"
      getComponent={() => require('../screens/DownloadsScreen').default}
      options={{ headerShown: false }}
    />
    <Tab.Screen
      name="Settings"
      getComponent={() => require('../screens/SettingsScreen').default}
      options={{ headerShown: false }}
    />
  </Tab.Navigator>
  );
};

// M-MOBILE-35 (review mobile__gameux m1): hardware back used to quit the app
// from any dead root (Login, first tab with an empty stack) with no signal.
// This guard is the LAST resort, not a hijacker: the pure handler declines
// whenever the navigator can still pop (pops keep working untouched), and
// only at a true root does it swallow the default exit and raise an explicit
// confirm. iOS registers nothing — there is no hardware back to guard.
const RootExitGuard: React.FC = () => {
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const handler = createExitGuardHandler({
      canGoBack: () => navigationRef.isReady() && navigationRef.canGoBack(),
      confirmExit: (onConfirm) => {
        fireHaptic('destructive');
        Alert.alert(EXIT_CONFIRM.title, EXIT_CONFIRM.message, [
          { text: EXIT_CONFIRM.cancel, style: 'cancel' },
          { text: EXIT_CONFIRM.confirm, onPress: onConfirm },
        ]);
      },
      exitApp: () => BackHandler.exitApp(),
    });
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      handler
    );
    return () => subscription.remove();
  }, []);
  return null;
};

// phlix-mobile-ui-060 (review mobile__ui WEB-ERR R-007): the app had no
// root-level connection surface at all — a dropped link was rediscovered
// per-screen, one failing fetch at a time, while src/utils/networkState.ts
// sat consumed only by the download gate and the player's data-plan notice.
// This is the finding's primary prescription: an OFFLINE PILL mounted once at
// the root (beside CastSessionPill / InsecureConnectionBanner, below), fed by
// the shared networkState seam. The finding's alternative (per-screen
// ErrorView adoption) is NOT this lane — the acute per-screen instance is
// ui-029/S-ui-23 territory; the pill makes the condition visible everywhere,
// including screens that never issue a request themselves.
//
// Verdict law, inherited from networkState's own docblock: FAIL-OPEN. Only an
// honest `isConnected === false` reading shows the pill. Null/undefined (a
// probe still in flight, the native module absent, a broken bridge) never
// nags — same discipline as isCellularConnection(): the surfacing optimizes
// for TRUTHFUL readings, not paranoia against its own API. `isInternetReachable
// === false` is deliberately NOT a trigger: captive-portal/enterprise probes
// flake that flag on working LANs, and a "no internet" claim the moment the
// radio itself says "connected" is exactly the theater this repo keeps
// deleting.
//
// Subscribe contract (useCellularConnection's documented law): NetInfo's
// listener delivers the CURRENT state synchronously on register, so no
// separate fetch() seed is needed — and onNetworkChange already degrades to a
// no-op unsubscriber when the register itself throws.
export const OFFLINE_PILL_TEXT = 'No internet connection';

/** CastSessionPill's own dynamic band (60 + max(0, insets.bottom - 8) + 14)
 *  is its BOTTOM; the pill's box (20pt padding + 14pt line + 2pt border) is
 *  ~44 tall. The offline pill rides one such band ABOVE the cast pill so the
 *  two persistent surfaces never fight — reachable because a LAN-held server
 *  cast keeps the cast pill alive while the WAN radio is off (airplane mode
 *  with Wi-Fi on). */
const OFFLINE_PILL_STACK_ABOVE_CAST = 44;

// S-mui-032 (finding mobile-ui-042): a parked link that fails to replay
// after sign-in used to die mute — the drain dropped it exactly as react-
// navigation drops an unmapped URL and the viewer landed on Home with no
// signal the tap had been swallowed. This is the cure: the replay-false arm
// speaks once through a NON-BLOCKING notice in refreshNotice vocabulary
// (LibraryScreen MOB-S6: a polite live-region sentence, no modal, no
// Retry). The copy and lifetime constants live in deepLinkGate beside the
// drop that produces them; RootNavigator owns the one-shot slot.
const DeepLinkNotice: React.FC<{ text: string | null }> = ({ text }) => {
  // Same band law as the surfaces it shares the bottom with (M-MOBILE-77):
  // it rides the tab band where the cast pill normally sits — the notice is
  // transient, so while it stands it outranks the persistent pills.
  const insets = useSafeAreaInsets();
  if (text === null) {
    return null;
  }
  return (
    <View
      testID="deep-link-notice"
      accessibilityRole="alert"
      style={[
        styles.deepLinkNotice,
        { bottom: 60 + Math.max(0, insets.bottom - 8) + 14 },
      ]}
    >
      <Text
        style={styles.deepLinkNoticeText}
        numberOfLines={1}
        accessibilityLiveRegion="polite"
        maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
      >
        {text}
      </Text>
    </View>
  );
};

const OfflineConnectionPill: React.FC = () => {
  // Same insets law as the surfaces it shares the band with (M-MOBILE-77).
  const insets = useSafeAreaInsets();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    return onNetworkChange((state) => {
      setOffline(state?.isConnected === false);
    });
  }, []);

  if (!offline) {
    return null;
  }
  return (
    <View
      testID="offline-connection-pill"
      // Status, not an action: nothing to tap, nothing to dismiss — it
      // appears on the honest offline reading and retires on the honest
      // recovery (the InsecureConnectionBanner persistence law).
      accessibilityRole="alert"
      accessibilityLabel={OFFLINE_PILL_TEXT}
      style={[
        styles.offlinePill,
        {
          bottom:
            60 + Math.max(0, insets.bottom - 8) + 14 + OFFLINE_PILL_STACK_ABOVE_CAST,
        },
      ]}
    >
      <Text
        style={styles.offlinePillIcon}
        maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
      >
        ⚠️
      </Text>
      <Text
        style={styles.offlinePillText}
        numberOfLines={1}
        maxFontSizeMultiplier={TEXT_MAX_FONT_SIZE_MULTIPLIER}
      >
        {OFFLINE_PILL_TEXT}
      </Text>
    </View>
  );
};

// Root Navigator
const RootNavigator = () => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isLoading = useAuthStore((state) => state.isLoading);
  // S-mui-019: the root-stack header chrome follows the live palette, one
  // memoized derivation shared by every registered screen.
  const palette = useThemePalette();
  const chrome = useMemo(() => navigatorChrome(palette), [palette]);
  // S-mui-032 (finding mobile-ui-042): one-shot slot for the replay-failure
  // notice. Null = nothing to say; the drain effect fills it ONLY on the
  // 'failed' arm, and the auto-retire timer below clears it on its own.
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  // M-MOBILE-67: the gate reads auth state through a ref so the one built
  // `gatedLinking` object never needs rebuilding across login/logout — the
  // react-navigation subscribe callback consults it at event time.
  const authedRef = useRef(false);
  authedRef.current = isAuthenticated;
  const gatedLinking = useMemo(
    () => createGatedLinking(RN_DEEP_LINK_SOURCE, () => authedRef.current),
    []
  );

  // Drain the park slot the moment the tree can host routes. Deferred one tick
  // so the authenticated screens are committed before the reset lands.
  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    const timer = setTimeout(() => {
      if (replayPendingDeepLink() === 'failed') {
        setDeepLinkNotice(DEEP_LINK_NOTICE_TEXT);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);

  // S-mui-032: the notice is ONE-TIME and non-blocking — no dismiss button,
  // no modal, nothing to retry (the link is gone). It retires itself on the
  // gate's own timer, the way every transient root surface in this repo does.
  useEffect(() => {
    if (deepLinkNotice === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setDeepLinkNotice(null);
    }, DEEP_LINK_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [deepLinkNotice]);

  // phlix-mobile-ui-048 (review mobile__privacy Low): `pendingUrl` is module
  // state, so a link parked while account A was the one looking at the login
  // screen outlives A entirely — the drain above then replays it into account
  // B's tree on a shared device. Sign-out itself lives in the data store
  // (phlix-mobile-data territory), but the finding's own disposition is that
  // the navigation glue owns the call, and the gate lives right here:
  // edge-detect the authenticated→guest flip and discard the slot. A URL
  // parked after that is B's to replay, exactly as before.
  const wasAuthenticatedRef = useRef(false);
  useEffect(() => {
    if (wasAuthenticatedRef.current && !isAuthenticated) {
      clearPendingDeepLink();
    }
    wasAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  // MW-033 (review mobile__gameux #9): the boot gate used to speak its own
  // hand-rolled Text copy while every other loading surface in the app goes
  // through the shared spinner/skeleton language. fullScreen already means
  // "centered ActivityIndicator on #0f0f1a" — the gate's exact prior visual
  // vocabulary, now from the one component that owns it.
  if (isLoading) {
    return <LoadingSpinner fullScreen />;
  }

  return (
    <NavigationContainer ref={navigationRef} linking={gatedLinking}>
      <Stack.Navigator id={undefined} screenOptions={{ headerShown: false }}>
        {!isAuthenticated ? (
          <Stack.Screen
            name="Login"
            getComponent={() => require('../screens/LoginScreen').default}
          />
        ) : (
          <>
            <Stack.Screen name="Main" component={TabNavigator} />
            <Stack.Screen
              name="Profiles"
              getComponent={() => require('../screens/ProfileSelectScreen').default}
              options={{
                headerShown: true,
                title: 'Profiles',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminDashboard"
              getComponent={() => require('../screens/AdminDashboardScreen').default}
              options={{
                headerShown: true,
                title: 'Dashboard',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminUsers"
              getComponent={() => require('../screens/AdminUsersScreen').default}
              options={{
                headerShown: true,
                title: 'Users',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminLibraries"
              getComponent={() => require('../screens/AdminLibrariesScreen').default}
              options={{
                headerShown: true,
                title: 'Libraries',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminPlugins"
              getComponent={() => require('../screens/admin/AdminPluginsScreen').default}
              options={{
                headerShown: true,
                title: 'Plugins',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminAuthProviders"
              getComponent={() => require('../screens/admin/AdminAuthProvidersScreen').default}
              options={{
                headerShown: true,
                title: 'Auth Providers',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminServerSettings"
              getComponent={() => require('../screens/admin/AdminServerSettingsScreen').default}
              options={{
                headerShown: true,
                title: 'Server Settings',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminBackup"
              getComponent={() => require('../screens/admin/AdminBackupScreen').default}
              options={{
                headerShown: true,
                title: 'Backup',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminLogs"
              getComponent={() => require('../screens/admin/AdminLogsScreen').default}
              options={{
                headerShown: true,
                title: 'Logs',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminFsBrowse"
              getComponent={() => require('../screens/admin/AdminFsBrowseScreen').default}
              options={{
                headerShown: true,
                title: 'File Browser',
                ...chrome.header,
              }}
            />
            {/* S-mobile-once-37b: admin parity slice routes (screens from
                part 1, S-mobile-once-37). Entry point: AdminDashboardScreen. */}
            <Stack.Screen
              name="AdminHealth"
              getComponent={() => require('../screens/admin/AdminHealthScreen').default}
              options={{
                headerShown: true,
                title: 'Health',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminStreams"
              getComponent={() => require('../screens/admin/AdminStreamsScreen').default}
              options={{
                headerShown: true,
                title: 'Active Streams',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AdminTasks"
              getComponent={() => require('../screens/admin/AdminTasksScreen').default}
              options={{
                headerShown: true,
                title: 'Tasks',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="LiveTv"
              getComponent={() => require('../screens/LiveTvScreen').default}
              options={{
                headerShown: true,
                title: 'Live TV',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="LiveTvRecordings"
              getComponent={() => require('../screens/LiveTvRecordingsScreen').default}
              options={{
                headerShown: true,
                title: 'Recordings',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Music"
              getComponent={() => require('../screens/MusicScreen').default}
              options={{
                headerShown: true,
                title: 'Music',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="MusicAlbum"
              getComponent={() => require('../screens/MusicAlbumScreen').default}
              options={{
                headerShown: true,
                title: 'Album',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Photos"
              getComponent={() => require('../screens/PhotosScreen').default}
              options={{
                headerShown: true,
                title: 'Photos',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="PhotoAlbum"
              getComponent={() => require('../screens/PhotoAlbumScreen').default}
              options={({ route }) => ({
                headerShown: true,
                title: route.params?.title ?? 'Album',
                ...chrome.header,
              })}
            />
            <Stack.Screen
              name="PhotoViewer"
              getComponent={() => require('../screens/PhotoViewerScreen').default}
              options={{
                // ui-002: fullScreenModal stays — the pager owns horizontal
                // swipes, so an iOS edge-swipe-back would collide with the
                // photo gesture, and Android hardware back already pops this
                // screen. The escape hatch is explicit inside the screen:
                // a CloseGlyph (MW-103 law) wired to navigation.goBack().
                headerShown: false,
                presentation: 'fullScreenModal',
                animation: 'fade',
                contentStyle: { backgroundColor: palette.black },
              }}
            />
            <Stack.Screen
              name="Collections"
              getComponent={() => require('../screens/CollectionsScreen').default}
              options={{
                headerShown: true,
                title: 'Collections',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="CollectionDetail"
              getComponent={() => require('../screens/CollectionDetailScreen').default}
              options={({ route }) => ({
                headerShown: true,
                title: route.params?.title ?? 'Collection',
                ...chrome.header,
              })}
            />
            <Stack.Screen
              name="Favorites"
              getComponent={() => require('../screens/FavoritesScreen').default}
              options={{
                headerShown: true,
                title: 'Favorites',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="WatchHistory"
              getComponent={() => require('../screens/WatchHistoryScreen').default}
              options={{
                headerShown: true,
                title: 'Watch History',
                ...chrome.header,
              }}
            />
            {/* S-monce-004 (finding mobile-once-003): the account-deletion
                confirm surface. Deliberately NOT in the phlix:// linking
                table — a deep link must never be able to pre-arm a
                destructive flow; the route is reachable only from
                Settings → Account while a session exists. */}
            <Stack.Screen
              name="DeleteAccount"
              getComponent={() => require('../screens/DeleteAccountScreen').default}
              options={{
                headerShown: true,
                title: 'Delete Account',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Passkeys"
              getComponent={() => require('../screens/PasskeysScreen').default}
              options={{
                headerShown: true,
                title: 'Passkeys',
                ...chrome.header,
              }}
            />
            {/* phlix-mobile-ui-001 (review mobile__ui QA R-001, critical): the
                Settings "Parental Controls" row has navigated to this name
                since the screen landed, but no navigator ever registered it
                — the declared RootStackParamList key type-checked the call,
                so the tap was a silent no-op and the whole child-safety
                surface was unreachable. Lazy registration per the MOB-17
                law, beside Passkeys as the RN review suggested. */}
            <Stack.Screen
              name="ParentalControls"
              getComponent={() => require('../screens/ParentalControlsScreen').default}
              options={{
                headerShown: true,
                title: 'Parental Controls',
                ...chrome.header,
              }}
            />
            {/* S-mobile-once-44 (phlix-mobile-once-044): Settings→About.
                Lazy registration per the MOB-17 law; the Settings row, the
                linking table, and registeredRoutesGuard all reference the
                same name. */}
            <Stack.Screen
              name="About"
              getComponent={() => require('../screens/AboutScreen').default}
              options={{
                headerShown: true,
                title: 'About',
                ...chrome.header,
              }}
            />
            {/* S-mobile-once-33 (phlix-mobile-once-033): the Quick-Connect
                APPROVER leg. Lazy registration per the MOB-17 law; the
                LoginScreen entry affordance, the linking table, and
                registeredRoutesGuard all reference the same name. Lives on
                the AUTHENTICATED stack because the server makes the session
                itself the approval authority. */}
            <Stack.Screen
              name="QuickConnect"
              getComponent={() => require('../screens/QuickConnectScreen').default}
              options={{
                headerShown: true,
                title: 'Quick Connect',
                ...chrome.header,
              }}
            />
            {/* S-mobile-once-10 (phlix-mobile-once-008): the hub member
                surfaces — SharedWithMe roster, the media-request queue, and
                the AcceptInvite deep-link landing. Lazy registration per the
                MOB-17 law; the linking table, Settings rows, and
                registeredRoutesGuard all reference the same names. All three
                live on the AUTHENTICATED stack: their rails speak with the
                hub session bearer, so a cold unsigned link parks on the
                deep-link gate and replays after sign-in, honestly. */}
            <Stack.Screen
              name="SharedWithMe"
              getComponent={() => require('../screens/SharedWithMeScreen').default}
              options={{
                headerShown: true,
                title: 'Shared With Me',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Requests"
              getComponent={() => require('../screens/RequestsScreen').default}
              options={{
                headerShown: true,
                title: 'Requests',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="AcceptInvite"
              getComponent={() => require('../screens/AcceptInviteScreen').default}
              options={{
                headerShown: true,
                title: 'Accept Invite',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Cast"
              getComponent={() => require('../screens/CastScreen').default}
              options={{
                headerShown: true,
                title: 'Cast',
                ...chrome.header,
              }}
            />
            <Stack.Screen
              name="Player"
              getComponent={() => require('../screens/PlayerScreen').default}
              options={{
                presentation: 'fullScreenModal',
                animation: 'fade',
              }}
            />
          </>
        )}
      </Stack.Navigator>
      {/* M-MOBILE-16: root-level reachability surface for a live cast —
          renders null unless the store holds an undismissed session. */}
      <CastSessionPill />
      {/* M-MOBILE-51 (review mobile__secnet m3): persistent cleartext-lane
          indicator; null while every resolved lane is encrypted. */}
      <InsecureConnectionBanner />
      {/* phlix-mobile-ui-060: persistent offline indicator — renders null on
          every honest connected/unknown reading. Mounted OUTSIDE the auth
          branch on purpose: the Login screen is exactly where a dead WAN
          must announce itself before any request fails silently. */}
      <OfflineConnectionPill />
      {/* S-mui-032: one-time spoken drop for a parked link that failed to
          replay after sign-in; a null slot renders nothing. */}
      <DeepLinkNotice text={deepLinkNotice} />
      {/* M-MOBILE-35: hardware-back exit confirm at dead roots. */}
      <RootExitGuard />
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  tabIcon: {
    width: 30,
    height: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // M-MOBILE-36: scale 1.1 on an emoji was nearly invisible as a "selected"
  // signal; the active tab now also sits in a tinted pill. The pill's WASH is
  // no longer a static composite: the retired CON-23 blue stayed here through
  // S-mui-019 r0 — legal as an rgba() literal under the MW-123 scope note but
  // still the convicted brand — and r1 moved it to the package's
  // --accent-soft role, read per theme at the TabIcon call site above
  // (palette.accentSoft). The geometry stays; only the color left the sheet.
  // (The retired composite is not quoted here: the r1 census leg in
  // navigatorChrome.contract.test.ts convicts it anywhere in this file.)
  tabIconFocused: {
    transform: [{ scale: 1.1 }],
    borderRadius: 15,
  },
  // phlix-mobile-ui-060: CastSessionPill's box shape (the repo's persistent
  // surface idiom) in the InsecureConnectionBanner's amber family — a notice,
  // not a control and not an alarm. zIndex one above the cast pill's 1000:
  // while both stand, the connection truth outranks the session echo.
  offlinePill: {
    position: 'absolute',
    // bottom is derived per-device from the tab-band law above (never a
    // static number — M-MOBILE-77).
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardSurface,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.warningInk,
    zIndex: 1001,
    elevation: 8,
  },
  offlinePillIcon: {
    fontSize: 15,
    marginRight: 8,
  },
  offlinePillText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    maxWidth: 240,
  },
  // S-mui-032: the offline pill's box shape (the repo's notice idiom) in
  // neutral ink — a spoken drop, not an alarm. zIndex one above the
  // offline pill's 1001: the notice is transient and must be READ while
  // it stands. Text rides refreshNotice's own ink (the noticeInk token / 14).
  deepLinkNotice: {
    position: 'absolute',
    // bottom is derived per-device from the tab-band law above
    // (never a static number — M-MOBILE-77).
    alignSelf: 'center',
    backgroundColor: colors.cardSurface,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.textSecondary,
    zIndex: 1002,
    elevation: 8,
  },
  deepLinkNoticeText: {
    color: colors.noticeInk,
    fontSize: 14,
    fontWeight: '600',
    maxWidth: 240,
  },
});

export default RootNavigator;
