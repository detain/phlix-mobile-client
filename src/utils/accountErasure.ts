/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/accountErasure.ts
//
// S-monce-004 (finding mobile-once-003): the orchestration behind the
// "Delete account" surface. The finding's estate half — a re-auth-gated
// member-scope account DELETE on server/hub — does not exist on disk yet
// (verified 2026-12-29: the vendored 436-tuple manifest @ server 7c78e57a
// carries no self-delete route; the sole user-delete is admin-gated
// /api/v1/admin/users/{id}, and the hub registers none). The S280 route gate
// pins every client URL tuple-exact against that manifest, so this client
// CANNOT put the future endpoint on the wire before contracts ships it.
//
// What this module ships instead is the honest maximum the CURRENT manifest
// serves: a full member-scope erasure sweep over every per-account data list
// the API exposes to this app — watch history, avatar, favorites (and the
// ratings riding on them), passkeys, profiles, collections, and every other
// auth session — each leg a DELETE tuple already vendored and already
// exercised elsewhere in this tree. The account RECORD itself is the last
// thing standing, and the confirm surface says so in plain words: the server
// administrator deletes it (Settings → Admin → Users). When the estate ships
// the member-scope endpoint and the tuple lands in the vendored manifest, the
// screen gains one more leg here and the copy loses one sentence — nothing
// else about this flow changes.
//
// Laws this module keeps:
//   - BEST-EFFORT FULL SWEEP: a failing leg never aborts the others. A
//     half-erased account disclosed honestly beats a flow that stopped at
//     the first 5xx and left the rest silently alive.
//   - THE CALLING SESSION SURVIVES THE SWEEP: the sessions leg revokes every
//     row the server does not flag `current`; the token issuing the sweep is
//     retired last, by the explicit user-initiated sign-out on the screen.
//   - NO URL LITERALS LIVE HERE: the module talks only through the API
//     managers, so the S280 scan sees no new sites and the per-module census
//     stays honest at the call sites that actually dial.
//   - PURE AND INJECTED: every leg arrives as a dependency, so the whole
//     sweep is behavior-tested on node without a server (the real-server
//     half rides as DV-002 in docs/device-verification.md).

/** The legs of the sweep, in execution order. */
export const ERASURE_LEGS = [
  'history',
  'avatar',
  'favorites',
  'passkeys',
  'profiles',
  'collections',
  'sessions',
] as const;

export type ErasureLegId = (typeof ERASURE_LEGS)[number];

/** Per-leg outcome: bulk legs are done/failed; list-driven legs can also
 *  come back partial (some rows refused while others went). */
export type ErasureLegStatus = 'done' | 'partial' | 'failed';

export interface ErasureLegResult {
  leg: ErasureLegId;
  status: ErasureLegStatus;
  /** Item-level refusals (list legs) or 1 for a failed single-call leg. */
  failed: number;
}

/** The favorites page shape, narrowed to what the sweep reads (MediaItem
 *  satisfies it structurally — the envelope rides straight from
 *  FavoritesManager.getFavorites). */
export interface FavoritesPage {
  items: Array<{
    id: string;
    user_data?: { favorite?: boolean; rating?: number | null } | null;
  }>;
}

/** Every wire leg injected; the screen wires the real managers. */
export interface AccountErasureDeps {
  clearHistory(): Promise<void>;
  deleteAvatar(): Promise<void>;
  getFavoritesPage(offset: number, limit: number): Promise<FavoritesPage>;
  removeFavorite(id: string): Promise<void>;
  clearRating(id: string): Promise<void>;
  listPasskeys(): Promise<Array<{ id: string }>>;
  deletePasskey(id: string): Promise<void>;
  listProfiles(): Promise<Array<{ id: string }>>;
  deleteProfile(id: string): Promise<void>;
  listCollections(): Promise<Array<{ id: string }>>;
  deleteCollection(id: string): Promise<void>;
  listSessions(): Promise<Array<{ id: string; current?: boolean }>>;
  revokeSession(id: string): Promise<void>;
}

/** Favorites pagination walk: 100 per page, hard stop after 200 pages. A
 *  server that keeps answering full pages past 20,000 rows is a defect, not
 *  a workload to chase — the leg fails loud instead of spinning forever. */
const FAVORITES_PAGE_SIZE = 100;
const FAVORITES_MAX_PAGES = 200;

/** Run one list-driven leg: enumerate, delete every row sequentially,
 *  classify. A list that cannot be fetched is `failed` (zero attempted);
 *  item refusals make it `partial`. An empty list is honestly `done`. */
async function runListLeg(
  leg: ErasureLegId,
  list: () => Promise<Array<{ id: string }>>,
  del: (id: string) => Promise<void>,
): Promise<ErasureLegResult> {
  let rows: Array<{ id: string }>;
  try {
    rows = await list();
  } catch {
    return { leg, status: 'failed', failed: 0 };
  }
  let failed = 0;
  for (const row of rows) {
    try {
      await del(row.id);
    } catch {
      failed += 1;
    }
  }
  return { leg, status: failed === 0 ? 'done' : 'partial', failed };
}

