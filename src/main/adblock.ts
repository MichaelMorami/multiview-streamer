import { readFile, stat, writeFile } from 'node:fs/promises';
import { FiltersEngine, Request } from '@ghostery/adblocker';
import type { OnBeforeRequestListenerDetails } from 'electron';
import { ORDINARY, usableRules } from '../shared/rules';

/** Public lists of advert addresses. They are fetched rather than bundled, to stay current. */
const LISTS = [
  'thirdparties/easylist.txt',
  'filters/filters.min.txt',
  'filters/quick-fixes.min.txt',
  'filters/unbreak.min.txt',
].map((path) => `https://raw.githubusercontent.com/uBlockOrigin/uAssetsCDN/main/${path}`);
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/** Any page, for trying the rules out. */
const PAGE = 'https://page.example/';

type RequestType = Parameters<typeof Request.fromRawDetails>[0]['type'];

function isAdvert(engine: FiltersEngine, url: string, type: RequestType, page: string): boolean {
  return engine.match(Request.fromRawDetails({ url, type, sourceUrl: page })).match;
}

/** Knows which requests are for adverts. Until it has its lists, it lets everything through. */
export class AdBlocker {
  private engine: FiltersEngine | undefined;

  constructor(
    private readonly file: string,
    private readonly lists = LISTS,
  ) {}

  /** Uses the saved lists at once, then keeps them fresh for as long as the app runs. */
  async start(): Promise<void> {
    let age = Number.POSITIVE_INFINITY;
    try {
      this.engine = FiltersEngine.deserialize(await readFile(this.file));
      age = Date.now() - (await stat(this.file)).mtimeMs;
    } catch {
      // The first start, or saved by another version of the engine: fetch them again.
    }
    if (age < MAX_AGE_MS) this.updateIn(MAX_AGE_MS - age);
    else await this.update();
  }

  blocks({ url, resourceType, initiatorOrigin }: OnBeforeRequestListenerDetails): boolean {
    // A page that the user opened is never an advert, and without a source there is no context.
    if (!this.engine || resourceType === 'mainFrame' || !initiatorOrigin) return false;
    return isAdvert(this.engine, url, resourceType, initiatorOrigin);
  }

  private updateIn(delay: number): void {
    setTimeout(() => void this.update(), delay).unref();
  }

  private async update(): Promise<void> {
    try {
      const texts = await Promise.all(
        this.lists.map(async (url) => {
          const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
          if (!response.ok) throw new Error(`${url}: ${response.status}`);
          return response.text();
        }),
      );
      // Only addresses are used. Rules that restyle pages or run scripts in them are left out.
      const rules = usableRules(texts.join('\n'));
      const engine = FiltersEngine.parse(rules, { loadCosmeticFilters: false });
      const wrong = ORDINARY.find(({ url, type }) => isAdvert(engine, url, type, PAGE));
      if (wrong) throw new Error(`The rules would block ${wrong.url}`);
      this.engine = engine;
      this.updateIn(MAX_AGE_MS);
      await writeFile(this.file, engine.serialize());
    } catch (error) {
      console.error('Could not update the advert lists:', error);
      if (!this.engine) this.updateIn(RETRY_MS);
      else this.updateIn(MAX_AGE_MS);
    }
  }
}
