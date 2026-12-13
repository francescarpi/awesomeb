import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Session } from 'electron';
import { Browser, permissions } from '@/core';
import { registerSessionEvents } from '@/core/browser/events.session';

type TCheckHandler = (
  webContents: unknown,
  permission: string,
  requestingOrigin: string,
) => boolean;

function registerCheckHandler(): TCheckHandler {
  let checkHandler: TCheckHandler | null = null;
  const ses = {
    setDisplayMediaRequestHandler: () => undefined,
    on: () => undefined,
    setPermissionRequestHandler: () => undefined,
    setPermissionCheckHandler: (fn: TCheckHandler) => {
      checkHandler = fn;
    },
  } as unknown as Session;
  registerSessionEvents(new Browser(), ses);
  return checkHandler!;
}

describe('Session permission check handler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('reports geolocation as denied when the user denied it for the host', () => {
    const get = vi.spyOn(permissions, 'get').mockReturnValue(false);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(false);
    expect(get).toHaveBeenCalledWith('www.google.com', 'geolocation');
  });

  test('reports geolocation as granted when the user granted it', () => {
    vi.spyOn(permissions, 'get').mockReturnValue(true);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(true);
  });

  test('keeps the default answer for geolocation without a stored decision', () => {
    vi.spyOn(permissions, 'get').mockReturnValue(null);
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', 'https://www.google.com')).toBe(true);
  });

  test('keeps the default answer for an invalid origin', () => {
    const get = vi.spyOn(permissions, 'get');
    const check = registerCheckHandler();

    expect(check(null, 'geolocation', '')).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  test('does not consult stored decisions for other permissions', () => {
    const get = vi.spyOn(permissions, 'get').mockReturnValue(false);
    const check = registerCheckHandler();

    expect(check(null, 'notifications', 'https://www.google.com')).toBe(true);
    expect(check(null, 'deprecated-sync-clipboard-read', 'https://www.google.com')).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});
