import { type BrowserWindow, screen, systemPreferences } from 'electron';
import { type EdgeSide, fromEdge } from '../shared/edge';
import type { Rect } from '../shared/layout';

const WATCH_MS = 40;
/** It comes out when the pointer rests this close to the edge, for this long. */
const EDGE = 4;
const REST_MS = 160;
/** It goes in when the pointer has been this far from it for this long. */
const MARGIN = 16;
const AWAY_MS = 120;
export const SLIDE_MS = 160;
const SLIDE_IN_MS = 110;
export const FRAME_MS = 16;
/** The mark at the edge stands out more when the pointer is this near. */
const NEAR = 60;

interface DrawerPlace {
  edge: EdgeSide;
  /** The part of the window along whose edge it slides. */
  area: Rect;
  /** How far it reaches into the window when it is out. */
  depth: number;
  /** How far outside the window the pointer still counts as being at the edge. */
  beyond?: number;
}

export interface DrawerHost {
  place(): DrawerPlace;
  /** It stays where it is, whatever the pointer does. */
  pinned(): boolean;
  /** Whether it may come out now. */
  free(): boolean;
  /** Something is going on in it, so it stays wherever the pointer is. */
  held(): boolean;
  show(): void;
  hide(): void;
  draw(): void;
  /** It is all the way in. */
  gone(): void;
  changed(): void;
  /** Several times a second, with how far the pointer is from the edge, or -1. */
  pointerAt?(from: number): void;
}

/**
 * Something that hides behind an edge of a window, like the Dock: it slides out when the pointer
 * rests at the edge, and goes in when the pointer leaves.
 */
export class Drawer {
  out = false;
  /** It is hidden, and the pointer is near its edge. */
  near = false;
  /** How much of it is in view, from 0 to 1. */
  slid = 0;
  private slider: NodeJS.Timeout | undefined;
  private readonly watcher: NodeJS.Timeout;
  private visited = false;
  private restingSince = 0;
  private awaySince = 0;
  /** After it goes in, the pointer has to leave the edge before it comes out again. */
  private armed = true;

  constructor(
    private readonly window: BrowserWindow,
    private readonly host: DrawerHost,
  ) {
    this.watcher = setInterval(() => this.watch(), WATCH_MS);
  }

  /** `waits` until the pointer has been there, for when the keyboard opened it. */
  open(waits: boolean): void {
    this.out = true;
    this.near = false;
    this.visited = !waits;
    this.awaySince = 0;
    this.slide();
  }

  shut(): void {
    this.out = false;
    this.armed = false;
    this.slide();
  }

  /** From now on it goes in when the pointer is not there. */
  release(): void {
    this.visited = true;
  }

  close(): void {
    clearInterval(this.watcher);
    clearInterval(this.slider);
  }

  private slide(): void {
    clearInterval(this.slider);
    const goal = this.out ? 1 : 0;
    const still =
      this.host.pinned() || systemPreferences.getAnimationSettings().prefersReducedMotion;
    const from = this.slid;
    const start = Date.now();
    const duration = this.out ? SLIDE_MS : SLIDE_IN_MS;
    const step = () => {
      const time = still ? 1 : Math.min(1, (Date.now() - start) / duration);
      this.slid = from + (goal - from) * (1 - (1 - time) ** 3);
      if (time === 1) {
        clearInterval(this.slider);
        if (!this.out) this.host.gone();
      }
      this.host.draw();
    };
    if (!still) this.slider = setInterval(step, FRAME_MS);
    step();
  }

  /** How far the pointer is from the edge, or -1 when it is not beside it. */
  private pointer(): number {
    const { x, y } = screen.getCursorScreenPoint();
    const bounds = this.window.getContentBounds();
    const { edge, area, beyond } = this.host.place();
    return fromEdge(edge, area, x - bounds.x, y - bounds.y, beyond);
  }

  /** The streams keep pointer events to themselves, so look where the pointer is. */
  private watch(): void {
    if (this.window.isDestroyed() || !this.window.isVisible() || this.host.pinned()) return;
    const from = this.pointer();
    const now = Date.now();
    this.host.pointerAt?.(from);
    const near = !this.out && from >= 0 && from < NEAR;
    if (near !== this.near) {
      this.near = near;
      this.host.changed();
    }
    if (!this.out) {
      const resting = from >= 0 && from < EDGE;
      if (!resting) this.armed = true;
      if (!resting || !this.armed || !this.host.free()) {
        this.restingSince = 0;
        return;
      }
      this.restingSince ||= now;
      if (now - this.restingSince >= REST_MS) this.host.show();
      return;
    }
    this.restingSince = 0;
    if (from >= 0 && from < this.host.place().depth + MARGIN) {
      this.visited = true;
      this.awaySince = 0;
      return;
    }
    if (!this.visited || this.host.held()) {
      this.awaySince = 0;
      return;
    }
    this.awaySince ||= now;
    if (now - this.awaySince < AWAY_MS) return;
    this.host.hide();
    // The pointer has left already, and may be back at the edge before the next look.
    this.armed = true;
  }
}
