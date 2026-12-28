import { join } from 'node:path';
import {
  type BrowserWindow,
  type Session,
  screen,
  systemPreferences,
  View,
  type WebContents,
  WebContentsView,
  type WebPreferences,
} from 'electron';
import type { PanelInfo, TileConfig } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { DEFAULT_PANEL, type PanelSettings, panelRect } from '../shared/panel';
import { Tile } from './tile';

/** Both are drawn by panel.html, around the site. */
const BAR_HEIGHT = 30;
const HANDLE_WIDTH = 6;
/** A page to read, not to listen to. Its helper is never told to do anything, so this stays unused there. */
const SILENT: TileConfig = { fill: false, audible: false, volume: 1, stallMs: 0, stillMs: 0 };

const WATCH_MS = 40;
/** The panel comes out when the pointer rests this close to the side of the window, for this long. */
const EDGE = 4;
const REST_MS = 160;
/** It goes in when the pointer has been this far from it for this long. */
const MARGIN = 16;
const AWAY_MS = 120;
const SLIDE_MS = 160;
const SLIDE_IN_MS = 110;
const FRAME_MS = 16;
/** The mark that shows where the hidden panel is. It stands out more when the pointer is near. */
const HINT = { width: 14, height: 68 };
const NEAR = 60;

export interface PanelHost {
  preferences: WebPreferences;
  session: Session;
  /** Whether the panel may come out now. */
  free(): boolean;
  changed(): void;
  guard(contents: WebContents): void;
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
  private near = false;
  private header: WebContentsView | undefined;
  private tile: Tile | undefined;
  private url = '';
  private settings = DEFAULT_PANEL;
  /** What the window has for the streams and the panel together. */
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  /** The width while the user drags the edge. It becomes a setting at the end. */
  private dragged: number | undefined;
  private out = false;
  /** How much of it is in view, from 0 to 1. */
  private slid = 0;
  private slider: NodeJS.Timeout | undefined;
  private readonly watcher: NodeJS.Timeout;
  /** The user is typing a link, so it stays wherever the pointer is. */
  private held = false;
  private visited = false;
  private restingSince = 0;
  private awaySince = 0;
  /** After it goes in, the pointer has to leave the edge before it comes out again. */
  private armed = true;

  constructor(
    private readonly window: BrowserWindow,
    private readonly host: PanelHost,
  ) {
    this.hint = this.page('hint.html');
    // It lies over the picture.
    this.hint.setBackgroundColor('#00000000');
    this.window.contentView.addChildView(this.hint);
    this.watcher = setInterval(() => this.watch(), WATCH_MS);
  }

  /** The app's own pages: the one around the site, and the mark at the edge. */
  get pages(): WebContents[] {
    return [this.hint, this.header].flatMap((view) => view?.webContents ?? []);
  }

  /** Whether this is the site in the panel. */
  holds(contents: WebContents): boolean {
    return this.tile?.view.webContents === contents;
  }

