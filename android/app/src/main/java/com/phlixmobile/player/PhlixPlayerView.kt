// android/app/src/main/java/com/phlixmobile/player/PhlixPlayerView.kt
package com.phlixmobile.player

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.util.Rational
import android.view.LayoutInflater
import android.view.WindowManager
import android.widget.FrameLayout
// M-MOBILE-14 (review mobile__crossfe): migrated from the ARCHIVED
// `com.google.android.exoplayer` v2 coordinates (2.19.1 — last release ever,
// no security fixes) to their maintained successor `androidx.media3` 1.4.1.
// Every API surface this file uses (ExoPlayer.Builder, MediaItem +
// SubtitleConfiguration, Player.Listener + STATE_*, PlaybackException,
// PlayerView.useController, MimeTypes.TEXT_VTT, C.SELECTION_FLAG_DEFAULT)
// is a direct rename in Media3 — no behavior was rewritten. E3-native:
// compile is CI-gated (Build Android), untested on device in this venue.
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.RCTEventEmitter
import com.phlixmobile.MainActivity
import kotlin.math.roundToInt

// S-native-20 (finding mobile-native-037): Media3 error messages can embed the
// failing media URI — and Phlix stream URLs are signed, so the `?exp=…&sig=…`
// query is a delegation credential. The error text crosses the bridge to the
// JS lane and from there to consoles visible via adb logcat / USB debugging,
// so every URL's query (and fragment) is scrubbed before the emit;
// scheme+host+path stay for field diagnosis. Mirror copies of this pattern
// live in DownloadService.ts and PhlixPlayerView.swift — all three move
// together.
private val SIGNED_URL_QUERY = Regex(
    """([a-zA-Z][a-z0-9+.-]*://[^\s"'<>\\^`|{}()\[\]?#]+)[?#][^\s"'<>\\^`|{}()\[\]]*""",
)

class PhlixPlayerView(context: Context) : FrameLayout(context) {
    private var playerView: PlayerView? = null
    private var player: ExoPlayer? = null
    private var currentSrc: String = ""
    private var currentAutoPlay: Boolean = true
    private var currentStartPosition: Double = 0.0
    private var currentVolume: Float = 1.0f
    private var currentMuted: Boolean = false
    // S-mobile-once-12 (finding mobile-once-012): selected playback rate,
    // 0.5..3.0. Stored view-side (like currentVolume) so player recreation
    // in initializePlayer()/updatePlayerState() re-adopts it.
    private var currentPlaybackRate: Float = 1.0f
    // E3-native (UNTESTED in CI): selected subtitle VTT URL, or "" for off.
    // S-mnative-012 (finding mobile-native-012): this field is the INTENT;
    // the live player's text-track selection is written from it by
    // applySubtitleSelection() (and re-armed from it by onTracksChanged), so
    // a switch never rebuilds the pipeline.
    private var currentSubtitleUrl: String = ""
    // S-mnative-012: the subtitle URL the CURRENT MediaItem was actually
    // prepared with — the join that separates a live-selectable pick (that
    // sidecar is already on the period, or "" = off) from a sidecar that
    // genuinely still needs loading. Mirrored by every prepare/swap.
    private var preparedSubtitleUrl: String = ""
    // S-mobile-once-14/14b (finding phlix-mobile-once-032): subtitle
    // appearance received via the setSubtitleStyle command. Stored view-side
    // (like currentPlaybackRate) so setupPlayerView() RE-ADOPTS the style
    // when the PlayerView is recreated. subtitleStyleApplied stays false
    // until the user has actually chosen — stock rendering is then untouched
    // (no style is the honest default, same law as the stored-rate arm).
    private var subtitleStyleApplied = false
    private var subtitleTextSizeFraction = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION
    private var subtitleForegroundColor = Color.WHITE
    private var subtitleWindowColor = Color.TRANSPARENT
    // S-monce-001 (finding mobile-once-001): the edge-type constants live on
    // androidx.media3.ui.CaptionStyleCompat — SubtitleView carries no
    // EDGE_TYPE_* members (the v2-era names this file used since the M14
    // rename are what kept :app:compileReleaseKotlin red on master).
    private var subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_NONE
    private var subtitleOffsetFraction = 0f
    // S-monce-049 (finding phlix-mobile-once-066): subtitle render DELAY in
    // seconds (positive = captions paint later; web's law, ±10 s on a 0.1 s
    // grid). Stored view-side and read LAZILY by SubtitleDelayDataSource at
    // every sidecar open, so a change re-stamps on the next load; the JS door
    // (src/native/subtitleDelay.ts) normalizes, this view re-clamps — bridge
    // input is untrusted, same posture as setSubtitleStyle's payload.
    private var currentSubtitleDelaySeconds: Double = 0.0
    // S-mobile-once-10b (finding mobile-once-010): selected audio rendition by
    // PER-TYPE ordinal index (the server's media_a{index}.m3u8 numbering — the
    // wire AudioTrack.index), or null for "no manual pick" (let Media3's
    // default/auto-select rules stand). Stored view-side like
    // currentPlaybackRate; re-applied on every onTracksChanged because
    // prepare()/re-prepare() rebuild the TrackGroups a stale override would
    // point at. Cleared on genuine src change (per-title scoping law —
    // PlayerScreen resets its rails on every load).
    private var currentAudioTrackIndex: Int? = null

    // S-mobile-once-55b (finding phlix-mobile-once-056): selected aspect stance
    // as a Media3 resize mode, stored view-side like currentPlaybackRate.
    // RESIZE_MODE_FIT == PlayerView's own default == the implicit behavior
    // both players had before this arm existed.
    private var currentAspectRatioMode: Int = AspectRatioFrameLayout.RESIZE_MODE_FIT

    // S-mnative-010 (finding mobile-native-010): whether THIS view has an
    // active window screen-brightness override. Android's arm is window-
    // scoped, so the honest undo is not a captured value (iOS's law) but the
    // inherit sentinel — BRIGHTNESS_OVERRIDE_NONE (-1). The flag keeps
    // releasePlayer() from clearing an override it never set: a pre-existing
    // window attribute (e.g. one the Activity itself wrote) survives, and a
    // second release is a no-op.
    private var brightnessOverrideActive = false

