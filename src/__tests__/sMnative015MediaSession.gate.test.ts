/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/sMnative015MediaSession.gate.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT -
// legitimate. A media session lives in the Android manifest, a Gradle pin and
// two native language surfaces no test runner in this venue can execute
// (E3-native law: no Xcode target, no gradle compile in CI — the Kotlin half
// is compile-gated by the android-compile-probe leg S-monce-002 made
// merge-required). The parsed source IS the observable and the law is the shape
// of the bridge. Not a behavior proxy.
//
// S-mnative-015 (findings mobile-native-015 / mobile-native-017): there was no
// media-session surface on EITHER platform. Background playback was blind — no
// lock-screen title/artwork/position, no headset or Bluetooth control — and
// Android additionally carried no ACTION_AUDIO_BECOMING_NOISY receiver at all,
// so unplugging wired headphones kept talking to the speaker (iOS already
// paused on .oldDeviceUnavailable). The Android player's own comment
// acknowledged the absence ("the posture every mainstream player takes without
// a lock-screen MediaSession"); this step retires that comment.
//
// The cure, per platform:
//   ANDROID — a media3 MediaSessionService registered in the manifest under
//   media3's own action with foregroundServiceType="mediaPlayback" (plus the
//   FOREGROUND_SERVICE_MEDIA_PLAYBACK permission the type needs on Android
//   14+), exposing whatever player is live through a process-wide rendezvous
//   (the player belongs to PhlixPlayerView, not to the service). The
//   ExoPlayer builder sets setHandleAudioBecomingNoisy(true) — the flag
//   defaults to FALSE, which is exactly why finding 017 existed.
//   iOS — MPNowPlayingInfoCenter fed on the player's own state/position edges
//   and MPRemoteCommandCenter play/pause/toggle/next/prev armed, the surface
//   identity-CLAIMED per load because both classes are process singletons.
//   JS — one CROSS_PLATFORM setNowPlaying command carries {title, artworkUri,
//   canSkipNext, canSkipPrevious}; a lock-screen skip comes back as a
//   skipNext/skipPrevious REQUEST and PlayerScreen moves the queue.
//
// What this battery holds the change to (and what it deliberately does NOT
// touch): the S-native-02 edge grammar keeps its five state names and one
// emitter each (legs 8-9), and the M14 host-pause hard-pause is UNCHANGED —
// only its absence-acknowledgment comment is retired, because the posture
// revisit is a separate owner call (leg 10).
//
// Legs:
//   (1) manifest: the session service is registered with media3's action, the
//       mediaPlayback foreground type, exported=true, and the type's
//       permission.
//   (2) gradle: media3-session joins the pinned 1.4.1 line (one version — a
//       skew is a duplicate-class build failure).
//   (3) Android finding 017: the builder sets setHandleAudioBecomingNoisy(true)
//       inside the ExoPlayer.Builder chain.
//   (4) Android session life == player life: publish after the build, withdraw
//       BEFORE the pipeline is released.
//   (5) the session player: skip commands advertised only while the queue
//       allows the move, and answered with a REQUEST (never a state edge).
//   (6) the rendezvous is identity-guarded on both ends (a late withdraw
//       cannot blank a newer load's session; no player means no session).
//   (7) iOS: the Now Playing card is written on the state/position edges and
//       the five remote commands are armed; the surface is claimed/relinquished
//       by identity; the framework + the Obj-C extern ship with it.
//   (8) the payload keys are ONE contract: the JS dispatch, the Kotlin
//       receiver and the Obj-C/Swift receiver name the same four fields.
//   (9) the JS roster law: setNowPlaying is declared AND cross-platform, the
//       two skip names join the PlaybackEvent union, and the skip arms mint no
//       isPlaying flip and no server report.
//  (10) the M14 absence-acknowledgment comment is retired while the hard pause
//       itself stays (the posture is unchanged; only its premise is).

