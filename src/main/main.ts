import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  type Display,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  powerSaveBlocker,
  type Session,
  screen,
  session,
  shell,
  systemPreferences,
  type WebContents,
  WebContentsView,
  type WebPreferences,
} from 'electron';
import { type BarSettings, barWidth, menuCover } from '../shared/bar';
import { CHANNELS, type Channel, channelOf } from '../shared/channel';
import { columnHeightsAt, columnWidthAt, sideAt } from '../shared/drop';
import { brandHeader, plainUserAgent, withHints } from '../shared/identity';
import type { Command, Goal, Snapshot, TileConfig } from '../shared/ipc';
import { contains, type Rect } from '../shared/layout';
import { panelRect } from '../shared/panel';
import { isPlaying, practiceState, waitingPage, whyNoStar } from '../shared/practice';
import { dragEdge, type Edge, toShares } from '../shared/resize';
import { siteName } from '../shared/site';
import {
  type Action,
  type AppState,
  arrangement,
  barOf,
  canArrange,
  heard,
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
import { belowStrip } from '../shared/stream-bar';
import { follow, onward, partOf, type Tour, type TourEvent } from '../shared/tour';
import { parseStreamUrl } from '../shared/url';
import { Scrolling } from '../shared/volume';
import { AdBlocker } from './adblock';
import { Toolbar } from './bar';
import { Corner } from './corner';
import { DangerList } from './danger';
import { Guide } from './guide';
import { HomeGuard } from './home';
import { pageOfIcon, SiteIcon } from './icon';
import { SavedLooks } from './looks';
import { buildMenu, soundMenu } from './menu';
import { appPage, type PageHost } from './page';
import { StatsPanel } from './panel';
import { PasswordGuard } from './password';
import { practiceSession } from './practice';
import {
  centredOn,
  coverScreen,
  createScreenWindow,
  namedDisplays,
  retire,
  screensMenu,
} from './screens';
import { loadState, save as saveFile } from './store';
import { StreamMenu } from './stream-menu';
import { Tile } from './tile';
import { Updater } from './update';

/** Set by scripts/build.mjs. The key is empty in builds that are not releases. */
declare const UPDATE_KEY: string;
declare const UPDATE_URL: string;

const STALL_MS = Number(process.env.MV_STALL_MS) || 8_000;
const STILL_MS = Number(process.env.MV_STILL_MS) || 15_000;
const POINTER_CHECK_MS = 100;
const DRAG_MS = 10;
const DOWNLOAD_PAGE = 'https://github.com/MichaelMorami/multiview-streamer#install';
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
  bar: Toolbar;
  corner: Corner;
  menu: StreamMenu;
  /** Only in the app's own window, during the tour. */
  guide?: Guide;
}

/** What the user decides during the tour that is not about the practice matches. */
const LASTING = new Set<Action['type']>([
  ...(['bar', 'pin', 'moveButton', 'toggleFavourite', 'forgetSite'] as const),
  ...(['channel', 'trust', 'distrustAll'] as const),
]);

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
/** The user's own streams and settings, while the practice matches of the tour have their place. */
let aside: AppState | undefined;
let tour: Tour | null = null;
let pointerTimer: NodeJS.Timeout | undefined;
/** The width of a toolbar while the user drags its edge. It becomes a setting at the end. */
let draggedBar: { screen: number; width: number } | undefined;
let buttonsShown = true;
let dragTimer: NodeJS.Timeout | undefined;
let saveTimer: NodeJS.Timeout | undefined;
let sleepBlocker: number | undefined;
let updater: Updater | undefined;
let restarting = false;
let distrustAll = () => {};
let dangers: DangerList;
let looks: SavedLooks;
const tiles = new Map<string, Tile>();
const icons = new WeakMap<Tile, SiteIcon>();
const scrolling = new Scrolling();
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
  if (aside) {
    // The tour needs its practice matches.
    if (action.type === 'remove') return;
    if (LASTING.has(action.type)) aside = reduce(aside, action);
  }
  const previous = state;
  state = reduce(state, action);
  if (state === previous) return;
  noticeForTour(action);
  if ((['favourites', 'recent', 'pages'] as const).some((key) => state[key] !== previous[key]))
    publishLooks();
  // Dragging an edge or the volume changes the state many times a second, so that is saved when it pauses.
  clearTimeout(saveTimer);
  // A page can change its address just as often.
  if (['resize', 'columnWidth', 'columnHeights', 'navigated', 'volume'].includes(action.type))
    saveTimer = setTimeout(save, 500);
  else save();
  sync();
}

