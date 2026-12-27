/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/wmin61UiPins.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED, per-describe.
// The a11y-attribute legs (S-ui-17 selected/checked announcements, the
// placeholder-ink token census) are STRUCTURAL: the attribute IS the law and
// no renderer exists to read it off a tree. The rendered-copy legs (M-MOBILE-41
// gesture hints, the ToS honesty line, the queue-answer copy) are BEHAVIOR
// PROXIES for copy the tree does render — their twins: longPressLaws.test.tsx
// (WatchHistory hold-to-remove copy ships in the rendered tree),
// loginScreen.submit.test.tsx (Login flow) and SettingsScreen.test.tsx /
// HubSignInModal.test.tsx; where no twin exists yet the copy leg is a string
// the screen prints and stays as defense-in-depth, named here per the budget
// law. The clamp/seek and bridgeState legs are STRUCTURAL routing conduits —
// the behavior behind them is pinned in PlayerScreen.test.tsx (S441 clamp
// legs) and SyncPlayManager.join.test.ts.
//
// Source-level pins for the W-min61 UI cures (house idiom: the sibling
// keyboardAndSkeleton.test.ts reads screen sources for exactly this class
// of law — an affordance's presence is a string property of the render).

import * as fs from 'fs';
import * as path from 'path';
import { contrastRatio } from '../../utils/textScalePolicy';
import { colors } from '../../theme/tokens';

const read = (rel: string): string =>
  fs.readFileSync(path.resolve(__dirname, '../../..', rel), 'utf8');

describe('M-MOBILE-41 — destructive long-press is discoverable', () => {
  it('WatchHistory states the hold-to-remove gesture where items render', () => {
    const source = read('src/screens/WatchHistoryScreen.tsx');
    // S-ui-40 (phlix-mobile-ui-063): re-blessed from the measured red —
    // the hint dropped its iOS-voiced "Press and" prefix.
    expect(source).toMatch(/Hold an item to remove it/);
    expect(source).toMatch(/onLongPress/);
  });

  it('Collections states the hold-to-delete gesture under its header', () => {
    const source = read('src/screens/CollectionsScreen.tsx');
    // S-ui-40 (phlix-mobile-ui-063): re-blessed from the measured red —
    // the hint dropped its iOS-voiced "Press and" prefix.
    expect(source).toMatch(/Hold a collection to delete/);
    expect(source).toMatch(/onLongPress/);
  });
});

describe('M-MOBILE-48 — detail-page IA untangles', () => {
  const source = read('src/screens/MediaDetailScreen.tsx');

  it('the poster tap is wired to a real action (no empty-press no-op)', () => {
    // The exact dead prop combo `onPress={() => {}}` must not return for
    // the poster. (The conditional playable-else-noop form is explicit,
    // commented, and only for NON-playable types.)
    expect(source).not.toMatch(/<PosterCard[^>]*onPress=\{\(\) => \{\}\}/s);
    expect(source).toMatch(/isPlayableType\(item\.type\)[\s\S]{0,120}handleResume[\s\S]{0,40}handlePlay/);
  });

  it('Resume keeps a start-over path that says so', () => {
    // S-monce-009 (finding mobile-once-006): the arm was `handlePlay`, which
    // for a SERIES re-entered the next-up resolver and could not zero the
    // position — the start-over intent now owns its own handler. The law this
    // pin guards is unchanged and still strictly pinned: the long-press must
    // exist, must stay gated on hasResumePosition (no arm without a resume to
    // escape), and must route to the start-over handler. Its zero-position
    // behavior rides the behavioral legs in
    // src/screens/__tests__/MediaDetailScreen.test.tsx.
    expect(source).toMatch(/onLongPress=\{hasResumePosition \? handleStartOver : undefined\}/);
    // S-ui-40 (phlix-mobile-ui-063): re-blessed from the measured red —
    // hint and visible overlay both dropped the iOS-voiced "Press and"
    // prefix (case-sensitive match also convicts a revert).
    expect(source).toMatch(/Hold to start from the beginning/);
  });

  it('exactly one rating UI renders on the detail page', () => {
    // UserRatingPicker removed from this screen AND from the tree (its file
    // joined the zero-call-site deletion list); the inline row remains.
    expect(source).not.toMatch(/<UserRatingPicker/);
    expect(source).toMatch(/handleStarPress/);
    expect(fs.existsSync(path.resolve(__dirname, '../../..', 'src/components/UserRatingPicker.tsx'))).toBe(false);
  });

  it('a queued download tap answers instead of silently no-oping', () => {
    expect(source).toMatch(/Already in the queue/);
  });
});

