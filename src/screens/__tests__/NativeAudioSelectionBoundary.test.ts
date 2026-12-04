/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/NativeAudioSelectionBoundary.test.ts
//
// S407 NAMED-REFUSAL GATE (the honest half of the audio track picker).
//
// PlayerScreen's audio picker persists the viewer's choice to the store and
// states — visibly, via `AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE` — that APPLYING
// it is unsupported, because the native bridge exposes NO audio-selection
// surface. This test does not take that claim on faith: it reads the REAL view
// managers and pins the exact exported surface, so the refusal cannot silently
// rot in EITHER direction:
//   - if someone invents a phantom JS call (e.g. dispatching a 'setAudioTrack'
//     command), the runtime set checks below still show the native side cannot
//     receive it, and the audio test in PlayerScreen.test.tsx proves no such
//     call ships;
//   - if a REAL native audio API ever lands, the set equality goes RED here —
//     that is the tripwire to retire the refusal and wire the effect.
//
// S-native-01 (finding mobile-native-001) converted the command-surface
// certification from pure source-text matching to runtime assertions wherever
// the venue can observe behavior: the command names JS dispatches are checked
// against the RUNTIME PHLIX_PLAYER_COMMANDS surface imported from
// src/native/types.ts, and that surface is checked against the command sets
// parsed from both managers. The plan (P3 PLAY S-native-01) designates the
// remaining source pins as the sanctioned static stand-ins for the device
// command-surface itself — no Xcode/Android-SDK build runs in this venue:
// every RCT_EXTERN_METHOD must take `reactTag:` first (without it Paper and
// the Fabric interop layer can never route the command to the view), and the
// iOS/Android shared command names must be unified (setVolume/setMuted/
// setPlaybackRate — the rate arm joins the shared set at S-mobile-once-12,
// the startPiP/stopPiP pair at S-mobile-once-13).
//
// Bridge evidence (re-verified at S-mobile-once-13):
//   - ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m — 9 RCT props,
//     8 RCT commands (each reactTag:-routed on the manager, names unified with
//     Android — the PiP pair gained its Android arms at S-mobile-once-13);
//     NO selectMediaOption/AVAudioMediaSelectionOption anywhere in the pod.
//   - android/app/src/main/java/com/phlixmobile/player/PhlixPlayerViewManager.kt
//     — @ReactProp set + receiveCommand handles ONLY the pinned names.

import { readFileSync } from 'fs';
import * as path from 'path';
import {
  PHLIX_PLAYER_COMMANDS,
  PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS,
  PHLIX_PLAYER_IOS_ONLY_COMMANDS,
} from '../../native/types';

const IOS_MANAGER = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerViewManager.m',
);
const ANDROID_MANAGER = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'player',
  'PhlixPlayerViewManager.kt',
);
const ANDROID_VIEW = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'player',
  'PhlixPlayerView.kt',
);
const ANDROID_MANIFEST = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
);
const IOS_SWIFT_VIEW = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);

function read(source: string): string {
  try {
    return readFileSync(source, 'utf8');
  } catch {
    throw new Error(
      `S407 bridge pin cannot be measured: ${source} is missing — the refusal test would be vacuous. FAIL LOUD.`,
    );
  }
}

const collect = (src: string, re: RegExp): string[] => {
  const out: string[] = [];
  for (const m of src.matchAll(re)) {
    out.push(m[1]);
  }
  return out;
};

const sortedUnique = (xs: string[]): string[] => [...new Set(xs)].sort();

