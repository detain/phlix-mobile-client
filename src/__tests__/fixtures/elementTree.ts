/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/fixtures/elementTree.ts
//
// S-ui-44 (phlix-mobile-ui-068): the hook-host element-tree vocabulary,
// shared. In-group screen tests each hand-rolled their own `El` blob and
// findEls walker, drifting from the PlayerScreen golden-vector standard;
// this file centralizes the vocabulary so fixture data can stay typed to
// the real domain interfaces (see screens.ts) instead of per-file loose
// copies of it.

import { StyleSheet } from 'react-native';

/**
 * Props of a hook-host tree element are React props: an open key/value bag
 * BY DESIGN. Centralized here — the single place the screen-test corpus is
 * allowed to declare the props record, so per-file copies cannot drift.
 */
export type TreeProps = Record<string, unknown>;

export interface TreeEl {
  type: unknown;
  props: TreeProps;
}

/** True for anything the hook host renders as an element (has a props bag). */
export const isEl = (n: unknown): n is TreeEl =>
  !!n && typeof n === 'object' && 'props' in (n as object);

/** Depth-first collect every element under `node` matching `pred`. */
export function findEls(
  node: unknown,
  pred: (el: TreeEl) => boolean,
  acc: TreeEl[] = []
): TreeEl[] {
  if (Array.isArray(node)) {
    for (const c of node) findEls(c, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
}

/** First element under `node` matching `pred`, or null. */
export const findEl = (
  node: unknown,
  pred: (el: TreeEl) => boolean
): TreeEl | null => findEls(node, pred)[0] ?? null;

/** Fold any StyleSheet value (registered id | object | array | falsy). */
export const flatStyle = (style: unknown): TreeProps =>
  (StyleSheet.flatten(style as never) ?? {}) as TreeProps;
