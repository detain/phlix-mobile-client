/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/NativeAudioSelectionBoundary.test.ts
//
// S407 NAMED-REFUSAL GATE (the honest half of the audio track picker),
// re-anchored by S-mobile-once-10 (finding mobile-once-010) to the STAGED
// GRADUATION law: the switch command is now PROVISIONED on the typed bridge
// interface (PHLIX_PLAYER_COMMANDS.setAudioTrack, name frozen ahead of the
// native legs) while NEITHER manager implements it, so it must stay enumerated
// in PHLIX_PLAYER_PENDING_COMMANDS and never leave PlayerScreen as a dispatch.
// PlayerScreen still persists the viewer's choice to the store and states —
// visibly, via `AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE` — that APPLYING it is
// unsupported. This test does not take any of that on faith: it reads the REAL
// view managers and pins the exact exported surface, so the staged contract
// cannot silently rot in EITHER direction:
//   - if someone invents a phantom JS call (dispatching 'setAudioTrack' before
//     the arms exist), the pending-roster check above plus the dispatch scan
//     below refuse it, and the audio tests in PlayerScreen.test.tsx prove no
//     such call (or audio-bearing native prop) ships;
//   - when the REAL native audio API lands (S-mobile-once-10b: iOS
//     selectMediaOption / Android setTrackSelectionOverride), the parsed
//     bridge sets change and the declared === live ∪ pending equality goes RED
//     until setAudioTrack graduates (pending roster empties, cross-platform
//     set gains the name) — the tripwire retires the refusal with it.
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
// setPlaybackRate — the rate arm joined the shared set at S-mobile-once-12).
//
// Bridge evidence (re-verified at S-mobile-once-10):
//   - ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m — 9 RCT props,
//     8 RCT commands (each reactTag:-routed on the manager, names unified with
//     Android; startPiP/stopPiP iOS-only); NO selectMediaOption/
//     AVAudioMediaSelectionOption anywhere in the pod.
//   - android/app/src/main/java/com/phlixmobile/player/PhlixPlayerViewManager.kt
//     — @ReactProp set + receiveCommand handles ONLY the pinned names.

import { readFileSync } from 'fs';
import * as path from 'path';
import {
  PHLIX_PLAYER_COMMANDS,
  PHLIX_PLAYER_PENDING_COMMANDS,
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

describe('S407/S-mobile-once-10 native bridge surface — the staged audio contract is the TRUTH, not an excuse', () => {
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

  it('Android receiveCommand handles EXACTLY play|pause|seekTo|setVolume|setMuted|setPlaybackRate', () => {
    const android = androidCommandNames();
    expect(android).toEqual([
      'pause',
      'play',
      'seekTo',
      'setMuted',
      'setPlaybackRate',
      'setVolume',
    ]);
    expect(android.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual([]);
  });

  it('iOS and Android command names are UNIFIED on the shared set (S-native-01)', () => {
    const ios = iosCommandNames();
    const android = androidCommandNames();
    // Every Android command exists on iOS under the SAME name — the old
    // updateVolume/updateMuted drift is the defect this pins shut.
    for (const command of android) {
      expect(ios).toContain(command);
    }
    // The only iOS extras are the PiP pair (Android has no PiP branch).
    expect(ios.filter((c) => !android.includes(c)).sort()).toEqual(['startPiP', 'stopPiP']);
  });

  it('src/native/types.ts declares EXACTLY the live bridge surface ∪ the pending roster', () => {
    const declared = Object.values(PHLIX_PLAYER_COMMANDS).sort();
    const onBridges = [...new Set([...iosCommandNames(), ...androidCommandNames()])].sort();
    const pending = [...PHLIX_PLAYER_PENDING_COMMANDS];

    // S-mobile-once-10 acceptance: the audio-track switch command EXISTS on the
    // typed interface (name frozen for the S-mobile-once-10b native legs).
    expect(declared).toContain('setAudioTrack');

    // Anti-fabrication law (S407) in its staged form: the declared surface is
    // EXACTLY what the bridges live-implement plus the honestly-enumerated
    // pending roster — no third category, nothing invented silently.
    expect(declared).toEqual([...new Set([...onBridges, ...pending])].sort());

    // The pending roster is pinned to its CURRENT frozen contents: the only
    // name waiting on native legs is setAudioTrack (graduating the arms in
    // S-mobile-once-10b MUST retire it here — reddening this equality is the
    // planned tripwire, not a regression).
    expect(pending).toEqual(['setAudioTrack']);
    // ...and a pending name must NOT be half-live: absent from both managers.
    for (const command of pending) {
      expect(iosCommandNames()).not.toContain(command);
      expect(androidCommandNames()).not.toContain(command);
    }

    // The cross-platform subset must equal what BOTH bridges implement
    // (setAudioTrack excluded while pending — dispatchable safety first).
    expect([...PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => androidCommandNames().includes(c)).sort(),
    );
    // iOS-only extras are honestly labeled — nothing in the typed surface is
    // fabricated (the retired PhlixPlayerInterface module-methods were).
    expect([...PHLIX_PLAYER_IOS_ONLY_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => !androidCommandNames().includes(c)).sort(),
    );

    // Every audio-selection-ish declared name is pending — the bridges carry
    // zero (asserted below via their EXACT parsed sets), so such a name can
    // only exist on the interface through the honest roster. When the native
    // legs land, setAudioTrack leaves the roster and this loop's premise
    // shifts to the graduation assertions in S-mobile-once-10b.
    for (const command of Object.values(PHLIX_PLAYER_COMMANDS)) {
      if (AUDIO_SELECTION_RE.test(command)) {
        expect(pending).toContain(command);
      }
    }
  });

  it('Android view carries NO track-switch API (only the subtitle side-load)', () => {
    const src = read(ANDROID_VIEW);
    expect(src).not.toMatch(/setAudioTrack|switchAudioTrack|selectTrack|setTrackSelection/i);
    // The subtitle side-load is the OBSERVABLE arm — it must exist, else this
    // file's premise silently changed under S407.
    expect(src).toMatch(/setSubtitleUrl/);
  });

  it('PlayerScreen dispatches ONLY live bridge commands — never a pending one — and fails fast on pending dispatch', () => {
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
      // S-mobile-once-10: a typed name that is still PENDING must not ship as
      // a call site — the interface exists ahead of the arms, the dispatch
      // waits for them.
      expect(PHLIX_PLAYER_PENDING_COMMANDS).not.toContain(command);
    }
    expect(dispatched.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual([]);
    // The fail-fast seam itself (sanctioned static stand-in, same class as the
    // reactTag: pins): dispatchPlayerCommand refuses pending names loudly
    // instead of letting them vanish into the bridge.
    expect(screenSrc).toMatch(
      /PHLIX_PLAYER_PENDING_COMMANDS\.includes\(command\)[\s\S]{0,200}throw new Error/,
    );
  });
});
