/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/NotificationService.ts
/* eslint-disable no-void -- `void` marks intentional fire-and-forget notifee promises */
import notifee, {
  AndroidImportance,
  EventType,
  type Event,
} from '@notifee/react-native';
import { Platform } from 'react-native';
import type { NavigationAction } from '@react-navigation/native';
import type { TabParamList } from '../types/navigation';

const GENERAL_CHANNEL_ID = 'phlix-general';
const PLAYBACK_CHANNEL_ID = 'phlix-playback';
// notifee identifies notifications by id; reuse a stable id for the ongoing
// playback notification so it can be updated / cancelled.
const PLAYBACK_NOTIFICATION_ID = 'phlix-playback';
// S-mobile-once-56 (finding phlix-mobile-once-057): the interim new-arrivals
// summary below carries a stable id too — a fresh batch of arrivals REPLACES
// the previous summary in the shade instead of stacking a wall of "New on
// Phlix" notifications on a busy library.
const NEW_ARRIVALS_NOTIFICATION_ID = 'phlix-new-arrivals';

// notifee's `data` field only accepts string | number | object values.
type NotificationData = Record<string, string | number | object>;

interface LocalNotificationInput {
  title: string;
  message: string;
  type?: string;
  data?: NotificationData;
}

class NotificationService {
  private initialized = false;

  // S-mobile-once-56 (finding phlix-mobile-once-057): high-water mark for the
  // interim Recently Added poll. ID-based, not date-based: the wire's
  // MediaItem carries no added-at field, and the rail's own DESC ordering
  // makes "newest id" a sufficient watermark.
  private newArrivalsBaselineEstablished = false;
  private newArrivalsHighWaterId: string | null = null;

  /**
   * S-native-22 (finding phlix-mobile-native-024): this used to be the
   * CONSTRUCTOR (`void this.configure()`), so merely IMPORTING the module
   * fired notifee bridge work — the Android channel round-trips and the
   * foreground-event registration — at module-eval time, before first paint,
   * on every cold start (the boot graph reaches this file through App →
   * screens and through useAuthStore). The service now boots LAZILY: the
   * mount effect in src/App.tsx starts it deliberately after render, and
   * every public bridge method below calls ensureStarted() as a first-use
   * backstop. configure() keeps its own idempotency guard, so repeated
   * ensures are free. Teardown-only arms (cancelAll,
   * cancelPlaybackNotification) and the pure resetNewArrivalsBaseline stay
   * ungated: cancelling must never BOOT the subsystem it is tearing down.
   */
  ensureStarted(): void {
    void this.configure();
  }

  /**
   * Request permission, create the Android channels and wire the foreground
   * event handler. Safe to call more than once (guarded).
   */
  private async configure(): Promise<void> {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    try {
      // M-MOBILE-72 (review mobile__casualgamer Minor 2): the OS permission
      // prompt used to fire from the CONSTRUCTOR — a cold-launch popup
      // before login, at the worst possible moment. Permission is now asked
      // only where it means something: the Notifications toggle (Settings)
      // and the first download that actually wants to notify
      // (DownloadService). Everything below is boot-safe — it never prompts.
      if (Platform.OS === 'android') {
        await notifee.createChannel({
          id: GENERAL_CHANNEL_ID,
          name: 'General',
          description: 'General notifications',
          importance: AndroidImportance.HIGH,
          vibration: true,
        });

        await notifee.createChannel({
          id: PLAYBACK_CHANNEL_ID,
          name: 'Playback',
          description: 'Media playback notifications',
          importance: AndroidImportance.LOW,
          vibration: false,
        });
      }

      notifee.onForegroundEvent(this.handleForegroundEvent);
    } catch (error) {
      console.error('Failed to configure notifications:', error);
    }
  }

  private handleForegroundEvent = ({ type, detail }: Event): void => {
    if (type !== EventType.PRESS) {
      return;
    }

    const data: NotificationData = detail.notification?.data ?? {};
    const notificationType =
      typeof data.type === 'string' ? data.type : undefined;

    switch (notificationType) {
      case 'library_update':
        this.handleLibraryUpdate(data);
        break;
      case 'new_content':
        this.handleNewContent(data);
        break;
      case 'sync_complete':
        this.handleSyncComplete(data);
        break;
      case 'download_complete':
        this.handleDownloadComplete(data);
        break;
      default:
        console.log('Unknown notification type:', notificationType);
    }
  };

