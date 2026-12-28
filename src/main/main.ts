import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  type Display,
  dialog,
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
import { columnHeightsAt, columnWidthAt, sideAt } from '../shared/drop';
import type { Command, Goal, Snapshot, TileConfig } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { panelRect } from '../shared/panel';
import { dragEdge, type Edge, toShares } from '../shared/resize';
import {
  type Action,
  type AppState,
  arrangement,
  canArrange,
  LAYOUTS,
  MAX_STREAMS,
  ownSizes,
  panelOf,
  placeStreams,
  reduce,
  SOUND_MODES,
  type Stream,
  screenOf,
  soundFor,
  viewOf,
} from '../shared/state';
import { parseStreamUrl } from '../shared/url';
import { isPreview } from '../shared/version';
import { AdBlocker } from './adblock';
import { DangerList } from './danger';
import { HomeGuard } from './home';
import { buildMenu } from './menu';
import { StatsPanel } from './panel';
import { PasswordGuard } from './password';
import {
  centredOn,
  coverScreen,
  createScreenWindow,
  namedDisplays,
  retire,
  showScreensMenu,
} from './screens';
import { loadState, saveState } from './store';
import { Tile } from './tile';
import { Updater } from './update';

/** Set by scripts/build.mjs. The key is empty in builds that are not releases. */
declare const UPDATE_KEY: string;
declare const UPDATE_URL: string;

const TOOLBAR_HEIGHT = 40;
const STALL_MS = Number(process.env.MV_STALL_MS) || 8_000;
const STILL_MS = Number(process.env.MV_STILL_MS) || 15_000;
/** A hidden toolbar shows itself while the pointer is this close to the top of the window. */
const PEEK_EDGE = 6;
const PEEK_CHECK_MS = 150;
const REPLACE_MS = 2_000;
/** What a streaming page may use. Everything else (camera, location, notifications…) is refused. */
const ALLOWED_PERMISSIONS = new Set([
  'fullscreen',
  'mediaKeySystem',
  // Lets an embedded player use its own cookies, which the engine permits here in any case.
  'storage-access',
  'top-level-storage-access',
]);

/** One window, on one screen. */
interface Pane {
  window: BrowserWindow;
  /** The name of the screen it was made for. The app's own window can be on any. */
  screen?: string;
  /** Lies over the streams while the user drags them around. They would keep the pointer otherwise. */
  board?: WebContentsView;
  panel: StatsPanel;
  toolbar: boolean;
  /** Its toolbar is hidden, and shows only while the pointer is at the top. */
  peeking: boolean;
}

/** The app's window, then one for each other screen in use. A stream's screen is an index in here. */
let panes: Pane[] = [];
let win: BrowserWindow | undefined;
let arranging = false;
/** The stream whose link the user typed just now. */
let added = '';
let goal: Goal | null = null;
let screensTimer: NodeJS.Timeout | undefined;
let quitting = false;
let streamSession: Session;
let stateFile = '';
let state: AppState;
let peekTimer: NodeJS.Timeout | undefined;
let saveTimer: NodeJS.Timeout | undefined;
let sleepBlocker: number | undefined;
let updater: Updater | undefined;
let restarting = false;
let distrustAll = () => {};
let dangers: DangerList;
const tiles = new Map<string, Tile>();
/** The window that each tile is in now. */
const hosts = new Map<string, BrowserWindow>();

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
  // A page can change its address just as often.
  if (['resize', 'columnWidth', 'columnHeights', 'navigated'].includes(action.type))
    saveTimer = setTimeout(save, 500);
  else save();
  sync();
}

function save(): void {
  clearTimeout(saveTimer);
  saveState(stateFile, state);
}

function resize(index: number, id: string, edges: { edge: Edge; to: number }[]): void {
  const view = viewOf(state, index);
  const area = stage(index);
  const { tiles: places, room, widths } = arrangement(view, area);
  const held = [...places.keys()].indexOf(id);
  if (held < 0) return;
  let sizes = ownSizes(view) ?? toShares([...places.values()], room);
  for (const { edge, to } of edges) {
    const sideways = edge === 'left' || edge === 'right';
    // The pointer is counted from the whole stage, and the sizes from the room between columns.
    const inRoom = sideways ? (area.x + to * area.width - room.x) / room.width : to;
    sizes = dragEdge(sizes, held, edge, inRoom);
  }
  dispatch({ type: 'resize', sizes, widths, screen: index });
}

