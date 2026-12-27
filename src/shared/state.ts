import { focusLayout, gridLayout, place, type Rect } from './layout';
import { areShares } from './resize';
import { isWebUrl, siteOf } from './url';

export const MAX_STREAMS = 16;
export const MAX_FAVOURITES = 50;
export const MAX_CLOSED = 20;
/** The app's window and the other screens together. */
export const MAX_SCREENS = 4;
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
  /** Where it was put: 0 is the app's window. See `screenOf` for where it is now. */
  screen: number;
}

/** How one screen arranges its streams. */
export interface ScreenLayout {
  layout: Layout;
  /** Sizes set by hand, for each layout and number of streams, as shares of the stage. */
  sizes: Record<string, Rect[]>;
}

/** A stream that was removed, with what it takes to put it back as it was. */
export interface ClosedStream extends Omit<Stream, 'id'> {
  index: number;
  main: boolean;
}

/** The layout and sizes in here belong to the app's window. */
export interface AppState extends ScreenLayout {
  version: 1;
  streams: Stream[];
  mainId: string | null;
  sound: SoundMode;
  /** Front pages of the sites that the user likes, oldest first. */
  favourites: string[];
  /** Removed streams, the latest last. */
  closed: ClosedStream[];
  /** Whether the user wants every connected screen used. */
  allScreens: boolean;
  /** How many screens are in use now. Not kept between runs. */
  openScreens: number;
  /** The screens after the app's window. */
  screens: ScreenLayout[];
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
  | { type: 'resize'; sizes: Rect[]; screen?: number }
  | { type: 'resetSizes'; screen?: number }
  | { type: 'toggleFavourite'; url: string }
  | { type: 'layout'; layout: Layout; screen?: number }
  | { type: 'allScreens'; on: boolean }
  | { type: 'openScreens'; count: number }
  | { type: 'move'; id: string; screen: number }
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
  allScreens: false,
  openScreens: 1,
  screens: [],
};

/** The other screens are for keeping an eye on several streams, so they start with equal tiles. */
const NEW_SCREEN: ScreenLayout = { layout: 'grid', sizes: {} };

/** The screen a stream is on. The app's window takes in the streams of a screen that is away. */
export function screenOf(state: AppState, stream: Stream): number {
  return stream.screen < state.openScreens ? stream.screen : 0;
}

/**
 * The state as if one screen were all there is, so that everything about layouts can ignore the
 * others. Without the main stream, the first one takes the large place.
 */
export function viewOf(state: AppState, screen: number): AppState {
  const streams = state.streams.filter((s) => screenOf(state, s) === screen);
  const mainId = (streams.find((s) => s.id === state.mainId) ?? streams[0])?.id ?? null;
  const own = screen === 0 ? state : (state.screens[screen - 1] ?? NEW_SCREEN);
  return { ...state, streams, mainId, layout: own.layout, sizes: own.sizes };
}

function setLayout(state: AppState, screen: number, change: Partial<ScreenLayout>): AppState {
  if (screen === 0) return { ...state, ...change };
  const screens = Array.from({ length: Math.max(state.screens.length, screen) }, (_, i) => ({
    ...(state.screens[i] ?? NEW_SCREEN),
    ...(i === screen - 1 ? change : {}),
  }));
  return { ...state, screens };
}

/** Whether there is anything to drag, or anywhere to drag it to. */
export function canArrange(state: AppState): boolean {
  return state.streams.length > (state.openScreens > 1 ? 0 : 1);
}

/** An empty screen comes first. After that, a screen that shows one stream alone is left so. */
function screenForNew(state: AppState): number {
  const counts = Array.from(
    { length: state.openScreens },
    (_, i) => state.streams.filter((s) => screenOf(state, s) === i).length,
  );
  const free = counts.indexOf(0);
  if (free >= 0) return free;
  const shared = counts.filter((n) => n > 1);
  if (shared.length > 0) return counts.indexOf(Math.min(...shared));
  return state.openScreens > 1 ? 1 : 0;
}

const sizesKey = (layout: Layout, count: number) => `${layout}-${count}`;

/** The sizes set by hand for what is on screen now, if there are any. */
export function ownSizes(state: AppState): Rect[] | undefined {
  return state.sizes[sizesKey(state.layout, state.streams.length)];
}

function edit(state: AppState, id: string, change: (s: Stream) => Stream): AppState {
  return { ...state, streams: state.streams.map((s) => (s.id === id ? change(s) : s)) };
}

/** The screen belongs to the place, so it stays when two streams trade places. */
function traded(streams: Stream[], a: string, b: string): Stream[] {
  const find = (id: string) => streams.find((s) => s.id === id) as Stream;
  return streams.map((s) => {
    if (s.id !== a && s.id !== b) return s;
    return { ...find(s.id === a ? b : a), screen: s.screen };
  });
}

