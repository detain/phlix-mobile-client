/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL INVARIANT —
// legitimate. The manifest/plist intent rows and the JS intake table are
// OS-surface registration; jest cannot install an app. Not a behavior proxy.

// src/navigation/__tests__/deepLinkIntents.gate.test.ts
//
// phlix-mobile-client__native::S-mnative-021 (review finding mobile-native-023):
// deep-link registration used to be SCHEME-WIDE on both platforms — one
// AndroidManifest <data android:scheme="phlix"/> filter and iOS
// CFBundleURLSchemes — so any installed app could fire any `phlix://` route
// at the exported activity. Cure: the linking.ts route set is mirrored into
// PHLIX_DEEP_LINK_INTENTS (host + Android pathPattern per route; host-only
// where the URI path is empty, since no anchored pattern matches one), the
// manifest carries exactly one VIEW filter per row, and the JS intake
// (deepLinkGate) enforces the same table — which is the iOS restriction, the
// plist having no host grammar to express it in.
//
// Pinned laws:
//   1. ROW-FOR-ROW EQUALITY: the set of (host, pathPattern) <data> elements
//      in AndroidManifest.xml equals the mirror table, which is itself
//      derived from PHLIX_LINKING_CONFIG by an independent walk here — a new
//      linked route with no manifest filter, or a stale filter with no
//      route, fails loud.
//   2. THE SCHEME-WIDE REGISTRATION IS DEAD: no bare
//      `<data android:scheme="phlix" />` element survives.
//   3. THE ACCEPTANCE CASE the finding names: a foreign route
//      (`phlix://whatever`) is rejected by the intake law — never handed to
//      the container, never parked — while every registered route is
//      accepted.
//   4. iOS DISCLOSURE: the plist keeps the scheme (platform design) and
//      carries the S-mnative-021 note pointing at the JS gate, so the
//      asymmetry is written down, not implied.

import fs from 'fs';
import path from 'path';

import {
  PHLIX_LINKING_CONFIG,
  PHLIX_DEEP_LINK_INTENTS,
  androidIntentForPath,
  isRegisteredPhlixDeepLink,
  type PhlixDeepLinkIntent,
} from '../linking';
import {
  createGatedLinking,
  peekPendingDeepLink,
  clearPendingDeepLink,
  replayDeepLinkUrl,
  type DeepLinkSource,
} from '../deepLinkGate';

const manifest = fs.readFileSync(
  path.resolve(__dirname, '../../../android/app/src/main/AndroidManifest.xml'),
  'utf8'
);
// Comments carry historical `<data …/>` prose (the retired scheme-wide
// registration is named in the S-mnative-021 note); parsing must see
// ELEMENTS only, so every structural read below runs on the comment-stripped
// document.
const manifestElements = manifest.replace(/<!--[\s\S]*?-->/g, '');
const plist = fs.readFileSync(
  path.resolve(__dirname, '../../../ios/PhlixMobile/Info.plist'),
  'utf8'
);

// ---------------------------------------------------------------------------
// Independent re-derivation of the route set (anti-vacuity): walk the config
// object here WITHOUT reusing flattenLinkingRoutes, and map each leaf path to
// its intent pair through the exported helper only.
// ---------------------------------------------------------------------------

type Node = {
  screens?: Record<string, string | Node>;
  path?: string;
};

function leafPaths(node: Node, parent: string): string[] {
  const out: string[] = [];
  for (const value of Object.values(node.screens ?? {})) {
    const own = typeof value === 'string' ? value : value.path ?? '';
    const full = [parent, own].filter((s) => s.length > 0).join('/');
    if (typeof value === 'string') {
      out.push(full);
    } else {
      out.push(...leafPaths(value, full));
    }
  }
  return out;
}

const expectedIntents: PhlixDeepLinkIntent[] = leafPaths(
  PHLIX_LINKING_CONFIG as unknown as Node,
  ''
).map((p) => ({ route: p, path: p, ...androidIntentForPath(p) }));

const rowKey = (i: { host: string; pathPattern: string | null }): string =>
  `${i.host}\u0000${i.pathPattern ?? ''}`;

