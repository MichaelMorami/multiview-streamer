import type { BrowserWindow, WebContents, WebContentsView } from 'electron';
import type { StreamMenuInfo } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { appPage, type PageHost } from './page';

/**
 * The menu of a stream. A menu of the system could have neither pins nor a volume bar. Like the toolbar with a
 * list open, its page covers the window, so a click beside it closes it and never reaches a stream.
 */
export class StreamMenu {
  private readonly view: WebContentsView;
  /** What it shows, or null while it is closed. */
  info: StreamMenuInfo | null = null;

  constructor(
    private readonly window: BrowserWindow,
    host: PageHost,
  ) {
    this.view = appPage(host, 'menu.html');
    this.view.setVisible(false);
    this.window.contentView.addChildView(this.view);
  }

  get page(): WebContents {
    return this.view.webContents;
  }

  open(info: StreamMenuInfo): void {
    this.info = info;
    this.raise();
    this.view.setVisible(true);
    this.page.focus();
  }

  /** Says whether it was open. */
  close(): boolean {
    if (!this.info) return false;
    this.info = null;
    this.view.setVisible(false);
    if (this.page.isFocused()) this.window.webContents.focus();
    return true;
  }

  place(area: Rect): void {
    this.view.setBounds(area);
  }

  raise(): void {
    this.window.contentView.addChildView(this.view);
  }
}
