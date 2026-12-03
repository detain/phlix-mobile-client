/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/fixtures/async.ts
//
// S-ui-44 (phlix-mobile-ui-068): async test plumbing, shared. `deferred`
// scripts pending I/O resolves; `flush` drains the immediate queue so
// promise chains in the store settle before assertions (browse flows used
// one tick, pager flows three — the default is the conservative single).

/** A promise plus its settle handles, for scripted I/O in tests. */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let `ticks` rounds of queued immediates (and their microtasks) run. */
export const flush = async (ticks = 1): Promise<void> => {
  for (let i = 0; i < ticks; i++) {
    await new Promise((r) => setImmediate(r));
  }
};
