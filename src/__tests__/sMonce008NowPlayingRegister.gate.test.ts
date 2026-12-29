/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMonce008NowPlayingRegister.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. The fact under test is the EXISTENCE AND CONTENT of a register
// row plus the shipped code shape it certifies as OWED-on-hardware; no JS
// runner can execute SystemUI, the media framework or AVAudioSession (the
// E3-native law the row itself records). Not a behavior proxy — the register
// entry IS this step's deliverable.
//
// S-monce-008 (finding mobile-once-005): the seat asks for "Now Playing +
// background playback" with acceptance ending "on-device verification recorded
// in the register (QA device-only per estate law)". The CODE half of that seat
// shipped in S-mnative-015 (c167fa6): iOS MPNowPlayingInfoCenter +
// MPRemoteCommandCenter (PhlixNowPlaying), the Android media3
// MediaSessionService with its manifest registration and
// FOREGROUND_SERVICE_MEDIA_PLAYBACK permission, the setNowPlaying bridge and
// the skipNext/skipPrevious request seam. What this step lands is the seat's
// register half: DV-003 in docs/device-verification.md, six OWED arms over the
// claims the acceptance names (lock-screen metadata, transport buttons drive
// the player, background survival, notification distinctness), and the
// disclosure of the one bullet this lane cannot honestly land — "Android
// playback survives backgrounding" is reserved to the owner verbatim in the
// S-mnative-015 commit body, the PhlixPlayerView.kt init comment and the
// README, and leg (10) of sMnative015MediaSession.gate.test.ts pins the M14
// onHostPause pause as UNCHANGED law. The row records the shipped posture and
// marks the lift owner-gated instead of grinding against it.
//
// Legs:
//   (A) the register row: exists, names the finding, the step, the code that
//       shipped the surface, six OWED arms across both platforms, and states
//       the owner-blocked half without silently rewriting the claim.
//   (B) anti-vacuity, iOS: the card + remote commands the row certifies as
//       OWED are still the shipped code shape (a deleted surface would make
//       the row's OWED label a lie about a dead feature).
//   (C) anti-vacuity, Android: the session service + manifest type + the
//       permission are still on disk, and the M14 pause the row records as
//       the shipped posture still runs (the owner-blocked half is still true
//       — if the owner lifts it, this leg reddens and DV-003-F's expectation
//       must move in the same commit).
//   (D) notification distinctness, structural half: the three lanes are
//       three different posting owners on three different channel ids —
//       media3's session notification (posted by the service, never by
//       notifee), the notifee 'phlix-playback' banner and the WorkManager
//       'phlix-downloads' progress lane. The visible-rendering half rides
//       DV-003-E.

import { existsSync, readFileSync } from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const REGISTER = path.join(ROOT, 'docs', 'device-verification.md');
const SWIFT_VIEW = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);
const MANIFEST = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
);
const KOTLIN_VIEW = path.join(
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
const KOTLIN_SESSION = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'player',
  'PhlixMediaSessionService.kt',
);
const KOTLIN_WORKER = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'phlixmobile',
  'download',
  'PhlixDownloadWorker.kt',
);
const NOTIF_SERVICE = path.join(ROOT, 'src', 'services', 'NotificationService.ts');

