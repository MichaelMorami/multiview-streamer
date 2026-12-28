/** Reads the names from a list with a site per line, written as ||name^. Leaves out anything else. */
export function parseSites(list: string): Set<string> {
  const sites = new Set<string>();
  for (const line of list.split('\n')) {
    const name = /^\|\|([a-z\d-]+(?:\.[a-z\d-]+)+)\^\s*$/.exec(line)?.[1];
    if (name) sites.add(name);
  }
  return sites;
}

/** The listed site that a host is, or belongs to. */
export function listedSite(sites: ReadonlySet<string>, host: string): string | null {
  const labels = host.replace(/\.$/, '').split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join('.');
    if (sites.has(name)) return name;
  }
  return null;
}
