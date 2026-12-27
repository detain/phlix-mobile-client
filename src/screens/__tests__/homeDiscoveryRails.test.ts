/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/homeDiscoveryRails.test.ts
//
// Gate category [S-mui-016 / finding mobile-ui-018]: MIXED - the sign-in
// gate, swallow-to-empty hide and blackout-exemption legs are fan-out
// WIRING conduit laws (HomeScreen's full navigation/auth harness is
// deliberately not built in this repo - the header adjudicates the venue);
// the render-door and press-semantics legs are BEHAVIOR PROXIES whose twin
// is owed S-mui-015.
//
// S-mobile-once-36b (finding phlix-mobile-once-036, priority 2 — test half).
//
// Part-1 (S-mobile-once-36 @8d58457) wired the Next Up / Most Watched home
// rails for real (UserManager.getNextUp → GET /users/me/next-up,
// getMostWatched → GET /media/most-watched) with the load fan-out on
// HomeScreen. This file pins the THREE screen-level laws the rails live by,
// per the repo's HomeScreen convention (source-pins — there is no React
// renderer in the test deps; the render-mount precedent,
// sequencedLoaders.test.tsx, carries a pre-existing foreign red and is
// deliberately not widened by this lane):
//
//   1. SIGN-IN GATE — each rail request is issued only when a user exists;
//      signed out, the fan-out resolves empty placeholders instead.
//   2. GRACEFUL HIDE — each request's .catch swallows to [] so an
//      unreachable rail renders nothing rather than poisoning the row.
//   3. BLACKOUT EXEMPTION — the rails are NOT fed to the sealed
//      homeServerBlackout three-key policy (recentlyAdded/continueWatching/
//      libraries): a discovery-rail outage must never blank the home screen.
//      Pinned both ways: the blackout input object stays exactly three keys,
//      and the source carries no nextUpFailed/mostWatchedFailed flags at all.
//
// Also pins the render doors: each section mounts only when its list is
// non-empty, with the deliberate press semantics — Next Up rows go through
// the resume door (handleContinueWatchingPress), Most Watched rows through
// the plain browse door (handleMediaPress).

import * as fs from 'fs';
import * as path from 'path';

const source = fs
  .readFileSync(path.join(__dirname, '../HomeScreen.tsx'), 'utf8')
  .replace(/\s+/g, ' ');

describe('HomeScreen discovery rails (S-mobile-once-36 priority 2)', () => {
  it('gates each rail request behind a signed-in user', () => {
    expect(source).toMatch(
      /user \? userManager\.getNextUp\(\)[\s\S]{0,120}: Promise\.resolve\(\[\]\)/
    );
    expect(source).toMatch(
      /user \? userManager\.getMostWatched\(\)[\s\S]{0,120}: Promise\.resolve\(\[\]\)/
    );
  });

  it('swallows each rail failure to [] (graceful hide, never a rejected fan-out)', () => {
    expect(source).toMatch(
      /userManager\.getNextUp\(\)\.catch\(\(\) => \{ return \[\]; \}\)/
    );
    expect(source).toMatch(
      /userManager\.getMostWatched\(\)\.catch\(\(\) => \{ return \[\]; \}\)/
    );
  });

  it('feeds the sealed blackout policy exactly its three keys — never the rails', () => {
    expect(source).toMatch(
      /homeServerBlackout\( \{ recentlyAdded: recentFailed, continueWatching: continueFailed, libraries: librariesFailed, \}/
    );
    // Absence teeth: the rails have NO failure flags to feed, so a future
    // edit that routes a rail outage into the blackout must first introduce
    // one of these names and redden this pin.
    expect(source).not.toMatch(/nextUpFailed|mostWatchedFailed/);
  });

  it('mounts each section only when non-empty, on its intended press door', () => {
    // Next Up = resume door (same handler the Continue Watching row uses).
    expect(source).toMatch(
      /nextUp\.length > 0[\s\S]*?title="Next Up"[\s\S]*?onItemPress=\{handleContinueWatchingPress\}/
    );
    // Most Watched = plain browse door (no position to resume from).
    expect(source).toMatch(
      /mostWatched\.length > 0[\s\S]*?title="Most Watched"[\s\S]*?onItemPress=\{handleMediaPress\}/
    );
  });
});