function resizeColumn(index: number, command: Extract<Command, { to: number }>): void {
  const { type, id, to } = command;
  const view = viewOf(state, index);
  const area = stage(index);
  if (type === 'columnWidth') {
    const width = columnWidthAt(view, area, id, area.x + to * area.width);
    if (width !== null) dispatch({ type, id, width });
  } else {
    const heights = columnHeightsAt(view, area, id, area.y + to * area.height);
    if (heights) dispatch({ type: 'columnHeights', heights });
  }
}

/** Makes the tiles on screen match the state. */
function sync(): void {
  if (!win) return;
  for (const [id, tile] of tiles) {
    if (state.streams.some((s) => s.id === id)) continue;
    hosts.get(id)?.contentView.removeChildView(tile.view);
    hosts.delete(id);
    tiles.delete(id);
    tile.close();
  }
  for (const stream of state.streams) {
    const config = configFor(stream);
    const existing = tiles.get(stream.id);
    existing?.configure(config);
    const tile =
      existing ??
      new Tile(
        stream.url,
        streamSession,
        config,
        {
          changed: publish,
          navigated: (url) => dispatch({ type: 'navigated', id: stream.id, url }),
          gone: () => replace(stream.id),
        },
        stream.id === added,
      );
    tiles.set(stream.id, tile);
    house(stream.id, tile, panes[screenOf(state, stream)] ?? (panes[0] as Pane));
  }
  keepAwake(state.streams.length > 0);
  if (!canArrange(state)) arranging = false;
  layBoards();
  arrange();
}

/** A page closed itself. Its stream gets a new view, though not at once, or it could do this in a loop. */
function replace(id: string): void {
  const tile = tiles.get(id);
  if (!win || quitting || !tile) return;
  hosts.get(id)?.contentView.removeChildView(tile.view);
  hosts.delete(id);
  tiles.delete(id);
  setTimeout(sync, REPLACE_MS);
}

/** Puts a tile in a window. The page plays on when it comes from another one. */
function house(id: string, tile: Tile, { window, board, panel }: Pane): void {
  const old = hosts.get(id);
  if (old === window) return;
  if (old && !old.isDestroyed()) old.contentView.removeChildView(tile.view);
  hosts.set(id, window);
  window.contentView.addChildView(tile.view);
  // Back on top of the new stream. Not at other times, because it interrupts a drag.
  if (board) window.contentView.addChildView(board);
  panel.raise();
}

/** The part of a window that belongs to the streams. */
function stage(index: number): Rect {
  const pane = panes[index];
  if (!pane) return { x: 0, y: 0, width: 0, height: 0 };
  return pane.panel.room(belowToolbar(pane), panelOf(state, index));
}

/** A window without its toolbar: the streams, and the stats panel when that stays open. */
function belowToolbar({ window, toolbar, peeking }: Pane): Rect {
  const [width = 0, height = 0] = window.getContentSize();
  const top = toolbar || peeking ? TOOLBAR_HEIGHT : 0;
  return { x: 0, y: top, width, height: Math.max(0, height - top) };
}

function createPanel(window: BrowserWindow): StatsPanel {
  return new StatsPanel(window, {
    preferences: uiPreferences(),
    session: streamSession,
    free: () => !arranging,
    changed: publish,
    guard: guardUi,
  });
}

/** Like the Dock, a panel that stays open goes away when it is told to hide. */
function togglePanel(index: number): void {
  const panel = panes[index]?.panel;
  if (panelOf(state, index).pinned) {
    dispatch({ type: 'panel', change: { pinned: false }, screen: index });
    panel?.hide();
  } else if (panel?.isOut) {
    panel.hide();
  } else {
    setArranging(false);
    panel?.show(true);
  }
}

