/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/screens/admin/__tests__/AdminPluginsScreen.behavior.test.tsx
//
// S-mui-001 (finding mobile-ui-001): installing, enabling and uninstalling
// plugins mutates SERVER state, and nothing pinned the consequences of the
// confirm arms. These are CONSEQUENCE pins: the tap alone writes nothing; the
// confirm arm calls the store method EXACTLY ONCE with the right argument
// (toHaveBeenCalledTimes(1) + toHaveBeenCalledWith — never the
// double-call-blind toHaveBeenCalled()); the cancel arm calls it ZERO times.
// The seat's named acceptance — a failed install raising the 'Install failed'
// alert — is pinned with the EXACT title/body bytes, not a substring.
//
// Venue: the ONE shared controlled hook host
// (src/__tests__/harness/hookHost.ts, S-mui-012) — no local host class. The
// screen's hooks are useState/useCallback/useEffect; the host's DEFAULT
// (canonical) semantics apply, no boot options needed.

import { HookHost, mockHost } from '../../../__tests__/harness/hookHost';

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

// ── store doubles ──────────────────────────────────────────────────────────
import type {
  CatalogResponse,
  Plugin,
  PluginDetail,
} from '../../../types/admin';

interface MockAdminState {
  plugins: Plugin[];
  pluginsLoading: boolean;
  pluginsError: string | null;
  loadPlugins: jest.Mock;
  getPlugin: jest.Mock;
  installPlugin: jest.Mock;
  updatePluginSettings: jest.Mock;
  enablePlugin: jest.Mock;
  disablePlugin: jest.Mock;
  uninstallPlugin: jest.Mock;
  catalog: CatalogResponse | null;
  catalogLoading: boolean;
  catalogError: string | null;
  loadCatalog: jest.Mock;
  addCatalogSource: jest.Mock;
  removeCatalogSource: jest.Mock;
}

const mockAdminState: MockAdminState = {
  plugins: [],
  pluginsLoading: false,
  pluginsError: null,
  loadPlugins: jest.fn(async () => undefined),
  getPlugin: jest.fn(),
  installPlugin: jest.fn(),
  updatePluginSettings: jest.fn(),
  enablePlugin: jest.fn(async () => undefined),
  disablePlugin: jest.fn(async () => undefined),
  uninstallPlugin: jest.fn(async () => undefined),
  catalog: null,
  catalogLoading: false,
  catalogError: null,
  loadCatalog: jest.fn(async () => undefined),
  addCatalogSource: jest.fn(),
  removeCatalogSource: jest.fn(async () => undefined),
};

jest.mock('../../../stores/useAdminStore', () => ({
  useAdminStore: (sel: (s: unknown) => unknown) => sel(mockAdminState),
}));

const mockAuthState = {
  user: { id: 'admin-1', username: 'admin', is_admin: true },
};
jest.mock('../../../stores/useAuthStore', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(mockAuthState),
}));

// The REST error door is pinned in src/api/__tests__/client.test.ts; here its
// catalog collapses to the caller's fallback so the failure-body assertions
// read the screen's own sentence.
jest.mock('../../../api/client', () => ({
  apiErrorMessage: (_err: unknown, fallback: string) => fallback,
}));

import { Alert, FlatList, Switch, Text, TextInput, TouchableOpacity } from 'react-native';
import AdminPluginsScreen from '../AdminPluginsScreen';

// ── tree helpers ───────────────────────────────────────────────────────────
type El = { type: unknown; props: Record<string, unknown> };
type AlertBtn = { text: string; style?: string; onPress?: () => unknown };

const isEl = (n: unknown): n is El =>
  typeof n === 'object' && n !== null && 'props' in (n as El);

const findEls = (
  node: unknown,
  pred: (el: El) => boolean,
  acc: El[] = [],
): El[] => {
  if (Array.isArray(node)) {
    for (const child of node) findEls(child, pred, acc);
    return acc;
  }
  if (isEl(node)) {
    if (pred(node)) acc.push(node);
    findEls(node.props.children, pred, acc);
  }
  return acc;
};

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
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

let host: HookHost;

const mount = (): void => {
  host = new HookHost();
  host.render(() => (AdminPluginsScreen as unknown as () => unknown)());
  host.rerender();
};

