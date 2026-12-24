/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/screens/quickConnect.test.ts
//
// S-mobile-once-33 (finding phlix-mobile-once-033): the Quick-Connect
// APPROVER leg. The server has shipped the whole pairing protocol
// (QuickConnectController) while every client only ever typed the URL by
// hand — this suite pins the phone half: code entry → GET status → POST
// approve against a mocked server, including the shape gate (no request
// leaves for a malformed code), the case-fold to the server's alphabet,
// the four honest state answers, the refuse-to-send-while-gated defense,
// and the error-copy passthrough. Harness law: no react-test-renderer /
// RNTL in this repo — the per-file inline HookHost (ParentalControls-
// Screen.test.tsx vocabulary) drives the real screen over the element
// tree.

// ── Module mocks (factories hoisted above imports) ──────────────────────────

jest.mock('../../api', () => ({
  authManager: {
    getQuickConnectStatus: jest.fn(),
    approveQuickConnect: jest.fn(),
  },
}));

jest.mock('../../api/client', () => ({
  apiErrorMessage: jest.fn((err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
  ),
}));

// Hoist-safe binding (SettingsScreen.test.tsx precedent): the react hook
// mocks route through this slot; boot() arms it, afterEach clears it.
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) =>
      mockHost.current ? mockHost.current.useState(init) : actual.useState(init),
    useRef: (init: unknown) =>
      mockHost.current ? mockHost.current.useRef(init) : actual.useRef(init),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      if (!mockHost.current) return actual.useEffect(fn, deps);
      mockHost.current.useEffect(fn, deps);
    },
  };
});

import { authManager } from '../../api';
import QuickConnectScreen from '../../screens/QuickConnectScreen';

const qc = authManager as unknown as Record<string, jest.Mock>;

// ── Controlled hook host (slot-cursor — SettingsScreen vocabulary) ──────────

type StateSlot = { value: unknown };
type RefSlot = { ref: { current: unknown } };
type EffectSlot = { deps: unknown[] | undefined; fn: () => void | (() => void) };
type Slot = StateSlot | RefSlot | EffectSlot;

class HookHost {
  private slots: Slot[] = [];
  private cursor = 0;
  private pending: number[] = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

  useState(init: unknown): [unknown, (v: unknown) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      this.slots[i] = {
        value: typeof init === 'function' ? (init as () => unknown)() : init,
      };
    }
    const slot = this.slots[i] as StateSlot;
    const set = (v: unknown) => {
      slot.value =
        typeof v === 'function' ? (v as (p: unknown) => unknown)(slot.value) : v;
    };
    return [slot.value, set];
  }

  useRef<T>(init: T): { current: T } {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { ref: { current: init } };
    return (this.slots[i] as RefSlot).ref as { current: T };
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      this.slots[i] = { deps, fn };
      this.pending.push(i);
      return;
    }
    const slot = this.slots[i] as EffectSlot;
    if (!depsEqual(slot.deps, deps)) {
      slot.deps = deps;
      slot.fn = fn;
      this.pending.push(i);
    }
  }

  private flushEffects(): void {
    while (this.pending.length) {
      const idx = this.pending.shift()!;
      const slot = this.slots[idx] as EffectSlot;
      slot.fn();
    }
  }

  render(node: () => unknown): unknown {
    this.renderFn = node;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    this.tree = this.renderFn ? this.renderFn() : null;
    this.flushEffects();
    return this.tree;
  }

  unmount(): void {
    this.renderFn = null;
  }
}

function depsEqual(
  a: unknown[] | undefined,
  b: unknown[] | undefined,
): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

// ── Tree helpers (props, not component type names) ──────────────────────────

type El = { type: unknown; props: Record<string, any> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findAll(node: unknown, pred: (el: El) => boolean): El[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => findAll(child, pred));
  }
  if (!isEl(node)) return [];
  const here = pred(node) ? [node] : [];
  return [...here, ...findAll(node.props.children, pred)];
}

function findEl(node: unknown, pred: (el: El) => boolean): El | null {
  return findAll(node, pred)[0] ?? null;
}

const isLeafCarrier = (c: unknown): boolean =>
  typeof c === 'string' || typeof c === 'number';