function setPanelPage(index: number, input: string): boolean {
  const url = parseStreamUrl(input);
  if (!url) return false;
  panes[index]?.panel.open(url, true);
  dispatch({ type: 'panel', change: { url }, screen: index });
  return true;
}

function setPanelWidth(index: number, width: number, done: boolean): void {
  if (!Number.isFinite(width)) return;
  const pane = panes[index];
  if (!pane) return;
  pane.panel.drag(done ? undefined : width);
  if (done) {
    // What it came to be, and not how far beyond the limit the pointer went.
    const allowed = panelRect(belowToolbar(pane), width).width;
    dispatch({ type: 'panel', change: { width: allowed }, screen: index });
  }
  arrange();
}

function setArranging(on: boolean, from = focusedScreen()): void {
  if (!win || on === arranging || (on && !canArrange(state))) return;
  arranging = on;
  goal = null;
  // One that is out for a moment would cover streams that can be dragged.
  panes.forEach(({ panel }, index) => {
    if (on && !panelOf(state, index).pinned) panel.hide();
  });
  layBoards();
  if (on) panes[from]?.board?.webContents.focus();
  arrange();
}

/** Every window has a layer for dragging while the user arranges the streams. */
function layBoards(): void {
  for (const pane of panes) {
    if (arranging === !!pane.board) continue;
    if (pane.board) {
      pane.window.contentView.removeChildView(pane.board);
      pane.board.webContents.close();
      pane.board = undefined;
      pane.panel.raise();
    } else {
      const board = new WebContentsView({ webPreferences: uiPreferences() });
      pane.board = board;
      board.setBackgroundColor('#00000000');
      guardUi(board.webContents);
      pane.window.contentView.addChildView(board);
      void board.webContents.loadFile(join(__dirname, 'board.html'));
    }
  }
}

function arrange(): void {
  if (!win) return;
  panes.forEach((pane, index) => {
    const { board, panel } = pane;
    const area = panel.place(belowToolbar(pane), panelOf(state, index));
    board?.setBounds(area);
    for (const [id, rect] of placeStreams(viewOf(state, index), area)) tiles.get(id)?.setRect(rect);
  });
  publish();
}

function publish(): void {
  if (!win || win.isDestroyed()) return;
  const screens = new Map(state.streams.map((s) => [s.id, screenOf(state, s)]));
  const common = {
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
          screen: screens.get(id) ?? 0,
        },
      ]),
    ),
    displays: screen.getAllDisplays().length,
    goal,
    arranging,
    update: updater?.info ?? null,
    platform: process.platform,
  };
  panes.forEach(({ window, board, panel, toolbar, peeking }, index) => {
    if (window.isDestroyed()) return;
    const snapshot: Snapshot = {
      ...common,
      screen: index,
      stage: stage(index),
      panel: panel.info,
      toolbarVisible: toolbar,
      toolbarPeeking: peeking,
      fullScreen: window.isFullScreen(),
    };
    for (const page of [window.webContents, board?.webContents, ...panel.pages]) {
      if (page && !page.isDestroyed()) page.send('ui:snapshot', snapshot);
    }
  });
}

/** What lies under a position that is counted from the stage of one window, on any screen. */
function target(from: number, at: { x: number; y: number }): Goal | null {
  const corner = (index: number) => {
    const bounds = panes[index]?.window.getContentBounds() ?? { x: 0, y: 0 };
    const area = stage(index);
    return { ...area, x: bounds.x + area.x, y: bounds.y + area.y };
  };
  const inside = (r: Rect, x: number, y: number) =>
    x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
  const start = corner(from);
  const [x, y] = [start.x + at.x, start.y + at.y];
  const index = panes.findIndex((_, i) => i !== from && inside(corner(i), x, y));
  if (index < 0) return null;
  const [there, area] = [corner(index), stage(index)];
  const places = placeStreams(viewOf(state, index), area);
  // Only the middle of a stream stands for the stream. One stream can fill the whole screen, and
  // there has to be a way to put a second one beside it.
  const middle = (r: Rect) => ({
    x: r.x + r.width * 0.3,
    y: r.y + r.height * 0.3,
    width: r.width * 0.4,
    height: r.height * 0.4,
  });
  const hit = [...places].find(([, r]) =>
    inside(middle(r), x - there.x + area.x, y - there.y + area.y),
  );
  const side = sideAt(there, x);
  return { screen: index, id: side ? null : (hit?.[0] ?? null), side };
}

