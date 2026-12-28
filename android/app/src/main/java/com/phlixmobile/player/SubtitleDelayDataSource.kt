// android/app/src/main/java/com/phlixmobile/player/SubtitleDelayDataSource.kt
package com.phlixmobile.player

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.TransferListener
import java.io.IOException
import kotlin.math.roundToInt

/**
 * S-monce-049 (finding phlix-mobile-once-066): the Android execution point of
 * the subtitle render-delay law.
 *
 * Web applies the delay at render time — `captionRenderTime(mediaTime, delay)`
 * windows the cue list at `t - delay`
 * (`@phlix/ui/src/components/player/captions.ts`, S-ui-once-16). Mobile cannot:
 * cues are painted by Media3's own SubtitleView from the times the VTT parser
 * read, and Media3 1.4.1 (the `android/app/build.gradle` pin) exposes no
 * public per-cue timing hook on the render side — `androidx.media3.textrenderer`
 * is 1.5+, and that bump is an owner decision, not smuggled into this step.
 * So the delay is applied one level down, at the same effect: every cue's
 * [start, end) is shifted by +delay as the sidecar BYTES are read. A cue
 * stamped [s, e) that web paints at `s ≤ t−delay < e` paints from the shifted
 * file at `s+delay ≤ t < e+delay` — the identical render window, computed at
 * load instead of at tick.
 *
 * This is a [DataSource] wrapper installed as the player's media-source
 * DataSource factory, so it sees EVERY load. Only WebVTT documents are
 * rewritten: the first bytes after an optional BOM must spell `WEBVTT` (the
 * spec's required file-signature token), and anything else — the video
 * container, HLS playlists and segments, the audio — passes through byte for
 * byte with the delegate still streaming it.
 *
 * The law itself lives in JS as the single source
 * (`src/native/subtitleDelay.ts`); [VttCueShift] below is its line-for-line
 * Kotlin twin, and `src/__tests__/sMonce049SubtitleDelay.gate.test.ts` pins
 * both against the same fixtures so the two cannot drift.
 * E3-native: compile is CI-gated (Build Android), untested on device here.
 */
class SubtitleDelayDataSourceFactory(
    context: Context,
    private val delaySecondsProvider: () -> Double,
) : DataSource.Factory {
    private val delegateFactory = DefaultDataSource.Factory(context)

    override fun createDataSource(): DataSource =
        SubtitleDelayDataSource(delegateFactory.createDataSource(), delaySecondsProvider)
}

/**
 * Reads through [delegate]; when the response is a WebVTT document, buffers it,
 * re-stamps its cue timings by the delay the provider reports at OPEN time and
 * serves the rewritten bytes. The delay is captured at open because the VTT
 * parser consumes the document once — a mid-stream provider change is picked
 * up by the next load, which is what
 * `PhlixPlayerView.setSubtitleDelay` triggers deliberately.
 */
