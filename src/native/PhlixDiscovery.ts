/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/native/PhlixDiscovery.ts
//
// S-monce-027 (finding mobile-once-028): thin JS wrapper around the native
// `PhlixDiscovery` multicast pump. It guards every native access the same way
// PhlixWebAuthn / PhlixPhotoSaver do, so JS + Jest run WITHOUT the native
// module present: `isAvailable()` resolves false when the bridge is absent,
// and `runProbe()` resolves an empty capture (never throws) when there is no
// module — the caller's quiet no-results path is then the manual-URL entry,
// exactly as it was before discovery existed.

import { NativeModules } from 'react-native';
import type { PhlixDiscoveryInterface } from './types';

function getNativeModule(): PhlixDiscoveryInterface | undefined {
  return NativeModules.PhlixDiscovery as PhlixDiscoveryInterface | undefined;
}

/** Whether the native multicast pump is linked into this build. */
export function isAvailable(): boolean {
  return getNativeModule() !== undefined;
}

/**
 * Run one bounded capture window. Returns the parsed JSON array of
 * `{ protocol, data }` datagrams, or `[]` when the module is absent or the
 * native arm rejects — a failed probe is indistinguishable from an empty LAN
 * by design (the manual path must stay reachable). The rejection REASON is
 * surfaced through the thrown error only when a caller explicitly wants to
 * branch on permission denial; see `probeNearbyServers` in
 * src/services/discovery/probe.ts for the posture the login screen uses.
 */
export async function runProbe(
  requestsJson: string,
  timeoutMs: number
): Promise<{ protocol: 'ssdp' | 'mdns'; data: string }[]> {
  const native = getNativeModule();
  if (native === undefined) {
    return [];
  }
  const raw = await native.runProbe(requestsJson, timeoutMs);
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as { protocol: 'ssdp' | 'mdns'; data: string }[])
      : [];
  } catch {
    return [];
  }
}

/** The reject code a native failure carried, for the permission branch. */
export function probeErrorCode(err: unknown): string | undefined {
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return undefined;
}
