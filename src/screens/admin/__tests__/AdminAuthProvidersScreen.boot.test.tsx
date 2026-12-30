/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminAuthProvidersScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the auth-providers manager had NO
// behavioral test. It is the enable/disable + read-only schema-viewer screen:
// skeleton/content/error doors on the list, a per-row Switch whose flight
// latches THAT row busy, an Alert door on a rejected toggle, and a Modal
// schema viewer with its own loading/error/JSON arms. The enable/disable
// mutators are destructive-adjacent (flipping a provider changes who can log
// in), so both arms are pinned to the ×1-with-name law.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012), DEFAULT canonical
// semantics. Copy comes from the REAL i18n catalog (S-mui-011). No
// navigation, so no S-mui-017 spy leg.
//
// Modal note: a host-component `Modal` keeps its children in the ELEMENT tree
// whatever `visible` says — open/closed is asserted on the `visible` PROP and
// modal content is collected from inside the Modal element only.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

// `mock`-prefixed so the jest.mock factories below may reference it (jest rule).

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (init: unknown) => mockHost.current!.useState(init as never),
    useRef: (init: unknown) => mockHost.current!.useRef(init),
    useCallback: (fn: unknown, deps?: unknown[]) =>
      mockHost.current!.useCallback(fn, deps),
    useMemo: (fn: () => unknown) => fn(),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  FlatList: 'FlatList',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  TouchableOpacity: 'TouchableOpacity',
  Switch: 'Switch',
  Modal: 'Modal',
  Alert: { alert: jest.fn() },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
}));

// ── store doubles (house idiom: selector-applied hook over mutable state) ──
interface MockProvider {
  name: string;
  supports_authentication: boolean;
  enabled?: boolean;
}

interface MockAuthProvidersState {
  authProviders: MockProvider[];
  authProvidersLoading: boolean;
  authProvidersError: string | null;
  loadAuthProviders: jest.Mock;
  enableAuthProvider: jest.Mock;
  disableAuthProvider: jest.Mock;
  getAuthProviderConfigSchema: jest.Mock;
}

const mockStore: { current: MockAuthProvidersState } = { current: null as never };

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (selector: (s: MockAuthProvidersState) => unknown) =>
    selector(mockStore.current),
}));

const mockAuthState: { current: { user: { is_admin: boolean } | null } } = {
  current: { user: { is_admin: true } },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector(mockAuthState.current),
}));

// S-ui-03 error door: the fallback copy is what renders on a bare Error.
jest.mock('../../../api/client', () => ({
  apiErrorMessage: (_e: unknown, fallback: string) => fallback,
}));

jest.mock('../../../components/layout', () => ({
  SafeContainer: () => null,
}));
// The screen imports the ui trio through the barrel.
jest.mock('../../../components/ui', () => ({
  LoadingSpinner: () => null,
  ErrorView: () => null,
  EmptyState: () => null,
}));

import { Alert, FlatList, Modal, Switch, TouchableOpacity } from 'react-native';
import AdminAuthProvidersScreen from '../AdminAuthProvidersScreen';
import { t } from '../../../i18n';

const SpinnerStub = (
  jest.requireMock('../../../components/ui') as { LoadingSpinner: unknown }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../../components/ui') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../../components/ui') as { EmptyState: unknown }
).EmptyState;

// ── tree helpers (shared idiom: AdminLogsScreen.boot.test.tsx) ─────────────
type El = { type: unknown; props: Record<string, unknown> };

const isEl = (n: unknown): n is El =>
  !!n && typeof n === 'object' && 'props' in (n as object);

function findEls(
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
): El[] {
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

const collectPieces = (node: unknown, acc: string[] = []): string[] => {
  if (typeof node === 'string' || typeof node === 'number') {
    acc.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) collectPieces(child, acc);
  } else if (isEl(node)) {
    collectPieces(node.props.children, acc);
  }
  return acc;
};

const flush = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

