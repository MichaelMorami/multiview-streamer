import { readFile, stat, writeFile } from 'node:fs/promises';
import { listedSite, parseSites } from '../shared/danger';
import { ORDINARY } from '../shared/rules';
import { hostname } from '../shared/url';

/** HaGeZi's Threat Intelligence Feeds, medium: malware, phishing and scams. Fetched, not bundled. */
const LIST = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.medium.txt';
/** It has about 260,000. Far fewer means that something went wrong with it. */
const FEWEST = 50_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/** Knows sites that are reported as dangerous. Until it has its list, it lets everything through. */
export class DangerList {
  private sites: ReadonlySet<string> = new Set();
  /** Listed sites that the user opened anyway, until the app closes. */
  private readonly excused = new Set<string>();

  constructor(
    private readonly file: string,
    private readonly list = LIST,
    private readonly fewest = list === LIST ? FEWEST : 1,
  ) {}

  async start(): Promise<void> {
    let age = Number.POSITIVE_INFINITY;
    try {
      this.sites = this.read(await readFile(this.file, 'utf8'));
      age = Date.now() - (await stat(this.file)).mtimeMs;
    } catch {
      // The first start: there is no list yet.
    }
    if (age < MAX_AGE_MS) this.updateIn(MAX_AGE_MS - age);
    else await this.update();
  }

  blocks(url: string): boolean {
    const site = this.siteOf(url);
    return !!site && !this.excused.has(site);
  }

  excuse(url: string): void {
    const site = this.siteOf(url);
    if (site) this.excused.add(site);
  }

  private siteOf(url: string): string | null {
    const host = hostname(url);
    return host ? listedSite(this.sites, host) : null;
  }

  private read(text: string): Set<string> {
    const sites = parseSites(text);
    if (sites.size < this.fewest) throw new Error(`Only ${sites.size} sites are listed`);
    const wrong = ORDINARY.find(({ url }) => listedSite(sites, new URL(url).hostname));
    if (wrong) throw new Error(`The list would block ${wrong.url}`);
    return sites;
  }

  private updateIn(delay: number): void {
    setTimeout(() => void this.update(), delay).unref();
  }

  private async update(): Promise<void> {
    try {
      const response = await fetch(this.list, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${this.list}: ${response.status}`);
      const text = await response.text();
      this.sites = this.read(text);
      this.updateIn(MAX_AGE_MS);
      await writeFile(this.file, text);
    } catch (error) {
      console.error('Could not update the list of dangerous sites:', error);
      this.updateIn(this.sites.size > 0 ? MAX_AGE_MS : RETRY_MS);
    }
  }
}
