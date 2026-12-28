/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/NativeAudioSelectionBoundary.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. Bridge-surface census over the real Swift/Kotlin managers +
// the declared === live-on-bridges union pending roster equality: no JS
// renderer can execute a native arm, and the two-sided fail-fast (a dropped
// arm vs a faked JS application) is exactly what a mock tree cannot convict.
// The applied behavior rides PlayerScreen.test.tsx's rails legs (named
// in-file).
//
// S407 BRIDGE BOUNDARY GATE (the honest half of the audio track picker),
// re-anchored by S-mobile-once-10b (finding mobile-once-010) to the LIVE
// GRADUATION law: S-mobile-once-10 staged `setAudioTrack` as a PROVISIONED
// (pending) name; this step landed the real native arms — iOS
// selectMediaOption on the audible AVMediaSelectionGroup
// (AVAsset select(_:in:)) and Android Media3 setTrackSelectionOverride —
// so the name is now LIVE on both managers, the pending roster is empty,
// (S-mobile-once-55 re-staged setBrightness/setVideoGravity ahead of the
// companion native step S-mobile-once-55b — which landed those arms and
// re-emptied the roster: at tip the cross-platform set is NINE, not this
// 10b-era seven; the roster pins below carry that truth),
// the cross-platform set is seven, PlayerScreen dispatches the switch
// (keyed by the wire's per-type ordinal `index`, never the DB-uuid `id`),
// and the AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE refusal is retired with it.
// This test does not take any of that on faith: it reads the REAL bridge
// sources and pins the exact surface, so the live contract cannot rot in
// EITHER direction:
//   - if a native arm is dropped or renamed, the parsed manager sets and
//     the declared === live-on-bridges ∪ pending equality go RED;
//   - if the JS side fakes application (an audio-bearing PROP on the
//     native element, or a dispatch keyed by the unresolvable `id`), the
//     call-site pins and the PlayerScreen.test.tsx rails tests refuse it;
//   - if a future command is staged ahead of its arms, it must re-enter
//     PHLIX_PLAYER_PENDING_COMMANDS — the same fail-fast seam (still pinned
//     below) and this test's roster checks protect it.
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
// setPlaybackRate — the rate arm joined the shared set at S-mobile-once-12,
// setAudioTrack at 10b, the brightness/gravity pair at S-mobile-once-55b,
// and the startPiP/stopPiP pair at S-mobile-once-13).
//
// Bridge evidence (re-verified at S-mobile-once-13, again at S-mnative-015):
//   - ios/LocalPods/PhlixPlayer/PhlixPlayerViewManager.m — 9 RCT props,
//     12 RCT commands (each reactTag:-routed on the manager, names unified
//     with Android — the PiP pair gained its Android arms at S-mobile-once-13
//     and setNowPlaying joined the shared set at S-mnative-015);
//     the Swift wrapper resolves the
//     ordinal inside the audible mediaSelectionGroup and bounds-checks.
//   - android/app/src/main/java/com/phlixmobile/player/PhlixPlayerViewManager.kt
//     — @ReactProp set unchanged; receiveCommand handles EXACTLY the pinned
//     twelve shared names plus the two labeled ANDROID_ONLY subtitle arms.

