import { join } from 'node:path';
import { type Session, type WebContents, WebContentsView, type WebFrameMain } from 'electron';
import type { TileConfig, TileHealth, TileStatus } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { retryDelay, stillWait } from '../shared/retry';
import { isSameSite } from '../shared/site';
import { hostOf, isWebUrl } from '../shared/url';

/** A stream that has played this long is healthy, so its retry count starts over. */
const HEALTHY_MS = 60_000;
/** Chromium's code for a load that was replaced or cancelled, which is not a failure. */
const ERR_ABORTED = -3;
/** The app itself refused the page. It does that only for sites on the list of dangerous ones. */
const ERR_BLOCKED_BY_CLIENT = -20;
/** Longer addresses are not remembered. A page can change its own as often as it likes. */
const MAX_URL = 8_192;

export interface TileEvents {
  changed(): void;
  navigated(url: string): void;
  /** The page closed its own view, which cannot be used again. */
  gone(): void;
}

/** One stream: a locked-down browser view plus the logic that keeps it alive. */
export class Tile {
  readonly view: WebContentsView;
  title: string;
  status: TileStatus = 'loading';
  blockedPopups = 0;
  blockedUrl: string | null = null;
  rect: Rect = { x: 0, y: 0, width: 0, height: 0 };

  private url: string;
  private config: TileConfig;
  private attempt = 0;
  private retryTimer: NodeJS.Timeout | undefined;
  private playingSince = 0;
  private stillReloads = 0;
  private stillReloadAt = 0;
  private loadFailed = false;
  /** The address on a dangerous site that the app did not open. */
  refused = '';
  /** The address that the app itself is loading. Until it arrives, the old page is still there. */
  private wanted = '';
  private closed = false;
  /** The next page that starts to load is one from the history. */
  private stepping = false;
  /** The user went back while a page was on its way. It can still arrive, if it was too late to stop it. */
  private leftBehind = false;
  /** The page being loaded is one that the user typed, and a short link may lead to another site. */
  private typed: boolean;