import { readFileSync } from 'fs';
import * as path from 'path';
import {
  PHLIX_PLAYER_COMMANDS,
  PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS,
} from '../native/types';

const ROOT = path.join(__dirname, '..', '..');

const MANIFEST = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
);
const GRADLE = path.join(ROOT, 'android', 'app', 'build.gradle');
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
const KOTLIN_MANAGER = path.join(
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
const SWIFT_VIEW = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerView.swift',
);
const OBJC_MANAGER = path.join(
  ROOT,
  'ios',
  'LocalPods',
  'PhlixPlayer',
  'PhlixPlayerViewManager.m',
);
const PODSPEC = path.join(ROOT, 'ios', 'LocalPods', 'PhlixPlayer', 'PhlixPlayer.podspec');
const PLAYER_SCREEN = path.join(ROOT, 'src', 'screens', 'PlayerScreen.tsx');

function read(label: string, file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new Error(
      `s-mnative-015 media-session pin cannot be measured: ${label} is missing — FAIL LOUD.`,
    );
  }
}

/** Body slice between two anchors; fails loud if either anchor is absent. */
function slice(src: string, from: string, to: string, _label: string): string {
  const start = src.indexOf(from);
  expect(start).toBeGreaterThan(-1); // anchor (the construct must exist)
  const end = src.indexOf(to, start + from.length);
  expect(end).toBeGreaterThan(start); // terminator anchor
  return src.slice(start, end);
}

/** Strip whole-line comments so prose never satisfies a code-shape pin. */
function codeLines(body: string): string {
  return body
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*'))
    .join('\n');
}

describe('AndroidManifest — the media session service is registered (S-mnative-015)', () => {
  const src = () => read('AndroidManifest.xml', MANIFEST);

  it('(1a) the service entry carries media3 action, the mediaPlayback type and exported=true', () => {
    const s = src();
    const entry = slice(
      s,
      '<service\n            android:name=".player.PhlixMediaSessionService"',
      '</service>',
      'session service entry',
    );
    // media3's OWN constant — the platform's media controls look services up by
    // this exact string, so a near-miss is a session that exists and is never
    // found. (Verified against the pinned media3-session 1.4.1 artifact:
    // MediaSessionService.SERVICE_INTERFACE.)
    expect(s).toContain('<action android:name="androidx.media3.session.MediaSessionService" />');
    expect(entry).toContain('android:exported="true"');
    expect(entry).toContain('android:foregroundServiceType="mediaPlayback"');
    // exported must be a decision on THIS entry, not a leftover: the service is
    // bound by another process (SystemUI), so it is the one exported component.
    expect(entry).toContain('<intent-filter>');
  });

  it('(1b) the Android 14+ type permission is declared', () => {
    // Without it startForeground() refuses for a mediaPlayback service: the
    // notification never posts and the lock-screen controls die with it.
    expect(src()).toContain(
      '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />',
    );
  });
});

describe('android/app/build.gradle — media3-session is on the pinned line (S-mnative-015)', () => {
  it('(2) the session artifact joins the 1.4.1 trio at one version', () => {
    const s = read('build.gradle', GRADLE);
    expect(s).toContain("implementation 'androidx.media3:media3-session:1.4.1'");
    // The trio cross-depends: media3-session pulls exoplayer/common itself, so
    // a second version line is a duplicate-class failure, not a warning.
    const media3Pins = [...s.matchAll(/androidx\.media3:media3-[a-z0-9-]+:([0-9.]+)/g)].map(
      (m) => m[1],
    );
    expect(media3Pins.length).toBeGreaterThanOrEqual(3);
    expect([...new Set(media3Pins)]).toEqual(['1.4.1']);
  });
});

