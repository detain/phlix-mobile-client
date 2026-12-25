// android/app/src/main/java/com/phlixmobile/download/PhlixDownloadRegistry.kt
//
// S-native-13 (phlix-mobile-native-012): the download control registry and
// event-gate seam, extracted from PhlixDownloaderModule so the module can
// become a thin bridge facade while the durable download itself runs on a
// WorkManager worker. The worker executes in a context that may outlive (or
// precede) any module instance, so the registry is process-wide by necessity
// — it is the single authority on which generation owns a taskId.
//
// Laws carried forward verbatim from their introduction in the module:
//  - phlix-mobile-native-031: emits gate on the JS listener count
//    (NativeEventEmitter addListener/removeListeners hooks) — frames produced
//    while nothing is observing are dropped, matching iOS `hasListeners`.
//  - phlix-mobile-native-014/015 (S-native-08): generation-owned controls —
//    supersede flags-and-cancels the prior occupant, identity-keyed exits
//    never evict or emit for a slot this control no longer owns, and cancel
//    deliberately keeps the flagged entry registered until the worker's own
//    finally sweeps it.
//  - phlix-mobile-native-036: the containment canonicalization law, shared
//    by the bridge guard (module) and the headless re-validation guard
//    (worker) so both sides of the persisted boundary apply ONE rule.
//  - phlix-mobile-data-007: the cancel lane's owned-byte sweep.
//  - S-native-13 fix1: caller-time supersede at the facade
//    (supersedeRunning — a REPLACE stop alone is unflagged and would fire
//    a spurious EVENT_ERROR on re-issue) and the constraint-queued-window
//    pause bind (pendingPauses, consumed at install).
package com.phlixmobile.download

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import okhttp3.Call
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

internal object PhlixDownloadRegistry {

    // Event names — MUST match DOWNLOAD_EVENTS in src/native/types.ts.
    internal const val EVENT_PROGRESS = "PhlixDownloadProgress"
    internal const val EVENT_COMPLETE = "PhlixDownloadComplete"
    internal const val EVENT_ERROR = "PhlixDownloadError"
    internal const val EVENT_PAUSED = "PhlixDownloadPaused"
    // S-mnative-005 (finding mobile-native-005, RN-003 facet): the explicit
    // constraint channel. A failed foreground promotion used to be a silent
    // swallow (then log-only, S-mnative-033); it now rides a named frame JS
    // can observe. iOS DECLARED this name in supportedEvents but never
    // emits it — a background URLSession has no promotion step.
    internal const val EVENT_CONSTRAINT = "PhlixDownloadConstraint"

    class Control {
        @Volatile var cancelled = false
        @Volatile var paused = false
        @Volatile var downloadedBytes = 0L
        // S-data-02 (phlix-mobile-data-007): the containment-validated
        // destination this control's stream owns. Cancel reads it to unlink
        // what the writer leaves behind — the registry used to be pure
        // flags, so a cancelled task orphaned its `.part` (and, in a
        // rename race, its final file) on disk with no row left to name it.
        @Volatile var destFile: File? = null
        // S-native-08 (phlix-mobile-native-015): the in-flight HTTP call,
        // kept on the control so cancel/replace can break a blocked
        // `input.read` immediately. Before this, the flag was polled only
        // at chunk boundaries — a stalled stream ignored cancel until the
        // 60s read timeout fired.
        @Volatile var call: Call? = null
    }

    // taskId -> control flags for the running download worker.
    private val controls = ConcurrentHashMap<String, Control>()

    // S-native-13 fix1 (MINOR-1): pause intent for work that is ENQUEUED
    // BUT NOT STARTED — the NetworkType.CONNECTED constraint queue, a
    // state class the bare-thread era never had. There is no control to
    // flag yet in that window, so the intent parks here and install()
    // binds it; every fresh-intent path (re-issue supersede, JS resume,
    // cancel) clears it. Process-wide by the same necessity as the
    // controls map; nothing about it survives or needs to survive process
    // death (the JS S-native-12 sweep owns row truth after a restart).
    private val pendingPauses: MutableSet<String> = ConcurrentHashMap.newKeySet()

