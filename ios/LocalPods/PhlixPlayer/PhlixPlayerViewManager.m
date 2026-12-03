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
// P3-S4: Picture-in-Picture
RCT_EXTERN_METHOD(startPiP:(nonnull NSNumber *)reactTag)
RCT_EXTERN_METHOD(stopPiP:(nonnull NSNumber *)reactTag)

@end
