/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/__tests__/components/ServerSwitcher.test.tsx
//
// S-ui-13 (findings phlix-mobile-ui-014 + phlix-mobile-ui-015, review
// mobile__ui): two tap-behavior defects in the server switcher —
//   014: taps landing on the card's own padding bubbled through to the
//        overlay backdrop and dismissed the modal. Cure: the card View
//        claims the responder (onStartShouldSetResponder, the
//        SettingsScreen/ParentalControlsScreen sheet idiom).
//   015: a single tap on an OFFLINE server row switched to it with no
//        confirmation. Cure: an Alert gate; the switch only happens
//        through the destructive 'Switch anyway' arm.
// Driven renderer-free per the CloseGlyph/SyncPlayOverlay doctrine: the
// component function is called directly against a fake selector store and
// the handlers are invoked straight off the returned element tree (the
// fireEvent equivalent in a renderer repo).

import type { ReactElement } from 'react';
import { Alert } from 'react-native';

// ── hub-store fake: useHubStore(sel) === sel(state) ────────────────────────
type ServerRow = {
  serverId: string;
  serverName: string;
  status: 'online' | 'offline';
  hostname: string;
};

const servers: ServerRow[] = [
  {
    serverId: 'srv-online',
    serverName: 'Living Room',
    status: 'online',
    hostname: '192.168.1.10',
  },
  {
    serverId: 'srv-offline',
    serverName: 'Cave Server',
    status: 'offline',
    hostname: '192.168.1.99',
  },
];

const setActiveServer = jest.fn();
const setConnectionMode = jest.fn();

// Lazy: jest.mock hoists the factory to module top, where a `const`-defined
// fakeState is still in its TDZ. The factory body runs on every selector call,
// at which point servers/setActiveServer/setConnectionMode are initialized.
jest.mock('../../store/hubStore', () => ({
  useHubStore: (selector: (state: unknown) => unknown) =>
    selector((globalThis as any).__mockHubState),
}));
(globalThis as any).__mockHubState = {
  servers,
  activeServerId: 'srv-online',
  setActiveServer,
  connectionMode: 'direct' as const,
  setConnectionMode,
};

// useShallow is itself a hook (useRef under the hood) — renderer-free, the
// memo wrapper degenerates to the identity on the selector: the fake store
// applies it to fakeState directly.
jest.mock('zustand/react/shallow', () => ({
  useShallow: (selector: (state: unknown) => unknown) => selector,
}));

// Import AFTER the store mock is registered (jest hoists the mock call).
import ServerSwitcher from '../../components/ServerSwitcher';

type Props = React.ComponentProps<typeof ServerSwitcher>;
type AnyProps = Record<string, unknown>;

const openSwitcher = (onClose: () => void): ReactElement =>
  ServerSwitcher({ visible: true, onClose } as Props) as ReactElement;

// ── structural readers (no renderer: walk the single-child spine) ─────────
// Tree: Modal > overlay TouchableOpacity > card View > [header, modeToggle,
// FlatList]. Every leg below is asserted on shape, not on StyleSheet
// identity (the create()d objects carry no names).

const overlayOf = (modal: ReactElement): ReactElement => {
  const overlay = (modal.props as AnyProps).children as ReactElement;
  expect(typeof (overlay.props as AnyProps).onPress).toBe('function');
  expect((overlay.props as AnyProps).activeOpacity).toBe(1);
  return overlay;
};

const cardOf = (overlay: ReactElement): ReactElement =>
  (overlay.props as AnyProps).children as ReactElement;

const flatListOf = (card: ReactElement): ReactElement => {
  const children = (card.props as AnyProps).children as
    | ReactElement
    | ReactElement[];
  const list = (Array.isArray(children) ? children : [children]).find(
    (el) => el && Array.isArray((el.props as AnyProps).data)
  );
  if (!list) {
    throw new Error('no server FlatList under the switcher card');
  }
  return list;
};

const rowOf = (list: ReactElement, serverId: string): ReactElement => {
  const item = servers.find((s) => s.serverId === serverId) as ServerRow;
  const renderItem = (list.props as {
    renderItem: (args: { item: ServerRow }) => ReactElement;
  }).renderItem;
  // renderServerItem's root element IS the row touchable.
  return renderItem({ item });
};

const press = (el: ReactElement): (() => void) =>
  (el.props as { onPress: () => void }).onPress;

describe('ServerSwitcher tap behavior (S-ui-13)', () => {
  beforeEach(() => {
    setActiveServer.mockClear();
    setConnectionMode.mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('phlix-mobile-ui-014 — the card claims the responder', () => {
    it('card View carries onStartShouldSetResponder returning true', () => {
      const overlay = overlayOf(openSwitcher(jest.fn()));
      const card = cardOf(overlay);
      const guard = (card.props as AnyProps).onStartShouldSetResponder as
        | ((e?: unknown) => boolean)
        | undefined;
      expect(typeof guard).toBe('function');
      expect(guard?.({})).toBe(true);
    });

    it('the backdrop overlay still dismisses on press (outside-tap kept)', () => {
      const onClose = jest.fn();
      const overlay = overlayOf(openSwitcher(onClose));
      press(overlay)();
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('phlix-mobile-ui-015 — offline rows confirm before switching', () => {
    it('tapping an ONLINE row switches immediately, no Alert', () => {
      const onClose = jest.fn();
      const list = flatListOf(cardOf(overlayOf(openSwitcher(onClose))));
      press(rowOf(list, 'srv-online'))();
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(setActiveServer).toHaveBeenCalledTimes(1);
      expect(setActiveServer).toHaveBeenCalledWith('srv-online');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('tapping an OFFLINE row raises the confirm and does NOT switch', () => {
      const onClose = jest.fn();
      const list = flatListOf(cardOf(overlayOf(openSwitcher(onClose))));
      press(rowOf(list, 'srv-offline'))();
      expect(Alert.alert).toHaveBeenCalledTimes(1);
      expect(setActiveServer).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      const [title, body, buttons] = (
        Alert.alert as jest.Mock
      ).mock.calls[0];
      expect(String(title)).toMatch(/offline/i);
      expect(String(body)).toContain('Cave Server');
      const arms = buttons as Array<Record<string, unknown>>;
      const cancel = arms.find((b) => b.text === 'Cancel');
      const proceed = arms.find((b) => b.text === 'Switch anyway');
      expect(cancel).toBeDefined();
      expect(cancel?.style).toBe('cancel');
      expect(proceed).toBeDefined();
      expect(proceed?.style).toBe('destructive');

      // Cancel arm: nothing switches, nothing closes.
      (cancel?.onPress as (() => void) | undefined)?.();
      expect(setActiveServer).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      // Destructive arm: the switch happens, then the modal closes.
      (proceed?.onPress as () => void)();
      expect(setActiveServer).toHaveBeenCalledTimes(1);
      expect(setActiveServer).toHaveBeenCalledWith('srv-offline');
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
