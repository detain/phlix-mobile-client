/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/components/ui/__tests__/ProfilePinSheet.test.tsx
//
// S-mui-036 (findings mobile-ui-046, mobile-ui-060) — the PIN sheet fired a
// server verification whose late resolution landed on whatever state the
// sheet had since moved to: dismiss mid-request and the stale failure string
// (or the stale success clear) painted on the closed sheet / the next open.
// The cure rides the S-ui-20 generation seam: the visible-transition effect
// bumps the generation, and a submit whose token went stale drops every
// write. The a11y half: the secure TextInput gains accessibilityLabel
// (a password field announces only "secure text field") and the inline error
// gains accessibilityLiveRegion="polite" (LoginScreen:258 precedent).
//
// Venue: no react-test-renderer / RNTL in this repo (AddToCollectionSheet
// .test.tsx rationale) — the real component is driven through the controlled
// hook host with deps-cached useCallback/useMemo (submitLoader identity
// stability is load-bearing: it sits in the effect deps) and post-commit
// effects, and assertions walk the returned element tree.

// ── controlled hook host ───────────────────────────────────────────────────
interface EffectSlot {
  deps?: unknown[];
  cleanup?: void | (() => void);
}

class HookHost {
  private slots: unknown[] = [];
  private cursor = 0;
  private pending: Array<() => void> = [];
  private renderFn: (() => unknown) | null = null;
  tree: unknown = null;

  useRef<T>(init: T): { current: T } {
    const i = this.cursor++;
    if (this.slots[i] === undefined) this.slots[i] = { current: init };
    return this.slots[i] as { current: T };
  }

  useState<T>(init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
    const i = this.cursor++;
    if (this.slots[i] === undefined) {
      const value = typeof init === 'function' ? (init as () => T)() : init;
      this.slots[i] = { value };
    }
    const slot = this.slots[i] as { value: T };
    const setter = (v: T | ((p: T) => T)) => {
      slot.value = typeof v === 'function' ? (v as (p: T) => T)(slot.value) : v;
    };
    return [slot.value, setter];
  }

  // Deps-honouring memo slot (React semantics): the SAME identity is returned
  // while every dep is Object.is-equal to the previous render's.
  useCallback<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { fn: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.fn;
    this.slots[i] = { fn, deps };
    return fn;
  }

  useMemo<F>(fn: F, deps?: unknown[]): F {
    const i = this.cursor++;
    const prev = this.slots[i] as { value: F; deps?: unknown[] } | undefined;
    const same =
      !!prev &&
      !!deps &&
      !!prev.deps &&
      deps.length === prev.deps.length &&
      deps.every((d, j) => Object.is(d, (prev.deps as unknown[])[j]));
    if (same) return prev!.value;
    const value = (fn as () => F)();
    this.slots[i] = { value, deps };
    return value;
  }

  useEffect(fn: () => void | (() => void), deps?: unknown[]): void {
    const i = this.cursor++;
    const prev = this.slots[i] as EffectSlot | undefined;
    const changed =
      !prev ||
      !deps ||
      !prev.deps ||
      deps.length !== prev.deps.length ||
      deps.some((d, j) => !Object.is(d, (prev.deps as unknown[])[j]));
    if (!prev) this.slots[i] = { deps, cleanup: undefined };
    else prev.deps = deps;
    if (changed) {
      const slot = this.slots[i] as EffectSlot;
      this.pending.push(() => {
        if (typeof slot.cleanup === 'function') slot.cleanup();
        const c = fn();
        slot.cleanup = typeof c === 'function' ? c : undefined;
      });
    }
  }

  render(fn: () => unknown): unknown {
    this.renderFn = fn;
    return this.commit();
  }

  rerender(): unknown {
    return this.commit();
  }

  private commit(): unknown {
    this.cursor = 0;
    this.pending = [];
    mockHost.current = this;
    try {
      this.tree = this.renderFn!();
    } finally {
      mockHost.current = null;
    }
    const effects = this.pending;
    this.pending = [];
    for (const run of effects) run();
    return this.tree;
  }
}

// `mock`-prefixed so the jest.mock factory below may reference it (jest rule).
const mockHost: { current: HookHost | null } = { current: null };

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn as never, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

import ProfilePinSheet from '../ProfilePinSheet';

// ── tree walkers (AddToCollectionSheet.test.tsx vocabulary) ────────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findAll(node: unknown, pred: (el: El) => boolean): El[] {
  const out: El[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isEl(n)) {
      if (pred(n)) out.push(n);
      walk(n.props.children);
    }
  };
  walk(node);
  return out;
}

const findOne = (node: unknown, pred: (el: El) => boolean): El | undefined =>
  findAll(node, pred)[0];

const inputEl = (tree: unknown): El | undefined =>
  findOne(tree, (el) => el.props.testID === 'profile-pin-input');

const submitEl = (tree: unknown): El | undefined =>
  findOne(tree, (el) => el.props.testID === 'profile-pin-submit');

const errorEls = (tree: unknown): El[] =>
  findAll(tree, (el) => el.props.accessibilityLiveRegion === 'polite');

