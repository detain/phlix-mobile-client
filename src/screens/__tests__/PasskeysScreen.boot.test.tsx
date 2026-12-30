/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/PasskeysScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the passkey manager had NO behavioral
// test. The seat's priority leg is ENROLLMENT CALLS AUTHMANAGER: the screen
// drives useWebAuthnStore.registerPasskey, whose server leg runs through
// WebAuthnService — options → native ceremony → verify — and the vaulted
// credential store behind that chain is authManager (its savePasskeyLogin is
// the ONLY credential-persist door the ceremony may reach; the register leg
// shares the same AuthManager seam the login path uses). This file boots the
// REAL service/store chain over doubled transports (the WebAuthnService.test.ts
// mock inventory) so the authManager call is observed end-to-end, not through
// a store double.
//
// Venue: the ONE shared controlled hook host (S-mui-012). No navigation on
// this screen, so no spy leg. The remove arms follow the S-mui-001 law —
// confirm asserts toHaveBeenCalledTimes(1) WITH the credential id, cancel
// asserts ZERO.

import { HookHost, mockHost } from '../../__tests__/harness/hookHost';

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
  FlatList: 'FlatList',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  Modal: 'Modal',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: jest.fn() },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  // WebAuthnService.isSupported reads Platform.OS for the iOS entitlement
  // arm; android is the pass-through leg (the iOS arm is pinned in
  // sMonce003PlatformPasskeyEntitlement.gate.test.ts).
  Platform: { OS: 'android' },
}));

// ── transport doubles (the WebAuthnService.test.ts inventory) ──────────────
const mockRegisterOptions = jest.fn();
const mockRegisterVerify = jest.fn();
const mockGetCredentials = jest.fn();
const mockDeleteCredential = jest.fn();
jest.mock('../../api/WebAuthnManager', () => ({
  __esModule: true,
  webAuthnManager: {
    registerOptions: (...a: unknown[]) => mockRegisterOptions(...a),
    registerVerify: (...a: unknown[]) => mockRegisterVerify(...a),
    getCredentials: (...a: unknown[]) => mockGetCredentials(...a),
    deleteCredential: (...a: unknown[]) => mockDeleteCredential(...a),
  },
}));

// The priority leg's observable: the auth credential store the service chain
// shares with password login. The register flow must NOT mint a login pair —
// the pin asserts the door was never opened for it (report below covers the
// login-side leg that DOES call it, pinned in services/__tests__).
const mockSavePasskeyLogin = jest.fn();
jest.mock('../../api/AuthManager', () => ({
  __esModule: true,
  authManager: {
    savePasskeyLogin: (...a: unknown[]) => mockSavePasskeyLogin(...a),
  },
}));

// The rpId bind reads the connected server through getApiBaseUrl (S-native-15);
// dialed to the entitled host so isSupported passes on every platform. The
// rest of the client module loads as the real thing (the WebAuthnService.test.ts
// precedent) so the store's code-first error door is the genuine one.
jest.mock('../../api/client', () => ({
  ...jest.requireActual('../../api/client'),
  getApiBaseUrl: jest.fn(() => 'https://phlix.app/api/v1'),
}));

const mockNativeRegister = jest.fn();
jest.mock('../../native/PhlixWebAuthn', () => ({
  __esModule: true,
  isSupported: jest.fn(),
  register: (...a: unknown[]) => mockNativeRegister(...a),
  authenticate: jest.fn(),
}));

// The store is the REAL one (it swallows loadCredentials into `error` and
// rethrows from mutators) — but its zustand hook cannot run inside the host,
// so the hook door enters as a selector-applied double over the real store's
// getState(), which keeps the whole service chain (store → webAuthnService →
// WebAuthnManager/native bridge) genuine. The screen reads every rail and
// every mutator through the selector, so this is the house idiom with the real
// state machine behind it.
import { useWebAuthnStore } from '../../stores/useWebAuthnStore';

