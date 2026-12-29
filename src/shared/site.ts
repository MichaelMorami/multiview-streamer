// Not in url.ts, because the list of domain endings is ten times the size of any page of the app.
import { getDomain } from 'tldts';
import { isWebUrl } from './url';

/** The registrable domain, or the host itself for addresses that have none. */
export function siteName(url: string): string {
  // Only the browser's own way of reading an address counts. The library has a slightly different one.
  const host = new URL(url).hostname;
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

export function isSameSite(a: string, b: string): boolean {
  return isWebUrl(a) && isWebUrl(b) && siteName(a) === siteName(b);
}
