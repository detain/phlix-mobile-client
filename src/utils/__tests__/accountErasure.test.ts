/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/__tests__/accountErasure.test.ts
//
// S-monce-004 (finding mobile-once-003): the account-erasure sweep is the
// whole substance of the client's account-deletion surface, and it is a
// pure-logic module over injected legs — every law it keeps is testable on
// node with a fake server. The real-server half (does a real phlix-server
// actually honor each leg for a member token, and does history-clearing
// really cascade the rows the client cannot enumerate) rides as DV-002 in
// docs/device-verification.md — this suite certifies the SWEEP, never the
// server.
//
// Laws pinned here:
//   1. FULL SWEEP, BEST EFFORT — one leg failing never aborts the others
//      (a half-erased account disclosed honestly beats a flow that stopped
//      at the first 5xx).
//   2. EXECUTION ORDER is the disclosed order (ERASURE_LEGS): the results
//      list the screen renders is the list the code ran.
//   3. THE CALLING SESSION SURVIVES: the sessions leg skips the row flagged
//      `current` and revokes every other row.
//   4. FAVORITES ARE COLLECTED BEFORE ANYTHING IS DELETED: offset paging
//      over a list that shrinks under its own cursor skips rows — the
//      regression class this leg exists to prevent.
//   5. RATINGS RIDE FAVORITES ONLY when the envelope carries one; an
//      unrated favorite is never sent a rating DELETE.
//   6. STATUS TRUTH: a leg that erased nothing is `failed`; one that erased
//      some (or whose tail was unreachable) is `partial`; only an all-clear
//      is `done`.
//   7. THE SWEEP NEVER REJECTS — every leg's throw is caught and carried as
//      a result, so the screen can always render outcomes.

import {
  ERASURE_LEGS,
  runAccountErasure,
  type AccountErasureDeps,
  type FavoritesPage,
} from '../accountErasure';

interface CallLog {
  calls: string[];
}

/** A dep set where every leg succeeds and records its call. */
function makeDeps(
  overrides: Partial<AccountErasureDeps> = {},
  log: CallLog = { calls: [] },
): AccountErasureDeps & { log: CallLog } {
  const track = (name: string) => (...args: unknown[]) => {
    log.calls.push(`${name}(${args.map((a) => JSON.stringify(a)).join(',')})`);
    return Promise.resolve();
  };
  return {
    log,
    clearHistory: track('clearHistory') as AccountErasureDeps['clearHistory'],
    deleteAvatar: track('deleteAvatar') as AccountErasureDeps['deleteAvatar'],
    getFavoritesPage: (offset: number, limit: number) => {
      log.calls.push(`getFavoritesPage(${offset},${limit})`);
      return Promise.resolve<FavoritesPage>({ items: [] });
    },
    removeFavorite: track('removeFavorite') as AccountErasureDeps['removeFavorite'],
    clearRating: track('clearRating') as AccountErasureDeps['clearRating'],
    listPasskeys: () => {
      log.calls.push('listPasskeys()');
      return Promise.resolve<{ id: string }[]>([]);
    },
    deletePasskey: track('deletePasskey') as AccountErasureDeps['deletePasskey'],
    listProfiles: () => {
      log.calls.push('listProfiles()');
      return Promise.resolve<{ id: string }[]>([]);
    },
    deleteProfile: track('deleteProfile') as AccountErasureDeps['deleteProfile'],
    listCollections: () => {
      log.calls.push('listCollections()');
      return Promise.resolve<{ id: string }[]>([]);
    },
    deleteCollection: track('deleteCollection') as AccountErasureDeps['deleteCollection'],
    listSessions: () => {
      log.calls.push('listSessions()');
      return Promise.resolve<{ id: string; current?: boolean }[]>([]);
    },
    revokeSession: track('revokeSession') as AccountErasureDeps['revokeSession'],
    ...overrides,
  };
}

const statusOf = (
  results: Awaited<ReturnType<typeof runAccountErasure>>,
  leg: string,
) => results.find((r) => r.leg === leg)?.status;

