/** A number for a name, of 53 bits, so that two of 260,000 names practically never share one. */
function fingerprint(name: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/**
 * Reads the names from a list with a site per line, written as ||name^. Leaves out anything else. They come
 * back as sorted numbers, which are ready to use from a file at once and take a tenth of the memory.
 */
export function packSites(list: string): Float64Array<ArrayBuffer> {
  const sites = new Set<number>();
  for (const line of list.split('\n')) {
    const name = /^\|\|([a-z\d-]+(?:\.[a-z\d-]+)+)\^\s*$/.exec(line)?.[1];
    if (name) sites.add(fingerprint(name));
  }
  return new Float64Array(sites).sort();
}

function has(sites: Float64Array, name: string): boolean {
  const wanted = fingerprint(name);
  let from = 0;
  let to = sites.length;
  while (from < to) {
    const middle = (from + to) >>> 1;
    if ((sites[middle] as number) < wanted) from = middle + 1;
    else to = middle;
  }
  return sites[from] === wanted;
}

/** The listed site that a host is, or belongs to. */
export function listedSite(sites: Float64Array, host: string): string | null {
  const labels = host.replace(/\.$/, '').split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join('.');
    if (has(sites, name)) return name;
  }
  return null;
}