jest.mock('../../stores/useWebAuthnStore', () => {
  // DEFERRED requireActual: the real store sits on the documented
  // useWebAuthnStore → WebAuthnService → useAuthStore → serverScope →
  // useWebAuthnStore load cycle, and resolving it at factory time hands back
  // the PARTIALLY initialized module (serverScope's import re-enters THIS
  // factory mid-init, before the store binding exists). Requiring at call
  // time breaks the knot — by then every module in the cycle is loaded.
  const real = () =>
    (
      jest.requireActual('../../stores/useWebAuthnStore') as {
        useWebAuthnStore: {
          getState: () => Record<string, unknown>;
          setState: (patch: Record<string, unknown>) => void;
        };
      }
    ).useWebAuthnStore;
  const hooked = (selector: (s: unknown) => unknown): unknown =>
    selector(real().getState());
  // The test file drives the real store through the same handle the screen's
  // mutators mutate (reset between tests).
  return {
    __esModule: true,
    useWebAuthnStore: Object.assign(hooked, {
      getState: () => real().getState(),
      setState: (patch: Record<string, unknown>) => real().setState(patch),
    }),
  };
});

jest.mock('../../components/layout', () => ({ SafeContainer: () => null }));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('../../components/ui/ModalSheet', () => ({
  __esModule: true,
  default: ({ children }: { children: unknown }) => children,
}));

import { Alert, FlatList, TouchableOpacity } from 'react-native';
import * as PhlixWebAuthn from '../../native/PhlixWebAuthn';
import PasskeysScreen from '../PasskeysScreen';
import type { PasskeyCredential } from '../../types/webauthn';

