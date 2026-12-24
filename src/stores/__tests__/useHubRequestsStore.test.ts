/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/stores/__tests__/useHubRequestsStore.test.ts
//
// S-mobile-once-10 (phlix-mobile-once-008): the request-queue store contract
// — the LOADER swallows into `error` (screen ErrorView), the MUTATORS set
// `error` AND RETHROW (useFavoritesStore convention; phlix-mobile-ui-030
// gives the screen its Alert leg), a successful approve/deny drops the row
// locally, and one mutation is in flight at a time (the hub answers a
// double-tap with its 409 "already approved or denied" frame).

import { useHubRequestsStore } from '../useHubRequestsStore';
import { hubAuthService, type HubMediaRequest } from '../../hub/HubAuthService';

jest.mock('../../hub/HubAuthService', () => ({
  hubAuthService: {
    listPendingRequests: jest.fn(),
    approveRequest: jest.fn(),
    denyRequest: jest.fn(),
  },
}));

const mocked = jest.mocked(hubAuthService);

const req = (id: string): HubMediaRequest => ({
  id,
  title: `Request ${id}`,
  type: 'movie',
  status: 'pending',
  season: null,
  episode: null,
});

const SESSION = {
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: 1,
  userId: 'u',
} as never;

describe('useHubRequestsStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useHubRequestsStore.getState().reset();
  });

  it('loadRequests replaces the queue from the hub', async () => {
    mocked.listPendingRequests.mockResolvedValue([req('r1'), req('r2')]);

    await useHubRequestsStore.getState().loadRequests('https://hub.invalid', SESSION);

    expect(mocked.listPendingRequests).toHaveBeenCalledWith('https://hub.invalid', SESSION);
    const s = useHubRequestsStore.getState();
    expect(s.requests.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(s.loading).toBe(false);
    expect(s.error).toBeNull();
  });

  it('a failed load lands in `error` without rethrowing', async () => {
    mocked.listPendingRequests.mockRejectedValue(new Error('Hub exploded'));

    await expect(
      useHubRequestsStore.getState().loadRequests('https://hub.invalid', SESSION)
    ).resolves.toBeUndefined();

    const s = useHubRequestsStore.getState();
    expect(s.error).not.toBeNull();
    expect(s.requests).toEqual([]);
  });

  it('approve drops the row on success', async () => {
    useHubRequestsStore.setState({ requests: [req('r1'), req('r2')] });
    mocked.approveRequest.mockResolvedValue(undefined);

    await useHubRequestsStore.getState().approve('https://hub.invalid', SESSION, 'r1');

    expect(mocked.approveRequest).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION,
      'r1'
    );
    const s = useHubRequestsStore.getState();
    expect(s.requests.map((r) => r.id)).toEqual(['r2']);
    expect(s.pendingId).toBeNull();
    expect(s.error).toBeNull();
  });

  it('a rejected approve sets `error`, keeps the row, and RETHROWS (ui-030 Alert leg)', async () => {
    useHubRequestsStore.setState({ requests: [req('r1')] });
    mocked.approveRequest.mockRejectedValue(new Error('403 forbidden'));

    await expect(
      useHubRequestsStore.getState().approve('https://hub.invalid', SESSION, 'r1')
    ).rejects.toThrow('403 forbidden');

    const s = useHubRequestsStore.getState();
    expect(s.error).not.toBeNull();
    expect(s.requests.map((r) => r.id)).toEqual(['r1']);
    expect(s.pendingId).toBeNull();
  });

  it('deny sends the reason and drops the row', async () => {
    useHubRequestsStore.setState({ requests: [req('r1')] });
    mocked.denyRequest.mockResolvedValue(undefined);

    await useHubRequestsStore.getState().deny('https://hub.invalid', SESSION, 'r1', 'no');

    expect(mocked.denyRequest).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION,
      'r1',
      'no'
    );
    expect(useHubRequestsStore.getState().requests).toEqual([]);
  });

  it('one mutation at a time: a second approve while one is in flight never fires', async () => {
    useHubRequestsStore.setState({ requests: [req('r1'), req('r2')] });
    let release: () => void = () => undefined;
    mocked.approveRequest.mockImplementationOnce(
      () => new Promise((resolve) => { release = resolve; })
    );

    const first = useHubRequestsStore.getState().approve('https://hub.invalid', SESSION, 'r1');
    await useHubRequestsStore.getState().approve('https://hub.invalid', SESSION, 'r2');
    release();
    await first;

    expect(mocked.approveRequest).toHaveBeenCalledTimes(1);
    expect(mocked.approveRequest).toHaveBeenCalledWith(
      'https://hub.invalid',
      SESSION,
      'r1'
    );
  });

  it('reset is a LOCAL eviction — it never touches the wire', () => {
    useHubRequestsStore.setState({ requests: [req('r1')], error: 'stale', pendingId: 'r1' });

    useHubRequestsStore.getState().reset();

    const s = useHubRequestsStore.getState();
    expect(s.requests).toEqual([]);
    expect(s.error).toBeNull();
    expect(s.pendingId).toBeNull();
    expect(mocked.approveRequest).not.toHaveBeenCalled();
    expect(mocked.denyRequest).not.toHaveBeenCalled();
    expect(mocked.listPendingRequests).not.toHaveBeenCalled();
  });
});