  // Request notification permissions
  async requestPermissions(): Promise<boolean> {
    this.ensureStarted();
    try {
      const settings = await notifee.requestPermission();
      // authorizationStatus >= 1 (AUTHORIZED / PROVISIONAL) means granted.
      return settings.authorizationStatus >= 1;
    } catch (error) {
      console.error('Failed to request notification permissions:', error);
      return false;
    }
  }

  // Local notification
  showLocalNotification(notification: LocalNotificationInput): void {
    this.ensureStarted();
    void notifee.displayNotification({
      title: notification.title,
      body: notification.message,
      data: {
        ...(notification.type ? { type: notification.type } : {}),
        ...(notification.data ?? {}),
      },
      android: {
        channelId: GENERAL_CHANNEL_ID,
        importance: AndroidImportance.HIGH,
      },
    });
  }

  /**
   * S-mobile-once-56 (finding phlix-mobile-once-057): INTERIM stand-in for
   * push. Full FCM/APNs push is a DELIBERATE SKIP until the owner provisions
   * the notification infra (see README "Push posture"); meanwhile the home
   * screen polls the Recently Added rail and feeds every observation here.
   * The service remembers the newest id it has ever seen and announces ONLY
   * the rows that landed above that mark — as a LOCAL notification on the
   * general channel, stamped `data.type = 'new_content'` so a press flows
   * through the existing router lane exactly like a future real push would.
   * The first observation establishes the mark SILENTLY: titles added before
   * the app ever looked are history, not news.
   */
  notifyRecentlyAdded(
    items: ReadonlyArray<{ id: string; name: string }>
  ): void {
    this.ensureStarted();
    const newestId = items.length > 0 ? items[0].id : null;

    if (!this.newArrivalsBaselineEstablished) {
      this.newArrivalsBaselineEstablished = true;
      this.newArrivalsHighWaterId = newestId;
      return;
    }

    if (newestId === null || newestId === this.newArrivalsHighWaterId) {
      return; // Nothing newer than the mark (or an emptied rail).
    }

    // The rail is date_added DESC, so every row ABOVE the high-water row is
    // an arrival. If the mark itself has scrolled out of the fetched window
    // (more than a page of additions), the whole visible page is news.
    const highWaterIndex = items.findIndex(
      (item) => item.id === this.newArrivalsHighWaterId
    );
    const arrivals =
      highWaterIndex === -1 ? items : items.slice(0, highWaterIndex);
    this.newArrivalsHighWaterId = newestId;

    if (arrivals.length === 0) {
      return;
    }

    const body =
      arrivals.length === 1
        ? `"${arrivals[0].name}" was recently added to your library.`
        : `${arrivals.length} titles were recently added to your library.`;

    void notifee.displayNotification({
      id: NEW_ARRIVALS_NOTIFICATION_ID,
      title: 'New on Phlix',
      body,
      data: { type: 'new_content' },
      android: {
        channelId: GENERAL_CHANNEL_ID,
        importance: AndroidImportance.HIGH,
      },
    });
  }

  /**
   * S-mobile-once-56 r1 (review MAJOR): drop the high-water mark back to an
   * unestablished state. HomeScreen calls this on the Notifications-switch
   * disable edge, so re-enabling takes the silent-baseline arm of
   * notifyRecentlyAdded above: rows that landed while notifications were OFF
   * are treated as history, never announced as a backlog summary — which is
   * exactly the documented "re-enabling RE-BASELINES silently" contract.
   * Pure state: it touches no bridge, so — deliberately — it is NOT an
   * ensureStarted() trigger (a Notifications-switch toggle must never boot
   * the notification subsystem it is turning off).
   */
  resetNewArrivalsBaseline(): void {
    this.newArrivalsBaselineEstablished = false;
    this.newArrivalsHighWaterId = null;
  }

  // Playback notification (Android)
  showPlaybackNotification(title: string, isPlaying: boolean): void {
    this.ensureStarted();
    void notifee.displayNotification({
      id: PLAYBACK_NOTIFICATION_ID,
      title,
      body: isPlaying ? 'Now Playing' : 'Paused',
      android: {
        channelId: PLAYBACK_CHANNEL_ID,
        importance: AndroidImportance.LOW,
        ongoing: true,
        autoCancel: false,
      },
    });
  }

  // Cancel playback notification
  cancelPlaybackNotification(): void {
    void notifee.cancelNotification(PLAYBACK_NOTIFICATION_ID);
  }

