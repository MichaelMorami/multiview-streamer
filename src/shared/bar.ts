import type { Rect } from './layout';
import { type Pins, parsePins } from './pins';

/** What can be in the toolbar besides the tabs. The menu behind the three dots always has them all. */
export const BUTTONS = [
  'layout',
  'sound',
  'screens',
  'arrange',
  'reloadAll',
  'reopen',
  'side',
  'hiding',
] as const;
export type BarButton = (typeof BUTTONS)[number];
export const DEFAULT_BUTTONS: Pins<BarButton> = {
  order: BUTTONS,
  shown: ['layout', 'sound', 'screens', 'arrange'],
};

/** What the toolbar started with before 0.7.0, which every file of those versions has. */
const OLD_BUTTONS = 'layout,sound,arrange,screens';

/** Whoever never changed the buttons gets the ones that a new user gets. */
export function parseButtons(raw: unknown): Pins<BarButton> {
  const untouched = Array.isArray(raw) && raw.join() === OLD_BUTTONS;
  return untouched ? DEFAULT_BUTTONS : parsePins(raw, DEFAULT_BUTTONS);
}

/** How one screen keeps its toolbar. */
export interface BarSettings {
  side: 'top' | 'left';
  /** Only at the side. */
  width: number;
  /** Takes no room, and slides over the streams from its edge. */
  hiding: boolean;
}

export const DEFAULT_BAR: BarSettings = { side: 'top', width: 196, hiding: false };
const BAR_HEIGHT = 30;
/** Shows only the numbers of the streams, and leaves room for the window buttons of macOS. */
export const NARROW = 72;
const LEAST_WITH_NAMES = 130;
const MOST = 340;

export function barWidth(wanted: number): number {
  return wanted < LEAST_WITH_NAMES ? NARROW : Math.min(MOST, Math.round(wanted));
}

/** The part of a window that the toolbar takes when it is out. */
export function barRect(area: Rect, { side, width }: BarSettings): Rect {
  return side === 'top'
    ? { ...area, height: Math.min(area.height, BAR_HEIGHT) }
    : { ...area, width: Math.min(area.width, barWidth(width)) };
}

/** What a toolbar that stays in view leaves of a window. */
export function besideBar(area: Rect, settings: BarSettings): Rect {
  const { width, height } = barRect(area, settings);
  return settings.side === 'top'
    ? { ...area, y: area.y + height, height: area.height - height }
    : { ...area, x: area.x + width, width: area.width - width };
}

/** Of the title bar that macOS shows under its menu bar when a window is in full screen. */
const TITLE_BAR = 32;
/** For when the system does not say. It differs between versions and screens. */
const LEAST_MENU_BAR = 30;

/**
 * How much of the top of a window the menu bar of macOS covers in full screen, when the pointer
 * touches the top of the screen. A window can start lower, below a camera in the screen.
 */
export function menuCover(bounds: Rect, workArea: Rect, top: number): number {
  const menuBar = Math.max(LEAST_MENU_BAR, workArea.y - bounds.y);
  return Math.max(0, bounds.y + menuBar - top) + TITLE_BAR;
}

export function parseBar(raw: unknown): BarSettings {
  const { side, width, hiding } = (raw ?? {}) as Record<string, unknown>;
  return {
    side: side === 'left' ? 'left' : 'top',
    width: Number.isFinite(width) ? barWidth(width as number) : DEFAULT_BAR.width,
    hiding: hiding === true,
  };
}
