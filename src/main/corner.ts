import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import { contains, type Rect } from '../shared/layout';
import { appPage, type PageHost } from './page';

const SIZE = { width: 94, height: 30 };
/** With back and forward, which a stream gets once it has been on more than one page. */
const WIDE = { width: 152, height: 30 };
const GAP = 8;
/** They leave when the pointer has not moved for this long, as the controls of players do. */
const IDLE_MS = 2_000;

/** The buttons in the corner of the stream that the pointer is on. */
export class Corner {
  private readonly view: WebContentsView;
  private rect: Rect = { x: 0, y: 0, ...SIZE };
  private at = { x: 0, y: 0 };
  private movedAt = 0;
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
    under: { id: string; rect: Rect; steps: boolean } | null,
    stay = false,
  ): boolean {
    const now = Date.now();
    if (at.x !== this.at.x || at.y !== this.at.y) this.movedAt = now;
    this.at = at;
    const { rect } = this;
    const onButtons = this.stream !== null && contains(rect, at.x, at.y);
    const wanted = under && (stay || onButtons || now - this.movedAt < IDLE_MS) ? under : null;
    if (wanted) {
      const { x, y, width } = wanted.rect;
      const size = wanted.steps ? WIDE : SIZE;
      const next = { ...size, x: x + width - size.width - GAP, y: y + GAP };
      // The right end stays where it is, so another width is also another x.
      if (next.x !== rect.x || next.y !== rect.y || !this.stream) this.view.setBounds(next);
      this.rect = next;
    }
    const stream = wanted?.id ?? null;
    if (stream === this.stream) return false;
    this.stream = stream;
    this.view.setVisible(stream !== null);
    return true;
  }

  raise(): void {
    this.window.contentView.addChildView(this.view);
  }
}
