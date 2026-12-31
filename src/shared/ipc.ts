import type { BarSettings } from './bar';
import type { Side } from './columns';
import type { Rect } from './layout';
import type { Edge } from './resize';
import type { SiteLooks } from './sites';
import type { AppState, Layout, PinnedBar, SoundMode } from './state';
import type { Tour } from './tour';
import type { UpdateInfo } from './update';

export type TileStatus = 'loading' | 'ready' | 'reconnecting' | 'failed' | 'asking' | 'dangerous';

export interface TileInfo {
  title: string;
  /** The registrable domain, which stands for the site when it has no icon. */
  site: string;
  /** The site's own icon, as a data address. */
  icon: string | null;
  status: TileStatus;
  blockedPopups: number;
  /** An address on another site that the page tried to take the tile to. */
  blockedUrl: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  rect: Rect;
  /** The screen it is on. Its place is counted from that screen's window. */
  screen: number;
}

/** The stats panel of a screen. It has no page until the user has chosen one. */
export interface PanelInfo {
  out: boolean;
  /** It is hidden, and the pointer is near the edge that it comes from. */
  near: boolean;
  pinned: boolean;
  /** Shows the user's pages, also over the page that is open. */
  start: boolean;
  page: {
    url: string;
    title: string;
    status: TileStatus;
    blockedUrl: string | null;
    canGoBack: boolean;
  } | null;
}

/** The toolbar of a screen. While the user arranges the streams, it does not hide. */
export interface BarInfo extends BarSettings {
  out: boolean;
  near: boolean;
}

export interface Snapshot {
  state: AppState;
  tiles: Record<string, TileInfo>;
  bar: BarInfo;
  /** The stream whose corner has buttons now. */
  corner: string | null;
  /** The menu of a stream that is open on this screen. */
  menu: StreamMenuInfo | null;
  /** The screen of the page that this is sent to. 0 is the app's window. */
  screen: number;
  /** How many screens are connected. */
  displays: number;
  /** Where a stream dragged in from another screen would land. */
  goal: Goal | null;
  /** The streams are covered by a layer on which they can be dragged. */
  arranging: boolean;
  panel: PanelInfo;
  /** The part of the window that belongs to the streams. */
  stage: Rect;
  fullScreen: boolean;
  /** A newer version of the app, if there is one. */
  update: UpdateInfo | null;
  /** Only in the app's own window. */
  tour: Tour | null;
  platform: string;
}

export interface StreamMenuInfo {
  /** The stream. */
  id: string;
  /** Where its left top corner should be in the window. */
  x: number;
  y: number;
  /** Only the box to type another address in, this wide. */
  address: number | null;
}

export interface Goal {
  screen: number;
  /** The stream to trade places with. Without one, the dragged stream joins that screen. */
  id: string | null;
  /** The stream becomes a column at this side of that screen. */
  side?: Side | null;
}

export type Command =
  | { type: 'add'; input: string }
  | {
      type: 'remove' | 'promote' | 'reload' | 'toggleFill' | 'toggleMute' | 'toggleAds';
      id: string;
    }
  | { type: 'back' | 'forward'; id: string }
  | { type: 'volume'; id: string; volume: number }
  /** The wheel turned up by this many pixels, above the volume bar. */
  | { type: 'scroll'; id: string; pixels: number }
  /** The user has hold of the volume bar or a button, and the pointer can leave the stream meanwhile. */
  | { type: 'cornerHold'; on: boolean }
  /** With the address that the user was shown. */
  | { type: 'followBlocked'; id: string; url: string }
  | { type: 'openAnyway'; id: string }
  | { type: 'panelFollow'; url: string }
  /** While dragging, and at its end. The position is counted from the sender's stage. */
  | { type: 'dragOver' | 'drop'; id: string; x: number; y: number }
  | { type: 'dragEnd' }
  /** The user typed another address for this stream, in its menu. */
  | { type: 'goTo'; id: string; input: string }
  /** These open a menu of the system at the pointer. */
  | { type: 'chooseScreens' | 'chooseSound' }
  /** The place is counted from the sender's page. With a width, it is a box for another address. */
  | { type: 'streamMenu'; id: string; x: number; y: number; address?: number }
  | { type: 'closeMenu' }
  | { type: 'openAdd' | 'reloadAll' | 'reopen' }
  /** The toolbar's page covers the window while it shows a list. */
  | { type: 'barCover'; on: boolean; list?: 'more' | 'other' }
  | { type: 'barShow' }
  /** The user drags the window by the toolbar, until it is off again. */
  | { type: 'windowDrag'; on: boolean }
  | { type: 'windowZoom' }
  | { type: 'barSide'; side: BarSettings['side'] }
  | { type: 'barHiding'; on: boolean }
  /** While the user drags the edge of the toolbar, and at the end. */
  | { type: 'barWidth'; width: number; done: boolean }
  | { type: 'pin'; bar: PinnedBar; button: string; on: boolean }
  /** The user dragged a button to the place before another one, or to the end. */
  | { type: 'moveButton'; bar: PinnedBar; button: string; before: string | null }
  /** Gets the newer version, or restarts into it when it is ready. */
  | { type: 'update' }
  | { type: 'swap'; id: string; with: string }
  | { type: 'column'; id: string; to: Side | { over: string; below: boolean } | null }
  /** The new position of the edge, as a share of the sender's stage. */
  | { type: 'columnWidth' | 'columnHeight'; id: string; to: number }
  | { type: 'resize'; id: string; edges: { edge: Edge; to: number }[] }
  | { type: 'resetSizes' }
  | { type: 'toggleFavourite' | 'forgetSite'; url: string }
  /** About the user's pages for the stats panel. */
  | { type: 'togglePage' | 'forgetPage'; url: string }
  | { type: 'arranging' | 'panelPin' | 'panelHold' | 'panelStart'; on: boolean }
  | { type: 'panelPage'; input: string }
  /** While the user drags the edge of the panel, and at the end. */
  | { type: 'panelWidth'; width: number; done: boolean }
  | { type: 'panelShow' | 'panelBack' | 'panelReload' }
  /** From the start, on to the next step, or out of it. */
  | { type: 'tour'; to: 'start' | 'next' | 'skip' }
  /** How high the bubble has to be for its text. */
  | { type: 'tourSize'; height: number }
  | { type: 'layout'; layout: Layout }
  | { type: 'sound'; sound: SoundMode };

export interface UiApi {
  send(command: Command): Promise<boolean>;
  onSnapshot(listener: (snapshot: Snapshot) => void): void;
  /** Comes before the first snapshot, and again when the user's sites or their icons change. */
  onLooks(listener: (looks: SiteLooks) => void): void;
  onOpenAdd(listener: () => void): void;
}

/** What a tile's page helper needs to know. */
export interface TileConfig {
  fill: boolean;
  audible: boolean;
  volume: number;
  stallMs: number;
  /** How long the picture may stay the same while the video says that it is playing. */
  stillMs: number;
}

/** Playing means that the picture moves. Still means that it does not, although time passes. */
export type TileHealth = 'playing' | 'stalled' | 'still';