describe('accountErasure — full best-effort sweep (S-monce-004)', () => {
  it('runs every disclosed leg, in the disclosed order, and reports them all', async () => {
    const deps = makeDeps();
    const results = await runAccountErasure(deps);
    expect(results.map((r) => r.leg)).toEqual([...ERASURE_LEGS]);
    expect(results.every((r) => r.status === 'done')).toBe(true);
  });

  it('a leg that throws does not abort the sweep — the other legs still run', async () => {
    const log = { calls: [] as string[] };
    const deps = makeDeps(
      {
        clearHistory: () => Promise.reject(new Error('500')),
        listPasskeys: () => Promise.reject(new Error('offline')),
      },
      log,
    );
    const results = await runAccountErasure(deps);
    expect(statusOf(results, 'history')).toBe('failed');
    expect(statusOf(results, 'passkeys')).toBe('failed');
    // The legs AFTER the two failures still ran: avatar, favorites,
    // profiles, collections and sessions all reached the wire.
    expect(statusOf(results, 'avatar')).toBe('done');
    expect(statusOf(results, 'sessions')).toBe('done');
    expect(log.calls).toContain('deleteAvatar()');
  });

  it('the sweep never rejects, whatever a leg throws', async () => {
    const deps = makeDeps({
      clearHistory: () => Promise.reject('not even an Error'),
      getFavoritesPage: () => Promise.reject(new Error('boom')),
      listSessions: () => Promise.reject(new Error('boom')),
    });
    await expect(runAccountErasure(deps)).resolves.toBeDefined();
  });
});

describe('accountErasure — the calling session survives the sweep', () => {
  it('revokes every session EXCEPT the row flagged current', async () => {
    const revoked: string[] = [];
    const deps = makeDeps({
      listSessions: () =>
        Promise.resolve([
          { id: 'this-device', current: true },
          { id: 'old-phone' },
          { id: 'living-room-tv', current: false },
        ]),
      revokeSession: (id) => {
        revoked.push(id);
        return Promise.resolve();
      },
    });
    const results = await runAccountErasure(deps);
    expect(revoked).toEqual(['old-phone', 'living-room-tv']);
    expect(statusOf(results, 'sessions')).toBe('done');
  });

  it('a refusal on one revoke is disclosed as partial, not swallowed', async () => {
    const deps = makeDeps({
      listSessions: () => Promise.resolve([{ id: 'a' }, { id: 'b' }]),
      revokeSession: (id) =>
        id === 'b' ? Promise.reject(new Error('403')) : Promise.resolve(),
    });
    const results = await runAccountErasure(deps);
    const sessions = results.find((r) => r.leg === 'sessions');
    expect(sessions?.status).toBe('partial');
    expect(sessions?.failed).toBe(1);
  });
});

