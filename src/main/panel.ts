import {
  type BrowserWindow,
  type Session,
  View,
  type WebContents,
  type WebContentsView,
} from 'electron';
import type { PanelInfo, TileConfig } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { DEFAULT_PANEL, type PanelSettings, panelRect } from '../shared/panel';
import { Drawer } from './drawer';
import { appPage, type PageHost } from './page';
import { Tile } from './tile';

/** Both are drawn by panel.html, around the site. */
const BAR_HEIGHT = 30;
const HANDLE_WIDTH = 6;
/** A page to read, not to listen to. Its helper is never told to do anything, so this stays unused there. */
const SILENT: TileConfig = { fill: false, audible: false, volume: 1, stallMs: 0, stillMs: 0 };

/** The mark that shows where the hidden panel is. */
const HINT = { width: 14, height: 68 };

export interface PanelHost extends PageHost {
  session(): Session;
  /** Whether the panel may come out now. */
  free(): boolean;
  changed(): void;
  /** It has a new tile. */
  made(tile: Tile): void;
  /** A page that the app opened here says what it is called. */
  named(url: string, title: string): void;
}

/**
 * A page at the right side of one screen, which behaves like the Dock: it slides out when the
 * pointer rests at the edge and goes in when the pointer leaves, or it stays open. While hidden, it
 * stays loaded and keeps its place. The page is as locked down as a stream, because it is a tile too.
 * No site is loaded before it first comes out.
 */
export class StatsPanel {
  private readonly view = new View();
  private readonly hint: WebContentsView;
  private readonly drawer: Drawer;
  private header: WebContentsView | undefined;
  private tile: Tile | undefined;
  private url = '';
  /** The user's pages show, over the page that is open. */
  private starting = false;
  /** The page that the app is opening. */
  private opening: string | null = null;
  private settings = DEFAULT_PANEL;
  /** What the window has for the streams and the panel together. */
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  /** The width while the user drags the edge. It becomes a setting at the end. */
  private dragged: number | undefined;
  /** The user is typing a link, so it stays wherever the pointer is. */
  private held = false;

  constructor(
    private readonly window: BrowserWindow,
    private readonly host: PanelHost,
  ) {
    this.hint = appPage(host, 'hint.html');
    this.window.contentView.addChildView(this.hint);
    this.drawer = new Drawer(window, {
      place: () => ({ edge: 'right', area: this.area, depth: this.rect.width }),
      pinned: () => this.settings.pinned,
      free: host.free,
      held: () => this.held || this.dragged !== undefined,
      show: () => this.show(false),
      hide: () => this.hide(),
      draw: () => this.draw(),
      gone: () => {
        this.window.contentView.removeChildView(this.view);
        this.raise();
      },
      changed: host.changed,
    });
  }

  /** The app's own pages: the one around the site, and the mark at the edge. */
  get pages(): WebContents[] {
    return [this.hint, this.header].flatMap((view) => view?.webContents ?? []);
  }

  /** What the panel shows, once it has a page. */
  get current(): Tile | undefined {
    return this.tile;
  }

  /** Whether this is the site in the panel. */
  holds(contents: WebContents): boolean {
    return this.tile?.view.webContents === contents;
  }

  get info(): PanelInfo {
    const { tile, settings, drawer } = this;
    return {
      out: drawer.out,
      near: drawer.near,
      pinned: settings.pinned,
      start: !tile || this.starting,
      page: tile
        ? {
            url: this.url,
            title: tile.title,
            status: tile.status,
            blockedUrl: tile.blockedUrl,
            canGoBack: tile.canStep(-1),
          }
        : null,
    };
  }

  private get rect(): Rect {
    return panelRect(this.area, this.dragged ?? this.settings.width);
  }

  /** Gives the panel its space, and returns what is left for the streams. */
  place(area: Rect, settings: PanelSettings): Rect {
    this.area = area;
    this.settings = settings;
    if (settings.pinned && !this.isOut) this.show(false);
    this.draw();
    return this.room(area, settings);
  }

  /** What the panel leaves for the streams. Only an open one that stays takes any space. */
  room(area: Rect, settings: PanelSettings): Rect {
    if (!settings.pinned) return area;
    const { width } = panelRect(area, this.dragged ?? settings.width);
    return { ...area, width: area.width - width };
  }

