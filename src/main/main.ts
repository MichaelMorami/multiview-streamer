import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  powerSaveBlocker,
  type Session,
  session,
} from 'electron';
import type { Command, Snapshot, TileConfig } from '../shared/ipc';
import {
  type Action,
  type AppState,
  LAYOUTS,
  MAX_STREAMS,
  placeStreams,
  reduce,
  SOUND_MODES,
  type Stream,
  soundFor,
} from '../shared/state';
import { parseStreamUrl } from '../shared/url';
import { buildMenu } from './menu';
import { loadState, saveState } from './store';
import { Tile } from './tile';

const TOOLBAR_HEIGHT = 40;
const STALL_MS = Number(process.env.MV_STALL_MS) || 20_000;
/** What a streaming page may use. Everything else (camera, location, notifications…) is refused. */
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'mediaKeySystem']);

let win: BrowserWindow | undefined;
let streamSession: Session;
let stateFile = '';
let state: AppState;
let toolbarVisible = true;
let sleepBlocker: number | undefined;
const tiles = new Map<string, Tile>();

function configFor(stream: Stream): TileConfig {
  const { muted, volume } = soundFor(state, stream);
  return { fill: stream.fill, audible: !muted, volume, stallMs: STALL_MS };
}

function dispatch(action: Action): void {
  const previous = state;
  state = reduce(state, action);
  if (state === previous) return;
  saveState(stateFile, state);
  sync();
}

/** Makes the tiles on screen match the state. */
function sync(): void {
  if (!win) return;
  for (const [id, tile] of tiles) {
    if (state.streams.some((s) => s.id === id)) continue;
    tiles.delete(id);
    win.contentView.removeChildView(tile.view);
    tile.close();
  }
  for (const stream of state.streams) {
    const config = configFor(stream);
    const existing = tiles.get(stream.id);
    if (existing) {
      existing.configure(config);
      continue;
    }
    const tile = new Tile(stream.url, streamSession, config, {
      changed: publish,
      navigated: (url) => dispatch({ type: 'navigated', id: stream.id, url }),
    });
    tiles.set(stream.id, tile);
    win.contentView.addChildView(tile.view);
  }
  keepAwake(state.streams.length > 0);
  arrange();
}

function arrange(): void {
  if (!win) return;
  const [width = 0, height = 0] = win.getContentSize();
  const top = toolbarVisible ? TOOLBAR_HEIGHT : 0;
  const area = { x: 0, y: top, width, height: Math.max(0, height - top) };
  for (const [id, rect] of placeStreams(state, area)) tiles.get(id)?.setRect(rect);
  publish();
}

function publish(): void {
  if (!win || win.webContents.isDestroyed()) return;
  const snapshot: Snapshot = {
    state,
    tiles: Object.fromEntries(
      [...tiles].map(([id, t]) => [
        id,
        {
          title: t.title,
          status: t.status,
          blockedPopups: t.blockedPopups,
          blockedUrl: t.blockedUrl,
          rect: t.rect,
        },
      ]),
    ),
    toolbarVisible,
    fullScreen: win.isFullScreen(),
    platform: process.platform,
  };
  win.webContents.send('ui:snapshot', snapshot);
}

function keepAwake(on: boolean): void {
  if (on && sleepBlocker === undefined) {
    sleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!on && sleepBlocker !== undefined) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = undefined;
  }
}

function setToolbar(visible: boolean): void {
  toolbarVisible = visible;
  if (process.platform === 'darwin') win?.setWindowButtonVisibility(visible);
  arrange();
}

function promote(id: string): void {
  dispatch({ type: 'promote', id });
  tiles.get(id)?.unmute();
}

function toggleMute(id: string): void {
  dispatch({ type: 'toggleMute', id });
  if (state.streams.find((s) => s.id === id)?.muted === false) tiles.get(id)?.unmute();
}

function next<T>(options: readonly T[], current: T): T {
  return options[(options.indexOf(current) + 1) % options.length] as T;
}