function setGoal(next: Goal | null): void {
  if (next?.screen === goal?.screen && next?.id === goal?.id && next?.side === goal?.side) return;
  goal = next;
  publish();
}

function drop(from: number, id: string, at: { x: number; y: number }): void {
  const found = target(from, at);
  setGoal(null);
  if (found?.id) dispatch({ type: 'swap', id, with: found.id });
  else if (found) dispatch({ type: 'column', id, to: found.side ?? null, screen: found.screen });
}

function moveToNextScreen(id: string): void {
  const stream = state.streams.find((s) => s.id === id);
  if (!stream) return;
  dispatch({ type: 'move', id, screen: (screenOf(state, stream) + 1) % state.openScreens.length });
}

function openScreensMenu(from: number): void {
  const window = panes[from]?.window;
  if (window) showScreensMenu(window, state.home, state.chosen, choose);
}

/** The screen that the user is working on, for the menu and its shortcuts. */
function focusedScreen(): number {
  const focused = BrowserWindow.getFocusedWindow();
  return Math.max(
    0,
    panes.findIndex((p) => p.window === focused),
  );
}

/** Which screens the app uses besides the one its window is on. */
function choose(names: string[]): void {
  dispatch({ type: 'choose', names });
  updateScreens();
}

/** Opens and closes windows until there is one on every chosen screen that is connected. */
function updateScreens(): void {
  clearTimeout(screensTimer);
  if (!win || quitting) return;
  const displays = namedDisplays();
  const own = screen.getDisplayMatching(win.getBounds()).id;
  const home = [...displays].find(([, d]) => d.id === own)?.[0];
  if (home) dispatch({ type: 'home', name: home });
  const others = [...displays].filter(([n]) => n !== home && state.chosen.includes(n));
  const [first, ...old] = panes as [Pane, ...Pane[]];
  panes = [
    first,
    ...others.map(([name, d]) => old.find((p) => p.screen === name) ?? openPane(name, d)),
  ];
  // The streams have to be out of a window before it closes.
  dispatch({ type: 'openScreens', others: others.map(([name]) => name) });
  sync();
  for (const pane of old) {
    if (panes.includes(pane)) continue;
    pane.board?.webContents.close();
    pane.board = undefined;
    pane.panel.close();
    retire(pane.window);
  }
}

/** Screens come and go in several steps, so look when it has been quiet for a moment. */
function updateScreensSoon(): void {
  clearTimeout(screensTimer);
  screensTimer = setTimeout(updateScreens, 500);
}

function openPane(name: string, display: Display): Pane {
  const window = createScreenWindow(display, uiPreferences());
  guardUi(window.webContents);
  window.on('resize', arrange);
  window.on('close', (event) => {
    if (quitting || !win) return;
    event.preventDefault();
    choose(state.chosen.filter((n) => n !== name));
  });
  void window.loadFile(join(__dirname, 'index.html'), { query: { screen: 'other' } });
  coverScreen(window);
  return { window, screen: name, panel: createPanel(window), toolbar: true, peeking: false };
}

function keepAwake(on: boolean): void {
  if (on && sleepBlocker === undefined) {
    sleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!on && sleepBlocker !== undefined) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = undefined;
  }
}

function setToolbar(index: number, visible: boolean): void {
  const pane = panes[index];
  if (!pane) return;
  pane.toolbar = visible;
  pane.peeking = false;
  clearInterval(peekTimer);
  // The streams cover the window and keep pointer events to themselves, so look where it is.
  if (panes.some((p) => !p.toolbar)) peekTimer = setInterval(updatePeek, PEEK_CHECK_MS);
  showWindowButtons();
  arrange();
}

/** On macOS, the buttons of the app's own window sit inside its toolbar. */
function showWindowButtons(): void {
  const [own] = panes;
  if (process.platform !== 'darwin' || !own) return;
  own.window.setWindowButtonVisibility(own.toolbar || own.peeking);
}