    // Listener gate — Android counterpart to the iOS module's RCTEventEmitter
    // startObserving/stopObserving -> `hasListeners` flag
    // (ios/LocalPods/PhlixPlayer/PhlixDownloader.swift). RN's
    // NativeEventEmitter calls addListener(eventName) once per JS
    // subscription and removeListeners(count) as subscriptions are torn
    // down; counting them here yields the same hasListeners semantics.
    //
    // S-mnative-005 (finding mobile-native-005): the gate stays for
    // ADVISORY frames (progress/paused/constraint) — those are superseded
    // by the next frame or are genuinely transient. TERMINAL frames
    // (COMPLETE/ERROR) no longer die here: emitTerminal() queues them in
    // `pendingTerminals` BEFORE the gated live delivery, and addListener()
    // replays every un-acked frame the moment JS attaches. The drop window
    // (worker settles a row while no JS listener exists — cold boot, or a
    // headless re-drive) used to strand the row 'downloading' forever; an
    // un-acked frame is now un-delivered, not lost. In-memory by the same
    // law as pendingPauses: nothing here survives process death, and after
    // a restart the JS boot reconcile (destination-file existence) owns
    // row truth — the durable half of this finding.
    private val listenerCount = AtomicInteger(0)

    // taskId -> the un-acked terminal frame for it. One frame per taskId:
    // a task settles once (the store's terminal-settle door enforces the
    // same law on the JS side). Replays are idempotent — a redelivered
    // COMPLETE/ERROR lands on an already-settled row and is dropped there.
    private val pendingTerminals = ConcurrentHashMap<String, PendingTerminal>()

    class PendingTerminal(val name: String, val body: WritableMap)

    // The bridge this registry emits through. Set by the module constructor;
    // emits before any ReactContext exists (a headless worker running while
    // no RN instance is attached) drop the frames — the same hasListeners
    // law, taken to its logical end at the process boundary.
    @Volatile
    private var reactContext: ReactApplicationContext? = null

    fun attach(context: ReactApplicationContext) {
        reactContext = context
    }

    fun addListener() {
        listenerCount.incrementAndGet()
        // S-mnative-005: the replay-on-attach leg. Every JS subscription
        // re-offers the un-acked ledger — an over-replay is harmless (the
        // settle door), a missed one is the bug this closes.
        if (listenerCount.get() > 0) {
            replayPendingTerminals()
        }
    }

    private fun replayPendingTerminals() {
        for ((_, frame) in pendingTerminals) {
            emit(frame.name, frame.body)
        }
    }

    fun removeListeners(count: Int) {
        // Decrement by the reported count, floored at zero so a stray
        // removeListeners can never drive the gate negative.
        listenerCount.updateAndGet { (it - count).coerceAtLeast(0) }
    }

