/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/syncplayNoticeCopy.ts
import { pluralize } from '../utils/formatters';
import { t } from '../i18n';

/**
 * S-ui-26 (phlix-mobile-ui-009): the SyncPlay notice rail's copy is ONE full
 * sentence per state, built here — the handlers used to stitch fragments at
 * call time, and the queue notice carried a naive plural that rendered a
 * one-item queue as '1 items'. The visible sentences stay byte-identical
 * except where the naive rule was demonstrably wrong (the '1 items' fix rides
 * pluralize).
 *
 * S-ui-04: the sentences now live in the i18n catalog
 * (src/i18n/lang/en.json) behind the single `t` resolver — this file is on the
 * grow-only pinned list, so no raw display prose may return to it. The
 * rendered bytes are unchanged; syncplayNoticeCopy.test.ts pins them.
 */
export const memberJoinedNotice = (name: string): string => t('syncplay.notice.joined', { member: name });

export const memberLeftNotice = (name: string): string => t('syncplay.notice.left', { member: name });

export const hostChangedNotice = (hostName: string | null): string =>
  hostName ? t('syncplay.notice.host_changed', { host: hostName }) : t('syncplay.notice.host_changed_unknown');

export const queueUpdatedNotice = (size: number, nextLabel: string): string =>
  t('syncplay.notice.queue_updated', { queue_summary: pluralize(size, 'item'), next_title: nextLabel });
