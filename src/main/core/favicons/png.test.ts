import { inflateSync } from 'zlib';
import { expect, test } from 'vitest';
import { encodePng } from './png';

test('writes an RGBA PNG with the given pixels', () => {
  const png = encodePng(Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), 2);

  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([2, 2, 8, 6]);
  const length = png.readUInt32BE(33);
  expect(png.subarray(37, 41).toString()).toBe('IDAT');
  expect([...inflateSync(png.subarray(41, 41 + length))]).toEqual([
    0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 9, 10, 11, 12, 13, 14, 15, 16,
  ]);
});

test('refuses a wrong number of pixels', () => {
  expect(() => encodePng(Buffer.alloc(15), 2)).toThrow('Expected 16 bytes');
});
