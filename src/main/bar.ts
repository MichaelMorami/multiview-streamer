import {
  type BrowserWindow,
  systemPreferences,
  type WebContents,
  type WebContentsView,
} from 'electron';
import { type BarSettings, barRect, besideBar, DEFAULT_BAR } from '../shared/bar';
import type { BarInfo } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { Drawer, FRAME_MS, SLIDE_MS } from './drawer';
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
  /** Where that is on its way to. */
  private goal = 0;
  /** After it moves up, the pointer can still be where it was, and it must not go in for that. */
  private reach = 0;
  private mover: NodeJS.Timeout | undefined;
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
          depth: side === 'top' ? this.reach + height : width,
          beyond: side === 'top' ? this.host.top().above : 0,
        };
      },
      pinned: () => !this.settings.hiding,
      free: () => true,
      held: () => this.held || this.covering,
      show: () => {
        // The pointer rests at the edge, so the menu bar comes too.
        if (this.settings.side === 'top') this.lower(this.host.top().covered);
        this.show(false);
      },
      hide: () => this.hide(),
      draw: () => this.draw(),
      gone: () => {
        this.resetTop();
      },
      pointerAt: (from) => this.followMenuBar(from),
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

  /** Moves along with the menu bar, which comes when the pointer touches the top and then goes again. */
  private followMenuBar(from: number): void {
    if (this.settings.side !== 'top' || this.held || this.covering) return;
    const { covered } = this.host.top();
    if (from >= 0 && from <= 1) this.lower(covered);
    else if (from >= covered) this.lower(0);
    else if (from > 1 && this.lowered === 0) this.reach = 0;
  }

  private lower(to: number): void {
    if (to === this.goal) return;
    this.goal = to;
    this.reach = Math.max(this.reach, to);
    clearInterval(this.mover);
    const from = this.lowered;
    const start = Date.now();
    const still = !this.drawer.out || systemPreferences.getAnimationSettings().prefersReducedMotion;
    const step = () => {
      const time = still ? 1 : Math.min(1, (Date.now() - start) / SLIDE_MS);
      this.lowered = Math.round(from + (to - from) * time);
      if (time === 1) clearInterval(this.mover);
      this.draw();
    };
    if (!still) this.mover = setInterval(step, FRAME_MS);
    step();
  }

  private resetTop(): void {
    clearInterval(this.mover);
    this.lowered = this.goal = this.reach = 0;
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
    if (!settings.hiding || settings.side !== 'top') this.resetTop();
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
    clearInterval(this.mover);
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