import { readFileSync } from 'fs';
import * as path from 'path';
import {
  PHLIX_PLAYER_COMMANDS,
  PHLIX_PLAYER_PENDING_COMMANDS,
  PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS,
  PHLIX_PLAYER_IOS_ONLY_COMMANDS,
  PHLIX_PLAYER_ANDROID_ONLY_COMMANDS,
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
// S-mobile-once-13: the Android PiP opt-in lives in the manifest.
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

function read(source: string): string {
  try {
    return readFileSync(source, 'utf8');
  } catch {
    throw new Error(
      `S407 bridge pin cannot be measured: ${source} is missing — the live boundary gate would be vacuous. FAIL LOUD.`,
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

describe('S407/S-mobile-once-10b native bridge surface — the graduated audio contract is the TRUTH, not an excuse', () => {
  it('iOS exports EXACTLY the pinned props and commands — setAudioTrack now LIVE', () => {
    const src = read(IOS_MANAGER);

    expect(sortedUnique(collect(src, /RCT_EXPORT_VIEW_PROPERTY\((\w+)/g))).toEqual(
      [
        'autoPlay',
        // S-mnative-018 (finding mobile-native-019): the Home-button PiP
        // parity gate — iOS-only prop (Android's manager declares no
        // @ReactProp for it; its onHostPause pause IS the off posture). The
        // Settings row that reaches it is Platform.OS === 'ios' gated.
        'autoPictureInPicture',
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
        'setAudioTrack',
        'setBrightness',
        'setMuted',
        'setNowPlaying',
        'setPlaybackRate',
        'setVideoGravity',
        'setVolume',
        'startPiP',
        'stopPiP',
      ].sort(),
    );

    // Graduation pin: the staged name is now an exported command on the
    // manager itself (the old absence-of-AUDIO_SELECTION_RE law was the
    // pre-10b refusal guard — retired with the arms; reactTag:-first routing
    // for this extern is pinned by the S-native-01 test below).
    expect(src).toMatch(/RCT_EXTERN_METHOD\(setAudioTrack:/);

    // S-mobile-once-55b graduation pins: the staged duo is exported now too.
    expect(src).toMatch(/RCT_EXTERN_METHOD\(setBrightness:/);
    expect(src).toMatch(/RCT_EXTERN_METHOD\(setVideoGravity:/);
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

  it('iOS Swift view carries the LIVE audible-group selection API (graduated at 10b)', () => {
    const src = read(IOS_SWIFT_VIEW);
    // Graduation pins: the wrapper exposes the command handler and performs
    // the real selection. Swift's `select(_:in:)` IS the selectMediaOption
    // family (ObjC `-selectMediaOption:inMediaSelectionGroup:`), resolved on
    // the audible characteristic group — the old absence law (pre-10b, part
    // of the staged-refusal guard) is retired with the arms.
    expect(src).toMatch(/func setAudioTrack\(_ index: Int\)/);
    expect(src).toMatch(/mediaSelectionGroup\(forMediaCharacteristic: \.audible\)/);
    expect(src).toMatch(/\.select\(group\.options\[index\], in: group\)/);
    // Bounds-checked fail-soft: an out-of-range ordinal is ignored view-side
    // rather than crashing the player.
    expect(src).toMatch(/index >= 0, index < group\.options\.count/);
    // S-mobile-once-55b graduation pins: real screen-brightness write + the
    // three-mode gravity mapping on the wrapper ('fill' aspect-preserving
    // fill, 'stretch' distort-to-fit).
    expect(src).toMatch(/func setBrightness\(_ value: Double\)/);
    expect(src).toMatch(/UIScreen\.main\.brightness/);
    expect(src).toMatch(/func setVideoGravity\(_ mode: String\)/);
    expect(src).toMatch(/case "fill": return \.resizeAspectFill/);
    expect(src).toMatch(/case "stretch": return \.resize/);
    // S-mobile-once-14/14b honest-divergence note: the iOS side documents WHY
    // setSubtitleStyle is the labeled Android-only command (AVPlayer's own
    // WebVTT renderer exposes no public styling API).
    expect(src).toMatch(/no public styling API/);

    // Android-only API tokens must not leak into the iOS side (the two
    // platforms share the command NAME, not the mechanism).
    expect(src).not.toMatch(/setTrackSelectionParameters|TrackSelectionOverride/);
  });

  it('Android @ReactProp set contains NO audio surface (subtitleUrl is the only track prop)', () => {
    const src = read(ANDROID_MANAGER);
    const props = sortedUnique(collect(src, /@ReactProp\(name = "(\w+)"/g));
    expect(props).toEqual(
      ['autoPlay', 'muted', 'src', 'startPosition', 'subtitleUrl', 'volume'].sort(),
    );
    expect(props.filter((p) => AUDIO_SELECTION_RE.test(p) && !/autoPlay/i.test(p))).toEqual([]);
  });

  it('Android receiveCommand handles EXACTLY play|pause|seekTo|setVolume|setMuted|setPlaybackRate|setAudioTrack|setBrightness|setVideoGravity|startPiP|stopPiP|setSubtitleStyle|setSubtitleDelay|setNowPlaying', () => {
    const android = androidCommandNames();
    expect(android).toEqual([
      'pause',
      'play',
      'seekTo',
      'setAudioTrack',
      'setBrightness',
      'setMuted',
      // S-mnative-015 (finding mobile-native-015): the now-playing arm — LIVE on
      // BOTH bridges (Android PhlixPlayerViewManager.kt receiveCommand, iOS
      // PhlixPlayerViewManager.m), so it joins the unified set rather than
      // either labeled roster.
      'setNowPlaying',
      'setPlaybackRate',
      // S-monce-049 (finding phlix-mobile-once-066): subtitle render delay —
      // LIVE on the Android bridge only (SubtitleDelayDataSource re-stamps
      // the VTT cue table at load); the labeled divergence is pinned by the
      // ANDROID_ONLY roster test below, exactly like setSubtitleStyle.
      'setSubtitleDelay',
      // S-mobile-once-14/14b: subtitle appearance — LIVE on the Android
      // bridge only (Media3 CaptionStyleCompat); the labeled divergence is
      // pinned by the ANDROID_ONLY roster test below.
      'setSubtitleStyle',
      'setVideoGravity',
      'setVolume',
      // S-mobile-once-13 (finding mobile-once-031): the PiP pair graduated —
      // real receiveCommand arms on the Android manager (MainActivity entry).
      'startPiP',
      'stopPiP',
    ]);
    // The one audio-selection-ish name on the bridge is the live switch.
    expect(android.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual(['setAudioTrack']);
  });

  it('iOS and Android command names are UNIFIED except the labeled ANDROID_ONLY roster (S-native-01, S-mobile-once-13, S-mobile-once-14)', () => {
    const ios = iosCommandNames();
    const android = androidCommandNames();
    const androidOnly: string[] = [...PHLIX_PLAYER_ANDROID_ONLY_COMMANDS];
    // Every Android command exists on iOS under the SAME name OR is honestly
    // labeled Android-only. The old updateVolume/updateMuted drift is the
    // defect this pins shut; the pre-14 shape of this law (strict contain)
    // gained its mirror roster when setSubtitleStyle landed Android-only
    // (iOS AVPlayer exposes no public subtitle-styling API — see the roster
    // docblock in src/native/types.ts).
    for (const command of android) {
      expect(ios.includes(command) || androidOnly.includes(command)).toBe(true);
    }
    // The labeled roster is EXACTLY the Android-side extras — a name that
    // later graduates onto iOS without being retired from the roster reddens
    // this, mirroring how the IOS_ONLY list guards the other direction.
    expect(sortedUnique(android.filter((c) => !ios.includes(c)))).toEqual(
      sortedUnique(androidOnly),
    );
    // S-mobile-once-13: the PiP pair's Android arms landed (finding
    // mobile-once-031), so there are still NO iOS extras — that half of the
    // sets coincides.
    expect(ios.filter((c) => !android.includes(c)).sort()).toEqual([]);
  });

  it('S-mobile-once-13: AndroidManifest declares supportsPictureInPicture on the main activity', () => {
    // The PiP entry (MainActivity.enterPhlixPictureInPicture) only works if
    // the manifest opts the activity in; the configChanges duo is the
    // required resize combo (no activity recreation into the floating
    // window). Pinning the declaration keeps the Android PiP surface from
    // silently regressing to decorative.
    const manifest = read(ANDROID_MANIFEST);
    expect(manifest).toMatch(/android:supportsPictureInPicture="true"/);
    expect(manifest).toMatch(/android:configChanges="[^"]*screenSize[^"]*"/);
    expect(manifest).toMatch(/android:configChanges="[^"]*smallestScreenSize[^"]*"/);
  });

  it('src/native/types.ts declares EXACTLY the live bridge surface ∪ the pending roster', () => {
    const declared = Object.values(PHLIX_PLAYER_COMMANDS).sort();
    const onBridges = [...new Set([...iosCommandNames(), ...androidCommandNames()])].sort();
    const pending = [...PHLIX_PLAYER_PENDING_COMMANDS];

    // S-mobile-once-10 acceptance (carried): the audio-track switch command
    // EXISTS on the typed interface; S-mobile-once-10b graduated it — the
    // bridges now carry it live (pinned by the manager tests above).
    expect(declared).toContain('setAudioTrack');

    // Anti-fabrication law (S407): the declared surface is EXACTLY what the
    // bridges live-implement plus the honestly-enumerated pending roster —
    // no third category, nothing invented silently.
    expect(declared).toEqual([...new Set([...onBridges, ...pending])].sort());

    // The pending roster is EMPTY again at tip: S-mobile-once-55b landed the
    // arms for the duo S-mobile-once-55 had staged (finding
    // phlix-mobile-once-056). The tripwire stays live: a staged name that
    // graduates without being retired here reddens the declared-equality
    // above; a half-landed name reddens the absence loop below.
    expect(pending).toEqual([]);
    // ...and a pending name must NOT be half-live: absent from both managers
    // (vacuously true on an empty roster; the mechanism stays pinned).
    for (const command of pending) {
      expect(iosCommandNames()).not.toContain(command);
      expect(androidCommandNames()).not.toContain(command);
    }

    // The cross-platform subset must equal what BOTH bridges implement —
    // setAudioTrack joined at 10b, setBrightness/setVideoGravity at 55b,
    // startPiP/stopPiP at S-mobile-once-13 and setNowPlaying at S-mnative-015
    // — the shared set is twelve.
    expect([...PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => androidCommandNames().includes(c)).sort(),
    );
    expect(PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS).toContain('setAudioTrack');
    expect(PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS).toContain('setNowPlaying');
    // iOS-only extras are honestly labeled — nothing in the typed surface is
    // fabricated (the retired PhlixPlayerInterface module-methods were).
    expect([...PHLIX_PLAYER_IOS_ONLY_COMMANDS].sort()).toEqual(
      iosCommandNames().filter((c) => !androidCommandNames().includes(c)).sort(),
    );
    // S-mobile-once-14/14b: the mirror roster — Android-only names are
    // derived from the real managers too, never hand-maintained.
    expect([...PHLIX_PLAYER_ANDROID_ONLY_COMMANDS].sort()).toEqual(
      androidCommandNames().filter((c) => !iosCommandNames().includes(c)).sort(),
    );
    expect(PHLIX_PLAYER_ANDROID_ONLY_COMMANDS).toContain('setSubtitleStyle');

    // Graduated law (inverts the pre-10b pending-only rule): every
    // audio-selection-ish declared name must be LIVE on BOTH bridges and
    // absent from the pending roster. A name that half-lands (iOS-only, or
    // re-staged behind empty arms) reddens here.
    for (const command of Object.values(PHLIX_PLAYER_COMMANDS)) {
      if (AUDIO_SELECTION_RE.test(command)) {
        expect(iosCommandNames()).toContain(command);
        expect(androidCommandNames()).toContain(command);
        expect(pending).not.toContain(command);
      }
    }
  });

  it('Android view carries the LIVE track-switch API (graduated at 10b)', () => {
    const src = read(ANDROID_VIEW);
    // Media3 mechanism pins: stored ordinal, override application with a
    // bounds check, and re-application when the track table arrives.
    expect(src).toMatch(/fun setAudioTrack\(index: Int\)/);
    expect(src).toMatch(/setTrackSelectionParameters/);
    expect(src).toMatch(/TrackSelectionOverride\(group\.mediaTrackGroup, index\)/);
    expect(src).toMatch(/if \(index < 0 \|\| index >= group\.length\) return/);
    expect(src).toMatch(/override fun onTracksChanged\(tracks: Tracks\)/);
    // S-mobile-once-55b graduation pins: window-scoped screenBrightness +
    // the stored Media3 resize-mode mapping.
    expect(src).toMatch(/fun setBrightness\(value: Double\)/);
    expect(src).toMatch(/screenBrightness = value\.toFloat\(\)\.coerceIn\(0f, 1f\)/);
    expect(src).toMatch(/fun setVideoGravity\(mode: String\)/);
    expect(src).toMatch(/"fill" -> AspectRatioFrameLayout\.RESIZE_MODE_ZOOM/);
    expect(src).toMatch(/currentAspectRatioMode = resolved/);

    // The subtitle side-load is the OBSERVABLE arm — it must exist, else this
    // file's premise silently changed under S407.
    expect(src).toMatch(/setSubtitleUrl/);
    // S-mobile-once-14/14b: the subtitle-appearance arm is REAL — a stored
    // payload, CaptionStyleCompat application with embedded styling turned
    // OFF (the user's choice outranks the stream's own VTT CSS), and a
    // stored-style re-adopt when the PlayerView is recreated.
    // S-monce-001 (finding mobile-once-001): these pins used to assert the
    // v2 SubtitleView.Style()/setForegroundColor/setWindowColor/setEdgeType
    // shape — the dead API that kept :app:compileDebugKotlin red on master.
    // They now pin the real 1.4.1 surface; the strict absence law for the
    // old shapes rides in sMonce001CaptionStyleCompat.gate.test.ts.
    expect(src).toMatch(/fun setSubtitleStyle\(/);
    expect(src).toMatch(/import androidx\.media3\.ui\.CaptionStyleCompat/);
    expect(src).toMatch(/subtitleView\.setStyle\(/);
    expect(src).toMatch(/CaptionStyleCompat\(/);
    expect(src).toMatch(/subtitleEdgeType = CaptionStyleCompat\.EDGE_TYPE_/);
    expect(src).toMatch(/setApplyEmbeddedStyles\(false\)/);
    expect(src).toMatch(/setApplyEmbeddedFontSizes\(false\)/);
    expect(src).toMatch(/setFractionalTextSize\(/);
    expect(src).toMatch(/translationY = /);
    expect(src).toMatch(/applySubtitleStyle\(\)/);
    expect(src).toMatch(/subtitleStyleApplied/);
    // S-monce-049 (finding phlix-mobile-once-066): the delay arm is REAL —
    // a stored, view-side re-clamped seconds value, the manager wiring it,
    // and the cue-stamp executor (SubtitleDelayDataSource.kt) installed as
    // the player's media-source DataSource factory so it sees every sidecar
    // load. The Kotlin twin of the JS law lives in that same file.
    expect(src).toMatch(/fun setSubtitleDelay\(delaySeconds: Double\)/);
    expect(src).toMatch(/currentSubtitleDelaySeconds/);
    expect(src).toMatch(/\.setMediaSourceFactory\(/);
    expect(src).toMatch(/SubtitleDelayDataSourceFactory\(/);
    const delaySrc = read(path.join(path.dirname(ANDROID_VIEW), 'SubtitleDelayDataSource.kt'));
    expect(delaySrc).toMatch(/class SubtitleDelayDataSourceFactory/);
    expect(delaySrc).toMatch(/fun shift\(text: String, delaySeconds: Double\): String/);
    expect(delaySrc).toMatch(/fun normalizeDelaySeconds\(raw: Double\): Double/);
    expect(delaySrc).toMatch(/isWebVtt/);
    // The pass-through law: only WEBVTT-signature loads are rewritten — a
    // non-VTT read streams straight through the delegate.
    expect(delaySrc).toMatch(/pending = signature/);
    expect(delaySrc).toMatch(/delegate\.read\(buffer, offset, length\)/);
  });

  it('PlayerScreen dispatches ONLY live bridge commands and drives the graduated audio switch by ordinal', () => {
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
      // A typed name that is still PENDING must not ship as a raw call site.
      // The roster is EMPTY at tip (S-mobile-once-55b graduated the pair);
      // they are dispatched through dispatchStagedPlayerCommand with the
      // typed map (never a quoted literal here), so the guarded route stays
      // honest for the NEXT staged name — pinned structurally below.
      expect(PHLIX_PLAYER_PENDING_COMMANDS).not.toContain(command);
    }
    // Graduated law (inverts the pre-10b zero-audio rule): the ONE
    // audio-selection-ish name JS dispatches is the live setAudioTrack.
    expect(dispatched.filter((c) => AUDIO_SELECTION_RE.test(c))).toEqual(['setAudioTrack']);
    // S-mobile-once-55 structural pins: the staged pair rides ONLY the roster-
    // guarded helper, referenced through the typed map. A raw quoted-literal
    // dispatch of a pending name would have been caught by the loop above;
    // these pins keep the GUARDED route honest too (the helper must consult
    // the roster before dispatching, and both call-sites must use it).
    expect(screenSrc).toMatch(
      /const dispatchStagedPlayerCommand[\s\S]{0,500}PHLIX_PLAYER_PENDING_COMMANDS\.includes\(command\)[\s\S]{0,80}return false/,
    );
    expect(screenSrc).toMatch(
      /dispatchStagedPlayerCommand\(\s*playerRef,\s*PHLIX_PLAYER_COMMANDS\.setBrightness,/,
    );
    expect(screenSrc).toMatch(
      /dispatchStagedPlayerCommand\(\s*playerRef,\s*PHLIX_PLAYER_COMMANDS\.setVideoGravity,/,
    );
    expect(screenSrc).not.toMatch(/dispatchPlayerCommand\([^,]+,\s*'set(Brightness|VideoGravity)'/);
    // S-mobile-once-14/14b: the appearance forward rides the ANDROID_ONLY
    // command, so the call-site MUST sit behind a Platform guard — an iOS
    // dispatch of an Android-only name would be the silently-dropped failure
    // mode the pending law exists to prevent. Pin the guarded shape: the
    // helper returns on non-Android before the raw dispatch, and the payload
    // carries the four appearance fields by their bridge names.
    expect(screenSrc).toMatch(
      /const forwardSubtitleStyle[\s\S]{0,500}if \(Platform\.OS !== 'android'\) \{[\s\S]{0,200}return;[\s\S]{0,400}dispatchPlayerCommand\(playerRef, 'setSubtitleStyle', \[/,
    );
    expect(screenSrc).toMatch(/fontSizeFraction/);
    expect(screenSrc).toMatch(/offsetFraction/);
    expect(screenSrc).toMatch(/backgroundMode/);
    // S-monce-049 (finding phlix-mobile-once-066): the delay forward rides
    // the SAME ANDROID_ONLY guard shape — a Platform-gated helper, never a
    // raw iOS dispatch — and carries the normalized seconds through the JS
    // door (the store value passes normalizeSubtitleDelaySeconds at the
    // call-site, so an off-scale persisted blob can never reach the bridge).
    expect(screenSrc).toMatch(
      /const forwardSubtitleDelay[\s\S]{0,500}if \(Platform\.OS !== 'android'\) \{[\s\S]{0,200}return;[\s\S]{0,400}dispatchPlayerCommand\(playerRef, 'setSubtitleDelay', \[/,
    );
    expect(screenSrc).toMatch(/normalizeSubtitleDelaySeconds\(subtitleDelaySeconds\)/);
    // The switch rides the ORDINAL join key (wire `index` — the value the
    // server's media_a{index}.m3u8 rendition numbering speaks), never the
    // DB-uuid `id` the manifest never contains.
    expect(screenSrc).toMatch(/dispatchPlayerCommand\(playerRef, 'setAudioTrack', \[track\.index\]\)/);
    // The staged refusal is retired with the arms: the named-refusal copy
    // constant must not come back (its retirement docblock may name it in
    // history prose, but no `const` may resurrect the fake "remembered only"
    // note).
    expect(screenSrc).not.toMatch(/const AUDIO_TRACK_APPLY_UNSUPPORTED_NATIVE/);
    // The fail-fast seam itself (sanctioned static stand-in, same class as the
    // reactTag: pins): dispatchPlayerCommand refuses pending names loudly
    // instead of letting them vanish into the bridge. The roster is empty —
    // the MECHANISM stays for any future staged name.
    expect(screenSrc).toMatch(
      /PHLIX_PLAYER_PENDING_COMMANDS\.includes\(command\)[\s\S]{0,200}throw new Error/,
    );
  });
});
