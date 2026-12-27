import { hostname } from './url';

/** Networks that only this computer, or others near it, can reach. */
const LOCAL_V4: readonly [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 4],
  ['255.255.255.255', 32],
];

function v4(text: string): number | null {
  const parts = text.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) < 256))
    return null;
  return parts.reduce((sum, part) => sum * 256 + Number(part), 0);
}

/** Whether an IP address, v4 or v6, belongs to this computer or the network that it is on. */
export function isLocalAddress(address: string): boolean {
  const ip = v4(address);
  if (ip !== null) {
    return LOCAL_V4.some(([base, bits]) => {
      const size = 2 ** (32 - bits);
      return Math.floor(ip / size) === Math.floor((v4(base) as number) / size);
    });
  }
  if (!address.includes(':')) return false;
  // The URL parser gives every address its one shortest form.
  const host = hostname(`http://[${address.replace(/%.*/, '')}]/`)?.slice(1, -1);
  if (!host) return false;
  const inner = /^::(?:ffff:)?([\da-f]{1,4}):([\da-f]{1,4})$/.exec(host);
  if (inner) {
    const [high, low] = [inner[1], inner[2]].map((part) => Number.parseInt(part as string, 16));
    const bytes = [high as number, low as number].flatMap((n) => [n >> 8, n & 255]);
    return isLocalAddress(bytes.join('.'));
  }
  return host === '::' || host === '::1' || /^(f[cd]|fe[89a-f]|ff)[\da-f]{0,2}:/.test(host);
}

/** The IP address that a host name spells out, if it is one. */
export function literalAddress(host: string): string | null {
  if (host.startsWith('[')) return host.slice(1, -1);
  return v4(host) === null ? null : host;
}
