import { BrowserWindow, type Display, type WebPreferences } from 'electron';

/** macOS slides a window into full screen, and can drop a second request that comes meanwhile. */
const TRANSITION_LIMIT_MS = 3_000;
let transitions: Promise<void> = Promise.resolve();

/** A window for the streams on a screen other than the app's own. It has no controls. */
export function createScreenWindow(
  display: Display,
  webPreferences: WebPreferences,
): BrowserWindow {
  const mac = process.platform === 'darwin';
  return new BrowserWindow({
    ...display.bounds,
    show: false,
    // On macOS, a window without a frame could not be closed after leaving full screen.
    frame: mac,
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    title: 'MultiView Streamer',
    backgroundColor: '#0b0d10',
    webPreferences,
  });
}

/** Shows a window and lets it fill the screen it is on, without taking the keyboard. */
export function coverScreen(window: BrowserWindow): void {
  window.showInactive();
  enterFullScreen(window);
}

/** One window after the other, in the order of the calls. */
export function enterFullScreen(window: BrowserWindow): void {
  transitions = transitions.then(
    () =>
      new Promise((done) => {
        if (window.isDestroyed() || window.isFullScreen()) return done();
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
