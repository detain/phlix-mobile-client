// ios/LocalPods/PhlixPlayer/PhlixPhotoSaver.m
//
// S-monce-026 (finding mobile-once-027): Obj-C bridge for the Swift
// PhlixPhotoSaver module. Method name + arg order MUST match
// PhlixPhotoSaver.swift, the Android module
// (android/.../photos/PhlixPhotoSaverModule.kt) and src/native/types.ts
// (PhlixPhotoSaverInterface).
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PhlixPhotoSaver, NSObject)

RCT_EXTERN_METHOD(savePhoto:(nonnull NSString *)url
                  fileName:(nonnull NSString *)fileName
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(sharePhoto:(nonnull NSString *)url
                  fileName:(nonnull NSString *)fileName
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
