/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/__tests__/NotificationService.test.ts
// Note: notifee is already mocked in jest.setup.js
// This tests the service's public interface with notifee properly stubbed.

// S-mnative-024 (finding mobile-native-026): the press handlers navigate
// through a LAZY require('../navigation') at press time (the S-native-22
// import-inert law — the seam must not ride module-eval). Mock that seam
// file-wide so every press in this suite drives a recording ref instead of
// dragging the real navigator graph into the node test environment.
const mockNavRef = {
  isReady: jest.fn(() => true),
  dispatch: jest.fn(),
};
jest.mock('../../navigation', () => ({
  navigationRef: mockNavRef,
}));

describe('NotificationService', () => {
  // Get references to the already-loaded singleton and notifee mock
  // NotificationService is a singleton, created when the module is first loaded
  const notificationService = require('../NotificationService').notificationService;
  const notifee = require('@notifee/react-native');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('showLocalNotification', () => {
    it('displays notification with title and message', () => {
      notificationService.showLocalNotification({
        title: 'Test Title',
        message: 'Test Message',
      });

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Test Title',
          body: 'Test Message',
          data: expect.any(Object),
          android: expect.objectContaining({
            channelId: 'phlix-general',
            importance: 4, // AndroidImportance.HIGH
          }),
        })
      );
    });

    it('includes type in notification data', () => {
      notificationService.showLocalNotification({
        title: 'Test',
        message: 'Message',
        type: 'test_type',
      });

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'test_type',
          }),
        })
      );
    });

    it('merges custom data into notification', () => {
      notificationService.showLocalNotification({
        title: 'Test',
        message: 'Message',
        data: { customKey: 'customValue' },
      });

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customKey: 'customValue',
          }),
        })
      );
    });

    it('does not include type in data when not provided', () => {
      notificationService.showLocalNotification({
        title: 'Test',
        message: 'Message',
      });

      const call = notifee.displayNotification.mock.calls[0][0];
      expect(call.data).not.toHaveProperty('type');
    });
  });

  describe('showPlaybackNotification', () => {
    it('displays playback notification with now playing status when playing', () => {
      notificationService.showPlaybackNotification('My Movie', true);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'phlix-playback',
          title: 'My Movie',
          body: 'Now Playing',
          android: expect.objectContaining({
            channelId: 'phlix-playback',
            importance: 2, // AndroidImportance.LOW
            ongoing: true,
            autoCancel: false,
          }),
        })
      );
    });

    it('shows paused status when not playing', () => {
      notificationService.showPlaybackNotification('My Movie', false);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          body: 'Paused',
        })
      );
    });
  });

  describe('cancelPlaybackNotification', () => {
    it('cancels the playback notification by id', () => {
      notificationService.cancelPlaybackNotification();

      expect(notifee.cancelNotification).toHaveBeenCalledWith('phlix-playback');
    });
  });

  describe('cancelAll', () => {
    it('cancels all notifications', () => {
      notificationService.cancelAll();

      expect(notifee.cancelAllNotifications).toHaveBeenCalled();
    });
  });
});

// ── M-MOBILE-06 (review mobile__crossfe M3): the press router must know the
// notification type the completion call site actually sends. Pre-cure the
// subsystem had ZERO production call sites; the wired one is
// DownloadService.handleNativeComplete → showLocalNotification(type:
// 'download_complete'), pinned in DownloadService.test.ts.
describe('NotificationService — M-MOBILE-06 download_complete press routing', () => {
  // The router itself is the law under test: configure() registers
  // handleForegroundEvent via notifee.onForegroundEvent at module-load, and
  // the FILE-GLOBAL jest.clearAllMocks() in the sibling describe wipes that
  // registration history before any test body runs. So invoke the same
  // function object the registration would have received — it is an own
  // property of the singleton instance — instead of chasing the lost call
  // record. Precondition: it exists and is the registered shape (arity 1).
  const notificationService = require('../NotificationService').notificationService;
  const handleEvent = (notificationService as any).handleForegroundEvent as (e: {
    type: number;
    detail: { notification?: { data?: Record<string, string> } };
  }) => void;

  it('the foreground press handler exists (law precondition)', () => {
    expect(typeof handleEvent).toBe('function');
    expect(handleEvent.length).toBe(1);
  });

  it('press on download_complete routes to its lane, not the unknown-type fall-through', () => {
    const notifeeMod = require('@notifee/react-native');
    const logSpy = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    try {
      handleEvent({
        type: notifeeMod.EventType.PRESS,
        detail: { notification: { data: { type: 'download_complete' } } },
      });
      expect(logSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('Unknown notification type')
      );
      expect(logSpy).toHaveBeenCalledWith(
        // M-MOBILE-85 (review mobile__secnet Minor 22): press logging now
        // carries the EVENT TYPE only — the payload object second arg was
        // removed from device logs. The routing law this test guards (this
        // branch fires, the unknown-branch does not) is unchanged.
        '[notifications] download_complete_pressed'
      );

      // Control: an unregistered type still lands in the unknown branch —
      // proving the assertions above are routing teeth, not logging silence.
      logSpy.mockClear();
      handleEvent({
        type: notifeeMod.EventType.PRESS,
        detail: { notification: { data: { type: 'bogus_type' } } },
      });
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Unknown notification type'),
        'bogus_type'
      );
    } finally {
      logSpy.mockRestore();
    }
  });
});

