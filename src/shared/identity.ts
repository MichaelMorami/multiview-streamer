/** What a browser calls itself in the parts of `navigator.userAgentData.brands`. */
interface Brand {
  brand: string;
  version: string;
}

/**
 * The engine's own description of itself, without the names that Electron adds: its own, and that of the app.
 * Like Chrome, it gives only the major version.
 */
export function plainUserAgent(full: string): string {
  return full
    .replace(/ (?!Chrome\/|Safari\/|AppleWebKit\/)[\w.-]+\/\S+(?= )/g, '')
    .replace(/(Chrome\/\d+)[\d.]+/, '$1.0.0.0');
}

/** The brands in the form of the header `sec-ch-ua`, or null if this is not a list of them. */
export function brandHeader(brands: unknown): string | null {
  if (!Array.isArray(brands) || brands.length === 0) return null;
  const isBrand = (b: Partial<Brand> | null) =>
    typeof b?.brand === 'string' && typeof b.version === 'string';
  if (!brands.every(isBrand)) return null;
  const quote = (text: string) => `"${text.replace(/["\\]/g, '\\$&')}"`;
  return (brands as Brand[])
    .map(({ brand, version }) => `${quote(brand)};v=${quote(version)}`)
    .join(', ');
}

/** Adds what is missing. What the engine has sent itself is right, and names are written in any case. */
export function withHints(
  headers: Record<string, string>,
  hints: Record<string, string>,
): Record<string, string> {
  const sent = new Set(Object.keys(headers).map((name) => name.toLowerCase()));
  const missing = Object.entries(hints).filter(([name]) => !sent.has(name));
  return { ...headers, ...Object.fromEntries(missing) };
}
