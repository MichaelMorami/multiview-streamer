import { FiltersEngine, Request } from '@ghostery/adblocker';
import type { OnBeforeRequestListenerDetails } from 'electron';
import { ORDINARY } from '../shared/rules';
import { compile } from './compile';
import { keepFresh } from './list';

/** Public lists of advert addresses. They are fetched rather than bundled, to stay current. */
const LISTS = [
  'thirdparties/easylist.txt',
  'filters/filters.min.txt',
  'filters/quick-fixes.min.txt',
  'filters/unbreak.min.txt',
].map((path) => `https://raw.githubusercontent.com/uBlockOrigin/uAssetsCDN/main/${path}`);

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

  start(): Promise<void> {
    return keepFresh({
      name: 'advert lists',
      file: this.file,
      urls: this.lists,
      compile: (texts) => compile('adverts', texts),
      load: (compiled) => {
        const engine = FiltersEngine.deserialize(compiled);
        const wrong = ORDINARY.find(({ url, type }) => isAdvert(engine, url, type, PAGE));
        if (wrong) throw new Error(`The rules would block ${wrong.url}`);
        this.engine = engine;
      },
    });
  }

  blocks({ url, resourceType, initiatorOrigin }: OnBeforeRequestListenerDetails): boolean {
    // A page that the user opened is never an advert, and without a source there is no context.
    if (!this.engine || resourceType === 'mainFrame' || !initiatorOrigin) return false;
    return isAdvert(this.engine, url, resourceType, initiatorOrigin);
  }
}
