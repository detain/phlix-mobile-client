/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useSharedWithMeStore.test.ts
//
// S-mobile-once-10 (phlix-mobile-once-008): the SharedWithMe cache contract
// — loader swallows into `error` (useFavoritesStore convention), the roster
// replaces wholesale, and `reset` is a pure local eviction (the hub rows are
// a cache; the serverScope cascade must never fire a wire call).

import { useSharedWithMeStore } from '../useSharedWithMeStore';
import { hubAuthService, type HubSharedLibrary } from '../../hub/HubAuthService';

jest.mock('../../hub/HubAuthService', () => ({
  hubAuthService: {
    listSharedWithMe: jest.fn(),
  },
}));

const mocked = jest.mocked(hubAuthService);

const row = (shareId: string): HubSharedLibrary => ({
  shareId,
  serverId: 'srv-1',
  libraryId: `lib-${shareId}`,
  ownerName: 'Ada',
  serverName: 'Ada Server',
  libraryName: `Library ${shareId}`,
  permissionLevel: 'read',
  itemCount: 0,
  expiresAt: null,
  // The hub's word for this field is `reachable` (ShareServerLiveness), not
  // the servers-roster `online` — see hubMemberSurfaces.test.ts.
  serverLiveness: 'reachable',
});

const SESSION = {
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: 1,
  userId: 'u',
} as never;

describe('useSharedWithMeStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSharedWithMeStore.getState().reset();
  });

  it('loadShares replaces the roster from the hub', async () => {
    mocked.listSharedWithMe.mockResolvedValue([row('s1'), row('s2')]);

    await useSharedWithMeStore.getState().loadShares('https://hub.invalid', SESSION);

    expect(mocked.listSharedWithMe).toHaveBeenCalledWith('https://hub.invalid', SESSION);
    const s = useSharedWithMeStore.getState();
    expect(s.shares.map((x) => x.shareId)).toEqual(['s1', 's2']);
    expect(s.loading).toBe(false);
    expect(s.error).toBeNull();
  });

  it('a failed load lands in `error` and keeps the previous rows', async () => {
    mocked.listSharedWithMe.mockResolvedValueOnce([row('s1')]);
    await useSharedWithMeStore.getState().loadShares('https://hub.invalid', SESSION);

    mocked.listSharedWithMe.mockRejectedValueOnce(new Error('Hub exploded'));
    await useSharedWithMeStore.getState().loadShares('https://hub.invalid', SESSION);

    const s = useSharedWithMeStore.getState();
    expect(s.error).not.toBeNull();
    expect(s.shares.map((x) => x.shareId)).toEqual(['s1']);
    expect(s.loading).toBe(false);
  });

  it('reentrancy: a second load while one is in flight does not stack legs', async () => {
    let release: (rows: HubSharedLibrary[]) => void = () => undefined;
    mocked.listSharedWithMe.mockImplementationOnce(
      () => new Promise((resolve) => { release = resolve; })
    );

    const first = useSharedWithMeStore.getState().loadShares('https://hub.invalid', SESSION);
    const second = useSharedWithMeStore.getState().loadShares('https://hub.invalid', SESSION);
    release([]);
    await Promise.all([first, second]);

    expect(mocked.listSharedWithMe).toHaveBeenCalledTimes(1);
  });

  it('reset is a LOCAL eviction — it never touches the wire', () => {
    useSharedWithMeStore.setState({ shares: [row('s1')], error: 'stale' });

    useSharedWithMeStore.getState().reset();

    const s = useSharedWithMeStore.getState();
    expect(s.shares).toEqual([]);
    expect(s.error).toBeNull();
    expect(mocked.listSharedWithMe).not.toHaveBeenCalled();
  });
});
