// ios/LocalPods/PhlixPlayer/PhlixDiscovery.m
//
// S-monce-027 (finding mobile-once-028): Obj-C bridge for the Swift
// PhlixDiscovery module. Method name + arg order MUST match
// PhlixDiscovery.swift, the Android module
// (android/.../discovery/PhlixDiscoveryModule.kt) and src/native/types.ts
// (PhlixDiscoveryInterface).
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PhlixDiscovery, NSObject)

RCT_EXTERN_METHOD(runProbe:(nonnull NSString *)requestsJson
                  timeoutMs:(nonnull NSNumber *)timeoutMs
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
