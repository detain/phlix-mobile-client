import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "PhlixMobile",
      in: window,
      launchOptions: launchOptions
    )

    return true
  }

  // phlix-mobile-native-006 — background-download relaunch handoff.
  //
  // iOS restarts the app when a background URLSession has events to deliver
  // and calls this delegate method, but the old template had no implementation:
  // the relaunch completion handler was dropped on the floor (stalling future
  // relaunches) and nothing re-adopted the finished session's tasks — so
  // downloaded files landed with no map entry and were silently discarded.
  // This method retains the handler inside the pod module (flushed from the
  // pod's urlSessionDidFinishEvents) and triggers session re-adoption.
  //
  // Why a runtime trampoline instead of a call: ios/Podfile only passes
  // `use_frameworks!` when the USE_FRAMEWORKS env is set, so the release build
  // links PhlixPlayer as a plain static library — there is no Swift module to
  // `import`, and every class in the pod is internal. The link is therefore
  // NSClassFromString + a selector STRING, both owned by
  // ios/LocalPods/PhlixPlayer/PhlixDownloader.swift
  // (@objc(PhlixDownloader) + the @objc(handleBackgroundSessionEventsForIdentifier:completionHandler:)
  // static). That string pair is a cross-file contract, pinned to
  // byte-equality by src/__tests__/sNative10BackgroundLaws.gate.test.ts.
  //
  // If either side is missing (the pod was renamed away from the @objc name,
  // stripped, or not linked), there is nothing to hand the handler off to and
  // no session to adopt — calling it immediately is the fail-loud fallback:
  // iOS is released rather than left hanging, and the download state is
  // reported as the honest error (never finished) instead of silently frozen.
  func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    typealias HandlerIMP = @convention(c) (
      AnyObject, Selector, NSString, @escaping @convention(block) () -> Void
    ) -> Void
    let selector = NSSelectorFromString("handleBackgroundSessionEventsForIdentifier:completionHandler:")
    guard
      let cls: AnyClass = NSClassFromString("PhlixDownloader"),
      let method = class_getClassMethod(cls, selector)
    else {
      completionHandler()
      return
    }
    let fn = unsafeBitCast(method_getImplementation(method), to: HandlerIMP.self)
    fn(cls, selector, identifier as NSString, completionHandler)
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}