  // Badges
  setBadgeCount(count: number): void {
    this.ensureStarted();
    void notifee.setBadgeCount(count);
  }

  /**
   * S-mnative-024 (finding mobile-native-026): the press arms below used to
   * be console.log-only — tapping any notification did nothing visible. They
   * now route through the SAME navigationRef seam the hub-relay consumer
   * navigates with (S298), targeting routes that already exist in the
   * linking table (linking.ts). The ref is required LAZILY inside the press
   * arm: module import must stay inert (the S-native-22 lazy-boot law) and
   * the navigator module graph must not ride into every importer's
   * module-eval set — the useAuthStore:113 lazy-require precedent applies.
   * The NAVIGATE actions are hand-built (the CommonActions.navigate shape)
   * so no runtime @react-navigation import is added either; the deep-link
   * replay lane (RootNavigator's replayPendingDeepLink) already speaks
   * dispatch(NavigationAction) at this ref.
   */
  private dispatchPress(action: NavigationAction): void {
    const { navigationRef } = require('../navigation') as typeof import('../navigation');
    if (navigationRef.isReady()) {
      navigationRef.dispatch(action);
    }
  }

  /** Switch to a bottom-tab route: NAVIGATE Main with the nested screen. */
  private navigateToTab(screen: keyof TabParamList): void {
    this.dispatchPress({
      type: 'NAVIGATE',
      payload: { name: 'Main', params: { screen } },
    });
  }

  /** Open an item's detail — the same target as the phlix://media/{id}
   *  deep link (Main > Home > MediaDetail). */
  private navigateToMedia(itemId: string): void {
    this.dispatchPress({
      type: 'NAVIGATE',
      payload: {
        name: 'Main',
        params: {
          screen: 'Home',
          params: { screen: 'MediaDetail', params: { itemId } },
        },
      },
    });
  }

  // M-MOBILE-85 (review mobile__crossfe Minor 22 + secnet m3): these four
  // handlers used to print their WHOLE payload data bags — library ids, titles
  // and download state readable by any on-device log reader (adb logcat /
  // sysdiagnose). Log the EVENT, never the payload. That law holds below:
  // each arm logs its event string only, then navigates (S-mnative-024).
  // Handle library update notification
  private handleLibraryUpdate(_data: NotificationData): void {
    console.log('[notifications] library_update');
    // S-mnative-024: a library change is worth seeing where the library
    // lives — the Library tab.
    this.navigateToTab('Library');
  }

  // Handle new content notification
  private handleNewContent(_data: NotificationData): void {
    console.log('[notifications] new_content');
    // S-mnative-024: the arrivals the interim poll announces ride the Home
    // screen's Recently Added rail — that is where the press should land.
    this.navigateToTab('Home');
  }

  // Handle sync complete notification
  private handleSyncComplete(_data: NotificationData): void {
    console.log('[notifications] sync_complete');
    // S-mnative-024: sync completion is about locally-held content, which
    // the Downloads screen lists.
    this.navigateToTab('Downloads');
  }

  // Handle download-complete notification (wired production call site:
  // DownloadService.handleNativeComplete, review mobile__crossfe M3).
  // S-mnative-024 closes the open seam the sibling stubs above documented:
  // the press now navigates. The completion notification carries the item's
  // id (DownloadService sends data: { itemId }), so the press opens the
  // item's detail — the offline-playback entry point. An id-less press
  // still lands somewhere honest: the Downloads list.
  private handleDownloadComplete(data: NotificationData): void {
    console.log('[notifications] download_complete_pressed');
    const itemId = typeof data.itemId === 'string' && data.itemId !== '' ? data.itemId : null;
    if (itemId !== null) {
      this.navigateToMedia(itemId);
    } else {
      this.navigateToTab('Downloads');
    }
  }

  // Cancel all notifications. Teardown arm — intentionally NOT an
  // ensureStarted() trigger (see the lazy-boot note on ensureStarted;
  // S-native-22 / finding phlix-mobile-native-024).
  cancelAll(): void {
    void notifee.cancelAllNotifications();
  }
}

// The tail instantiation is now CHEAP: with the constructor gone, `new
// NotificationService()` performs zero bridge work — boot stays behind
// ensureStarted() until App's mount effect or a first public use (S-native-22
// / finding phlix-mobile-native-024).
export const notificationService = new NotificationService();
export default notificationService;