const LDAP: MockProvider = { name: 'ldap', supports_authentication: true };
const ANIDB: MockProvider = {
  name: 'anidb',
  supports_authentication: false,
  enabled: false,
};

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (AdminAuthProvidersScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The live card element for `provider`, re-invoked against the CURRENT render. */
const card = (provider: MockProvider): El =>
  (grid().props.renderItem as (o: { item: unknown }) => El)({ item: provider });

const switchIn = (provider: MockProvider): El => {
  const hits = findEls(card(provider), (el) => el.type === Switch);
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** Press a row's "View config schema" button through the live card. */
const pressViewSchema = (provider: MockProvider): void => {
  const hits = findEls(
    card(provider),
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') ===
        t('admin.auth_providers.view_schema'),
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

const modal = (): El => {
  const hits = findEls(host.tree, (el) => el.type === Modal);
  expect(hits).toHaveLength(1);
  return hits[0];
};

const modalText = (): string => collectPieces(modal().props.children).join('');

/** Press a TouchableOpacity inside the modal card whose whole label matches. */
const pressInModal = (label: string): void => {
  const hits = findEls(
    modal().props.children,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockStore.current = {
    authProviders: [LDAP, ANIDB],
    authProvidersLoading: false,
    authProvidersError: null,
    loadAuthProviders: jest.fn(async () => undefined),
    enableAuthProvider: jest.fn(async () => undefined),
    disableAuthProvider: jest.fn(async () => undefined),
    getAuthProviderConfigSchema: jest.fn(async () => ({
      bind_dn: { type: 'string', required: true },
    })),
  };
  mockAuthState.current = { user: { is_admin: true } };
  (Alert.alert as jest.Mock).mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — AdminAuthProvidersScreen boot lifecycle (mobile-ui-017)', () => {
  it('a non-admin sees the access-required state and puts NOTHING on the wire', async () => {
    mockAuthState.current = { user: { is_admin: false } };
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe(t('admin.access_required_title'));
    expect(empties[0].props.message).toBe(t('admin.access_required_body'));
    expect(mockStore.current.loadAuthProviders).toHaveBeenCalledTimes(0);
    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
  });

  it('an unsigned-in visitor is refused by the same door (no crash on a null user)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(findEls(host.tree, (el) => el.type === EmptyStateStub)).toHaveLength(1);
    expect(mockStore.current.loadAuthProviders).toHaveBeenCalledTimes(0);
  });

  it('cold load: skeleton → list with the pluralized header, and the boot load drains exactly once', async () => {
    mockStore.current.authProviders = [];
    mockStore.current.authProvidersLoading = true;
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadAuthProviders).toHaveBeenCalledTimes(1);

    mockStore.current.authProvidersLoading = false;
    mockStore.current.authProviders = [LDAP, ANIDB];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(2);
    const text = collectPieces(host.tree).join(' ');
    expect(text).toContain(t('admin.auth_providers.header_title'));
    expect(text).toContain('2 providers');

    host.rerender();
    expect(mockStore.current.loadAuthProviders).toHaveBeenCalledTimes(1);
  });

  it('a failed list load lands on ErrorView whose retry re-runs loadAuthProviders', async () => {
    mockStore.current.authProviders = [];
    mockStore.current.authProvidersError = 'Providers are unreachable.';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Providers are unreachable.');
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadAuthProviders).toHaveBeenCalledTimes(2);
  });

  it('a server exposing no providers is an honest empty state', async () => {
    mockStore.current.authProviders = [];
    await mount();

    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe(t('admin.auth_providers.empty_title'));
    expect(empty.props.message).toBe(t('admin.auth_providers.empty_body'));
  });

  it('row copy speaks in human labels, never raw support booleans', async () => {
    await mount();
    const ldapText = collectPieces(card(LDAP)).join(' ');
    const anidbText = collectPieces(card(ANIDB)).join(' ');

    expect(ldapText).toContain('ldap');
    expect(ldapText).toContain(t('admin.auth_providers.supports_auth'));
    expect(anidbText).toContain(t('admin.auth_providers.metadata_only'));
  });

  it('the Switch position obeys providerEnabled: explicit `enabled` wins, else support', async () => {
    await mount();
    // ldap: no explicit flag → falls back to supports_authentication.
    expect(switchIn(LDAP).props.value).toBe(true);
    // anidb: supports_authentication true would say ON, but enabled:false wins.
    const overridden: MockProvider = {
      name: 'tricky',
      supports_authentication: true,
      enabled: false,
    };
    mockStore.current.authProviders = [LDAP, overridden];
    host.rerender();
    expect(switchIn(overridden).props.value).toBe(false);
  });

  it('flipping a Switch ON drives enableAuthProvider for THAT provider once', async () => {
    await mount();
    (switchIn(ANIDB).props.onValueChange as (next: boolean) => void)(true);
    await flush();

    expect(mockStore.current.enableAuthProvider).toHaveBeenCalledTimes(1);
    expect(mockStore.current.enableAuthProvider).toHaveBeenCalledWith('anidb');
    expect(mockStore.current.disableAuthProvider).toHaveBeenCalledTimes(0);
    expect(Alert.alert).toHaveBeenCalledTimes(0);
  });

  it('flipping a Switch OFF drives disableAuthProvider for THAT provider once', async () => {
    await mount();
    (switchIn(LDAP).props.onValueChange as (next: boolean) => void)(false);
    await flush();

    expect(mockStore.current.disableAuthProvider).toHaveBeenCalledTimes(1);
    expect(mockStore.current.disableAuthProvider).toHaveBeenCalledWith('ldap');
    expect(mockStore.current.enableAuthProvider).toHaveBeenCalledTimes(0);
  });

  it('an in-flight toggle latches ONLY that row busy, and the latch releases on settle', async () => {
    const gate = deferred();
    mockStore.current.enableAuthProvider = jest.fn(() => gate.promise);
    await mount();

    (switchIn(ANIDB).props.onValueChange as (next: boolean) => void)(true);
    host.rerender();

    expect(switchIn(ANIDB).props.disabled).toBe(true);
    expect(switchIn(LDAP).props.disabled).toBe(false);

    gate.resolve(undefined);
    await flush();
    host.rerender();

    expect(switchIn(ANIDB).props.disabled).toBe(false);
  });

  it('a rejected toggle alerts with the catalog copy and releases the latch', async () => {
    mockStore.current.disableAuthProvider = jest.fn(async () => {
      throw new Error('server said no');
    });
    await mount();

    (switchIn(LDAP).props.onValueChange as (next: boolean) => void)(false);
    await flush();
    host.rerender();

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      t('admin.auth_providers.update_failed_title'),
      t('admin.auth_providers.update_failed_body'),
    );
    expect(switchIn(LDAP).props.disabled).toBe(false);
  });

  it('the schema viewer opens, loads the schema once for THAT provider and prints the JSON', async () => {
    await mount();
    expect(modal().props.visible).toBe(false);

    pressViewSchema(LDAP);
    host.rerender();

    expect(modal().props.visible).toBe(true);
    expect(mockStore.current.getAuthProviderConfigSchema).toHaveBeenCalledTimes(1);
    expect(mockStore.current.getAuthProviderConfigSchema).toHaveBeenCalledWith(
      'ldap',
    );
    await flush();
    host.rerender();

    const text = modalText();
    expect(text).toContain(t('admin.auth_providers.schema_title', { name: 'ldap' }));
    expect(text).toContain(t('admin.auth_providers.readonly_note'));
    // JSON.stringify(schema, null, 2) — pretty-printed, not [object Object].
    expect(text).toContain('"bind_dn"');
    expect(text).toContain('"required": true');
  });

  it('while the schema request is outstanding the modal shows its own spinner', async () => {
    const gate = deferred();
    mockStore.current.getAuthProviderConfigSchema = jest.fn(() => gate.promise);
    await mount();

    pressViewSchema(LDAP);
    host.rerender();

    expect(
      findEls(modal().props.children, (el) => el.type === SpinnerStub),
    ).toHaveLength(1);

    gate.resolve({ x: { type: 'string' } });
    await flush();
    host.rerender();

    expect(
      findEls(modal().props.children, (el) => el.type === SpinnerStub),
    ).toHaveLength(0);
    expect(modalText()).toContain('"x"');
  });

  it('a failed schema load shows the catalog error copy inside the modal, not an alert', async () => {
    mockStore.current.getAuthProviderConfigSchema = jest.fn(async () => {
      throw new Error('no schema route');
    });
    await mount();

    pressViewSchema(LDAP);
    await flush();
    host.rerender();

    expect(modalText()).toContain(
      t('admin.auth_providers.schema_load_failed_body'),
    );
    expect(Alert.alert).toHaveBeenCalledTimes(0);
  });

  it('a provider that answers with no schema reads honestly, not as an empty JSON blob', async () => {
    mockStore.current.getAuthProviderConfigSchema = jest.fn(async () => null);
    await mount();

    pressViewSchema(LDAP);
    await flush();
    host.rerender();

    expect(modalText()).toContain(t('admin.auth_providers.no_schema'));
  });

  it('Close dismisses the viewer, and so does an overlay press', async () => {
    await mount();
    pressViewSchema(LDAP);
    await flush();
    host.rerender();
    expect(modal().props.visible).toBe(true);

    pressInModal('Close');
    host.rerender();
    expect(modal().props.visible).toBe(false);

    // Re-open, then press the scrim (the overlay's own onPress). The overlay
    // is the OUTERMOST TouchableOpacity under the Modal — findEls pushes a
    // node before its children, so the first hit is it.
    pressViewSchema(LDAP);
    await flush();
    host.rerender();
    const overlay = findEls(
      modal().props.children,
      (el) => el.type === TouchableOpacity,
    )[0];
    (overlay.props.onPress as () => void)();
    host.rerender();
    expect(modal().props.visible).toBe(false);
  });

  it('opening the viewer for a second provider refetches — never shows the previous schema', async () => {
    await mount();
    pressViewSchema(LDAP);
    await flush();
    host.rerender();

    pressViewSchema(ANIDB);
    host.rerender();
    // schema reset to null + loading: the stale ldap JSON must be gone.
    expect(mockStore.current.getAuthProviderConfigSchema).toHaveBeenCalledTimes(2);
    expect(mockStore.current.getAuthProviderConfigSchema).toHaveBeenLastCalledWith(
      'anidb',
    );

    await flush();
    host.rerender();
    expect(modalText()).toContain(
      t('admin.auth_providers.schema_title', { name: 'anidb' }),
    );
  });
});