async function runBulkLeg(
  leg: ErasureLegId,
  call: () => Promise<void>,
): Promise<ErasureLegResult> {
  try {
    await call();
    return { leg, status: 'done', failed: 0 };
  } catch {
    return { leg, status: 'failed', failed: 1 };
  }
}

/** Favorites + the ratings riding on the favorited rows. `user_data.rating`
 *  is the same envelope FavoritesScreen reads; unrated rows are never sent a
 *  rating DELETE. Ratings left on UNfavorited titles are not enumerable
 *  through any served list — the screen's copy discloses that residue.
 *
 *  TWO-PHASE BY LAW: the whole roster is COLLECTED first (offset paging
 *  over an untouched list), then deleted. Deleting while paging by offset
 *  would walk a list that shrinks under its own cursor — every page after
 *  the first would skip exactly the rows the previous page erased. */
async function runFavoritesLeg(deps: AccountErasureDeps): Promise<ErasureLegResult> {
  const leg: ErasureLegId = 'favorites';
  let rows: FavoritesPage['items'] = [];
  let offset = 0;
  // Set when the roster walk stopped short of the whole list (a page after
  // the first refused, or the page cap was reached). The rows already
  // collected are still erased; the unseen tail is disclosed as ONE
  // undifferentiated refusal — the copy never claims to know its size.
  let tailUnreachable = false;
  for (let page = 0; page < FAVORITES_MAX_PAGES; page += 1) {
    let items: FavoritesPage['items'];
    try {
      const res = await deps.getFavoritesPage(offset, FAVORITES_PAGE_SIZE);
      items = res.items;
    } catch {
      if (page === 0) {
        // Nothing was even reachable: the leg failed, and nothing was erased.
        return { leg, status: 'failed', failed: 1 };
      }
      tailUnreachable = true;
      break;
    }
    rows = rows.concat(items);
    if (items.length < FAVORITES_PAGE_SIZE) {
      break;
    }
    offset += FAVORITES_PAGE_SIZE;
    if (page === FAVORITES_MAX_PAGES - 1) {
      // Walked the cap with pages still arriving full — a server that keeps
      // answering full pages past 20,000 rows is a defect, not a workload.
      // What was collected is erased below; the tail is disclosed, loud.
      tailUnreachable = true;
      break;
    }
  }
  let failed = 0;
  for (const item of rows) {
    try {
      await deps.removeFavorite(item.id);
    } catch {
      failed += 1;
    }
    if (item.user_data?.rating != null) {
      try {
        await deps.clearRating(item.id);
      } catch {
        failed += 1;
      }
    }
  }
  // The unseen tail (when the walk stopped short) rides the count as one
  // refusal, so a leg that erased some rows but never reached the rest can
  // never read as 'done'.
  if (tailUnreachable) {
    failed += 1;
  }
  return { leg, status: failed === 0 ? 'done' : 'partial', failed };
}

/** The sessions leg never revokes the row the server marks `current` —
 *  that is the token issuing the sweep; it goes at the user's final tap.
 *  Rows without the flag are treated as foreign (the server has always sent
 *  it on this endpoint; a row that does not claim to be current is not the
 *  caller). */
async function runSessionsLeg(deps: AccountErasureDeps): Promise<ErasureLegResult> {
  const leg: ErasureLegId = 'sessions';
  let rows: Array<{ id: string; current?: boolean }>;
  try {
    rows = await deps.listSessions();
  } catch {
    return { leg, status: 'failed', failed: 0 };
  }
  let failed = 0;
  for (const row of rows) {
    if (row.current === true) {
      continue;
    }
    try {
      await deps.revokeSession(row.id);
    } catch {
      failed += 1;
    }
  }
  return { leg, status: failed === 0 ? 'done' : 'partial', failed };
}

/**
 * Run the whole sweep, best-effort, and report per leg. Sequential by
 * design: the legs share one bearer and one server, and a deterministic
 * order is what the mirror suite (and the DV-002 device arms) can assert.
 */
export async function runAccountErasure(
  deps: AccountErasureDeps,
): Promise<ErasureLegResult[]> {
  const results: ErasureLegResult[] = [];
  results.push(await runBulkLeg('history', () => deps.clearHistory()));
  results.push(await runBulkLeg('avatar', () => deps.deleteAvatar()));
  results.push(await runFavoritesLeg(deps));
  results.push(
    await runListLeg('passkeys', () => deps.listPasskeys(), (id) => deps.deletePasskey(id)),
  );
  results.push(
    await runListLeg('profiles', () => deps.listProfiles(), (id) => deps.deleteProfile(id)),
  );
  results.push(
    await runListLeg('collections', () => deps.listCollections(), (id) => deps.deleteCollection(id)),
  );
  results.push(await runSessionsLeg(deps));
  return results;
}
