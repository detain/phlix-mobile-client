/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/__tests__/ProfileSelectScreen.boot.test.tsx
//
// S-mui-015 (finding mobile-ui-017): the profile screen had NO behavioral
// test, and it is the screen whose writes decide WHICH profile the session is
// scoped to (S-mobile-once-09: selecting calls POST /profiles/{id}/switch and
// the returned profile-token pair is vaulted before the pick flips). The seat's
// priority leg — WRONG-PROFILE PERSISTENCE — is pinned here: the PIN sheet
// verifies and switches the profile that was TAPPED, never one left over from
// an earlier open, and a refused switch persists nothing.
//
// Venue: the ONE shared controlled hook host (S-mui-012). No navigation on this
// screen, so no spy leg; the destructive arms follow the S-mui-001 law —
// confirm asserts toHaveBeenCalledTimes(1) WITH the id, cancel asserts ZERO.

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
    useMemo: (fn: () => unknown, deps?: unknown[]) =>
      mockHost.current!.useMemo(fn, deps),
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) =>
      mockHost.current!.useEffect(fn, deps),
  };
});

// ── store doubles ──────────────────────────────────────────────────────────
import type { Profile } from '../../types/profile';

interface MockProfileState {
  profiles: Profile[];
  activeProfile: Profile | null;
  isLoading: boolean;
  error: string | null;
  loadProfiles: jest.Mock;
  createProfile: jest.Mock;
  updateProfile: jest.Mock;
  deleteProfile: jest.Mock;
  selectProfile: jest.Mock;
  verifyPin: jest.Mock;
}

const mockStore: { current: MockProfileState } = { current: null as never };

jest.mock('../../stores/useProfileStore', () => ({
  // The screen reads the rejection reason through getState().error
  // (handlePinSubmit), so the double carries both door shapes.
  useProfileStore: Object.assign(
    (selector: (s: MockProfileState) => unknown) => selector(mockStore.current),
    { getState: () => mockStore.current },
  ),
}));

const mockAuthState: { current: { user: { id: string } | null } } = {
  current: { user: { id: 'u-owner' } },
};
jest.mock('../../stores/useAuthStore', () => ({
  useAuthStore: (selector: (s: { user: unknown }) => unknown) =>
    selector(mockAuthState.current),
}));

// The live palette is a settings-store read (theme/useTheme.ts:71) — a real
// zustand hook cannot run inside the HookHost, so the palette enters as a
// plain object (the rootNavigatorSecurity / SettingsScreen.theme precedent).
jest.mock('../../theme/useTheme', () => ({
  useThemePalette: () => ({
    textPrimary: '#fff',
    textSecondary: '#888',
    sheetBackground: '#1a1a2e',
    cardSurface: '#2d2d44',
    accentText: '#f0a500',
    dangerText: '#ef4444',
    link: '#0066cc',
    textOnAccent: '#fff',
  }),
}));

jest.mock('../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

jest.mock('../../components/layout', () => ({
  SafeContainer: () => null,
  STACK_EDGES: ['top'],
}));
jest.mock('../../components/ui/ModalSheet', () => ({
  __esModule: true,
  default: ({ children }: { children: unknown }) => children,
}));
// The sheet is pinned by its own suite (ui/__tests__/ProfilePinSheet.test.tsx);
// here it enters as a leaf element carrying its live props, so the screen's
// onSubmit leg — the wrong-profile persistence law — is what runs. (A function
// double would render null and vanish from the host tree, props unreachable.)
jest.mock('../../components/ui/ProfilePinSheet', () => ({
  __esModule: true,
  default: () => 'ProfilePinSheet',
}));
jest.mock('../../components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => null,
}));
jest.mock('../../components/ui/ErrorView', () => ({ ErrorView: () => null }));
jest.mock('../../components/ui/EmptyState', () => ({ EmptyState: () => null }));

import { Alert, FlatList, Modal, TouchableOpacity, TextInput } from 'react-native';
import ProfileSelectScreen from '../ProfileSelectScreen';