function run(command: Command): boolean {
  switch (command.type) {
    case 'add': {
      const url = parseStreamUrl(String(command.input));
      if (!url || state.streams.length >= MAX_STREAMS) return false;
      dispatch({ type: 'add', id: randomUUID(), url });
      return true;
    }
    case 'promote':
      promote(command.id);
      return true;
    case 'toggleMute':
      toggleMute(command.id);
      return true;
    case 'remove':
    case 'toggleFill':
      dispatch({ type: command.type, id: command.id });
      return true;
    case 'reload':
      tiles.get(command.id)?.reload();
      return true;
    case 'followBlocked':
      tiles.get(command.id)?.followBlocked();
      return true;
    case 'layout':
      if (LAYOUTS.includes(command.layout)) dispatch(command);
      return true;
    case 'sound':
      if (SOUND_MODES.includes(command.sound)) dispatch(command);
      return true;
    case 'hideToolbar':
      setToolbar(false);
      return true;
    default:
      return false;
  }
}

function tileOf(contentsId: number): Tile | undefined {
  return [...tiles.values()].find((t) => !t.contents.isDestroyed() && t.contents.id === contentsId);
}

function registerIpc(): void {
  const fromUi = (event: IpcMainInvokeEvent) =>
    event.sender === win?.webContents && event.senderFrame === win.webContents.mainFrame;

  ipcMain.handle('ui:command', (event, command: Command) => fromUi(event) && run(command));
  ipcMain.handle('ui:ready', (event) => {
    if (fromUi(event)) publish();
  });
  // Stream pages can only ask for their own tile's settings and say how their video is doing.
  ipcMain.handle('tile:hello', (event) => tileOf(event.sender.id)?.getConfig() ?? null);
  ipcMain.on('tile:health', (event, health: unknown) => {
    if (health === 'playing' || health === 'stalled') tileOf(event.sender.id)?.onHealth(health);
  });
}

function createStreamSession(): Session {
  const s = session.fromPartition('persist:streams');
  // Some sites turn away anything that is not plain Chrome, which the engine otherwise is.
  s.setUserAgent(
    s
      .getUserAgent()
      .replace(/ (?!Chrome|Safari|Mozilla|AppleWebKit)[\w-]+\/[\d.]+(?= (Chrome|Safari))/g, ''),
  );
  s.setPermissionRequestHandler((_wc, permission, done) =>
    done(ALLOWED_PERMISSIONS.has(permission)),
  );
  s.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
  s.on('will-download', (event) => event.preventDefault());
  return s;
}

function mainStream(): Stream | undefined {
  return state.streams.find((s) => s.id === state.mainId);
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 850,
    minWidth: 640,
    minHeight: 400,
    title: 'MultiView Streamer',
    backgroundColor: '#0b0d10',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 13 },
    webPreferences: {
      preload: join(__dirname, 'ui-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // The checker would download dictionaries, and the app only ever takes links.
      spellcheck: false,
    },
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('resize', arrange);
  win.on('enter-full-screen', arrange);
  win.on('leave-full-screen', arrange);
  win.on('closed', () => {
    win = undefined;
    for (const tile of tiles.values()) tile.close();
    tiles.clear();
    keepAwake(false);
  });
  void win.loadFile(join(__dirname, 'index.html'));
  sync();
}

function installMenu(): void {
  const withMain = (act: (stream: Stream) => void) => () => {
    const stream = mainStream();
    if (stream) act(stream);
  };
  Menu.setApplicationMenu(
    buildMenu({
      openAdd: () => {
        if (!toolbarVisible) setToolbar(true);
        win?.webContents.focus();
        win?.webContents.send('ui:open-add');
      },
      promoteAt: (index) => {
        const stream = state.streams[index];
        if (stream) promote(stream.id);
      },
      reloadMain: withMain((s) => tiles.get(s.id)?.reload()),
      reloadAll: () => {
        for (const tile of tiles.values()) tile.reload();
      },
      toggleFillMain: withMain((s) => dispatch({ type: 'toggleFill', id: s.id })),
      toggleMuteMain: withMain((s) => toggleMute(s.id)),
      toggleLayout: () => dispatch({ type: 'layout', layout: next(LAYOUTS, state.layout) }),
      cycleSound: () => dispatch({ type: 'sound', sound: next(SOUND_MODES, state.sound) }),
      toggleToolbar: () => setToolbar(!toolbarVisible),
    }),
  );
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    stateFile = join(app.getPath('userData'), 'streams.json');
    state = loadState(stateFile);
    streamSession = createStreamSession();
    registerIpc();
    installMenu();
    createWindow();
  });
} else {
  app.quit();
}
