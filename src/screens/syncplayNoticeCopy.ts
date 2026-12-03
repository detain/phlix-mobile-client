/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/syncplayNoticeCopy.ts
import { pluralize } from '../utils/formatters';

/**
 * S-ui-26 (phlix-mobile-ui-009): the SyncPlay notice rail's copy is ONE full
 * sentence per state, built here — the handlers used to stitch fragments at
 * call time, and the queue notice carried a naive plural that rendered a
 * one-item queue as '1 items'. The visible sentences stay byte-identical
 * except where the naive rule was demonstrably wrong (the '1 items' fix rides
 * pluralize).
 */
export const memberJoinedNotice = (name: string): string => `${name} joined`;

export const memberLeftNotice = (name: string): string => `${name} left`;

export const hostChangedNotice = (hostName: string | null): string =>
  hostName ? `${hostName} is now the host` : 'Host changed';

export const queueUpdatedNotice = (size: number, nextLabel: string): string =>
  `Queue updated — ${pluralize(size, 'item')} — next: ${nextLabel}`;