  constructor(
    url: string,
    session: Session,
    config: TileConfig,
    private readonly events: TileEvents,
    typed = false,
  ) {
    this.typed = typed;
    this.url = url;
    this.title = hostOf(url);
    this.config = config;
    this.view = new WebContentsView({
      webPreferences: {
        session,
        preload: join(__dirname, 'tile-preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Players often sit in nested frames, and the page helper has to reach them. In a
        // sandboxed page this loads the preload there; it does not give frames Node access.
        nodeIntegrationInSubFrames: true,
        disableDialogs: true,
        disableHtmlFullscreenWindowResize: true,
        // A file dialog of the system looks as if the app is asking.
        disableBlinkFeatures: 'FileSystemAccessLocal',
        autoplayPolicy: 'no-user-gesture-required',
        backgroundThrottling: false,
        spellcheck: false,
      },
    });
    this.view.setBackgroundColor('#000000');
    this.guard();
    this.watch();
    this.load();
  }

  get contents(): WebContents {
    return this.view.webContents;
  }

  getConfig(): TileConfig {
    return this.config;
  }

  configure(config: TileConfig): void {
    const old = this.config;
    if (JSON.stringify(old) === JSON.stringify(config)) return;
    this.config = config;
    this.contents.setAudioMuted(!config.audible);
    this.broadcast('tile:config', config);
  }

  /** Turns the site's own mute off, for a stream the user has just chosen to hear. */
  unmute(): void {
    this.broadcast('tile:unmute');
  }

  setRect(rect: Rect): void {
    this.rect = rect;
    this.view.setBounds(rect);
  }

  /** Goes to a page of the user's choice. */
  open(url: string, typed: boolean): void {
    this.url = url;
    this.typed = typed;
    this.reload();
  }

  /** The user asked for a fresh start. */
  reload(): void {
    this.attempt = 0;
    this.blockedPopups = 0;
    this.blockedUrl = null;
    this.load();
  }

  /** Whether there is a page before (-1) or after (1) this one. */
  canStep(by: -1 | 1): boolean {
    if (this.closed) return false;
    const { navigationHistory } = this.contents;
    if (by === 1) return navigationHistory.canGoForward();
    return this.isWaiting() || navigationHistory.canGoBack();
  }

  /** Goes back (-1) or forward (1) in the history of this tile. */
  step(by: -1 | 1): void {
    if (!this.canStep(by)) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.attempt = 0;
    this.playingSince = 0;
    this.blockedPopups = 0;
    this.blockedUrl = null;
    this.loadFailed = false;
    if (by === -1 && this.isWaiting()) {
      // The page before is still there, at most hidden.
      this.leftBehind = this.status === 'loading';
      this.contents.stop();
      this.typed = false;
      this.wanted = '';
      this.status = 'ready';
      this.applyVisibility();
      this.remember(this.arrived);
      this.events.changed();
      return;
    }
    this.stepping = true;
    if (by === 1) this.contents.navigationHistory.goForward();
    else this.contents.navigationHistory.goBack();
  }

  /** The address of the page that is there now, also while another one loads. */
  private get arrived(): string {
    const { navigationHistory } = this.contents;
    return navigationHistory.getEntryAtIndex(navigationHistory.getActiveIndex())?.url ?? '';
  }

  /** Whether the page that is still there makes room for one that has not come: the app asks first, or it loads. */
  private isWaiting(): boolean {
    const { arrived } = this;
    if (!isWebUrl(arrived)) return false;
    const loading = this.typed && this.wanted !== '' && this.wanted !== arrived;
    return this.status === 'asking' || (loading && this.status === 'loading');
  }

  /** The user wants a refused page after all. */
  openAnyway(): void {
    if (this.status === 'dangerous') this.open(this.refused, false);
  }

  /** `seen` is the address that the user agreed to. The page may have asked for another since. */
  followBlocked(seen: string): void {
    if (!this.blockedUrl || this.blockedUrl !== seen) return;
    this.url = this.blockedUrl;
    this.reload();
  }

  onHealth(health: TileHealth): void {
    if (health === 'stalled') {
      this.playingSince = 0;
      this.scheduleRetry();
      return;
    }
    if (health === 'still') {
      this.playingSince = 0;
      if (this.retryTimer || Date.now() - this.stillReloadAt < stillWait(this.stillReloads)) return;
      this.stillReloads++;
      this.stillReloadAt = Date.now();
      this.load();
      return;
    }
    this.playingSince ||= Date.now();
    if (Date.now() - this.playingSince > HEALTHY_MS) {
      this.attempt = 0;
      this.stillReloads = 0;
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.contents.close({ waitForBeforeUnload: false });
  }

  private load(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.stepping = false;
    this.loadFailed = false;
    this.playingSince = 0;
    this.status = 'loading';
    this.contents.setAudioMuted(!this.config.audible);
    // Failures arrive through did-fail-load, which also covers later navigations.
    this.wanted = this.url;
    this.contents.loadURL(this.url).catch(() => {});
    this.events.changed();
  }

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    const delay = retryDelay(this.attempt);
    if (delay === null) {
      this.status = 'failed';
    } else {
      this.attempt++;
      this.status = 'reconnecting';
      this.retryTimer = setTimeout(() => this.retry(), delay);
    }
    this.events.changed();
  }

  /** After a dead link, this is the page with the link. It is behind the dead one, not a new step after it. */
  private retry(): void {
    const { navigationHistory } = this.contents;
    const before = navigationHistory.getActiveIndex() - 1;
    const linked =
      before >= 0 &&
      this.contents.getURL() !== this.url &&
      navigationHistory.getEntryAtIndex(before)?.url === this.url;
    if (!linked) {
      this.load();
      return;
    }
    this.retryTimer = undefined;
    this.loadFailed = false;
    this.playingSince = 0;
    this.stepping = true;
    navigationHistory.goToIndex(before);
  }

  private broadcast(channel: string, ...args: unknown[]): void {
    if (this.closed || this.contents.isDestroyed()) return;
    let frames: WebFrameMain[] = [];
    try {
      frames = this.contents.mainFrame.framesInSubtree;
    } catch {
      // The page has crashed. It gets everything when it is loaded again.
    }
    for (const frame of frames) {
      try {
        frame.send(channel, ...args);
      } catch {
        // The frame went away between listing and sending; its successor asks for the config itself.
      }
    }
  }

  /** Keeps the page inside its tile. */
  private guard(): void {
    const wc = this.contents;
    wc.setWindowOpenHandler(({ url }) => {
      if (this.isBrowsing(url)) {
        // Not from within the handler, which has to answer before the page can go away.
        setImmediate(() => {
          if (!this.closed) wc.loadURL(url).catch(() => {});
        });
        return { action: 'deny' };
      }
      this.blockedPopups++;
      this.events.changed();
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event) => {
      if (event.isMainFrame && !isSameSite(event.url, wc.getURL())) this.askFirst(event);
    });
    // The site's own server can send the tile on as well, which the event above does not tell.
    wc.on('will-redirect', (event) => {
      if (!event.isMainFrame || this.typed || isSameSite(event.url, this.wanted || wc.getURL()))
        return;
      this.askFirst(event);
    });
    wc.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || /^(https?|about|blob|data):/i.test(event.url)) return;
      event.preventDefault();
    });
    // Pages may not hold the tile open with "are you sure you want to leave?".
    wc.on('will-prevent-unload', (event) => event.preventDefault());
  }

  private askFirst(event: { url: string; preventDefault(): void }): void {
    event.preventDefault();
    if (isWebUrl(event.url)) this.blockedUrl = event.url;
    if (this.wanted && this.blockedUrl) {
      // There is no page to show, so the question takes its place.
      this.wanted = '';
      this.status = 'asking';
      this.loadFailed = true;
      this.applyVisibility();
    }
    this.events.changed();
  }

  /**
   * Whether a request for a new window looks like following a link: to another page of the same site,
   * before any video plays. Sites often open their matches that way.
   */
  private isBrowsing(url: string): boolean {
    const current = this.contents.getURL();
    const page = (link: string) => link.replace(/#.*/, '');
    return (
      !this.playingSince && isWebUrl(url) && isSameSite(url, current) && page(url) !== page(current)
    );
  }

  private watch(): void {
    const wc = this.contents;
    wc.on('page-title-updated', (_event, title) => {
      this.title = title;
      this.events.changed();
    });
    wc.on('destroyed', () => {
      if (this.closed) return;
      // Without this, a reload that was planned would find no page to load.
      this.closed = true;
      clearTimeout(this.retryTimer);
      this.events.gone();
    });
    // Only here is it known which page a step in the history leads to: the engine skips those that
    // sent the user on by themselves. If it does not load, it is the one to try again.
    wc.on('did-start-navigation', ({ url, isMainFrame, isSameDocument }) => {
      if (!isMainFrame) return;
      if (!isSameDocument) this.leftBehind = false;
      if (!this.stepping) return;
      this.stepping = false;
      this.typed = false;
      this.url = url;
      this.status = isSameDocument ? 'ready' : 'loading';
      if (!isSameDocument) this.wanted = url;
      this.events.changed();
    });
    wc.on('did-navigate', (_event, url, code) => {
      if (this.leftBehind) {
        this.leftBehind = false;
        this.step(-1);
        return;
      }
      this.typed = false;
      this.wanted = '';
      if (code >= 500) {
        this.loadFailed = true;
        this.scheduleRetry();
      } else {
        // Shown from here on, because pages with a player often never finish loading.
        this.status = 'ready';
        this.remember(url);
        this.events.changed();
      }
      this.applyVisibility();
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.remember(url);
    });
    wc.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED) return;
      this.loadFailed = true;
      if (code === ERR_BLOCKED_BY_CLIENT) {
        this.refuse(url);
        return;
      }
      this.scheduleRetry();
      this.applyVisibility();
    });
    wc.on('render-process-gone', (_event, details) => {
      if (this.closed || details.reason === 'clean-exit') return;
      this.loadFailed = true;
      this.scheduleRetry();
      this.applyVisibility();
    });
    wc.on('unresponsive', () => this.scheduleRetry());
  }

  private refuse(url: string): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.status = 'dangerous';
    this.refused = url;
    this.applyVisibility();
    this.events.changed();
  }

  /** A dead page is hidden so that the placeholder behind it can say what is going on. */
  private applyVisibility(): void {
    this.view.setVisible(!this.loadFailed);
  }

  private remember(url: string): void {
    if (!isWebUrl(url) || url.length > MAX_URL) return;
    this.url = url;
    this.events.navigated(url);
  }
}
