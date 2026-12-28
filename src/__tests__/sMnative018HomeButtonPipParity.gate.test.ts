/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative018HomeButtonPipParity.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate for legs (A)-(C) (native bridge-surface census over the real
// Swift/ObjC/Kotlin sources — no JS renderer can execute a native arm, so the
// parsed source IS the observable), BEHAVIORAL for legs (D)-(E) (the store
// round-trip runs for real against the AsyncStorage mock).
//
// S-mnative-018 (finding mobile-native-019): the Home-button PiP divergence.
//
// Pressing Home mid-playback behaved OPPOSITELY per platform:
//   - iOS: loadVideo()'s PiP arm claimed
//     `canStartPictureInPictureAutomaticallyFromInline = true` UNCONDITIONALLY,
//     so the system floated the video in a PiP window the moment the app left
//     the foreground.
//   - Android: PhlixPlayerView.kt's onHostPause pauses the player unless a PiP
//     window is already up — the same press silenced it.
// Documented-by-code, not user-documented, and the lane must never pick a side
// silently. The owner ruling (n22, 2026-12-27, "go w/ recomendations" —
// build-out preference) chose the PARITY-GATE side: the shipped iOS posture
// stays the DEFAULT and the auto-start claim rides a user switch
// (`autoPictureInPicture`), with docs updated.
//
// The cure, door by door:
//   - Swift: `@objc var autoPictureInPicture: Bool = true` stored on the VIEW
//     (S-native-02 prop-order law: RN does not guarantee bridge prop order, so
//     the value can settle before the controller exists — loadVideo() reads it
//     on every load — or after it, which the didSet re-arm covers). The
//     loadVideo claim becomes `= autoPictureInPicture` at the SAME place the
//     S-mnative-011 arm pins it (both doors, outside the mint branch — leg A3
//     of that battery re-anchored).
//   - Bridge: RCT_EXPORT_VIEW_PROPERTY(autoPictureInPicture, BOOL). iOS-only
//     PROP by honest label: Android exposes no auto-enter-PiP-on-background
//     API, its pause IS the OFF posture, so no @ReactProp is declared there
//     and the Settings row renders behind Platform.OS === 'ios' (the
//     labeled-divergence doctrine of PHLIX_PLAYER_ANDROID_ONLY_COMMANDS,
//     inverted — a knob that changes nothing is M-MOBILE-33 theater).
//   - JS: store field + setter + persisted key; PlayerScreen passes the live
//     value; SettingsScreen → Playback gets the switch.
//   - Docs: docs/pip.md — the user-facing row README's doc table indexes.
//
// Legs:
//   (A) Swift: the prop exists with the shipped-posture default, the didSet
//       re-arms a live controller, and NO unconditional literal claim survives
//       anywhere in the file.
//   (B) Bridge census: the iOS manager exports the prop; the Android manager
//       honestly does NOT; Android's onHostPause parity arm is still the
//       shipped behavior the OFF side matches.
//   (C) JS wiring: the TS prop declaration, the PlayerScreen store read +
//       call site, the iOS-gated Settings row.
//   (D) Store behavior: default true, false survives save→load, a tampered
//       non-boolean is dropped by sanitize (the generic typeof door).
//   (E) Docs: the user-facing row exists and names both postures.

import { readFileSync, existsSync } from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettingsStore } from '../stores/useSettingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const ROOT = path.join(__dirname, '..', '..');
const SWIFT = path.join(ROOT, 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixPlayerView.swift');
const IOS_MANAGER = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerViewManager.m',
);
const ANDROID_MANAGER = path.join(
  ROOT,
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
  ROOT,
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
const TYPES = path.join(ROOT, 'src', 'native', 'types.ts');
const PLAYER_SCREEN = path.join(ROOT, 'src', 'screens', 'PlayerScreen.tsx');
const SETTINGS_SCREEN = path.join(ROOT, 'src', 'screens', 'SettingsScreen.tsx');
const STORE = path.join(ROOT, 'src', 'stores', 'useSettingsStore.ts');
const DOCS = path.join(ROOT, 'docs', 'pip.md');

function read(label: string, file: string): string {
  if (!existsSync(file)) {
    throw new Error(`s-mnative-018 PiP-parity pin cannot be measured: ${label} is missing — FAIL LOUD.`);
  }
  return readFileSync(file, 'utf8');
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

const count = (haystack: string, needle: RegExp): number => (haystack.match(needle) ?? []).length;

// ---------------------------------------------------------------------------
// (A) Swift — the claim rides the prop
// ---------------------------------------------------------------------------

describe('PhlixPlayerView.swift — auto-PiP rides the user switch (S-mnative-018)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT));

  it('(A1) the prop is a stored @objc Bool defaulting to the shipped posture', () => {
    const s = code();
    // default true == the pre-step behavior: existing viewers see no change;
    // OFF is the opt-in Android-parity posture.
    expect(s).toContain('@objc var autoPictureInPicture: Bool = true {');
  });

  it('(A2) the didSet re-arms a LIVE controller (mid-session flip, no reload)', () => {
    const s = code();
    const at = s.indexOf('@objc var autoPictureInPicture: Bool = true {');
    expect(at).toBeGreaterThan(-1);
    const arm = s.slice(at, s.indexOf('@objc var volume', at));
    expect(arm).toContain('guard oldValue != autoPictureInPicture else { return }');
    expect(arm).toContain(
      'pipController?.canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture',
    );
  });

  it('(A3) loadVideo applies the CURRENT value on both doors — no unconditional literal survives', () => {
    const s = code();
    const at = s.indexOf('private func loadVideo() {');
    expect(at).toBeGreaterThan(-1);
    const arm = s.slice(at, s.indexOf('override func observeValue(forKeyPath', at));
    expect(arm).toContain(
      'pipController?.canStartPictureInPictureAutomaticallyFromInline = autoPictureInPicture',
    );
    // The regression class: a hardcoded `= true` claim anywhere in the file
    // would ship the theater switch (persisted value ignored by the native).
    expect(s).not.toMatch(/canStartPictureInPictureAutomaticallyFromInline = true/);
    // Exactly two writes to the Apple property — the loadVideo arm and the
    // didSet re-arm. A third site could resurrect the unconditional posture.
    expect(count(s, /canStartPictureInPictureAutomaticallyFromInline = /g)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// (B) Bridge census — exported on iOS, honestly absent on Android
// ---------------------------------------------------------------------------

describe('bridge — the switch is exported where it can act (S-mnative-018)', () => {
  it('(B1) the iOS manager exports the BOOL prop', () => {
    const src = read('PhlixPlayerViewManager.m', IOS_MANAGER);
    expect(src).toContain('RCT_EXPORT_VIEW_PROPERTY(autoPictureInPicture, BOOL)');
  });

  it('(B2) the Android manager declares NO ReactProp for it (labeled divergence)', () => {
    const src = codeLines(read('PhlixPlayerViewManager.kt', ANDROID_MANAGER));
    expect(src).not.toMatch(/@ReactProp\(name = "autoPictureInPicture"/);
  });

  it('(B3) Android\u2019s onHostPause parity arm — the posture OFF matches — is intact', () => {
    const src = codeLines(read('PhlixPlayerView.kt', ANDROID_VIEW));
    const at = src.indexOf('override fun onHostPause()');
    expect(at).toBeGreaterThan(-1);
    const pauseArm = src.slice(at, src.indexOf('override fun onHostDestroy', at));
    // Pauses unless the PiP window is already up — unchanged by this step; the
    // switch brings iOS to THIS posture when flipped off, it does not move
    // Android.
    expect(pauseArm).toContain('isPhlixPictureInPictureActive');
    expect(pauseArm).toContain('player?.pause()');
  });
});

// ---------------------------------------------------------------------------
// (C) JS wiring — store → screen → prop, row gated on the platform that acts
// ---------------------------------------------------------------------------

describe('JS wiring — the switch reaches the native prop (S-mnative-018)', () => {
  it('(C1) the TS view props declare it', () => {
    const src = codeLines(read('types.ts', TYPES));
    expect(src).toContain('autoPictureInPicture?: boolean;');
  });

  it('(C2) PlayerScreen reads the store and passes the prop to the live view', () => {
    const src = codeLines(read('PlayerScreen.tsx', PLAYER_SCREEN));
    expect(src).toContain('useSettingsStore((state) => state.autoPictureInPicture)');
    expect(src).toContain('autoPictureInPicture={autoPictureInPicture}');
    // The call site is the PhlixPlayerView element (not some sibling).
    const el = src.slice(
      src.indexOf('<PhlixPlayerView'),
      src.indexOf('/>', src.indexOf('autoPictureInPicture={autoPictureInPicture}')),
    );
    expect(el).toContain('subtitleUrl={selectedSubtitleUrl}');
    expect(el).toContain('autoPictureInPicture={autoPictureInPicture}');
  });

  it('(C3) the Settings row is iOS-gated — no theater knob on Android', () => {
    const src = read('SettingsScreen.tsx', SETTINGS_SCREEN);
    const at = src.indexOf("Platform.OS === 'ios' &&");
    expect(at).toBeGreaterThan(-1);
    // The gate is the row that renders THIS switch (the next iOS-gate, if any,
    // must not be the one this pin looks at — the switch sits inside this arm).
    const row = src.slice(at, src.indexOf(')}', src.indexOf('autoPictureInPicture}', at)));
    expect(row).toContain('Auto picture-in-picture');
    expect(row).toContain('value={autoPictureInPicture}');
    expect(row).toContain('onValueChange={setAutoPictureInPicture}');
  });

  it('(C4) the store carries the field, the setter and the persisted key', () => {
    const src = codeLines(read('useSettingsStore.ts', STORE));
    expect(src).toContain('autoPictureInPicture: boolean;');
    expect(src).toContain('setAutoPictureInPicture: (enabled: boolean) => void;');
    expect(src).toContain('autoPictureInPicture: true,'); // defaultSettings
    expect(src).toContain('autoPictureInPicture: state.autoPictureInPicture,'); // saveSettings field list
  });
});

// ---------------------------------------------------------------------------
// (D) Store behavior — real round-trip against the AsyncStorage mock
// ---------------------------------------------------------------------------

describe('useSettingsStore — the PiP switch persists (S-mnative-018)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useSettingsStore.setState({ autoPictureInPicture: true });
  });

  it('the default is the shipped iOS posture (true — no behavior change on upgrade)', () => {
    expect(useSettingsStore.getState().autoPictureInPicture).toBe(true);
  });

  it('a saved OFF survives the round-trip (the Android-parity opt-in sticks)', async () => {
    await useSettingsStore.getState().setAutoPictureInPicture(false);
    const blob = JSON.parse((await AsyncStorage.getItem('phlix_settings')) as string);
    expect(blob.autoPictureInPicture).toBe(false);
    useSettingsStore.setState({ autoPictureInPicture: true }); // simulate a restart
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().autoPictureInPicture).toBe(false);
  });

  it('a tampered non-boolean blob value is dropped to the default (sanitize typeof door)', async () => {
    await AsyncStorage.setItem('phlix_settings', JSON.stringify({ autoPictureInPicture: 'nope' }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().autoPictureInPicture).toBe(true);
  });

  it('a pre-step blob without the key hydrates the default (no migration needed)', async () => {
    await AsyncStorage.setItem('phlix_settings', JSON.stringify({ autoplay: true }));
    await useSettingsStore.getState().loadSettings();
    expect(useSettingsStore.getState().autoPictureInPicture).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (E) Docs — the chosen side landed user-facing copy
// ---------------------------------------------------------------------------

describe('docs — the divergence is user-documented (S-mnative-018)', () => {
  it('(E1) docs/pip.md names the finding, both postures and the switch', () => {
    const src = read('docs/pip.md', DOCS);
    expect(src).toContain('mobile-native-019');
    expect(src).toContain('Auto picture-in-picture');
    // Both sides of the divergence, in the user's words.
    expect(src).toMatch(/picture-in-picture/i);
    expect(src).toContain('pauses');
    // The iOS-only honesty label (why Android has no row).
    expect(src).toContain('iOS only');
  });

  it('(E2) README indexes the doc in its Documentation table', () => {
    const src = read('README.md', path.join(ROOT, 'README.md'));
    expect(src).toContain('[docs/pip.md](docs/pip.md)');
  });
});
