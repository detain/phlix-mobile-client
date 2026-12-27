/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/services/batchProgress.ts
//
// S-monce-025 (finding mobile-once-026): the batch progress summary behind
// the Downloads tab. The season "Download all" door stamps every row it
// feeds with the batch label (the store's `batch` slot, set through
// DownloadOptions in addDownload); this pure module groups those rows and
// reports one honest line per batch — "2 of 3 downloaded" — derived from
// the rows the queue ACTUALLY holds, never a promised total.
//
// Deliberately a type-only import: no runtime dependency on the store or the
// service, so the tab renders the summary even where those singletons are
// mocked, and the grouping law is testable without a renderer.

import type { DownloadTask } from '../store/downloadStore';

export interface BatchProgress {
  /** The batch label the enqueue gesture carried (e.g. a season name). */
  label: string;
  /** Rows the queue holds under this label (every status counts). */
  total: number;
  /** Rows settled 'completed'. */
  completed: number;
}

/**
 * Group batch-labelled rows by label and report the completed count against
 * the total the queue holds. Batches are ordered oldest gesture first (the
 * earliest `createdAt` among the batch's rows). A row without a label
 * belongs to no batch and is invisible here; terminal failed/cancelled rows
 * still count toward `total` — the summary prices the gesture the user
 * made, and each row's own status line carries the failure honestly.
 */
export const batchProgressSummary = (tasks: DownloadTask[]): BatchProgress[] => {
  const byLabel = new Map<string, { total: number; completed: number; first: number }>();
  for (const t of tasks) {
    if (typeof t.batch !== 'string' || t.batch === '') {
      continue;
    }
    const seen = byLabel.get(t.batch);
    if (seen) {
      seen.total += 1;
      if (t.status === 'completed') {
        seen.completed += 1;
      }
      seen.first = Math.min(seen.first, t.createdAt);
    } else {
      byLabel.set(t.batch, {
        total: 1,
        completed: t.status === 'completed' ? 1 : 0,
        first: t.createdAt,
      });
    }
  }
  return [...byLabel.entries()]
    .sort((a, b) => a[1].first - b[1].first)
    .map(([label, v]) => ({ label, total: v.total, completed: v.completed }));
};
