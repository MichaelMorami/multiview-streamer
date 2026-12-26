import { focusLayout, gridLayout, type Rect } from './layout';
import { isWebUrl } from './url';

export const MAX_STREAMS = 16;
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

export interface AppState {
  version: 1;
  streams: Stream[];
  mainId: string | null;
  layout: Layout;
  sound: SoundMode;
}

export type Action =
  | { type: 'add'; id: string; url: string }
  | { type: 'remove'; id: string }
  | { type: 'promote'; id: string }
  | { type: 'swap'; id: string; with: string }
  | { type: 'navigated'; id: string; url: string }
  | { type: 'toggleFill'; id: string }
  | { type: 'toggleMute'; id: string }
  | { type: 'toggleAds'; id: string }
  | { type: 'layout'; layout: Layout }
  | { type: 'sound'; sound: SoundMode };

export const EMPTY_STATE: AppState = {
  version: 1,
  streams: [],
  mainId: null,
  layout: 'focus',
  sound: 'quiet',
};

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
      const streams = state.streams.filter((s) => s.id !== action.id);
      const mainId = state.mainId === action.id ? (streams[0]?.id ?? null) : state.mainId;
      return { ...state, streams, mainId };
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
  if (state.layout === 'grid' || !mainId) {
    const rects = gridLayout(ids.length, area);
    return new Map(rects.map((r, i) => [ids[i] as string, r]));
  }
  const order = [mainId, ...ids.filter((id) => id !== mainId)];
  return new Map(focusLayout(order.length, area).map((r, i) => [order[i] as string, r]));
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

/** Reads saved state without trusting it: anything malformed is dropped. */
export function parseState(raw: unknown): AppState {
  if (typeof raw !== 'object' || raw === null) return EMPTY_STATE;
  const data = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const streams: Stream[] = [];
  for (const item of Array.isArray(data.streams) ? data.streams : []) {
    if (typeof item !== 'object' || item === null || streams.length >= MAX_STREAMS) continue;
    const { id, url, fill, muted, blockAds } = item as Record<string, unknown>;
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    if (typeof url !== 'string' || !isWebUrl(url)) continue;
    seen.add(id);
    streams.push({
      id,
      url,
      fill: fill !== false,
      muted: muted === true,
      blockAds: blockAds !== false,
    });
  }
  const mainId = streams.find((s) => s.id === data.mainId)?.id ?? streams[0]?.id ?? null;
  return {
    version: 1,
    streams,
    mainId,
    layout: oneOf(LAYOUTS, data.layout, EMPTY_STATE.layout),
    sound: oneOf(SOUND_MODES, data.sound, EMPTY_STATE.sound),
  };
}