function textNodeIncludes(tree: unknown, needle: string): boolean {
  return findAll(tree, (el) => {
    const c = el.props.children;
    if (isLeafCarrier(c)) return String(c).includes(needle);
    if (Array.isArray(c) && c.every(isLeafCarrier))
      return c.map(String).join('').includes(needle);
    return false;
  }).length > 0;
}

const hasDirectLabel = (el: El, label: string): boolean => {
  const kids = Array.isArray(el.props.children)
    ? el.props.children
    : [el.props.children];
  return kids.some(
    (k) =>
      isEl(k) &&
      (typeof k.props.children === 'string'
        ? k.props.children
        : textNode(k)) === label,
  );
};

function textNode(el: El): string {
  const c = el.props.children;
  if (isLeafCarrier(c)) return String(c);
  if (Array.isArray(c) && c.every(isLeafCarrier)) return c.map(String).join('');
  return '';
}

function findButton(tree: unknown, label: string): El {
  const el = findEl(
    tree,
    (n) => typeof n.props.onPress === 'function' && hasDirectLabel(n, label),
  );
  if (!el) throw new Error(`button "${label}" missing from QuickConnect tree`);
  return el;
}

const press = (el: El): void => {
  el.props.onPress();
};

function findField(tree: unknown, placeholder: string): El {
  const el = findEl(tree, (n) => n.props.placeholder === placeholder);
  if (!el) throw new Error(`field "${placeholder}" missing from tree`);
  return el;
}

const typeInto = (field: El, value: string): void => {
  field.props.onChangeText(value);
  // The HookHost setter mutates the slot but does NOT re-render; re-render now
  // so the next press() reads the button's CURRENT onPress closure — without
  // this the handler sees the pre-type code and the shape gate fires early.
  mockHost.current?.rerender();
};

// ── Fixtures / harness ───────────────────────────────────────────────────────

const VALID_CODE = 'ACDEFG';
const VALID_SECRET = 'dGVzdC1zZWNyZXQtdmFsdWUtZm9yLXF1aWNrLWNvbm5lY3Q';
const SHAPE_ERROR =
  'Pairing codes are exactly 6 letters from the alphabet shown on your TV.';

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  if (mockHost.current) mockHost.current.unmount();
  mockHost.current = null;
});

function flush(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(() => setImmediate(() => setImmediate(() => resolve())));
  });
}

