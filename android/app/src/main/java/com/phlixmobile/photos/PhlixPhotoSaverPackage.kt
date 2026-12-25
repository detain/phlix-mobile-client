// android/app/src/main/java/com/phlixmobile/photos/PhlixPhotoSaverPackage.kt
//
// S-monce-026 (finding mobile-once-027): registration package for the photo
// save/share module — same manual-add pattern as PhlixRandomPackage (this app
// registers its local modules explicitly in MainApplication, not via
// autolinking).
package com.phlixmobile.photos

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class PhlixPhotoSaverPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(PhlixPhotoSaverModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