describe('PhlixPlayerView.kt — the session rides the player life (S-mnative-015/017)', () => {
  const code = () => codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));

  it('(3) the builder handles AUDIO_BECOMING_NOISY — the finding-017 cure', () => {
    const init = slice(code(), 'private fun initializePlayer() {', 'private fun releasePlayer() {', 'initializePlayer');
    // Inside the Builder chain (before .build()), not as an afterthought: the
    // flag is a builder property and defaults to FALSE.
    const flagIdx = init.indexOf('.setHandleAudioBecomingNoisy(true)');
    const buildIdx = init.indexOf('.build()');
    expect(flagIdx).toBeGreaterThan(-1);
    expect(buildIdx).toBeGreaterThan(flagIdx);
    // The two audio legs this sits beside stay intact (M14 builder comment).
    expect(init).toContain('.setAudioAttributes(AudioAttributes.DEFAULT, /* handleAudioFocus= */ true)');
    expect(init).toContain('.setWakeMode(C.WAKE_MODE_NETWORK)');
  });

  it('(4) publish rides the fresh player; withdraw runs BEFORE the pipeline release', () => {
    const s = code();
    const init = slice(s, 'private fun initializePlayer() {', 'private fun releasePlayer() {', 'initializePlayer');
    const buildIdx = init.indexOf('.build()');
    const publishIdx = init.indexOf('player?.let { publishSessionPlayer(it) }');
    expect(publishIdx).toBeGreaterThan(buildIdx); // the wrapper reads `player`

    const release = slice(s, 'private fun releasePlayer() {', 'fun onDropViewInstance()', 'releasePlayer');
    const withdrawIdx = release.indexOf('sessionPlayer?.let { PhlixMediaSessionHost.withdraw(it) }');
    const releaseIdx = release.indexOf('player?.release()');
    expect(withdrawIdx).toBeGreaterThan(-1);
    // A session pointed at a RELEASED player is the defect this order prevents:
    // the notification and any connected controller must see the retirement
    // first. The slot is also cleared so nothing hands a dead wrapper back.
    expect(withdrawIdx).toBeLessThan(releaseIdx);
    expect(release.indexOf('sessionPlayer = null')).toBeLessThan(releaseIdx);
  });

  it('(5) the now-playing arm stores the payload and re-posts the live session', () => {
    const arm = slice(code(), 'fun setNowPlaying(', 'private fun publishSessionPlayer', 'setNowPlaying');
    expect(arm).toContain('sessionTitle = title');
    expect(arm).toContain('sessionArtworkUri = artworkUri');
    expect(arm).toContain('mediaSkipNextEnabled = canSkipNext');
    expect(arm).toContain('mediaSkipPreviousEnabled = canSkipPrevious');
    // A settled change is what re-posts the notification — not every call.
    expect(arm).toContain('if (changed) PhlixMediaSessionHost.sessionMetadataChanged()');
  });
});

