package com.phlixmobile

import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.Rational
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.phlixmobile.player.PhlixPlayerView
import java.lang.ref.WeakReference

class MainActivity : ReactActivity() {

  override fun getMainComponentName(): String = "PhlixMobile"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  // S-mobile-once-13 (finding mobile-once-031): the player view that opened the
  // floating window, held weakly so the activity can never outlive (or leak)
  // a discarded view. Cleared on every exit edge.
  private var phlixPipOwner: WeakReference<PhlixPlayerView>? = null

  /**
   * S-mnative-008 (finding mobile-native-008): true between the false edge
   * of [onPictureInPictureModeChanged] and the lifecycle signal that lands
   * it. The edge itself proves only that the window stopped being the
   * visible surface — see the docblock on that method for the two exits.
   */
  private var phlixPipExitArmed = false

  /**
   * S-mnative-008: the system's own leave witness ([onUserLeaveHint]) while
   * an exit edge was in flight. Set only from an armed edge, so a Home press
   * that leaves a live floating window alone can never be carried forward to
   * condemn a later expand arrow.
   */
  private var phlixPipUserLeaveWitness = false

  /**
   * S-mnative-008: the activity's own foreground posture, tracked here
   * because the exit edge needs it and Activity.isResumed() is API 28+ while
   * minSdk is 24 (see the note in exitPhlixPictureInPicture).
   */
  private var phlixActivityResumed = false

  /**
   * S-mobile-once-13 (finding mobile-once-031): Android PiP entry — the
   * counterpart of the iOS surface (PhlixPlayerView.swift startPiP, which
   * guards AVPictureInPictureController.isPictureInPictureSupported). PiP
   * needs API 26+ and a device that advertises FEATURE_PICTURE_IN_PICTURE;
   * anything else DECLINES quietly (returns false) instead of throwing — the
   * same unsupported posture iOS shows. The manifest carries the matching
   * android:supportsPictureInPicture declaration for this activity.
   * E3-native UNTESTED: the floating-window behavior itself has never run on
   * a device in this venue — Kotlin compile is CI-gated (Build Android), the
   * same precedent stated in PhlixPlayerView.kt.
   */
  fun enterPhlixPictureInPicture(aspectRatio: Rational, owner: PhlixPlayerView): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    if (!packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return false
    val params = PictureInPictureParams.Builder()
      .setAspectRatio(aspectRatio)
      .build()
    val entered = enterPictureInPictureMode(params)
    // Register the dismissal owner only on a real entry edge.
    phlixPipOwner = if (entered) WeakReference(owner) else null
    return entered
  }

  /**
   * S-mobile-once-13: close the floating window on the stopPiP command.
   * moveTaskToBack dismisses the window on every supported API level; the
   * API 35+ exitPictureInPicture() (restore-to-fullscreen) is deliberately
   * avoided — minSdk is 24 and one posture across all devices is the honest
   * choice while no device exists here to test the other. The view pauses
   * playback itself in stopPiP(); see onPictureInPictureModeChanged for the
   * user-✕ edge.
   */
  fun exitPhlixPictureInPicture() {
    phlixPipOwner = null
    moveTaskToBack(true)
  }

  /**
   * S-mobile-once-13: true while the PiP window IS the app's visible surface.
   * PhlixPlayerView's onHostPause gate reads it: RN fires onHostPause when the
   * activity pauses to float, and the raw M14 pause would silence the window
   * the moment it appeared.
   */
  val isPhlixPictureInPictureActive: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode

  /**
   * S-mobile-once-13 / S-mnative-008 (finding mobile-native-008): the false
   * edge of this hook is the ONLY exit signal the activity gets for "the
   * floating window is gone" — while the window is up the activity is
   * already paused, so RN's onHostPause never fires again and the M14
   * posture (no audio bed behind a closed app) would silently regress.
   *
   * The edge is NOT dismissal evidence by itself, though: tapping the expand
   * arrow fires the SAME false edge, and pausing there silences playback
   * that should have carried on in the bigger surface. The two exits
   * separate on the activity's own posture, which only the lifecycle can
   * tell:
   *
   *  - expand-to-fullscreen — the activity is resumed, or goes resumed
   *    right after the edge (onResume, and no onStop). Playback continues;
   *    the view falls back under RN's ordinary lifecycle.
   *  - user ✕ / swipe-the-window-away — the activity never goes resumed;
   *    the system moves the task (onStop, typically with onUserLeaveHint).
   *    Forward the edge to the owning view, which pauses.
   *
   * The edge can arrive on either side of onResume (the platform's ordering
   * is version-dependent), so it only ARMS the verdict when the posture is
   * still paused; [resolvePhlixPictureInPictureExit] settles it from
   * whichever signal lands first — a resumed posture at the edge itself,
   * [onResume] (expand), or [onStop] (dismissal; stop wins over a pending
   * resume, because an app that stopped has left the foreground).
   */
  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration,
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    if (!isInPictureInPictureMode) {
      if (phlixActivityResumed) {
        // Already back in the fullscreen surface when the callback landed:
        // a dismissal cannot reach a resumed activity, so this is the
        // expand edge. Settle any pending arm as an expansion (no pause)
        // and drop the owner — a stale dismissal hook on a view that keeps
        // playing is what must not survive the expansion.
        resolvePhlixPictureInPictureExit(dismissal = false)
        phlixPipOwner = null
      } else {
        phlixPipExitArmed = true
        phlixPipUserLeaveWitness = false
      }
    }
  }

  override fun onResume() {
    super.onResume()
    phlixActivityResumed = true
    // S-mnative-008: resumed with an exit still armed and no stop in
    // between — the window expanded, it was not dismissed.
    resolvePhlixPictureInPictureExit(dismissal = false)
  }

  override fun onPause() {
    super.onPause()
    // S-mnative-008: the resumed posture ends at the PAUSE, not at the
    // stop. Entering PiP pauses the activity without stopping it (the
    // window is still on screen), so a flag that stayed true across the
    // floating session would read every exit as an expansion — which is
    // the mirror image of the bug this step cures.
    phlixActivityResumed = false
  }

  override fun onStop() {
    super.onStop()
    phlixActivityResumed = false
    // S-mnative-008: stopped while an exit is armed — the task moved and
    // the app left the foreground. Dismissal.
    resolvePhlixPictureInPictureExit(dismissal = true)
  }

  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    // The system's own "user left" witness (Home, back). Recorded only
    // against an armed edge, so it can never condemn a later expand.
    if (phlixPipExitArmed) phlixPipUserLeaveWitness = true
  }

  /**
   * S-mnative-008: render the verdict for the PiP exit edge, exactly once —
   * the arm drops here, so neither the sibling lifecycle signal nor a later
   * edge can double-forward one exit. `dismissal` is the posture evidence;
   * the [onUserLeaveHint] witness is paired with it as the acceptance's
   * belt. Either way the weak owner is dropped: past the false edge the
   * floating window is gone, and on the expand path the view must NOT be
   * left with a stale dismissal hook while it keeps playing fullscreen.
   */
  private fun resolvePhlixPictureInPictureExit(dismissal: Boolean) {
    if (!phlixPipExitArmed) return
    phlixPipExitArmed = false
    val leaveWitness = phlixPipUserLeaveWitness
    phlixPipUserLeaveWitness = false
    if (dismissal || leaveWitness) {
      phlixPipOwner?.get()?.onPhlixPictureInPictureDismissed()
    }
    phlixPipOwner = null
  }
}
