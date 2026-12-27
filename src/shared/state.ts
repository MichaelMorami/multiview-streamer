import { focusLayout, gridLayout, place, type Rect } from './layout';
import { areShares } from './resize';
import { isWebUrl, siteOf } from './url';

export const MAX_STREAMS = 16;
export const MAX_FAVOURITES = 50;
export const MAX_CLOSED = 20;
/** How loud the other streams are next to the main one in "quiet others" mode. */
export const QUIET_VOLUME = 0.15;

export const LAYOUTS = ['focus', 'grid'] as const;
export const SOUND_MODES = ['quiet', 'main', 'all'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type SoundMode = (typeof SOUND_MODES)[number];

export interface Stream {
  id: string;
  url: string;
  /** Enlarge the video to fill the tile; off shows the page as the site made it. */
  fill: boolean;
  muted: boolean;
  /** Refuse requests to known advert addresses. Some players will not start without them. */
  blockAds: boolean;
}

/** A stream that was removed, with what it takes to put it back as it was. */
export interface ClosedStream extends Omit<Stream, 'id'> {
  index: number;
  main: boolean;
}

export interface AppState {
  version: 1;
  streams: Stream[];
  mainId: string | null;
  layout: Layout;
  sound: SoundMode;
  /** Sizes set by hand, for each layout and number of streams, as shares of the stage. */
  sizes: Record<string, Rect[]>;
  /** Front pages of the sites that the user likes, oldest first. */
  favourites: string[];
  /** Removed streams, the latest last. */
  closed: ClosedStream[];
  /** The page that the stats panel starts with. */
  statsUrl: string | null;
}

export type Action =
  | { type: 'add'; id: string; url: string }
  | { type: 'remove'; id: string }
  | { type: 'reopen'; id: string }
  | { type: 'promote'; id: string }
  | { type: 'swap'; id: string; with: string }
  | { type: 'navigated'; id: string; url: string }
  | { type: 'toggleFill'; id: string }
  | { type: 'toggleMute'; id: string }
  | { type: 'toggleAds'; id: string }
  | { type: 'resize'; sizes: Rect[] }
  | { type: 'resetSizes' }
  | { type: 'toggleFavourite'; url: string }
  | { type: 'statsPage'; url: string }
  | { type: 'layout'; layout: Layout }
  | { type: 'sound'; sound: SoundMode };

export const EMPTY_STATE: AppState = {
  version: 1,
  streams: [],
  mainId: null,
  layout: 'focus',
  sound: 'quiet',
  sizes: {},
  favourites: [],
  closed: [],
  statsUrl: null,
};

const sizesKey = (layout: Layout, count: number) => `${layout}-${count}`;

/** The sizes set by hand for what is on screen now, if there are any. */
export function ownSizes(state: AppState): Rect[] | undefined {
  return state.sizes[sizesKey(state.layout, state.streams.length)];
}

function edit(state: AppState, id: string, change: (s: Stream) => Stream): AppState {
  return { ...state, streams: state.streams.map((s) => (s.id === id ? change(s) : s)) };
}

function traded(streams: Stream[], a: string, b: string): Stream[] {
  const find = (id: string) => streams.find((s) => s.id === id) as Stream;
  return streams.map((s) => (s.id === a ? find(b) : s.id === b ? find(a) : s));
}

export function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'add': {
      if (state.streams.length >= MAX_STREAMS || !isWebUrl(action.url)) return state;
      const stream: Stream = {
        id: action.id,
        url: action.url,
        fill: true,
        muted: false,
        blockAds: true,
      };
      return {
        ...state,
        streams: [...state.streams, stream],
        mainId: state.mainId ?? action.id,
      };
    }
    case 'remove': {
      const index = state.streams.findIndex((s) => s.id === action.id);
      const removed = state.streams[index];
      if (!removed) return state;
      const streams = state.streams.filter((s) => s !== removed);
      const main = state.mainId === action.id;
      const { id: _id, ...rest } = removed;
      return {
        ...state,
        streams,
        mainId: main ? (streams[0]?.id ?? null) : state.mainId,
        closed: [...state.closed, { ...rest, index, main }].slice(-MAX_CLOSED),
      };
    }
    case 'reopen': {
      const last = state.closed.at(-1);
      if (!last || state.streams.length >= MAX_STREAMS) return state;
      const { index, main, ...rest } = last;
      return {
        ...state,
        streams: state.streams.toSpliced(index, 0, { id: action.id, ...rest }),
        mainId: main || !state.mainId ? action.id : state.mainId,
        closed: state.closed.slice(0, -1),
      };
    }
    case 'promote': {
      if (action.id === state.mainId || !state.streams.some((s) => s.id === action.id))
        return state;
      // The two trade places, so every other tile stays where the eye expects it.
      const streams =
        state.layout === 'focus' && state.mainId
          ? traded(state.streams, action.id, state.mainId)
          : state.streams;
      return { ...state, streams, mainId: action.id };
    }
    case 'swap': {
      const { id, with: other } = action;
      if (id === other || ![id, other].every((x) => state.streams.some((s) => s.id === x))) {
        return state;
      }
      // The large place belongs to the main stream, so whichever moves there becomes that.
      if (state.layout === 'focus' && (id === state.mainId || other === state.mainId)) {
        return reduce(state, { type: 'promote', id: id === state.mainId ? other : id });
      }
      return { ...state, streams: traded(state.streams, id, other) };
    }
    case 'navigated':
      return isWebUrl(action.url)
        ? edit(state, action.id, (s) => ({ ...s, url: action.url }))
        : state;
    case 'toggleFill':
      return edit(state, action.id, (s) => ({ ...s, fill: !s.fill }));
    case 'toggleMute':
      return edit(state, action.id, (s) => ({ ...s, muted: !s.muted }));
    case 'toggleAds':
      return edit(state, action.id, (s) => ({ ...s, blockAds: !s.blockAds }));
    case 'resize': {
      const count = state.streams.length;
      if (count < 2 || !areShares(action.sizes, count)) return state;
      const key = sizesKey(state.layout, count);
      return { ...state, sizes: { ...state.sizes, [key]: action.sizes } };
    }
    case 'resetSizes': {
      const { [sizesKey(state.layout, state.streams.length)]: _dropped, ...sizes } = state.sizes;
      return { ...state, sizes };
    }
    case 'toggleFavourite': {
      const site = siteOf(action.url);
      if (!site) return state;
      if (state.favourites.includes(site)) {
        return { ...state, favourites: state.favourites.filter((f) => f !== site) };
      }
      if (state.favourites.length >= MAX_FAVOURITES) return state;
      return { ...state, favourites: [...state.favourites, site] };
    }
    case 'statsPage':
      return isWebUrl(action.url) ? { ...state, statsUrl: action.url } : state;
    case 'layout':
      return { ...state, layout: action.layout };
    case 'sound':
      return { ...state, sound: action.sound };
  }
}