describe('PhlixMediaSessionService.kt — one session per live player (S-mnative-015)', () => {
  const code = () => codeLines(read('PhlixMediaSessionService.kt', KOTLIN_SESSION));

  it('(5a) the session player is a ForwardingPlayer over the real pipeline', () => {
    const s = code();
    expect(s).toContain(': ForwardingPlayer(delegate) {');
    expect(s).toContain('override fun getMediaMetadata(): MediaMetadata = metadataProvider()');
    // The JS props OVERLAY the container's own metadata instead of replacing
    // it, and an empty one is never written (a "" title would blank a muxed
    // file's real name).
    const builder = s.slice(s.indexOf('internal fun buildPhlixSessionMetadata'));
    expect(builder).toContain('val builder = container.buildUpon()');
    expect(builder).toContain('if (title.isNotEmpty()) builder.setTitle(title)');
    expect(s).toContain('if (artworkUri.isNotEmpty()) builder.setArtworkUri(Uri.parse(artworkUri))');
  });

  it('(5b) skip commands are advertised ONLY while the queue allows the move', () => {
    const s = code();
    const commands = slice(s, 'override fun getAvailableCommands()', 'override fun hasNextMediaItem', 'available commands');
    expect(commands).toContain(
      '.addIf(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, canSkipNext)',
    );
    expect(commands).toContain(
      '.addIf(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, canSkipPrevious)',
    );
    // Independent directions: a tail row has no next and still has a previous.
    expect(s).toContain('override fun hasNextMediaItem(): Boolean = nextEnabledProvider()');
    expect(s).toContain('override fun hasPreviousMediaItem(): Boolean = previousEnabledProvider()');
  });

  it('(5c) a skip is a REQUEST: all four arms mint a name and forward nothing', () => {
    const s = code();
    expect(s).toContain('internal const val PHLIX_SKIP_NEXT = "skipNext"');
    expect(s).toContain('internal const val PHLIX_SKIP_PREVIOUS = "skipPrevious"');
    // media3 sends BOTH the item form and the plain form (the plain
    // seekToPrevious is a 30 s rewind elsewhere — not what this button means
    // here), so all four arms are captured.
    expect(s).toContain('override fun seekToNextMediaItem() = requestSkip(PHLIX_SKIP_NEXT)');
    expect(s).toContain('override fun seekToNext() = requestSkip(PHLIX_SKIP_NEXT)');
    expect(s).toContain('override fun seekToPreviousMediaItem() = requestSkip(PHLIX_SKIP_PREVIOUS)');
    expect(s).toContain('override fun seekToPrevious() = requestSkip(PHLIX_SKIP_PREVIOUS)');
    const request = slice(s, 'private fun requestSkip(eventName: String)', 'private fun skipEnabledFor', 'requestSkip');
    // Gated per direction, and the ONLY effect is the provider call — no
    // play/pause edge is minted from a session (the S-native-02 grammar).
    expect(request).toContain('if (!skipEnabledFor(eventName)) return');
    expect(request).toContain('skipRequestProvider(eventName)');
    expect(request).not.toContain('playWhenReady');
  });

  it('(6) the rendezvous is identity-guarded and the session dies with the player', () => {
    const s = code();
    const withdraw = slice(s, 'fun withdraw(player: PhlixSessionPlayer) {', 'fun sessionMetadataChanged', 'withdraw');
    // A release that already lost the slot (the src swap publishes the next
    // player first) must not point the live session at nothing.
    expect(withdraw).toContain('if (sessionPlayer !== player) return');
    const refresh = slice(s, 'fun refreshSession() {', 'fun refreshNotification', 'refreshSession');
    // No player: take the session AND the service down (the notification goes
    // with it). A swap: re-point the live session, never rebuild — releasing
    // here would blink the notification between titles.
    expect(refresh).toContain('releaseSession()');
    expect(refresh).toContain('stopSelf()');
    expect(refresh).toContain('if (existing.player !== player) existing.setPlayer(player)');
    expect(s).toContain('override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session');
    // The launch tap opens the app; FLAG_IMMUTABLE is mandatory from API 31.
    expect(s).toContain('PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE');
    // Remove before release (media3's own order). NOTE: releaseSession is
    // declared AFTER refreshSession, so the terminator is the file's next
    // top-level const.
    const releaseSession = slice(
      s,
      'private fun releaseSession() {',
      'private const val SESSION_ACTIVITY_REQUEST_CODE',
      'releaseSession',
    );
    expect(releaseSession.indexOf('removeSession(current)')).toBeLessThan(
      releaseSession.indexOf('current.release()'),
    );
  });
});