function save(): void {
  clearTimeout(saveTimer);
  if (!saveFile(stateFile, aside ?? state)) saveTimer = setTimeout(save, 500);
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
    const profile = aside ? practiceSession() : streamSession;
    const tile =
      existing ??
      new Tile(
        stream.url,
        profile,
        config,
        {
          changed: publish,
          navigated: (url) => dispatch({ type: 'navigated', id: stream.id, url }),
          gone: () => replace(stream.id),
        },
        stream.id === added,
      );
    if (!existing) watchIcon(tile, profile);
    tiles.set(stream.id, tile);
    house(stream.id, tile, panes[screenOf(state, stream)] ?? (panes[0] as Pane));
  }
  keepAwake(state.streams.length > 0);
  for (const { menu } of panes) if (menu.info && !tiles.has(menu.info.id)) closeMenus();
  if (!canArrange(state)) arranging = false;
  layBoards();
  arrange();
}

function watchIcon(tile: Tile, profile: Session): void {
  const icon = new SiteIcon(tile.contents, profile, () => {
    keepIcon(icon);
    publish();
  });
  icons.set(tile, icon);
}

/** Saves the icon of a site for the lists that the site is in. */
function keepIcon({ site, image }: SiteIcon): void {
  if (!image || !mySites().some((front) => siteName(front) === site)) return;
  if (looks.set(site, { icon: image.large, hue: image.hue })) publishLooks();
}

function mySites(): string[] {
  // The practice of the tour has no pages of the user, and their icons are needed again after it.
  const { favourites, visited } = (aside ?? state).pages;
  const pages = [...favourites, ...visited].map(({ url }) => url);
  return [...new Set([...state.favourites, ...state.recent, ...pages])];
}

/** Apart from the snapshots, which are sent many times a second while the user drags something. */
function publishLooks(): void {
  const all = looks.of(mySites());
  for (const page of panes.flatMap(ownPages)) if (!page.isDestroyed()) page.send('ui:looks', all);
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
function house(id: string, tile: Tile, pane: Pane): void {
  const { window, board } = pane;
  const old = hosts.get(id);
  if (old === window) return;
  if (old && !old.isDestroyed()) old.contentView.removeChildView(tile.view);
  hosts.set(id, window);
  window.contentView.addChildView(tile.view);
  // Back on top of the new stream. Not at other times, because it interrupts a drag.
  if (board) window.contentView.addChildView(board);
  raise(pane);
}

/** What lies over the streams, the lowest first. */
function raise({ corner, panel, bar, menu, guide }: Pane): void {
  corner.raise();
  panel.raise();
  bar.raise();
  menu.raise();
  guide?.raise();
}

/** The part of a window that belongs to the streams. */
function stage(index: number): Rect {
  const pane = panes[index];
  if (!pane) return { x: 0, y: 0, width: 0, height: 0 };
  return pane.panel.room(besideToolbar(index), panelOf(state, index));
}

function wholeWindow({ window }: Pane): Rect {
  const [width = 0, height = 0] = window.getContentSize();
  return { x: 0, y: 0, width, height };
}

/** The toolbar's buttons are needed while arranging, and would be in the way if they came and went. */
function barSettings(index: number): BarSettings {
  const settings = barOf(state, index);
  const width = draggedBar?.screen === index ? draggedBar.width : settings.width;
  return { ...settings, width, hiding: settings.hiding && !arranging };
}

/** A window without its toolbar: the streams, and the stats panel when that stays open. */
function besideToolbar(index: number): Rect {
  const pane = panes[index] as Pane;
  return pane.bar.room(wholeWindow(pane), barSettings(index));
}

const pageHost = (): PageHost => ({ preferences: uiPreferences(), guard: guardUi });

/** The pages of the app itself in a window, which are the only ones that may give commands. */
function ownPages({ window, board, panel, bar, corner, menu, guide }: Pane): WebContents[] {
  const views = [
    board?.webContents,
    guide?.page,
    corner.page,
    menu.page,
    ...bar.pages,
    ...panel.pages,
  ];
  const pages = [window.webContents, ...views];
  return pages.filter((page) => page !== undefined);
}

function createPane(window: BrowserWindow, name?: string): Pane {
  return {
    window,
    screen: name,
    corner: new Corner(window, pageHost()),
    menu: new StreamMenu(window, pageHost()),
    panel: createPanel(window),
    bar: new Toolbar(window, {
      ...pageHost(),
      changed: () => {
        showWindowButtons();
        publish();
      },
      top: () => {
        if (process.platform !== 'darwin' || !window.isFullScreen())
          return { covered: 0, above: 0 };
        const { bounds, workArea } = screen.getDisplayMatching(window.getBounds());
        const { y } = window.getContentBounds();
        return { covered: menuCover(bounds, workArea, y), above: Math.max(0, y - bounds.y) };
      },
    }),
  };
}

function closePane({ board, panel, bar, corner, menu, guide }: Pane): void {
  guide?.page.close();
  board?.webContents.close();
  corner.page.close();
  menu.page.close();
  panel.close();
  bar.close();
}

function createPanel(window: BrowserWindow): StatsPanel {
  const session = () => (aside ? practiceSession() : streamSession);
  return new StatsPanel(window, {
    ...pageHost(),
    session,
    free: () => !arranging,
    changed: () => {
      if (panes[0]?.panel.isOut) tourSaw('statsOut');
      publish();
    },
    made: (tile) => watchIcon(tile, session()),
    named: (url, name) => dispatch({ type: 'namePage', url, name }),
  });
}

/** Stars a page of the stats panel, or takes the star away. */
function togglePage(index: number, url: string): void {
  const page = panes[index]?.panel.current;
  const { favourites, visited } = state.pages;
  const known = [...favourites, ...visited].find((p) => p.url === url)?.name;
  const isOpen = page !== undefined && panes[index]?.panel.info.page?.url === url;
  dispatch({ type: 'togglePage', url, name: known || (isOpen ? page.title : '') });
  // Its icon came before anyone wanted to keep it.
  const icon = isOpen && icons.get(page);
  if (icon) keepIcon(icon);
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
  dispatch({ type: 'visitPage', url });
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
    const allowed = panelRect(besideToolbar(index), width).width;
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
  tourSaw(on ? 'arranging' : 'arranged');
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
      raise(pane);
    } else {
      pane.board = appPage(pageHost(), 'board.html');
      pane.window.contentView.addChildView(pane.board);
      raise(pane);
    }
  }
}