    // S-mnative-015 (finding mobile-native-015): the now-playing surface's
    // JS-supplied state. The title and poster are resolved by PlayerScreen from
    // GET /api/v1/media/{id} AFTER the signed stream URL is already loaded
    // (M-MOBILE-44), so the MediaItem cannot carry them and the session reads
    // them from here instead — stored view-side like currentVolume, because of
    // the S-native-02 prop-order law: setNowPlaying can settle BEFORE setSrc, so
    // the next player must adopt the intent that is already held. The two skip
    // flags are the queue verdict (only the JS lane knows a successor exists);
    // an unavailable direction is never advertised, so the lock screen shows no
    // dead button (M-MOBILE-33).
    private var sessionTitle: String = ""
    private var sessionArtworkUri: String = ""
    private var mediaSkipNextEnabled = false
    private var mediaSkipPreviousEnabled = false
    // The wrapper the session exposes for the CURRENT player — the handle the
    // terminal release paths hand back to PhlixMediaSessionHost.
    private var sessionPlayer: PhlixSessionPlayer? = null

    // Event callbacks — declared here and WIRED IN init{} BELOW to the RN
    // bridge (S-native-05 r1 CRITICAL: they were invoked by emitProgress and
    // the player listener but never assigned, so the dispatch leg never
    // existed — r1 verdict reviews/exec/issues/S-native-05-r1.md). The map
    // payload keys
    // currentTime/duration/event/error are the JS contract
    // (src/native/types.ts onProgress/onPlaybackEvent/onError) — no renames.
    var onPlaybackEvent: ((WritableMap) -> Unit)? = null
    var onProgress: ((WritableMap) -> Unit)? = null
    var onError: ((WritableMap) -> Unit)? = null

    // S-native-05 (finding mobile-native-018): the tick used to re-post
    // unconditionally once setSrc started it — waking the main looper every
    // second for the life of the view while paused, buffering or ended. The
    // re-post now sits inside the isPlaying gate; onIsPlayingChanged is the
    // sole arm/disarm point for the loop.
    private val progressRunnable = object : Runnable {
        override fun run() {
            player?.let { p ->
                if (p.isPlaying) {
                    emitProgress(p)
                    handler.postDelayed(this, 1000)
                }
            }
        }
    }

    /**
     * S-native-05: single source for the progress payload — the 1 Hz tick and
     * the per-seek emission in seekTo() both use it.
     */
    private fun emitProgress(p: ExoPlayer) {
        val map = Arguments.createMap().apply {
            putDouble("currentTime", p.currentPosition / 1000.0)
            putDouble("duration", p.duration.coerceAtLeast(0) / 1000.0)
        }
        onProgress?.invoke(map)
    }

    private val handler = android.os.Handler(android.os.Looper.getMainLooper())

    /**
     * S-native-05 r1 CRITICAL cure: deliver a direct event to the RN JS
     * layer through the legacy RCTEventEmitter module. The event names are
     * the 'topX' keys exported by PhlixPlayerViewManager
     * .getExportedCustomDirectEventTypeConstants(); the installed
     * react-native 0.88.1 resolves each key's registrationName to the onX
     * React prop (interop receiveEvent -> InteropEvent(name, params,
     * surfaceId, viewTag); JS dispatch resolves direct events ONLY via
     * {topX -> {registrationName: 'onX'}} — the same canonical shape as
     * SwipeRefreshLayoutManager's "topRefresh"/"onRefresh"). reactTag is
     * this View's id, what RN's own shipped components pass as the tag for
     * bridgeless interop events (ReactImageView passes `id`,
     * SwipeRefreshLayoutManager passes `view.id`). Main-thread dispatch is
     * kept: ExoPlayer's listener runs on the app looper, and anything
     * arriving off-main is re-posted to the main handler first.
     */
    private fun dispatchDirectEvent(eventName: String, params: WritableMap) {
        val reactContext = context as? ReactContext ?: return
        val emitter = reactContext.getJSModule(RCTEventEmitter::class.java) ?: return
        val reactTag = id
        if (android.os.Looper.myLooper() === android.os.Looper.getMainLooper()) {
            emitter.receiveEvent(reactTag, eventName, params)
        } else {
            handler.post { emitter.receiveEvent(reactTag, eventName, params) }
        }
    }

