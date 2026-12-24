/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/navigation/linking.ts
//
// M-MOBILE-17 (review mobile__gameux M-F, part b — external entry). Until now
// the app had NO way in from outside: no `linking` prop on the
// NavigationContainer, no OS url handling, no scheme registration in either
// manifest. A `phlix://` link typed, messaged, or scanned anywhere opened
// nothing.
//
// THE LAW: only routes that actually EXIST in RootNavigator are mapped —
// unknown links resolve to nothing and are dropped by react-navigation
// itself (honest failure). Registering phantom routes to make links "work"
// is forbidden. Param-required routes are mapped ONLY where every required
// param arrives through the path itself: `Cast` is deliberately absent
// because its `streamUrl` can never come from a URL (it is minted per
// playback request); `PhotoViewer` stays in-app for the same reason
// (session-scoped context); `PhotoAlbum` is absent because
// `RootStackParamList` requires BOTH `albumId` and `libraryId` while a path
// of the shape `album/:albumId/photos` carries only one — such a link
// deterministically renders ErrorView (r1 shipped exactly that mapping and
// a test pinned the broken resolution; r2 removed both — re-adding it
// needs a screen-side libraryId guard AND a real wire producer, and the
// estate today has none: windows emits only media/play/accept-invite/
// server/internal).
//
// AUTH COLD-START (M-MOBILE-67, review mobile__gameux Major 9 — CURED): a link
// that arrives while the session is unauthenticated used to resolve against
// the Login-only tree and be dropped by react-navigation, silently. It is now
// PARKED by the gate in src/navigation/deepLinkGate.ts (latest-wins, one slot)
// and replayed through this same config the moment the tree can host its
// routes. Resolution law is unchanged: unmapped paths are still dropped,
// honestly — the gate parks requests, it does not invent routes.
//
// SCHEME PARITY with the windows client (`deepLinkValidator.ts`, W3
// unification): `phlix://media/{id}` and `phlix://play/{id}` mean the same
// thing on every Phlix desktop. The other paths are mobile-route names kept
// literal so a maintainer can read a link and predict its screen.
//
// react-navigation's `linking` prop subscribes to `Linking.getInitialURL` /
// the `url` event at the container root (useLinking.native) — cold-start AND
// warm links need no extra wiring here, and NO new dependency was added.

import type {
  LinkingOptions,
  NavigationState,
} from '@react-navigation/native';
import type { RootStackParamList } from '../types/navigation';

/** Registered scheme(s). Single custom scheme; https app-links are absent
 *  because they require per-domain assetlinks.json / apple-app-site-
 *  association hosting that this client does not control (disclosed gap,
 *  not silently dropped). */
export const PHLIX_URL_PREFIXES = ['phlix://'];

/**
 * The nested screen map. TYPING SEAM: react-navigation's
 * `LinkingOptions<RootStackParamList>` only types the FIRST level against
 * the param list — full nested typing would need `NavigatorScreenParams`
 * threading through RootStackParamList/TabParamList (a cross-screen types
 * refactor outside this lane). Behavior is instead pinned at runtime by
 * src/navigation/__tests__/linking.test.ts, which drives the REAL
 * `getStateFromPath` over this exact object.
 */
export const PHLIX_LINKING_CONFIG = {
  initialRouteName: 'Main',
  screens: {
    Main: {
      initialRouteName: 'Home',
      screens: {
        Home: {
          screens: {
            HomeMain: 'home',
            Recommendations: 'recommendations',
            // windows parity: phlix://media/{itemId}
            MediaDetail: 'media/:itemId',
          },
        },
        Library: {
          screens: {
            LibraryMain: 'library',
          },
        },
        Search: 'search',
        Downloads: 'downloads',
        Settings: 'settings',
      },
    },
    // windows parity: phlix://play/{itemId}
    Player: 'play/:itemId',
    Favorites: 'favorites',
    WatchHistory: 'history',
    Collections: 'collections',
    CollectionDetail: 'collection/:collectionId',
    Music: 'music',
    MusicAlbum: 'album/:albumName',
    Photos: 'photos',
    // PhotoAlbum deliberately absent — required `libraryId` can never arrive
    // through a path (see THE LAW above + the r2 test). Re-adding needs both
    // a screen guard and a real producer.
    LiveTv: 'livetv',
    LiveTvRecordings: 'livetv/recordings',
    Profiles: 'profiles',
    Passkeys: 'passkeys',
    // S-mobile-once-01 (phlix-mobile-once-001 critical): the Settings
    // "Parental Controls" row. Param-free, so a path addresses it honestly —
    // same class as Passkeys/Profiles above. The screen was already
    // registered (routeRegistration gate era); this closes the linking leg,
    // and src/navigation/__tests__/registeredRoutesGuard.test.ts now keeps
    // the whole table honest.
    ParentalControls: 'parental-controls',
    // S-mobile-once-44 (phlix-mobile-once-044): the Settings→About row.
    // Param-free, so a path addresses it honestly — same class as
    // Passkeys/Profiles/ParentalControls above; registeredRoutesGuard keeps
    // the whole table honest.
    About: 'about',
    // S-mobile-once-33 (phlix-mobile-once-033): the Quick-Connect approver
    // leg. The LoginScreen entry affordance parks exactly this URL and the
    // post-auth replay resolves it here; the screen only exists behind the
    // auth gate, so a cold unsigned link parks honestly instead of lying
    // with a 404-to-nowhere. registeredRoutesGuard keeps the table honest.
    QuickConnect: 'quick-connect',
    // S-mobile-once-10 (phlix-mobile-once-008): the hub member surfaces.
    // SharedWithMe/Requests are param-free (same class as About/
    // ParentalControls above); AcceptInvite carries its token IN THE PATH —
    // the windows client mints `phlix://accept-invite/{token}`
    // (deepLinkValidator.ts KNOWN_HOSTS + the base64url ≤256-char law), so
    // every required param arrives through the path itself and the mapping
    // is honest under THE LAW. registeredRoutesGuard keeps the table honest.
    SharedWithMe: 'shared-with-me',
    Requests: 'requests',
    AcceptInvite: 'accept-invite/:token',
  },
};