describe('PhlixPlayerView.swift — Now Playing + remote commands (S-mnative-015)', () => {
  const code = () => codeLines(read('PhlixPlayerView.swift', SWIFT_VIEW));

  it('(7a) the card is written on the player\'s own state and position edges', () => {
    const s = code();
    expect(s).toContain('import MediaPlayer');
    expect(s).toContain('MPNowPlayingInfoCenter.default().nowPlayingInfo');
    // One sync helper, called from every edge — never a per-edge re-implementation.
    expect((s.match(/syncNowPlayingPlaybackState\(/g) ?? []).length).toBe(6);
    const handler = slice(s, 'keyPath == "timeControlStatus"', 'keyPath == "isPlaybackBufferEmpty"', 'timeControlStatus handler');
    const playingIdx = handler.indexOf('case .playing:');
    const pausedIdx = handler.indexOf('case .paused:');
    expect(handler.indexOf('syncNowPlayingPlaybackState(observed)', playingIdx)).toBeGreaterThan(playingIdx);
    expect(handler.indexOf('syncNowPlayingPlaybackState(observed)', pausedIdx)).toBeGreaterThan(pausedIdx);
    // The position edge (S-mnative-016's seek commit) and the duration KVO.
    const emitter = slice(s, 'private func postProgressFrame()', '@objc func seekTo', 'postProgressFrame');
    expect(emitter).toContain('syncNowPlayingPlaybackState(nil)');
    const duration = slice(s, 'keyPath == "duration"', 'private static func sanitizedDurationSeconds', 'duration branch');
    expect(duration).toContain('syncNowPlayingPlaybackState(nil)');
    // The card carries the fields the acceptance names: title, position, rate,
    // duration, artwork.
    expect(s).toContain('MPMediaItemPropertyTitle');
    expect(s).toContain('MPNowPlayingInfoPropertyElapsedPlaybackTime');
    expect(s).toContain('MPNowPlayingInfoPropertyPlaybackRate');
    expect(s).toContain('MPMediaItemPropertyPlaybackDuration');
    expect(s).toContain('MPMediaItemPropertyArtwork');
    // A NaN currentTime would freeze the lock-screen counter — the same
    // non-finite class S-mnative-014 keeps off the bridge.
    const position = slice(s, 'private static func positionSeconds', 'private func loadNowPlayingArtwork', 'positionSeconds');
    expect(position).toContain('seconds.isFinite && seconds >= 0 ? seconds : 0');
  });

  it('(7b) the five remote commands are armed EXACTLY once, and route to the owner', () => {
    const s = code();
    expect((s.match(/MPRemoteCommandCenter\.shared\(\)/g) ?? []).length).toBe(2);
    const arm = slice(s, 'private func armCommandsOnce() {', 'fileprivate func route(', 'armCommandsOnce');
    for (const command of ['playCommand', 'pauseCommand', 'playPauseCommand', 'nextTrackCommand', 'previousTrackCommand']) {
      // playPauseCommand CONTAINS "playCommand" as a prefix, so the count is
      // taken over the exact `.<command>.addTarget` token, not a substring hit.
      expect((arm.match(new RegExp('\\.' + command + '\\.addTarget', 'g')) ?? []).length).toBe(1);
    }
    // Every target routes through the one owner-checking entry point.
    expect((s.match(/PhlixNowPlaying\.shared\.route\(\.(play|pause|toggle|next|previous)\)/g) ?? []).length).toBe(5);
    // Arming is once-per-process (targets on a singleton would otherwise stack
    // and double-fire) and the skip buttons START disabled: a button whose
    // target does not exist is worse than no button (M-MOBILE-33).
    expect(arm).toContain('guard !commandsArmed else { return }');
    expect(arm).toContain('center.nextTrackCommand.isEnabled = false');
    expect(arm).toContain('center.previousTrackCommand.isEnabled = false');
    // Control Center's scrubber is deliberately NOT armed: it would be a fourth
    // completion-handler seek, and S-mnative-016's law pins that count at 3.
    expect(s).not.toContain('MPChangePlaybackPositionCommand');
  });

  it('(7c) the surface is identity-claimed per load and given back on teardown', () => {
    const s = code();
    const load = slice(s, 'private func loadVideo()', 'override func observeValue', 'loadVideo');
    expect(load).toContain('PhlixNowPlaying.shared.claim(self)');
    const teardown = slice(s, 'func teardown() {', 'override func removeFromSuperview()', 'teardown');
    expect(teardown).toContain('PhlixNowPlaying.shared.relinquish(self)');
    // Every write checks the owner: two mounted players cannot share one card
    // or both answer one headset button. (claim is the one deliberate write
    // that must NOT be guarded — it is what establishes the owner.)
    expect((s.match(/guard owner === wrapper else \{ return \}/g) ?? []).length).toBe(4);
    // (the terminator is a FUNC, not the doc comment between them —
    // codeLines() strips every comment line, /// included)
    const relinquish = slice(s, 'func relinquish(', 'func merge(', 'relinquish');
    expect(relinquish).toContain('MPNowPlayingInfoCenter.default().nowPlayingInfo = nil');
    // A src swap starts from an EMPTY card, so the outgoing title's name and
    // art cannot ride the incoming one's first frames.
    const claim = slice(s, 'func claim(', 'func relinquish(', 'claim');
    expect(claim).toContain('MPNowPlayingInfoCenter.default().nowPlayingInfo = [:]');
    expect(claim).toContain('wrapper.publishNowPlaying()');
    // The skip requests mint the two new names and NOTHING else: the
    // state-edge roster stays exactly what S-mnative-001/02 pinned.
    expect((s.match(/onPlaybackEvent\?\(\["event": PhlixNowPlaying\.skipNextName\]\)/g) ?? []).length).toBe(1);
    expect((s.match(/onPlaybackEvent\?\(\["event": PhlixNowPlaying\.skipPreviousName\]\)/g) ?? []).length).toBe(1);
    expect(s).toContain('static let skipNextName = "skipNext"');
    expect(s).toContain('static let skipPreviousName = "skipPrevious"');
  });

  it('(7d) the iOS bridge and the pod carry the arm and the framework', () => {
    const objc = read('PhlixPlayerViewManager.m', OBJC_MANAGER);
    // reactTag FIRST (the S-native-01 routing law) and the same dictionary
    // label Android reads with args.getMap(0).
    expect(objc).toContain(
      'RCT_EXTERN_METHOD(setNowPlaying:(nonnull NSNumber *)reactTag options:(NSDictionary *)options)',
    );
    const podspec = read('PhlixPlayer.podspec', PODSPEC);
    expect(podspec).toMatch(/s\.frameworks\s*=.*"MediaPlayer"/);
  });
});

describe('setNowPlaying is ONE payload across three languages (S-mnative-015)', () => {
  const KEYS = ['title', 'artworkUri', 'canSkipNext', 'canSkipPrevious'];

  it('(8) the JS dispatch, the Kotlin receiver and the Swift receiver agree key-for-key', () => {
    const kotlin = codeLines(read('PhlixPlayerViewManager.kt', KOTLIN_MANAGER));
    const arm = slice(kotlin, '"setNowPlaying" -> {', '"startPiP" -> view.startPiP()', 'receiveCommand arm');
    for (const key of KEYS) {
      // Kotlin reads the dictionary by name...
      expect(arm).toContain(`"${key}"`);
    }
    expect(arm).toContain('args.getMap(0)');
    expect(arm).toContain('view.setNowPlaying(');

    const screen = codeLines(read('PlayerScreen.tsx', PLAYER_SCREEN));
    const forward = slice(screen, 'const forwardNowPlaying = useCallback(', 'useEffect(() => {\n    forwardNowPlaying();', 'forwardNowPlaying');
    for (const key of KEYS) {
      // ...and JS writes the same four keys in one object literal. The two
      // flags ride as ES shorthand (`canSkipNext,`), so accept either form —
      // what the pin owns is the NAME, one contract across three languages.
      expect(forward).toMatch(new RegExp(`${key}[:,]`));
    }
    // The command name is referenced through the typed map, never a bare
    // string (the staged-call-site scan law).
    expect(forward).toContain('PHLIX_PLAYER_COMMANDS.setNowPlaying');

    const swift = codeLines(read('PhlixPlayerView.swift', SWIFT_VIEW));
    const managerArm = slice(swift, '@objc func setNowPlaying(_ reactTag: NSNumber', '@objc func startPiP', 'manager dictionary arm');
    for (const key of KEYS) {
      expect(managerArm).toContain(`options["${key}"]`);
    }
    // Defensive unpack: bridge input is untrusted, so a missing key is "" /
    // false rather than a crash on the force-cast.
    expect(managerArm).toContain('as? String ?? ""');
    expect(managerArm).toContain('as? Bool ?? false');
  });

  it('(8b) the artwork crosses the same absolutize boundary the subtitle URL uses', () => {
    const screen = codeLines(read('PlayerScreen.tsx', PLAYER_SCREEN));
    const forward = slice(screen, 'const forwardNowPlaying = useCallback(', 'useEffect(() => {\n    forwardNowPlaying();', 'forwardNowPlaying');
    expect(forward).toContain('absolutizeApiPath(castPoster)');
    expect(forward).toContain("title: mediaTitle ?? 'Phlix'");
  });

  it('(8c) the payload is a COMMAND, never a MediaItem write (the 012 no-re-prepare law)', () => {
    const kotlin = codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));
    const arm = slice(kotlin, 'fun setNowPlaying(', 'private fun publishSessionPlayer', 'setNowPlaying');
    // Storing + re-posting only: no prepare(), no setMediaItem(), no src write.
    expect(arm).not.toContain('prepare()');
    expect(arm).not.toContain('setMediaItem');
    expect(arm).not.toContain('setSrc');
  });
});

