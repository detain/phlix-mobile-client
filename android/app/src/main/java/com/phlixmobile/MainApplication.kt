package com.phlixmobile

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.load
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.soloader.OpenSourceMergedSoMapping
import com.facebook.soloader.SoLoader
import com.phlixmobile.player.PhlixPlayerPackage
import com.phlixmobile.download.PhlixDownloaderPackage
import com.phlixmobile.webauthn.PhlixWebAuthnPackage
import com.phlixmobile.random.PhlixRandomPackage
import com.phlixmobile.photos.PhlixPhotoSaverPackage
import com.phlixmobile.discovery.PhlixDiscoveryPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
        context = applicationContext,
        packageList =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here:
              add(PhlixPlayerPackage())  // Native video player
              add(PhlixDownloaderPackage())  // Native downloader (E4) — WorkManager-backed engine (S-native-13)
              add(PhlixWebAuthnPackage())  // Native WebAuthn / passkeys (E10e)
              add(PhlixRandomPackage())  // CSPRNG bytes for device identity (M7)
              add(PhlixPhotoSaverPackage())  // Photo save-to-gallery + system share (S-monce-026)
              add(PhlixDiscoveryPackage())  // LAN multicast pump for "Nearby servers" (S-monce-027)
            },
    )
  }

  override fun onCreate() {
    super.onCreate()
    SoLoader.init(this, OpenSourceMergedSoMapping)
    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      // If you opted-in for the New Architecture, we load the native entry point for this app.
      load()
    }
  }
}