/** The installed-plugins FlatList's real card for `item`. */
const pluginCard = (item: Plugin): El => {
  const lists = findEls(host.tree, (el) => el.type === FlatList);
  expect(lists).toHaveLength(1);
  return (lists[0].props.renderItem as (o: { item: Plugin }) => El)({ item });
};

/** The single descendant whose visible text is exactly `label`. */
const byLabel = (root: unknown, label: string): El => {
  const hits = findEls(
    root,
    (el) =>
      el.type === TouchableOpacity &&
      typeof el.props.onPress === 'function' &&
      collectPieces(el.props.children).join('') === label,
  );
  expect(hits).toHaveLength(1);
  return hits[0];
};

/** The install-from-URL header box of the INSTALLED tab. */
const installBox = (): El => {
  const lists = findEls(host.tree, (el) => el.type === FlatList);
  expect(lists).toHaveLength(1);
  return lists[0].props.ListHeaderComponent as El;
};

/** Type into the install-from-URL field and settle the re-render. */
const typeInstallUrl = (url: string): void => {
  const inputs = findEls(installBox(), (el) => el.type === TextInput);
  expect(inputs).toHaveLength(1);
  (inputs[0].props.onChangeText as (t: string) => void)(url);
  host.rerender();
};

const alertAt = (index: number): { title: string; message: string } => {
  const call = alertSpy.mock.calls[index] as [string, string];
  return { title: call[0], message: call[1] };
};

const dialog = (index: number): { title: string; message: string; buttons: AlertBtn[] } => {
  const call = alertSpy.mock.calls[index] as [string, string, AlertBtn[]];
  expect(Array.isArray(call[2])).toBe(true);
  return { title: call[0], message: call[1], buttons: call[2] };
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
  expect(found[0].text).toBe('Cancel');
  if (typeof found[0].onPress === 'function') {
    await found[0].onPress!();
  }
  await flush();
};

const SWITCHED: Plugin = {
  id: 'p1',
  name: 'anilist',
  version: '1.2.0',
  type: 'metadata',
  enabled: true,
  signed: true,
};

const CATALOG: CatalogResponse = {
  default_source: 'https://catalog.example/default.json',
  sources: [
    'https://catalog.example/default.json',
    'https://catalog.example/extra.json',
  ],
  catalogs: [
    {
      source: 'https://catalog.example/default.json',
      name: 'Official',
      plugins: [
        { name: 'anilist', version: '1.2.0', installed: true, enabled: true },
        { name: 'lastfm', version: '0.9.1', installed: false, enabled: false },
      ],
    },
  ],
  errors: [],
};

const switchToCatalog = (): void => {
  (byLabel(host.tree, 'Catalog').props.onPress as () => void)();
  host.rerender();
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  Object.assign(mockAdminState, {
    plugins: [SWITCHED],
    pluginsLoading: false,
    pluginsError: null,
    loadPlugins: jest.fn(async () => undefined),
    getPlugin: jest.fn(),
    installPlugin: jest.fn(async (_url: string): Promise<PluginDetail> => ({
      name: 'from-url',
      version: '0.0.1',
      type: 'metadata',
      enabled: false,
    })),
    updatePluginSettings: jest.fn(),
    enablePlugin: jest.fn(async () => undefined),
    disablePlugin: jest.fn(async () => undefined),
    uninstallPlugin: jest.fn(async () => undefined),
    catalog: CATALOG,
    catalogLoading: false,
    catalogError: null,
    loadCatalog: jest.fn(async () => undefined),
    addCatalogSource: jest.fn(),
    removeCatalogSource: jest.fn(async () => undefined),
  });
  mockAuthState.user = { id: 'admin-1', username: 'admin', is_admin: true };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  host?.unmount();
  alertSpy.mockRestore();
});

