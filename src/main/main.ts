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
  screen,
  session,
  type WebContents,
  WebContentsView,
  type WebPreferences,
} from 'electron';
import type { Command, Snapshot, TileConfig } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { dragEdge, type Edge, toShares } from '../shared/resize';
import {
  type Action,
  type AppState,
  LAYOUTS,
  MAX_STREAMS,
  ownSizes,
  placeStreams,
  reduce,
  SOUND_MODES,
  type Stream,
  soundFor,
} from '../shared/state';
import { parseStreamUrl } from '../shared/url';
import { AdBlocker } from './adblock';
import { buildMenu } from './menu';
import { StatsPanel } from './panel';
import { loadState, saveState } from './store';
import { Tile } from './tile';

const TOOLBAR_HEIGHT = 40;
const STALL_MS = Number(process.env.MV_STALL_MS) || 8_000;
const STILL_MS = Number(process.env.MV_STILL_MS) || 15_000;
/** A hidden toolbar shows itself while the pointer is this close to the top of the window. */
const PEEK_EDGE = 6;
const PEEK_CHECK_MS = 150;
/** What a streaming page may use. Everything else (camera, location, notifications…) is refused. */
const ALLOWED_PERMISSIONS = new Set([
  'fullscreen',
  'mediaKeySystem',
  // Lets an embedded player use its own cookies, which the engine permits here in any case.
  'storage-access',
  'top-level-storage-access',
]);

let win: BrowserWindow | undefined;
let streamSession: Session;
let stateFile = '';
let state: AppState;
let toolbarVisible = true;
let toolbarPeeking = false;
let peekTimer: NodeJS.Timeout | undefined;
let saveTimer: NodeJS.Timeout | undefined;
let sleepBlocker: number | undefined;
const tiles = new Map<string, Tile>();
/** Lies over the streams while the user drags them around. They would keep the pointer otherwise. */
let board: WebContentsView | undefined;
/** Made when it is first opened. */
let panel: StatsPanel | undefined;

const uiPreferences = (): WebPreferences => ({
  preload: join(__dirname, 'ui-preload.cjs'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  // The checker would download dictionaries, and the app only ever takes links.
  spellcheck: false,
});

/** The app's own pages stay where they are. */
function guardUi(contents: WebContents): void {
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function configFor(stream: Stream): TileConfig {
  const { muted, volume } = soundFor(state, stream);
  return { fill: stream.fill, audible: !muted, volume, stallMs: STALL_MS, stillMs: STILL_MS };
}

function dispatch(action: Action): void {
  const previous = state;
  state = reduce(state, action);
  if (state === previous) return;
  // Dragging an edge changes the state many times a second, so that is saved when it pauses.
  clearTimeout(saveTimer);
  if (action.type === 'resize') saveTimer = setTimeout(save, 500);
  else save();
  sync();
}

function save(): void {
  clearTimeout(saveTimer);
  saveState(stateFile, state);
}

function resize(id: string, edges: { edge: Edge; to: number }[]): void {
  const places = placeStreams(state, stage());
  const index = [...places.keys()].indexOf(id);
  let sizes = ownSizes(state) ?? toShares([...places.values()], stage());
  for (const { edge, to } of edges) sizes = dragEdge(sizes, index, edge, to);
  dispatch({ type: 'resize', sizes });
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
    // Back on top of the new stream. Not at other times, because it interrupts a drag.
    if (board) win.contentView.addChildView(board);
    panel?.raise();
  }
  keepAwake(state.streams.length > 0);
  if (board && state.streams.length < 2) setArranging(false);
  arrange();
}

/** The part of the window that belongs to the streams. */
function stage(): Rect {
  const [width = 0, height = 0] = win?.getContentSize() ?? [];
  const top = toolbarVisible || toolbarPeeking ? TOOLBAR_HEIGHT : 0;
  return { x: 0, y: top, width, height: Math.max(0, height - top) };
}

/** The panel and the layer for dragging would be in each other's way, so opening one closes the other. */
function setPanel(on: boolean): void {
  if (!win || on === !!panel?.shown) return;
  if (on) {
    setArranging(false);
    if (!panel) {
      panel = new StatsPanel(win, uiPreferences(), streamSession, publish);
      guardUi(panel.ui);
      if (state.statsUrl) panel.open(state.statsUrl);
    }
    panel.show();
  } else {
    panel?.hide();
  }
  arrange();
}

function setPanelPage(input: string): boolean {
  const url = parseStreamUrl(input);
  if (!url || !panel) return false;
  dispatch({ type: 'statsPage', url });
  panel.open(url);
  arrange();
  return true;
}

function setArranging(on: boolean): void {
  if (!win || on === !!board || (on && state.streams.length < 2)) return;
  if (on) setPanel(false);
  if (board) {
    win.contentView.removeChildView(board);
    board.webContents.close();
    board = undefined;
  } else {
    board = new WebContentsView({ webPreferences: uiPreferences() });
    board.setBackgroundColor('#00000000');
    guardUi(board.webContents);
    win.contentView.addChildView(board);
    void board.webContents.loadFile(join(__dirname, 'board.html'));
    board.webContents.focus();
  }
  arrange();
}

function arrange(): void {
  if (!win) return;
  const area = stage();
  board?.setBounds(area);
  panel?.setStage(area);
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
    toolbarPeeking,
    arranging: !!board,
    panel: panel?.info ?? { shown: false, page: null },
    stage: stage(),
    fullScreen: win.isFullScreen(),
    platform: process.platform,
  };
  win.webContents.send('ui:snapshot', snapshot);
  board?.webContents.send('ui:snapshot', snapshot);
  panel?.ui.send('ui:snapshot', snapshot);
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
  toolbarPeeking = false;
  clearInterval(peekTimer);
  // The streams cover the window and keep pointer events to themselves, so look where it is.
  if (!visible) peekTimer = setInterval(updatePeek, PEEK_CHECK_MS);
  showWindowButtons();
  arrange();
}