const SpinnerStub = (
  jest.requireMock('../../components/ui/LoadingSpinner') as {
    LoadingSpinner: unknown;
  }
).LoadingSpinner;
const ErrorViewStub = (
  jest.requireMock('../../components/ui/ErrorView') as { ErrorView: unknown }
).ErrorView;
const PinSheetStub = (
  jest.requireMock('../../components/ui/ProfilePinSheet') as { default: unknown }
).default;

// ── tree helpers (shared idiom: watchHistoryFailures.test.tsx) ─────────────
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

const pressCancelArm = async (index: number): Promise<void> => {
  const found = dialog(index).buttons.filter((b) => b.style === 'cancel');
  expect(found).toHaveLength(1);
  if (typeof found[0].onPress === 'function') await found[0].onPress!();
  await flush();
};

const PROFILE = (id: string, name: string, over: Partial<Profile> = {}): Profile => ({
  id,
  user_id: 'u-owner',
  name,
  avatar_url: null,
  is_active: false,
  is_admin: false,
  created_at: null,
  updated_at: null,
  ...over,
});

const KIDS = PROFILE('p-kids', 'Kids');
const TEENS = PROFILE('p-teen', 'Teens');
const ADULTS = PROFILE('p-adult', 'Adults', {
  settings: { pin_required_for_admin: true, content_rating: 'R' },
});
const KIDSPIN = PROFILE('p-kidspin', 'Sandbox', {
  settings: { pin_required_for_admin: true, content_rating: 'G' },
});

let host: HookHost;
let alertSpy: jest.SpyInstance;

async function mount() {
  host = new HookHost();
  host.render(() => (ProfileSelectScreen as unknown as () => unknown)());
  await flush();
  return host.rerender();
}

const grid = (): El => {
  const hits = findEls(host.tree, (el) => el.type === FlatList);
  expect(hits).toHaveLength(1);
  return hits[0];
};

const profileCard = (profile: Profile): El =>
  (grid().props.renderItem as (o: { item: Profile }) => El)({ item: profile });