// ── S-mobile-once-56 (finding phlix-mobile-once-057): the INTERIM local
// new-arrivals notification (full push is a documented deliberate skip).
// Sequential by nature — the high-water mark is singleton state and the whole
// law IS the sequence (baseline → silence → announce → silence). The singleton
// reaches here untouched: no earlier describe in this file calls
// notifyRecentlyAdded, and HomeScreen (the only production caller) is not
// loaded by this suite.
describe('NotificationService — S-mobile-once-56 notifyRecentlyAdded high-water law', () => {
  const notificationService = require('../NotificationService').notificationService;
  const notifee = require('@notifee/react-native');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const item = (id: string, name: string) => ({ id, name });

  it('first observation establishes the baseline silently — library history is not news', () => {
    notificationService.notifyRecentlyAdded([
      item('a', 'Old Add'),
      item('b', 'Older Add'),
    ]);
    expect(notifee.displayNotification).not.toHaveBeenCalled();
  });

  it('an unchanged rail head repeats silently', () => {
    notificationService.notifyRecentlyAdded([
      item('a', 'Old Add'),
      item('b', 'Older Add'),
    ]);
    expect(notifee.displayNotification).not.toHaveBeenCalled();
  });

  it('rows above the mark announce once, general channel, new_content, stable id', () => {
    notificationService.notifyRecentlyAdded([
      item('x', 'Brand New One'),
      item('y', 'Brand New Two'),
      item('a', 'Old Add'),
      item('b', 'Older Add'),
    ]);

    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'phlix-new-arrivals',
        title: 'New on Phlix',
        body: '2 titles were recently added to your library.',
        data: { type: 'new_content' },
        android: expect.objectContaining({
          channelId: 'phlix-general',
          importance: 4, // AndroidImportance.HIGH
        }),
      })
    );
  });

  it('the same head never re-announces', () => {
    notificationService.notifyRecentlyAdded([
      item('x', 'Brand New One'),
      item('y', 'Brand New Two'),
      item('a', 'Old Add'),
      item('b', 'Older Add'),
    ]);
    expect(notifee.displayNotification).not.toHaveBeenCalled();
  });

  it('a single arrival names the title', () => {
    notificationService.notifyRecentlyAdded([
      item('z', 'Lone Arrival'),
      item('x', 'Brand New One'),
      item('y', 'Brand New Two'),
      item('a', 'Old Add'),
      item('b', 'Older Add'),
    ]);
    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: '"Lone Arrival" was recently added to your library.',
      })
    );
  });

  it('a mark scrolled out of the window announces the whole visible page', () => {
    // More than a page of arrivals pushed the mark off the fetched rail —
    // everything visible is newer than anything ever seen.
    notificationService.notifyRecentlyAdded([
      item('p1', 'P1'),
      item('p2', 'P2'),
      item('p3', 'P3'),
    ]);
    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: '3 titles were recently added to your library.',
      })
    );
  });

  it('an emptied rail announces nothing and keeps the mark', () => {
    notificationService.notifyRecentlyAdded([]);
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    // Control 1: the mark survived the empty page — the same head sighted
    // again is still history.
    notificationService.notifyRecentlyAdded([
      item('p1', 'P1'),
      item('p2', 'P2'),
      item('p3', 'P3'),
    ]);
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    // Control 2: a real arrival above the kept mark is still news.
    notificationService.notifyRecentlyAdded([
      item('q1', 'Q1'),
      item('p1', 'P1'),
      item('p2', 'P2'),
      item('p3', 'P3'),
    ]);
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
  });

  // S-mobile-once-56 r1 (review MAJOR): the documented "re-enabling
  // RE-BASELINES silently" behavior must actually ship. HomeScreen's
  // disable-edge wiring is structurally pinned in
  // src/__tests__/screens/recentlyAddedPollPins.test.ts; what this suite
  // owns is the SEQUENCE the reset exists to serve.
  it('a disable-edge reset re-baselines silently — the OFF-period backlog never announces', () => {
    // ON period, live baseline (mark is 'q1' from the sequence above): a
    // title lands while the poll runs and IS announced.
    notificationService.notifyRecentlyAdded([
      item('n1', 'Landed During ON'),
      item('q1', 'Q1'),
      item('p1', 'P1'),
    ]);
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);

    // The user flips **Notifications** OFF: HomeScreen's effect calls the
    // service's reset (this line is the r1 cure — without it the singleton
    // watermark freezes at 'n1' across the OFF window).
    notificationService.resetNewArrivalsBaseline();

    // Time passes OFF-period; the library grows. The switch flips back ON
    // and the first post-re-enable observation is the GROWN rail.
    jest.clearAllMocks();
    notificationService.notifyRecentlyAdded([
      item('g2', 'Grew During OFF 2'),
      item('g1', 'Grew During OFF 1'),
      item('n1', 'Landed During ON'),
      item('q1', 'Q1'),
    ]);
    // RED without the reset: the stale mark finds g2/g1 above it and
    // displays the "New on Phlix" summary for the OFF-period backlog.
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    // Control: the reset is a SILENT RE-BASELINE, not amnesia — an arrival
    // after the new baseline is still news.
    jest.clearAllMocks();
    notificationService.notifyRecentlyAdded([
      item('n2', 'Landed After Re-enable'),
      item('g2', 'Grew During OFF 2'),
      item('g1', 'Grew During OFF 1'),
      item('n1', 'Landed During ON'),
    ]);
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'phlix-new-arrivals',
        body: '"Landed After Re-enable" was recently added to your library.',
      })
    );
  });
});

