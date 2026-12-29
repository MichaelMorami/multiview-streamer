import { join } from 'node:path';
import { type WebContents, WebContentsView, type WebPreferences } from 'electron';

export interface PageHost {
  preferences: WebPreferences;
  guard(contents: WebContents): void;
}

/** A view with one of the app's own pages, which lets through what is behind it. */
export function appPage(
  { preferences, guard }: PageHost,
  file: string,
  query: Record<string, string> = {},
): WebContentsView {
  const view = new WebContentsView({ webPreferences: preferences });
  view.setBackgroundColor('#00000000');
  guard(view.webContents);
  void view.webContents.loadFile(join(__dirname, file), { query });
  return view;
}