function arrange(): void {
  if (!win) return;
  panes.forEach((pane, index) => {
    const { board, panel, bar } = pane;
    const beside = bar.place(wholeWindow(pane), barSettings(index));
    const area = panel.place(beside, panelOf(state, index));
    board?.setBounds(area);
    pane.menu.place(wholeWindow(pane));
    if (tour) pane.guide?.place(area, tour, barSettings(index).side);
    const view = viewOf(state, index);
    const places = placeStreams(view, area);
    for (const { id, fill } of view.streams) {
      const rect = places.get(id);
      // The window's own page draws the strip in the room above.
      if (rect) tiles.get(id)?.setRect(fill ? rect : belowStrip(rect));
    }
  });
  showWindowButtons();
  publish();
}

function publish(): void {
  if (!win || win.isDestroyed()) return;
  const screens = new Map(state.streams.map((s) => [s.id, screenOf(state, s)]));
  const sites = new Map(state.streams.map((s) => [s.id, siteName(s.url)]));
  const common = {
    state,
    tiles: Object.fromEntries(
      [...tiles].map(([id, t]) => [
        id,
        {
          title: t.title,
          site: sites.get(id) ?? '',
          icon: icons.get(t)?.image?.small ?? null,
          status: t.status,
          blockedPopups: t.blockedPopups,
          blockedUrl: t.blockedUrl,
          canGoBack: t.canStep(-1),
          canGoForward: t.canStep(1),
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
  panes.forEach((pane, index) => {
    const { window, panel, bar, corner, menu } = pane;
    if (window.isDestroyed()) return;
    const snapshot: Snapshot = {
      ...common,
      screen: index,
      tour: index === 0 ? tour : null,
      stage: stage(index),
      panel: panel.info,
      bar: bar.info,
      corner: corner.stream,
      menu: menu.info,
      fullScreen: window.isFullScreen(),
    };
    for (const page of ownPages(pane)) {
      if (!page.isDestroyed()) page.send('ui:snapshot', snapshot);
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
  const start = corner(from);
  const [x, y] = [start.x + at.x, start.y + at.y];
  const index = panes.findIndex((_, i) => i !== from && contains(corner(i), x, y));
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
    contains(middle(r), x - there.x + area.x, y - there.y + area.y),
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

/** A menu of the system, at the pointer. The streams would cover one in a page. */
function popUp(from: number, items: MenuItemConstructorOptions[]): void {
  const pane = panes[from];
  if (!pane) return;
  pane.bar.hold(true);
  Menu.buildFromTemplate(items).popup({
    window: pane.window,
    callback: () => pane.bar.hold(false),
  });
}

function openScreensMenu(from: number): void {
  popUp(from, screensMenu(state.home, state.chosen, choose));
}

function toggleFavourite(url: string): void {
  if (whyNoStar(state, url) !== null) return;
  dispatch({ type: 'toggleFavourite', url });
  // The icon of an open site came before anyone wanted to keep it.
  for (const tile of tiles.values()) {
    const icon = icons.get(tile);
    if (icon) keepIcon(icon);
  }
}

function openStreamMenu(
  from: number,
  { id, x, y, address }: Extract<Command, { type: 'streamMenu' }>,
  sender: WebContents,
): void {
  const pane = panes[from];
  if (!pane || !tiles.has(id)) return;
  closeMenus();
  const page = pane.window.contentView.children.find(
    (view) => view instanceof WebContentsView && view.webContents === sender,
  );
  const place = page?.getBounds() ?? { x: 0, y: 0 };
  const count = (n: unknown) => (Number.isFinite(n) ? Math.round(n as number) : 0);
  pane.bar.hold(true);
  pane.menu.open({
    id,
    x: place.x + count(x),
    y: place.y + count(y),
    address: address === undefined ? null : count(address),
  });
  raise(pane);
  publish();
}

function closeMenus(): void {
  for (const { menu, bar } of panes) if (menu.close()) bar.hold(false);
  publish();
}

/** Opens another page in the place of a stream, which keeps its volume and everything else. */
function goTo(id: string, input: string): boolean {
  const url = parseStreamUrl(input);
  const tile = tiles.get(id);
  // The practice matches are not on the internet, and neither is anything else during the tour.
  if (!url || !tile || aside) return false;
  dispatch({ type: 'goTo', id, url });
  tile.open(url, true);
  return true;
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
  const share = names.some((name) => !state.chosen.includes(name));
  dispatch({ type: 'choose', names });
  updateScreens(share);
}

/** Opens and closes windows until there is one on every chosen screen that is connected. */
function updateScreens(share = false): void {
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
  dispatch({ type: 'openScreens', others: others.map(([name]) => name), share });
  sync();
  for (const pane of old) {
    if (panes.includes(pane)) continue;
    closePane(pane);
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
  return createPane(window, name);
}

function keepAwake(on: boolean): void {
  if (on && sleepBlocker === undefined) {
    sleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!on && sleepBlocker !== undefined) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = undefined;
  }
}

/** On macOS, the buttons of the app's own window sit inside its toolbar. */
function showWindowButtons(): void {
  const [own] = panes;
  if (process.platform !== 'darwin' || !own || own.bar.isOut === buttonsShown) return;
  buttonsShown = own.bar.isOut;
  own.window.setWindowButtonVisibility(buttonsShown);
}

function setBarWidth(index: number, wanted: number, done: boolean): void {
  if (!Number.isFinite(wanted)) return;
  const width = barWidth(wanted);
  panes[index]?.bar.hold(!done);
  draggedBar = done ? undefined : { screen: index, width };
  if (done) dispatch({ type: 'bar', change: { width }, screen: index });
  arrange();
}

/**
 * Moves the window along with the pointer. Electron can do that by itself for parts of a page, but
 * on a Mac it did not for the toolbar, which is a view above the window's own page.
 */
function dragWindow(index: number, on: boolean): void {
  clearInterval(dragTimer);
  const window = panes[index]?.window;
  if (!on || !window || window.isFullScreen()) return;
  const start = screen.getCursorScreenPoint();
  // The size too: on Windows, a screen with enlarged text makes a window grow each time it only moves.
  const { x, y, width, height } = window.getBounds();
  dragTimer = setInterval(() => {
    if (window.isDestroyed()) return clearInterval(dragTimer);
    const now = screen.getCursorScreenPoint();
    window.setBounds({ x: x + now.x - start.x, y: y + now.y - start.y, width, height });
  }, DRAG_MS);
}

function zoomWindow(index: number): void {
  const window = panes[index]?.window;
  if (!window || window.isFullScreen()) return;
  if (window.isMaximized()) window.unmaximize();
  else window.maximize();
}

function openAdd(index: number): void {
  const bar = panes[index]?.bar;
  bar?.show(true);
  bar?.page.send('ui:open-add');
}

/** The streams keep pointer events to themselves, so look which one the pointer is on. */
function followPointer(): void {
  const pointer = screen.getCursorScreenPoint();
  let changed = false;
  for (const { window, panel, bar, corner, menu } of panes) {
    const bounds = window.getContentBounds();
    const [x, y] = [pointer.x - bounds.x, pointer.y - bounds.y];
    // Whoever asked for the whole page wants to use it, and its own buttons are often in that corner.
    const stream = state.streams.find(({ id, fill }) => {
      const { rect } = tiles.get(id) ?? {};
      return fill && rect && hosts.get(id) === window && contains(rect, x, y);
    });
    // The tour points at them, wherever the pointer is.
    const shown = window === win ? tourCorner() : null;
    const free = !arranging && !menu.info && !panel.covers(x, y) && !bar.covers(x, y);
    // With its menu open, they show at once what the pins do.
    const open = state.streams.find((s) => s.id === menu.info?.id && s.fill)?.id;
    const held = open ?? (corner.held ? corner.stream : null);
    const id = shown ?? held ?? (free ? stream?.id : undefined);
    const rect = id && tiles.get(id)?.rect;
    if (corner.follow({ x, y }, rect ? { id, rect } : null, state.streamButtons, !!(shown ?? open)))
      changed = true;
  }
  if (changed) publish();
}

function promote(id: string): void {
  dispatch({ type: 'promote', id });
  tiles.get(id)?.unmute();
}

function toggleMute(id: string): void {
  dispatch({ type: 'toggleMute', id });
  if (state.streams.find((s) => s.id === id)?.muted === false) tiles.get(id)?.unmute();
}

function setVolume(id: string, volume: number): void {
  const loudness = () => {
    const stream = state.streams.find((s) => s.id === id);
    return stream ? heard(state, stream) : 0;
  };
  const before = loudness();
  dispatch({ type: 'volume', id, volume });
  // Whoever turns a stream up wants to hear it, also when the site itself has muted it.
  if (loudness() > before) tiles.get(id)?.unmute();
}

/** The user scrolled on a stream, or on its volume bar. */
function scrollVolume(id: string, pixels: number): void {
  const stream = state.streams.find((s) => s.id === id);
  if (!stream || !Number.isFinite(pixels)) return;
  for (const { corner } of panes) corner.stir();
  const by = scrolling.move(id, scrollsNaturally() ? -pixels : pixels, Date.now());
  if (by !== 0) setVolume(id, heard(state, stream) + by);
}

/**
 * Whether macOS moves pages along with the fingers, which turns the wheel's direction around. Up has
 * to be louder either way. It does so unless the user said no, and only then is there a "0".
 */
function scrollsNaturally(): boolean {
  if (process.platform !== 'darwin') return false;
  return systemPreferences.getUserDefault('com.apple.swipescrolldirection', 'string') !== '0';
}

/** A page can only pass on what the user does on it, so the pointer has to be there. */
function scrolledOn(contentsId: number, pixels: unknown): void {
  const [id, tile] = [...tiles].find(([, t]) => t === tileOf(contentsId)) ?? [];
  const bounds = id && hosts.get(id)?.getContentBounds();
  if (!id || !tile || !bounds || typeof pixels !== 'number') return;
  const { x, y } = screen.getCursorScreenPoint();
  if (!contains(tile.rect, x - bounds.x, y - bounds.y)) return;
  if (state.streams.some((s) => s.id === id && s.fill)) scrollVolume(id, pixels);
}

function reloadAll(): void {
  for (const tile of tiles.values()) tile.reload();
}

function toggleAds(id: string): void {
  dispatch({ type: 'toggleAds', id });
  tiles.get(id)?.reload();
}

/** Puts practice matches in the place of the user's own streams, which come back at the end. */
function startTour(): void {
  const [own] = panes;
  if (!win || !own) return;
  leavePractice();
  setArranging(false);
  dispatch({ type: 'welcomed' });
  save();
  aside = state;
  state = practiceState(state);
  own.panel.forget();
  tour = { phase: 'welcome' };
  own.guide ??= new Guide(own.window, pageHost());
  // The matches are on this screen only. This also draws everything again.
  updateScreens();
  if (win.isMinimized()) win.restore();
  win.focus();
}

/** Back to the user's own streams, as they were. */
function leavePractice(): void {
  if (!aside) return;
  setArranging(false);
  panes[0]?.panel.forget();
  state = aside;
  aside = undefined;
  updateScreens();
}

function endTour(): void {
  if (!tour) return;
  tour = null;
  panes[0]?.guide?.close();
  if (panes[0]) panes[0].guide = undefined;
  leavePractice();
  arrange();
}

function nextInTour(): void {
  if (!tour) return;
  const next = onward(tour);
  if (next === tour) return;
  // What the last step opened would be in the way.
  setArranging(false);
  panes[0]?.panel.hide();
  tour = next;
  if (tour.phase === 'add') leavePractice();
  const main = mainStream();
  if (tour.phase === 'steps' && tour.step === 'page' && main) {
    tour = { ...tour, stream: main.id };
    if (!main.fill) dispatch({ type: 'toggleFill', id: main.id });
    const url = waitingPage(main.url);
    dispatch({ type: 'navigated', id: main.id, url });
    tiles.get(main.id)?.open(url, false);
  }
  arrange();
}

/** The user did something that the tour may be waiting for. */
function tourSaw(event: TourEvent): void {
  if (!tour) return;
  const next = follow(tour, event);
  if (next === tour) return;
  tour = next;
  publish();
}

/** What a change means for the step that the tour is at. */
function eventOf(action: Action): TourEvent | undefined {
  if (tour?.phase !== 'steps') return undefined;
  switch (action.type) {
    case 'promote':
      return 'switched';
    case 'sound':
      return 'soundChosen';
    case 'swap':
    case 'column':
      return 'moved';
    case 'resize':
    case 'columnWidth':
      return 'resized';
    case 'navigated':
      return action.id === tour.stream && isPlaying(action.url) ? 'played' : undefined;
    case 'toggleFill':
      return action.id === tour.stream ? fillEvent(action.id) : undefined;
    default:
      return undefined;
  }
}

const fillEvent = (id: string): TourEvent =>
  state.streams.find((s) => s.id === id)?.fill ? 'videoOnly' : 'wholePage';

function noticeForTour(action: Action): void {
  const event = eventOf(action);
  if (!event) return;
  tourSaw(event);
  // The whole page can have been on before its video played.
  if (event === 'played' && 'id' in action) tourSaw(fillEvent(action.id));
}

/** The stream whose corner buttons the tour points at. */
function tourCorner(): string | null {
  if (tour?.phase !== 'steps' || !partOf(tour)?.wanted?.includes('stream-menu')) return null;
  return tour.stream;
}

function next<T>(options: readonly T[], current: T): T {
  return options[(options.indexOf(current) + 1) % options.length] as T;
}

/** Carries out what a page of the app asks for. `from` is the screen that page is on. */
function run(command: Command, from: number, sender: WebContents): boolean {
  const { panel, bar } = panes[from] ?? {};
  switch (command.type) {
    case 'add': {
      const url = parseStreamUrl(String(command.input));
      if (!url || (aside ?? state).streams.length >= MAX_STREAMS) return false;
      // The user has a stream to watch, so the practice is over.
      endTour();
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
    case 'volume':
      setVolume(command.id, Number(command.volume));
      return true;
    case 'scroll':
      scrollVolume(command.id, Number(command.pixels));
      return true;
    case 'cornerHold': {
      const corner = panes[from]?.corner;
      if (corner) corner.held = command.on === true;
      return true;
    }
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
    case 'chooseScreens':
      openScreensMenu(from);
      return true;
    case 'chooseSound':
      tourSaw('soundMenu');
      popUp(
        from,
        soundMenu(
          state,
          (sound) => dispatch({ type: 'sound', sound }),
          (volume) => dispatch({ type: 'quiet', volume }),
        ),
      );
      return true;
    case 'streamMenu':
      openStreamMenu(from, command, sender);
      return true;
    case 'closeMenu':
      closeMenus();
      return true;
    case 'goTo':
      return goTo(command.id, String(command.input));
    case 'openAdd':
      openAdd(from);
      return true;
    case 'reloadAll':
      reloadAll();
      return true;
    case 'reopen':
      dispatch({ type: 'reopen', id: randomUUID() });
      return true;
    case 'barCover':
      bar?.cover(command.on === true);
      if (command.on === true && command.list === 'more') tourSaw('moreOpen');
      return true;
    case 'barShow':
      bar?.show(false);
      return true;
    case 'windowDrag':
      dragWindow(from, command.on === true);
      return true;
    case 'windowZoom':
      zoomWindow(from);
      return true;
    case 'barSide':
      dispatch({ type: 'bar', change: { side: command.side }, screen: from });
      return true;
    case 'barHiding':
      dispatch({ type: 'bar', change: { hiding: command.on === true }, screen: from });
      return true;
    case 'barWidth':
      setBarWidth(from, Number(command.width), command.done === true);
      return true;
    case 'pin':
    case 'moveButton':
      dispatch(command);
      return true;
    case 'toggleFavourite':
      toggleFavourite(String(command.url));
      return true;
    case 'forgetSite':
      dispatch({ type: 'forgetSite', url: String(command.url) });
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
    case 'panelStart':
      panel?.start(command.on === true);
      return true;
    case 'togglePage':
      togglePage(from, String(command.url));
      return true;
    case 'forgetPage':
      dispatch({ type: 'forgetPage', url: String(command.url) });
      return true;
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
    case 'back':
    case 'forward':
      tiles.get(command.id)?.step(command.type === 'back' ? -1 : 1);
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
    case 'tour':
      if (command.to === 'start') startTour();
      else if (command.to === 'next') nextInTour();
      else endTour();
      return true;
    case 'tourSize':
      panes[0]?.guide?.fit(Number(command.height));
      arrange();
      return true;
    case 'layout':
      if (LAYOUTS.includes(command.layout)) {
        dispatch({ type: 'layout', layout: command.layout, screen: from });
      }
      return true;
    case 'sound':
      if (SOUND_MODES.includes(command.sound)) dispatch(command);
      return true;
    default:
      return false;
  }
}

function createUpdater(): Updater | undefined {
  // Tests run the app unpackaged, and only there can its surroundings choose the key and the address.
  const key = app.isPackaged ? UPDATE_KEY : process.env.MV_UPDATE_KEY;
  const url = app.isPackaged ? UPDATE_URL : process.env.MV_UPDATE_URL;
  if (!key || !(app.isPackaged || url)) return undefined;
  // What tests are offered is the same on every system. scripts/test-installer.mjs tries the real thing.
  const platform = app.isPackaged ? process.platform : 'darwin';
  const exe = app.getPath('exe');
  const repository = 'MichaelMorami/multiview-streamer/releases';
  return new Updater({
    key,
    list: url ? `${url}/releases.json` : `https://api.github.com/repos/${repository}?per_page=30`,
    files: url ? `${url}/download` : `https://github.com/${repository}/download`,
    version: app.getVersion(),
    platform,
    // An Intel copy on Apple silicon gets the version that needs no translation.
    arch: app.runningUnderARM64Translation ? 'arm64' : process.arch,
    system: process.getSystemVersion(),
    bundle: platform === 'darwin' ? resolve(exe, '../../..') : dirname(exe),
    channel: () => state.channel,
    changed: publish,
  });
}

/** What a click on the update button does. */
function update(): void {
  if (updater?.info?.status === 'ready') {
    restarting = true;
    app.quit();
  } else if (updater?.info?.status === 'blocked') {
    void explainBlocked(updater.info.version);
  } else {
    void updater?.download();
  }
}

async function explainBlocked(version: string): Promise<void> {
  const linux = process.platform === 'linux';
  const chosen = await tell(
    `Version ${version} is out`,
    linux
      ? 'Download it and install it over this one. Your streams and settings are kept.'
      : 'This copy cannot replace itself, because it is in a folder that your account cannot change. Install the app again as the download page says. That copy then updates itself.',
    ['Open Download Page', 'Later'],
  );
  if (chosen === 0) void shell.openExternal(DOWNLOAD_PAGE);
}

/** Says something in a window of the system, which no stream page can draw. */
async function tell(message: string, detail = '', buttons = ['OK']): Promise<number> {
  const options = { message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 };
  const { response } = await (win
    ? dialog.showMessageBox(win, options)
    : dialog.showMessageBox(options));
  return response;
}

function aboutChannel(): string {
  const version = app.getVersion();
  const name = `MultiView Streamer ${version}`;
  if (state.channel !== 'stable')
    return `${name}\n\nYou get ${state.channel} versions. To change that, choose Versions to Get in the menu.`;
  if (channelOf(version) === 'stable') return name;
  return `${name}\n\nYou chose stable versions. The next one that is newer than this will be offered to you.`;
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
    await tell('You have the newest version', aboutChannel());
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
    panes.findIndex((pane) =>
      ownPages(pane).some((ui) => event.sender === ui && event.senderFrame === ui.mainFrame),
    );

  ipcMain.handle('ui:command', (event, command: Command) => {
    const from = senderScreen(event);
    return from >= 0 && run(command, from, event.sender);
  });
  ipcMain.handle('ui:ready', (event) => {
    if (senderScreen(event) < 0) return;
    publishLooks();
    publish();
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
  ipcMain.on('tile:icon', (event, id: unknown, pixels: unknown) => {
    const inPanel = panes.find(({ panel }) => panel.holds(event.sender))?.panel.current;
    const tile = tileOf(event.sender.id) ?? inPanel;
    if (tile && event.senderFrame === event.sender.mainFrame) icons.get(tile)?.onRead(id, pixels);
  });
  ipcMain.on('tile:scroll', (event, pixels: unknown) => scrolledOn(event.sender.id, pixels));
  ipcMain.on('tile:health', (event, health: unknown) => {
    if (health === 'playing' || health === 'stalled' || health === 'still')
      tileOf(event.sender.id)?.onHealth(health);
  });
}

/** How the engine names itself to pages, in the form of a header. Only a page can ask it. */
let ownBrands: Promise<string>;

async function askBrands(contents: WebContents): Promise<string> {
  const major = process.versions.chrome?.split('.')[0];
  // Requests of streams wait for this, so it must not take forever.
  const brands = await Promise.race([
    contents.executeJavaScript('navigator.userAgentData?.brands').catch(() => null),
    new Promise((done) => setTimeout(done, 2_000, null)),
  ]);
  return brandHeader(brands) ?? `"Chromium";v="${major}"`;
}

function createStreamSession(): Session {
  const s = session.fromPartition('persist:streams');
  // Except on macOS, the engine otherwise fetches a dictionary from Google, even with the checker off.
  for (const own of [s, session.defaultSession]) own.setSpellCheckerLanguages([]);
  // Browsers with this engine send these with every secure request, and Electron leaves them out of most.
  const platform = { darwin: 'macOS', win32: 'Windows' }[process.platform as string] ?? 'Linux';
  s.webRequest.onBeforeSendHeaders({ urls: ['https://*/*'] }, ({ requestHeaders }, done) => {
    void ownBrands.then((brands) =>
      done({
        requestHeaders: withHints(requestHeaders, {
          'sec-ch-ua': brands,
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': `"${platform}"`,
        }),
      }),
    );
  });
  const adBlocker = new AdBlocker(
    join(app.getPath('userData'), 'advert-rules.bin'),
    process.env.MV_AD_LISTS?.split(' '),
  );
  void adBlocker.start();
  dangers = new DangerList(
    join(app.getPath('userData'), 'dangerous-sites.bin'),
    process.env.MV_DANGER_LIST,
  );
  void dangers.start();
  // Versions up to 0.5.0 kept that list as text.
  void rm(join(app.getPath('userData'), 'dangerous-sites.txt'), { force: true }).catch(() => {});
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
    const { webContents: contents, url } = details;
    const page = contents
      ? contents.isDestroyed()
        ? undefined
        : contents.getURL()
      : pageOfIcon(url);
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
    trafficLightPosition: { x: 12, y: 8 },
    // Alt shows it on Windows and Linux. Everything in it is also in the toolbar or has a shortcut.
    autoHideMenuBar: true,
    webPreferences: uiPreferences(),
  });
  buttonsShown = true;
  panes = [createPane(win)];
  pointerTimer = setInterval(followPointer, POINTER_CHECK_MS);
  guardUi(win.webContents);
  win.on('resize', arrange);
  win.on('enter-full-screen', arrange);
  win.on('leave-full-screen', arrange);
  win.on('move', updateScreensSoon);
  win.on('closed', () => {
    const [own, ...others] = panes;
    win = undefined;
    panes = [];
    clearTimeout(saveTimer);
    saveFile(stateFile, aside ?? state, 20);
    clearTimeout(screensTimer);
    for (const pane of [own, ...others]) if (pane) closePane(pane);
    for (const { window } of others) if (!window.isDestroyed()) window.destroy();
    for (const tile of tiles.values()) tile.close();
    tiles.clear();
    hosts.clear();
    clearInterval(pointerTimer);
    clearInterval(dragTimer);
    keepAwake(false);
  });
  void win.loadFile(join(__dirname, 'index.html'));
  ownBrands ??= askBrands(win.webContents);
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
    channel: state.channel,
    // Alphas are not on offer to everyone. While one runs, a tester can still change their mind.
    channels: CHANNELS.filter(
      (channel) =>
        channel !== 'alpha' || [state.channel, channelOf(app.getVersion())].includes('alpha'),
    ),
    choose: (channel: Channel) => {
      dispatch({ type: 'channel', channel });
      installMenu();
      void updater?.check();
    },
  };
  Menu.setApplicationMenu(
    buildMenu({
      updates,
      openAdd: () => openAdd(focusedScreen()),
      reopen: () => dispatch({ type: 'reopen', id: randomUUID() }),
      promoteAt: (index) => {
        const stream = state.streams[index];
        if (stream) promote(stream.id);
      },
      reloadMain: withMain((s) => tiles.get(s.id)?.reload()),
      backMain: withMain((s) => tiles.get(s.id)?.step(-1)),
      forwardMain: withMain((s) => tiles.get(s.id)?.step(1)),
      reloadAll,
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
      tour: startTour,
      toggleBarHiding: () => {
        const index = focusedScreen();
        const { hiding } = barOf(state, index);
        dispatch({ type: 'bar', change: { hiding: !hiding }, screen: index });
      },
      toggleBarSide: () => {
        const index = focusedScreen();
        const side = barOf(state, index).side === 'top' ? 'left' : 'top';
        dispatch({ type: 'bar', change: { side }, screen: index });
      },
    }),
  );
}

// The taskbar of Windows knows the installed app by this name. It is the appId in electron-builder.yml.
if (process.platform === 'win32')
  app.setAppUserModelId('io.github.michaelmorami.multiview-streamer');

// Some sites turn away anything that is not plain Chrome, which the engine otherwise is. Set for the whole app,
// because a session's own setting misses shared and service workers. A site that hears two different
// answers, as Cloudflare's check for humans does, takes the page for a robot.
app.userAgentFallback = plainUserAgent(app.userAgentFallback);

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
    looks = new SavedLooks(join(app.getPath('userData'), 'site-icons.json'));
    streamSession = createStreamSession();
    registerIpc();
    updater = createUpdater();
    if (updater) dispatch({ type: 'ran', version: app.getVersion() });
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