// ── S-native-22 (finding phlix-mobile-native-024): the import-time contract,
// pinned. The constructor used to run `void configure()` — so merely
// REQUIRING this module (the boot graph did: App, screens, and until this
// step useAuthStore's top-level import) created the Android channels and
// registered the foreground handler before first paint. Import must now be
// inert; ensureStarted() is the arm point; configure()'s own guard must make
// repeat ensures free. Fresh-isolate pattern per the sibling DownloadService
// harness (doMock is not hoisted — referencing the closure's fns is legal).
describe('NotificationService — S-native-22 lazy boot law', () => {
  it('module import performs no bridge work; ensureStarted configures exactly once', async () => {
    // The isolate re-runs the jest.setup notifee factory, so the service binds
    // a FRESH mock record — capture THAT exact record (same-isolate require)
    // instead of fighting the setup-level mock with doMock. The counts below
    // are immune to every earlier test's calls on the file-level singleton.
    let service!: { ensureStarted: () => void };
    let createChannel!: jest.Mock;
    let onForegroundEvent!: jest.Mock;
    jest.isolateModules(() => {
      service = require('../NotificationService').notificationService;
      const notifeeModule = require('@notifee/react-native');
      const bound = notifeeModule.default ?? notifeeModule;
      createChannel = bound.createChannel;
      onForegroundEvent = bound.onForegroundEvent;
    });

    // (1) Requiring the module touched the bridge ZERO times — red under the
    // old constructor law, which configured during evaluation.
    expect(createChannel).not.toHaveBeenCalled();
    expect(onForegroundEvent).not.toHaveBeenCalled();

    // (2) The deliberate arm configures exactly once. onForegroundEvent is
    // registered branch-independently in configure(), so it is the platform-
    // stable leg; the Android channel creations behind it are env-branch
    // determined and not count-pinned here.
    service.ensureStarted();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(onForegroundEvent).toHaveBeenCalledTimes(1);

    // (3) Repeat arms are free — ensureStarted rides configure()'s guard, so
    // the public-method backstops can never re-register the handler.
    service.ensureStarted();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(onForegroundEvent).toHaveBeenCalledTimes(1);
  });
});