function updatePeek(): void {
  const pointer = screen.getCursorScreenPoint();
  let changed = false;
  for (const pane of panes) {
    const { x, y, width } = pane.window.getContentBounds();
    const depth = pointer.y - y;
    const inside = pointer.x >= x && pointer.x < x + width && depth >= 0;
    const peek = !pane.toolbar && inside && depth < (pane.peeking ? TOOLBAR_HEIGHT : PEEK_EDGE);
    if (peek === pane.peeking) continue;
    pane.peeking = peek;
    changed = true;
  }
  if (!changed) return;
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

/** Carries out what a page of the app asks for. `from` is the screen that page is on. */
function run(command: Command, from: number): boolean {
  const panel = panes[from]?.panel;
  switch (command.type) {
    case 'add': {
      const url = parseStreamUrl(String(command.input));
      if (!url || state.streams.length >= MAX_STREAMS) return false;
      added = randomUUID();
      dispatch({ type: 'add', id: added, url, screen: from });
      added = '';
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
    case 'column':
      dispatch({ type: 'column', id: command.id, to: command.to });
      return true;
    case 'columnWidth':
    case 'columnHeight':
      resizeColumn(from, command);
      return true;
    case 'resize':
      resize(from, command.id, command.edges);
      return true;
    case 'resetSizes':
      dispatch({ type: 'resetSizes', screen: from });
      return true;
    case 'dragOver':
      setGoal(target(from, command));
      return true;
    case 'drop':
      drop(from, command.id, command);
      return true;
    case 'dragEnd':
      setGoal(null);
      return true;
    case 'update':
      update();
      return true;
    case 'nextScreen':
      moveToNextScreen(command.id);
      return true;
    case 'chooseScreens':
      openScreensMenu(from);
      return true;
    case 'toggleFavourite':
      dispatch({ type: 'toggleFavourite', url: String(command.url) });
      return true;
    case 'arranging':
      setArranging(command.on === true, from);
      return true;
    case 'panelPin':
      dispatch({ type: 'panel', change: { pinned: command.on === true }, screen: from });
      return true;
    case 'panelHold':
      panel?.hold(command.on === true);
      return true;
    case 'panelWidth':
      setPanelWidth(from, Number(command.width), command.done === true);
      return true;
    case 'panelPage':
      return setPanelPage(from, String(command.input));
    case 'panelShow':
      panel?.show(false);
      return true;
    case 'panelHome': {
      const { url } = panelOf(state, from);
      if (url) panel?.open(url);
      return true;
    }
    case 'panelBack':
      panel?.back();
      return true;
    case 'panelReload':
      panel?.reload();
      return true;
    case 'panelFollow':
      panel?.followBlocked(String(command.url));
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
    case 'openAnyway': {
      const tile = tiles.get(command.id);
      if (tile?.status !== 'dangerous') return false;
      dangers.excuse(tile.refused);
      tile.openAnyway();
      return true;
    }
    case 'followBlocked':
      tiles.get(command.id)?.followBlocked(String(command.url));
      return true;
    case 'layout':
      if (LAYOUTS.includes(command.layout)) {
        dispatch({ type: 'layout', layout: command.layout, screen: from });
      }
      return true;
    case 'sound':
      if (SOUND_MODES.includes(command.sound)) dispatch(command);
      return true;
    case 'toolbar':
      setToolbar(from, command.visible === true);
      return true;
    default:
      return false;
  }
}

function createUpdater(): Updater | undefined {
  // Tests run the app unpackaged, and only there can its surroundings choose the key and the address.
  const key = app.isPackaged ? UPDATE_KEY : process.env.MV_UPDATE_KEY;
  const url = app.isPackaged ? UPDATE_URL : process.env.MV_UPDATE_URL;
  if (!key || !(app.isPackaged ? process.platform === 'darwin' : url)) return undefined;
  const repository = 'MichaelMorami/multiview-streamer/releases';
  return new Updater({
    key,
    list: url ? `${url}/releases.json` : `https://api.github.com/repos/${repository}?per_page=30`,
    files: url ? `${url}/download` : `https://github.com/${repository}/download`,
    version: app.getVersion(),
    // An Intel copy on Apple silicon gets the version that needs no translation.
    arch: app.runningUnderARM64Translation ? 'arm64' : process.arch,
    system: process.getSystemVersion(),
    bundle: resolve(app.getPath('exe'), '../../..'),
    previews: () => state.previews ?? isPreview(app.getVersion()),
    changed: publish,
  });
}

/** What a click on the update button does. */
function update(): void {
  if (updater?.info?.status === 'ready') {
    restarting = true;
    app.quit();
  } else if (updater?.info?.status === 'blocked') {
    void tell(
      `Version ${updater.info.version} is out, but this copy cannot replace itself`,
      'It is in a folder that your account cannot change. Install the app once with the command in the README on GitHub. That copy then updates itself.',
    );
  } else {
    void updater?.download();
  }
}

/** Says something in a window of the system, which no stream page can draw. */
async function tell(message: string, detail = '', buttons = ['OK']): Promise<number> {
  const options = { message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 };
  const { response } = await (win
    ? dialog.showMessageBox(win, options)
    : dialog.showMessageBox(options));
  return response;
}

async function checkForUpdates(): Promise<void> {
  if (!updater) return;
  const known = await updater.check();
  const { info } = updater;
  if (!known) {
    await tell(
      'Could not look for updates',
      'GitHub could not be reached, or its answer was not right. Try again later.',
    );
  } else if (!info) {
    await tell('You have the newest version', `MultiView Streamer ${app.getVersion()}`);
  } else if (info.status === 'blocked') {
    update();
  } else if (info.status === 'downloading') {
    await tell(`Version ${info.version} is being downloaded`);
  } else {
    const ready = info.status === 'ready';
    const buttons = [ready ? 'Restart Now' : 'Update', 'Later'];
    const detail = ready ? 'Otherwise it starts the next time.' : 'You can go on watching.';
    if (
      (await tell(
        `Version ${info.version} is ${ready ? 'ready' : 'available'}`,
        detail,
        buttons,
      )) === 0
    )
      update();
  }
}

function tileOf(contentsId: number): Tile | undefined {
  return [...tiles.values()].find((t) => !t.contents.isDestroyed() && t.contents.id === contentsId);
}

function registerIpc(): void {
  /** The screen of the app's own page that is asking, or -1 for any other page. */
  const senderScreen = (event: IpcMainInvokeEvent) =>
    panes.findIndex(({ window, board, panel }) =>
      [window.webContents, board?.webContents, ...panel.pages].some(
        (ui) => ui && event.sender === ui && event.senderFrame === ui.mainFrame,
      ),
    );

  ipcMain.handle('ui:command', (event, command: Command) => {
    const from = senderScreen(event);
    return from >= 0 && run(command, from);
  });
  ipcMain.handle('ui:ready', (event) => {
    if (senderScreen(event) >= 0) publish();
  });
  // Stream pages can only ask for their own tile's settings and say how their video is doing.
  ipcMain.handle('tile:hello', (event) => tileOf(event.sender.id)?.getConfig() ?? null);
  const passwords = new PasswordGuard({
    always: (site) => state.trusted.includes(site),
    trust: (site) => dispatch({ type: 'trust', site }),
    windowOf: (contents) => {
      const id = [...tiles].find(([, tile]) => tile.view.webContents === contents)?.[0];
      return id ? hosts.get(id) : panes.find(({ panel }) => panel.holds(contents))?.window;
    },
  });
  distrustAll = () => {
    passwords.forget();
    dispatch({ type: 'distrustAll' });
  };
  ipcMain.handle('tile:trusted', (event) => passwords.knows(event));
  ipcMain.handle('tile:ask-password', (event) => passwords.ask(event));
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
  dangers = new DangerList(
    join(app.getPath('userData'), 'dangerous-sites.txt'),
    process.env.MV_DANGER_LIST,
  );
  void dangers.start();
  const home = new HomeGuard(s);
  s.webRequest.onBeforeRequest((details, done) => {
    if (dangers.blocks(details.url)) {
      done({ cancel: true });
      return;
    }
    const allowed = state.streams.some(
      ({ id, blockAds }) => !blockAds && tiles.get(id)?.contents.id === details.webContentsId,
    );
    if (!allowed && adBlocker.blocks(details)) {
      done({ cancel: true });
      return;
    }
    const page = details.webContents?.isDestroyed() ? undefined : details.webContents?.getURL();
    home.blocks(details, page).then(
      (cancel) => done({ cancel }),
      () => done({ cancel: true }),
    );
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
  const [width, height] = [1440, 850];
  const home = namedDisplays().get(state.home);
  win = new BrowserWindow({
    width,
    height,
    ...(home ? centredOn(home, width, height) : {}),
    minWidth: 640,
    minHeight: 400,
    title: 'MultiView Streamer',
    backgroundColor: '#0b0d10',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 13 },
    webPreferences: uiPreferences(),
  });
  panes = [{ window: win, panel: createPanel(win), toolbar: true, peeking: false }];
  guardUi(win.webContents);
  win.on('resize', arrange);
  win.on('enter-full-screen', arrange);
  win.on('leave-full-screen', arrange);
  win.on('move', updateScreensSoon);
  win.on('closed', () => {
    const [own, ...others] = panes;
    win = undefined;
    panes = [];
    save();
    clearTimeout(screensTimer);
    for (const { board, panel } of [own, ...others].filter((p) => p !== undefined)) {
      board?.webContents.close();
      panel.close();
    }
    for (const { window } of others) if (!window.isDestroyed()) window.destroy();
    for (const tile of tiles.values()) tile.close();
    tiles.clear();
    hosts.clear();
    clearInterval(peekTimer);
    keepAwake(false);
  });
  void win.loadFile(join(__dirname, 'index.html'));
  sync();
  updateScreens();
}

function installMenu(): void {
  const withMain = (act: (stream: Stream) => void) => () => {
    const stream = mainStream();
    if (stream) act(stream);
  };
  const updates = updater && {
    check: () => void checkForUpdates(),
    previews: state.previews ?? isPreview(app.getVersion()),
    setPreviews: (on: boolean) => {
      dispatch({ type: 'previews', on });
      void updater?.check();
    },
  };
  Menu.setApplicationMenu(
    buildMenu({
      updates,
      openAdd: () => {
        const index = focusedScreen();
        const pane = panes[index];
        if (!pane?.toolbar) setToolbar(index, true);
        pane?.window.webContents.focus();
        pane?.window.webContents.send('ui:open-add');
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
      toggleLayout: () => {
        const index = focusedScreen();
        const { layout } = viewOf(state, index);
        dispatch({ type: 'layout', layout: next(LAYOUTS, layout), screen: index });
      },
      toggleArranging: () => setArranging(!arranging),
      togglePanel: () => togglePanel(focusedScreen()),
      togglePanelPin: () => {
        const index = focusedScreen();
        const { pinned } = panelOf(state, index);
        dispatch({ type: 'panel', change: { pinned: !pinned }, screen: index });
      },
      chooseScreens: () => openScreensMenu(focusedScreen()),
      moveMainToNextScreen: withMain((s) => moveToNextScreen(s.id)),
      cycleSound: () => dispatch({ type: 'sound', sound: next(SOUND_MODES, state.sound) }),
      distrustAll: () => distrustAll(),
      toggleToolbar: () => {
        const index = focusedScreen();
        setToolbar(index, !panes[index]?.toolbar);
      },
    }),
  );
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => updater?.install(restarting, process.argv.slice(1)));
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => {
    stateFile = join(app.getPath('userData'), 'streams.json');
    state = loadState(stateFile);
    streamSession = createStreamSession();
    registerIpc();
    updater = createUpdater();
    // Who tries out alphas goes on getting them after a stable version.
    if (updater && state.previews === null && isPreview(app.getVersion()))
      dispatch({ type: 'previews', on: true });
    installMenu();
    createWindow();
    void updater?.start();
    screen.on('display-added', updateScreensSoon);
    screen.on('display-removed', updateScreensSoon);
    screen.on('display-metrics-changed', updateScreensSoon);
  });
} else {
  app.quit();
}
