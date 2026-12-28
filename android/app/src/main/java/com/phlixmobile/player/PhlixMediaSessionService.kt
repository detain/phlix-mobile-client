// android/app/src/main/java/com/phlixmobile/player/PhlixMediaSessionService.kt
package com.phlixmobile.player

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.phlixmobile.MainActivity

/**
 * S-mnative-015 (findings mobile-native-015 / mobile-native-017): the Android
 * media-session surface — lock screen, notification and remote control.
 *
 * Why a SERVICE at all when the player lives in a View: Android's media
 * framework (lock-screen controls, the MediaStyle notification, Android Auto,
 * Assistant, headset/Bluetooth buttons) binds a [MediaSessionService], never a
 * view. media3's service owns the notification posting and the foreground
 * promotion; the one thing it cannot know is WHICH player to expose, because
 * this app's ExoPlayer is created and released by [PhlixPlayerView] (the
 * src-swap and lifecycle laws in that file), not by the service.
 * [PhlixMediaSessionHost] is that rendezvous: one process-wide slot holding the
 * player the session should expose, written only from the main looper (RN view
 * work and Service callbacks both run there, so there is no race to lock — the
 * @Volatile is for visibility, not mutual exclusion).
 *
 * The session's life is EXACTLY the live player's life: [PhlixPlayerView]
 * publishes in initializePlayer() and withdraws in releasePlayer(), so a src
 * swap re-points the session (MediaSession.setPlayer) instead of stacking a
 * session over a released player, and the terminal drop/detach edges take the
 * notification down with the player. Nothing here keeps audio alive on its own:
 * the M14 host-pause posture (PhlixPlayerView.onHostPause) is UNCHANGED by this
 * step, and its revisit remains a separate owner call (noted at that arm).
 *
 * E3-native (UNTESTED in CI): like every native arm in this package, the
 * compile is CI-gated (`:app:compileDebugKotlin` — the android-compile-probe leg
 * S-monce-002 made merge-required) and the behavior is device-verified only;
 * this venue runs no emulator.
 */

/** The onPlaybackEvent names a lock-screen / headset skip mints (JS owns the move). */
internal const val PHLIX_SKIP_NEXT = "skipNext"
internal const val PHLIX_SKIP_PREVIOUS = "skipPrevious"

/**
 * The player the media session exposes: a [ForwardingPlayer] over the live
 * ExoPlayer — every call forwards, so the session drives the real pipeline —
 * with exactly three view-side divergences.
 *
 *  1. METADATA. The title and poster belong to the JS lane: PlayerScreen
 *     resolves them from `GET /api/v1/media/{id}` AFTER the src has already
 *     loaded (M-MOBILE-44), and a signed stream URL is not a title. Writing
 *     them onto the MediaItem would mean re-preparing it — the drop-out
 *     S-mnative-012's no-re-prepare law exists to prevent — for a field the
 *     pipeline never plays. So the wrapper answers [getMediaMetadata] from the
 *     view's stored props layered over the container's own metadata (a muxed
 *     file's embedded title survives; the JS title outranks it). Both the
 *     media3 notification and the lock screen read the PLAYER's metadata, and
 *     [PhlixMediaSessionHost.sessionMetadataChanged] re-posts when a prop
 *     settles.
 *
 *  2. SKIP AVAILABILITY. A single-item playlist has no next, so media3 hides
 *     the skip actions. The JS lane DOES have a successor concept (the music
 *     queue), so [getAvailableCommands] adds the skip commands only while the
 *     queue owns the loaded item — the setNowPlaying payload's flags. An
 *     action that would do nothing is never shown (M-MOBILE-33: a control that
 *     changes nothing is the theater this estate deletes on sight).
 *
 *  3. SKIP EXECUTION. [seekToNext]/[seekToNextMediaItem] (and the previous
 *     pair) cannot advance a one-item playlist, so they mint a
 *     'skipNext'/'skipPrevious' playback event instead — the same
 *     onPlaybackEvent channel the play/pause grammar uses, and PlayerScreen
 *     owns the navigation. Those two names are REQUESTS, not state edges: they
 *     flip no isPlaying mirror and report nothing to the server, so the
 *     S-native-02 grammar law (a 'pause' is a deliberate stop, a stall is not)
 *     is untouched.
 */
internal class PhlixSessionPlayer(
    delegate: Player,
    private val metadataProvider: () -> MediaMetadata,
    private val nextEnabledProvider: () -> Boolean,
    private val previousEnabledProvider: () -> Boolean,
    private val skipRequestProvider: (String) -> Unit,
) : ForwardingPlayer(delegate) {

    override fun getMediaMetadata(): MediaMetadata = metadataProvider()

    override fun getAvailableCommands(): Player.Commands {
        val canSkipNext = nextEnabledProvider()
        val canSkipPrevious = previousEnabledProvider()
        return super.getAvailableCommands().buildUpon()
            .addIf(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, canSkipNext)
            .addIf(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, canSkipPrevious)
            .build()
    }

    override fun hasNextMediaItem(): Boolean = nextEnabledProvider()

    override fun hasPreviousMediaItem(): Boolean = previousEnabledProvider()

    override fun seekToNextMediaItem() = requestSkip(PHLIX_SKIP_NEXT)

    override fun seekToNext() = requestSkip(PHLIX_SKIP_NEXT)

    override fun seekToPreviousMediaItem() = requestSkip(PHLIX_SKIP_PREVIOUS)

    override fun seekToPrevious() = requestSkip(PHLIX_SKIP_PREVIOUS)

    /**
     * A lock-screen/headset skip is a REQUEST the JS lane owns: hand it over and
     * leave the player alone. Forwarding instead would ask a one-item playlist
     * to advance (a silent no-op) or — for seekToPrevious() — rewind 30 s
     * inside the same item, which is not what this button means here.
     */
    private fun requestSkip(eventName: String) {
        if (!skipEnabledFor(eventName)) return
        skipRequestProvider(eventName)
    }

    /** The availability gate, read per direction (the two flags are independent). */
    private fun skipEnabledFor(eventName: String): Boolean = when (eventName) {
        PHLIX_SKIP_NEXT -> nextEnabledProvider()
        PHLIX_SKIP_PREVIOUS -> previousEnabledProvider()
        else -> false
    }
}

