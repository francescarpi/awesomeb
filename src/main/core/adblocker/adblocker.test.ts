import { expect, test, describe, vi, beforeEach } from 'vitest';

const {
  enableBlockingInSession,
  disableBlockingInSession,
  fromLists,
  fromPrebuiltAdsAndTracking,
  deserialize,
  fsStat,
  fsReadFile,
  fsWriteFile,
  getCosmeticsFilters,
} = vi.hoisted(() => ({
  enableBlockingInSession: vi.fn(),
  disableBlockingInSession: vi.fn(),
  fromLists: vi.fn(),
  fromPrebuiltAdsAndTracking: vi.fn(),
  deserialize: vi.fn(),
  fsStat: vi.fn(),
  fsReadFile: vi.fn(),
  fsWriteFile: vi.fn(),
  getCosmeticsFilters: vi.fn(),
}));

vi.mock('@ghostery/adblocker-electron', () => ({
  ElectronBlocker: {
    fromLists: (...args: unknown[]) => fromLists(...args),
    fromPrebuiltAdsAndTracking: (...args: unknown[]) => fromPrebuiltAdsAndTracking(...args),
    deserialize: (...args: unknown[]) => deserialize(...args),
  },
  Request: {
    fromRawDetails: ({ url }: { url: string }) => {
      const hostname = new URL(url).hostname;
      return { hostname, domain: hostname.split('.').slice(-2).join('.') };
    },
  },
  adsAndTrackingLists: ['https://example.test/easylist.txt'],
}));

vi.mock('@/paths', () => ({
  userDataPath: () => '/tmp/awesomeb-adblocker-test',
}));

vi.mock('fs', () => ({
  promises: {
    stat: fsStat,
    readFile: fsReadFile,
    writeFile: fsWriteFile,
  },
}));

import { AdBlocker } from './adblocker';

vi.mock('@/core/requests/content-blockers', () => ({
  setContentBlocker: (session: unknown, blocker: unknown) =>
    blocker ? enableBlockingInSession(session) : disableBlockingInSession(session),
}));

function makeEngine(): unknown {
  return {
    getCosmeticsFilters: (...args: unknown[]) => getCosmeticsFilters(...args),
    config: { enableMutationObserver: true },
  };
}

function makeSession(name: string): never {
  return { name } as never;
}