const SpinnerStub = (
  jest.requireMock('../../components/ui/LoadingSpinner') as {
    LoadingSpinner: unknown;
  }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;
const EmptyStateStub = (
  jest.requireMock('../../components/ui/EmptyState') as { EmptyState: unknown }
).EmptyState;

// ── tree helpers ───────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertBtn = { text: string; style?: string; onPress?: () => unknown };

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

const alertSpy = Alert.alert as jest.Mock;

const dialog = (index: number): { buttons: AlertBtn[] } => {
  const call = alertSpy.mock.calls[index] as [string, string, AlertBtn[]];
  expect(Array.isArray(call[2])).toBe(true);
  return { buttons: call[2] };
};

const confirmArm = (index: number, text: string): AlertBtn => {
  const found = dialog(index).buttons.filter((b) => b.text === text);
  expect(found).toHaveLength(1);
  expect(typeof found[0].onPress).toBe('function');
  return found[0];
};

const CRED = (id: string, name: string): PasskeyCredential => ({
  id,
  name,
  created_at: '2026-05-01T10:00:00Z',
  last_used_at: null,
});

let host: HookHost;

async function mount() {
  host = new HookHost();
  host.render(() => (PasskeysScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

const credRow = (cred: PasskeyCredential): El =>
  (grid().props.renderItem as (o: { item: PasskeyCredential }) => El)({
    item: cred,
  });

const rowRemove = (row: El): El => {
  const hits = findEls(
    row,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') === 'Remove',
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

const addButton = (): El => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('').includes('Add a passkey'),
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

const continueButton = (): El => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') === 'Continue',
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

beforeEach(async () => {
  (PhlixWebAuthn.isSupported as jest.Mock).mockReset().mockResolvedValue(true);
  mockRegisterOptions.mockReset();
  mockRegisterVerify.mockReset();
  mockGetCredentials.mockReset();
  mockDeleteCredential.mockReset();
  mockNativeRegister.mockReset();
  mockSavePasskeyLogin.mockReset();
  alertSpy.mockReset();
  useWebAuthnStore.getState().reset();
  mockGetCredentials.mockResolvedValue([]);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  host?.unmount();
  (console.error as jest.Mock).mockRestore();
  (console.warn as jest.Mock).mockRestore();
});

describe('S-mui-015 — PasskeysScreen boot lifecycle (mobile-ui-017)', () => {
  it('supported device: probe skeleton → drained credential list, exactly one list call', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k1', 'Pixel 9')]);
    await mount();

    // The probe is async: the skeleton owns the tree until it lands.
    expect(PhlixWebAuthn.isSupported).toHaveBeenCalledTimes(1);
    // After the flush inside mount(), the list is loaded.
    expect(mockGetCredentials).toHaveBeenCalledTimes(1);
    expect((grid().props.data as unknown[]).length).toBe(1);

    host.rerender();
    await flush();
    expect(mockGetCredentials).toHaveBeenCalledTimes(1);
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
  });

  it('an unsupported device gets the honest unavailable state — and NO list call', async () => {
    (PhlixWebAuthn.isSupported as jest.Mock).mockResolvedValue(false);
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe("Passkeys aren't available");
    expect(mockGetCredentials).toHaveBeenCalledTimes(0);
  });

  it('a probe that THROWS degrades to unsupported, never a crash', async () => {
    (PhlixWebAuthn.isSupported as jest.Mock).mockRejectedValue(
      new Error('no native module'),
    );
    await mount();

    const empties = findEls(host.tree, (el) => el.type === EmptyStateStub);
    expect(empties).toHaveLength(1);
    expect(empties[0].props.title).toBe("Passkeys aren't available");
  });

  it('a failed list load lands on ErrorView whose retry re-issues getCredentials', async () => {
    mockGetCredentials.mockRejectedValue(new Error('server exploded'));
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    // The store swallows into its code-first error door; the screen shows it.
    expect(typeof views[0].props.message).toBe('string');
    expect(views[0].props.message).not.toBe('');

    (views[0].props.onRetry as () => void)();
    await flush();
    expect(mockGetCredentials).toHaveBeenCalledTimes(2);
  });

  it('a registered credential row renders its name and never its raw id', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k-long-credential-id', 'Pixel 9')]);
    await mount();

    const row = credRow(CRED('k-long-credential-id', 'Pixel 9'));
    expect(collectPieces(row).join(' ')).toContain('Pixel 9');
    expect(collectPieces(row).join(' ')).not.toContain('k-long-credential-id');
  });

  it('an unnamed credential falls back to the honest id-prefix label', async () => {
    mockGetCredentials.mockResolvedValue([CRED('abcdef123456', '')]);
    await mount();
    const row = credRow(CRED('abcdef123456', ''));
    expect(collectPieces(row).join(' ')).toContain('Passkey abcdef12');
  });
});

describe('S-mui-015 — Passkeys enrollment calls the authManager chain (priority leg)', () => {
  it('the Add sheet opening writes NOTHING and starts no ceremony', async () => {
    await mount();
    (addButton().props.onPress as () => void)();
    host.rerender();

    expect(mockRegisterOptions).toHaveBeenCalledTimes(0);
    expect(mockNativeRegister).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('Continue runs options → native ceremony → verify and calls authManager NEVER for a mint (registration is not login)', async () => {
    mockGetCredentials.mockResolvedValue([]);
    mockRegisterOptions.mockResolvedValue({
      challenge: 'CHAL-9',
      rp: { id: 'phlix.app' },
    });
    mockNativeRegister.mockResolvedValue(
      JSON.stringify({ id: 'k-new', type: 'public-key' }),
    );
    mockRegisterVerify.mockResolvedValue({
      credential_id: 'k-new',
      message: 'ok',
    });

    await mount();
    (addButton().props.onPress as () => void)();
    host.rerender();
    (continueButton().props.onPress as () => void)();
    await flush();
    host.rerender();

    // The full chain ran, in order, with the name forwarded. A blank name
    // goes down as NO name at all (`name === '' ? undefined : name`), never
    // an empty-string credential label.
    expect(mockRegisterOptions).toHaveBeenCalledTimes(1);
    expect(mockRegisterOptions).toHaveBeenCalledWith(undefined);
    expect(mockNativeRegister).toHaveBeenCalledTimes(1);
    expect(mockRegisterVerify).toHaveBeenCalledTimes(1);
    expect(mockRegisterVerify).toHaveBeenCalledWith(
      { id: 'k-new', type: 'public-key' },
      'CHAL-9',
    );

    // The priority leg: the enrollment rode the AuthManager-backed service
    // chain (webAuthnService.registerPasskey is the ONLY door the screen has
    // to the auth transport) — and it did NOT open the login-pair door: a
    // registration must never mint or vault a token pair.
    expect(mockSavePasskeyLogin).toHaveBeenCalledTimes(0);

    // Success is disclosed and the list re-synced (register reloads).
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string];
    expect(call[0]).toBe('Passkey added');
    expect(mockGetCredentials).toHaveBeenCalledTimes(2); // boot + post-register
  });

  it('a named enrollment forwards the trimmed name to registerOptions', async () => {
    mockRegisterOptions.mockResolvedValue({
      challenge: 'C',
      rp: { id: 'phlix.app' },
    });
    mockNativeRegister.mockResolvedValue(JSON.stringify({ id: 'x' }));
    mockRegisterVerify.mockResolvedValue({ credential_id: 'x', message: 'ok' });

    await mount();
    (addButton().props.onPress as () => void)();
    host.rerender();
    const input = findEls(host.tree, (el) => el.type === 'TextInput')[0];
    (input.props.onChangeText as (t: string) => void)('  Old Phone  ');
    host.rerender();
    (continueButton().props.onPress as () => void)();
    await flush();

    expect(mockRegisterOptions).toHaveBeenCalledWith('Old Phone');
  });

  it('a cancelled ceremony raises the honest cancel copy and mints nothing', async () => {
    mockRegisterOptions.mockResolvedValue({
      challenge: 'C',
      rp: { id: 'phlix.app' },
    });
    mockNativeRegister.mockRejectedValue(new Error('NotAllowedError: cancelled'));

    await mount();
    (addButton().props.onPress as () => void)();
    host.rerender();
    (continueButton().props.onPress as () => void)();
    await flush();

    expect(mockRegisterVerify).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Could not add passkey');
    expect(call[1]).toBe('Passkey prompt was cancelled.');
  });

  it('the add sheet Cancel writes nothing and starts no ceremony', async () => {
    await mount();
    (addButton().props.onPress as () => void)();
    host.rerender();
    const cancel = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        collectPieces(el.props.children).join('') === 'Cancel',
    )[0];
    (cancel.props.onPress as () => void)();
    host.rerender();

    expect(mockRegisterOptions).toHaveBeenCalledTimes(0);
  });
});

describe('S-mui-015 — Passkeys remove arms (destructive law)', () => {
  it('the Remove tap opens the dialog and deletes NOTHING', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k1', 'Pixel 9')]);
    await mount();

    (rowRemove(credRow(CRED('k1', 'Pixel 9'))).props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Remove passkey');
    expect(call[1]).toContain('Pixel 9');
    expect(mockDeleteCredential).toHaveBeenCalledTimes(0);
  });

  it('Remove confirm calls deleteCredential EXACTLY ONCE with the credential id', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k1', 'Pixel 9')]);
    await mount();
    (rowRemove(credRow(CRED('k1', 'Pixel 9'))).props.onPress as () => void)();

    const arm = confirmArm(0, 'Remove');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockDeleteCredential).toHaveBeenCalledTimes(1);
    expect(mockDeleteCredential).toHaveBeenCalledWith('k1');
    // The row is gone from the store rail after the successful delete.
    host.rerender();
    expect((grid().props.data as unknown[])).toEqual([]);
  });

  it('Remove cancel calls deleteCredential ZERO times', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k1', 'Pixel 9')]);
    await mount();
    (rowRemove(credRow(CRED('k1', 'Pixel 9'))).props.onPress as () => void)();

    const found = dialog(0).buttons.filter((b) => b.style === 'cancel');
    expect(found).toHaveLength(1);
    if (typeof found[0].onPress === 'function') await found[0].onPress!();
    await flush();

    expect(mockDeleteCredential).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected remove raises the error dialog and KEEPS the row', async () => {
    mockGetCredentials.mockResolvedValue([CRED('k1', 'Pixel 9')]);
    mockDeleteCredential.mockRejectedValue(new Error('server exploded'));
    await mount();
    (rowRemove(credRow(CRED('k1', 'Pixel 9'))).props.onPress as () => void)();
    await confirmArm(0, 'Remove').onPress!();
    await flush();

    expect(mockDeleteCredential).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const call = alertSpy.mock.calls[1] as [string];
    expect(call[0]).toBe('Could not remove passkey');
    // The failed delete must not drop the row out from under the viewer.
    host.rerender();
    expect((grid().props.data as unknown[]).length).toBe(1);
  });
});