const sortedRows = (
  rows: ReadonlyArray<{ host: string; pathPattern: string | null }>
) => [...rows].map(rowKey).sort();

describe('deepLinkIntents — mirror table is derived, not hand-copied', () => {
  it('the table has teeth (the real route set, every host static)', () => {
    expect(PHLIX_DEEP_LINK_INTENTS.length).toBeGreaterThanOrEqual(20);
    for (const intent of PHLIX_DEEP_LINK_INTENTS) {
      expect(intent.host).toMatch(/^[a-z][a-z0-9-]*$/);
      // Param-free rows pin host only (empty-path law); param rows pin the
      // documented + wildcard for their slots.
      if (intent.pathPattern !== null) {
        expect(intent.pathPattern.startsWith('/')).toBe(true);
      }
    }
  });

  it('PHLIX_DEEP_LINK_INTENTS equals an independent walk of the config', () => {
    expect(sortedRows(PHLIX_DEEP_LINK_INTENTS)).toEqual(
      sortedRows(expectedIntents)
    );
  });
});

describe('deepLinkIntents — AndroidManifest mirrors the table row for row', () => {
  // Every <data> element carrying the phlix scheme, with its host and
  // optional pathPattern. One per VIEW filter — the parse itself pins that
  // no filter holds two phlix <data> elements (the merge law).
  const dataRows = [
    ...manifestElements.matchAll(
      /<data android:scheme="phlix"(?: android:host="([^"]+)")?(?: android:pathPattern="([^"]+)")?\s*\/>/g
    ),
  ].map((m) => ({ host: m[1] ?? '', pathPattern: m[2] ?? null }));

  it('the scheme-wide registration is dead', () => {
    // No <data> element may carry the scheme ALONE (the retired shape was
    // `<data android:scheme="phlix" />`); every surviving element pins a
    // host, asserted next.
    expect(manifestElements).not.toMatch(/<data android:scheme="phlix"\s*\/>/);
  });

  it('every phlix <data> element names a host (no hostless row)', () => {
    expect(dataRows.length).toBeGreaterThan(0);
    for (const row of dataRows) {
      expect(row.host.length).toBeGreaterThan(0);
    }
  });

  it('the manifest (host, pathPattern) set equals the mirror table', () => {
    expect(sortedRows(dataRows)).toEqual(sortedRows(PHLIX_DEEP_LINK_INTENTS));
  });

  it('each row lives in its own VIEW intent-filter (pairing law)', () => {
    const filters = manifestElements
      .split('<intent-filter>')
      .slice(1)
      .map((chunk) => chunk.split('</intent-filter>')[0]);
    const viewFilters = filters.filter((f) =>
      f.includes('android.intent.action.VIEW')
    );
    const nonViewWithPhlix = filters.filter(
      (f) =>
        !f.includes('android.intent.action.VIEW') &&
        f.includes('android:scheme="phlix"')
    );
    expect(nonViewWithPhlix).toEqual([]);
    expect(viewFilters.length).toBe(PHLIX_DEEP_LINK_INTENTS.length);
    for (const f of viewFilters) {
      const rows = f.match(/<data /g) ?? [];
      expect(rows.length).toBe(1);
    }
  });
});

describe('deepLinkIntents — the intake law (finding mobile-native-023)', () => {
  /** Sample URL per row: bare host when host-only, one segment for /+,
   *  the literal tail otherwise. */
  function sampleUrl(intent: PhlixDeepLinkIntent): string {
    if (intent.pathPattern === null) {
      return `phlix://${intent.host}`;
    }
    const tail = intent.pathPattern === '/+' ? 'sample-value' : intent.pathPattern.slice(1);
    return `phlix://${intent.host}/${tail}`;
  }

  it('accepts a sample URL for EVERY registered row', () => {
    for (const intent of PHLIX_DEEP_LINK_INTENTS) {
      expect(isRegisteredPhlixDeepLink(sampleUrl(intent))).toBe(true);
    }
  });

  it('rejects a foreign route — the finding\'s acceptance case', () => {
    expect(isRegisteredPhlixDeepLink('phlix://whatever')).toBe(false);
    expect(isRegisteredPhlixDeepLink('phlix://definitely-not-a-route')).toBe(
      false
    );
    expect(isRegisteredPhlixDeepLink('phlix://media')).toBe(false); // param-less spelling
    expect(isRegisteredPhlixDeepLink('phlix://livetv/other')).toBe(false); // literal tail
    expect(isRegisteredPhlixDeepLink('https://app.phlix.example/media/1')).toBe(
      false
    ); // foreign scheme
    expect(isRegisteredPhlixDeepLink('phlix://')).toBe(false); // empty authority
  });

  it('matches the platform case-fold on host', () => {
    expect(isRegisteredPhlixDeepLink('phlix://SETTINGS')).toBe(true);
    expect(isRegisteredPhlixDeepLink('phlix://Media/42')).toBe(true);
  });
});