describe('the JS surface: rosters, the skip seam and the untouched grammar (S-mnative-015)', () => {
  it('(9a) setNowPlaying is declared AND cross-platform; the skip names join the event union', () => {
    expect(PHLIX_PLAYER_COMMANDS.setNowPlaying).toBe('setNowPlaying');
    expect([...PHLIX_PLAYER_CROSS_PLATFORM_COMMANDS]).toContain('setNowPlaying');
    const types = read('types.ts', path.join(ROOT, 'src', 'native', 'types.ts'));
    const union = slice(types, 'export interface PlaybackEvent {', 'export interface DownloadEvent {', 'PlaybackEvent');
    expect(union).toContain("'skipNext'");
    expect(union).toContain("'skipPrevious'");
    // The five state edges stay declared (the grammar this step must not widen).
    for (const name of ['ready', 'play', 'pause', 'ended', 'buffering']) {
      expect(union).toContain(`'${name}'`);
    }
  });

  it('(9b) a skip moves the queue and mints NO state edge, NO server report', () => {
    const screen = codeLines(read('PlayerScreen.tsx', PLAYER_SCREEN));
    const arms = slice(screen, "case 'skipNext':", 'if (ct !== undefined) {', 'skip arms');
    expect(arms).toContain("handleQueueSkip(playbackEvent === 'skipNext' ? 'next' : 'previous')");
    expect(arms).not.toContain('setIsPlaying');
    expect(arms).not.toContain('playerSetIsPlaying');
    expect(arms).not.toContain('playbackProgressReporter');
    expect(arms).not.toContain('updatePlaybackNotification');

    const skip = slice(screen, 'const handleQueueSkip = useCallback(', 'const handlePlaybackEvent = useCallback(', 'handleQueueSkip');
    // The dock's own store laws, and the autoplay seam's replace() (a lock-screen
    // skip must not stack a second Player).
    expect(skip).toContain('queue.ownsItem(itemId)');
    expect(skip).toContain('queue.nextTrack()');
    expect(skip).toContain('queue.previousTrack()');
    expect(skip).toContain("skipNav.replace?.('Player'");
    expect(skip).toContain('if (isLiveStream)');
    // The flags the buttons are gated on ARE the store's advance law, read the
    // same way — the lock screen can never offer a move the dock refuses.
    expect(screen).toContain('nextUserIndex(queueIndex, queueTracks.length, queueShuffleOrder, queueRepeat)');
    expect(screen).toContain('prevUserIndex(queueIndex, queueTracks.length, queueShuffleOrder)');
  });

  it('(9c) the S-native-02 state-edge roster is untouched on both bridges', () => {
    const swift = codeLines(read('PhlixPlayerView.swift', SWIFT_VIEW));
    expect((swift.match(/onPlaybackEvent\?\(\["event": "play"\]\)/g) ?? []).length).toBe(1);
    expect((swift.match(/onPlaybackEvent\?\(\["event": "pause"\]\)/g) ?? []).length).toBe(2);
    const kotlin = codeLines(read('PhlixPlayerView.kt', KOTLIN_VIEW));
    const literals = [...kotlin.matchAll(/putString\("event", "(\w+)"\)/g)].map((m) => m[1]);
    expect([...new Set(literals)].sort()).toEqual(['buffering', 'ended', 'pause', 'play', 'ready']);
    // The skip name is the ONE variable-named emission (it carries a name the
    // session file owns), and it is minted from a single arm.
    expect((kotlin.match(/putString\("event", eventName\)/g) ?? []).length).toBe(1);
  });

  it('(9d) the Android-only notifee lane stays guarded (Now Playing is not a banner)', () => {
    const screen = codeLines(read('PlayerScreen.tsx', PLAYER_SCREEN));
    const notif = slice(screen, 'const updatePlaybackNotification = useCallback(', 'const dismissPlaybackNotification = useCallback(', 'updatePlaybackNotification');
    expect(notif).toContain("if (Platform.OS !== 'android') {");
  });
});