    // M14: declared BEFORE init{} — Kotlin member initializers run in source
    // order, and the init block registers this listener.
    private val lifecycleListener = object : LifecycleEventListener {
        override fun onHostResume() {
            // Manual resume only: returning to the app must not auto-play.
        }

        override fun onHostPause() {
            // S-mobile-once-13 (finding mobile-once-031): entering PiP pauses
            // the ACTIVITY (the floating window shows the same surface), and
            // RN delivers onHostPause for it — the raw M14 pause would silence
            // the window the moment it appeared. While the PiP window is up
            // the pause is deferred; BOTH exit edges pause explicitly instead
            // (stopPiP below, and the user-✕ path via
            // MainActivity.onPictureInPictureModeChanged), so the M14 posture
            // — no audio bed behind a closed app — still holds.
            val activity = (context as? ReactContext)?.currentActivity
            if (activity is MainActivity && activity.isPhlixPictureInPictureActive) return
            player?.pause()
        }

        override fun onHostDestroy() {
            releasePlayer()
        }
    }

    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> {
                    val map = Arguments.createMap().apply {
                        putString("event", "ready")
                    }
                    onPlaybackEvent?.invoke(map)
                }
                Player.STATE_ENDED -> {
                    val map = Arguments.createMap().apply {
                        putString("event", "ended")
                    }
                    onPlaybackEvent?.invoke(map)
                }
                Player.STATE_BUFFERING -> {
                    val map = Arguments.createMap().apply {
                        putString("event", "buffering")
                    }
                    onPlaybackEvent?.invoke(map)
                }
                Player.STATE_IDLE -> {
                    // Do nothing
                }
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            // S-native-05 (finding mobile-native-018): the progress tick lives
            // and dies with the playing state — armed here on every transition
            // to playing, disarmed on every pause/buffer/end so an idle view
            // costs zero looper wakeups. removeCallbacks first guarantees
            // exactly one pending tick even if a stale post raced in.
            handler.removeCallbacks(progressRunnable)
            if (isPlaying) {
                handler.post(progressRunnable)
                val map = Arguments.createMap().apply {
                    putString("event", "play")
                }
                onPlaybackEvent?.invoke(map)
            } else if (player?.playWhenReady != true) {
                // S-native-02 (finding mobile-native-026): the blanket else
                // emitted 'pause' on EVERY isPlaying=false edge — including
                // the transient stalls of STATE_BUFFERING and the natural
                // end. JS treats 'pause' as a deliberate stop: it flips the
                // player store, the notification and force-reports
                // paused=true to the server (the resume point), so a stall
                // was masquerading as a user pause and corrupting watch
                // progress. 'pause' now fires only when playback was
                // actually stopped (playWhenReady == false covers the
                // user-pause, the lifecycle onHostPause arm and the JS
                // pause command — all Media3 pause() writes); stall edges
                // stay 'buffering'/'ready' and the terminal edge stays
                // 'ended'. iOS PhlixPlayerView.swift emits 'pause' the same
                // deliberate-way — one cross-platform grammar.
                val map = Arguments.createMap().apply {
                    putString("event", "pause")
                }
                onPlaybackEvent?.invoke(map)
            }
        }

        // S-mobile-once-10b (finding mobile-once-010): re-apply the stored
        // audio ordinal whenever the track set (re)appears — prepare() and
        // setMediaItem() rebuild TrackGroups, so an override written before
        // tracks exist is dropped and one written against an old group must be
        // retargeted. No-op while currentAudioTrackIndex is null.
        // S-mnative-012: the subtitle arm rides the same re-arm law — the
        // stored intent is re-applied as a live selection (never a prepare:
        // applySubtitleSelection's false return is deliberately ignored here,
        // since acting on it would loop through this very callback).
        override fun onTracksChanged(tracks: Tracks) {
            applyAudioTrackOverride()
            player?.let { applySubtitleSelection(it) }
        }

        override fun onPlayerError(error: PlaybackException) {
            // S-native-20: strip signed-URL credentials from the message
            // before it crosses the bridge (see SIGNED_URL_QUERY).
            val message = (error.message ?: "Unknown playback error")
                .let { SIGNED_URL_QUERY.replace(it) { match -> match.groupValues[1] } }
            val map = Arguments.createMap().apply {
                putString("error", message)
            }
            onError?.invoke(map)
        }
    }

    init {
        setupPlayerView()
        // S-native-05 r1 CRITICAL: wire the three callback fields to the
        // bridge. Every invocation site (emitProgress, playerListener) runs
        // on the main looper; dispatchDirectEvent keeps it that way and
        // resolves each 'topX' name against the manager's registered
        // direct-event constants.
        onPlaybackEvent = { map -> dispatchDirectEvent("topPlaybackEvent", map) }
        onProgress = { map -> dispatchDirectEvent("topProgress", map) }
        onError = { map -> dispatchDirectEvent("topError", map) }
        // M14: backgrounding the app used to leave ExoPlayer playing blind (no
        // audio focus, no lifecycle awareness — a video audio bed running behind
        // a closed app, or silently dropped when the OS reclaimed the stream).
        // Pausing on host-pause was the posture every player took WITHOUT a
        // lock-screen surface to pause instead.
        // S-mnative-015 (finding mobile-native-015) retires that premise: a
        // media3 MediaSessionService is now published for every live player
        // (PhlixMediaSessionService.kt), so this hard pause is a CHOICE rather
        // than the absence of an alternative — and the choice stands. This step
        // adds the session surface and changes nothing about what backgrounding
        // does, because letting playback run behind a closed app is a
        // foreground-service + battery posture the owner has not ruled on; the
        // revisit is a separate owner call, the same lane as the iOS auto-PiP
        // ruling (S-mnative-018). The JS 'pause' event still fires through
        // onIsPlayingChanged, so the UI and the notification mirror stay in sync
        // automatically.
        (context as? ReactContext)?.addLifecycleEventListener(lifecycleListener)
    }

    private fun setupPlayerView() {
        playerView = PlayerView(context).apply {
            useController = false
            // S-mobile-once-55b: adopt the stored mode on (re)creation.
            resizeMode = currentAspectRatioMode
            layoutParams = LayoutParams(
                LayoutParams.MATCH_PARENT,
                LayoutParams.MATCH_PARENT
            )
        }
        addView(playerView)
        // S-mobile-once-14/14b: a recreated PlayerView re-adopts the stored
        // appearance (no-op until the user has chosen one).
        applySubtitleStyle()
    }

    private fun initializePlayer() {
        if (player != null) return

        player = ExoPlayer.Builder(context)
            // S-monce-049 (finding phlix-mobile-once-066): the subtitle
            // delay is applied at LOAD time by a WebVTT re-stamping data
            // source (SubtitleDelayDataSource.kt — the cue-stamp twin of
            // web's captionRenderTime window law). Non-VTT loads — the
            // video container, HLS playlists/segments, audio — pass
            // through byte-for-byte via its DefaultDataSource delegate.
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(context, SubtitleDelayDataSourceFactory(context) {
                    currentSubtitleDelaySeconds
                }),
            )
            // M14 (deferred lane): the builder used to ship the player with NO
            // audio attributes — no AudioFocus handling (media3 defaults to
            // handleAudioFocus=false when unset) and no wake lock, so audio
            // could not duck/be ducked and network streaming had no keep-alive
            // posture. USAGE_MEDIA + focus handling + NETWORK wake mode is the
            // media3-recommended configuration for streaming video.
            .setAudioAttributes(AudioAttributes.DEFAULT, /* handleAudioFocus= */ true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            // S-mnative-015 (finding mobile-native-017): losing the wired
            // headphones or the Bluetooth sink now PAUSES playback on Android —
            // the parity iOS's route-change arm already had
            // (PhlixPlayerView.swift handleAudioSessionRouteChange,
            // .oldDeviceUnavailable). The receiver is media3's own
            // AudioBecomingNoisyManager: it registers ACTION_AUDIO_BECOMING_NOISY
            // for this player and answers it by dropping playWhenReady, so the
            // stop surfaces as the honest 'pause' through
            // onIsPlayingChanged's playWhenReady gate — the S-native-02 grammar
            // needs no exception, because a pulled sink IS a deliberate stop
            // (JS force-reports paused:true, and that is the truth here). The
            // builder flag defaults to FALSE, which is exactly why unplugging
            // used to keep talking to the speaker.
            .setHandleAudioBecomingNoisy(true)
            .build()
            .apply {
                playerView?.player = this
                addListener(playerListener)
            }

        // S-mnative-015 (finding mobile-native-015): put THIS player on the
        // media session (lock screen, notification, remote control). Done after
        // the builder expression settles because the wrapper reads `player`.
        player?.let { publishSessionPlayer(it) }

        updatePlayerState()
    }

    private fun updatePlayerState() {
        player?.let { p ->
            if (currentMuted) {
                p.volume = 0f
            } else {
                p.volume = currentVolume.coerceIn(0f, 1f)
            }
            // S-mobile-once-12: one arm point for volume/muted/rate — the
            // freshly built player adopts all three (Android parity with the
            // iOS wrapper, where didSet/loadVideo re-apply).
            p.playbackParameters = p.playbackParameters.withSpeed(
                currentPlaybackRate.coerceIn(0.5f, 3.0f),
            )
        }
    }

    fun setSrc(src: String) {
        if (src == currentSrc) return
        currentSrc = src
        // S-mobile-once-10b: a genuine source swap starts with no manual audio
        // pick (the rails reset on the JS side too — both halves of the
        // per-title scoping law). Same-src re-entry never reaches here.
        currentAudioTrackIndex = null

        // Clean up existing player
        releasePlayer()

        if (src.isEmpty()) {
            // S-mnative-012: no live item means no prepared sidecar either.
            preparedSubtitleUrl = ""
            return
        }

        // Initialize new player
        initializePlayer()

        player?.setMediaItem(buildMediaItem(src, currentSubtitleUrl))
        player?.prepare()
        // S-mnative-012: mirror what this item was actually prepared with —
        // the join setSubtitleUrl uses to tell a live-selectable pick from a
        // sidecar that still needs loading.
        preparedSubtitleUrl = currentSubtitleUrl

        if (currentAutoPlay) {
            player?.play()
        }

        if (currentStartPosition > 0) {
            // S-mnative-016 (finding mobile-native-016): the resume leg now
            // follows the user-seek law of seekTo() below (S-native-05):
            // every programmatic seek posts exactly one progress frame, so
            // the new position reaches JS at the seek instead of waiting up
            // to a second for the tick — which never comes while paused.
            player?.let { p ->
                p.seekTo((currentStartPosition * 1000).toLong())
                emitProgress(p)
            }
        }

        // S-native-05 (finding mobile-native-018): the progress tick is no
        // longer kicked off here — onIsPlayingChanged arms it when playback
        // actually starts, so a non-autoplay source costs no looper wakeups.
    }

    /**
     * Build a MediaItem, side-loading the selected WebVTT subtitle when present.
     * E3-native (UNTESTED in CI): subtitle side-loading via SubtitleConfiguration
     * has not been exercised on a device/emulator in this environment.
     */
    private fun buildMediaItem(src: String, subtitleUrl: String): MediaItem {
        val builder = MediaItem.Builder().setUri(Uri.parse(src))
        if (subtitleUrl.isNotEmpty()) {
            val subtitle = MediaItem.SubtitleConfiguration.Builder(Uri.parse(subtitleUrl))
                .setMimeType(MimeTypes.TEXT_VTT)
                .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                .build()
            builder.setSubtitleConfigurations(listOf(subtitle))
        }
        return builder.build()
    }

    /**
     * S-mnative-012 (finding mobile-native-012): subtitle switch WITHOUT a
     * full re-prepare — the Android mirror of iOS's applySubtitleSelection
     * (PhlixPlayerView.swift, S-native-03 law: a swap applies to the LIVE
     * item, never a reload).
     *
     * Why the re-prepare is avoided: the old arm rebuilt the MediaItem
     * (setMediaItem + prepare + seekTo) on EVERY toggle, tearing down the
     * whole pipeline for what is, whenever the text track already exists on
     * the live period, a one-line TrackSelectionParameters write. The
     * teardown cost an audible/video drop-out, a STATE_BUFFERING flash, and
     * — worst — extra pause/play frames against the S-native-02 grammar: JS
     * treats 'pause' as a deliberate stop and force-reports it to the server,
     * so a subtitle toggle was masquerading as a user pause and corrupting
     * watch progress.
     *
     * The live arms (applySubtitleSelection): "" hides the text type while
     * the prepared sidecar STAYS on the period (the old code rebuilt the item
     * bare, which forced a second re-prepare on the way back — off/on was
     * always two drop-outs); a pick equal to the prepared sidecar re-enables
     * it; a pick carrying a positional ordinal that indexes an existing text
     * group (muxed/manifest renditions) is a live TrackSelectionOverride.
     * All three arms clear the text override first — buildUpon() preserves
     * an existing TRACK_TYPE_TEXT override and setOverrideForType replaces
     * only an override for the SAME group, so a stale one (from another arm,
     * or from another group on a multi-text-group period) would silently
     * mis-render the very switches that report success (r1 major, r2 minor).
     *
     * Disclosed behavior change: "" is now an ENFORCEMENT, not merely "no
     * sidecar passed". Disabling TRACK_TYPE_TEXT on the stored intent means
     * a video whose embedded renditions carry SELECTION_FLAG_DEFAULT no
     * longer auto-shows them when the user's intent is off — pre-step, ""
     * left default selection free to pick them. Intent-honest, but new.
     *
     * The ordinal arm diverges from applyAudioTrackOverride on purpose:
     * audio takes the FIRST supported group and fails soft when the index
     * is out of its range, while text folds `ordinal < it.length` into the
     * group scan so a too-short leading text group is skipped and a later
     * multi-track group still gets the override (multi-group text is
     * normal; single-group audio is the norm).
     *
     * The prepare cycle below survives ONLY as the last-resort arm for a
     * sidecar URI genuinely absent from the live period: Media3 1.4.1 (the
     * android/app/build.gradle pin) has no live sidecar injection —
     * replaceMediaItem is 1.5+, and that bump is an owner decision, not
     * smuggled into this step.
     */
    fun setSubtitleUrl(subtitleUrl: String) {
        if (subtitleUrl == currentSubtitleUrl) return
        currentSubtitleUrl = subtitleUrl
        val p = player ?: return
        val src = currentSrc
        if (src.isEmpty()) return
        if (applySubtitleSelection(p)) return
        // Last-resort arm (see KDoc): the requested sidecar is not on the
        // live period and 1.4.1 cannot inject one — it has to be loaded.
        val position = p.currentPosition
        p.setMediaItem(buildMediaItem(src, currentSubtitleUrl))
        p.prepare()
        preparedSubtitleUrl = currentSubtitleUrl
        if (position > 0) {
            p.seekTo(position)
        }
    }

    /**
     * Apply the stored subtitle intent to the LIVE player as a pure
     * TrackSelectionParameters write. True when the request was satisfied
     * without touching the MediaItem (the no-re-prepare contract), false when
     * the requested sidecar is not present on the live period and only a
     * load can bring it. Fail-soft like applyAudioTrackOverride: a not-yet-
     * loaded track set changes nothing here — the caller decides, and a
     * stale selection must never break a working player.
     */
    private fun applySubtitleSelection(p: ExoPlayer): Boolean {
        val builder = p.trackSelectionParameters.buildUpon()
        if (currentSubtitleUrl.isEmpty()) {
            // Off: hide the text type; the period keeps whatever sidecar was
            // prepared, so the reverse toggle is churn-free. Clear any text
            // override first (r1 major): buildUpon() PRESERVES an existing
            // TRACK_TYPE_TEXT override, and leaving it parked here would
            // hand the next re-enable arm a stale rendition to inherit.
            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            p.setTrackSelectionParameters(builder.build())
            return true
        }
        builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
        if (currentSubtitleUrl == preparedSubtitleUrl) {
            // The sidecar prepared WITH this item is the requested one:
            // enabling the text type selects it — buildMediaItem side-loads
            // it with C.SELECTION_FLAG_DEFAULT. The override clear is what
            // makes that true (r1 major): after an ordinal pick, re-picking
            // the prepared sidecar must DROP the TrackSelectionOverride or
            // default selection can never reach the sidecar and the player
            // keeps rendering the old rendition while the switch reports
            // success.
            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
            p.setTrackSelectionParameters(builder.build())
            return true
        }
        // Embedded/manifest text renditions: join by the positional ordinal
        // the server embeds in the sidecar path — the same digits iOS's
        // subtitleOrdinal(in:) parses. The audio arm's override SHAPE is
        // mirrored; its group choice is not (see KDoc: text scans for a group
        // long enough to hold the ordinal, audio takes the first).
        val ordinal = subtitleOrdinal(currentSubtitleUrl) ?: return false
        val group = p.currentTracks.groups.firstOrNull {
            it.type == C.TRACK_TYPE_TEXT && it.isSupported && ordinal < it.length
        } ?: return false
        // r2 minor: setOverrideForType replaces only an override for the SAME
        // group, so on a period carrying multiple text groups of differing
        // lengths a straddling pick (an ordinal the scanned group can no
        // longer hold) would park BOTH forced tracks on the parameters at
        // once. Clear first — the same hygiene the off and equality arms
        // carry.
        builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
        builder.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, ordinal))
        p.setTrackSelectionParameters(builder.build())
        return true
    }

    /**
     * Parse the positional subtitle ordinal out of a signed sidecar URL
     * (query stripped): `/subtitles/{index}` (server SubtitleController
     * route) or `/sub-{index}.vtt` (TranscodeManager job-dir naming).
     * Mirror of iOS PhlixPlayerView.swift subtitleOrdinal(in:) — both
     * platforms join the rail on the same digits. Nil when the URL carries
     * neither shape (the caller fails soft).
     */
    private fun subtitleOrdinal(url: String): Int? {
        val path = url.substringBefore('?')
        for (marker in listOf("/subtitles/", "/sub-")) {
            val i = path.lastIndexOf(marker)
            if (i < 0) continue
            val digits = path.substring(i + marker.length).takeWhile { it.isDigit() }
            val value = digits.toIntOrNull() ?: continue
            return value
        }
        return null
    }

    /**
     * S-mobile-once-14/14b (finding phlix-mobile-once-032): apply the user's
     * subtitle appearance — the Android arm of the setSubtitleStyle command
     * (the labeled ANDROID_ONLY roster in src/native/types.ts says why iOS
     * has no twin: AVPlayer's embedded WebVTT layer ships no public styling
     * API). ONE dictionary arrives from JS: fontSizeFraction (text height as
     * a fraction of the video view — already mapped from the picker enum),
     * fontColor (#RRGGBB), backgroundMode (none|shadow|box), offsetFraction
     * (vertical lift, fraction of view height). Embedded-stream styling is
     * switched OFF deliberately: the user's choice outranks the VTT's own
     * CSS — that IS the feature. Views-side re-clamps make a hand-crafted
     * bridge payload untrusted input.
     * E3-native: compile is CI-gated (Build Android), untested on device.
     */
    fun setSubtitleStyle(
        fontSizeFraction: Double,
        fontColor: String,
        backgroundMode: String,
        offsetFraction: Double,
    ) {
        subtitleTextSizeFraction = fontSizeFraction.toFloat().coerceIn(0.02f, 0.25f)
        subtitleForegroundColor = try {
            Color.parseColor(fontColor)
        } catch (_: IllegalArgumentException) {
            Color.WHITE
        }
        // S-monce-001: edge-type constants from CaptionStyleCompat (see the
        // subtitleEdgeType field note) — same values, correct owner class.
        when (backgroundMode) {
            "box" -> {
                subtitleWindowColor = 0xB3000000.toInt() // 70% black window
                subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_NONE
            }
            "shadow" -> {
                subtitleWindowColor = Color.TRANSPARENT
                subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
            }
            else -> {
                subtitleWindowColor = Color.TRANSPARENT
                subtitleEdgeType = CaptionStyleCompat.EDGE_TYPE_NONE
            }
        }
        subtitleOffsetFraction = offsetFraction.toFloat().coerceIn(0f, 0.25f)
        subtitleStyleApplied = true
        applySubtitleStyle()
    }

    private fun applySubtitleStyle() {
        if (!subtitleStyleApplied) return
        val subtitleView = playerView?.subtitleView ?: return
        // S-monce-001 (finding mobile-once-001): the M14 rename moved the
        // imports to androidx.media3 but left this arm on the archived
        // com.google.android.exoplayer2.ui.SubtitleView.Style shape — a
        // nested class that does NOT exist in media3 1.4.1, so
        // :app:compileDebugKotlin/:app:compileReleaseKotlin have been red on
        // master since 49a6234 (CI run 49890404268). Rebuilt against the
        // 1.4.1 javadoc (verified with javap on the pinned media3-ui
        // artifact): the colors and edge type ride a CaptionStyleCompat
        // handed to SubtitleView.setStyle — media3's single style
        // constructor is CaptionStyleCompat(foregroundColor, backgroundColor,
        // windowColor, edgeType, edgeColor, typeface). The three flags the
        // old Style object carried that ARE real media3 SubtitleView setters
        // (setApplyEmbeddedStyles, setApplyEmbeddedFontSizes,
        // setFractionalTextSize) stay as direct calls — dropping them would
        // silently kill the fontSizeFraction picker and let embedded VTT CSS
        // outrank the user's choice, the very feature S-mobile-once-14/14b
        // built. setForegroundColor/setWindowColor/setEdgeType have no
        // SubtitleView twin and fold into the constructor; the fields the old
        // object never set take the values media3's legacy SubtitlePainter
        // derives the v2 appearance from: backgroundColor TRANSPARENT (the v2
        // "unspecified" 0 == no text-background box — the box mode rides
        // windowColor), edgeColor BLACK (v2's unspecified-background shadow
        // law; 1.4.1's SubtitlePainter reads the shadow/outline color from
        // edgeColor, NOT backgroundColor — javap-verified) and
        // Typeface.DEFAULT (the v2 TYPEFACE_NORMAL default).
        subtitleView.setApplyEmbeddedStyles(false)
        subtitleView.setApplyEmbeddedFontSizes(false)
        subtitleView.setFractionalTextSize(subtitleTextSizeFraction)
        subtitleView.setStyle(
            CaptionStyleCompat(
                /* foregroundColor= */ subtitleForegroundColor,
                /* backgroundColor= */ Color.TRANSPARENT,
                /* windowColor= */ subtitleWindowColor,
                /* edgeType= */ subtitleEdgeType,
                /* edgeColor= */ Color.BLACK,
                /* typeface= */ Typeface.DEFAULT,
            ),
        )
        // The vertical offset rides translationY (plain View API — the
        // subtitle layout owns its internal padding). Applied via post{} so
        // the fraction resolves against the MEASURED height; height is 0
        // before first layout, and the next style change or re-adopt fixes it.
        subtitleView.post {
            subtitleView.translationY = -subtitleOffsetFraction * subtitleView.height
        }
    }

    /**
     * S-monce-049 (finding phlix-mobile-once-066): subtitle render-delay arm —
     * the Android half of the mobile twin of web's captionRenderTime law
     * (positive = captions paint later than the audio; the JS door in
     * src/native/subtitleDelay.ts normalizes to ±10 s on a 0.1 s grid, this
     * view re-clamps because bridge input is untrusted — the same posture as
     * setSubtitleStyle's payload). Labeled ANDROID_ONLY in src/native/types.ts
     * because iOS renders subtitles inside AVPlayer's own WebVTT layer, which
     * exposes no public cue-timing API (and its sidecar path is still the
     * TODO(E3-native) seam); PlayerScreen gates the dispatch behind
     * Platform.OS, so no silently-dropped iOS arm exists.
     *
     * The delay executes at sidecar LOAD (SubtitleDelayDataSource re-stamps
     * the cue table when the VTT bytes are read), so a change while a
     * subtitle is on screen re-arms by reloading the current item — the same
     * bounded prepare cycle setSubtitleUrl's last-resort arm already owns.
     * This diverges from S-mnative-012's no-re-prepare law DELIBERATELY and
     * disclosed: that law covers track SELECTION (a TrackSelectionParameters
     * write can never re-read the sidecar), while a delay change is a
     * CONTENT change — the parsed cue table must be rebuilt, and Media3
     * 1.4.1 (the build.gradle pin) has no live sidecar injection
     * (replaceMediaItem is 1.5+; that bump is an owner decision). With the
     * subtitle off there is nothing to re-stamp, so the stored delay simply
     * arms the next load.
     * E3-native: compile is CI-gated (Build Android), untested on device.
     */
    fun setSubtitleDelay(delaySeconds: Double) {
        currentSubtitleDelaySeconds =
            if (!delaySeconds.isFinite()) {
                0.0
            } else {
                delaySeconds.coerceIn(-10.0, 10.0)
            }
        val p = player ?: return
        val src = currentSrc
        // Off, or no live item: the lazily-read provider arms the next load.
        if (src.isEmpty() || currentSubtitleUrl.isEmpty()) return
        val position = p.currentPosition
        p.setMediaItem(buildMediaItem(src, currentSubtitleUrl))
        p.prepare()
        preparedSubtitleUrl = currentSubtitleUrl
        if (position > 0) {
            p.seekTo(position)
        }
    }

    fun setAutoPlay(autoPlay: Boolean) {
        // S-native-02 (finding mobile-native-010): the old arm only played on
        // a true-settle and ignored false entirely — an autoPlay=false that
        // settled AFTER setSrc had already started the player left it playing
        // while the JS props (and the settings store) said it was off; the
        // user's Autoplay toggle silently did nothing to live media. Both
        // halves now apply to the live player. Media3 play()/pause() flip
        // playWhenReady, so the 'play'/'pause' events ride onIsPlayingChanged
        // under the S-native-02 grammar — no direct emission here (that also
        // keeps the false-settle quiet when nothing was playing, since the
        // playWhenReady gate only reports actual stops).
        currentAutoPlay = autoPlay
        val p = player ?: return
        if (autoPlay) {
            p.play()
        } else {
            p.pause()
        }
    }

    fun setStartPosition(startPosition: Double) {
        currentStartPosition = startPosition
        if (player != null && startPosition > 0) {
            // S-mnative-016 (finding mobile-native-016): matches the
            // user-seek law in seekTo() — the settle posts exactly one
            // frame at the seek (ExoPlayer.seekTo is synchronous for
            // currentPosition, so emitProgress reads the committed spot).
            player?.let { p ->
                p.seekTo((startPosition * 1000).toLong())
                emitProgress(p)
            }
        }
    }

    fun setVolume(volume: Float) {
        currentVolume = volume.coerceIn(0f, 1f)
        if (!currentMuted) {
            player?.volume = currentVolume
        }
    }

    fun setMuted(muted: Boolean) {
        currentMuted = muted
        if (muted) {
            player?.volume = 0f
        } else {
            player?.volume = currentVolume.coerceIn(0f, 1f)
        }
    }

    /**
     * S-mobile-once-12 (finding mobile-once-012): playback-rate arm —
     * Media3 playback speed (pitch preserved), clamped to the 0.5..3.0
     * sheet range. Media3 keeps the speed across pause/resume; recreation
     * re-applies it via updatePlayerState().
     */
    fun setPlaybackRate(rate: Double) {
        currentPlaybackRate = rate.toFloat().coerceIn(0.5f, 3.0f)
        player?.let { p ->
            p.playbackParameters = p.playbackParameters.withSpeed(currentPlaybackRate)
        }
    }

    /**
     * S-mobile-once-10b (finding mobile-once-010): audio-rendition switch arm.
     * The single argument is the track's per-type ordinal index — the server
     * numbers audio renditions in the master playlist's single "aud" group as
     * media_a{index}.m3u8 in EXT-X-MEDIA order (TranscodeManager
     * audioGroupRenditionLines), and Media3 exposes that same group's formats
     * in manifest order, so the ordinal is the shared join key. The wire `id`
     * is a media_streams DB uuid that never appears in the manifest.
     */
    fun setAudioTrack(index: Int) {
        currentAudioTrackIndex = index
        applyAudioTrackOverride()
    }

    /**
     * Apply the stored ordinal as a Media3 TrackSelectionOverride on the first
     * supported audio group. Fail-soft by design (iOS parity): no audio group
     * yet (pre-prepare) or an out-of-range ordinal changes nothing — a stale
     * selection must never silence a working player — and onTracksChanged
     * retries once the track set exists.
     */
    private fun applyAudioTrackOverride() {
        val p = player ?: return
        val index = currentAudioTrackIndex ?: return
        val group = p.currentTracks.groups.firstOrNull {
            it.type == C.TRACK_TYPE_AUDIO && it.isSupported
        } ?: return
        if (index < 0 || index >= group.length) return
        p.setTrackSelectionParameters(
            p.trackSelectionParameters.buildUpon()
                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, index))
                .build(),
        )
    }

    /**
     * S-mobile-once-55b (finding phlix-mobile-once-056): the brightness arm.
     * WINDOW-scoped on Android (WindowManager.LayoutParams.screenBrightness
     * over the current Activity's window — the unprivileged ceiling on this
     * platform); iOS's arm writes UIScreen.main.brightness system-wide. The
     * scope divergence is platform-inherent and disclosed, not papered over.
     * Fail-soft: no current activity (headless/teardown) is a no-op.
     * S-mnative-010: a write that lands marks the override active so the
     * terminal release paths can clear it back to inherit.
     */
    fun setBrightness(value: Double) {
        val window = (context as? ReactContext)?.currentActivity?.window ?: return
        val params = window.attributes
        params.screenBrightness = value.toFloat().coerceIn(0f, 1f)
        window.attributes = params
        brightnessOverrideActive = true
    }

    /**
     * S-mnative-010 (finding mobile-native-010): clear a screen-brightness
     * override this view set, back to BRIGHTNESS_OVERRIDE_NONE (-1 = inherit
     * the system level). Android's arm is window-scoped, so the honest undo
     * is the inherit sentinel, not a captured value — that is the mirror of
     * iOS restoring its first-override snapshot (PhlixPlayerView.swift), and
     * the scope divergence is the same disclosed one. Called from the
     * TERMINAL release edges only (onDropViewInstance /
     * onDetachedFromWindow) — the iOS law that teardown() is terminal while
     * cleanup() is per-load, so a mid-session src swap (releasePlayer via
     * setSrc) keeps the viewer's gesture. No-op when nothing was overridden
     * here, so the detach-then-drop double call is safe and a window
     * attribute this view never wrote is never cleared.
     */
    private fun restoreBrightness() {
        if (!brightnessOverrideActive) return
        brightnessOverrideActive = false
        val window = (context as? ReactContext)?.currentActivity?.window ?: return
        val params = window.attributes
        // S-monce-001: the constant lives on WindowManager.LayoutParams, NOT
        // on WindowManager (javap on the platform android.jar: zero
        // BRIGHTNESS_OVERRIDE_* members on the outer interface), so the
        // unqualified reference S-mnative-010 landed here was a second
        // unresolved reference keeping :app:compileDebugKotlin red. Same
        // value (-1 = inherit), correct owner class.
        params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        window.attributes = params
    }

    /**
     * S-mobile-once-55b: aspect arm — maps the AspectMode wire strings onto
     * Media3 resize modes ('fit' -> RESIZE_MODE_FIT letterbox, 'fill' ->
     * RESIZE_MODE_ZOOM aspect-preserving crop, 'stretch' -> RESIZE_MODE_FILL
     * distorted) and stores the choice view-side (recreation law). Unknown
     * modes ignored (fail-soft, iOS parity).
     */
    fun setVideoGravity(mode: String) {
        val resolved = when (mode) {
            "fit" -> AspectRatioFrameLayout.RESIZE_MODE_FIT
            "fill" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            "stretch" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
            else -> return
        }
        currentAspectRatioMode = resolved
        playerView?.resizeMode = resolved
    }

    fun play() {
        player?.play()
    }

    fun pause() {
        player?.pause()
    }

    /**
     * S-mobile-once-13 (finding mobile-once-031): Android PiP entry — mirror
     * of iOS startPiP (PhlixPlayerView.swift, which guards
     * isPictureInPictureSupported). The aspect ratio follows the video size
     * (pixelWidthHeightRatio corrects anamorphic sources); 16:9 is the honest
     * fallback while no video size is known yet. The JS side never throws on
     * unsupported devices — MainActivity.enterPhlixPictureInPicture declines
     * with false (pre-API 26 / no PiP feature), same posture as iOS.
     * E3-native UNTESTED: floating-window behavior has not run on a device in
     * this venue; Kotlin compile is CI-gated (Build Android). The dispatch
     * grammar and bridge surface are pinned by
     * src/screens/__tests__/NativeAudioSelectionBoundary.test.ts.
     */
    fun startPiP() {
        val activity = (context as? ReactContext)?.currentActivity as? MainActivity ?: return
        val videoSize = player?.videoSize
        val aspect = if (videoSize != null && videoSize.width > 0 && videoSize.height > 0) {
            Rational(
                (videoSize.width * videoSize.pixelWidthHeightRatio).roundToInt(),
                videoSize.height,
            )
        } else {
            Rational(16, 9)
        }
        activity.enterPhlixPictureInPicture(aspect, this)
    }

    /**
     * S-mobile-once-13: iOS stopPiP parity (PhlixPlayerView.swift:354-363
     * closes the floating window). moveTaskToBack dismisses the PiP window on
     * every supported API level; playback pauses HERE because a backgrounded
     * PiP host gets no fresh onHostPause (the activity was already paused when
     * it started floating — see MainActivity.onPictureInPictureModeChanged for
     * the user-✕ edge). The real stop surfaces 'pause' through
     * onIsPlayingChanged, so the JS UI and notification mirror stay in sync
     * (M14 grammar, native-026 law).
     */
    fun stopPiP() {
        val activity = (context as? ReactContext)?.currentActivity as? MainActivity ?: return
        activity.exitPhlixPictureInPicture()
        player?.pause()
    }

    /**
     * S-mobile-once-13: called by MainActivity when the user dismisses the
     * floating window (onPictureInPictureModeChanged false — no RN lifecycle
     * event accompanies that edge). Same posture as stopPiP(): pause loudly
     * synced via the player listener.
     */
    fun onPhlixPictureInPictureDismissed() {
        player?.pause()
    }

    fun seekTo(position: Double) {
        player?.let { p ->
            p.seekTo((position * 1000).toLong())
            // S-native-05 (finding mobile-native-018, PLAY R-014): emit one
            // progress event per seek so a scrub while paused — when the 1 Hz
            // tick is intentionally disarmed — still surfaces the new position
            // to the JS UI instead of leaving it stale.
            emitProgress(p)
        }
    }

    fun setPlayerVolume(volume: Float) {
        setVolume(volume)
    }

    fun setPlayerMuted(muted: Boolean) {
        setMuted(muted)
    }

    /**
     * S-mnative-015 (finding mobile-native-015): the now-playing arm — the one
     * dictionary JS holds and the session needs: {title, artworkUri,
     * canSkipNext, canSkipPrevious}. Stored view-side (prop-order law) and
     * pushed to the LIVE session, so a title that resolves after the load still
     * reaches the lock screen and the next title adopts it at build time.
     * Bridge input is untrusted: the strings are used as-is (a title is display
     * text, never a URL this layer dereferences) and the artwork is only ever
     * parsed into a media3 artworkUri the notification's own bitmap loader
     * fetches — the JS lane hands it through absolutizeApiPath, the estate's one
     * server-root choke point.
     */
    fun setNowPlaying(
        title: String,
        artworkUri: String,
        canSkipNext: Boolean,
        canSkipPrevious: Boolean,
    ) {
        val changed = title != sessionTitle ||
            artworkUri != sessionArtworkUri ||
            canSkipNext != mediaSkipNextEnabled ||
            canSkipPrevious != mediaSkipPreviousEnabled
        sessionTitle = title
        sessionArtworkUri = artworkUri
        mediaSkipNextEnabled = canSkipNext
        mediaSkipPreviousEnabled = canSkipPrevious
        if (changed) PhlixMediaSessionHost.sessionMetadataChanged()
    }

    /**
     * Wrap the freshly built player and hand it to the session
     * (PhlixMediaSessionService.kt). The metadata provider reads the CONTAINER's
     * answer at call time and layers the JS props over it, so an embedded HLS/
     * muxed title survives until the server's own name lands.
     */
    private fun publishSessionPlayer(p: ExoPlayer) {
        val wrapper = PhlixSessionPlayer(
            delegate = p,
            metadataProvider = {
                buildPhlixSessionMetadata(p.mediaMetadata, sessionTitle, sessionArtworkUri)
            },
            nextEnabledProvider = { mediaSkipNextEnabled },
            previousEnabledProvider = { mediaSkipPreviousEnabled },
            skipRequestProvider = { eventName -> dispatchSkipRequest(eventName) },
        )
        sessionPlayer = wrapper
        PhlixMediaSessionHost.publish(context.applicationContext, wrapper)
    }

    /**
     * A lock-screen / headset skip is a REQUEST, not a state edge: it rides the
     * existing onPlaybackEvent channel with its own name and mints nothing else
     * — no isPlaying flip, no server report. PlayerScreen owns the navigation
     * (the queue law lives there, and the src swap that follows announces its
     * own honest edges).
     */
    private fun dispatchSkipRequest(eventName: String) {
        val map = Arguments.createMap().apply {
            putString("event", eventName)
        }
        onPlaybackEvent?.invoke(map)
    }

    private fun releasePlayer() {
        handler.removeCallbacks(progressRunnable)
        // S-mnative-015: retire the session's view of this player BEFORE the
        // pipeline goes down, so the notification and any connected controller
        // see the retirement rather than a session pointed at a released
        // player. withdraw() ignores a player the host no longer holds, which is
        // what makes the setSrc order (releasePlayer → initializePlayer →
        // publish) safe: the swap's publish already owns the slot.
        sessionPlayer?.let { PhlixMediaSessionHost.withdraw(it) }
        sessionPlayer = null
        player?.removeListener(playerListener)
        player?.release()
        player = null
        // S-native-05 (finding mobile-native-041): the PlayerView binding
        // clear used to live only in onDropViewInstance — the detach path
        // left the view holding a released ExoPlayer until drop/re-attach.
        // Factored in here so every release path (detach, drop, re-src,
        // host destroy) leaves no released instance bound to the view.
        playerView?.player = null
    }

    fun onDropViewInstance() {
        // Review Minor 1: mirror the detach-side removal. A view dropped
        // WITHOUT ever attaching (screen closed mid-mount) skips
        // onDetachedFromWindow, so without this the lifecycle listener —
        // which holds this view — stayed registered in the ReactContext for
        // the app lifetime (the file's own law at onDetachedFromWindow).
        // RN removes by reference, so calling it after detach already ran is
        // a safe no-op on the normal detach-then-drop order.
        (context as? ReactContext)?.removeLifecycleEventListener(lifecycleListener)
        // S-native-05: the playerView?.player = null leg moved into
        // releasePlayer — the drop path already ran it after releasePlayer();
        // the detach path now runs it too.
        releasePlayer()
        // S-mnative-010: terminal edge — clear any window brightness override
        // this view wrote (see restoreBrightness for the law).
        restoreBrightness()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // M14: the lifecycle listener holds a reference to this view — remove
        // it on detach or the ReactContext outlives every discarded player.
        (context as? ReactContext)?.removeLifecycleEventListener(lifecycleListener)
        releasePlayer()
        // S-mnative-010: the detach-side twin of the drop hook above.
        restoreBrightness()
    }
}