  get info(): PanelInfo {
    const { tile, settings } = this;
    return {
      out: this.out,
      near: this.near,
      pinned: settings.pinned,
      page: tile
        ? {
            url: this.url,
            title: tile.title,
            status: tile.status,
            blockedUrl: tile.blockedUrl,
            canGoBack: tile.contents.navigationHistory.canGoBack(),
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
    if (settings.pinned && !this.out) this.show(false);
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
    if (this.out) return;
    this.load();
    this.out = true;
    this.visited = !focus;
    this.awaySince = 0;
    this.raise();
    if (focus) (this.tile?.contents ?? this.header?.webContents)?.focus();
    this.slide();
    this.host.changed();
  }

  hide(): void {
    if (!this.out) return;
    this.out = false;
    this.held = false;
    this.armed = false;
    if ([this.header?.webContents, this.tile?.contents].some((c) => c?.isFocused())) {
      this.window.webContents.focus();
    }
    this.slide();
    this.host.changed();
  }

  get isOut(): boolean {
    return this.out;
  }

  /** Back on top, after something else was added to the window. */
  raise(): void {
    // Not over the layer for dragging, which is there while the panel may not come out.
    if (this.out) this.window.contentView.addChildView(this.view);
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
    this.tile = new Tile(url, this.host.session, SILENT, events, typed);
    this.view.addChildView(this.tile.view);
    this.draw();
    this.host.changed();
  }

  back(): void {
    this.tile?.contents.navigationHistory.goBack();
  }

  reload(): void {
    this.tile?.reload();
  }

  followBlocked(url: string): void {
    this.tile?.followBlocked(url);
  }

  close(): void {
    clearInterval(this.watcher);
    clearInterval(this.slider);
    this.tile?.close();
    for (const page of this.pages) page.close();
  }

  /** One of the app's own pages. */
  private page(file: string): WebContentsView {
    const view = new WebContentsView({ webPreferences: this.host.preferences });
    this.host.guard(view.webContents);
    void view.webContents.loadFile(join(__dirname, file));
    return view;
  }

  private load(): void {
    if (!this.header) {
      this.header = this.page('panel.html');
      this.header.setBackgroundColor('#14171c');
      this.view.addChildView(this.header, 0);
    }
    if (!this.tile && this.settings.url) this.open(this.settings.url);
  }

  private draw(): void {
    const { x, y, width, height } = this.rect;
    this.hint.setVisible(!this.out);
    this.hint.setBounds({
      ...HINT,
      x: x + width - HINT.width,
      y: Math.round(y + (height - HINT.height) / 2),
    });
    this.view.setBounds({ x: Math.round(x + width * (1 - this.slid)), y, width, height });
    this.header?.setBounds({ x: 0, y: 0, width, height });
    this.tile?.setRect({
      x: HANDLE_WIDTH,
      y: BAR_HEIGHT,
      width: width - HANDLE_WIDTH,
      height: Math.max(0, height - BAR_HEIGHT),
    });
  }

  private slide(): void {
    clearInterval(this.slider);
    const goal = this.out ? 1 : 0;
    const still =
      this.settings.pinned || systemPreferences.getAnimationSettings().prefersReducedMotion;
    const from = this.slid;
    const start = Date.now();
    const duration = this.out ? SLIDE_MS : SLIDE_IN_MS;
    const step = () => {
      const time = still ? 1 : Math.min(1, (Date.now() - start) / duration);
      this.slid = from + (goal - from) * (1 - (1 - time) ** 3);
      if (time === 1) {
        clearInterval(this.slider);
        if (!this.out) {
          this.window.contentView.removeChildView(this.view);
          this.raise();
        }
      }
      this.draw();
    };
    if (!still) this.slider = setInterval(step, FRAME_MS);
    step();
  }

  /** The streams keep pointer events to themselves, so look where the pointer is. */
  private watch(): void {
    if (this.window.isDestroyed() || !this.window.isVisible() || this.settings.pinned) return;
    const pointer = screen.getCursorScreenPoint();
    const bounds = this.window.getContentBounds();
    const { area } = this;
    const [x, y] = [pointer.x - bounds.x, pointer.y - bounds.y];
    const level = y >= area.y && y < area.y + area.height;
    const right = area.x + area.width;
    const now = Date.now();
    const near = !this.out && level && x >= right - NEAR && x < right;
    if (near !== this.near) {
      this.near = near;
      this.host.changed();
    }
    if (!this.out) {
      const resting = level && x >= right - EDGE && x < right;
      if (!resting) this.armed = true;
      if (!resting || !this.armed || !this.host.free()) {
        this.restingSince = 0;
        return;
      }
      this.restingSince ||= now;
      if (now - this.restingSince >= REST_MS) this.show(false);
      return;
    }
    this.restingSince = 0;
    if (level && x >= this.rect.x - MARGIN && x < right) {
      this.visited = true;
      this.awaySince = 0;
      return;
    }
    // Opened with the keyboard, it waits until the pointer has been there.
    if (!this.visited || this.held || this.dragged !== undefined) {
      this.awaySince = 0;
      return;
    }
    this.awaySince ||= now;
    if (now - this.awaySince >= AWAY_MS) this.hide();
  }
}
