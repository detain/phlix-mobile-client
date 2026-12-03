/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/fixtures/sourceScan.ts
//
// S-ui-44 (phlix-mobile-ui-068): the source-gate scanners, shared. These
// regex over a component's SOURCE TEXT (no renderer, no React). They were
// the private helpers of the PhotoViewer source-gate test; centralized so
// sibling source-gate tests reuse the same standard instead of re-rolling
// their regexes.

/** Every self-closing `<tag ... />` occurrence in a source string. */
export function elementSource(src: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}\\s[\\s\\S]*?\\/>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    out.push(m[0]);
  }
  return out;
}

/** Numeric value of a `prop={N}` literal inside an element's source. */
export function numericProp(el: string, prop: string): number | null {
  const m = el.match(new RegExp(`\\b${prop}=\\{(\\d+)\\}`));
  return m ? Number(m[1]) : null;
}
