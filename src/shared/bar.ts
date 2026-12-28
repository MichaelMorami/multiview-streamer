import type { Rect } from './layout';

/** What can be in the toolbar besides the tabs. The menu behind the three dots always has them all. */
export const BUTTONS = [
  'layout',
  'sound',
  'arrange',
  'screens',
  'reloadAll',
  'reopen',
  'side',
  'hiding',
] as const;
export type BarButton = (typeof BUTTONS)[number];
export const DEFAULT_BUTTONS: BarButton[] = ['layout', 'sound', 'arrange', 'screens'];

/** How one screen keeps its toolbar. */
export interface BarSettings {
  side: 'top' | 'left';
  /** Only at the side. */
  width: number;
  /** Takes no room, and slides over the streams from its edge. */
  hiding: boolean;
}

export const DEFAULT_BAR: BarSettings = { side: 'top', width: 196, hiding: false };
export const BAR_HEIGHT = 30;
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

export function parseBar(raw: unknown): BarSettings {
  const { side, width, hiding } = (raw ?? {}) as Record<string, unknown>;
  return {
    side: side === 'left' ? 'left' : 'top',
    width: Number.isFinite(width) ? barWidth(width as number) : DEFAULT_BAR.width,
    hiding: hiding === true,
  };
}

/** An empty list is a choice too. Anything else that is not a list gets the usual buttons. */
export function parseButtons(raw: unknown): BarButton[] {
  if (!Array.isArray(raw)) return DEFAULT_BUTTONS;
  return [...new Set(raw)].filter((b): b is BarButton => BUTTONS.includes(b));
}
