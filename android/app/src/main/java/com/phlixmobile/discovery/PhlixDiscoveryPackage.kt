// android/app/src/main/java/com/phlixmobile/discovery/PhlixDiscoveryPackage.kt
//
// S-monce-027 (finding mobile-once-028): registration package for the LAN
// discovery multicast pump — same manual-add pattern as PhlixPhotoSaverPackage
// (this app registers its local modules explicitly in MainApplication, not via
// autolinking).
package com.phlixmobile.discovery

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class PhlixDiscoveryPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(PhlixDiscoveryModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
