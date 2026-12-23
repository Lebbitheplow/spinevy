import { BlockList, isIP } from 'node:net';

/** https://www.cloudflare.com/ips/ */
const CLOUDFLARE = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];
const cloudflare = new BlockList();
for (const range of CLOUDFLARE) {
  const [net, bits] = range.split('/') as [string, string];
  cloudflare.addSubnet(net, Number(bits), net.includes(':') ? 'ipv6' : 'ipv4');
}

const plain = (address: string): string => address.trim().replace(/^::ffff:(?=\d+\.)/i, '');

/**
 * The visitor's own address, for sign-in limits. Headers can be faked, so each hop is believed only
 * when the connection really came from the hop before it: our proxy first, then Cloudflare.
 */
export function visitorAddress(connection: string, header: (name: string) => string | undefined, proxy: string | null): string {
  const peer = plain(connection);
  if (!proxy || peer !== proxy) return peer;
  // The proxy appends the address it saw; anything before that came from the visitor.
  const seen = plain(header('x-forwarded-for')?.split(',').at(-1) ?? '');
  const family = isIP(seen);
  if (!family) return peer;
  if (!cloudflare.check(seen, family === 6 ? 'ipv6' : 'ipv4')) return seen;
  const visitor = plain(header('cf-connecting-ip') ?? '');
  return isIP(visitor) ? visitor : seen;
}

/**
 * What sign-in limits count by. One home or phone holds a whole /64 of IPv6 addresses and can change
 * between them at will, so they count as one visitor.
 */
export function limitKey(address: string): string {
  if (isIP(address) !== 6) return address;
  // A dotted IPv4 tail stands for the last two groups.
  const [head = '', tail] = address.replace(/%.*$/, '').replace(/(\d+\.){3}\d+$/, '0:0').split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => Number.parseInt(g, 16).toString(16)).join(':')}::/64`;
}
