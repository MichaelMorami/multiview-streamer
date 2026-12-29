import { listedSite, parseSites } from '../shared/danger';
import { ORDINARY } from '../shared/rules';
import { hostname } from '../shared/url';
import { keepFresh } from './list';

/** HaGeZi's Threat Intelligence Feeds, medium: malware, phishing and scams. Fetched, not bundled. */
const LIST = 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.medium.txt';
/** It has about 260,000. Far fewer means that something went wrong with it. */
const FEWEST = 50_000;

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

  start(): Promise<void> {
    return keepFresh({
      name: 'list of dangerous sites',
      file: this.file,
      urls: [this.list],
      load: (saved) => {
        this.sites = this.read(saved.toString());
      },
      use: ([text = '']) => {
        this.sites = this.read(text);
        return text;
      },
    });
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
}
