import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import type { BarSettings } from '../shared/bar';
import type { Rect } from '../shared/layout';
import type { Tour } from '../shared/tour';
import { appPage, type PageHost } from './page';

const GAP = 24;
const WIDTH = 400;

/** What the tour says, over the streams of the app's own window. */
export class Guide {
  private readonly view: WebContentsView;
  /** Of the bubble. Its page says how much its text needs. */
  private height = 190;

  constructor(
    private readonly window: BrowserWindow,
    host: PageHost,
  ) {
    this.view = appPage(host, 'tour.html');
    this.window.contentView.addChildView(this.view);
    this.view.webContents.focus();
  }

  get page(): WebContents {
    return this.view.webContents;
  }

  fit(height: number): void {
    if (Number.isFinite(height)) this.height = Math.max(100, Math.min(600, Math.ceil(height)));
  }

  /** The welcome and the end cover the streams. A step is a bubble that leaves its subject in view. */
  place(area: Rect, tour: Tour, side: BarSettings['side']): void {
    if (tour.phase !== 'steps') {
      this.view.setBounds(area);
      return;
    }
    const width = Math.min(WIDTH, area.width - 2 * GAP);
    const height = Math.min(this.height, area.height);
    // The player of the waiting page is at the left, and so is the list of a toolbar at the side.
    const right = tour.step === 'page' || (tour.step === 'more' && side === 'left');
    this.view.setBounds({
      x: right ? area.x + area.width - width - GAP : area.x + GAP,
      y: Math.max(area.y, area.y + area.height - height - GAP),
      width,
      height,
    });
  }

  /** The keys go back to the streams, which had them before. */
  close(): void {
    this.window.contentView.removeChildView(this.view);
    this.page.close();
  }

  raise(): void {
    this.window.contentView.addChildView(this.view);
  }
}
