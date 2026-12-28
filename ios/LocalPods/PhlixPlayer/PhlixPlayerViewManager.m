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
// S-mnative-018 (finding mobile-native-019): the Home-button PiP parity gate —
// true (default) keeps the shipped iOS auto-enter-PiP posture, false pauses on
// background like Android's onHostPause. iOS-only prop: Android exposes no
// auto-enter-PiP-on-background API, so the Settings row is Platform-gated.
RCT_EXPORT_VIEW_PROPERTY(autoPictureInPicture, BOOL)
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
// startPiP/stopPiP mirror Android's receiveCommand branches (S-mobile-once-13,
// PhlixPlayerViewManager.kt).
RCT_EXTERN_METHOD(play:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(pause:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(seekTo:(nonnull NSNumber *)reactTag position:(double)position)
RCT_EXTERN_METHOD(setVolume:(nonnull NSNumber *)reactTag volume:(float)volume)
RCT_EXTERN_METHOD(setMuted:(nonnull NSNumber *)reactTag muted:(BOOL)muted)
// S-mobile-once-12 (finding mobile-once-012): 0.5..3.0 rate arm, clamped
// view-side; mirrors Android's receiveCommand "setPlaybackRate" branch.
RCT_EXTERN_METHOD(setPlaybackRate:(nonnull NSNumber *)reactTag rate:(double)rate)
// S-mobile-once-10b (finding mobile-once-010): audio-rendition switch by the
// track's per-type ordinal INDEX (server media_a{index}.m3u8 numbering — the
// wire DB-uuid id never reaches the manifest), bounds-checked view-side;
// AVPlayer selectMediaOption on the audible group. Mirrors Android's
// receiveCommand "setAudioTrack" branch.
RCT_EXTERN_METHOD(setAudioTrack:(nonnull NSNumber *)reactTag index:(double)index)
// S-mobile-once-55b (finding phlix-mobile-once-056): graduated the staged pair.
// setBrightness takes a 0..1 screen-level override (UIScreen.main.brightness,
// clamped view-side); setVideoGravity takes the AspectMode wire string
// ('fit' | 'fill' | 'stretch'), resolved view-side (AVPlayerLayerVideoGravity;
// unknown modes fail soft). Mirrors Android's receiveCommand
// "setBrightness"/"setVideoGravity" branches.
RCT_EXTERN_METHOD(setBrightness:(nonnull NSNumber *)reactTag brightness:(double)brightness)
RCT_EXTERN_METHOD(setVideoGravity:(nonnull NSNumber *)reactTag gravity:(NSString *)gravity)
// S-mnative-015 (finding mobile-native-015): the now-playing arm — ONE
// dictionary {title, artworkUri, canSkipNext, canSkipPrevious}, the same payload
// Android's receiveCommand "setNowPlaying" branch reads (args.getMap(0)), so the
// JS dispatch is platform-blind. It feeds MPNowPlayingInfoCenter (lock-screen /
// Control Center card) and the MPRemoteCommandCenter skip buttons' enabled
// state; see PhlixNowPlaying in PhlixPlayerView.swift. CROSS_PLATFORM by
// design: unlike the labeled ANDROID_ONLY pair (setSubtitleStyle /
// setSubtitleDelay, which AVPlayer's WebVTT layer cannot honor), the now-playing
// surface has a real iOS implementation, so the name joins
// PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS and the boundary test's iOS command
// roster.
RCT_EXTERN_METHOD(setNowPlaying:(nonnull NSNumber *)reactTag options:(NSDictionary *)options)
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
// stop, the playerLayer edge, and the shared audio-session deactivation via
// setActive(false, options: notifyOthersOnDeactivation)); deinit runs the
// same teardown for plain dealloc, because the S-native-01 tag registry that
// routes the commands above can pin a recycled view alive with no deinit
// ever firing (finding 027). The AVAudioSession interruption and route-
// change notifications (AVAudioSessionInterruptionNotification /
// AVAudioSessionRouteChangeNotification) are armed per load and stripped by
// cleanup(). No new exported command was added on purpose: the JS-visible
// command surface is pinned 1:1 against the src/native manifest, and a
// dispose command that nothing dispatches would be dead code of the
// mobile-native-001 class — release is native-lifecycle-driven on both
// platforms.

@end
