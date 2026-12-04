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
   * S-mobile-once-13: the documented Android hook for "the user closed the
   * floating window". The activity is ALREADY paused while floating, so a
   * dismissal produces onStop WITHOUT a fresh onHostPause — RN's lifecycle
   * listener never fires, and the M14 posture (no audio bed behind a closed
   * app) would silently regress. Forward the edge to the owning view.
   */
  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: Configuration,
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    if (!isInPictureInPictureMode) {
      phlixPipOwner?.get()?.onPhlixPictureInPictureDismissed()
      phlixPipOwner = null
    }
  }
}