// Command names as the iOS manager exports them (first selector piece of each
// RCT_EXTERN_METHOD).
const iosCommandNames = (): string[] =>
  sortedUnique(collect(read(IOS_MANAGER), /RCT_EXTERN_METHOD\((\w+)/g));

// Command names the Android manager's receiveCommand actually branches on.
const androidCommandNames = (): string[] => {
  const src = read(ANDROID_MANAGER);
  const handler = src.slice(src.indexOf('override fun receiveCommand'));
  return sortedUnique(collect(handler, /"(\w+)"\s*->/g));
};

// A name is "audio-selection-ish" if it could plausibly switch the played
// audio track. `autoPlay` is a substring trap (`a-uto`) — match whole-ish
// tokens only: audio/audiotrack/mediaoption/switchaudio/selecttrack.
const AUDIO_SELECTION_RE = /audio|mediaoption|switchaudio|selecttrack|audiostream/i;

describe('S407 native bridge surface — the audio refusal is the TRUTH, not an excuse', () => {
  it('iOS exports EXACTLY the pinned props and commands — no audio-selection surface', () => {
    const src = read(IOS_MANAGER);

    expect(sortedUnique(collect(src, /RCT_EXPORT_VIEW_PROPERTY\((\w+)/g))).toEqual(
      [
        'autoPlay',
        'muted',
        'onError',
        'onPlaybackEvent',
        'onProgress',
        'src',
        'startPosition',
        'subtitleUrl',
        'volume',
      ].sort(),
    );
    expect(iosCommandNames()).toEqual(
      [
        'pause',
        'play',
        'seekTo',
        'setMuted',
        'setPlaybackRate',
        'setVolume',
        'startPiP',
        'stopPiP',
      ].sort(),
    );

    // No capture group on AUDIO_SELECTION_RE, so assert absence on the source
    // directly (`autoPlay`/`setVolume` contain no `audio` substring).
    expect(src).not.toMatch(AUDIO_SELECTION_RE);
  });

  it('S-native-01: EVERY iOS RCT_EXTERN_METHOD takes reactTag: first (commands must route to the view)', () => {
    const src = read(IOS_MANAGER);
    const externs = src.match(/RCT_EXTERN_METHOD\([^\n]*\)/g) ?? [];
    // Fail loud if the shape changed so much that the scan finds nothing.
    expect(externs.length).toBeGreaterThan(0);
    for (const extern of externs) {
      expect(extern).toMatch(/^RCT_EXTERN_METHOD\(\w+:\(nonnull NSNumber \*\)reactTag\b/);
    }
  });

  it('iOS Swift view exposes no media-selection API (selectMediaOption et al. are absent)', () => {
    const src = read(IOS_SWIFT_VIEW);
    expect(src).not.toMatch(/selectMediaOption|AVMediaSelectionGroup|AVAudioMediaSelectionOption/);
    // M-MOBILE-02 (review mobile__casualgamer): this arm formerly reused the
    // Kotlin-side AUDIO_SELECTION_RE — a bare /audio/i SUBSTRING ban whose
    // quietness on iOS was incidental (HEAD's Swift had zero audio words).
    // The file now legitimately configures `AVAudioSession` to `.playback`
    // for background/lock-screen audio — session plumbing, not a track
    // selection API. The anti-fakery law is kept on the tokens that would
    // actually fake selection; the Kotlin-side substring pin (autoPlay
    // caveat above) is untouched.
    expect(src).not.toMatch(/switchAudio|selectTrack|setTrackSelection|audioTrack|audioStream|mediaOption/i);
  });

  it('Android @ReactProp set contains NO audio surface (subtitleUrl is the only track prop)', () => {
    const src = read(ANDROID_MANAGER);
    const props = sortedUnique(collect(src, /@ReactProp\(name = "(\w+)"/g));
    expect(props).toEqual(
      ['autoPlay', 'muted', 'src', 'startPosition', 'subtitleUrl', 'volume'].sort(),
    );
    expect(props.filter((p) => AUDIO_SELECTION_RE.test(p) && !/autoPlay/i.test(p))).toEqual([]);
  });

  it('Android receiveCommand handles EXACTLY play|pause|seekTo|setVolume|setMuted|setPlaybackRate|startPiP|stopPiP', () => {
    // S-mobile-once-13 (finding mobile-once-031): the PiP pair gained real
    // Android arms (view.startPiP/stopPiP -> MainActivity PiP entry + the
    // manifest supportsPictureInPicture pin below). No audio-selection
    // surface still exists — the refusal tripwire below stays intact.
    const android = androidCommandNames();
    expect(android).toEqual([
      'pause',
      'play',
      'seekTo',
      'setMuted',
      'setPlaybackRate',
      'setVolume',
      'startPiP',
      'stopPiP',
    ]);
    expect(android.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual([]);
  });

  it('iOS and Android command names are UNIFIED — the sets fully coincide (S-native-01, S-mobile-once-13)', () => {
    const ios = iosCommandNames();
    const android = androidCommandNames();
    // Every Android command exists on iOS under the SAME name — the old
    // updateVolume/updateMuted drift is the defect this pins shut.
    for (const command of android) {
      expect(ios).toContain(command);
    }
    // S-mobile-once-13 landed the last iOS extras (startPiP/stopPiP), so the
    // reverse direction is now closed too: no command exists on iOS that
    // Android cannot receive.
    expect(ios.filter((c) => !android.includes(c)).sort()).toEqual([]);
  });

  // S-mobile-once-13 (finding mobile-once-031) shape leg: the Android PiP arms
  // are not dead-on-arrival — the activity must declare PiP support for
  // enterPictureInPictureMode() to ever take effect. fs-pin (no device here).
  it('AndroidManifest declares supportsPictureInPicture on the main activity', () => {
    const src = read(ANDROID_MANIFEST);
    expect(src).toMatch(/android:supportsPictureInPicture="true"/);
    // The PiP resize must not recreate the activity: the declaration stands
    // with the screen-config configChanges Android requires.
    expect(src).toMatch(/android:configChanges="[^"]*screenSize[^"]*"/);
    expect(src).toMatch(/android:configChanges="[^"]*smallestScreenSize[^"]*"/);
  });

  it('src/native/types.ts declares ONLY commands that exist on the bridges (runtime surface)', () => {
    const declared = Object.values(PHLIX_PLAYER_COMMANDS).sort();
    const onBridges = [...new Set([...iosCommandNames(), ...androidCommandNames()])].sort();
    expect(declared).toEqual(onBridges);
    // The cross-platform subset must equal what BOTH bridges implement.
    expect([...PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => androidCommandNames().includes(c)).sort(),
    );
    // iOS-only extras are honestly labeled — nothing in the typed surface is
    // fabricated (the retired PhlixPlayerInterface module-methods were).
    expect([...PHLIX_PLAYER_IOS_ONLY_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => !androidCommandNames().includes(c)).sort(),
    );
    for (const command of Object.values(PHLIX_PLAYER_COMMANDS)) {
      expect(AUDIO_SELECTION_RE.test(command)).toBe(false);
    }
  });

  it('Android view carries NO track-switch API (only the subtitle side-load)', () => {
    const src = read(ANDROID_VIEW);
    expect(src).not.toMatch(/setAudioTrack|switchAudioTrack|selectTrack|setTrackSelection/i);
    // The subtitle side-load is the OBSERVABLE arm — it must exist, else this
    // file's premise silently changed under S407.
    expect(src).toMatch(/setSubtitleUrl/);
  });

  it('PlayerScreen dispatches ONLY commands the bridges export AND the typed surface declares', () => {
    const screenSrc = read(path.join(__dirname, '..', 'PlayerScreen.tsx'));
    const dispatched = sortedUnique(
      collect(screenSrc, /dispatchPlayerCommand\([^,]+,\s*'(\w+)'/g),
    );
    // Runtime authority 1: the names each bridge actually implements (parsed
    // from the real managers — no hand-maintained accepted-set drift).
    const nativeAccepted = new Set([...iosCommandNames(), ...androidCommandNames()]);
    // Runtime authority 2: the JS typed surface PlayerScreen compiles against.
    const typedSurface = new Set<string>(Object.values(PHLIX_PLAYER_COMMANDS));
    for (const command of dispatched) {
      expect(nativeAccepted.has(command)).toBe(true);
      expect(typedSurface.has(command)).toBe(true);
    }
    expect(dispatched.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual([]);
  });
});