function read(label: string, file: string): string {
  if (!existsSync(file)) {
    throw new Error(
      `s-monce-008 register pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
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

/** The DV-003 arm rows of the register table. */
function armRows(register: string): string[] {
  return register.split('\n').filter((l) => /^\|\s*DV-003-[A-Z]\s*\|/.test(l));
}

// ---------------------------------------------------------------------------
// (A) The register row
// ---------------------------------------------------------------------------

describe('docs/device-verification.md — DV-003 records the owed media-session facts (S-monce-008)', () => {
  const src = () => read('docs/device-verification.md', REGISTER);

  it('(A1) the row exists, is OWED, and names the finding, the step and the code that shipped the surface', () => {
    const s = src();
    expect(s).toContain('DV-003');
    expect(s).toMatch(/DV-003\b[^\n]*STATUS: OWED/);
    expect(s).toContain('mobile-once-005');
    expect(s).toContain('S-monce-008');
    // Honest provenance: the surface is S-mnative-015's; this row certifies
    // it as OWED-on-hardware rather than pretending this step wrote it.
    expect(s).toContain('S-mnative-015');
  });

  it('(A2) six OWED arms cover every acceptance bullet on both platforms', () => {
    const rows = armRows(src());
    expect(rows).toHaveLength(6);
    const table = rows.join('\n');
    // 3 iOS + 3 Android arms: card, transport, background per platform.
    expect((table.match(/\| iOS \//g) ?? []).length).toBe(3);
    expect((table.match(/\| Android \//g) ?? []).length).toBe(3);
    // The acceptance's own four checks, by name, inside the arm table.
    expect(table).toMatch(/title \+ artwork/); // lock-screen metadata
    expect(table).toMatch(/transport|play\/pause/); // transport buttons
    expect(table).toMatch(/background/i); // background survival (per-platform)
    expect(table).toMatch(/phlix-playback/); // distinctness vs the other lanes
    expect(table).toMatch(/phlix-downloads/);
    // Nothing filled in from a simulation.
    for (const row of rows) {
      expect(row).toContain('_OWED_');
    }
  });

  it('(A3) the owner-blocked half is disclosed, not ground against', () => {
    const s = src();
    // The seat's "Android playback survives backgrounding" bullet cannot land
    // in this lane; the row says so and cites the reservation verbatim.
    expect(s).toMatch(/owner-blocked/i);
    expect(s).toContain('separate owner call');
    expect(s).toContain('onHostPause');
    // And the shipped posture the arms actually test: Android pauses, iOS
    // continues — recorded as the expectation, so a regression on either
    // platform reads as a failing arm instead of an ambiguous one.
    expect(s).toMatch(/playback \*\*pauses\*\*/);
    expect(s).toMatch(/playback \*\*continues\*\*/);
  });

  it('(A4) the row names why CI cannot certify it and where the code-shape half lives', () => {
    const s = src();
    expect(s).toContain('sMnative015MediaSession.gate.test.ts');
    expect(s).toContain('PhlixMediaSessionService.kt');
    expect(s).toContain('PhlixPlayerView.swift');
  });
});

// ---------------------------------------------------------------------------
// (B) Anti-vacuity — iOS: the surface the row certifies as OWED still ships
// ---------------------------------------------------------------------------

describe('PhlixPlayerView.swift — the iOS surface DV-003 certifies is still live (anti-vacuity)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT_VIEW));

  it('(B1) the card and the remote-command center are written from the player', () => {
    const s = code();
    expect(s).toContain('MPNowPlayingInfoCenter.default().nowPlayingInfo');
    expect(s).toContain('MPRemoteCommandCenter.shared()');
    for (const command of ['playCommand', 'pauseCommand', 'nextTrackCommand', 'previousTrackCommand']) {
      expect(s).toContain(`center.${command}.addTarget`);
    }
  });

  it('(B2) the background bed the DV-003-C arm tests is still declared (audio session + Info.plist)', () => {
    const s = code();
    expect(s).toContain('try session.setCategory(.playback)');
    const plist = read('ios Info.plist', path.join(ROOT, 'ios', 'PhlixMobile', 'Info.plist'));
    const modes = plist.slice(plist.indexOf('<key>UIBackgroundModes</key>'));
    expect(modes).toContain('<string>audio</string>');
  });
});

// ---------------------------------------------------------------------------
// (C) Anti-vacuity — Android: the session ships and the recorded pause still runs
// ---------------------------------------------------------------------------

describe('Android — the session surface ships and the M14 posture DV-003-F records still holds (anti-vacuity)', () => {
  it('(C1) the session service is registered with media3 action + the mediaPlayback type + its permission', () => {
    const s = read('AndroidManifest.xml', MANIFEST);
    expect(s).toContain('<action android:name="androidx.media3.session.MediaSessionService" />');
    expect(s).toContain('android:foregroundServiceType="mediaPlayback"');
    expect(s).toContain('<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />');
  });

  it('(C2) the onHostPause pause the row records as the shipped posture still runs (the owner-blocked half is still true)', () => {
    // If the owner lifts the posture, this leg reddens — that is the trigger
    // to update DV-003-F's expectation in the same commit, never later.
    const s = codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));
    const at = s.indexOf('override fun onHostPause()');
    expect(at).toBeGreaterThan(-1);
    const pauseArm = s.slice(at, s.indexOf('override fun onHostDestroy', at));
    expect(pauseArm).toContain('player?.pause()');
    expect(pauseArm).toContain('isPhlixPictureInPictureActive');
  });
});

// ---------------------------------------------------------------------------
// (D) Notification distinctness — the structural half DV-003-E renders on device
// ---------------------------------------------------------------------------

describe('the three notification lanes are three different posting owners (S-monce-008)', () => {
  it('(D1) the media session notification is media3-owned: the session file posts no notifee banner and rides neither app channel', () => {
    const s = read('PhlixMediaSessionService.kt', KOTLIN_SESSION);
    // media3's MediaNotificationManager owns the session's posting; anything
    // else here would merge two lanes onto one identity.
    expect(s).not.toMatch(/notifee|displayNotification/);
    expect(s).not.toContain('phlix-downloads');
    expect(s).not.toContain('phlix-playback');
    expect(s).toContain('MediaSessionService');
  });

  it('(D2) the notifee playback banner and the WorkManager downloads lane carry distinct channel ids', () => {
    const notif = codeLines(read('NotificationService.ts', NOTIF_SERVICE));
    expect(notif).toContain("const PLAYBACK_CHANNEL_ID = 'phlix-playback';");
    const worker = read('PhlixDownloadWorker.kt', KOTLIN_WORKER);
    expect(worker).toContain('private const val CHANNEL_ID = "phlix-downloads"');
    // The dataSync foreground lane (downloads) and the mediaPlayback session
    // lane are different services in the manifest — one cannot silence the
    // other by construction.
    const manifest = read('AndroidManifest.xml', MANIFEST);
    expect(manifest).toContain('android:foregroundServiceType="dataSync"');
    expect(manifest).toContain('android:foregroundServiceType="mediaPlayback"');
  });
});