class SubtitleDelayDataSource(
    private val delegate: DataSource,
    private val delaySecondsProvider: () -> Double,
) : DataSource {

    /** Non-null once a WebVTT document has been read and rewritten. */
    private var rewritten: ByteArray? = null

    /** Read cursor into [rewritten] (rewritten arm) — unused in pass-through. */
    private var cursor: Int = 0

    /** Bytes read past the stream position during the VTT sniff, which the
     * pass-through arm must hand back before delegating again. */
    private var pending: ByteArray = ByteArray(0)
    private var pendingCursor: Int = 0

    /** True once open() has been called and before close(). */
    private var opened: Boolean = false

    /** Headers snapshotted at open: the rewritten arm closes the delegate
     * before media3 finishes querying it, and the delegate's post-close
     * header read would throw — the wrapper answers from this cache. */
    private var headers: Map<String, List<String>> = emptyMap()

    /** The remaining length cap of the current read (C.LENGTH_UNSET = none). */
    private var remaining: Long = C.LENGTH_UNSET.toLong()

    @Throws(IOException::class)
    override fun open(dataSpec: DataSpec): Long {
        // The signature check needs byte 0, so a ranged request is re-opened
        // from 0 and skipped locally afterwards. Sidecar loads are never
        // ranged; this keeps the wrapper honest for any other caller.
        val startAt = if (dataSpec.position == C.POSITION_UNSET.toLong()) 0L else dataSpec.position
        val openSpec =
            if (startAt > 0L) dataSpec.buildUpon().setPosition(0L).build() else dataSpec

        delegate.open(openSpec)
        opened = true
        openUri = delegate.uri
        headers = delegate.responseHeaders

        val probe = ByteArray(SIGNATURE_PROBE_BYTES)
        val probeRead = readUpTo(probe, probe.size)
        val signature = probe.copyOf(probeRead)
        if (!isWebVtt(signature)) {
            // Not a subtitle document: hand the probe bytes back first, then
            // stream straight through the delegate.
            pending = signature
            pendingCursor = 0
            // Skip whatever the caller actually asked to start past.
            if (startAt > 0L) skipFully(startAt)
            remaining = if (dataSpec.length == C.LENGTH_UNSET.toLong()) C.LENGTH_UNSET.toLong() else dataSpec.length
            return remaining
        }

        // WebVTT: read the rest of the document, rewrite it, serve from memory.
        val body = readRest(dataSpec.length)
        val document = String(signature + body, Charsets.UTF_8)
        val shifted = VttCueShift.shift(document, delaySecondsProvider())
        closeDelegateQuietly()

        var bytes = shifted.toByteArray(Charsets.UTF_8)
        if (startAt > 0L) {
            bytes = if (startAt >= bytes.size) ByteArray(0) else bytes.copyOfRange(startAt.toInt(), bytes.size)
        }
        if (dataSpec.length != C.LENGTH_UNSET.toLong() && bytes.size > dataSpec.length) {
            bytes = bytes.copyOf(dataSpec.length.toInt())
        }
        rewritten = bytes
        cursor = 0
        remaining = bytes.size.toLong()
        return remaining
    }

    @Throws(IOException::class)
    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val served = rewritten
        if (served != null) {
            if (length == 0) return 0
            if (cursor >= served.size) return DataReader.RESULT_END_OF_INPUT
            val n = minOf(length, served.size - cursor)
            System.arraycopy(served, cursor, buffer, offset, n)
            cursor += n
            return n
        }
        if (pendingCursor < pending.size) {
            val n = minOf(length, pending.size - pendingCursor)
            System.arraycopy(pending, pendingCursor, buffer, offset, n)
            pendingCursor += n
            return n
        }
        return delegate.read(buffer, offset, length)
    }

    override fun getUri(): android.net.Uri {
        // The rewritten arm closes the delegate inside open(); a delegate's
        // uri accessor is unspecified after close (DefaultHttpDataSource
        // nulls it), so the wrapper answers from the spec it was opened with.
        return openUri ?: delegate.uri
    }

    override fun getResponseHeaders(): Map<String, List<String>> = headers

    private var openUri: android.net.Uri? = null

    override fun addTransferListener(transferListener: TransferListener) {
        delegate.addTransferListener(transferListener)
    }

    @Throws(IOException::class)
    override fun close() {
        rewritten = null
        cursor = 0
        pending = ByteArray(0)
        pendingCursor = 0
        openUri = null
        headers = emptyMap()
        remaining = C.LENGTH_UNSET.toLong()
        if (opened) {
            opened = false
            delegate.close()
        }
    }

    /** Read into [target] until full or EOF, returning how many bytes landed. */
    private fun readUpTo(target: ByteArray, want: Int): Int {
        var total = 0
        while (total < want) {
            val n = delegate.read(target, total, want - total)
            if (n == DataReader.RESULT_END_OF_INPUT || n <= 0) break
            total += n
        }
        return total
    }

    /** Drain the remainder of the document (bounded by [length] when set). */
    private fun readRest(length: Long): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val cap = if (length == C.LENGTH_UNSET.toLong()) Long.MAX_VALUE else length
        val chunk = ByteArray(DEFAULT_READ_BUFFER_SIZE)
        var read = 0L
        while (read < cap) {
            val want = minOf(chunk.size.toLong(), cap - read).toInt()
            val n = delegate.read(chunk, 0, want)
            if (n == DataReader.RESULT_END_OF_INPUT || n <= 0) break
            out.write(chunk, 0, n)
            read += n
        }
        return out.toByteArray()
    }

    /** Pass-through arm: move the stream forward [bytes] without keeping them. */
    private fun skipFully(bytes: Long) {
        var left = bytes
        val chunk = ByteArray(DEFAULT_READ_BUFFER_SIZE)
        while (left > 0) {
            val want = minOf(chunk.size.toLong(), left).toInt()
            val n = read(chunk, 0, want)
            if (n == DataReader.RESULT_END_OF_INPUT || n <= 0) return
            left -= n
        }
    }

    private fun closeDelegateQuietly() {
        if (opened) {
            opened = false
            try {
                delegate.close()
            } catch (_: IOException) {
                // The document is already in memory; a close failure has no
                // effect on what this read serves.
            }
        }
    }

    private companion object {
        /** Optional 3-byte BOM + the 6-byte `WEBVTT` signature token. */
        const val SIGNATURE_PROBE_BYTES = 9
    }
}

