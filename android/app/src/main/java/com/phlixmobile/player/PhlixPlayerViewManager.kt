// android/app/src/main/java/com/phlixmobile/player/PhlixPlayerViewManager.kt
package com.phlixmobile.player

import com.facebook.react.bridge.ReadableArray
import com.facebook.react.common.MapBuilder
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class PhlixPlayerViewManager : SimpleViewManager<PhlixPlayerView>() {
    override fun getName(): String = "PhlixPlayerView"

    override fun createViewInstance(reactContext: ThemedReactContext): PhlixPlayerView {
        return PhlixPlayerView(reactContext)
    }

    @ReactProp(name = "src")
    fun setSrc(view: PhlixPlayerView, src: String?) {
        view.setSrc(src ?: "")
    }

    @ReactProp(name = "autoPlay", defaultBoolean = true)
    fun setAutoPlay(view: PhlixPlayerView, autoPlay: Boolean) {
        view.setAutoPlay(autoPlay)
    }

    @ReactProp(name = "startPosition", defaultDouble = 0.0)
    fun setStartPosition(view: PhlixPlayerView, startPosition: Double) {
        view.setStartPosition(startPosition)
    }

    @ReactProp(name = "volume", defaultFloat = 1.0f)
    fun setVolume(view: PhlixPlayerView, volume: Float) {
        view.setVolume(volume)
    }

    @ReactProp(name = "muted", defaultBoolean = false)
    fun setMuted(view: PhlixPlayerView, muted: Boolean) {
        view.setMuted(muted)
    }

    // E3-native (UNTESTED in CI): selected subtitle VTT URL, "" = off.
    @ReactProp(name = "subtitleUrl")
    fun setSubtitleUrl(view: PhlixPlayerView, subtitleUrl: String?) {
        view.setSubtitleUrl(subtitleUrl ?: "")
    }

    override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any>? {
        // S-native-05 r1 CRITICAL (PATH-A lock widening): the previous
        // entries keyed 'onPlaybackEvent'/'onProgress'/'onError' each to
        // {phasedRegistrationNames: {bubbled: <same name>}} — the BUBBLING
        // value shape inside the DIRECT map, with NO registrationName.
        // Verified against the installed react-native 0.88.1: the bridgeless
        // dispatch paths (src/private/renderer/events/dispatchNativeEvent.js
        // and the legacy ReactFabric extractEvents fallback) resolve a
        // direct event's React prop ONLY through config.registrationName, so
        // no dispatched name could ever reach the JS onX handlers — the
        // shape was inert, and UIManagerModuleConstantsHelper
        // .validateDirectEventNames logs it as a contract violation. The
        // canonical form below is what RN's own shipped managers use
        // (SwipeRefreshLayoutManager: "topRefresh" -> "onRefresh") and is
        // what PhlixPlayerView.dispatchDirectEvent emits against. JS prop
        // names are unchanged; only the (never-live) dispatch plumbing moves
        // from broken keys to the resolved 'topX' names.
        return MapBuilder.builder<String, Any>()
            .put("topPlaybackEvent", MapBuilder.of("registrationName", "onPlaybackEvent"))
            .put("topProgress", MapBuilder.of("registrationName", "onProgress"))
            .put("topError", MapBuilder.of("registrationName", "onError"))
            .build()
    }

    override fun receiveCommand(view: PhlixPlayerView, commandId: String, args: ReadableArray?) {
        when (commandId) {
            "play" -> view.play()
            "pause" -> view.pause()
            "seekTo" -> {
                if (args != null && args.size() > 0) {
                    view.seekTo(args.getDouble(0))
                }
            }
            "setVolume" -> {
                if (args != null && args.size() > 0) {
                    view.setVolume(args.getDouble(0).toFloat())
                }
            }
            "setMuted" -> {
                if (args != null && args.size() > 0) {
                    view.setMuted(args.getBoolean(0))
                }
            }
            // S-mobile-once-12 (finding mobile-once-012): 0.5..3.0 rate arm
            // (view-side clamp), iOS PhlixPlayerViewManager.m parity.
            "setPlaybackRate" -> {
                if (args != null && args.size() > 0) {
                    view.setPlaybackRate(args.getDouble(0))
                }
            }
            // S-mobile-once-10b (finding mobile-once-010): audio-rendition
            // switch by the per-type ordinal index (view-side bounds check);
            // iOS PhlixPlayerViewManager.m setAudioTrack extern parity.
            "setAudioTrack" -> {
                if (args != null && args.size() > 0) {
                    view.setAudioTrack(args.getDouble(0).toInt())
                }
            }
            // S-mobile-once-55b (finding phlix-mobile-once-056): graduated the
            // brightness + aspect arms (view-side clamp / fail-soft); iOS
            // PhlixPlayerViewManager.m setBrightness/setVideoGravity externs
            // parity.
            "setBrightness" -> {
                if (args != null && args.size() > 0) {
                    view.setBrightness(args.getDouble(0))
                }
            }
            "setVideoGravity" -> {
                if (args != null && args.size() > 0) {
                    view.setVideoGravity(args.getString(0) ?: "")
                }
            }
            // S-mobile-once-14/14b (finding phlix-mobile-once-032): subtitle
            // appearance — the ANDROID_ONLY arm (the iOS manager has NO
            // twin by honest design; see PHLIX_PLAYER_ANDROID_ONLY_COMMANDS
            // in src/native/types.ts). Single dictionary payload:
            // {fontSizeFraction, fontColor, backgroundMode, offsetFraction};
            // the view re-clamps everything (bridge input is untrusted).
            "setSubtitleStyle" -> {
                val style = if (args != null && args.size() > 0) args.getMap(0) else null
                if (style != null) {
                    view.setSubtitleStyle(
                        style.getDouble("fontSizeFraction"),
                        style.getString("fontColor") ?: "#FFFFFF",
                        style.getString("backgroundMode") ?: "none",
                        style.getDouble("offsetFraction"),
                    )
                }
            }
            // S-monce-049 (finding phlix-mobile-once-066): subtitle render
            // delay — seconds, web's sign law (positive = captions later).
            // ANDROID_ONLY like setSubtitleStyle (src/native/types.ts roster;
            // AVPlayer's WebVTT layer has no public cue-timing API). ONE
            // number argument; the view re-clamps (bridge input is untrusted).
            "setSubtitleDelay" -> {
                if (args != null && args.size() > 0) {
                    view.setSubtitleDelay(args.getDouble(0))
                }
            }
            // S-mnative-015 (finding mobile-native-015): the now-playing arm —
            // ONE dictionary {title, artworkUri, canSkipNext,
            // canSkipPrevious} feeding the media session (lock screen /
            // notification / remote control). CROSS_PLATFORM: iOS takes the
            // same payload into MPNowPlayingInfoCenter + the
            // MPRemoteCommandCenter enabled flags. The view stores it (prop-
            // order law) and re-posts the live session's metadata.
            "setNowPlaying" -> {
                val nowPlaying = if (args != null && args.size() > 0) args.getMap(0) else null
                if (nowPlaying != null) {
                    view.setNowPlaying(
                        nowPlaying.getString("title") ?: "",
                        nowPlaying.getString("artworkUri") ?: "",
                        nowPlaying.getBoolean("canSkipNext"),
                        nowPlaying.getBoolean("canSkipPrevious"),
                    )
                }
            }
            // S-mobile-once-13 (finding mobile-once-031): PiP arms — iOS
            // PhlixPlayerViewManager.m startPiP/stopPiP parity (no args cross
            // the bridge; the view resolves the activity itself). Declared
            // side: MainActivity + the manifest supportsPictureInPicture pin.
            "startPiP" -> view.startPiP()
            "stopPiP" -> view.stopPiP()
        }
    }

    override fun onDropViewInstance(view: PhlixPlayerView) {
        view.onDropViewInstance()
        super.onDropViewInstance(view)
    }
}
