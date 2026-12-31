import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import { contains, type Rect } from '../shared/layout';
import { appPage, type PageHost } from './page';

const HEIGHT = 30;
/** With everything, with a shorter volume bar, without the bar, also without its number, and also without the star. See src/ui/corner.css. */
const WIDTHS = [286, 260, 212, 178, 152] as const;
const GAP = 8;
/** They leave when the pointer has not moved for this long, as the controls of players do. */
const IDLE_MS = 2_000;

/** The buttons in the corner of the stream that the pointer is on. */
export class Corner {
  private readonly view: WebContentsView;
  private rect: Rect = { x: 0, y: 0, width: WIDTHS[0], height: HEIGHT };
  private at = { x: 0, y: 0 };
  private movedAt = 0;
  /** The user is dragging the volume bar. */
  held = false;
  /** The stream they are for. They are out of sight without one. */
  stream: string | null = null;

  constructor(
    private readonly window: BrowserWindow,
    host: PageHost,
  ) {
    this.view = appPage(host, 'corner.html');
    this.view.setVisible(false);
    this.window.contentView.addChildView(this.view);
  }

  get page(): WebContents {
    return this.view.webContents;
  }

  /**
   * Looks again, with where the pointer is in the window and the stream there, if there is one that
   * can have buttons now. With `stay` they do not wait for the pointer. Says whether they are for another stream than before.
   */
  follow(
    at: { x: number; y: number },
    under: { id: string; rect: Rect } | null,
    stay = false,
  ): boolean {
    const now = Date.now();
    if (at.x !== this.at.x || at.y !== this.at.y) this.movedAt = now;
    this.at = at;
    const { rect } = this;
    const onButtons = this.stream !== null && contains(rect, at.x, at.y);
    const wanted =
      under && (stay || this.held || onButtons || now - this.movedAt < IDLE_MS) ? under : null;
    if (wanted) {
      const { x, y, width } = wanted.rect;
      const own = WIDTHS.find((w) => w + 2 * GAP <= width) ?? WIDTHS[4];
      const next = { x: x + width - own - GAP, y: y + GAP, width: own, height: HEIGHT };
      if (next.x !== rect.x || next.y !== rect.y || next.width !== rect.width || !this.stream)
        this.view.setBounds(next);
      this.rect = next;
    }
    const stream = wanted?.id ?? null;
    if (stream === this.stream) return false;
    this.stream = stream;
    this.held = false;
    this.view.setVisible(stream !== null);
    return true;
  }

  /** Something other than the pointer's movement makes them worth showing, such as the wheel. */
  stir(): void {
    this.movedAt = Date.now();
  }

  raise(): void {
    this.window.contentView.addChildView(this.view);
  }
}
