# ios/LocalPods/PhlixPlayer/PhlixPlayer.podspec
Pod::Spec.new do |s|
  s.name         = "PhlixPlayer"
  s.version      = "1.0.0"
  s.summary      = "Native video player for Phlix Mobile"
  s.description  = "AVKit-based video player with HLS support for Phlix Media Server"
  s.homepage     = "https://github.com/detain/phlix-mobile-client"
  s.license      = "MIT"
  s.author       = { "Joe Huss" => "detain@interserver.net" }
  s.platform     = :ios, "15.1"
  s.source       = { :path => "." }
  # The glob already includes PhlixWebAuthn.swift/.m (E10e passkey module),
  # PhlixRandom.swift/.m (M7 CSPRNG module) and PhlixPhotoSaver.swift/.m
  # (S-monce-026 gallery save/share) — no explicit source list to maintain.
  s.source_files = "*.{h,m,swift}"
  s.swift_version = "5.0"
  # AuthenticationServices powers the WebAuthn/passkey ceremony (E10e); AVKit +
  # AVFoundation back the video player; Security provides SecRandomCopyBytes
  # for the device-identity CSPRNG (M7); Photos + UIKit back the photo
  # save-to-gallery / system-share module (S-monce-026); MediaPlayer backs the
  # Now Playing card + remote-command surface (S-mnative-015, finding
  # mobile-native-015 — MPNowPlayingInfoCenter / MPRemoteCommandCenter, the iOS
  # counterpart of Android's media3 session service). All are system
  # frameworks.
  s.frameworks   = "AVKit", "AVFoundation", "AuthenticationServices", "Security", "Photos", "UIKit", "MediaPlayer"
  s.dependency "React-Core"
end