async function boot(): Promise<HookHost> {
  const h = new HookHost();
  mockHost.current = h;
  h.render(() => (QuickConnectScreen as any)());
  await flush();
  h.rerender();
  return h;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('QuickConnectScreen (S-mobile-once-33 approver leg)', () => {
  it('refuses a malformed code with the shape hint and sends nothing', async () => {
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), 'ABCDE');
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(qc.getQuickConnectStatus).not.toHaveBeenCalled();
    expect(textNodeIncludes(h.tree, SHAPE_ERROR)).toBe(true);

    typeInto(findField(h.tree, 'ABCDEF'), 'ZZZZZZ');
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(qc.getQuickConnectStatus).not.toHaveBeenCalled();
    expect(textNodeIncludes(h.tree, SHAPE_ERROR)).toBe(true);
  });

  it('case-folds the typed code to the server alphabet before GET status', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), ' acdefg ');
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(qc.getQuickConnectStatus).toHaveBeenCalledWith(VALID_CODE);
  });

  it('pending shows the approve arm; Approve refuses to send while the secret is empty', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(textNodeIncludes(h.tree, 'This pairing is waiting for approval.')).toBe(true);

    press(findButton(h.tree, 'Approve'));
    await flush();
    h.rerender();
    expect(qc.approveQuickConnect).not.toHaveBeenCalled();
  });

  it('code entry → status → approve lands the TV connection', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    qc.approveQuickConnect.mockResolvedValue('approved');
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    typeInto(findField(h.tree, 'Pairing secret'), VALID_SECRET);
    press(findButton(h.tree, 'Approve'));
    await flush();
    h.rerender();
    expect(qc.approveQuickConnect).toHaveBeenCalledWith(VALID_CODE, VALID_SECRET);
    expect(textNodeIncludes(h.tree, 'TV connected — you can close this screen.')).toBe(true);
  });

  it('a failed approve surfaces the server copy and keeps the pairing arm', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    qc.approveQuickConnect.mockRejectedValue(new Error('Invalid pairing secret'));
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    // The secret arm only renders once status says pending — type it there.
    typeInto(findField(h.tree, 'Pairing secret'), 'wrong-secret');
    press(findButton(h.tree, 'Approve'));
    await flush();
    h.rerender();
    expect(textNodeIncludes(h.tree, 'Invalid pairing secret')).toBe(true);
    expect(textNodeIncludes(h.tree, 'TV connected')).toBe(false);
    // A failed approve KEEPS the pairing arm — Approve is still on screen.
    expect(findButton(h.tree, 'Approve')).toBeTruthy();
  });

  it('answers each pairing state honestly and never offers Approve for a spent pairing', async () => {
    const cases: Array<[string, string]> = [
      ['approved', 'This TV is already connected.'],
      ['denied', 'This pairing request was denied.'],
      ['expired', 'This pairing code has expired — start again on your TV.'],
    ];
    for (const [state, copy] of cases) {
      jest.clearAllMocks();
      qc.getQuickConnectStatus.mockResolvedValue({ state });
      const h = await boot();
      typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
      press(findButton(h.tree, 'Check pairing'));
      await flush();
      h.rerender();
      expect(textNodeIncludes(h.tree, copy)).toBe(true);
      let threw = false;
      try {
        findButton(h.tree, 'Approve');
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
      expect(qc.approveQuickConnect).not.toHaveBeenCalled();
    }
  });

  it('S-mui-034: editing the code retires the stale status card, secret field and Approve arm', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(
      textNodeIncludes(h.tree, 'This pairing is waiting for approval.'),
    ).toBe(true);
    expect(findField(h.tree, 'Pairing secret')).toBeTruthy();
    expect(findButton(h.tree, 'Approve')).toBeTruthy();

    // A typo-fix retypes the code — the pending answer belongs to the code
    // that was checked, not this one. The card, the secret field and the
    // Approve arm must all blank with the edit.
    typeInto(findField(h.tree, 'ABCDEF'), 'ACDEFA');
    expect(
      textNodeIncludes(h.tree, 'This pairing is waiting for approval.'),
    ).toBe(false);
    let secretGone = false;
    try {
      findField(h.tree, 'Pairing secret');
    } catch {
      secretGone = true;
    }
    expect(secretGone).toBe(true);
    let approveGone = false;
    try {
      findButton(h.tree, 'Approve');
    } catch {
      approveGone = true;
    }
    expect(approveGone).toBe(true);
    expect(qc.approveQuickConnect).not.toHaveBeenCalled();
  });

  it('S-mui-034: editing the code clears a stale success notice and spent-state card', async () => {
    qc.getQuickConnectStatus.mockResolvedValue({ state: 'pending' });
    qc.approveQuickConnect.mockResolvedValue('approved');
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    typeInto(findField(h.tree, 'Pairing secret'), VALID_SECRET);
    press(findButton(h.tree, 'Approve'));
    await flush();
    h.rerender();
    expect(textNodeIncludes(h.tree, 'TV connected')).toBe(true);
    expect(textNodeIncludes(h.tree, 'This TV is already connected.')).toBe(
      true,
    );

    typeInto(findField(h.tree, 'ABCDEF'), 'ACDEFA');
    expect(textNodeIncludes(h.tree, 'TV connected')).toBe(false);
    expect(textNodeIncludes(h.tree, 'This TV is already connected.')).toBe(
      false,
    );
  });

  it('a failed status check surfaces the server copy', async () => {
    qc.getQuickConnectStatus.mockRejectedValue(new Error('Pairing not found'));
    const h = await boot();
    typeInto(findField(h.tree, 'ABCDEF'), VALID_CODE);
    press(findButton(h.tree, 'Check pairing'));
    await flush();
    h.rerender();
    expect(textNodeIncludes(h.tree, 'Pairing not found')).toBe(true);
  });
});
