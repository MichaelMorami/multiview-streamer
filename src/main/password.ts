import {
  type BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  type WebContents,
  type WebFrameMain,
} from 'electron';
import { siteName } from '../shared/site';
import { hostname, isWebUrl } from '../shared/url';

export interface PasswordHost {
  /** Whether the user never wants to be asked about this site. */
  always(key: string): boolean;
  trust(key: string): void;
  windowOf(contents: WebContents): BrowserWindow | undefined;
}

/** What is remembered about a page. Without encryption, others can pretend to be the site. */
const keyOf = (page: string) => `${page.startsWith('https:') ? '' : 'http://'}${siteName(page)}`;

/** The page that a field belongs to. Frames without an address of their own belong to their parent. */
function pageOf(frame: WebFrameMain | null): string | null {
  for (let at = frame; at; at = at.parent) if (isWebUrl(at.url)) return at.url;
  return null;
}

/** Asks the user to check the address before a password goes into a page. */
export class PasswordGuard {
  /** What the user allowed this time: the sites of fields, in a tile that shows the site `top`. */
  private readonly allowed = new Map<WebContents, { top: string; sites: Set<string> }>();
  private asking = false;

  constructor(private readonly host: PasswordHost) {}

  knows({ sender, senderFrame }: IpcMainInvokeEvent): boolean {
    const page = pageOf(senderFrame);
    return !!page && this.isAllowed(sender, keyOf(page));
  }

  async ask({ sender, senderFrame }: IpcMainInvokeEvent): Promise<boolean> {
    const page = pageOf(senderFrame);
    const window = this.host.windowOf(sender);
    if (!page || !window || this.asking) return false;
    const site = siteName(page);
    const key = keyOf(page);
    if (this.isAllowed(sender, key)) return true;
    const top = sender.getURL();
    const host = hostname(page) ?? site;
    this.asking = true;
    try {
      // A window of the system, because a page could draw anything inside its tile.
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        message: `Do you trust ${site} with passwords or card details?`,
        detail: [
          `The address is ${host}. Read it letter by letter: a fake sign-in page can look exactly like the real one.`,
          ...(host === hostname(top) ? [] : [`It is shown inside a page of ${hostname(top)}.`]),
          ...(page.startsWith('https:')
            ? []
            : ['The connection is not encrypted, so others could read what you type.']),
        ].join('\n\n'),
        buttons: ["Don't Type Here", 'Allow This Time', `Never Ask Again for ${site}`],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      // The page may have gone somewhere else in the meantime.
      if (response === 0 || sender.isDestroyed() || pageOf(senderFrame) !== page) return false;
      if (response === 2) this.host.trust(key);
      else this.allow(sender, key);
      return true;
    } finally {
      this.asking = false;
    }
  }

  forget(): void {
    this.allowed.clear();
  }

  private isAllowed(contents: WebContents, key: string): boolean {
    const known = this.allowed.get(contents);
    const here = known?.top === siteName(contents.getURL()) && known.sites.has(key);
    return here || this.host.always(key);
  }

  private allow(contents: WebContents, key: string): void {
    const top = siteName(contents.getURL());
    const known = this.allowed.get(contents);
    if (known?.top === top) known.sites.add(key);
    else {
      if (!known) contents.once('destroyed', () => this.allowed.delete(contents));
      this.allowed.set(contents, { top, sites: new Set([key]) });
    }
  }
}