describe('deepLinkIntents — gated intake drops foreign phlix routes before park AND forward', () => {
  function makeFakeSource() {
    let initial: string | null = null;
    const listeners: Array<(url: string) => void> = [];
    const source: DeepLinkSource = {
      getInitialURL: async () => initial,
      addURLListener: (onUrl) => {
        listeners.push(onUrl);
        return () => {
          const i = listeners.indexOf(onUrl);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
    };
    return {
      source,
      setInitial: (url: string | null) => {
        initial = url;
      },
      emit: (url: string) => listeners.forEach((l) => l(url)),
    };
  }

  beforeEach(() => clearPendingDeepLink());

  it('a warm foreign route while signed out is neither forwarded nor parked', () => {
    const fake = makeFakeSource();
    const linking = createGatedLinking(fake.source, () => false);
    const received: string[] = [];
    linking.subscribe!((url) => received.push(url));
    fake.emit('phlix://whatever');
    expect(received).toEqual([]);
    expect(peekPendingDeepLink()).toBeNull(); // not parked — dropped at the gate
  });

  it('a warm foreign route with the gate open still never reaches the container', () => {
    const fake = makeFakeSource();
    const linking = createGatedLinking(fake.source, () => true);
    const received: string[] = [];
    linking.subscribe!((url) => received.push(url));
    fake.emit('phlix://whatever');
    expect(received).toEqual([]);
  });

  it('a registered route still parks and forwards exactly as before', () => {
    const fake = makeFakeSource();
    const closed = createGatedLinking(fake.source, () => false);
    closed.subscribe!(() => {});
    fake.emit('phlix://media/42');
    expect(peekPendingDeepLink()).toBe('phlix://media/42');

    clearPendingDeepLink();
    const open = createGatedLinking(fake.source, () => true);
    const received: string[] = [];
    open.subscribe!((url) => received.push(url));
    fake.emit('phlix://media/42');
    expect(received).toEqual(['phlix://media/42']);
  });

  it('getInitialURL with a foreign route yields null and parks nothing', async () => {
    const fake = makeFakeSource();
    fake.setInitial('phlix://whatever');
    const linking = createGatedLinking(fake.source, () => false);
    await expect(linking.getInitialURL!()).resolves.toBeNull();
    expect(peekPendingDeepLink()).toBeNull();
  });

  it('replay refuses a foreign route even when the resolver would hit', () => {
    const dispatched: unknown[] = [];
    const ok = replayDeepLinkUrl(
      'phlix://whatever',
      (action) => dispatched.push(action),
      () => ({ index: 0, routes: [{ name: 'Main', key: 'Main' }] })
    );
    expect(ok).toBe(false);
    expect(dispatched).toEqual([]);
  });
});

describe('deepLinkIntents — iOS posture is disclosed, not silent', () => {
  it('the plist still registers the scheme (the platform has no host key)', () => {
    expect(plist).toContain('<key>CFBundleURLSchemes</key>');
    expect(plist).toContain('<string>phlix</string>');
  });

  it('the plist carries the S-mnative-021 note pointing at the JS gate', () => {
    // The finding asks the iOS side to restrict hosts; CFBundleURLTypes
    // cannot express that, so the cure is the gate + this disclosure. The
    // pin is on the pointer, not prose wording: the note must name both the
    // finding and the enforcement seam.
    expect(plist).toContain('mobile-native-023');
    expect(plist).toContain('deepLinkGate.ts');
  });
});