describe('M-MOBILE-48 — Login footer stops asserting an unwritten contract', () => {
  it('no dead "Terms of Service" claim survives', () => {
    const source = read('src/screens/LoginScreen.tsx');
    expect(source).not.toMatch(/agree to our Terms of Service/);
    expect(source).toMatch(/its access terms are set/);
  });
});

describe('M-MOBILE-27 — the clamped seek boundary', () => {
  it('PlayerScreen seeks through clampSeekSeconds, not raw cmd.position', () => {
    const source = read('src/screens/PlayerScreen.tsx');
    expect(source).toMatch(/clampSeekSeconds\(cmd\.position, durationRef\.current\)/);
    expect(source).not.toMatch(/dispatchPlayerCommand\(playerRef, 'seekTo', \[cmd\.position\]\)/);
  });
});

describe('M-MOBILE-54/26 — group playbackState narrows at the parser', () => {
  // S-mobile-once-34c stale-name re-anchor (test-surface leg of the 34
  // chain): the hand-rolled `handleGroupState` the title named was deleted
  // by S-mobile-once-34; the group-adoption path that routes playback_state
  // through the boundary decoder is now `bridgeState` — the same re-anchor
  // 34b applied to the src docblocks (S-mobile-once-34b commit message).
  // The `:301` coordinate this comment carried had also drifted (the
  // decoder's checked cast is the `includes` arm INSIDE wirePlaybackState);
  // the pin now names no line so it cannot rot again. Assertions unchanged.
  it('bridgeState routes playback_state through wirePlaybackState', () => {
    const source = read('src/syncplay/SyncPlayService.ts');
    expect(source).toMatch(/playbackState: wirePlaybackState\(groupData\.playback_state\)/);
    // The unchecked double-cast the finding named must not return; the
    // whitelisted cast INSIDE wirePlaybackState (its `includes` arm) is the
    // checked kind and stays.
    expect(source).not.toMatch(/groupData\.playback_state as string/);
  });
});

