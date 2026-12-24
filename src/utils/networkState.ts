/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/utils/networkState.ts
// M3 (deferred lane): data-plan guard primitives. The former
// "Download over Wi-Fi only" setting was REMOVED as theater (M-MOBILE-01)
// because bare RN exposes no network-type API. @react-native-community/netinfo
// is now in the lock, so the gate is implemented for real: a single trusted
// classifier feeds the download queue (hard gate) and the player (notice
// banner). Cell generations (cell_2g/3g/4g/5g) count as cellular too.
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

/**
 * Pure classifier — parse, don't validate: every consumer below trusts this
 * single verdict instead of re-reading NetInfo fields ad hoc.
 * Unknown-shaped / disconnected / probing states are NOT cellular; a broken
 * probe must never strand downloads or nag the viewer (fail-open by design,
 * the guard optimizes for data-plan SAFETY on honest readings, not paranoia
 * against its own API).
 */
export function isCellularConnection(state: NetInfoState | null | undefined): boolean {
  if (!state || state.isConnected !== true) {
    return false;
  }
  // String() bridge: NetInfoStateType is a string ENUM (nominal in TS), and
  // the legacy `cell_2g/3g/4g/5g` generation strings historically surfaced as
  // `type` on older native layers — both families count as cellular.
  const type = String(state.type);
  return type === 'cellular' || type.startsWith('cell_');
}

/* ── S-mnative-032 (finding mobile-native-034): subscription-maintained cache ─
 * The download pump used to await a fresh NetInfo.fetch() on EVERY iteration.
 * NetInfo's listener contract already delivers the current state immediately
 * on subscribe and pushes every change after it — so the pump can read the
 * cached verdict synchronously instead of parking on an async boundary where
 * a concurrent cancel/start could slip between the probe and the start. The
 * one-shot fetch survives ONLY as the cold-cache fallback.
 *
 * Cache law (mirrors the classifier's fail-open law): a slot that is EMPTY is
 * unknown — callers fall back to a probe. A slot holding a definite reading
 * (cellular OR non-cellular, connected or not) is trusted verbatim.
 */
let cachedCellular: boolean | undefined;

/** Cached verdict, or undefined when the subscription has never reported. */
export function isCellularCached(): boolean | undefined {
  return cachedCellular;
}

/** One-shot reading used by the download gate as the cold-cache fallback. Probe failure reads non-cellular. */
export async function isCellularNow(): Promise<boolean> {
  try {
    return isCellularConnection(await NetInfo.fetch());
  } catch {
    return false;
  }
}

/**
 * Subscribe to any connectivity change (the download queue re-runs on each).
 * Returns an unsubscribe fn; a throwing register (native module absent)
 * degrades to a no-op unsubscriber rather than crashing the service.
 * This seam is the cache's sole writer: the contract's immediate current-state
 * delivery on subscribe warms it, and every later push refreshes it.
 */
export function onNetworkChange(listener: (state: NetInfoState) => void): () => void {
  try {
    return NetInfo.addEventListener((state) => {
      cachedCellular = isCellularConnection(state);
      listener(state);
    });
  } catch {
    return () => undefined;
  }
}
