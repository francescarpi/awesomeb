import { describe, expect, test } from 'vitest';
import { ALLOWED_PERMISSIONS, permissionKey } from './constants';

describe('permissionKey', () => {
  test('keeps the plain host for https origins', () => {
    expect(permissionKey('https://meet.example.com/room')).toBe('meet.example.com');
  });

  test('keeps http origins apart from https ones', () => {
    expect(permissionKey('http://meet.example.com/')).toBe('http://meet.example.com');
    expect(permissionKey('http://meet.example.com/')).not.toBe(
      permissionKey('https://meet.example.com/'),
    );
  });

  test.each(['', 'not a url', 'file:///etc/hosts', 'about:blank'])('has no key for %s', (url) => {
    expect(permissionKey(url)).toBeNull();
  });
});

describe('ALLOWED_PERMISSIONS', () => {
  test.each(['clipboard-read', 'storage-access', 'notifications', 'media'])(
    'never grants %s without asking',
    (permission) => {
      expect(ALLOWED_PERMISSIONS).not.toContain(permission);
    },
  );
});