function showWindowButtons(): void {
  if (process.platform !== 'darwin') return;
  win?.setWindowButtonVisibility(toolbarVisible || toolbarPeeking);
}

function updatePeek(): void {
  if (!win) return;
  const pointer = screen.getCursorScreenPoint();
  const { x, y, width } = win.getContentBounds();
  const depth = pointer.y - y;
  const inside = pointer.x >= x && pointer.x < x + width && depth >= 0;
  const peek = inside && depth < (toolbarPeeking ? TOOLBAR_HEIGHT : PEEK_EDGE);
  if (peek === toolbarPeeking) return;
  toolbarPeeking = peek;
  showWindowButtons();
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

function toggleAds(id: string): void {
  dispatch({ type: 'toggleAds', id });
  tiles.get(id)?.reload();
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
    case 'swap':
      dispatch({ type: 'swap', id: command.id, with: command.with });
      return true;
    case 'resize':
      resize(command.id, command.edges);
      return true;
    case 'resetSizes':
      dispatch({ type: 'resetSizes' });
      return true;
    case 'toggleFavourite':
      dispatch({ type: 'toggleFavourite', url: String(command.url) });
      return true;
    case 'arranging':
      setArranging(command.on === true);
      return true;
    case 'panel':
      setPanel(command.on === true);
      return true;
    case 'panelPage':
      return setPanelPage(String(command.input));
    case 'panelHome':
      if (state.statsUrl) panel?.open(state.statsUrl);
      return true;
    case 'panelBack':
      panel?.back();
      return true;
    case 'panelReload':
      panel?.reload();
      return true;
    case 'panelFollow':
      panel?.followBlocked();
      return true;
    case 'toggleAds':
      toggleAds(command.id);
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
    case 'toolbar':
      setToolbar(command.visible === true);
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
    [win?.webContents, board?.webContents, panel?.ui].some(
      (ui) => ui && event.sender === ui && event.senderFrame === ui.mainFrame,
    );

  ipcMain.handle('ui:command', (event, command: Command) => fromUi(event) && run(command));
  ipcMain.handle('ui:ready', (event) => {
    if (fromUi(event)) publish();
  });
  // Stream pages can only ask for their own tile's settings and say how their video is doing.
  ipcMain.handle('tile:hello', (event) => tileOf(event.sender.id)?.getConfig() ?? null);
  ipcMain.on('tile:health', (event, health: unknown) => {
    if (health === 'playing' || health === 'stalled' || health === 'still')
      tileOf(event.sender.id)?.onHealth(health);
  });
}

function createStreamSession(): Session {
  const s = session.fromPartition('persist:streams');
  // Some sites turn away anything that is not plain Chrome, which the engine otherwise is.
  s.setUserAgent(
    s
      .getUserAgent()
      .replace(/ (?!Chrome|Safari|Mozilla|AppleWebKit)[\w-]+\/[\d.]+(?= (Chrome|Safari))/g, '')
      // Like Chrome, give only the major version.
      .replace(/(Chrome\/\d+)[\d.]+/, '$1.0.0.0'),
  );
  // Browsers with this engine send these with every secure request, and Electron leaves them out.
  const major = process.versions.chrome?.split('.')[0];
  const platform = { darwin: 'macOS', win32: 'Windows' }[process.platform as string] ?? 'Linux';
  s.webRequest.onBeforeSendHeaders({ urls: ['https://*/*'] }, ({ requestHeaders }, done) =>
    done({
      requestHeaders: {
        ...requestHeaders,
        'sec-ch-ua': `"Chromium";v="${major}"`,
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': `"${platform}"`,
      },
    }),
  );
  const adBlocker = new AdBlocker(
    join(app.getPath('userData'), 'advert-rules.bin'),
    process.env.MV_AD_LISTS?.split(' '),
  );
  void adBlocker.start();
  s.webRequest.onBeforeRequest((details, done) => {
    const allowed = state.streams.some(
      ({ id, blockAds }) => !blockAds && tiles.get(id)?.contents.id === details.webContentsId,
    );
    done({ cancel: !allowed && adBlocker.blocks(details) });
  });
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
    webPreferences: uiPreferences(),
  });
  guardUi(win.webContents);
  win.on('resize', arrange);
  win.on('enter-full-screen', arrange);
  win.on('leave-full-screen', arrange);
  win.on('closed', () => {
    win = undefined;
    save();
    board?.webContents.close();
    board = undefined;
    panel?.close();
    panel = undefined;
    for (const tile of tiles.values()) tile.close();
    tiles.clear();
    clearInterval(peekTimer);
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
      reopen: () => dispatch({ type: 'reopen', id: randomUUID() }),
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
      toggleAdsMain: withMain((s) => toggleAds(s.id)),
      toggleLayout: () => dispatch({ type: 'layout', layout: next(LAYOUTS, state.layout) }),
      toggleArranging: () => setArranging(!board),
      togglePanel: () => setPanel(!panel?.shown),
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