/** The card's main press target (the one carrying the accessibility state). */
const mainTarget = (card: El): El => {
  const hits = findEls(
    card,
    (el) => el.type === TouchableOpacity && el.props.accessibilityRole === 'button',
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

const actionButton = (card: El, label: string): El => {
  const hits = findEls(
    card,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The ProfilePinSheet element the screen rendered (props are live). */
const pinSheet = (): El => {
  const hits = findEls(host.tree, (el) => el.type === PinSheetStub);
  expect(hits).toHaveLength(1);
  return hits[0];
};

const submitPin = async (pin: string): Promise<string | null> =>
  await (pinSheet().props.onSubmit as (p: string) => Promise<string | null>)(pin);

/** The editor Modal's name field, driven through its real onChangeText. */
const typeProfileName = (name: string): void => {
  const inputs = findEls(host.tree, (el) => el.type === TextInput);
  expect(inputs).toHaveLength(1);
  (inputs[0].props.onChangeText as (t: string) => void)(name);
  host.rerender();
};

const pressModalButton = (label: string): void => {
  const hits = findEls(
    host.tree,
    (el) =>
      el.type === TouchableOpacity &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  (hits[0].props.onPress as () => void)();
};

/** True while the editor modal is mounted with visible:true. */
const editorOpen = (): boolean => {
  const modals = findEls(host.tree, (el) => el.type === Modal);
  expect(modals).toHaveLength(1);
  return modals[0].props.visible === true;
};

beforeEach(() => {
  mockStore.current = {
    profiles: [KIDS, ADULTS],
    activeProfile: KIDS,
    isLoading: false,
    error: null,
    loadProfiles: jest.fn(async () => undefined),
    createProfile: jest.fn(async () => undefined),
    updateProfile: jest.fn(async () => undefined),
    deleteProfile: jest.fn(async () => undefined),
    selectProfile: jest.fn(async () => undefined),
    verifyPin: jest.fn(async () => true),
  };
  mockAuthState.current = { user: { id: 'u-owner' } };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
  (console.error as jest.Mock).mockRestore();
  host?.unmount();
});

describe('S-mui-015 — ProfileSelectScreen boot lifecycle (mobile-ui-017)', () => {
  it('cold load: skeleton while profiles load, then content — and the boot load drains once', async () => {
    mockStore.current.isLoading = true;
    mockStore.current.profiles = [];
    await mount();

    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(1);
    expect(mockStore.current.loadProfiles).toHaveBeenCalledTimes(1);

    mockStore.current.isLoading = false;
    mockStore.current.profiles = [KIDS, TEENS];
    host.rerender();
    expect(findEls(host.tree, (el) => el.type === SpinnerStub)).toHaveLength(0);
    expect((grid().props.data as unknown[]).length).toBe(2);

    host.rerender();
    expect(mockStore.current.loadProfiles).toHaveBeenCalledTimes(1);
  });

  it('a signed-out visitor triggers NO load (the refresh guard, not a 401 storm)', async () => {
    mockAuthState.current = { user: null };
    await mount();
    expect(mockStore.current.loadProfiles).toHaveBeenCalledTimes(0);
  });

  it('a failed load lands on ErrorView whose retry re-runs loadProfiles', async () => {
    mockStore.current.profiles = [];
    mockStore.current.error = 'Profiles are unreachable.';
    await mount();

    const views = findEls(host.tree, (el) => el.type === ErrorViewStub);
    expect(views).toHaveLength(1);
    expect(views[0].props.message).toBe('Profiles are unreachable.');
    (views[0].props.onRetry as () => void)();
    expect(mockStore.current.loadProfiles).toHaveBeenCalledTimes(2);
  });

  it('an account with no profiles shows the honest empty state', async () => {
    mockStore.current.profiles = [];
    await mount();
    // ListEmptyComponent is a FlatList PROP — no renderer exists to mount it,
    // so the pin reads the element the screen handed in.
    const empty = grid().props.ListEmptyComponent as El;
    expect(empty.props.title).toBe('No profiles yet');
  });

  it('S-mui-044: the active row announces its state in the spoken label + accessibilityState', async () => {
    mockStore.current.profiles = [KIDS, TEENS];
    mockStore.current.activeProfile = TEENS;
    await mount();

    const active = mainTarget(profileCard(TEENS));
    expect(active.props.accessibilityState).toEqual({ selected: true });
    expect(active.props.accessibilityLabel).toContain('Active');

    const inactive = mainTarget(profileCard(KIDS));
    expect(inactive.props.accessibilityState).toEqual({ selected: false });
    expect(inactive.props.accessibilityLabel).not.toContain('Active');
  });

  it('the 5-profile ceiling hides the add button instead of a dead form', async () => {
    mockStore.current.profiles = [KIDS, TEENS, ADULTS, KIDSPIN, PROFILE('p5', 'Five')];
    await mount();
    const addButton = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        collectPieces(el.props.children).join('') === '+ Add Profile',
    );
    expect(addButton).toHaveLength(0);
  });
});

describe('S-mui-015 — ProfileSelect wrong-profile persistence (priority leg)', () => {
  it('a PIN-free tap switches THAT profile, exactly once, with the row object', async () => {
    mockStore.current.profiles = [KIDS, TEENS, ADULTS];
    await mount();

    (mainTarget(profileCard(TEENS)).props.onPress as () => void)();
    await flush();

    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.selectProfile).toHaveBeenCalledWith(TEENS);
    // The switch is the persistence door: it carried Teens, not the previously
    // active row (mockStore.activeProfile is Kids).
    expect(mockStore.current.selectProfile).not.toHaveBeenCalledWith(KIDS);
    expect(mockStore.current.verifyPin).toHaveBeenCalledTimes(0);
  });

  it('a PIN-protected tap opens the sheet and switches NOTHING', async () => {
    await mount();

    (mainTarget(profileCard(ADULTS)).props.onPress as () => void)();
    host.rerender();

    expect(pinSheet().props.visible).toBe(true);
    expect(pinSheet().props.profileName).toBe('Adults');
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(0);
    expect(mockStore.current.verifyPin).toHaveBeenCalledTimes(0);
  });

  it('a refused PIN verifies the TAPPED profile and switches nothing', async () => {
    mockStore.current.verifyPin = jest.fn(async () => false);
    mockStore.current.error = 'Wrong PIN.';
    await mount();

    (mainTarget(profileCard(ADULTS)).props.onPress as () => void)();
    host.rerender();
    const message = await submitPin('0000');

    expect(mockStore.current.verifyPin).toHaveBeenCalledTimes(1);
    expect(mockStore.current.verifyPin).toHaveBeenCalledWith('p-adult', '0000');
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(0);
    // The reason is the store's mirrored server sentence, not a generic one.
    expect(message).toBe('Wrong PIN.');
    expect(pinSheet().props.visible).toBe(true); // stays open for a retry
  });

  it('WRONG-PROFILE PERSISTENCE: after a refused unlock, re-tapping a different profile verifies the NEW one', async () => {
    mockStore.current.profiles = [KIDS, TEENS, ADULTS, KIDSPIN];
    mockStore.current.verifyPin = jest.fn(async () => false);
    await mount();

    // Open the sheet for Adults, fail the PIN, leave it open.
    (mainTarget(profileCard(ADULTS)).props.onPress as () => void)();
    host.rerender();
    await submitPin('1111');
    expect(mockStore.current.verifyPin).toHaveBeenLastCalledWith('p-adult', '1111');

    // Cancel clears the tracked profile …
    (pinSheet().props.onCancel as () => void)();
    host.rerender();
    expect(pinSheet().props.visible).toBe(false);
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(0);

    // … and the next unlock is the OTHER profile: the id carried down is the
    // newly tapped one, never the stale one.
    mockStore.current.verifyPin = jest.fn(async () => true);
    (mainTarget(profileCard(KIDSPIN)).props.onPress as () => void)();
    host.rerender();
    expect(pinSheet().props.profileName).toBe('Sandbox');
    const message = await submitPin('4321');

    expect(mockStore.current.verifyPin).toHaveBeenCalledTimes(1);
    expect(mockStore.current.verifyPin).toHaveBeenCalledWith('p-kidspin', '4321');
    expect(mockStore.current.verifyPin).not.toHaveBeenCalledWith('p-adult', '4321');
    expect(message).toBeNull();

    // The switch that DID persist is the newly unlocked profile, once.
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.selectProfile).toHaveBeenCalledWith(KIDSPIN);
    host.rerender();
    expect(pinSheet().props.visible).toBe(false);
  });

  it('a verified PIN whose SWITCH fails reports it and persists nothing', async () => {
    mockStore.current.selectProfile = jest.fn(async () => {
      throw new Error('mint refused');
    });
    await mount();

    (mainTarget(profileCard(ADULTS)).props.onPress as () => void)();
    host.rerender();
    const message = await submitPin('9876');

    expect(mockStore.current.verifyPin).toHaveBeenCalledWith('p-adult', '9876');
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.selectProfile).toHaveBeenCalledWith(ADULTS);
    // The sheet stays open with the honest mixed message — the PIN worked, the
    // switch did not, so nothing may read as selected.
    expect(message).toBe('The PIN verified, but switching failed.');
    expect(pinSheet().props.visible).toBe(true);
  });

  it('a failed PIN-free switch raises the exact "Switch failed" copy', async () => {
    mockStore.current.selectProfile = jest.fn(async () => {
      throw new Error('vault write failed');
    });
    await mount();

    (mainTarget(profileCard(KIDS)).props.onPress as () => void)();
    await flush();

    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Switch failed');
    expect(call[1]).toBe('Could not switch profile.');
  });

  it('submitting with no profile tracked is refused before any server call', async () => {
    await mount();
    // The sheet is mounted with visible:false at boot; calling its submit leg
    // with nothing tracked must not verify or switch anything.
    const message = await submitPin('1234');

    expect(mockStore.current.verifyPin).toHaveBeenCalledTimes(0);
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(0);
    expect(message).toBe('That profile is no longer selected. Try again.');
  });
});

describe('S-mui-015 — ProfileSelect delete + editor arms', () => {
  it('Delete: the tap opens the dialog and writes NOTHING', async () => {
    await mount();
    (actionButton(profileCard(TEENS), 'Delete').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Delete profile');
    expect(call[1]).toContain('Teens');
    expect(mockStore.current.deleteProfile).toHaveBeenCalledTimes(0);
  });

  it('Delete confirm calls deleteProfile EXACTLY ONCE with the id', async () => {
    mockStore.current.profiles = [KIDS, TEENS, ADULTS];
    await mount();
    (actionButton(profileCard(TEENS), 'Delete').props.onPress as () => void)();

    const arm = confirmArm(0, 'Delete');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockStore.current.deleteProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.deleteProfile).toHaveBeenCalledWith('p-teen');
    expect(mockStore.current.selectProfile).toHaveBeenCalledTimes(0);
  });

  it('Delete cancel calls deleteProfile ZERO times', async () => {
    await mount();
    (actionButton(profileCard(ADULTS), 'Delete').props.onPress as () => void)();
    await pressCancelArm(0);

    expect(mockStore.current.deleteProfile).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected delete raises the exact "Delete failed" copy', async () => {
    mockStore.current.deleteProfile = jest.fn(async () => {
      throw new Error('in use');
    });
    await mount();
    (actionButton(profileCard(KIDS), 'Delete').props.onPress as () => void)();
    await confirmArm(0, 'Delete').onPress!();
    await flush();

    expect(mockStore.current.deleteProfile).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    const call = alertSpy.mock.calls[1] as [string, string];
    expect(call[0]).toBe('Delete failed');
    expect(call[1]).toBe('Could not delete profile.');
  });

  it('Create: the row tap opens the form and writes nothing; Save writes once with the trimmed name', async () => {
    mockStore.current.profiles = [KIDS];
    await mount();

    pressModalButton('+ Add Profile');
    host.rerender();
    expect(editorOpen()).toBe(true);
    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(0);

    typeProfileName('  Newbie  ');
    pressModalButton('Save');
    await flush();

    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.createProfile).toHaveBeenCalledWith({
      name: 'Newbie',
      content_rating: 'UNRATED',
    });
    expect(mockStore.current.updateProfile).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(0);
  });

  it('Create: a blank name is refused BEFORE createProfile', async () => {
    await mount();
    pressModalButton('+ Add Profile');
    host.rerender();
    typeProfileName('   ');
    pressModalButton('Save');
    await flush();

    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Invalid name');
    expect(call[1]).toBe('Name must be 1–50 characters.');
  });

  it('Create: Cancel calls createProfile ZERO times', async () => {
    await mount();
    pressModalButton('+ Add Profile');
    host.rerender();
    typeProfileName('Ghost');
    pressModalButton('Cancel');
    await flush();
    host.rerender();

    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(0);
    expect(editorOpen()).toBe(false);
  });

  it('Edit: the row tap writes nothing; Save updates THAT row id with the seeded fields', async () => {
    mockStore.current.profiles = [KIDS, TEENS, ADULTS];
    await mount();

    (actionButton(profileCard(ADULTS), 'Edit').props.onPress as () => void)();
    host.rerender();

    expect(mockStore.current.updateProfile).toHaveBeenCalledTimes(0);
    // The form seeded from the row: name + the row's own rating chip selected.
    const input = findEls(host.tree, (el) => el.type === TextInput)[0];
    expect(input.props.value).toBe('Adults');
    const ratingChips = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity && el.props.accessibilityRole === 'button',
    );
    const selected = ratingChips.filter(
      (el) => (el.props.accessibilityState as { selected?: boolean })?.selected,
    );
    expect(selected).toHaveLength(1);
    expect(collectPieces(selected[0].props.children).join('')).toBe('R');

    typeProfileName('Adults Only');
    pressModalButton('Save');
    await flush();

    expect(mockStore.current.updateProfile).toHaveBeenCalledTimes(1);
    expect(mockStore.current.updateProfile).toHaveBeenCalledWith('p-adult', {
      name: 'Adults Only',
      content_rating: 'R',
    });
    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(0);
  });

  it('a rejected save raises the exact "Save failed" copy', async () => {
    mockStore.current.createProfile = jest.fn(async () => {
      throw new Error('limit reached');
    });
    await mount();
    pressModalButton('+ Add Profile');
    host.rerender();
    typeProfileName('Sixth');
    pressModalButton('Save');
    await flush();

    expect(mockStore.current.createProfile).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const call = alertSpy.mock.calls[0] as [string, string];
    expect(call[0]).toBe('Save failed');
    expect(call[1]).toBe('Could not save profile.');
  });
});