// ── Review mobile__gameux M4 + asphp C1 — the gated join is joinable ───────
// A private room's whole point is a shared Room ID; until this lane the Join
// tab had NO password field and neither connectWithRoom leg carried the
// SPEC §4 gate digest — gated rooms were silently unjoinable from mobile and
// auto-reconnects dropped members. Source-level pins (house idiom) keep the
// affordance and both digest legs from regressing away.
describe('M4/C1 — SyncPlayModal gated-join surface', () => {
  const source = read('src/components/syncplay/SyncPlayModal.tsx');

  it('the Join tab carries a password field', () => {
    expect(source).toMatch(/value=\{joinPassword\}/);
    expect(source).toMatch(/secureTextEntry/);
  });

  it('join-by-id forwards the password into the REST join', () => {
    expect(source).toMatch(/handleJoinRoom\(joinRoomId\.trim\(\), joinPassword/);
  });

  it('BOTH connect legs carry the SPEC §4 gate digest to the socket', () => {
    // join: proven plaintext → hashed carrier
    expect(source).toMatch(/hashGroupPassword\(roomPassword\)/);
    // create-with-gate: same carrier for the post-open WS join
    expect(source).toMatch(/hashGroupPassword\(password\)/);
  });
});

// ── S-ui-17 (phlix-mobile-ui-052/054) — states announced, placeholders AA ──
// Selected/toggled state used to live ONLY in style props (highlighted tab,
// colored day-chip, active-row border + ✓) — a screen reader heard static
// elements with no state. Separately, PC still rendered the convicted #666
// placeholder ink (2.33:1 on the #2d2d44 ground) and #888 hints sat at 3.77:1
// there — advisory-floor, not AA. (Login's #1a1a2e input fill already
// measured 4.81 on #888; the token move there is unification, not a rescue.)
// The cure: an accessibilityState
// annotation on every selectable/toggleable control in the named surfaces,
// and one colors.placeholderText token (#999) whose contrast the app's own
// WCAG math convicts at ≥4.5 on the darkest input grounds.
describe('S-ui-17 — selected/toggled states announced to screen readers (phlix-mobile-ui-052)', () => {
  it('ParentalControls tabs declare the tab role and carry selected state', () => {
    const source = read('src/screens/ParentalControlsScreen.tsx');
    expect(source).toMatch(/accessibilityRole="tab"/);
    expect(source).toMatch(
      /accessibilityState=\{\{ selected: activeTab === tab \}\}/
    );
  });

  it('ParentalControls day chips announce membership; the schedule Switch announces checked', () => {
    const source = read('src/screens/ParentalControlsScreen.tsx');
    expect(source).toMatch(
      /accessibilityState=\{\{ selected: scheduleForm\.daysOfWeek\.includes\(day\.value\) \}\}/
    );
    expect(source).toMatch(
      /accessibilityState=\{\{ checked: scheduleForm\.isActive \}\}/
    );
  });

  it('ServerSwitcher rows announce the active server (not just the ✓ glyph)', () => {
    const source = read('src/components/ServerSwitcher.tsx');
    expect(source).toMatch(/accessibilityState=\{\{ selected: isActive \}\}/);
  });

  it('Settings connection-mode options announce which mode is selected', () => {
    const source = read('src/screens/SettingsScreen.tsx');
    expect(source).toMatch(
      /accessibilityState=\{\{ selected: connectionMode === 'direct' \}\}/
    );
    expect(source).toMatch(
      /accessibilityState=\{\{ selected: connectionMode === 'relay' \}\}/
    );
  });

  it('every named surface carries at least one accessibilityState announcement', () => {
    for (const rel of [
      'src/screens/ParentalControlsScreen.tsx',
      'src/components/ServerSwitcher.tsx',
      'src/screens/SettingsScreen.tsx',
    ]) {
      const lines = read(rel).split('\n').filter((l) => l.includes('accessibilityState'));
      expect(lines.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('S-ui-17 — placeholder ink meets AA contrast (phlix-mobile-ui-054)', () => {
  it('the token is pinned and clears the AA meta floor on its real grounds', () => {
    // The grounds placeholders ACTUALLY sit on, mirroring the MW-104 anchor
    // math (textScalePolicy.test.ts: '#888 vs #1a1a2e' the sheet, '#888 vs
    // #2d2d44' the fill): #2d2d44 behind the PC modal-sheet inputs and the
    // tagInput, and #1a1a2e — LoginScreen's styles.input backgroundColor, a
    // sheet-local literal, NOT the inputBackground (#1a1a1a) token. #999
    // measures 4.69 on the #2d2d44 ground and 5.99 on the #1a1a2e ground —
    // AA outright on both; the #1a1a1a arm stays as a defensive token
    // ground (6.11). The retired #888 sat at a sub-AA 3.77 on #2d2d44
    // (advisory floor only) while on Login's real ground it measured 4.81 —
    // already AA — and #666 stays convicted at 2.33.
    expect(colors.placeholderText).toBe('#999');
    expect(contrastRatio(colors.placeholderText, '#2d2d44')).toBeGreaterThanOrEqual(4.5); // placeholder on the PC input ground
    expect(contrastRatio(colors.placeholderText, '#1a1a2e')).toBeGreaterThanOrEqual(4.5); // placeholder on the Login ground
    expect(contrastRatio(colors.placeholderText, '#1a1a1a')).toBeGreaterThanOrEqual(4.5); // inputBackground token ground (defensive)
  });

  it('ParentalControls placeholders left the convicted #666 for the token', () => {
    const source = read('src/screens/ParentalControlsScreen.tsx');
    expect(source).not.toContain('#666');
    expect(source).toContain('placeholderTextColor={colors.placeholderText}');
  });

  it('Login placeholders left the sub-AA #888 for the token', () => {
    const source = read('src/screens/LoginScreen.tsx');
    expect(source).not.toMatch(/placeholderTextColor="#888"/);
    expect(source).toContain('placeholderTextColor={colors.placeholderText}');
  });
});
