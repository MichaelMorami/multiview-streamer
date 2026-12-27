import { join } from 'node:path';
import {
  type BrowserWindow,
  type Session,
  View,
  type WebContents,
  WebContentsView,
  type WebPreferences,
} from 'electron';
import type { PanelInfo, TileConfig } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { Tile } from './tile';

/** Sites show their phone layout at this width, which suits a tall and narrow space. */
const WIDTH = 420;
const HEADER_HEIGHT = 40;
/** A page to read, not to listen to. Its helper is never told to do anything, so this stays unused there. */
const SILENT: TileConfig = { fill: false, audible: false, volume: 1, stallMs: 0, stillMs: 0 };

/**
 * A page that slides over the right side of the streams for a quick look. While hidden, it stays
 * loaded and keeps its place. The page is as locked down as a stream, because it is a tile too.
 */
export class StatsPanel {
  shown = false;
  private readonly view = new View();
  private readonly header: WebContentsView;
  private tile: Tile | undefined;
  private url = '';

  constructor(
    private readonly window: BrowserWindow,
    preferences: WebPreferences,
    private readonly session: Session,
    private readonly changed: () => void,
  ) {
    this.header = new WebContentsView({ webPreferences: preferences });
    this.header.setBackgroundColor('#14171c');
    this.view.addChildView(this.header);
    void this.ui.loadFile(join(__dirname, 'panel.html'));
  }

  /** The app's own page around the site: its buttons, and what to do when there is no site. */
  get ui(): WebContents {
    return this.header.webContents;
  }

  get info(): PanelInfo {
    const { tile } = this;
    return {
      shown: this.shown,
      page: tile
        ? { url: this.url, title: tile.title, status: tile.status, blockedUrl: tile.blockedUrl }
        : null,
    };
  }

  show(): void {
    this.shown = true;
    this.raise();
    (this.tile?.contents ?? this.ui).focus();
  }

  hide(): void {
    this.shown = false;
    this.window.contentView.removeChildView(this.view);
    this.window.webContents.focus();
  }

  /** Back on top, after something else was added to the window. */
  raise(): void {
    if (this.shown) this.window.contentView.addChildView(this.view);
  }

  setStage(stage: Rect): void {
    const width = Math.min(WIDTH, stage.width);
    this.view.setBounds({ ...stage, x: stage.x + stage.width - width, width });
    this.header.setBounds({ x: 0, y: 0, width, height: stage.height });
    this.tile?.setRect({
      x: 0,
      y: HEADER_HEIGHT,
      width,
      height: Math.max(0, stage.height - HEADER_HEIGHT),
    });
  }

  open(url: string): void {
    this.url = url;
    if (this.tile) {
      this.tile.open(url);
      return;
    }
    this.tile = new Tile(url, this.session, SILENT, {
      changed: this.changed,
      navigated: (next) => {
        this.url = next;
        this.changed();
      },
    });
    this.view.addChildView(this.tile.view);
    this.changed();
  }

  back(): void {
    this.tile?.contents.navigationHistory.goBack();
  }

  reload(): void {
    this.tile?.reload();
  }

  followBlocked(): void {
    this.tile?.followBlocked();
  }

  close(): void {
    this.tile?.close();
    this.ui.close();
  }
}
