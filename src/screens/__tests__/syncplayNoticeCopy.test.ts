/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/syncplayNoticeCopy.test.ts
//
// S-ui-26 (phlix-mobile-ui-009): the SyncPlay notice rail speaks in whole
// sentences built by named builders, and its count phrases ride the app's
// real plural helper. The naive rule stitched at the old call site rendered
// a one-item queue as 'Queue updated — 1 items'; neutralizing the builders
// back to fragment concatenation reddens these pins.
import {
  memberJoinedNotice,
  memberLeftNotice,
  hostChangedNotice,
  queueUpdatedNotice,
} from '../syncplayNoticeCopy';

describe('syncplay notice copy (S-ui-26)', () => {
  it('keeps the joined/left sentences byte-identical to what the rail has always shown', () => {
    expect(memberJoinedNotice('Ada')).toBe('Ada joined');
    expect(memberLeftNotice('Ada')).toBe('Ada left');
  });

  it('names the new host, and degrades to the honest fixed sentence without a roster hit', () => {
    expect(hostChangedNotice('Grace')).toBe('Grace is now the host');
    expect(hostChangedNotice(null)).toBe('Host changed');
  });

  it('renders a one-item queue as "1 item" — the naive plural bug', () => {
    expect(queueUpdatedNotice(1, 'Dune')).toBe('Queue updated — 1 item — next: Dune');
  });

  it('keeps the multi-item sentence byte-identical', () => {
    expect(queueUpdatedNotice(3, 'Dune')).toBe('Queue updated — 3 items — next: Dune');
  });
});
