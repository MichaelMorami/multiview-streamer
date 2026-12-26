import type { Rect } from './layout';
import type { AppState, Layout, SoundMode } from './state';

export type TileStatus = 'loading' | 'ready' | 'reconnecting' | 'failed';

export interface TileInfo {
  title: string;
  status: TileStatus;
  blockedPopups: number;
  /** An address on another site that the page tried to take the tile to. */
  blockedUrl: string | null;
  rect: Rect;
}

export interface Snapshot {
  state: AppState;
  tiles: Record<string, TileInfo>;
  toolbarVisible: boolean;
  /** The toolbar is hidden, and shows only while the pointer is at the top of the window. */
  toolbarPeeking: boolean;
  fullScreen: boolean;
  platform: string;
}

export type Command =
  | { type: 'add'; input: string }
  | {
      type:
        | 'remove'
        | 'promote'
        | 'reload'
        | 'toggleFill'
        | 'toggleMute'
        | 'toggleAds'
        | 'followBlocked';
      id: string;
    }
  | { type: 'layout'; layout: Layout }
  | { type: 'sound'; sound: SoundMode }
  | { type: 'toolbar'; visible: boolean };

export interface UiApi {
  send(command: Command): Promise<boolean>;
  onSnapshot(listener: (snapshot: Snapshot) => void): void;
  onOpenAdd(listener: () => void): void;
}

/** What a tile's page helper needs to know. */
export interface TileConfig {
  fill: boolean;
  audible: boolean;
  volume: number;
  stallMs: number;
}

export type TileHealth = 'playing' | 'stalled';
