import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import { type BarSettings, barRect, besideBar, DEFAULT_BAR } from '../shared/bar';
import type { BarInfo } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { Drawer } from './drawer';
import { appPage, type PageHost } from './page';

/** The mark that shows where the hidden toolbar is, along the edge and away from it. */
const HINT = { length: 68, depth: 14 };

export interface BarHost extends PageHost {
  changed(): void;
  /**
   * In full screen on macOS: how much of the window's top the system covers while the pointer is at
   * the top of the screen, and how far above the window that is.
   */
  top(): { covered: number; above: number };
}

/**
 * The toolbar of one window, at its top or left side. It stays beside the streams, or hides like the
 * stats panel does. It is a view of its own, because it has to lie over the streams when it slides
 * out or shows a list.
 */
export class Toolbar {
  private readonly view: WebContentsView;
  private readonly hint: WebContentsView;
  private readonly drawer: Drawer;
  private settings = DEFAULT_BAR;
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  /** It has a list open, for which its page covers the whole window. A click beside it closes that. */
  private covering = false;
  /** How far below the top it comes out, so that the menu bar of macOS does not cover it. */
  private lowered = 0;
  /** A menu of the system is open, or the user is dragging the edge. */
  private held = false;

  constructor(
    private readonly window: BrowserWindow,
    private readonly host: BarHost,
  ) {
    this.view = appPage(host, 'toolbar.html');
    this.hint = appPage(host, 'hint.html', { for: 'toolbar' });
    this.window.contentView.addChildView(this.hint);
    this.window.contentView.addChildView(this.view);
    this.drawer = new Drawer(window, {
      place: () => {
        const { side } = this.settings;
        const { width, height } = this.rect;
        return {
          edge: side,
          area: this.area,
          depth: side === 'top' ? this.lowered + height : width,
          beyond: side === 'top' ? this.host.top().above : 0,
        };
      },
      pinned: () => !this.settings.hiding,
      free: () => true,
      held: () => this.held || this.covering,
      show: () => {
        // The pointer rests at the edge, so the menu bar comes too.
        this.lower();
        this.show(false);
      },
      hide: () => this.hide(),
      draw: () => this.draw(),
      gone: () => {
        this.lowered = 0;
      },
      touched: () => this.lower(),
      changed: host.changed,
    });
  }

  get page(): WebContents {
    return this.view.webContents;
  }

  get pages(): WebContents[] {
    return [this.view.webContents, this.hint.webContents];
  }

  get info(): BarInfo {
    return { ...this.settings, out: this.drawer.out, near: this.drawer.near };
  }

  get isOut(): boolean {
    return this.drawer.out;
  }

  private get rect(): Rect {
    const rect = barRect(this.area, this.settings);
    return { ...rect, y: rect.y + this.lowered };
  }

  private lower(): void {
    const lowered = this.settings.side === 'top' ? this.host.top().covered : 0;
    if (lowered === this.lowered) return;
    this.lowered = lowered;
    this.draw();
  }

  /** Whether it lies over this place in the window. */
  covers(x: number, y: number): boolean {
    const { rect } = this;
    const inside = x < rect.x + rect.width && y < rect.y + rect.height;
    return this.covering || (this.drawer.out && inside);
  }

  /** Gives the toolbar its place, and returns what is left for everything else. */
  place(area: Rect, settings: BarSettings): Rect {
    const hides = settings.hiding && !this.settings.hiding;
    this.area = area;
    this.settings = settings;
    if (!settings.hiding || settings.side !== 'top') this.lowered = 0;
    if (!settings.hiding && !this.drawer.out) this.drawer.open(false);
    if (hides) this.drawer.release();
    this.draw();
    return this.room(area, settings);
  }

  room(area: Rect, settings: BarSettings): Rect {
    return settings.hiding ? area : besideBar(area, settings);
  }

  /** `focus` is for the keyboard. */
  show(focus: boolean): void {
    if (!this.drawer.out) {
      this.drawer.open(focus);
      this.raise();
      this.host.changed();
    }
    if (focus) this.view.webContents.focus();
  }

  hide(): void {
    if (!this.drawer.out) return;
    if (this.view.webContents.isFocused()) this.window.webContents.focus();
    this.drawer.shut();
    this.host.changed();
  }

  hold(on: boolean): void {
    this.held = on;
  }

  cover(on: boolean): void {
    this.covering = on;
    if (on) this.raise();
    // Opened with the keyboard, it has done its work.
    else this.drawer.release();
    this.draw();
  }

  /** Back on top, after something else was added to the window. */
  raise(): void {
    this.window.contentView.addChildView(this.hint);
    this.window.contentView.addChildView(this.view);
  }

  close(): void {
    this.drawer.close();
    for (const page of this.pages) page.close();
  }

  private draw(): void {
    const { area, rect, settings } = this;
    const { slid, out } = this.drawer;
    const top = settings.side === 'top';
    this.hint.setVisible(!out);
    const middle = (from: number, length: number) => Math.round(from + (length - HINT.length) / 2);
    this.hint.setBounds(
      top
        ? { x: middle(area.x, area.width), y: area.y, width: HINT.length, height: HINT.depth }
        : { x: area.x, y: middle(area.y, area.height), width: HINT.depth, height: HINT.length },
    );
    this.view.setVisible(slid > 0);
    if (this.covering) {
      const { lowered } = this;
      this.view.setBounds({ ...area, y: area.y + lowered, height: area.height - lowered });
      return;
    }
    const away = 1 - slid;
    this.view.setBounds({
      ...rect,
      x: rect.x - (top ? 0 : Math.round(rect.width * away)),
      y: rect.y - (top ? Math.round((this.lowered + rect.height) * away) : 0),
    });
  }
}