describe('AdBlocker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fromLists.mockImplementation(() => Promise.resolve(makeEngine()));
    deserialize.mockReturnValue(makeEngine());
    fsStat.mockRejectedValue(new Error('no cache'));
    fsReadFile.mockRejectedValue(new Error('no cache'));
    fsWriteFile.mockResolvedValue(undefined);
    getCosmeticsFilters.mockReturnValue({
      active: true,
      styles: '.ad { display: none !important; }',
      scripts: ['/* scriptlet */'],
    });
  });

  test('enables network blocking in every given session', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');
    const b = makeSession('b');

    await adblocker.init([a, b]);

    expect(enableBlockingInSession).toHaveBeenCalledWith(a);
    expect(enableBlockingInSession).toHaveBeenCalledWith(b);
    expect(adblocker.isBlocking).toBe(true);
  });

  test('builds a network-only engine and a cosmetic-only engine', async () => {
    const adblocker = new AdBlocker();

    await adblocker.init([makeSession('a')]);

    expect(fromLists).toHaveBeenCalledTimes(2);

    const [, , networkConfig] = fromLists.mock.calls[0];
    expect(networkConfig).toEqual({ loadCosmeticFilters: false });

    const [, , cosmeticConfig] = fromLists.mock.calls[1];
    expect(cosmeticConfig).toEqual({ loadNetworkFilters: false });
  });

  test('reuses a cached engine instead of fetching the lists again', async () => {
    fsStat.mockResolvedValue({ mtimeMs: Date.now() });
    fsReadFile.mockResolvedValue(Buffer.from('engine'));

    deserialize.mockReturnValue(makeEngine());

    const adblocker = new AdBlocker();

    await adblocker.init([makeSession('a')]);

    expect(fromLists).not.toHaveBeenCalled();
    expect(deserialize).toHaveBeenCalled();
  });

  test('does not enable the same session twice', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);
    await adblocker.enable([a]);

    const callsForA = enableBlockingInSession.mock.calls.filter((call) => call[0] === a);
    expect(callsForA.length).toBe(1); // network only: cosmetics are served over IPC
  });

  test('never attaches the cosmetic engine to a session', async () => {
    const adblocker = new AdBlocker();

    await adblocker.init([makeSession('a'), makeSession('b')]);

    expect(enableBlockingInSession).toHaveBeenCalledTimes(2);
  });

  test('serves start cosmetics for every protected session', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');
    const b = makeSession('b');

    await adblocker.init([a, b]);

    for (const session of [a, b]) {
      expect(adblocker.getCosmetics({ session, url: 'https://www.youtube.com/watch?v=x' })).toEqual(
        {
          styles: '.ad { display: none !important; }',
          scripts: ['/* scriptlet */'],
          mutationObserver: true,
        },
      );
    }

    expect(getCosmeticsFilters).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hostname: 'www.youtube.com',
        domain: 'youtube.com',
        getBaseRules: true,
        getInjectionRules: true,
        getRulesFromHostname: true,
        getRulesFromDOM: false,
      }),
    );
  });

  test('drops scriptlets known to break YouTube playback', async () => {
    getCosmeticsFilters.mockReturnValue({
      active: true,
      styles: '',
      scripts: [
        '/* json-prune adPlacements */',
        'replaceNodeText(`%5C(function%20serverContract%5C(%5C)`)',
      ],
    });

    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);

    expect(
      adblocker.getCosmetics({ session: a, url: 'https://www.youtube.com/' })?.scripts,
    ).toEqual(['/* json-prune adPlacements */']);
  });

  test('serves DOM-based cosmetics for updates', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);

    adblocker.getCosmetics({
      session: a,
      url: 'https://example.com/',
      features: { classes: ['banner'], hrefs: [], ids: ['ad'] },
    });

    expect(getCosmeticsFilters).toHaveBeenLastCalledWith(
      expect.objectContaining({
        classes: ['banner'],
        ids: ['ad'],
        getBaseRules: false,
        getInjectionRules: false,
        getRulesFromHostname: false,
        getRulesFromDOM: true,
      }),
    );
  });

  test('serves no cosmetics for unprotected sessions or when disabled', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);

    expect(adblocker.getCosmetics({ session: makeSession('x'), url: 'https://a.com/' })).toBeNull();

    await adblocker.disable();

    expect(adblocker.getCosmetics({ session: a, url: 'https://a.com/' })).toBeNull();
    expect(getCosmeticsFilters).not.toHaveBeenCalled();
  });

  test('serves no cosmetics when the engine reports the page as inactive', async () => {
    getCosmeticsFilters.mockReturnValue({ active: false, styles: '', scripts: [] });

    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);

    expect(adblocker.getCosmetics({ session: a, url: 'https://a.com/' })).toBeNull();
  });

  test('disable removes blocking from the active sessions', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);
    await adblocker.disable();

    expect(disableBlockingInSession).toHaveBeenCalledWith(a);
    expect(adblocker.isBlocking).toBe(false);
  });

  test('can be re-enabled after being disabled', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.init([a]);
    await adblocker.disable();
    await adblocker.enable([a]);

    expect(adblocker.isBlocking).toBe(true);
  });

  test('a disable during the initial load is not undone when the load finishes', async () => {
    let finishLoad: (engine: unknown) => void = () => {};
    fromLists.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLoad = resolve;
        }),
    );

    const adblocker = new AdBlocker();
    const a = makeSession('a');

    const initializing = adblocker.init([a]);
    await adblocker.disable();

    await vi.waitFor(() => expect(fromLists).toHaveBeenCalledTimes(1));
    finishLoad(makeEngine());
    await vi.waitFor(() => expect(fromLists).toHaveBeenCalledTimes(2));
    finishLoad(makeEngine());
    await initializing;

    expect(adblocker.isBlocking).toBe(false);
    expect(adblocker.getCosmetics({ session: a, url: 'https://a.com/' })).toBeNull();
    expect(enableBlockingInSession).not.toHaveBeenCalled();
  });

  test('apply toggles blocking depending on the flag', async () => {
    const adblocker = new AdBlocker();
    const a = makeSession('a');

    await adblocker.apply(true, [a]);
    expect(adblocker.isBlocking).toBe(true);

    await adblocker.apply(false, [a]);
    expect(adblocker.isBlocking).toBe(false);
  });

  test('a failed engine load does not throw and leaves blocking off', async () => {
    fromLists.mockRejectedValue(new Error('offline'));

    const adblocker = new AdBlocker();

    await expect(adblocker.init([makeSession('a')])).resolves.toBeUndefined();
    expect(adblocker.isBlocking).toBe(false);
    expect(enableBlockingInSession).not.toHaveBeenCalled();
  });

  test('a failed engine load does not loop when enabling afterwards', async () => {
    fromLists.mockRejectedValue(new Error('offline'));

    const adblocker = new AdBlocker();

    await adblocker.init([makeSession('a')]);
    await expect(adblocker.enable([makeSession('a')])).resolves.toBeUndefined();
    expect(adblocker.isBlocking).toBe(false);
  });
});
