import { expect, test, describe } from 'vitest';
import { createProtection, verifyProtection } from './protection';

describe('Desktop protection', () => {
  test('verifies the password it was created with', () => {
    const protection = createProtection('s3cret');
    expect(verifyProtection(protection, 's3cret')).toBe(true);
  });

  test('rejects a different password', () => {
    const protection = createProtection('s3cret');
    expect(verifyProtection(protection, 's3cret ')).toBe(false);
    expect(verifyProtection(protection, 'S3cret')).toBe(false);
    expect(verifyProtection(protection, '')).toBe(false);
  });

  test('does not store the password in clear', () => {
    const protection = createProtection('s3cret');
    expect(JSON.stringify(protection)).not.toContain('s3cret');
  });

  test('uses a random salt per protection', () => {
    const a = createProtection('s3cret');
    const b = createProtection('s3cret');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });

  test('treats canonically equivalent unicode passwords as equal', () => {
    const protection = createProtection('café');
    expect(verifyProtection(protection, 'café')).toBe(true);
  });

  test('rejects a corrupted hash', () => {
    const protection = createProtection('s3cret');
    expect(verifyProtection({ ...protection, hash: 'AAAA' }, 's3cret')).toBe(false);
  });
});