describe('AdminPluginsScreen — destructive arms (S-mui-001 / mobile-ui-001)', () => {
  it('install failure raises the EXACT "Install failed" alert copy', async () => {
    mockAdminState.installPlugin = jest.fn(async (_url: string) => {
      throw new Error('checksum mismatch');
    });
    mount();

    typeInstallUrl('  https://plugins.example/anilist.zip  ');
    (byLabel(installBox(), 'Install').props.onPress as () => void)();
    await flush();

    // The write attempted EXACTLY ONCE, with the TRIMMED url.
    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.installPlugin).toHaveBeenCalledWith(
      'https://plugins.example/anilist.zip',
    );
    // The surfacing: exact title + exact body bytes, not a substring.
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const failed = alertAt(0);
    expect(failed.title).toBe('Install failed');
    expect(failed.message).toBe('Could not install plugin.');
    // And the failure path never also claims success.
    expect(
      alertSpy.mock.calls.map((c) => String(c[0])),
    ).not.toContain('Installed');
  });

  it('install success raises "Installed" once and writes the trimmed URL once', async () => {
    mount();

    typeInstallUrl('https://plugins.example/anilist.zip');
    (byLabel(installBox(), 'Install').props.onPress as () => void)();
    await flush();

    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.installPlugin).toHaveBeenCalledWith(
      'https://plugins.example/anilist.zip',
    );
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Installed');
    expect(alertAt(0).message).toBe('Plugin installed.');
  });

  it('an invalid install URL is refused BEFORE any write (installPlugin zero)', async () => {
    mount();

    typeInstallUrl('http://insecure.example/plugin.zip');
    (byLabel(installBox(), 'Install').props.onPress as () => void)();

    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Invalid URL');
    expect(alertAt(0).message).toBe('URL must start with https:// or file://.');
  });

  it('an empty install URL is refused BEFORE any write', async () => {
    mount();

    (byLabel(installBox(), 'Install').props.onPress as () => void)();

    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Invalid URL');
    expect(alertAt(0).message).toBe('A URL is required.');
  });

  it('Uninstall: the row tap opens the dialog and writes NOTHING', () => {
    mount();
    const card = pluginCard(SWITCHED);

    (byLabel(card, 'Uninstall').props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const opened = dialog(0);
    expect(opened.title).toBe('Uninstall plugin');
    expect(opened.message).toBe('Remove "anilist"? This cannot be undone.');
    expect(mockAdminState.uninstallPlugin).toHaveBeenCalledTimes(0);
  });

  it('Uninstall confirm calls uninstallPlugin EXACTLY ONCE with the plugin name', async () => {
    mount();
    const card = pluginCard(SWITCHED);
    (byLabel(card, 'Uninstall').props.onPress as () => void)();

    const arm = confirmArm(0, 'Uninstall');
    expect(arm.style).toBe('destructive');
    await arm.onPress!();
    await flush();

    expect(mockAdminState.uninstallPlugin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.uninstallPlugin).toHaveBeenCalledWith('anilist');
    // Success is silent — the only alert is the confirm dialog.
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Uninstall cancel calls uninstallPlugin ZERO times', async () => {
    mount();
    const card = pluginCard(SWITCHED);
    (byLabel(card, 'Uninstall').props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.uninstallPlugin).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a rejected uninstall raises the exact "Uninstall failed" copy', async () => {
    mockAdminState.uninstallPlugin = jest.fn(async (_name: string) => {
      throw new Error('dependency holds it');
    });
    mount();
    const card = pluginCard(SWITCHED);
    (byLabel(card, 'Uninstall').props.onPress as () => void)();
    await confirmArm(0, 'Uninstall').onPress!();
    await flush();

    expect(mockAdminState.uninstallPlugin).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('Uninstall failed');
    expect(alertAt(1).message).toBe('Could not uninstall plugin.');
  });

  it('the row switch writes the NEW state exactly once (off → disablePlugin)', async () => {
    mount();
    const card = pluginCard(SWITCHED);
    const switches = findEls(card, (el) => el.type === Switch);
    expect(switches).toHaveLength(1);
    expect(switches[0].props.value).toBe(true);

    (switches[0].props.onValueChange as (next: boolean) => void)(false);
    await flush();

    expect(mockAdminState.disablePlugin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.disablePlugin).toHaveBeenCalledWith('anilist');
    expect(mockAdminState.enablePlugin).toHaveBeenCalledTimes(0);
  });

  it('the row switch writes the NEW state exactly once (on → enablePlugin)', async () => {
    const OFF: Plugin = { ...SWITCHED, enabled: false };
    mockAdminState.plugins = [OFF];
    mount();
    const card = pluginCard(OFF);
    const switches = findEls(card, (el) => el.type === Switch);
    expect(switches).toHaveLength(1);
    expect(switches[0].props.value).toBe(false);

    (switches[0].props.onValueChange as (next: boolean) => void)(true);
    await flush();

    expect(mockAdminState.enablePlugin).toHaveBeenCalledTimes(1);
    expect(mockAdminState.enablePlugin).toHaveBeenCalledWith('anilist');
    expect(mockAdminState.disablePlugin).toHaveBeenCalledTimes(0);
  });

  it('a rejected toggle raises the exact "Update failed" copy', async () => {
    mockAdminState.disablePlugin = jest.fn(async (_name: string) => {
      throw new Error('plugin busy');
    });
    mount();
    const card = pluginCard(SWITCHED);
    const sw = findEls(card, (el) => el.type === Switch)[0];

    (sw.props.onValueChange as (next: boolean) => void)(false);
    await flush();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertAt(0).title).toBe('Update failed');
    expect(alertAt(0).message).toBe('Could not update plugin.');
  });

  it('catalog Install confirm performs NO write and routes to the URL field', async () => {
    mount();
    switchToCatalog();

    // The uninstalled catalog row's Install button.
    const cpInstall = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        el.props.accessibilityLabel === 'Install plugin lastfm',
    );
    expect(cpInstall).toHaveLength(1);
    (cpInstall[0].props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(dialog(0).title).toBe('Install plugin');
    expect(dialog(0).message).toBe('Install "lastfm" v0.9.1?');
    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);

    await confirmArm(0, 'Install').onPress!();
    await flush();

    // Confirming the catalog entry is INFORMATIONAL only — the install route
    // takes a URL, so no store write may fire from a name-only entry.
    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertAt(1).title).toBe('Install from URL');
    expect(alertAt(1).message).toBe(
      'Catalog plugins are installed via their source URL. Copy the plugin URL into the "Install from URL" field on the Installed tab.',
    );
  });

  it('catalog Install CANCEL writes nothing and raises nothing further', async () => {
    mount();
    switchToCatalog();
    const cpInstall = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        el.props.accessibilityLabel === 'Install plugin lastfm',
    )[0];
    (cpInstall.props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Remove source: confirm calls removeCatalogSource EXACTLY ONCE with the URL; cancel ZERO', async () => {
    mount();
    switchToCatalog();

    const removeBtn = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        el.props.accessibilityLabel ===
          'Remove catalog source https://catalog.example/extra.json',
    );
    expect(removeBtn).toHaveLength(1);
    (removeBtn[0].props.onPress as () => void)();

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(dialog(0).title).toBe('Remove source');
    expect(dialog(0).message).toBe(
      'Remove catalog source "https://catalog.example/extra.json"?',
    );
    expect(mockAdminState.removeCatalogSource).toHaveBeenCalledTimes(0);

    await confirmArm(0, 'Remove').onPress!();
    await flush();

    expect(mockAdminState.removeCatalogSource).toHaveBeenCalledTimes(1);
    expect(mockAdminState.removeCatalogSource).toHaveBeenCalledWith(
      'https://catalog.example/extra.json',
    );
  });

  it('Remove source cancel calls removeCatalogSource ZERO times', async () => {
    mount();
    switchToCatalog();
    const removeBtn = findEls(
      host.tree,
      (el) =>
        el.type === TouchableOpacity &&
        el.props.accessibilityLabel ===
          'Remove catalog source https://catalog.example/extra.json',
    )[0];
    (removeBtn.props.onPress as () => void)();

    await pressCancelArm(0);

    expect(mockAdminState.removeCatalogSource).toHaveBeenCalledTimes(0);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('a non-admin never reaches the install surface at all', () => {
    mockAuthState.user = { id: 'u2', username: 'viewer', is_admin: false };
    mount();

    expect(findEls(host.tree, (el) => el.type === FlatList)).toHaveLength(0);
    expect(findEls(host.tree, (el) => el.type === TextInput)).toHaveLength(0);
    expect(mockAdminState.installPlugin).toHaveBeenCalledTimes(0);
  });
});
