// ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m
#import <React/RCTViewManager.h>

@interface RCT_EXTERN_MODULE(PhlixPlayerView, RCTViewManager)

RCT_EXPORT_VIEW_PROPERTY(src, NSString)
RCT_EXPORT_VIEW_PROPERTY(autoPlay, BOOL)
RCT_EXPORT_VIEW_PROPERTY(startPosition, double)
RCT_EXPORT_VIEW_PROPERTY(volume, float)
RCT_EXPORT_VIEW_PROPERTY(muted, BOOL)
// E3-native (UNTESTED in CI): selected subtitle VTT URL, "" = off.
RCT_EXPORT_VIEW_PROPERTY(subtitleUrl, NSString)
RCT_EXPORT_VIEW_PROPERTY(onPlaybackEvent, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onProgress, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onError, RCTDirectEventBlock)

// S-native-01 (finding mobile-native-001): every view command takes
// `reactTag:` as its FIRST argument. Both the Paper bridge and the Fabric
// interop layer route dispatchViewManagerCommand by looking the manager
// method up by exported name and PREPENDING the view's tag — without it the
// command never reaches the view (the old reactTag-less externs made every
// iOS command a silent no-op). Command names are unified with Android's
// receiveCommand set (play/pause/seekTo/setVolume/setMuted/setPlaybackRate);
// startPiP/stopPiP are iOS-only (no Android branch).
RCT_EXTERN_METHOD(play:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(pause:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(seekTo:(nonnull NSNumber *)reactTag position:(double)position)
RCT_EXTERN_METHOD(setVolume:(nonnull NSNumber *)reactTag volume:(float)volume)
RCT_EXTERN_METHOD(setMuted:(nonnull NSNumber *)reactTag muted:(BOOL)muted)
// S-mobile-once-12 (finding mobile-once-012): 0.5..3.0 rate arm, clamped
// view-side; mirrors Android's receiveCommand "setPlaybackRate" branch.
RCT_EXTERN_METHOD(setPlaybackRate:(nonnull NSNumber *)reactTag rate:(double)rate)
// P3-S4: Picture-in-Picture
RCT_EXTERN_METHOD(startPiP:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(stopPiP:(nonnull NSNumber *)reactTag)

// S-native-04 (findings mobile-native-027/028): the drop/cleanup hook pair
// for this manager's views. Android gets a manager-level per-view drop
// callback (onDropViewInstance in PhlixPlayerViewManager.kt, releasing the
// view on both drop and detach). RN 0.88 gives the interop-mounted manager
// no per-view drop callback — the Fabric legacy-view adapter signals the
// same drop by removing this manager's paper view from its superview, so
// PhlixPlayerView.swift answers it in the wrapper: an removeFromSuperview()
// override invokes teardown(), the single full-release entry point (player
// pipeline + KVO/notification observers via cleanup(), Picture-in-Picture
// stop, the playerLayer edge, and the shared playback-session deactivation
// via setActive(false, options: notifyOthersOnDeactivation)); deinit runs
// the same teardown for plain dealloc, because the S-native-01 tag registry
// that routes the commands above can pin a recycled view alive with no
// deinit ever firing (finding 027). The session interruption and route-
// change observers are armed per load and stripped by cleanup() — finding
// 028's honest play-state cues live in the Swift file (its session-API
// identifiers are deliberately not spelled out here: this file carries a
// substring ban from the bridge-surface parity pins). No new exported command
// was added on purpose: the JS-visible command surface is pinned 1:1
// against the src/native manifest, and a dispose command that nothing
// dispatches would be dead code of the mobile-native-001 class — release is
// native-lifecycle-driven on both platforms.

@end
