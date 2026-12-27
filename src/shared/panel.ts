import type { Rect } from './layout';
import { isWebUrl } from './url';

/** How one screen keeps its stats panel. */
export interface PanelSettings {
  /** The page that it starts with. */
  url: string | null;
  width: number;
  /** Stays open beside the streams. Otherwise it hides, and lies over them while it is out. */
  pinned: boolean;
}

/** Sites show their phone layout at this width, which suits a tall and narrow space. */
export const DEFAULT_PANEL: PanelSettings = { url: null, width: 420, pinned: false };
const MIN_WIDTH = 280;
/** The streams always keep some of the screen. */
const MAX_SHARE = 0.7;

/** The part of a screen that the panel takes when it is out, at the right side. */
export function panelRect(area: Rect, wanted: number): Rect {
  const limit = Math.max(MIN_WIDTH, area.width * MAX_SHARE);
  const width = Math.min(area.width, Math.round(Math.min(limit, Math.max(MIN_WIDTH, wanted))));
  return { ...area, x: area.x + area.width - width, width };
}

export function parsePanel(raw: unknown): PanelSettings {
  const { url, width, pinned } = (raw ?? {}) as Record<string, unknown>;
  return {
    url: typeof url === 'string' && isWebUrl(url) ? url : null,
    width: Number.isFinite(width) ? (width as number) : DEFAULT_PANEL.width,
    pinned: pinned === true,
  };
}