export function soundFor(state: AppState, stream: Stream): { muted: boolean; volume: number } {
  const isMain = stream.id === state.mainId;
  if (stream.muted || (state.sound === 'main' && !isMain)) return { muted: true, volume: 1 };
  return { muted: false, volume: state.sound === 'quiet' && !isMain ? QUIET_VOLUME : 1 };
}

export function placeStreams(state: AppState, area: Rect): Map<string, Rect> {
  const { streams, mainId } = state;
  const ids = streams.map((s) => s.id);
  const focus = state.layout === 'focus' && mainId;
  const order = focus ? [mainId, ...ids.filter((id) => id !== mainId)] : ids;
  const own = ownSizes(state)?.map((r) =>
    place(
      area.x + r.x * area.width,
      area.y + r.y * area.height,
      r.width * area.width,
      r.height * area.height,
    ),
  );
  const rects = own ?? (focus ? focusLayout : gridLayout)(order.length, area);
  return new Map(rects.map((r, i) => [order[i] as string, r]));
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function parseSettings(item: object): Omit<Stream, 'id'> | null {
  const { url, fill, muted, blockAds } = item as Record<string, unknown>;
  if (typeof url !== 'string' || !isWebUrl(url)) return null;
  return { url, fill: fill !== false, muted: muted === true, blockAds: blockAds !== false };
}

function parseClosed(raw: unknown): ClosedStream[] {
  const closed: ClosedStream[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (typeof item !== 'object' || item === null) continue;
    const { index, main } = item as Record<string, unknown>;
    const settings = parseSettings(item);
    if (!settings || !Number.isInteger(index) || (index as number) < 0) continue;
    closed.push({ ...settings, index: index as number, main: main === true });
  }
  return closed.slice(-MAX_CLOSED);
}

function parseFavourites(raw: unknown): string[] {
  const sites = (Array.isArray(raw) ? raw : []).map((f) =>
    typeof f === 'string' ? siteOf(f) : null,
  );
  return [...new Set(sites.filter((site) => site !== null))].slice(0, MAX_FAVOURITES);
}

function parseSizes(raw: unknown): AppState['sizes'] {
  const sizes: AppState['sizes'] = {};
  if (typeof raw !== 'object' || raw === null) return sizes;
  for (const layout of LAYOUTS) {
    for (let count = 2; count <= MAX_STREAMS; count++) {
      const key = sizesKey(layout, count);
      const value = (raw as Record<string, unknown>)[key];
      if (areShares(value, count)) sizes[key] = value;
    }
  }
  return sizes;
}

/** Reads saved state without trusting it: anything malformed is dropped. */
export function parseState(raw: unknown): AppState {
  if (typeof raw !== 'object' || raw === null) return EMPTY_STATE;
  const data = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const streams: Stream[] = [];
  for (const item of Array.isArray(data.streams) ? data.streams : []) {
    if (typeof item !== 'object' || item === null || streams.length >= MAX_STREAMS) continue;
    const { id } = item as Record<string, unknown>;
    const settings = parseSettings(item);
    if (typeof id !== 'string' || !id || seen.has(id) || !settings) continue;
    seen.add(id);
    streams.push({ id, ...settings });
  }
  const mainId = streams.find((s) => s.id === data.mainId)?.id ?? streams[0]?.id ?? null;
  return {
    version: 1,
    streams,
    mainId,
    layout: oneOf(LAYOUTS, data.layout, EMPTY_STATE.layout),
    sizes: parseSizes(data.sizes),
    favourites: parseFavourites(data.favourites),
    closed: parseClosed(data.closed),
    statsUrl: typeof data.statsUrl === 'string' && isWebUrl(data.statsUrl) ? data.statsUrl : null,
    sound: oneOf(SOUND_MODES, data.sound, EMPTY_STATE.sound),
  };
}
