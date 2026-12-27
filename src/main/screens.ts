import { BrowserWindow, type Display, Menu, screen, type WebPreferences } from 'electron';

/** macOS slides a window into full screen, and can drop a second request that comes meanwhile. */
const TRANSITION_LIMIT_MS = 3_000;
/** How much of the screen a window takes when the user ends its full screen. */
const WINDOWED_SHARE = 0.7;
let transitions: Promise<void> = Promise.resolve();

/**
 * The connected screens from left to right, by name. The system's numbers for screens can change
 * when one is plugged in again, and names also mean something to the user.
 */
export function namedDisplays(): Map<string, Display> {
  const named = new Map<string, Display>();
  const displays = [...screen.getAllDisplays()].sort(
    (a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y,
  );
  for (const display of displays) {
    const { width, height } = display.bounds;
    const label = display.label || `Screen ${width} × ${height}`;
    let name = label;
    for (let n = 2; named.has(name); n++) name = `${label} (${n})`;
    named.set(name, display);
  }
  return named;
}

/** Where a window of this size goes to be in the middle of a screen. */
export function centredOn(display: Display, width: number, height: number) {
  const area = display.workArea;
  return {
    x: Math.round(area.x + Math.max(0, area.width - width) / 2),
    y: Math.round(area.y + Math.max(0, area.height - height) / 2),
  };
}

/** A window for the streams on a screen other than the app's own. It has the same page as that one. */
export function createScreenWindow(
  display: Display,
  webPreferences: WebPreferences,
): BrowserWindow {
  const width = Math.round(display.workArea.width * WINDOWED_SHARE);
  const height = Math.round(display.workArea.height * WINDOWED_SHARE);
  return new BrowserWindow({
    ...centredOn(display, width, height),
    width,
    height,
    show: false,
    title: 'MultiView Streamer',
    backgroundColor: '#0b0d10',
    webPreferences,
  });
}

/** Shows a window and lets it fill the screen it is on, one window after the other. */
export function coverScreen(window: BrowserWindow): void {
  window.showInactive();
  transitions = transitions.then(
    () =>
      new Promise((done) => {
        if (window.isDestroyed()) return done();
        const timer = setTimeout(done, TRANSITION_LIMIT_MS);
        const finish = () => {
          clearTimeout(timer);
          done();
        };
        window.once('enter-full-screen', finish);
        window.once('closed', finish);
        window.setFullScreen(true);
      }),
  );
}

/** Closes a window. On macOS it leaves full screen first, or an empty black space can stay behind. */
export function retire(window: BrowserWindow): void {
  const destroy = () => {
    if (!window.isDestroyed()) window.destroy();
  };
  if (process.platform !== 'darwin' || !window.isFullScreen()) {
    destroy();
    return;
  }
  window.once('leave-full-screen', destroy);
  setTimeout(destroy, TRANSITION_LIMIT_MS);
  window.setFullScreen(false);
}

/** A menu of the system's own, because the streams would cover one in the page. */
export function showScreensMenu(
  window: BrowserWindow,
  home: string,
  chosen: readonly string[],
  choose: (names: string[]) => void,
): void {
  const others = [...namedDisplays().keys()].filter((name) => name !== home);
  const toggled = (name: string) =>
    chosen.includes(name) ? chosen.filter((n) => n !== name) : [...chosen, name];
  Menu.buildFromTemplate([
    { label: 'Use These Screens', enabled: false },
    { label: `${home} (main window)`, type: 'checkbox', checked: true, enabled: false },
    ...others.map((name) => ({
      label: name,
      type: 'checkbox' as const,
      checked: chosen.includes(name),
      click: () => choose(toggled(name)),
    })),
    { type: 'separator' },
    {
      label: 'All Screens',
      enabled: others.some((name) => !chosen.includes(name)),
      click: () => choose([...chosen, ...others]),
    },
    { label: 'Only the Main Window', enabled: chosen.length > 0, click: () => choose([]) },
  ]).popup({ window });
}
