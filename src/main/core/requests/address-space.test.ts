import { describe, expect, test } from 'vitest';
import { addressSpaceOfHostname, EAddressSpace, isBlackholed } from './address-space';

describe('addressSpaceOfHostname', () => {
  test.each([
    ['http://127.0.0.1', EAddressSpace.Loopback],
    ['http://2130706433', EAddressSpace.Loopback],
    ['http://0x7f.1', EAddressSpace.Loopback],
    ['http://0.0.0.0', EAddressSpace.Loopback],
    ['http://[::1]', EAddressSpace.Loopback],
    ['http://[::]', EAddressSpace.Loopback],
    ['http://[::ffff:127.0.0.1]', EAddressSpace.Loopback],
    ['http://localhost', EAddressSpace.Loopback],
    ['http://localhost.', EAddressSpace.Loopback],
    ['http://app.localhost', EAddressSpace.Loopback],
    ['http://10.1.2.3', EAddressSpace.Local],
    ['http://172.16.0.1', EAddressSpace.Local],
    ['http://172.31.255.255', EAddressSpace.Local],
    ['http://192.168.1.1', EAddressSpace.Local],
    ['http://169.254.169.254', EAddressSpace.Local],
    ['http://100.64.0.1', EAddressSpace.Local],
    ['http://[fd00::1]', EAddressSpace.Local],
    ['http://[fe80::1]', EAddressSpace.Local],
    ['http://[::ffff:192.168.1.1]', EAddressSpace.Local],
    ['http://printer.local', EAddressSpace.Local],
    ['http://172.32.0.1', EAddressSpace.Public],
    ['http://8.8.8.8', EAddressSpace.Public],
    ['http://[2606:4700::1]', EAddressSpace.Public],
    ['https://example.com', null],
    ['https://localhost.example.com', null],
  ])('%s', (url, expected) => {
    expect(addressSpaceOfHostname(new URL(url).hostname)).toBe(expected);
  });
});

test('isBlackholed only matches names that resolve to nothing but unspecified addresses', () => {
  expect(isBlackholed(['0.0.0.0', '::'])).toBe(true);
  expect(isBlackholed(['0.0.0.0', '1.2.3.4'])).toBe(false);
  expect(isBlackholed([])).toBe(false);
});
