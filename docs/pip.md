# Picture-in-Picture on mobile

Cured finding: **mobile-native-019** (step `phlix-mobile-client__native::S-mnative-018`).

## The divergence, and what it is now

Pressing Home (or otherwise leaving the app) while a video plays behaved
oppositely per platform:

- **iOS** floated the video on screen: the player claimed
  `canStartPictureInPictureAutomaticallyFromInline` unconditionally, so the
  system started picture-in-picture the moment the app left the foreground.
- **Android** silenced it: `PhlixPlayerView.kt`'s `onHostPause` pauses the
  player unless a PiP window is already up, so the same Home press stopped
  playback.

The owner ruling on the row (n22, 2026-12-27 — build-out preference) chose the
**parity-gate** side rather than documentation alone: the shipped iOS posture
stays the **default**, and viewers get a switch.

## The switch

**Settings → Playback → Auto picture-in-picture** (iOS only).

| Position | Home-button behavior |
|----------|----------------------|
| **ON** (default) | The video floats in a system picture-in-picture window — iOS's long-standing behavior, unchanged for existing installs. |
| **OFF** | Playback pauses when the app leaves the foreground — Android's posture. |

The setting is device-local (persisted under `phlix_settings` key
`autoPictureInPicture`, like the subtitle appearance slots — the
`/users/me/settings` wire carries no PiP key and inventing one breaches the
contracts door).

**Why the row is iOS-only:** Android exposes no "auto-enter PiP on background"
API to gate — its pause-on-pause *is* the OFF posture, so an Android row would
be a knob that changes nothing (the M-MOBILE-33 theater doctrine). The JS
prop (`autoPictureInPicture` on the player view) is passed on both platforms;
Android's manager declares no `@ReactProp` for it and React Native drops it
inertly. This is the labeled-divergence shape of
`PHLIX_PLAYER_ANDROID_ONLY_COMMANDS` (`setSubtitleStyle`, `setSubtitleDelay`)
inverted.

The manual PiP controls (`startPiP`/`stopPiP`, the player's PiP button) are
unaffected — the switch gates only the *automatic* entry when leaving the app.

## Where it lives in code

- `ios/LocalPods/PhlixPlayer/PhlixPlayerView.swift` — the
  `@objc var autoPictureInPicture` prop (stored on the view per the
  S-native-02 prop-order law; the `didSet` re-arms a live controller, and
  `loadVideo()` applies the current value on every load, both PiP doors —
  the S-mnative-011 controller-retention shape is unchanged).
- `ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m` — the
  `RCT_EXPORT_VIEW_PROPERTY(autoPictureInPicture, BOOL)` export.
- `src/native/types.ts` — the prop declaration on
  `PhlixPlayerViewProps`.
- `src/stores/useSettingsStore.ts` — the persisted field + setter.
- `src/screens/SettingsScreen.tsx` — the switch row (`Platform.OS === 'ios'`).
- `src/screens/PlayerScreen.tsx` — the prop call site.

Source-shape pins: `src/__tests__/sMnative018HomeButtonPipParity.gate.test.ts`
(the gate battery) and the re-anchored legs of
`src/__tests__/sMnative011PipSurvivesSwap.gate.test.ts` and
`src/screens/__tests__/NativeAudioSelectionBoundary.test.ts` (the iOS prop
roster). NOTE(E3-native): as with every native rendering leg in this repo, the
floating behavior itself is device-verified only — no Xcode/simulator build
runs in this venue.
