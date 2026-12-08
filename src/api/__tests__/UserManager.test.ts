/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/api/__tests__/UserManager.test.ts
import { userManager } from '../UserManager';
import apiClient from '../client';

jest.mock('../client');

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;

describe('UserManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getSettings GETs /users/me/settings and unwraps { settings }', async () => {
    mockedClient.get.mockResolvedValue({ settings: { theme: 'dark', max_streams: 3 } });

    const settings = await userManager.getSettings();

    expect(mockedClient.get).toHaveBeenCalledWith('/users/me/settings');
    expect(settings.max_streams).toBe(3);
  });

  it('updateSettings PUTs /users/me/settings with the partial body', async () => {
    mockedClient.put.mockResolvedValue({ message: 'ok' });

    await userManager.updateSettings({ theme: 'light' });

    expect(mockedClient.put).toHaveBeenCalledWith('/users/me/settings', { theme: 'light' });
  });

  it('getContinueWatching GETs /users/me/continue-watching and unwraps { items }', async () => {
    // Wire truth: rail rows carry TOP-LEVEL `position_ticks` (100ns). There is
    // no server `progress_percent` on the wire — the fixture used to fabricate
    // one (review mobile__gameux C-1: the client read fields that never land).
    mockedClient.get.mockResolvedValue({ items: [{ id: 'm1', name: 'A', type: 'movie', position_ticks: 420_000_000 }] });

    const items = await userManager.getContinueWatching();

    expect(mockedClient.get).toHaveBeenCalledWith('/users/me/continue-watching');
    expect(items[0].position_ticks).toBe(420_000_000);
  });

  it('getRecentlyWatched GETs /users/me/recently-watched and unwraps { items }', async () => {
    mockedClient.get.mockResolvedValue({ items: [] });

    await userManager.getRecentlyWatched();

    expect(mockedClient.get).toHaveBeenCalledWith('/users/me/recently-watched');
  });

  it('deleteHistoryItem DELETEs /users/me/history/{id}', async () => {
    mockedClient.delete.mockResolvedValue({ message: 'ok' });

    await userManager.deleteHistoryItem('m1');

    expect(mockedClient.delete).toHaveBeenCalledWith('/users/me/history/m1');
  });

  it('clearHistory DELETEs /users/me/history', async () => {
    mockedClient.delete.mockResolvedValue({ message: 'ok' });

    await userManager.clearHistory();

    expect(mockedClient.delete).toHaveBeenCalledWith('/users/me/history');
  });

  // S-mobile-once-36: rails/detail/sessions tail — each wire shape pinned.

  it('getNextUp GETs /users/me/next-up with limit and unwraps { items }', async () => {
    mockedClient.get.mockResolvedValue({ items: [{ id: 'e1', position_ticks: 7 }] });

    const items = await userManager.getNextUp();

    expect(mockedClient.get).toHaveBeenCalledWith('/users/me/next-up', { limit: 20 });
    expect(items[0].id).toBe('e1');
  });

  it('getMostWatched GETs /media/most-watched with limit and unwraps { items }', async () => {
    mockedClient.get.mockResolvedValue({ items: [{ id: 'm9' }], total: 1 });

    const items = await userManager.getMostWatched(10);

    expect(mockedClient.get).toHaveBeenCalledWith('/media/most-watched', { limit: 10 });
    expect(items[0].id).toBe('m9');
  });

  it('getTrailers GETs /media/{id}/trailers (no params) and unwraps { trailers }', async () => {
    mockedClient.get.mockResolvedValue({ trailers: [{ id: 't1', title: 'Teaser' }], count: 1 });

    const trailers = await userManager.getTrailers('m1');

    expect(mockedClient.get).toHaveBeenCalledWith('/media/m1/trailers');
    expect(trailers[0].title).toBe('Teaser');
  });

  it('getSimilar GETs /media/{id}/similar with limit; camel posterUrl is wire truth', async () => {
    mockedClient.get.mockResolvedValue({
      items: [{ id: 'm2', title: 'Similar', posterUrl: 'http://p/2.jpg' }],
    });

    const items = await userManager.getSimilar('m1');

    expect(mockedClient.get).toHaveBeenCalledWith('/media/m1/similar', { limit: 10 });
    expect(items[0].posterUrl).toBe('http://p/2.jpg');
  });

  it('listAuthSessions GETs /auth/sessions and unwraps { sessions }', async () => {
    mockedClient.get.mockResolvedValue({ sessions: [{ id: 's1', current: true }] });

    const sessions = await userManager.listAuthSessions();

    expect(mockedClient.get).toHaveBeenCalledWith('/auth/sessions');
    expect(sessions[0].current).toBe(true);
  });

  it('revokeAuthSession DELETEs /auth/sessions/{id} (id escaped)', async () => {
    mockedClient.delete.mockResolvedValue(undefined);

    await userManager.revokeAuthSession('a/b');

    expect(mockedClient.delete).toHaveBeenCalledWith('/auth/sessions/a%2Fb');
  });
});