describe('accountErasure — favorites: collect first, delete second', () => {
  /** A fake favorites server whose list SHRINKS as items are deleted —
   *  the exact shape a delete-while-paging-by-offset walk would corrupt. */
  function makePagedFavorites(initial: FavoritesPage['items']) {
    let items = [...initial];
    const seen: Array<[number, number]> = [];
    return {
      seen,
      remaining: () => items.length,
      deps: {
        getFavoritesPage: (offset: number, limit: number) => {
          seen.push([offset, limit]);
          return Promise.resolve({ items: items.slice(offset, offset + limit) });
        },
        removeFavorite: (id: string) => {
          items = items.filter((i) => i.id !== id);
          return Promise.resolve();
        },
        clearRating: (id: string) => {
          // Ratings are cleared through the same door the envelope reports.
          void id;
          return Promise.resolve();
        },
      },
    };
  }

  it('pages the FULL roster before issuing any favorite DELETE', async () => {
    const rows: FavoritesPage['items'] = Array.from({ length: 150 }, (_, i) => ({
      id: `m${i}`,
    }));
    const fake = makePagedFavorites(rows);
    const order: string[] = [];
    const deps = makeDeps({
      ...fake.deps,
      getFavoritesPage: (offset, limit) => {
        order.push('page');
        return fake.deps.getFavoritesPage(offset, limit);
      },
      removeFavorite: (id) => {
        order.push('delete');
        return fake.deps.removeFavorite(id);
      },
    });
    const results = await runAccountErasure(deps);
    // Two pages (100 + 50) are collected BEFORE the first delete: the walk
    // never reads a list it is shrinking.
    expect(order.slice(0, 3)).toEqual(['page', 'page', 'delete']);
    expect(statusOf(results, 'favorites')).toBe('done');
    expect(fake.remaining()).toBe(0);
  });

  it('walks past the first page — offset paging, 100 at a time', async () => {
    const rows: FavoritesPage['items'] = Array.from({ length: 100 }, (_, i) => ({
      id: `m${i}`,
    }));
    const fake = makePagedFavorites(rows);
    const deps = makeDeps(fake.deps);
    const results = await runAccountErasure(deps);
    // First page is FULL, so the walk must ask for the second before
    // deciding the roster is complete.
    expect(fake.seen).toEqual([
      [0, 100],
      [100, 100],
    ]);
    expect(statusOf(results, 'favorites')).toBe('done');
    expect(fake.remaining()).toBe(0);
  });

  it('clears the rating only when the envelope carries one', async () => {
    const rated: string[] = [];
    const deps = makeDeps({
      getFavoritesPage: () =>
        Promise.resolve({
          items: [
            { id: 'a', user_data: { favorite: true, rating: 8 } },
            { id: 'b', user_data: { favorite: true, rating: null } },
            { id: 'c' },
          ],
        }),
      removeFavorite: () => Promise.resolve(),
      clearRating: (id) => {
        rated.push(id);
        return Promise.resolve();
      },
    });
    await runAccountErasure(deps);
    expect(rated).toEqual(['a']);
  });

  it('a refusal on one favorite is partial with the count, and the rest still go', async () => {
    const deleted: string[] = [];
    const deps = makeDeps({
      getFavoritesPage: () =>
        Promise.resolve({ items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }),
      removeFavorite: (id) =>
        id === 'b' ? Promise.reject(new Error('403')) : Promise.resolve(),
      clearRating: () => Promise.resolve(),
    });
    const originalRemove = deps.removeFavorite;
    deps.removeFavorite = (id) => {
      deleted.push(id);
      return originalRemove(id);
    };
    const results = await runAccountErasure(deps);
    const fav = results.find((r) => r.leg === 'favorites');
    expect(deleted).toEqual(['a', 'b', 'c']);
    expect(fav?.status).toBe('partial');
    expect(fav?.failed).toBe(1);
  });

  it('a first-page fetch failure is a FAILED leg that erased nothing', async () => {
    const removed: string[] = [];
    const deps = makeDeps({
      getFavoritesPage: () => Promise.reject(new Error('offline')),
      removeFavorite: (id) => {
        removed.push(id);
        return Promise.resolve();
      },
    });
    const results = await runAccountErasure(deps);
    expect(statusOf(results, 'favorites')).toBe('failed');
    expect(removed).toEqual([]);
  });

  it('a mid-walk fetch failure erases what was collected and reports partial', async () => {
    const collected = Array.from({ length: 100 }, (_, i) => ({ id: `m${i}` }));
    const removed: string[] = [];
    let calls = 0;
    const deps = makeDeps({
      getFavoritesPage: () => {
        calls += 1;
        return calls === 1
          ? Promise.resolve({ items: collected })
          : Promise.reject(new Error('connection dropped'));
      },
      removeFavorite: (id) => {
        removed.push(id);
        return Promise.resolve();
      },
    });
    const results = await runAccountErasure(deps);
    const fav = results.find((r) => r.leg === 'favorites');
    // The 100 rows this walk DID see are all erased…
    expect(removed).toHaveLength(100);
    // …and the unseen tail is disclosed as one undifferentiated refusal.
    expect(fav?.status).toBe('partial');
    expect(fav?.failed).toBe(1);
  });

  it('the page cap stops a runaway walk loud, not endless', async () => {
    let calls = 0;
    const deps = makeDeps({
      getFavoritesPage: () => {
        calls += 1;
        // A broken server that answers a FULL page forever.
        return Promise.resolve({
          items: Array.from({ length: 100 }, () => ({ id: `row-${calls}` })),
        });
      },
      removeFavorite: () => Promise.resolve(),
    });
    const results = await runAccountErasure(deps);
    expect(calls).toBeLessThanOrEqual(200);
    expect(statusOf(results, 'favorites')).toBe('partial');
  });
});

describe('accountErasure — list legs delete every row they enumerate', () => {
  it('passkeys, profiles and collections each delete their full roster', async () => {
    const deleted: string[] = [];
    const deps = makeDeps({
      listPasskeys: () => Promise.resolve([{ id: 'pk1' }, { id: 'pk2' }]),
      deletePasskey: (id) => {
        deleted.push(`passkey:${id}`);
        return Promise.resolve();
      },
      listProfiles: () => Promise.resolve([{ id: 'pr1' }]),
      deleteProfile: (id) => {
        deleted.push(`profile:${id}`);
        return Promise.resolve();
      },
      listCollections: () => Promise.resolve([{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]),
      deleteCollection: (id) => {
        deleted.push(`collection:${id}`);
        return Promise.resolve();
      },
    });
    const results = await runAccountErasure(deps);
    expect(deleted).toEqual([
      'passkey:pk1',
      'passkey:pk2',
      'profile:pr1',
      'collection:c1',
      'collection:c2',
      'collection:c3',
    ]);
    expect(results.every((r) => r.status === 'done')).toBe(true);
  });

  it('an empty roster is honestly done, not a phantom failure', async () => {
    const deps = makeDeps();
    const results = await runAccountErasure(deps);
    expect(statusOf(results, 'profiles')).toBe('done');
    expect(statusOf(results, 'passkeys')).toBe('done');
  });
});
