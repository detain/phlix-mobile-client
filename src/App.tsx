/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/App.tsx
import React, { useEffect } from 'react';
import { AppState, StatusBar, LogBox, StyleSheet, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { RootNavigator, navigationRef } from './navigation';
import MiniPlayerDock from './components/player/MiniPlayerDock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useAuthStore } from './stores/useAuthStore';
import { useSettingsStore } from './stores/useSettingsStore';
import { useHubStore } from './store/hubStore';
import { useStatusBarBarStyle } from './theme/useTheme';
import { initDeviceIdentity } from './api/deviceIdentity';
import { startHubRelayConsumer, stopHubRelayConsumer } from './syncplay/HubRelayConsumer';
import { syncPlayService } from './syncplay/SyncPlayService';
import { downloadService } from './services/DownloadService';
import { notificationService } from './services/NotificationService';

// M-MOBILE-84 (review mobile__crossfe Minor 21): this ignore applied in
// release builds too — production warning-silencing was never the feature's
// intent. __DEV__-only now: dev keeps the calm console, release logs stay
// honest (the offending non-serializable param remains a separate hunt).
if (__DEV__) {
  LogBox.ignoreLogs([
    'Non-serializable values were found in the navigation state',
  ]);
}

const App: React.FC = () => {
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  // S-mobile-once-38b: the root chrome door follows the live theme's contrast
  // rule; the boot slot resolves to the old static 'light-content' posture
  // byte-for-byte. (RN 0.88 StatusBar tracks only barStyle/hidden — the
  // themed shell itself reaches pixels through each screen's View.)
  const statusBarStyle = useStatusBarBarStyle();

  useEffect(() => {
    // Initialize app
    const initialize = async () => {
      try {
        // S-native-22 (finding phlix-mobile-native-024): the notification and
        // download singletons used to do their bridge/storage boot work in
        // their CONSTRUCTORS — during module evaluation, before first paint,
        // on every cold start. The work runs HERE instead: in the mount
        // effect, once the app exists, with the SAME legs (notification
        // channels + foreground handler; persisted-restore kick + native
        // event subscriptions + wifi-gate watchers) in the SAME relative
        // position to settings hydration as the old import-time work had
        // (parallel to it, unawaited — the boot restore has never been
        // awaited anywhere since S-data-01 pinned the settle-latch).
        // Failures are visible through this try/catch instead of crashing
        // module load, and every public service entry self-starts as a
        // first-use backstop, so a first use that ever beat this effect can
        // never observe an inert service.
        notificationService.ensureStarted();
        downloadService.ensureStarted();

        // Resolve the stable device id early so the per-request header builder
        // (sync) reads the real persisted value.
        //
        // Review mobile__exploiter M8 boot-race cure: `checkAuth` used to run
        // CONCURRENT with `loadSettings`, so on a cold vault it could dial
        // /auth/me against the BUILD-TIME fallback host (settings serverUrl
        // still ''). The per-origin pin then refused the token, and a 401
        // from the foreign host routed to clearTokens() — a legitimate
        // session destroyed by LOAD ORDER. Settings hydrate FIRST; the
        // device-id leg has no ordering stake and stays parallel.
        const identity = initDeviceIdentity();
        await loadSettings();
        await Promise.all([identity, checkAuth()]);
      } catch (error) {
        console.error('Failed to initialize app:', error);
      }

      // Review mobile__crossfe Major 4 (MW-099): hydrate the persisted hub
      // session at BOOTSTRAP, not lazily on a Settings-screen mount. Relay
      // mode was dead on a cold start: the consumer below read a null store
      // until the user visited Settings, and wsEndpoint fallbacks chose the
      // direct lane in the meantime. The restore is deliberately NOT awaited:
      // its listServers round-trip must not gate the auth flow, and
      // startHubRelayConsumer SUBSCRIBES to this store — the socket opens on
      // its own the moment hydration lands (the "hub store restores a
      // persisted session" note below is now literally true at boot). Errors
      // are swallowed inside loadPersistedState (a corrupt blob must not
      // crash boot), and the store's idempotency memo makes this call and
      // the Settings-screen belt one restore per process — with the
      // M-MOBILE-12 deferral exception: a swallowed vault error re-arms the
      // memo so the next read completes the migration. The hydration promise
      // never rejects (outer catch is total), so fire-and-forget is safe here.
      useHubStore.getState().loadPersistedState();

      // S298 — boot the hub-relay pending-command consumer ("open-whenever").
      // The socket opens itself once hub auth exists (the hub store restores a
      // persisted session) and stays open with a capped reconnect ladder until
      // stopHubRelayConsumer. A delivered "Alexa, play X" frame routes into the
      // Player route with the media id — the load-a-new-title path.
      startHubRelayConsumer({
        navigateToPlayer: (itemId) => {
          if (navigationRef.isReady()) {
            navigationRef.navigate('Player', { itemId });
          }
        },
      });
    };

    initialize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      stopHubRelayConsumer();
    };
  }, []);

  // SyncPlay socket lifecycle vs the OS (review mobile__asphp M10): iOS
  // suspends/jetsus a backgrounded socket mid-stream and Android Doze can
  // strand one silently — the old code let the OS decide when the transport
  // died, so a member who backgrounded the app for a phone call could return
  // to a dead group that still rendered "connected". On background we close
  // the socket OUR terms (membership intent kept); on foreground we re-dial
  // from attempt 0 if the viewer still means to be in a group.
  useEffect(() => {
    const onChange = (status: AppStateStatus) => {
      // 'inactive' is deliberately not a teardown trigger: it fires for
      // transient interruptions (notification shade, permission dialogs) and
      // dropping the group for a swipe-down would be its own bug.
      if (status === 'background') {
        syncPlayService.handleAppBackground();
      } else if (status === 'active') {
        syncPlayService.handleAppForeground();
      }
    };
    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle={statusBarStyle} />
        {/* M-MOBILE-71 (review mobile__devops Major 19): render-phase crashes
            report to the device log and show a recoverable card instead of
            the white screen / silent exit the release build used to have. */}
        <ErrorBoundary>
          <RootNavigator />
          {/* S-mobile-once-07 (finding mobile-once-005): the music queue's
              mini-player dock. Self-hiding: renders only while a queue is
              active AND the Player screen is not the focused route, so
              mounting it app-wide is the whole wiring. Below the navigator
              in the column, it sits at the bottom edge (NavigationContainer
              fills flex:1). */}
          <MiniPlayerDock />
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
};

export default App;

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
