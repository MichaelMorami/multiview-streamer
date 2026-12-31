import {
  type BarButton,
  type BarSettings,
  DEFAULT_BAR,
  DEFAULT_BUTTONS,
  parseBar,
  parseButtons,
} from './bar';
import { CHANNELS, type Channel, joined } from './channel';
import {
  type Column,
  isTiled,
  leastWidths,
  MAX_COLUMNS,
  MIN_COLUMN,
  placeStacks,
  type Side,
  stacksOf,
  widen,
} from './columns';
import { focusLayout, gridLayout, place, type Rect } from './layout';
import {
  DEFAULT_PANEL,
  forgetPage,
  namePage,
  type PanelSettings,
  parsePages,
  parsePanel,
  type StatsPages,
  togglePage,
  visitPage,
} from './panel';
import { moveButton, type Pins, parsePins, pin } from './pins';
import { areShares } from './resize';
import { DEFAULT_STREAM_BUTTONS, type StreamButton } from './stream-bar';
import { isWebUrl, siteOf } from './url';
import { isVersion } from './version';
import { isVolume, toVolume } from './volume';

export const MAX_STREAMS = 16;
export const MAX_FAVOURITES = 50;
const MAX_CLOSED = 20;
export const MAX_RECENT = 30;
/** The app's window and the other screens together. */
const MAX_SCREENS = 8;
/** Layouts are kept for this many screens that were used at some time. */
const MAX_KNOWN_SCREENS = 20;
/** Stands for the screen that the app's own window is on, whichever that is. */
export const HOME = '';
/** How loud the others are next to the main stream in "quiet others" mode, until the user says otherwise. */
export const QUIET_VOLUME = 0.15;