    fun emit(name: String, body: WritableMap) {
        // Contract symmetry with iOS (PhlixDownloader.swift emit helper:
        // `guard hasListeners else { return }`). Advisory frames produced
        // while no JS listener is observing are dropped on both platforms;
        // terminal frames reach this only THROUGH emitTerminal, which has
        // already queued them for replay.
        if (listenerCount.get() <= 0) {
            return
        }
        val context = reactContext ?: return
        context
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, body)
    }

    /**
     * S-mnative-005 (finding mobile-native-005): the TERMINAL emit path.
     * Queue the COMPLETE/ERROR frame (keyed by its taskId — a frame with no
     * taskId cannot be acked and is never queued) BEFORE the gated live
     * delivery, then attempt delivery exactly like a normal emit. The frame
     * is retired only by [acknowledgeTerminal], which JS calls after the
     * store has settled the row.
     */
    fun emitTerminal(name: String, body: WritableMap) {
        // Frames this function accepts are built by Arguments.createMap()
        // with a string "taskId" slot; WritableMap extends ReadableMap, so
        // the key reads directly. A frame without a taskId cannot be acked
        // — it skips the queue and keeps its live delivery attempt
        // (queueing is a belt, not a precondition).
        val taskId = body.getString("taskId")
        if (taskId.isNullOrEmpty()) {
            emit(name, body)
            return
        }
        pendingTerminals[taskId] = PendingTerminal(name, body)
        emit(name, body)
    }

    /**
     * S-mnative-005: the ack boundary — JS (DownloadService) calls this
     * once a COMPLETE/ERROR frame has settled the store row. Only then does
     * the frame leave the replay ledger.
     */
    fun acknowledgeTerminal(taskId: String) {
        pendingTerminals.remove(taskId)
    }

    /**
     * S-mnative-005 (RN-003 facet): the constraint emit — advisory by
     * design, NOT queued: a promotion failure with no JS listener means
     * the download may hit background limits, and whichever outcome it
     * reaches (success or a terminal error) is carried durably by the
     * terminal lane above. The frame's job is to make the degradation
     * visible while it matters, not to haunt the replay ledger.
     */
    fun emitConstraint(taskId: String, constraint: String, detail: String) {
        emit(
            EVENT_CONSTRAINT,
            Arguments.createMap().apply {
                putString("taskId", taskId)
                putString("constraint", constraint)
                putString("detail", detail)
            }
        )
    }

    /**
     * S-native-08 (phlix-mobile-native-014) — the pre-thread error arm. A
     * refusal registers no control, so it performs no registry surgery:
     * evicting by id alone could throw out the live control a concurrent
     * re-issue had just registered under this taskId. Emit the existing
     * EVENT_ERROR contract only — JS handleNativeError marks the asking
     * row failed, exactly as before; only the eviction was a bug.
     */
    fun emitError(taskId: String, message: String) {
        // S-mnative-005: a refusal settles the row (JS handleNativeError
        // marks it failed), so it rides the durable terminal lane.
        emitTerminal(EVENT_ERROR, Arguments.createMap().apply {
            putString("taskId", taskId)
            putString("error", message)
        })
    }

    /**
     * Install the worker's control for [taskId], superseding any prior
     * occupant. S-native-08 (phlix-mobile-native-014/015): flag it AND
     * interrupt its HTTP call so a blocked read returns at once instead of
     * trickling bytes that race ours for the same paths. Its slot is
     * deliberately not touched: the map now points at us, and its
     * identity-keyed exit sweeps its own generation, never ours.
     */
    fun install(taskId: String, control: Control) {
        controls[taskId]?.let { prior ->
            prior.cancelled = true
            prior.call?.cancel()
        }
        // S-native-13 fix1 (MINOR-1): a pause armed during the constraint-
        // queued window binds right here — the generation STARTS paused and
        // its first loop check exits with the honest EVENT_PAUSED frame
        // before a single byte is written. The marker is consumed by ANY
        // install for the id: it names the work, not a generation the
        // facade could see.
        control.paused = taskId in pendingPauses
        pendingPauses.remove(taskId)
        controls[taskId] = control
    }

    /**
     * S-native-13 fix1 (MAJOR-2) — caller-time supersede for the facade's
     * re-issue path, restoring the base-era law (81076d50: startDownload
     * synchronously marked the prior control cancelled and interrupted its
     * Call on the JS caller thread BEFORE the new generation began). The
     * WorkManager carrier dropped that marking: REPLACE stops the prior
     * generation only through onStopped, which interrupts WITHOUT the flag
     * — unmarked, the superseded stream failure fell through the catch as
     * a spurious EVENT_ERROR for the taskId the replacement was about to
     * drive (JS handleNativeError failed a live row, pumped the queue, and
     * re-appeared only at the next frame). Mark here at enqueue time;
     * install() stays as the worker-start backstop. NO eviction (the
     * flagged control dies by its own worker's finally — native-015) and
     * NO byte sweep (the replacement resumes from the .part the prior
     * generation left; only the cancel lane sweeps). The queue-window
     * pause marker dies too: a re-issue is a fresh intent.
     */
    fun supersedeRunning(taskId: String) {
        pendingPauses.remove(taskId)
        controls[taskId]?.let { prior ->
            prior.cancelled = true
            prior.call?.cancel()
        }
    }

    /**
     * S-native-08 (phlix-mobile-native-014) — identity probe for the
     * taskId-keyed registry. TaskIds are re-issued: a resume re-drives
     * startDownload under the same id, and from that moment the slot
     * answers about a DIFFERENT download. A worker asking "is my slot
     * still mine" must compare against its own control — reference
     * equality is the one thing a supersede can never fake.
     */
    fun ownsSlot(taskId: String, control: Control): Boolean = controls[taskId] === control

    /** Identity-keyed two-argument remove — the law from S-native-08. */
    fun removeIfOwned(taskId: String, control: Control): Boolean =
        controls.remove(taskId, control)

    /**
     * S-native-08 (phlix-mobile-native-014) — the in-worker error arm. The
     * exit is identity-keyed: a superseded worker neither evicts the
     * generation that took its slot nor emits a taskId-keyed error for a
     * download it no longer owns — the replacement's own frames carry the
     * row. Returns whether the caller's slot was actually closed.
     */
    fun finishError(taskId: String, control: Control, message: String) {
        if (!removeIfOwned(taskId, control)) {
            return
        }
        // S-mnative-005: terminal verdict — queued for replay until JS
        // acks it, then delivered like every gated frame before.
        emitTerminal(EVENT_ERROR, Arguments.createMap().apply {
            putString("taskId", taskId)
            putString("error", message)
        })
    }

    /**
     * S-native-08 — pause the live control. S-native-13 fix1 (MINOR-1):
     * with WorkManager the generation can also be enqueued-not-started
     * (the CONNECTED-constraint queue), where there is no control to flag;
     * the pause arms a pending marker consumed by install() instead of
     * being silently dropped. The row keeps showing 'downloading' until
     * the worker actually wakes and exits with the real EVENT_PAUSED frame
     * — the wait is the queue's own semantics, and the user's intent is
     * preserved rather than lost. Returns whether a live control took the
     * flag directly (the facade ignores it; the marker arm is the point).
     */
    fun pause(taskId: String): Boolean {
        val control = controls[taskId]
        if (control != null) {
            control.paused = true
            return true
        }
        pendingPauses.add(taskId)
        return false
    }

    fun resume(taskId: String) {
        // Resume is driven by the JS layer re-issuing startDownload with the
        // resumeOffset; no-op here beyond clearing a lingering pause flag.
        // S-native-13 fix1 (MINOR-1): also disarm a queue-window marker, so
        // a resume racing a not-yet-started generation is not swallowed by
        // the install-time bind.
        pendingPauses.remove(taskId)
        controls[taskId]?.paused = false
    }

    /**
     * S-native-08 (phlix-mobile-native-015): cancel marks the intent and
     * interrupts the blocked read through the stored Call so the exit is
     * immediate rather than timeout-paced. The flagged control STAYS
     * registered until the worker itself leaves (its finally is the
     * sweeper) — evicting here is what used to make the worker's
     * cancel-induced read failure look up an empty slot and fire a
     * spurious EVENT_ERROR for a task the user had just cancelled.
     * Returns the control so the caller can sweep its owned bytes (and the
     * facade can note the worker never started when it returns null).
     */
    fun cancel(taskId: String): Control? {
        // S-native-13 fix1 (MINOR-1): the queue-window pause marker dies
        // with the cancel too — the JS row is gone, and a future re-issue
        // under this id is a fresh intent, not the old one waking paused.
        pendingPauses.remove(taskId)
        val control = controls[taskId] ?: return null
        control.cancelled = true
        control.call?.cancel()
        return control
    }

    /**
     * S-data-02 (phlix-mobile-data-007) — the cancel lane's own byte sweep.
     * dest arrives containment-validated (it is the startDownload guard's
     * result); both candidates go: the `.part` the stream writes into (the
     * normal case) and the final path (the rename-vs-cancel race). A
     * missing file is success; a delete failure is never re-thrown into the
     * bridge — the cancel contract is the flag + the row, the sweep is the
     * honesty tax on top.
     */
    fun unlinkOwned(dest: File) {
        try {
            val part = File(dest.path + ".part")
            if (part.exists()) {
                part.delete()
            }
            if (dest.exists()) {
                dest.delete()
            }
        } catch (e: Exception) {
            // Swallowed by design — see the doc comment.
        }
    }

    /**
     * phlix-mobile-native-036 — path containment. Canonicalizes the
     * supplied bridge path and returns it as a File only when it resolves
     * under documents root (`filesDir`, published to JS as `documentsPath`);
     * null fail-closes, including the root itself and an empty/unreadable
     * root. Root and candidate both go through `File.canonicalFile`, so
     * lexical (`..`) traversal and symlink redirection normalize
     * identically on both sides of the prefix test. The module applies this
     * to every fresh startDownload (the bridge layer); the worker applies
     * it AGAIN to its persisted input on every run, because a headless
     * restart re-drives the task through a path that never passed the
     * bridge guard.
     */
    fun containedDestination(filesRootDir: File?, localPath: String): File? {
        if (localPath.isEmpty()) {
            return null
        }
        val root = try {
            filesRootDir?.canonicalFile
        } catch (e: IOException) {
            null
        } ?: return null
        val candidate = try {
            File(localPath).canonicalFile
        } catch (e: IOException) {
            null
        } ?: return null
        return if (candidate.path.startsWith(root.path + File.separator)) candidate else null
    }
}
