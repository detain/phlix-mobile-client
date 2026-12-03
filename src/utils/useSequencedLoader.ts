/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/useSequencedLoader.ts
//
// S-ui-20 (phlix-mobile-ui-025 / phlix-mobile-ui-026): the generation-ref
// idiom, factored out of the two places that proved it:
//
//   * LibraryScreen (MOB-7): `itemsGenerationRef` — a page that resolves
//     after a reset (refresh / library switch) is dropped, never appended
//     onto the new list.
//   * SyncPlayModal (MW-023): `roomsRequestSeq` — only the most-recently
//     STARTED request may paint the list, surface an error, or lower the
//     spinner; an older response landing after a newer one is discarded.
//
// Both screens encoded that law with a hand-rolled `useRef(0)` counter and
// raw token comparisons; every other loader on every other screen stayed
// unguarded, so a Home re-focus racing a pull-to-refresh, or a MediaDetail
// re-fetch racing a season switch, could still let a stale response paint
// over fresher data. This seam is the one place the counter lives.
//
// Contract: one `SequencedLoader` instance guards ONE logical loader (one
// paint set). Two independent loaders on the same screen take two instances
// — a single shared guard across parallel loaders would let each run
// supersede the others' first paint on mount.

import { useCallback, useMemo, useRef } from 'react';

export interface SequencedLoader {
  /**
   * Open a new run and return its token. Every pending run's token becomes
   * stale the moment this is called: only the latest token is current.
   */
  nextGeneration(): number;
  /**
   * Read the current token WITHOUT opening a new run — the continuation of
   * an in-flight run (e.g. a load-more page following the list it extends).
   */
  currentGeneration(): number;
  /**
   * Whether a captured token is still the newest. Check it before EVERY
   * paint (data, error, and loading-flag writes); a `false` verdict means a
   * newer run owns the screen and this response is discarded.
   */
  isCurrent(token: number): boolean;
}

/**
 * Latest-run-wins guard for async loaders. The returned object — and every
 * method on it — is stable across renders (empty dependency lists behind a
 * `useMemo`), so loaders may safely keep it in their own `useCallback` deps
 * without the callback re-arming on every render.
 */
export function useSequencedLoader(): SequencedLoader {
  const generationRef = useRef(0);

  const nextGeneration = useCallback(() => {
    generationRef.current += 1;
    return generationRef.current;
  }, []);

  const currentGeneration = useCallback(() => generationRef.current, []);

  const isCurrent = useCallback(
    (token: number) => token === generationRef.current,
    []
  );

  return useMemo(
    () => ({ nextGeneration, currentGeneration, isCurrent }),
    [nextGeneration, currentGeneration, isCurrent]
  );
}
