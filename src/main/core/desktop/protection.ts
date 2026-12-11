import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import type { IDesktopProtection } from './types';

const SALT_BYTES = 16;
const KEY_BYTES = 64;

function derive(password: string, salt: Buffer): Buffer {
  return scryptSync(password.normalize('NFC'), salt, KEY_BYTES);
}

export function createProtection(password: string): IDesktopProtection {
  const salt = randomBytes(SALT_BYTES);
  return {
    hash: derive(password, salt).toString('base64'),
    salt: salt.toString('base64'),
  };
}

export function verifyProtection(protection: IDesktopProtection, password: string): boolean {
  const expected = Buffer.from(protection.hash, 'base64');
  const actual = derive(password, Buffer.from(protection.salt, 'base64'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
