import { nativeImage, type Session, type WebContents } from 'electron';
import { ICON_SIZE, mainHue, TAB_ICON_SIZE, toBitmap } from '../shared/icon';
import { siteName } from '../shared/site';
import { isWebUrl } from '../shared/url';

const MAX_BYTES = 512 * 1024;
/** Longer addresses are only plausible for icons that are written out in the address itself. */
const MAX_URL = 100_000;
const FETCH_MS = 10_000;
const READ_MS = 5_000;
/** A page can name as many icons as it likes, as often as it likes. */
const MAX_TRIES = 8;

/** The pages whose icons are being fetched, by the address of the icon. */
const asking = new Map<string, string>();

/** The page that a request for an icon was made for. */
export const pageOfIcon = (url: string): string | undefined => asking.get(url);

/**
 * The icon of the site that a stream is on. The page names it, so nothing about it is trusted: it is
 * fetched like any request of a page but without cookies, and read in the page's own sandbox.
 */
export class SiteIcon {
  /** As data addresses, made by the app from plain pixels: for the tab, and for the lists of sites. */
  image: { small: string; large: string; hue: number | null } | null = null;
  site = '';
  private tries = 0;
  /** What the page named while an earlier icon was still on its way. */
  private named: string[] = [];
  private busy = false;
  private lastId = 0;
  private answer: ((pixels: unknown) => void) | undefined;

  constructor(
    private readonly contents: WebContents,
    private readonly session: Session,
    private readonly changed: () => void,
  ) {
    contents.on('did-navigate', (_event, url) => {
      this.tries = 0;
      this.named = [];
      const site = isWebUrl(url) ? siteName(url) : '';
      if (site === this.site) return;
      this.site = site;
      if (!this.image) return;
      this.image = null;
      this.changed();
    });
    contents.on('page-favicon-updated', (_event, urls) => {
      // Many sites have one here too, for when none of those that they name works.
      const usual = this.site && new URL('/favicon.ico', contents.getURL()).href;
      this.named = [...new Set([...urls.slice(0, MAX_TRIES - 1), usual])];
      void this.look();
    });
  }

  /** The page helper has read an icon, or could not. */
  onRead(id: unknown, pixels: unknown): void {
    if (id === this.lastId) this.answer?.(pixels);
  }

  /** Takes the first icon that works. Later ones are ignored, because some sites blink with theirs. */
  private async look(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (!this.image && this.tries < MAX_TRIES) {
      const url = this.named.shift();
      if (url === undefined) break;
      this.tries++;
      const { site } = this;
      const image = await this.load(url).catch(() => null);
      // The tile may be on another site by now.
      if (!image || site !== this.site) continue;
      this.image = image;
      this.changed();
    }
    this.busy = false;
  }

  private async load(url: string): Promise<SiteIcon['image']> {
    if (url.length > MAX_URL || !(isWebUrl(url) || url.startsWith('data:image/'))) return null;
    const file = await this.fetch(url);
    if (!file || this.contents.isDestroyed()) return null;
    const pixels = await this.read(file);
    if (!(pixels instanceof Uint8Array)) return null;
    const bitmap = toBitmap(pixels);
    if (!bitmap) return null;
    const size = { width: ICON_SIZE, height: ICON_SIZE };
    const large = nativeImage.createFromBitmap(Buffer.from(bitmap), size);
    const small = large.resize({ width: TAB_ICON_SIZE, height: TAB_ICON_SIZE, quality: 'best' });
    return { small: small.toDataURL(), large: large.toDataURL(), hue: mainHue(pixels) };
  }

  private async fetch(url: string): Promise<{ bytes: Uint8Array; type: string } | null> {
    asking.set(url, this.contents.getURL());
    try {
      const signal = AbortSignal.timeout(FETCH_MS);
      const response = await this.session.fetch(url, { credentials: 'omit', signal });
      if (!response.ok || !response.body) return null;
      const parts: Uint8Array[] = [];
      let length = 0;
      for await (const part of response.body) {
        length += part.length;
        // Leaving the loop also ends the download.
        if (length > MAX_BYTES) return null;
        parts.push(part);
      }
      const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
      return { bytes: Buffer.concat(parts), type };
    } finally {
      asking.delete(url);
    }
  }

  private read({ bytes, type }: { bytes: Uint8Array; type: string }): Promise<unknown> {
    return new Promise((done) => {
      const id = ++this.lastId;
      const timer = setTimeout(done, READ_MS, null);
      this.answer = (pixels) => {
        clearTimeout(timer);
        done(pixels);
      };
      this.contents.mainFrame.send('tile:read-icon', id, bytes, type);
    });
  }
}