  /** `focus` is for the keyboard. A pointer that only passes by must not take the keys away. */
  show(focus: boolean): void {
    if (this.isOut) return;
    this.load();
    this.drawer.open(focus);
    this.raise();
    const site = this.starting ? undefined : this.tile;
    if (focus) (site?.contents ?? this.header?.webContents)?.focus();
    this.host.changed();
  }

  hide(): void {
    if (!this.isOut) return;
    this.held = false;
    if ([this.header?.webContents, this.tile?.contents].some((c) => c?.isFocused())) {
      this.window.webContents.focus();
    }
    this.drawer.shut();
    this.host.changed();
  }

  get isOut(): boolean {
    return this.drawer.out;
  }

  /** Whether it lies over this place in the window. */
  covers(x: number, y: number): boolean {
    return this.isOut && x >= this.rect.x && y >= this.rect.y;
  }

  /** Back on top, after something else was added to the window. */
  raise(): void {
    // Not over the layer for dragging, which is there while the panel may not come out.
    if (this.isOut) this.window.contentView.addChildView(this.view);
    else if (this.host.free()) this.window.contentView.addChildView(this.hint);
  }

  hold(on: boolean): void {
    this.held = on;
  }

  /** While the user drags the edge, and `undefined` at the end. */
  drag(width: number | undefined): void {
    this.dragged = width;
  }

  /** `typed` when the user has just entered the link. */
  open(url: string, typed = false): void {
    this.url = url;
    this.opening = url;
    this.start(false);
    if (this.tile) {
      this.tile.open(url, typed);
      return;
    }
    const events = {
      changed: this.host.changed,
      navigated: (next: string) => {
        this.url = next;
        this.host.changed();
      },
      gone: () => {
        if (this.tile) this.view.removeChildView(this.tile.view);
        this.tile = undefined;
        this.host.changed();
      },
    };
    this.tile = new Tile(url, this.host.session(), SILENT, events, typed);
    this.host.made(this.tile);
    this.listen(this.tile.contents);
    this.view.addChildView(this.tile.view);
    this.draw();
    this.host.changed();
  }

  /** Shows the user's pages, or the open page again. That stays loaded meanwhile. */
  start(on: boolean): void {
    if (this.starting === on) return;
    this.starting = on;
    this.draw();
    this.host.changed();
  }

  /** Only the first page after a link was opened is the one that the user knows by that link. */
  private listen(contents: WebContents): void {
    let arrived: string | null = null;
    contents.on('did-navigate', () => {
      arrived = this.opening;
      this.opening = null;
    });
    contents.on('page-title-updated', (_event, title) => {
      if (arrived) this.host.named(arrived, title);
    });
  }

  /** Goes in and lets go of its page. The next time, it starts with the one in the settings. */
  forget(): void {
    this.hide();
    this.url = '';
    this.starting = false;
    if (!this.tile) return;
    this.view.removeChildView(this.tile.view);
    this.tile.close();
    this.tile = undefined;
  }

  back(): void {
    this.tile?.step(-1);
  }

  reload(): void {
    this.tile?.reload();
  }

  followBlocked(url: string): void {
    this.tile?.followBlocked(url);
  }

  close(): void {
    this.drawer.close();
    this.tile?.close();
    for (const page of this.pages) page.close();
  }

  private load(): void {
    if (!this.header) {
      this.header = appPage(this.host, 'panel.html');
      this.header.setBackgroundColor('#14171c');
      this.view.addChildView(this.header, 0);
    }
    if (!this.tile && this.settings.url) this.open(this.settings.url);
  }

  private draw(): void {
    const { x, y, width, height } = this.rect;
    this.hint.setVisible(!this.isOut);
    this.hint.setBounds({
      ...HINT,
      x: x + width - HINT.width,
      y: Math.round(y + (height - HINT.height) / 2),
    });
    this.view.setBounds({ x: Math.round(x + width * (1 - this.drawer.slid)), y, width, height });
    this.header?.setBounds({ x: 0, y: 0, width, height });
    this.tile?.view.setVisible(!this.starting);
    this.tile?.setRect({
      x: HANDLE_WIDTH,
      y: BAR_HEIGHT,
      width: width - HANDLE_WIDTH,
      height: Math.max(0, height - BAR_HEIGHT),
    });
  }
}