export const PHLIX_LINKING: LinkingOptions<RootStackParamList> = {
  prefixes: PHLIX_URL_PREFIXES,
  // Documented typing seam (see PHLIX_LINKING_CONFIG above): the object's
  // SHAPE is runtime-verified against real routes by the linking suite.
  config:
    PHLIX_LINKING_CONFIG as unknown as LinkingOptions<RootStackParamList>['config'],
};

/**
 * `phlix://media/42` → `media/42`; anything outside the registered prefix →
 * undefined. Mirrors the scheme-stripping step of @react-navigation/native's
 * extractPathFromURL for OUR prefix set (single custom scheme, path follows
 * the authority separator directly).
 */
export function extractPhlixPath(url: string): string | undefined {
  if (!url.startsWith('phlix://')) {
    return undefined;
  }
  const rest = url.slice('phlix://'.length).replace(/^\/+/, '');
  return rest.length > 0 ? rest : undefined;
}

/**
 * Pure resolver mirroring the production pipeline: prefix strip (above) +
 * react-navigation's `getStateFromPath` over the SAME config the container
 * uses. The `getStateFromPath` function is injected (loosely typed) so this
 * module keeps a navigation-runtime-free import surface for tests and future
 * callers that want to validate a link without navigating.
 */
export function resolvePhlixUrl(
  url: string,
  getStateFromPath: (
    path: string,
    options: unknown
  ) => NavigationState | Partial<NavigationState> | undefined
): NavigationState | Partial<NavigationState> | undefined {
  const path = extractPhlixPath(url);
  if (path === undefined) {
    return undefined;
  }
  return getStateFromPath(path, PHLIX_LINKING_CONFIG);
}

// ---------------------------------------------------------------------------
// S-mnative-021 (review finding mobile-native-023): the OS INTENT MIRROR
// TABLE. Until now the scheme was registered scheme-wide on both platforms —
// Android had one `<data>` element naming only the scheme, iOS registers
// CFBundleURLSchemes per scheme — so ANY installed app (or any web page on
// iOS) could fire ANY `phlix://…` URL and launch the activity, with the JS
// drop as the only line of defense. Cure: every route's OS registration pins
// its host (plus the path shape where the route carries a param), derived
// from THIS route set; the iOS intake — where the platform offers no host
// grammar at all — enforces the same table in JS
// (src/navigation/deepLinkGate.ts).
//
// Android URI parsing for a custom scheme: the FIRST segment after
// `phlix://` IS the URI host and the remainder is the path —
// `phlix://media/42` is host=media path=/42, while `phlix://favorites` is
// host=favorites with an EMPTY path (Uri.parse does not normalize it to
// `/`). A <data> pathPattern is anchored, so NO pattern can match that empty
// path — a param-free route therefore pins android:host with NO pathPattern
// (pinning `/` would stop `phlix://favorites` cold: a functional regression
// the finding does not ask for; extra segments under a known host still
// resolve to nothing and are dropped by THE LAW). A route with a param slot
// pins the documented `+` wildcard (one or more of ANY character).
//
// Within ONE <intent-filter> the <data> attributes merge into independent
// per-attribute sets (a URI passes if its host is in the host set AND its
// path in the path set), so hosts and paths CANNOT be paired inside a single
// filter — each row of the table below needs its own <intent-filter>. The
// manifest carries exactly one VIEW filter per row, held equal by
// src/navigation/__tests__/deepLinkIntents.gate.test.ts.
// ---------------------------------------------------------------------------

/** One OS-registered deep-link intent: the route it serves, its linking
 *  path, and the (host, pathPattern) pair both platforms pin against.
 *  pathPattern null = host-only registration (param-free route; see the
 *  empty-path law above). */
export type PhlixDeepLinkIntent = {
  route: string;
  path: string;
  host: string;
  pathPattern: string | null;
};

