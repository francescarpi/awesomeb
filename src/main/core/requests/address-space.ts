import { BlockList, isIP } from 'net';

export enum EAddressSpace {
  Public = 0,
  Local = 1,
  Loopback = 2,
}

const UNSPECIFIED_ADDRESSES = new Set(['0.0.0.0', '::']);

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addSubnet('0.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');
loopback.addAddress('::', 'ipv6');

const local = new BlockList();
local.addSubnet('10.0.0.0', 8, 'ipv4');
local.addSubnet('100.64.0.0', 10, 'ipv4');
local.addSubnet('169.254.0.0', 16, 'ipv4');
local.addSubnet('172.16.0.0', 12, 'ipv4');
local.addSubnet('192.168.0.0', 16, 'ipv4');
local.addSubnet('fc00::', 7, 'ipv6');
local.addSubnet('fe80::', 10, 'ipv6');

function unmapIpv4(address: string): string {
  const match = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/i.exec(address);
  if (!match) return address.replace(/^::ffff:(?=\d+\.)/i, '');
  const [high, low] = [parseInt(match[1], 16), parseInt(match[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

export function addressSpaceOfIp(ip: string): EAddressSpace {
  const address = unmapIpv4(ip.replace(/%.*$/, ''));
  const family = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  if (loopback.check(address, family)) return EAddressSpace.Loopback;
  return local.check(address, family) ? EAddressSpace.Local : EAddressSpace.Public;
}

export function addressSpaceOfHostname(hostname: string): EAddressSpace | null {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (isIP(host)) return addressSpaceOfIp(host);
  if (host === 'localhost' || host.endsWith('.localhost')) return EAddressSpace.Loopback;
  if (host.endsWith('.local')) return EAddressSpace.Local;
  return null;
}

export function isBlackholed(addresses: string[]): boolean {
  return addresses.length > 0 && addresses.every((ip) => UNSPECIFIED_ADDRESSES.has(ip));
}
