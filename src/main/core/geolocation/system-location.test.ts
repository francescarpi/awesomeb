import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const bundle = {
  usageDescription: 'Websites you visit can ask for your location.' as string | null,
};

const fakeManager = {
  status: 0,
  authorizationStatus: vi.fn(() => fakeManager.status),
  requestWhenInUseAuthorization: vi.fn(),
};

vi.mock('objc-js', () => ({
  NobjcLibrary: class {
    CLLocationManager = { alloc: () => ({ init: () => fakeManager }) };
    NSString = { stringWithUTF8String$: (value: string) => value };
    NSBundle = {
      mainBundle: () => ({ objectForInfoDictionaryKey$: () => bundle.usageDescription }),
    };
  },
}));

const originalPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value: platform });
}

async function loadModule() {
  vi.resetModules();
  return import('./system-location');
}

describe('System location access', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakeManager.status = 0;
    bundle.usageDescription = 'Websites you visit can ask for your location.';
    fakeManager.authorizationStatus.mockClear();
    fakeManager.requestWhenInUseAuthorization.mockReset();
    setPlatform('darwin');
  });

  afterEach(() => {
    vi.useRealTimers();
    setPlatform(originalPlatform);
  });

  test('asks macOS once and waits for the answer before granting', async () => {
    fakeManager.requestWhenInUseAuthorization.mockImplementation(() => {
      setTimeout(() => {
        fakeManager.status = 3;
      }, 1000);
    });
    const { withSystemLocationAccess } = await loadModule();
    const first = vi.fn();
    const second = vi.fn();

    withSystemLocationAccess(first)(true);
    withSystemLocationAccess(second)(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(first).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(first).toHaveBeenCalledWith(true);
    expect(second).toHaveBeenCalledWith(true);
    expect(fakeManager.requestWhenInUseAuthorization).toHaveBeenCalledTimes(1);
  });

  test('grants without asking macOS again once it is authorized', async () => {
    fakeManager.status = 3;
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(callback).toHaveBeenCalledWith(true);
    expect(fakeManager.requestWhenInUseAuthorization).not.toHaveBeenCalled();
  });

  test.each([1, 2])('denies the page when macOS has status %i', async (status) => {
    fakeManager.status = status;
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(callback).toHaveBeenCalledWith(false);
    expect(fakeManager.requestWhenInUseAuthorization).not.toHaveBeenCalled();
  });

  test('denies after the wait limit when macOS never answers', async () => {
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(true);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(callback).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_500);
    expect(callback).toHaveBeenCalledWith(false);
  });

  test('denies without asking macOS when the app has no location usage description', async () => {
    bundle.usageDescription = null;
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(callback).toHaveBeenCalledWith(false);
    expect(fakeManager.requestWhenInUseAuthorization).not.toHaveBeenCalled();
  });

  test('denies right away without asking macOS', async () => {
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(false);

    expect(callback).toHaveBeenCalledWith(false);
    expect(fakeManager.authorizationStatus).not.toHaveBeenCalled();
  });

  test('does nothing outside macOS', async () => {
    setPlatform('linux');
    const { withSystemLocationAccess } = await loadModule();
    const callback = vi.fn();

    withSystemLocationAccess(callback)(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(callback).toHaveBeenCalledWith(true);
    expect(fakeManager.authorizationStatus).not.toHaveBeenCalled();
  });
});