type LinkingConfigNode = {
  initialRouteName?: string;
  path?: string;
  screens?: Record<string, string | LinkingConfigNode>;
};

/** Depth-first flatten of the nested route set into leaf (route, path)
 *  pairs in config order — intermediate nodes carry no own path today, but
 *  `path` is honored so the flatten cannot silently mis-join if one ever
 *  does. */
function flattenLinkingRoutes(
  node: LinkingConfigNode,
  parentPath: string
): Array<{ route: string; path: string }> {
  const leaves: Array<{ route: string; path: string }> = [];
  for (const [route, child] of Object.entries(node.screens ?? {})) {
    const own = typeof child === 'string' ? child : child.path ?? '';
    const full = [parentPath, own].filter((s) => s.length > 0).join('/');
    if (typeof child === 'string') {
      leaves.push({ route, path: full });
    } else {
      leaves.push(...flattenLinkingRoutes(child, full));
    }
  }
  return leaves;
}

/** Map one linking path to its Android intent pair (see the block comment
 *  above for the parse law). Throws on a `:param` in the FIRST segment:
 *  such a route has no static host to pin and must stay out of the OS
 *  registration rather than smuggle a wildcard host in. */
export function androidIntentForPath(linkPath: string): {
  host: string;
  pathPattern: string | null;
} {
  const segments = linkPath.split('/');
  const host = segments[0];
  if (host.startsWith(':')) {
    throw new Error(
      `deep-link route '${linkPath}' has a param host — no static ` +
        'android:host can pin it; keep the route in-app (JS) only'
    );
  }
  const tail = segments
    .slice(1)
    .map((seg) => (seg.startsWith(':') ? '+' : seg))
    .join('/');
  return { host, pathPattern: tail.length === 0 ? null : `/${tail}` };
}

/**
 * The mirror table: derived from PHLIX_LINKING_CONFIG, so a route added to
 * the linking set appears here in the same commit, and the AndroidManifest
 * intent-filters plus the iOS JS intake are both pinned against it.
 */
export const PHLIX_DEEP_LINK_INTENTS: readonly PhlixDeepLinkIntent[] =
  flattenLinkingRoutes(
    PHLIX_LINKING_CONFIG as unknown as LinkingConfigNode,
    ''
  ).map(({ route, path }) => ({ route, path, ...androidIntentForPath(path) }));

/** Compile an Android pathPattern with the documented grammar: `+` matches
 *  one or more of ANY character (including `/`), `*` zero or more, every
 *  other character (including `.`) is literal; the match is anchored to the
 *  whole path and the platform matcher folds case, so this does too. */
function pathPatternToRegExp(pattern: string): RegExp {
  let source = '';
  for (const c of pattern) {
    if (c === '+') {
      source += '.+';
    } else if (c === '*') {
      source += '.*';
    } else {
      source += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`, 'i');
}

/** Match a URI path against an Android pathPattern. An EMPTY path (the
 *  bare-host spelling `phlix://favorites`) matches no pattern — exactly the
 *  anchored behavior the platform has, which is why param-free rows carry
 *  pathPattern null instead. */
export function matchesAndroidPathPattern(
  pattern: string,
  uriPath: string
): boolean {
  return pathPatternToRegExp(pattern).test(uriPath);
}

/** Split a `phlix://…` URL the way Android's Uri does: first segment is the
 *  host, the remainder (possibly empty) is the path. */
function splitPhlixUrl(url: string): { host: string; path: string } | undefined {
  const rest = extractPhlixPath(url);
  if (rest === undefined) {
    return undefined;
  }
  const slash = rest.indexOf('/');
  return slash === -1
    ? { host: rest, path: '' }
    : { host: rest.slice(0, slash), path: rest.slice(slash) };
}

/**
 * The intake law (finding mobile-native-023). iOS cannot restrict hosts in
 * CFBundleURLSchemes — platform design — so the JS gate IS the iOS
 * restriction, and it doubles as a second line of defense on Android. True
 * iff the URL is a `phlix://` link whose (host, path) hits the mirror table.
 * The JS law is STRICTER than Android's coarsest registration: a host-only
 * row (pathPattern null) accepts the BARE host only — `phlix://livetv/other`
 * is rejected here even though the platform's host-only filter would let the
 * activity launch on it — because the extra-segment surface is exactly the
 * UI-phishing residue the finding names, and on iOS nothing else stands
 * between a fired URL and this app. Foreign hosts (`phlix://whatever`) and
 * param-less spellings of param routes (`phlix://media`) are rejected too,
 * before anything is parked or handed to the container.
 */
export function isRegisteredPhlixDeepLink(url: string): boolean {
  const parts = splitPhlixUrl(url);
  if (parts === undefined) {
    return false;
  }
  const host = parts.host.toLowerCase();
  return PHLIX_DEEP_LINK_INTENTS.some(
    (intent) =>
      intent.host.toLowerCase() === host &&
      (intent.pathPattern === null
        ? parts.path.length === 0
        : matchesAndroidPathPattern(intent.pathPattern, parts.path))
  );
}
