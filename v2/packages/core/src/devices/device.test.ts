import { expect, test } from 'vitest';
import { deviceFinder } from './device.ts';

const deviceOf = deviceFinder([]);

// 239.0.0.0/8 and 3fff::/20 count as public, and nobody has them
test('a device is the /24 of an IPv4 address and the /64 of an IPv6 address', () => {
  expect(deviceOf('::ffff:239.1.2.3')).toBe('239.1.2.0/24');
  expect(deviceOf('239.1.2.200')).toBe('239.1.2.0/24');
  expect(deviceOf('239.1.3.3')).toBe('239.1.3.0/24');
  expect(deviceOf('3fff:0:41::1')).toBe('3fff:0:41:0::/64');
  expect(deviceOf('3fff:0:41:0:ffff:ffff:ffff:ffff')).toBe('3fff:0:41:0::/64');
  expect(deviceOf('3fff:0:41:1::1')).toBe('3fff:0:41:1::/64');
});

test.each([
  '0.0.0.1',
  '10.0.0.1',
  '100.64.0.1',
  '100.127.255.255',
  '127.0.0.1',
  '169.254.0.1',
  '172.31.255.255',
  '192.0.0.9',
  '192.0.2.1',
  '192.168.0.1',
  '198.19.255.255',
  '198.51.100.1',
  '203.0.113.1',
  '240.0.0.1',
  '255.255.255.255',
])('%s is nobody on the Internet, written as IPv6 too', (address) => {
  expect(deviceOf(address)).toBeUndefined();
  expect(deviceOf(`::ffff:${address}`)).toBeUndefined();
});

test.each([
  '::',
  '::1',
  '::192.0.2.1',
  '::239.1.2.3',
  '100::1',
  '2001::1',
  '2001:20::1',
  '2001:1ff::1',
  '2001:db8::1',
  '2002:c000:201::1',
  'fc00::1',
  'fd00::1',
  'febf::1',
  'fe80::1%eth0',
  'not an address',
  '',
])('%j is nobody on the Internet', (address) => {
  expect(deviceOf(address)).toBeUndefined();
});

// what lies right beside the ranges above was compared with PHP itself: real addresses have no place in here
test.each(['224.0.0.1', '239.255.255.255', '64:ff9b::c000:201', '64:ff9b:1::1', '100:0:0:1::1', 'fec0::1', 'ff02::1'])(
  '%s counts',
  (address) => {
    expect(deviceOf(address)).toBeDefined();
  },
);

test('only ::ffff: at the very start makes an IPv4 address of an IPv6 one with dots', () => {
  expect(deviceOf('23::ffff:0.0.0.1')).toBeUndefined();
});

test('an address of our own does not count, however it is written; its neighbour does', () => {
  const own = deviceFinder(['239.9.9.9', '3FFF:9:09:0::9', '::ffff:239.1.1.1', 'no address', '']);
  expect(own('::ffff:239.9.9.9')).toBeUndefined();
  expect(own('239.9.9.8')).toBe('239.9.9.0/24');
  expect(own('3fff:9:9::9')).toBeUndefined();
  expect(own('3fff:9:9::8')).toBe('3fff:9:9:0::/64');
  // an IPv4 address in the list has to be written as one
  expect(own('::ffff:239.1.1.1')).toBe('239.1.1.0/24');
});
