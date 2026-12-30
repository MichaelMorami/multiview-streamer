// Which of the user's sites to show, and which one is meant by what they type.
import { hostOf, parseStreamUrl } from './url';

/** How a site looks in a list. */
export interface SiteLook {
  /** The registrable domain, which stands for the site when it has no icon. */
  site: string;
  /** Its icon from the last visit, as a data address. */
  icon: string | null;
  /** The colour that its icon has most of, or null for a grey one. */
  hue: number | null;
}

/** By the address of the site's front page. */
export type SiteLooks = Record<string, SiteLook>;

export interface OwnSites {
  favourites: string[];
  /** The latest first, without the favourites. */
  visited: string[];
}

export function ownSites(favourites: string[], recent: string[]): OwnSites {
  return { favourites, visited: recent.filter((site) => !favourites.includes(site)) };
}

/**
 * What fits into a few rows of icons: favourites first. If there are too many of them, the sites visited
 * last still keep a row, or half of the only one.
 */
export function pickSites({ favourites, visited }: OwnSites, across: number, down: number) {
  const room = across * down;
  const kept = Math.min(visited.length, across, Math.floor(room / 2));
  const first = favourites.slice(0, room - kept);
  return [...first, ...visited.slice(0, room - first.length)];
}

const clean = (typed: string) => typed.trim().toLowerCase();

/** Those that have what the user typed in one of their names. */
export function findNamed<T>(all: T[], typed: string, namesOf: (one: T) => string[]): T[] {
  const part = clean(typed);
  return all.filter((one) => namesOf(one).some((name) => name.toLowerCase().includes(part)));
}

/** The one that Enter opens. A whole address means just that, and not a site whose name only ends the same way. */
export function meantNamed<T>(all: T[], typed: string, namesOf: (one: T) => string[]) {
  const part = clean(typed);
  if (!part) return undefined;
  const found = findNamed(all, typed, namesOf);
  const starts = (one: T) => namesOf(one).some((name) => name.toLowerCase().startsWith(part));
  return found.find(starts) ?? (parseStreamUrl(typed) === null ? found[0] : undefined);
}

const hostNames = (site: string) => [hostOf(site)];

/** The sites whose name has what the user typed in it. */
export const findSites = (sites: string[], typed: string) => findNamed(sites, typed, hostNames);

/** What Enter opens: one of the sites, or else what the user typed. */
export const meantBy = (sites: string[], typed: string) =>
  meantNamed(sites, typed, hostNames) ?? typed;