export const LAYOUTS = ['focus', 'grid'] as const;
export const SOUND_MODES = ['quiet', 'main', 'all'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type SoundMode = (typeof SOUND_MODES)[number];
export const SOUND_NAMES: Record<SoundMode, string> = {
  quiet: 'Main loud, others quiet',
  main: 'Main only',
  all: 'All at full volume',
};

export interface Stream {
  id: string;
  url: string;
  /** Enlarge the video to fill the tile; off shows the page as the site made it. */
  fill: boolean;
  muted: boolean;
  /** How loud it is, from more than 0 to 1, except while it is one of the quiet others. */
  volume: number;
  /** How loud it is as one of the quiet others. Null means like the rest of them. */
  quiet: number | null;
  /** Refuse requests to known advert addresses. Some players will not start without them. */
  blockAds: boolean;
  /** The name of the screen it was put on. See `screenOf` for where it is now. */
  screen: string;
  /** Its place in a column at the side of the screen, or null among the other streams. */
  column: Column | null;
}

/** How one screen arranges its streams. */
interface ScreenLayout {
  layout: Layout;
  /**
   * Sizes set by hand, for each layout and number of streams outside columns, as shares of the
   * room that the columns leave.
   */
  sizes: Record<string, Rect[]>;
  /** Missing until the user has changed something about it. */
  panel?: PanelSettings;
  /** Missing until the user has changed something about it. */
  bar?: BarSettings;
}

/** A stream that was removed, with what it takes to put it back as it was. */
interface ClosedStream extends Omit<Stream, 'id'> {
  index: number;
  main: boolean;
}

/** The layout and sizes in here belong to the app's window. */
export interface AppState extends ScreenLayout {
  version: 1;
  streams: Stream[];
  /** Nobody has used the app yet, so it offers the tour. */
  welcome: boolean;
  mainId: string | null;
  sound: SoundMode;
  /** How loud the others are in "quiet others" mode, if they have no volume of their own there. */
  quiet: number;
  /** Front pages of the sites that the user likes, oldest first. */
  favourites: string[];
  /** Front pages of the sites that streams were added from, the latest first. */
  recent: string[];
  /** The user's pages for the stats panels. */
  pages: StatsPages;
  /** What the toolbars have besides tabs. */
  buttons: Pins<BarButton>;
  /** What every stream has in its corner, or in the strip above its whole page. */
  streamButtons: Pins<StreamButton>;
  /** Removed streams, the latest last. */
  closed: ClosedStream[];
  /** Which versions to offer. */
  channel: Channel;
  /** The version that ran last. Empty if it was one that did not note it. */
  ran: string;
  /** Sites where the user may type a password without being asked. */
  trusted: string[];
  /** The name of the screen that the app's window was last on. */
  home: string;
  /** The names of the other screens that the user chose, whether or not they are connected. */
  chosen: string[];
  /** The screens in use now, `HOME` first. Elsewhere, a screen is its index in this list. */
  openScreens: string[];
  /** The layouts of the other screens, by name. */
  screens: Record<string, ScreenLayout>;
}

/** The bars whose buttons the user chooses. */
export type PinnedBar = 'buttons' | 'streamButtons';

export type Action =
  | { type: 'add'; id: string; url: string; screen?: number }
  | { type: 'remove'; id: string }
  | { type: 'reopen'; id: string }
  | { type: 'promote'; id: string }
  | { type: 'swap'; id: string; with: string }
  | { type: 'navigated'; id: string; url: string }
  /** The user typed another address for a stream. */
  | { type: 'goTo'; id: string; url: string }
  | { type: 'toggleFill'; id: string }
  | { type: 'toggleMute'; id: string }
  | { type: 'toggleAds'; id: string }
  /** What the user wants to hear of a stream in its present role. 0 mutes it. */
  | { type: 'volume'; id: string; volume: number }
  /** For all of the quiet others, also those that had a volume of their own. */
  | { type: 'quiet'; volume: number }
  /** A side for a new column there, a place in an existing one, or null for back to the others. */
  | {
      type: 'column';
      id: string;
      to: Side | { over: string; below: boolean } | null;
      screen?: number;
    }
  | { type: 'columnWidth'; id: string; width: number }
  | { type: 'columnHeights'; heights: Record<string, number> }
  /** The widths, by the column's number, stay as they were when the sizes were set. */
  | { type: 'resize'; sizes: Rect[]; widths?: Record<number, number>; screen?: number }
  | { type: 'resetSizes'; screen?: number }
  | { type: 'toggleFavourite'; url: string }
  /** Takes a site out of the favourites and of those visited last. */
  | { type: 'forgetSite'; url: string }
  /** The user opened a page in a stats panel. */
  | { type: 'visitPage'; url: string }
  | { type: 'namePage'; url: string; name: string }
  | { type: 'togglePage'; url: string; name: string }
  | { type: 'forgetPage'; url: string }
  | { type: 'panel'; change: Partial<PanelSettings>; screen: number }
  | { type: 'bar'; change: Partial<BarSettings>; screen: number }
  /** Puts a button in a bar, or takes it out. */
  | { type: 'pin'; bar: PinnedBar; button: string; on: boolean }
  | { type: 'moveButton'; bar: PinnedBar; button: string; before: string | null }
  | { type: 'layout'; layout: Layout; screen?: number }
  | { type: 'channel'; channel: Channel }
  | { type: 'ran'; version: string }
  | { type: 'welcomed' }
  | { type: 'trust'; site: string }
  | { type: 'distrustAll' }
  | { type: 'home'; name: string }
  | { type: 'choose'; names: string[] }
  /** `share` when the user has just chosen one: streams go there if nobody has put any there yet. */
  | { type: 'openScreens'; others: string[]; share?: boolean }
  | { type: 'move'; id: string; screen: number }
  /** Every stream gets the volume that this choice says, also those that had one of their own. */
  | { type: 'sound'; sound: SoundMode };

export const EMPTY_STATE: AppState = {
  version: 1,
  streams: [],
  welcome: true,
  mainId: null,
  layout: 'focus',
  sound: 'quiet',
  quiet: QUIET_VOLUME,
  sizes: {},
  favourites: [],
  recent: [],
  pages: { favourites: [], visited: [] },
  buttons: DEFAULT_BUTTONS,
  streamButtons: DEFAULT_STREAM_BUTTONS,
  closed: [],
  channel: 'stable',
  ran: '',
  trusted: [],
  home: '',
  chosen: [],
  openScreens: [HOME],
  screens: {},
};

/** The other screens are for keeping an eye on several streams, so they start with equal tiles. */
const NEW_SCREEN: ScreenLayout = { layout: 'grid', sizes: {} };

/** The screen a stream is on. The app's window takes in the streams of a screen that is away. */
export function screenOf(state: AppState, stream: Stream): number {
  return Math.max(0, state.openScreens.indexOf(stream.screen));
}

const nameOf = (state: AppState, screen: number) => state.openScreens[screen] ?? HOME;

/**
 * The state as if one screen were all there is, so that everything about layouts can ignore the
 * others. Without the main stream, the first one outside a column takes the large place.
 */
export function viewOf(state: AppState, screen: number): AppState {
  const streams = state.streams.filter((s) => screenOf(state, s) === screen);
  const tiled = streams.filter(isTiled);
  const mainId = (tiled.find((s) => s.id === state.mainId) ?? tiled[0])?.id ?? null;
  const own = screen === 0 ? state : (state.screens[nameOf(state, screen)] ?? NEW_SCREEN);
  return { ...state, streams, mainId, layout: own.layout, sizes: own.sizes };
}

function setLayout(state: AppState, screen: number, change: Partial<ScreenLayout>): AppState {
  if (screen === 0) return { ...state, ...change };
  const name = nameOf(state, screen);
  const own = { ...(state.screens[name] ?? NEW_SCREEN), ...change };
  return { ...state, screens: { ...state.screens, [name]: own } };
}

/** The stats panel of a screen. A new one starts with the page that the app's window has. */
export function panelOf(state: AppState, screen: number): PanelSettings {
  const own = screen === 0 ? state.panel : state.screens[nameOf(state, screen)]?.panel;
  return own ?? { ...DEFAULT_PANEL, url: state.panel?.url ?? null };
}

/** The toolbar of a screen. One that the user never changed is like that of the app's window. */
export function barOf(state: AppState, screen: number): BarSettings {
  const own = screen === 0 ? state.bar : state.screens[nameOf(state, screen)]?.bar;
  return own ?? state.bar ?? DEFAULT_BAR;
}

/** Whether there is anything to drag, or anywhere to drag it to. */
export function canArrange(state: AppState): boolean {
  return state.streams.length > (state.openScreens.length > 1 ? 0 : 1);
}

const sizesKey = (layout: Layout, count: number) => `${layout}-${count}`;

/** The sizes set by hand for what is on screen now, if there are any. */
export function ownSizes(state: AppState): Rect[] | undefined {
  return state.sizes[sizesKey(state.layout, state.streams.filter(isTiled).length)];
}

/** Whether anything on screen now has a size set by hand. */
export function canReset(state: AppState): boolean {
  const byHand = ({ column }: Stream) => !!column && (column.width ?? column.height) !== null;
  return !!ownSizes(state) || state.streams.some(byHand);
}

function editColumns(state: AppState, change: (c: Column, s: Stream) => Column): AppState {
  const streams = state.streams.map((s) => (s.column ? { ...s, column: change(s.column, s) } : s));
  return { ...state, streams };
}

/** Removed streams count too, because they return to their columns. */
function newColumnId(state: AppState): number {
  return 1 + Math.max(0, ...[...state.streams, ...state.closed].map((s) => s.column?.id ?? 0));
}

/** All streams of a column have to agree on its side and width. The first one decides. */
function agreed(streams: Stream[]): Stream[] {
  const first = new Map<number, Column>();
  return streams.map((s) => {
    if (!s.column) return s;
    const { side, width } = first.get(s.column.id) ?? s.column;
    if (!first.has(s.column.id)) first.set(s.column.id, s.column);
    return { ...s, column: { ...s.column, side, width } };
  });
}

/** The main stream is one outside the columns, for as long as there are any. */
function withMain(state: AppState): AppState {
  const main = state.streams.find((s) => s.id === state.mainId);
  if (main && isTiled(main)) return state;
  const tiled = state.streams.filter(isTiled);
  const near = main && tiled.find((s) => screenOf(state, s) === screenOf(state, main));
  const mainId = (near ?? tiled[0] ?? main ?? state.streams[0])?.id ?? null;
  return mainId === state.mainId ? state : { ...state, mainId };
}

function setColumn(state: AppState, action: Extract<Action, { type: 'column' }>): AppState {
  const { id, to } = action;
  const stream = state.streams.find((s) => s.id === id);
  if (!stream) return state;
  const others = state.streams.filter((s) => s !== stream);
  if (to && typeof to === 'object') {
    const index = others.findIndex((s) => s.id === to.over);
    const over = others[index];
    if (!over?.column) return state;
    const same = stream.column?.id === over.column.id;
    const column = { ...over.column, height: same ? (stream.column?.height ?? null) : null };
    const streams = others.toSpliced(index + (to.below ? 1 : 0), 0, {
      ...stream,
      screen: over.screen,
      column,
    });
    if (same && streams.every((s, i) => s.id === state.streams[i]?.id)) return state;
    return { ...state, streams };
  }
  const from = screenOf(state, stream);
  const screen = action.screen ?? from;
  if (state.openScreens[screen] === undefined) return state;
  if (!to && !stream.column && screen === from) return state;
  const alone = !others.some((s) => s.column && s.column.id === stream.column?.id);
  const width = alone ? (stream.column?.width ?? null) : null;
  const moved: Stream = {
    ...stream,
    screen: screen === from ? stream.screen : nameOf(state, screen),
    column: to ? { id: newColumnId(state), side: to, width, height: null } : null,
  };
  // The outermost place: columns go from left to right in the order of the streams.
  return { ...state, streams: to === 'left' ? [moved, ...others] : [...others, moved] };
}

function withRecent(recent: string[], url: string): string[] {
  const site = siteOf(url);
  return site ? [site, ...recent.filter((r) => r !== site)].slice(0, MAX_RECENT) : recent;
}

function edit(state: AppState, id: string, change: (s: Stream) => Stream): AppState {
  return { ...state, streams: state.streams.map((s) => (s.id === id ? change(s) : s)) };
}

/** The screen and the column belong to the place, so they stay when two streams trade places. */
function traded(streams: Stream[], a: string, b: string): Stream[] {
  const find = (id: string) => streams.find((s) => s.id === id) as Stream;
  return streams.map((s) => {
    if (s.id !== a && s.id !== b) return s;
    return { ...find(s.id === a ? b : a), screen: s.screen, column: s.column };
  });
}

/**
 * Without the main stream, the first one on a screen is large. So the one that was large there has to
 * come first when the main role goes to another screen, or two tiles would trade places by themselves.
 */
function keepLarge(streams: Stream[], view: AppState | undefined): Stream[] {
  if (view?.layout !== 'focus') return streams;
  const large = streams.find((s) => s.id === view.mainId);
  const first = streams.findIndex((s) => view.streams.some((x) => x.id === s.id));
  if (!large) return streams;
  return streams.filter((s) => s !== large).toSpliced(first, 0, large);
}

/** The view of the screen that a stream is on. */
function viewAround(state: AppState, id: string): AppState | undefined {
  const stream = state.streams.find((s) => s.id === id);
  return stream && viewOf(state, screenOf(state, stream));
}

/** Takes back what the user set for single streams. Removed ones count too, because they can return. */
function withVolumes(state: AppState, usual: Partial<Pick<Stream, 'volume' | 'quiet'>>): AppState {
  return {
    ...state,
    streams: state.streams.map((s) => ({ ...s, ...usual })),
    closed: state.closed.map((s) => ({ ...s, ...usual })),
  };
}

function setVolume(state: AppState, id: string, wanted: number): AppState {
  const stream = state.streams.find((s) => s.id === id);
  if (!stream || !Number.isFinite(wanted) || isSilenced(state, stream)) return state;
  const volume = toVolume(wanted);
  if (volume === heard(state, stream)) return state;
  const quiet = isQuiet(state, stream);
  // Muted this way, it comes back at its usual volume, and not at the last one before silence.
  if (volume === 0) {
    return edit(state, id, (s) => ({
      ...s,
      muted: true,
      ...(quiet ? { quiet: null } : { volume: 1 }),
    }));
  }
  return edit(state, id, (s) => ({
    ...s,
    muted: false,
    ...(quiet ? { quiet: volume } : { volume }),
  }));
}

export function reduce(state: AppState, action: Action): AppState {
  const next = change(state, action);
  return next === state ? state : withMain(next);
}

function change(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'add': {
      if (state.streams.length >= MAX_STREAMS || !isWebUrl(action.url)) return state;
      const stream: Stream = {
        id: action.id,
        url: action.url,
        fill: true,
        muted: false,
        volume: 1,
        quiet: null,
        blockAds: true,
        screen: nameOf(state, action.screen ?? 0),
        column: null,
      };
      return {
        ...state,
        streams: [...state.streams, stream],
        welcome: false,
        mainId: state.mainId ?? action.id,
        recent: withRecent(state.recent, action.url),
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
      const on = (n: number) => streams.filter((s) => isTiled(s) && screenOf(state, s) === n);
      const heir = on(screen)[0] ?? streams.find(isTiled);
      // The main stream's screen does not stay empty while another one has streams to spare.
      const comes = main && heir && on(screen).length === 0 && on(screenOf(state, heir)).length > 1;
      return {
        ...state,
        streams: comes
          ? streams.map((s) => (s === heir ? { ...s, screen: nameOf(state, screen) } : s))
          : streams,
        mainId: main ? (heir?.id ?? streams[0]?.id ?? null) : state.mainId,
        closed: [...state.closed, { ...rest, index, main }].slice(-MAX_CLOSED),
      };
    }
    case 'reopen': {
      const last = state.closed.at(-1);
      if (!last || state.streams.length >= MAX_STREAMS) return state;
      const { index, main, ...rest } = last;
      return {
        ...state,
        streams: agreed(state.streams.toSpliced(index, 0, { id: action.id, ...rest })),
        mainId: main || !state.mainId ? action.id : state.mainId,
        closed: state.closed.slice(0, -1),
      };
    }
    case 'promote': {
      const stream = state.streams.find((s) => s.id === action.id);
      if (!stream || action.id === state.mainId) return state;
      // A page in a column stays there, and the sound stays with the main stream.
      if (stream.column && state.streams.some(isTiled)) return state;
      // The two trade places, so every other tile stays where the eye expects it.
      const view = viewAround(state, action.id);
      const old = state.mainId ? viewAround(state, state.mainId) : undefined;
      // The large place on its own screen comes first, and then the one that the main stream has.
      const large = [view, old].find((v) => v?.layout === 'focus')?.mainId;
      const streams = large ? traded(state.streams, action.id, large) : state.streams;
      return {
        ...state,
        streams: large === state.mainId ? streams : keepLarge(streams, old),
        mainId: action.id,
      };
    }
    case 'swap': {
      const { id, with: other } = action;
      if (id === other || ![id, other].every((x) => state.streams.some((s) => s.id === x))) {
        return state;
      }
      const [a, b] = [id, other].map((x) => state.streams.find((s) => s.id === x));
      if (a?.column || b?.column) {
        const comes = a?.column ? id : other;
        const isMain = (id === state.mainId || other === state.mainId) && !(a?.column && b?.column);
        const streams = traded(state.streams, id, other);
        return { ...state, streams, mainId: isMain ? comes : state.mainId };
      }
      // The large place belongs to the main stream, so whichever moves there becomes that.
      const streams = traded(state.streams, id, other);
      const main = [id, other].find((x) => x === state.mainId);
      if (main && viewAround(state, main)?.layout === 'focus') {
        return { ...state, streams, mainId: main === id ? other : id };
      }
      return { ...state, streams };
    }
    case 'navigated':
      return isWebUrl(action.url)
        ? edit(state, action.id, (s) => ({ ...s, url: action.url }))
        : state;
    case 'goTo':
      return isWebUrl(action.url) && state.streams.some((s) => s.id === action.id)
        ? {
            ...edit(state, action.id, (s) => ({ ...s, url: action.url })),
            recent: withRecent(state.recent, action.url),
          }
        : state;
    case 'toggleFill':
      return edit(state, action.id, (s) => ({ ...s, fill: !s.fill }));
    case 'toggleMute':
      return edit(state, action.id, (s) => ({ ...s, muted: !s.muted }));
    case 'volume':
      return setVolume(state, action.id, action.volume);
    case 'quiet': {
      const quiet = toVolume(action.volume);
      return isVolume(quiet) ? { ...withVolumes(state, { quiet: null }), quiet } : state;
    }
    case 'toggleAds':
      return edit(state, action.id, (s) => ({ ...s, blockAds: !s.blockAds }));
    case 'resize': {
      const view = viewOf(state, action.screen ?? 0);
      const count = view.streams.filter(isTiled).length;
      if (count < 2 || !areShares(action.sizes, count)) return state;
      const sizes = { ...view.sizes, [sizesKey(view.layout, count)]: action.sizes };
      const { widths = {} } = action;
      const kept = editColumns(state, (c) => ({ ...c, width: widths[c.id] ?? c.width }));
      return setLayout(kept, action.screen ?? 0, { sizes });
    }
    case 'column':
      return setColumn(state, action);
    case 'columnWidth': {
      const column = state.streams.find((s) => s.id === action.id)?.column;
      if (!column || !Number.isFinite(action.width)) return state;
      const width = Math.max(MIN_COLUMN, Math.min(MAX_COLUMNS, action.width));
      return editColumns(state, (c) => (c.id === column.id ? { ...c, width } : c));
    }
    case 'columnHeights':
      return editColumns(state, (c, s) => {
        const height = action.heights[s.id];
        return isShare(height) ? { ...c, height } : c;
      });
    case 'resetSizes': {
      const view = viewOf(state, action.screen ?? 0);
      const key = sizesKey(view.layout, view.streams.filter(isTiled).length);
      const { [key]: _dropped, ...sizes } = view.sizes;
      const automatic = editColumns(state, (c, s) =>
        screenOf(state, s) === (action.screen ?? 0) ? { ...c, width: null, height: null } : c,
      );
      return setLayout(automatic, action.screen ?? 0, { sizes });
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
    case 'forgetSite': {
      const site = siteOf(action.url);
      const others = (sites: string[]) => sites.filter((s) => s !== site);
      return { ...state, favourites: others(state.favourites), recent: others(state.recent) };
    }
    case 'visitPage':
      return { ...state, pages: visitPage(state.pages, action.url, MAX_RECENT) };
    case 'namePage': {
      const pages = namePage(state.pages, action.url, action.name);
      return pages === state.pages ? state : { ...state, pages };
    }
    case 'togglePage': {
      const pages = togglePage(state.pages, action, MAX_FAVOURITES);
      return pages === state.pages ? state : { ...state, pages };
    }
    case 'forgetPage':
      return { ...state, pages: forgetPage(state.pages, action.url) };
    case 'panel': {
      const { screen, change } = action;
      return setLayout(state, screen, { panel: { ...panelOf(state, screen), ...change } });
    }
    case 'bar': {
      const { screen, change } = action;
      return setLayout(state, screen, { bar: parseBar({ ...barOf(state, screen), ...change }) });
    }
    case 'pin':
    case 'moveButton': {
      const { bar, button } = action;
      if (bar !== 'buttons' && bar !== 'streamButtons') return state;
      const change = <T extends string>(pins: Pins<T>) =>
        action.type === 'pin'
          ? pin(pins, button, action.on)
          : moveButton(pins, button, action.before);
      return bar === 'buttons'
        ? { ...state, buttons: change(state.buttons) }
        : { ...state, streamButtons: change(state.streamButtons) };
    }
    case 'layout':
      return setLayout(state, action.screen ?? 0, { layout: action.layout });
    case 'trust':
      return state.trusted.includes(action.site)
        ? state
        : { ...state, trusted: [...state.trusted, action.site] };
    case 'distrustAll':
      return state.trusted.length > 0 ? { ...state, trusted: [] } : state;
    case 'channel':
      return state.channel === action.channel ? state : { ...state, channel: action.channel };
    case 'ran': {
      const { version } = action;
      // Only the first time, so that someone on an alpha can choose stable versions for the future.
      return state.ran === version
        ? state
        : { ...state, ran: version, channel: joined(state.channel, version) };
    }
    case 'welcomed':
      return state.welcome ? { ...state, welcome: false } : state;
    case 'home': {
      const { name } = action;
      const old = state.home;
      if (name === old) return state;
      if (!old || !state.chosen.includes(name)) return { ...state, home: name };
      // The app's window came to a chosen screen, so the two screens trade what they show.
      const { [name]: layout, ...screens } = state.screens;
      return {
        ...state,
        home: name,
        chosen: state.chosen.map((n) => (n === name ? old : n)),
        streams: state.streams.map((s) => (s.screen === name ? { ...s, screen: old } : s)),
        screens: layout ? { ...screens, [old]: layout } : screens,
      };
    }
    case 'choose':
      return { ...state, chosen: [...new Set(action.names)].slice(0, MAX_SCREENS - 1) };
    case 'openScreens': {
      const others = action.others.slice(0, MAX_SCREENS - 1);
      const opened = { ...state, openScreens: [HOME, ...others] };
      if (JSON.stringify(opened.openScreens) === JSON.stringify(state.openScreens)) return state;
      const used = state.streams.some((s) => screenOf(opened, s) > 0);
      if (!action.share || others.length === 0 || used) return opened;
      // The main one stays, the others share the rest.
      let next = 0;
      const streams = state.streams.map((s) =>
        s.id === state.mainId || s.column
          ? s
          : { ...s, screen: others[next++ % others.length] as string },
      );
      return { ...opened, streams };
    }
    case 'move': {
      const stream = state.streams.find((s) => s.id === action.id);
      const { screen } = action;
      const name = state.openScreens[screen];
      if (!stream || name === undefined) return state;
      if (screenOf(state, stream) === screen) return state;
      // To the end, because the first place on a screen can be the large one.
      const others = state.streams.filter((s) => s !== stream);
      const { column } = stream;
      const own = column && { ...column, id: newColumnId(state), height: null };
      return { ...state, streams: [...others, { ...stream, screen: name, column: own }] };
    }
    case 'sound':
      return { ...withVolumes(state, { volume: 1, quiet: null }), sound: action.sound };
  }
}

export function soundFor(state: AppState, stream: Stream): { muted: boolean; volume: number } {
  if (stream.muted || isSilenced(state, stream)) return { muted: true, volume: 1 };
  const volume = isQuiet(state, stream) ? (stream.quiet ?? state.quiet) : stream.volume;
  return { muted: false, volume };
}

const isQuiet = (state: AppState, stream: Stream) =>
  state.sound === 'quiet' && stream.id !== state.mainId;

/** Whether the choice under "Sound" silences a stream, whatever its own volume is. */
export const isSilenced = (state: AppState, stream: Stream) =>
  state.sound === 'main' && stream.id !== state.mainId;

/**
 * Whether something plays at another volume than the choice under "Sound" says. A muted stream does not
 * count, because its tab shows that already.
 */
export const isCustom = (state: AppState) =>
  state.streams.some((s) => {
    const { muted, volume } = soundFor(state, s);
    return !muted && volume !== (isQuiet(state, s) ? state.quiet : 1);
  });

/** How loud a stream is now, from 0 to 1. */
export function heard(state: AppState, stream: Stream): number {
  const { muted, volume } = soundFor(state, stream);
  return muted ? 0 : volume;
}

/** Where everything goes on one screen, and the room between the columns. */
export interface Arrangement {
  columns: Map<string, Rect>;
  /** The streams outside the columns, the one in the large place first. */
  tiles: Map<string, Rect>;
  room: Rect;
  /** How wide each column is now, as a share of the stage. */
  widths: Record<number, number>;
}

export function arrangement(state: AppState, area: Rect): Arrangement {
  const { mainId } = state;
  const ids = state.streams.filter(isTiled).map((s) => s.id);
  const stacks = stacksOf(state.streams);
  const least = leastWidths(stacks, area.width);
  const sum = (widths: number[], side?: Side) =>
    widths.reduce((all, w, i) => (!side || stacks[i]?.side === side ? all + w : all), 0);
  const between = (widths: number[]): Rect => ({
    ...area,
    x: area.x + sum(widths, 'left'),
    width: area.width - sum(widths),
  });
  const arranged = (widths: number[], rects: Rect[] = [], order: string[] = []): Arrangement => ({
    columns: placeStacks(stacks, widths, area),
    tiles: new Map(rects.map((r, i) => [order[i] as string, r])),
    room: between(widths),
    widths: Object.fromEntries(stacks.map((s, i) => [s.id, (widths[i] as number) / area.width])),
  });
  if (ids.length === 0) {
    const edge = (i: number) => Math.round((area.width * i) / stacks.length);
    return arranged(stacks.map((_, i) => edge(i + 1) - edge(i)));
  }

  const focus = state.layout === 'focus' && mainId;
  const order = focus ? [mainId, ...ids.filter((id) => id !== mainId)] : ids;
  const room = between(least);
  const own = ownSizes(state)?.map((r) =>
    place(
      room.x + r.x * room.width,
      room.y + r.y * room.height,
      r.width * room.width,
      r.height * room.height,
    ),
  );
  if (own) return arranged(least, own, order);
  const rects = (focus ? focusLayout : gridLayout)(order.length, room);
  if (stacks.length === 0 || rects.length === 0) return arranged(least, rects, order);

  // The videos keep their size, and the columns take what is left beside them.
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const widths = widen(stacks, least, room.width - (right - left), area.width);
  const { x, width } = between(widths);
  const shift = x + Math.floor((width - (right - left)) / 2) - left;
  return arranged(
    widths,
    rects.map((r) => ({ ...r, x: r.x + shift })),
    order,
  );
}

export function placeStreams(state: AppState, area: Rect): Map<string, Rect> {
  const { columns, tiles } = arrangement(state, area);
  return new Map([...tiles, ...columns]);
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

const isScreenName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 200;

/** Anything smaller comes from a damaged file. A stream that small could not be seen or dragged. */
const LEAST_SHARE = 0.01;
const isShare = (value: unknown): value is number =>
  typeof value === 'number' && value >= LEAST_SHARE && value <= 1;

function parseColumn(raw: unknown): Column | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, side, width, height } = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(id) || (id as number) < 1) return null;
  if (side !== 'left' && side !== 'right') return null;
  return {
    id: id as number,
    side,
    width: isShare(width) ? width : null,
    height: isShare(height) ? height : null,
  };
}

