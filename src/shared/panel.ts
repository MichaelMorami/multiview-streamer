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

/** A page that the user keeps for the panel, or opened there: a score sheet, live scores, a betting site. */
export interface StatsPage {
  url: string;
  /** Its title when it was first seen, or empty until then. */
  name: string;
}

/** The panels of all screens share these. They have nothing to do with the sites of the streams. */
export interface StatsPages {
  /** Oldest first. */
  favourites: StatsPage[];
  /** The latest first. */
  visited: StatsPage[];
}

const MAX_NAME = 100;
const shorten = (name: string) => name.trim().slice(0, MAX_NAME);

/** The user opened a page in a panel. */
export function visitPage(pages: StatsPages, url: string, most: number): StatsPages {
  if (!isWebUrl(url)) return pages;
  const { favourites, visited } = pages;
  const known = [...favourites, ...visited].find((page) => page.url === url);
  const others = visited.filter((page) => page.url !== url);
  return { favourites, visited: [known ?? { url, name: '' }, ...others].slice(0, most) };
}

/** Gives a page its name, unless it has one: titles change with every goal. */
export function namePage(pages: StatsPages, url: string, title: string): StatsPages {
  const name = shorten(title);
  const isNameless = (page: StatsPage) => page.url === url && !page.name;
  if (!name || ![...pages.favourites, ...pages.visited].some(isNameless)) return pages;
  const named = (page: StatsPage) => (isNameless(page) ? { url, name } : page);
  return { favourites: pages.favourites.map(named), visited: pages.visited.map(named) };
}

export function togglePage(pages: StatsPages, page: StatsPage, most: number): StatsPages {
  const { favourites } = pages;
  const others = favourites.filter(({ url }) => url !== page.url);
  if (others.length < favourites.length) return { ...pages, favourites: others };
  if (favourites.length >= most || !isWebUrl(page.url)) return pages;
  return { ...pages, favourites: [...favourites, { url: page.url, name: shorten(page.name) }] };
}

export function forgetPage(pages: StatsPages, url: string): StatsPages {
  const others = (list: StatsPage[]) => list.filter((page) => page.url !== url);
  return { favourites: others(pages.favourites), visited: others(pages.visited) };
}

export function parsePages(raw: unknown, most: number): StatsPage[] {
  const pages = new Map<string, StatsPage>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const { url, name } = (item ?? {}) as Record<string, unknown>;
    if (typeof url !== 'string' || !isWebUrl(url) || pages.has(url)) continue;
    pages.set(url, { url, name: typeof name === 'string' ? shorten(name) : '' });
  }
  return [...pages.values()].slice(0, most);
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