/** The view of the screen that a stream is on. */
function viewAround(state: AppState, id: string): AppState | undefined {
  const stream = state.streams.find((s) => s.id === id);
  return stream && viewOf(state, screenOf(state, stream));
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
        screen: screenForNew(state),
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
      const screen = screenOf(state, removed);
      const on = (n: number) => streams.filter((s) => screenOf(state, s) === n);
      const heir = on(screen)[0] ?? streams[0];
      // The main stream's screen does not stay empty while another one has streams to spare.
      const comes = main && heir && on(screen).length === 0 && on(screenOf(state, heir)).length > 1;
      return {
        ...state,
        streams: comes ? streams.map((s) => (s === heir ? { ...s, screen } : s)) : streams,
        mainId: main ? (heir?.id ?? null) : state.mainId,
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
      // On whatever screen the main one is large, that is where the new one goes.
      const large = [state.mainId, action.id]
        .map((id) => (id ? viewAround(state, id) : undefined))
        .find((view) => view?.layout === 'focus')?.mainId;
      const streams = large ? traded(state.streams, action.id, large) : state.streams;
      return { ...state, streams, mainId: action.id };
    }
    case 'swap': {
      const { id, with: other } = action;
      if (id === other || ![id, other].every((x) => state.streams.some((s) => s.id === x))) {
        return state;
      }
      // The large place belongs to the main stream, so whichever moves there becomes that.
      const main = [id, other].find((x) => x === state.mainId);
      if (main && viewAround(state, main)?.layout === 'focus') {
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
      const view = viewOf(state, action.screen ?? 0);
      const count = view.streams.length;
      if (count < 2 || !areShares(action.sizes, count)) return state;
      const sizes = { ...view.sizes, [sizesKey(view.layout, count)]: action.sizes };
      return setLayout(state, action.screen ?? 0, { sizes });
    }
    case 'resetSizes': {
      const view = viewOf(state, action.screen ?? 0);
      const { [sizesKey(view.layout, view.streams.length)]: _dropped, ...sizes } = view.sizes;
      return setLayout(state, action.screen ?? 0, { sizes });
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
    case 'layout':
      return setLayout(state, action.screen ?? 0, { layout: action.layout });
    case 'allScreens':
      return { ...state, allScreens: action.on };
    case 'openScreens': {
      const openScreens = Math.min(MAX_SCREENS, Math.max(1, action.count));
      if (openScreens === state.openScreens) return state;
      const opened = { ...state, openScreens };
      if (openScreens === 1 || state.streams.some((s) => screenOf(opened, s) > 0)) return opened;
      // Nobody has put streams on other screens yet: the main one stays, the others share the rest.
      let next = 0;
      const streams = state.streams.map((s) =>
        s.id === state.mainId ? s : { ...s, screen: 1 + (next++ % (openScreens - 1)) },
      );
      return { ...opened, streams };
    }
    case 'move': {
      const stream = state.streams.find((s) => s.id === action.id);
      const { screen } = action;
      if (!stream || !Number.isInteger(screen) || screen < 0 || screen >= state.openScreens)
        return state;
      if (screenOf(state, stream) === screen) return state;
      // To the end, because the first place on a screen can be the large one.
      const others = state.streams.filter((s) => s !== stream);
      return { ...state, streams: [...others, { ...stream, screen }] };
    }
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
  const { url, fill, muted, blockAds, screen } = item as Record<string, unknown>;
  if (typeof url !== 'string' || !isWebUrl(url)) return null;
  return {
    url,
    fill: fill !== false,
    muted: muted === true,
    blockAds: blockAds !== false,
    screen: Array.from({ length: MAX_SCREENS }, (_, i) => i).find((i) => i === screen) ?? 0,
  };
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

function parseLayout(raw: unknown, fallback: Layout): ScreenLayout {
  const { layout, sizes } = (raw ?? {}) as Record<string, unknown>;
  return { layout: oneOf(LAYOUTS, layout, fallback), sizes: parseSizes(sizes) };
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
    ...parseLayout(data, EMPTY_STATE.layout),
    favourites: parseFavourites(data.favourites),
    closed: parseClosed(data.closed),
    sound: oneOf(SOUND_MODES, data.sound, EMPTY_STATE.sound),
    allScreens: data.allScreens === true,
    openScreens: 1,
    screens: (Array.isArray(data.screens) ? data.screens : [])
      .slice(0, MAX_SCREENS - 1)
      .map((item) => parseLayout(item, NEW_SCREEN.layout)),
  };
}