// Error copy detection independent of the a11y props: the old unannounced
// <Text> must be caught by this file too, or the stale-drop pin would pass
// vacuously against pre-fix code.
const errorTexts = (tree: unknown): El[] =>
  findAll(
    tree,
    (el) =>
      typeof el.props.children === 'string' &&
      (el.props.children === 'Wrong PIN.' ||
        el.props.children.includes('4- or 6-digit'))
  );

const submitText = (tree: unknown): string => {
  const btn = submitEl(tree)!;
  const label = findAll(btn, (el) => typeof el.props.children === 'string')[0];
  return label ? String(label.props.children) : '';
};

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
  }
};

// ── harness ────────────────────────────────────────────────────────────────
interface SheetProps {
  visible: boolean;
  onSubmit: (pin: string) => Promise<string | null>;
}

function mount(host: HookHost, props: SheetProps): unknown {
  return host.render(() =>
    (ProfilePinSheet as unknown as (p: unknown) => unknown)({
      visible: props.visible,
      profileName: 'Kids',
      onSubmit: props.onSubmit,
      onCancel: jest.fn(),
    })
  );
}

const typePin = (host: HookHost, props: SheetProps, pin: string): unknown => {
  const input = inputEl(host.tree)!;
  (input.props.onChangeText as (t: string) => void)(pin);
  return mount(host, props);
};

const pressSubmit = (host: HookHost): Promise<unknown> =>
  (
    submitEl(host.tree)!.props.onPress as () => Promise<unknown>
  )();

describe('ProfilePinSheet generation guard + announced fields (S-mui-036)', () => {
  it('dismiss mid-request + re-open: the old failure never lands', async () => {
    let resolveSubmit: (v: string | null) => void = () => undefined;
    const onSubmit = jest.fn(
      () => new Promise<string | null>((res) => (resolveSubmit = res))
    );
    const host = new HookHost();
    const props: SheetProps = { visible: true, onSubmit };

    mount(host, props);
    typePin(host, props, '1234');
    const inflight = pressSubmit(host);
    await flush();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // The live run paints its spinner while the request is in flight.
    expect(submitText(host.rerender())).toBe('Verifying…');

    // Dismiss while the verification is in flight, then re-open the sheet…
    props.visible = false;
    mount(host, props);
    props.visible = true;
    mount(host, props);
    // …and only NOW the OLD request answers with a failure. On the unguarded
    // sheet this is exactly when the stale write paints: the reopen's reset
    // has already run, and the late setError lands on the fresh sheet.
    resolveSubmit('Wrong PIN.');
    await inflight;
    await flush();

    const tree = host.rerender();
    expect(errorTexts(tree)).toHaveLength(0); // stale failure dropped
    expect(errorEls(tree)).toHaveLength(0);
    expect(submitText(tree)).toBe('Unlock'); // stale run never touched the spinner
    const input = inputEl(tree)!;
    expect(input.props.editable).toBe(true);
    expect(input.props.value).toBe('');
  });

  it('a stale SUCCESS clear never lands either (re-opened digits survive)', async () => {
    let resolveSubmit: (v: string | null) => void = () => undefined;
    const onSubmit = jest.fn(
      () => new Promise<string | null>((res) => (resolveSubmit = res))
    );
    const host = new HookHost();
    const props: SheetProps = { visible: true, onSubmit };

    mount(host, props);
    typePin(host, props, '1234');
    const inflight = pressSubmit(host);
    await flush();

    // Dismiss and re-open, typing a fresh (different) PIN into the new run.
    props.visible = false;
    mount(host, props);
    props.visible = true;
    mount(host, props);
    typePin(host, props, '987654');

    // The FIRST run resolves success — its clear must not wipe the new digits.
    resolveSubmit(null);
    await inflight;
    await flush();

    const input = inputEl(host.rerender())!;
    expect(input.props.value).toBe('987654');
  });

  it('the live run still lands: a current failure paints inline and announced', async () => {
    const onSubmit = jest.fn(async () => 'Wrong PIN.');
    const host = new HookHost();
    const props: SheetProps = { visible: true, onSubmit };

    mount(host, props);
    typePin(host, props, '1234');
    await pressSubmit(host);
    await flush();

    const tree = host.rerender();
    const errs = errorEls(tree);
    expect(errs).toHaveLength(1);
    expect(errs[0].props.children).toBe('Wrong PIN.');
    expect(submitText(tree)).toBe('Unlock'); // the live run lowered its spinner
  });

  it('the local validation error is announced too (same live-region field)', () => {
    const onSubmit = jest.fn(async () => null);
    const host = new HookHost();
    const props: SheetProps = { visible: true, onSubmit };

    mount(host, props);
    typePin(host, props, '12'); // too short — never reaches the server
    (submitEl(host.tree)!.props.onPress as () => unknown)();

    const tree = host.rerender();
    const errs = errorEls(tree);
    expect(errs).toHaveLength(1);
    expect(String(errs[0].props.children)).toContain('4- or 6-digit');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('the PIN field carries the announced label (mobile-ui-060)', () => {
    const host = new HookHost();
    const tree = mount(host, { visible: true, onSubmit: jest.fn() });
    expect(inputEl(tree)!.props.accessibilityLabel).toBe('Enter profile PIN');
  });
});
