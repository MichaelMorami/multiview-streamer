import { getDomain } from 'tldts';

/** Turns what the user pasted (a link, a bare host, or an iframe embed code) into a web address. */
export function parseStreamUrl(input: string): string | null {
  let text = input.trim();
  const embed = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(text);
  if (embed?.[1]) text = embed[1].replaceAll('&amp;', '&');
  if (!text || /\s/.test(text)) return null;
  if (text.startsWith('//')) text = `https:${text}`;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    const local = /^(localhost|127\.0\.0\.1)([:/]|$)/i.test(text);
    text = `${local ? 'http' : 'https'}://${text}`;
  }
  return isWebUrl(text) ? new URL(text).href : null;
}

export function isWebUrl(text: string): boolean {
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    return url.hostname === 'localhost' || /[.:]/.test(url.hostname);
  } catch {
    return false;
  }
}

export function hostname(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/** The registrable domain, or the host itself for addresses that have none. */
export function siteName(url: string): string {
  // Only the browser's own way of reading an address counts. The library has a slightly different one.
  const host = new URL(url).hostname;
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

export function isSameSite(a: string, b: string): boolean {
  return isWebUrl(a) && isWebUrl(b) && siteName(a) === siteName(b);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The front page of the site that a link belongs to. */
export function siteOf(url: string): string | null {
  return isWebUrl(url) ? `${new URL(url).origin}/` : null;
}