/** True when [head] is a WebVTT document's opening bytes (BOM tolerated). */
internal fun isWebVtt(head: ByteArray): Boolean {
    var i = 0
    if (head.size >= 3 &&
        head[0].toInt() and 0xFF == 0xEF &&
        head[1].toInt() and 0xFF == 0xBB &&
        head[2].toInt() and 0xFF == 0xBF
    ) {
        i = 3
    }
    val token = "WEBVTT".toByteArray(Charsets.UTF_8)
    if (head.size - i < token.size) return false
    for (j in token.indices) {
        if (head[i + j] != token[j]) return false
    }
    return true
}

/**
 * The Kotlin twin of `shiftVttCueStamps` / `normalizeSubtitleDelaySeconds` in
 * `src/native/subtitleDelay.ts`. Same window, same grid, same line grammar,
 * same canonical `hh:mm:ss.mmm` output, same clamp-at-0 — the gate test drives
 * both against one fixture set.
 */
object VttCueShift {

    /** Web's ±10 s stepper window (S-ui-once-16). */
    const val MAX_SECONDS = 10.0
    const val STEP_SECONDS = 0.1

    // The `[\s\S]*` tail is load-bearing, not stylistic: `.` does not match
    // \r in java.util.regex either, so a bare `(.*)` would capture the
    // settings column and DROP the trailing \r on a CRLF document. The JS
    // twin in src/native/subtitleDelay.ts carries the identical tail — the
    // grammar parity is pinned by sMonce049SubtitleDelay.gate.test.ts (1).
    private val CUE_TIMING_LINE = Regex(
        """^(\s*)(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)(\s*-->\s*)(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)([\s\S]*)""",
    )

    fun normalizeDelaySeconds(raw: Double): Double {
        if (!raw.isFinite()) return 0.0
        val clamped = raw.coerceIn(-MAX_SECONDS, MAX_SECONDS)
        return (clamped * 10).roundToInt() / 10.0
    }

    fun shift(text: String, delaySeconds: Double): String {
        val shiftMs = (normalizeDelaySeconds(delaySeconds) * 1000).roundToInt()
        if (shiftMs == 0) return text
        return text.split('\n').joinToString("\n") { line ->
            val match = CUE_TIMING_LINE.find(line) ?: return@joinToString line
            val (indent, start, arrow, end, rest) = match.destructured
            indent +
                formatStamp(parseStamp(start) + shiftMs) +
                arrow +
                formatStamp(parseStamp(end) + shiftMs) +
                rest
        }
    }

    private fun parseStamp(stamp: String): Long {
        val dot = stamp.indexOf('.')
        val timePart = if (dot < 0) stamp else stamp.substring(0, dot)
        val fracRaw = if (dot < 0) "" else stamp.substring(dot + 1)
        val frac = (fracRaw + "000").substring(0, 3).toLong()
        var seconds = 0L
        for (unit in timePart.split(':')) {
            seconds = seconds * 60 + unit.toLong()
        }
        return seconds * 1000 + frac
    }

    private fun formatStamp(ms: Long): String {
        val total = maxOf(0L, ms)
        val h = total / 3600000
        val m = (total % 3600000) / 60000
        val s = (total % 60000) / 1000
        val f = total % 1000
        return "%02d:%02d:%02d.%03d".format(h, m, s, f)
    }
}