/**
 * The rendezvous slot between [PhlixPlayerView] (owns the player) and
 * [PhlixMediaSessionService] (owns the session and its notification).
 * Main-looper only.
 */
internal object PhlixMediaSessionHost {

    /** The player the session should expose, or null while nothing is loaded. */
    @Volatile
    var sessionPlayer: PhlixSessionPlayer? = null
        private set

    /** The live service, or null between onCreate and onDestroy. */
    @Volatile
    private var service: PhlixMediaSessionService? = null

    /** Called by the service in onCreate; it builds its session from [sessionPlayer]. */
    fun attach(service: PhlixMediaSessionService) {
        this.service = service
        service.refreshSession()
    }

    fun detach(service: PhlixMediaSessionService) {
        if (this.service === service) this.service = null
    }

    /**
     * Publish a freshly built player. Starts the service when it is not alive
     * yet, and re-points the live session when it is (the src-swap case — the
     * service outlives a swap by design so the notification does not blink
     * between titles).
     */
    fun publish(context: Context, player: PhlixSessionPlayer) {
        sessionPlayer = player
        val alive = service
        if (alive != null) {
            alive.refreshSession()
            return
        }
        try {
            context.startService(Intent(context, PhlixMediaSessionService::class.java))
        } catch (_: IllegalStateException) {
            // Android 8+ refuses a background service start while the app is
            // not visible. Fail-soft by design: the session is an affordance,
            // never a precondition of watching — playback continues, only
            // without lock-screen integration until the next publish.
            sessionPlayer = null
        }
    }

    /**
     * Retire a player. A release that was already superseded (a swap that
     * published the next player before this one's teardown ran) is ignored, so
     * a late callback can never point the live session at nothing.
     */
    fun withdraw(player: PhlixSessionPlayer) {
        if (sessionPlayer !== player) return
        sessionPlayer = null
        service?.refreshSession()
    }

    /** The view's title/poster/skip props settled: re-read them into the notification. */
    fun sessionMetadataChanged() {
        service?.refreshNotification()
    }
}

/**
 * The media3 session service. Registered in AndroidManifest.xml with the
 * `androidx.media3.session.MediaSessionService` action (what the platform's
 * media controls bind) and `foregroundServiceType="mediaPlayback"` (the type
 * media3 promotes the notification with on Android 14+).
 */
class PhlixMediaSessionService : MediaSessionService() {

    private var session: MediaSession? = null

    override fun onCreate() {
        super.onCreate()
        PhlixMediaSessionHost.attach(this)
    }

    /** Null while nothing is loaded — the platform then refuses the connection. */
    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onDestroy() {
        PhlixMediaSessionHost.detach(this)
        releaseSession()
        super.onDestroy()
    }

    /**
     * Make the session match [PhlixMediaSessionHost.sessionPlayer]: build it
     * over a first player, re-point it across a src swap, and take it down (with
     * the service) when the player is gone. Both halves of the rendezvous call
     * it on the main looper.
     */
    fun refreshSession() {
        val player = PhlixMediaSessionHost.sessionPlayer
        if (player == null) {
            releaseSession()
            stopSelf()
            return
        }
        val existing = session
        if (existing != null) {
            // Re-point, never rebuild: releasing the session here would tear
            // the notification down mid-swap (the blink this avoids).
            if (existing.player !== player) existing.setPlayer(player)
            return
        }
        session = MediaSession.Builder(this, player)
            .setSessionActivity(phlixLaunchPendingIntent(this))
            .build()
            .also { addSession(it) }
    }

    /** Re-post the notification after a metadata or command-set change. */
    fun refreshNotification() {
        val current = session ?: return
        onUpdateNotification(current)
    }

    private fun releaseSession() {
        val current = session ?: return
        session = null
        // Remove BEFORE release: releasing first would leave the service's
        // session list holding a released session (media3's own order).
        removeSession(current)
        current.release()
    }
}

private const val SESSION_ACTIVITY_REQUEST_CODE = 0x5001

/**
 * What a notification/lock-screen tap opens: the app itself. MainActivity is
 * launchMode="singleTask", so a warm app comes forward on the existing task
 * (the deep-link entry law) instead of stacking a second one.
 */
private fun phlixLaunchPendingIntent(context: Context): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    // FLAG_IMMUTABLE is mandatory from API 31 (a mutable PendingIntent handed to
    // the notification manager throws at send time); minSdk 24 means there is no
    // pre-M branch to keep.
    return PendingIntent.getActivity(
        context,
        SESSION_ACTIVITY_REQUEST_CODE,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
}

/**
 * The metadata the session publishes: the container's own answer, overlaid with
 * whatever the JS lane has settled. An empty prop is deliberately NOT written —
 * setTitle("") would blank a muxed file's real title and an empty artworkUri
 * would fail a bitmap load the notification then swallows.
 */
internal fun buildPhlixSessionMetadata(
    container: MediaMetadata,
    title: String,
    artworkUri: String,
): MediaMetadata {
    val builder = container.buildUpon()
    if (title.isNotEmpty()) builder.setTitle(title)
    if (artworkUri.isNotEmpty()) builder.setArtworkUri(Uri.parse(artworkUri))
    return builder.build()
}
