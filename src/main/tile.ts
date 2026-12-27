import { join } from 'node:path';
import { type Session, type WebContents, WebContentsView } from 'electron';
import type { TileConfig, TileHealth, TileStatus } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { retryDelay, stillWait } from '../shared/retry';
import { hostOf, isSameSite, isWebUrl } from '../shared/url';

/** A stream that has played this long is healthy, so its retry count starts over. */
const HEALTHY_MS = 60_000;
/** Chromium's code for a load that was replaced or cancelled, which is not a failure. */
const ERR_ABORTED = -3;

export interface TileEvents {
  changed(): void;
  navigated(url: string): void;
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
  private closed = false;

  constructor(
    url: string,
    session: Session,
    config: TileConfig,
    private readonly events: TileEvents,
  ) {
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
  open(url: string): void {
    this.url = url;
    this.reload();
  }

  /** The user asked for a fresh start. */
  reload(): void {
    this.attempt = 0;
    this.blockedPopups = 0;
    this.blockedUrl = null;
    this.load();
  }

  followBlocked(): void {
    if (!this.blockedUrl) return;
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
    this.loadFailed = false;
    this.playingSince = 0;
    this.status = 'loading';
    this.contents.setAudioMuted(!this.config.audible);
    // Failures arrive through did-fail-load, which also covers later navigations.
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
      this.retryTimer = setTimeout(() => this.load(), delay);
    }
    this.events.changed();
  }

  private broadcast(channel: string, ...args: unknown[]): void {
    if (this.closed || this.contents.isDestroyed()) return;
    for (const frame of this.contents.mainFrame.framesInSubtree) {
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
      if (!event.isMainFrame || isSameSite(event.url, wc.getURL())) return;
      event.preventDefault();
      if (isWebUrl(event.url)) this.blockedUrl = event.url;
      this.events.changed();
    });
    wc.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || /^(https?|about|blob|data):/i.test(event.url)) return;
      event.preventDefault();
    });
    // Pages may not hold the tile open with "are you sure you want to leave?".
    wc.on('will-prevent-unload', (event) => event.preventDefault());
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
    wc.on('did-navigate', (_event, url, code) => {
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
    wc.on('did-fail-load', (_event, code, _text, _url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED) return;
      this.loadFailed = true;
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

  /** A dead page is hidden so that the placeholder behind it can say what is going on. */
  private applyVisibility(): void {
    this.view.setVisible(!this.loadFailed);
  }

  private remember(url: string): void {
    if (!isWebUrl(url)) return;
    this.url = url;
    this.events.navigated(url);
  }
}
