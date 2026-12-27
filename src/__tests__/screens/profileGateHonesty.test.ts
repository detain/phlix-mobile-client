// Gate category [S-mui-016 / finding mobile-ui-018]: STRUCTURAL BY PARSER -
// the finding's own cure shape (the mobile-ui-018 'rewrite as parser
// assertions' path): asserts against user-visible literals extracted from
// the TypeScript AST, not raw-source regexes, so a comment or identifier
// can neither satisfy nor trip a pin.

import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

// MOB-S2: assert against the user-visible literals the screen/sheet CAN
// render (string literals, template chunks, JSX text) parsed from the AST —
// NOT the raw source, so a comment or identifier can neither satisfy nor trip
// a pin.
const parseLiterals = (file: string): string[] => {
  const sf = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  const literals: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      literals.push(node.text);
    } else if (ts.isJsxText(node)) {
      literals.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return literals;
};

const screenLiterals = parseLiterals(path.join(__dirname, '../../screens/ProfileSelectScreen.tsx'));
const sheetLiterals = parseLiterals(
  path.join(__dirname, '../../components/ui/ProfilePinSheet.tsx')
);

const rendered = (literals: string[], needle: string) => literals.some((l) => l.includes(needle));

/**
 * S-mobile-once-09 (phlix-mobile-once-009) RE-BLESS of the MOB-2/MOB-3
 * honesty pins — disclosed golden move, old->new:
 *
 *  - 'Courtesy PIN' / 'on-device only' wording existed BECAUSE the gate was a
 *    form-check; that copy was the honest disclosure of a cosmetic lock. The
 *    gate is now real: the PIN goes to POST /profiles/{id}/pin/verify and the
 *    session only switches on verified:true, so the pins moved to lock the
 *    NEW truth (server verification) and to forbid resurrecting the old
 *    local-only language just as firmly as they once forbade claiming the
 *    server checked when it did not.
 *  - 'Active (this device)' -> 'Active': selection now re-mints the session
 *    via POST /profiles/{id}/switch, so the badge describes the real scoped
 *    state rather than a device-local pick (S-ui-40 platform-neutrality
 *    concern dissolves with the parenthetical).
 */
describe('ProfileSelectScreen PIN gate honesty (S-mobile-once-09)', () => {
  test('the AST walks actually see rendered copy (guards the extractor)', () => {
    expect(screenLiterals.length).toBeGreaterThan(10);
    expect(sheetLiterals.length).toBeGreaterThan(10);
  });

  test('the screen labels the profile as PIN protected — no courtesy language remains', () => {
    expect(rendered(screenLiterals, 'PIN protected')).toBe(true);
    expect(rendered(screenLiterals, 'Courtesy')).toBe(false);
    // The old modal's self-disclosure must NOT be re-introduced anywhere.
    expect(rendered(screenLiterals, 'on-device only')).toBe(false);
    expect(rendered(sheetLiterals, 'on-device only')).toBe(false);
    expect(rendered(screenLiterals, 'courtesy lock')).toBe(false);
    expect(rendered(sheetLiterals, 'courtesy lock')).toBe(false);
  });

  test('the sheet tells the truth: the SERVER verifies before the switch', () => {
    expect(rendered(sheetLiterals, 'The server verifies the PIN')).toBe(true);
    expect(rendered(sheetLiterals, 'session switches')).toBe(true);
  });

  test('active badge states the real scoped selection (S-ui-40 lineage)', () => {
    expect(rendered(screenLiterals, 'Active')).toBe(true);
    expect(rendered(screenLiterals, '(this device)')).toBe(false);
    expect(rendered(screenLiterals, '(this phone)')).toBe(false);
  });
});