// ── S-mnative-024 (finding mobile-native-026): the press handlers NAVIGATE.
// Pre-cure all four were console.log-only, so tapping a notification did
// nothing visible. Each arm now dispatches a NAVIGATE action at the shared
// navigationRef, aimed at a route the linking table already maps. The seam
// is the file-level jest.mock('../../navigation') above, so this drives the
// REAL handleForegroundEvent (the registered press entry point) rather than
// reaching into a private arm — the router leg and the navigation leg are
// both under test.
describe('NotificationService — S-mnative-024 press handlers navigate', () => {
  const notificationService = require('../NotificationService').notificationService;
  const notifeeMod = require('@notifee/react-native');
  const handleEvent = (notificationService as unknown as {
    handleForegroundEvent: (e: {
      type: number;
      detail: { notification?: { data?: Record<string, string | number> } };
    }) => void;
  }).handleForegroundEvent;

  const pressWith = (data: Record<string, string | number>) =>
    handleEvent({
      type: notifeeMod.EventType.PRESS,
      detail: { notification: { data } },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockNavRef.isReady.mockReturnValue(true);
  });

  // The M-MOBILE-85 log law still holds: every press logs its EVENT TYPE
  // string and nothing else. Silence the four arms' console.log here so the
  // suite output stays readable; the routing assertions do not depend on it.
  const quiet = (fn: () => void): void => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      fn();
    } finally {
      logSpy.mockRestore();
    }
  };

  const dispatched = (): Array<{ type: string; payload: unknown }> =>
    mockNavRef.dispatch.mock.calls.map((c) => c[0] as { type: string; payload: unknown });

  it('library_update press navigates to the Library tab', () => {
    quiet(() => pressWith({ type: 'library_update' }));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(1);
    expect(dispatched()[0]).toEqual({
      type: 'NAVIGATE',
      payload: { name: 'Main', params: { screen: 'Library' } },
    });
  });

  it('new_content press navigates to the Home tab', () => {
    quiet(() => pressWith({ type: 'new_content' }));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(1);
    expect(dispatched()[0]).toEqual({
      type: 'NAVIGATE',
      payload: { name: 'Main', params: { screen: 'Home' } },
    });
  });

  it('sync_complete press navigates to the Downloads tab', () => {
    quiet(() => pressWith({ type: 'sync_complete' }));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(1);
    expect(dispatched()[0]).toEqual({
      type: 'NAVIGATE',
      payload: { name: 'Main', params: { screen: 'Downloads' } },
    });
  });

  it("download_complete press with an itemId opens that item's detail", () => {
    quiet(() => pressWith({ type: 'download_complete', itemId: 'abc-123' }));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(1);
    expect(dispatched()[0]).toEqual({
      type: 'NAVIGATE',
      payload: {
        name: 'Main',
        params: {
          screen: 'Home',
          params: { screen: 'MediaDetail', params: { itemId: 'abc-123' } },
        },
      },
    });
  });

  it('download_complete press WITHOUT an itemId falls back to the Downloads tab', () => {
    // The honest-empty case: a completion frame that carries no id (an
    // older producer, or a hand-minted local notification) must still land
    // somewhere real rather than dispatch a MediaDetail route with a blank id.
    quiet(() => pressWith({ type: 'download_complete' }));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(1);
    expect(dispatched()[0]).toEqual({
      type: 'NAVIGATE',
      payload: { name: 'Main', params: { screen: 'Downloads' } },
    });
  });

  it('a non-PRESS event dispatches nothing (only a press navigates)', () => {
    quiet(() =>
      handleEvent({
        type: notifeeMod.EventType.DISMISSED,
        detail: { notification: { data: { type: 'library_update' } } },
      })
    );
    expect(mockNavRef.dispatch).not.toHaveBeenCalled();
  });

  it('an unknown type dispatches nothing and still logs the unknown arm', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      pressWith({ type: 'bogus_type' });
      expect(mockNavRef.dispatch).not.toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Unknown notification type'),
        'bogus_type'
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  it('a press before the navigator is ready dispatches nothing (no crash)', () => {
    // The ref only exists after NavigationContainer mounts; the hub-relay
    // consumer applies the same isReady() door (App.tsx). A press that
    // beats first paint is dropped rather than throwing across the bridge.
    mockNavRef.isReady.mockReturnValue(false);
    quiet(() => pressWith({ type: 'new_content' }));
    expect(mockNavRef.isReady).toHaveBeenCalled();
    expect(mockNavRef.dispatch).not.toHaveBeenCalled();
  });

  it('no handler arm is log-only any more (anti-regression census)', () => {
    // The finding's shape: four arms, four navigate calls. Re-adding a bare
    // console.log stub would satisfy the per-arm tests above only by
    // dropping one of these, so the census is the backstop.
    const cases = ['library_update', 'new_content', 'sync_complete', 'download_complete'];
    quiet(() => cases.forEach((t) => pressWith({ type: t })));
    expect(mockNavRef.dispatch).toHaveBeenCalledTimes(cases.length);
  });
});
