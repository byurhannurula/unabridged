import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { config } from './config.ts';

// Loopback, private, link-local (cloud metadata lives at 169.254.169.254), CGNAT, multicast and reserved ranges.
const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  // NAT64 and 6to4 carry an IPv4 address, which can be a private one.
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2002::', 16],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

/** True for an address that points into a private network or at this machine. */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return isPrivateAddress(mapped);
  const family = isIP(address);
  if (family === 4) return blocked.check(address, 'ipv4');
  if (family === 6) return blocked.check(address, 'ipv6');
  return false;
}

export class BlockedAddressError extends Error {}

function allowedHosts(): Set<string> {
  const hosts = new Set(config.allowPrivateHosts);
  for (const base of [config.nitterUrl, config.rsshubUrl]) {
    if (base) hosts.add(new URL(base).hostname.toLowerCase());
  }
  return hosts;
}

/**
 * Refuse addresses inside the private network, so a feed or article address cannot make the server read
 * the router, other containers or a cloud metadata service. Hosts in ALLOW_PRIVATE_HOSTS skip the check.
 */
export async function assertPublicUrl(url: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BlockedAddressError(`Only http and https addresses are allowed, not ${parsed.protocol}`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const allowed = allowedHosts();
  if (allowed.has('*') || allowed.has(host)) return;

  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);
    } catch {
      // Let the fetch report the DNS failure in its usual words.
      return;
    }
  }
  const inside = addresses.find(isPrivateAddress);
  if (inside) {
    throw new BlockedAddressError(
      `${host} points to the private address ${inside}. Add ${host} to ALLOW_PRIVATE_HOSTS to fetch it.`,
    );
  }
}