function parseSettings(item: object): Omit<Stream, 'id'> | null {
  const { url, fill, muted, volume, quiet, blockAds, screen, column } = item as Record<
    string,
    unknown
  >;
  if (typeof url !== 'string' || !isWebUrl(url)) return null;
  return {
    url,
    fill: fill !== false,
    muted: muted === true,
    volume: isVolume(volume) ? volume : 1,
    quiet: isVolume(quiet) ? quiet : null,
    blockAds: blockAds !== false,
    screen: isScreenName(screen) ? screen : HOME,
    column: parseColumn(column),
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

function parseSites(raw: unknown, most: number): string[] {
  const sites = (Array.isArray(raw) ? raw : []).map((f) =>
    typeof f === 'string' ? siteOf(f) : null,
  );
  return [...new Set(sites.filter((site) => site !== null))].slice(0, most);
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
  const { layout, sizes, panel, bar } = (raw ?? {}) as Record<string, unknown>;
  return {
    layout: oneOf(LAYOUTS, layout, fallback),
    sizes: parseSizes(sizes),
    ...(panel ? { panel: parsePanel(panel) } : {}),
    ...(bar ? { bar: parseBar(bar) } : {}),
  };
}

function parseNames(raw: unknown): string[] {
  const names = (Array.isArray(raw) ? raw : []).filter(isScreenName);
  return [...new Set(names)].slice(0, MAX_SCREENS - 1);
}

function parseTrusted(raw: unknown): string[] {
  const sites = (Array.isArray(raw) ? raw : []).filter((s) => typeof s === 'string' && s !== '');
  return [...new Set<string>(sites)];
}

function parseScreens(raw: unknown): AppState['screens'] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const named = Object.entries(raw).filter(([name]) => isScreenName(name));
  return Object.fromEntries(
    named
      .slice(-MAX_KNOWN_SCREENS)
      .map(([name, item]) => [name, parseLayout(item, NEW_SCREEN.layout)]),
  );
}

/** Reads saved state without trusting it: anything malformed is dropped. */
function parseStatsPages(data: Record<string, unknown>): StatsPages {
  if (data.pages) {
    const { favourites, visited } = data.pages as Record<string, unknown>;
    return {
      favourites: parsePages(favourites, MAX_FAVOURITES),
      visited: parsePages(visited, MAX_RECENT),
    };
  }
  // Files of older versions only have the page that each panel starts with.
  const panels = [data, ...Object.values(data.screens ?? {})].map((own) => own?.panel);
  return { favourites: [], visited: parsePages(panels, MAX_RECENT) };
}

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
  return withMain({
    version: 1,
    streams: agreed(streams),
    // Files of versions before the tour do not say, and belong to people who know the app.
    welcome: data.welcome === true,
    mainId,
    ...parseLayout(data, EMPTY_STATE.layout),
    favourites: parseSites(data.favourites, MAX_FAVOURITES),
    recent: parseSites(data.recent, MAX_RECENT),
    pages: parseStatsPages(data),
    buttons: parseButtons(data.buttons),
    streamButtons: parsePins(data.streamButtons, DEFAULT_STREAM_BUTTONS),
    closed: parseClosed(data.closed),
    trusted: parseTrusted(data.trusted),
    // Older files have one switch for alphas and betas. Whoever turned it on did not ask for alphas in particular.
    channel: oneOf(CHANNELS, data.channel, data.previews === true ? 'beta' : 'stable'),
    ran: isVersion(data.ran) ? data.ran : '',
    sound: oneOf(SOUND_MODES, data.sound, EMPTY_STATE.sound),
    quiet: isVolume(data.quiet) ? data.quiet : EMPTY_STATE.quiet,
    home: isScreenName(data.home) ? data.home : EMPTY_STATE.home,
    chosen: parseNames(data.chosen),
    openScreens: [HOME],
    screens: parseScreens(data.screens),
  });
}