describe('the M14 absence-acknowledgment comment is retired; the pause posture is not', () => {
  it('(10) the :283 comment is gone, the hard pause still runs', () => {
    const raw = read('PhlixPlayerView.kt', KOTLIN_VIEW);
    // The condemned sentence (it acknowledged the ABSENCE of a MediaSession as
    // the reason for the pause) must not survive the session's arrival.
    expect(raw).not.toContain('every mainstream player takes without a lock-screen MediaSession');
    expect(raw).toContain('S-mnative-015 (finding mobile-native-015) retires that premise');
    // ...while the posture itself is UNCHANGED: still exactly one onHostPause
    // override, still pausing the player, still honoring the PiP deferral.
    const code = codeLines(raw);
    expect((code.match(/override fun onHostPause\(\)/g) ?? []).length).toBe(1);
    const pauseArm = slice(code, 'override fun onHostPause() {', 'override fun onHostDestroy()', 'onHostPause');
    expect(pauseArm).toContain('player?.pause()');
    expect(pauseArm).toContain('isPhlixPictureInPictureActive');
  });

  it('(10b) the user-facing disclosures no longer claim the gap', () => {
    const readme = read('README.md', path.join(ROOT, 'README.md'));
    expect(readme).not.toContain('What Android still lacks is a **MediaSession');
    expect(readme).toContain('S-mnative-015');
    const developer = read('DEVELOPER.md', path.join(ROOT, 'DEVELOPER.md'));
    expect(developer).not.toContain('honest remaining Android gap is a **MediaSession');
    expect(developer).toContain('PhlixMediaSessionService.kt');
    // The shared command set is TWELVE on every surface that counts it.
    expect(developer).toContain('shared twelve');
    expect(developer).not.toContain('shared eleven');
    const dock = read('MiniPlayerDock.tsx', path.join(ROOT, 'src', 'components', 'player', 'MiniPlayerDock.tsx'));
    expect(dock).not.toContain('no MediaSession/Now-Playing');
  });
});
