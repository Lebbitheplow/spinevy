import { expect, it } from 'vitest';
import { limitKey, visitorAddress } from '../src/server/accounts/address.ts';

const PROXY = '10.20.30.2';
const from = (peer: string, headers: Record<string, string>, proxy: string | null = PROXY) => visitorAddress(peer, (n) => headers[n], proxy);

it('finds the visitor behind the proxy and Cloudflare', () => {
  expect(from(`::ffff:${PROXY}`, { 'x-forwarded-for': '203.0.113.9, 172.68.1.1', 'cf-connecting-ip': '203.0.113.9' })).toBe('203.0.113.9');
  expect(from(PROXY, { 'x-forwarded-for': '2001:db8::1, 2606:4700::1', 'cf-connecting-ip': '2001:db8::1' })).toBe('2001:db8::1');
  expect(from(PROXY, { 'x-forwarded-for': '10.20.30.50' })).toBe('10.20.30.50');
});
it('ignores faked headers', () => {
  expect(from('10.20.30.77', { 'x-forwarded-for': '1.1.1.1', 'cf-connecting-ip': '1.1.1.1' })).toBe('10.20.30.77');
  expect(from(PROXY, { 'x-forwarded-for': '9.9.9.9, 198.51.100.4', 'cf-connecting-ip': '9.9.9.9' })).toBe('198.51.100.4');
  expect(from(PROXY, {}, null)).toBe(PROXY);
  expect(from(PROXY, { 'x-forwarded-for': 'nonsense' })).toBe(PROXY);
});
it('counts a whole IPv6 network as one visitor', () => {
  expect(limitKey('203.0.113.9')).toBe('203.0.113.9');
  expect(limitKey('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
  expect(limitKey('2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
  expect(limitKey('2001:db8::7')).toBe('2001:db8:0:0::/64');
  expect(limitKey('::1')).toBe('0:0:0:0::/64');
  expect(limitKey('64:ff9b::203.0.113.9')).toBe('64:ff9b:0:0::/64');
  expect(limitKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  expect(limitKey('unknown')).toBe('unknown');
});
