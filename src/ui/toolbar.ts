// The toolbar of a screen: a tab for each stream, and buttons that the user chose.
import { type BarButton, NARROW } from '../shared/bar';
import { hueOf, letterOf } from '../shared/icon';
import type { Command, Snapshot, TileInfo } from '../shared/ipc';
import {
  canArrange,
  canReset,
  isCustom,
  MAX_STREAMS,
  SOUND_NAMES,
  type Stream,
  viewOf,
} from '../shared/state';
import { NEWS_KINDS, type UpdateInfo } from '../shared/update';
import { hostOf } from '../shared/url';
import { byId, type Icon, icon, iconButton, keys, setIcon, setLabel, showWanted } from './dom';

const api = window.multiview;
const send = (command: Command) => () => void api.send(command);

const tabs = byId('tabs');
const addButton = byId('add');
const updating = byId('updating');
const updateButton = byId('update');
const infoButton = byId('info');
const news = byId('news');
const arranging = byId('arranging');
const resetButton = byId('reset-sizes');
const buttons = byId('buttons');
const moreButton = byId('more');
const edge = byId('edge');
const shade = byId('shade');
const addList = byId('add-list');
const addForm = byId<HTMLFormElement>('add-form');
const addInput = byId<HTMLInputElement>('add-input');
const addError = byId('add-error');
const sites = byId('sites');
const moreList = byId('more-list');
const controls = byId('controls');

/** How far a button has to be dragged before it counts as more than a click. */
const DRAG_START = 5;
/** What is new shows when the pointer rests on its button this long, and goes when it was away this long. */
const REST_MS = 200;
const AWAY_MS = 300;

let latest: Snapshot | undefined;
let restTimer: number | undefined;
let awayTimer: number | undefined;
/** A click opened what is new, so it stays until the next one. */
let newsStays = false;
/** The step of the tour that it was drawn for. */
let tourStep = '';

interface Control {
  icon: Icon;
  label: string;
  /** With Cmd or Ctrl. */
  key: string;
  command: Command;
  /** Why it can do nothing now. It is grey then, and its tooltip says this. */
  off?: string | false;
}

function controlsOf(snapshot: Snapshot): Record<BarButton, Control> {
  const { state, bar } = snapshot;
  const { layout } = viewOf(state, snapshot.screen);
  const top = bar.side === 'top';
  const custom = isCustom(state);
  return {
    layout: {
      icon: layout,
      label: `Layout: ${layout === 'focus' ? 'one large' : 'all equal'}`,
      key: 'L',
      command: { type: 'layout', layout: layout === 'focus' ? 'grid' : 'focus' },
    },
    sound: {
      icon: custom ? 'soundCustom' : 'sound',
      label: `Sound: ${custom ? 'custom, set by hand' : SOUND_NAMES[state.sound].toLowerCase()}`,
      key: 'Shift+S',
      command: { type: 'chooseSound' },
    },
    arrange: {
      icon: 'arrange',
      label: 'Arrange: move and resize streams',
      key: 'D',
      command: { type: 'arranging', on: true },
      off:
        !canArrange(state) &&
        `Add ${state.streams.length === 0 ? 'streams' : 'another stream'} first`,
    },
    screens: {
      icon: 'screens',
      label: `Screens: ${state.openScreens.length} of ${snapshot.displays}`,
      key: 'Shift+F',
      command: { type: 'chooseScreens' },
      off: snapshot.displays < 2 && 'Connect another screen to use it too',
    },
    reloadAll: {
      icon: 'reloadAll',
      label: 'Reload all streams',
      key: 'Shift+R',
      command: { type: 'reloadAll' },
    },
    reopen: {
      icon: 'reopen',
      label: 'Reopen the last closed stream',
      key: 'Shift+T',
      command: { type: 'reopen' },
      off: state.closed.length === 0 && 'No stream was closed yet',
    },
    side: {
      icon: top ? 'sideTabs' : 'topTabs',
      label: top ? 'Tabs at the side' : 'Tabs at the top',
      key: 'Shift+B',
      command: { type: 'barSide', side: top ? 'left' : 'top' },
    },
    hiding: {
      icon: bar.hiding ? 'show' : 'hide',
      label: bar.hiding ? 'Keep the toolbar in view' : 'Hide the toolbar when not in use',
      key: 'B',
      command: { type: 'barHiding', on: !bar.hiding },
    },
  };
}

const shortcut = (key: string) => keys(latest?.platform ?? '', key);

/** Shows on the tab, without a need to look at the stream, what keeps it from playing. */
function troubleSign(id: string, info: TileInfo | undefined): HTMLElement[] {
  const reload = send({ type: 'reload', id });
  if (info?.status === 'failed')
    return [iconButton('reload', 'Not loading. Click to reload', reload, 'dead')];
  if (info?.status === 'reconnecting')
    return [iconButton('reload', 'Lost. Reconnecting. Click to reload now', reload, 'off')];
  if (info?.status === 'dangerous') {
    const label = 'Not opened, because its site is on a list of dangerous ones';
    return [iconButton('warning', label, send({ type: 'streamMenu', id }), 'dead')];
  }
  if (!info?.blockedUrl) return [];
  const label = `This page tried to go to ${hostOf(info.blockedUrl)}. Click to allow it.`;
  return [
    iconButton('leave', label, send({ type: 'followBlocked', id, url: info.blockedUrl }), 'off'),
  ];
}

function span(className: string, text: string): HTMLElement {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

/** The site's own icon, or else its first letter in a colour of its own. */
function siteSign(info: TileInfo | undefined): HTMLElement {
  if (info?.icon) {
    const image = document.createElement('img');
    image.className = 'site';
    image.alt = '';
    image.draggable = false;
    image.src = info.icon;
    return image;
  }
  const site = info?.site ?? '';
  const letter = letterOf(site);
  const sign = span('site letter', letter ?? '');
  // The name of the tab says it better to a screen reader.
  sign.setAttribute('aria-hidden', 'true');
  if (letter) sign.style.backgroundColor = `hsl(${hueOf(site)} 42% 40%)`;
  else sign.append(icon('globe'));
  return sign;
}

function tab(stream: Stream, info: TileInfo | undefined, index: number, isMain: boolean) {
  const { id } = stream;
  const host = hostOf(stream.url);
  const title = info?.title || host;
  const element = document.createElement('div');
  element.className = isMain ? 'tab main' : 'tab';
  element.dataset.id = id;
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'name';
  const role = isMain
    ? 'Main stream'
    : stream.column
      ? 'In a column at the side'
      : 'Click to make this the main stream';
  setLabel(name, `${title}\n${host}\n${role}`);
  if (info?.blockedPopups) name.title += `\n${info.blockedPopups} pop-ups blocked`;
  const words = span('words', '');
  words.append(span('title', title));
  if (title !== host) words.append(span('host', host));
  name.append(span('number', `${index + 1}`), siteSign(info), words);
  name.addEventListener('click', send({ type: 'promote', id }));
  element.append(
    name,
    ...troubleSign(id, info),
    ...(stream.muted
      ? [iconButton('muted', 'Muted. Click to unmute', send({ type: 'toggleMute', id }), 'off')]
      : []),
    iconButton('more', 'Mute, reload, back and more', send({ type: 'streamMenu', id }), 'act'),
    iconButton('close', 'Close', send({ type: 'remove', id }), 'act close'),
  );
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    void api.send({ type: 'streamMenu', id });
  });
  return element;
}

/** Drawn again only when something in it changed, or it would lose what the pointer is on. */
function redraw(list: HTMLElement, shown: unknown, draw: () => HTMLElement[]): void {
  const key = JSON.stringify(shown);
  if (list.dataset.shown === key) return;
  list.dataset.shown = key;
  list.replaceChildren(...draw());
}

function setButtons(next: BarButton[]): void {
  void api.send({ type: 'buttons', buttons: next });
}

/** Not `disabled`, which would also stop the clicks and drags that take a button out or reorder it. */
function setOff(element: HTMLElement, label: string, { off }: Control): void {
  setLabel(element, off ? `${label}\n${off}` : label);
  if (off) element.setAttribute('aria-disabled', 'true');
}

function barButton(id: BarButton, control: Control): HTMLElement {
  const label = `${control.label} (${shortcut(control.key)})`;
  let dragged = false;
  const element = iconButton(control.icon, label, () => {
    if (!dragged && !control.off) void api.send(control.command);
  });
  setOff(element, label, control);
  element.dataset.id = id;
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    setButtons(latest?.state.buttons.filter((b) => b !== id) ?? []);
  });
  element.addEventListener('pointerdown', (event) => {
    dragged = false;
    if (event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    const move = ({ clientX, clientY }: PointerEvent) => {
      const [x, y] = [clientX - event.clientX, clientY - event.clientY];
      if (Math.hypot(x, y) > DRAG_START) dragged = true;
      if (!dragged) return;
      element.classList.add('held');
      element.style.translate = `${x}px ${y}px`;
    };
    const end = ({ type, clientX, clientY }: PointerEvent) => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.classList.remove('held');
      element.style.translate = '';
      if (dragged && type === 'pointerup') moveButton(id, clientX, clientY);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  });
  return element;
}

/** Puts a button before the first one whose middle is beyond the pointer. */
function moveButton(id: BarButton, x: number, y: number): void {
  if (!latest) return;
  const next = [...buttons.children].find((other) => {
    const r = other.getBoundingClientRect();
    const sameRow = y >= r.top && y < r.bottom;
    return y < r.top || (sameRow && x < r.left + r.width / 2);
  });
  const before = (next as HTMLElement | undefined)?.dataset.id as BarButton | undefined;
  if (before === id) return;
  const others = latest.state.buttons.filter((b) => b !== id);
  setButtons(others.toSpliced(before ? others.indexOf(before) : others.length, 0, id));
}

function row(name: string, content: (Node | string)[], act: () => void, mark: HTMLElement) {
  const element = document.createElement('div');
  element.className = 'row';
  const go = document.createElement('button');
  go.type = 'button';
  go.title = name;
  go.append(...content);
  go.addEventListener('click', act);
  element.append(go, mark);
  return { element, go };
}

function drawSites({ favourites, recent }: Snapshot['state']): HTMLElement[] {
  const others = recent.filter((site) => !favourites.includes(site));
  return [...favourites, ...others].map((site, i) => {
    const host = hostOf(site);
    const starred = i < favourites.length;
    const label = starred ? `Remove ${host} from favourites` : `Add ${host} to favourites`;
    const act = send({ type: 'toggleFavourite', url: site });
    const star = iconButton('star', label, act, starred ? 'on' : '');
    const { element } = row(`Open ${host} as a new stream`, [host], () => void add(site), star);
    element.classList.toggle('apart', i > 0 && i === favourites.length);
    return element;
  });
}

function drawControls(all: Record<BarButton, Control>, chosen: BarButton[]): HTMLElement[] {
  return (Object.entries(all) as [BarButton, Control][]).map(([id, control]) => {
    const pinned = chosen.includes(id);
    const label = pinned ? 'Take out of the toolbar' : 'Put in the toolbar';
    const flip = () => setButtons(pinned ? chosen.filter((b) => b !== id) : [...chosen, id]);
    const act = () => {
      if (control.off) return;
      close();
      void api.send(control.command);
    };
    const content = [icon(control.icon), control.label, span('key', shortcut(control.key))];
    const { element, go } = row(
      control.label,
      content,
      act,
      iconButton('pin', label, flip, pinned ? 'on' : ''),
    );
    setOff(go, control.label, control);
    element.dataset.id = id;
    element.classList.toggle('apart', id === 'reloadAll' || id === 'side');
    return element;
  });
}

function drawNews(all: UpdateInfo['news']): HTMLElement[] {
  return NEWS_KINDS.flatMap((kind) => {
    const points = all.filter((point) => point.kind === kind);
    if (points.length === 0) return [];
    const heading = document.createElement('h3');
    heading.textContent = kind;
    const list = document.createElement('ul');
    for (const { text } of points) {
      const item = document.createElement('li');
      item.textContent = text;
      list.append(item);
    }
    return [heading, list];
  });
}

/** Besides this, only the menu and windows of the system speak of updates. Pages can never draw here. */
function showUpdate(update: UpdateInfo | null): void {
  updating.hidden = !update;
  infoButton.hidden = !update?.news.length;
  if (infoButton.hidden && !news.hidden) close();
  if (!update) return;
  const { version, status, percent } = update;
  const [text, title] = {
    available: ['Update', `Get version ${version}. You can go on watching.`],
    blocked: ['Update', `Version ${version} is out. Click to see how to get it.`],
    downloading: [`Updating ${percent}%`, `Getting version ${version}`],
    ready: [
      'Restart to update',
      `Version ${version} is ready. Without a restart, it starts the next time.`,
    ],
    failed: ['Update failed', `Version ${version} was not installed. Click to try again.`],
  }[status] as [string, string];
  if (updateButton.textContent !== text) updateButton.textContent = text;
  updateButton.title = title;
  byId('news-title').textContent = `New in ${version}`;
  redraw(byId('news-list'), update.news, () => drawNews(update.news));
}

function render(snapshot: Snapshot): void {
  latest = snapshot;
  showWanted(snapshot);
  const { tour } = snapshot;
  const nowStep = tour?.phase === 'steps' ? tour.step : (tour?.phase ?? '');
  // A list that the last step was about would lie over the next one.
  if (nowStep !== tourStep) close();
  tourStep = nowStep;
  const { state, tiles, bar } = snapshot;
  const view = viewOf(state, snapshot.screen);
  const side = bar.side === 'left';
  // Only the app's own window has its window buttons inside the toolbar.
  const mac = snapshot.platform === 'darwin' && snapshot.screen === 0;
  document.body.className = bar.side;
  document.body.classList.toggle('mac', mac);
  document.body.classList.toggle('fullscreen', snapshot.fullScreen);
  document.body.classList.toggle('narrow', side && bar.width === NARROW);
  byId('toolbar').style.width = side ? `${bar.width}px` : '';
  showUpdate(snapshot.update);
  setLabel(addButton, `Add stream (${shortcut('N')})`);

  redraw(
    tabs,
    view.streams.map((s) => {
      const { title, site, icon, status, blockedUrl, blockedPopups } = tiles[s.id] ?? {};
      const isMain = s.id === state.mainId;
      const own = [title, site, icon, status, blockedUrl, blockedPopups];
      return [s, isMain, state.streams.indexOf(s), ...own];
    }),
    () =>
      view.streams.map((s) => tab(s, tiles[s.id], state.streams.indexOf(s), s.id === state.mainId)),
  );
  const subject = tour?.phase === 'steps' ? tour.stream : null;
  for (const element of tabs.children)
    element.classList.toggle('subject', (element as HTMLElement).dataset.id === subject);
  arranging.hidden = !snapshot.arranging;
  resetButton.hidden = !canReset(view);
  buttons.hidden = snapshot.arranging;
  moreButton.hidden = snapshot.arranging;
  const all = controlsOf(snapshot);
  redraw(buttons, [state.buttons, all], () => state.buttons.map((id) => barButton(id, all[id])));
  redraw(controls, [state.buttons, all], () => drawControls(all, state.buttons));
  redraw(sites, [state.favourites, state.recent], () => drawSites(state));
}

/** Below its button, or above when there is no room, and always inside the window. */
function place(): void {
  for (const [list, button] of [
    [addList, addButton],
    [moreList, moreButton],
    [news, infoButton],
  ] as const) {
    if (list.hidden) continue;
    const from = button.getBoundingClientRect();
    const [width, height] = [list.offsetWidth, list.offsetHeight];
    const below = from.bottom + 4;
    const y = below + height + 8 > innerHeight ? from.top - height - 4 : below;
    list.style.left = `${Math.max(8, Math.min(from.left, innerWidth - width - 8))}px`;
    list.style.top = `${Math.max(8, y)}px`;
  }
}

function open(list: HTMLElement): void {
  close();
  // The page is only as large as the toolbar until the app has made room, which calls place().
  const name = list === moreList ? 'more' : 'other';
  void api.send({ type: 'barCover', on: true, list: name });
  shade.hidden = false;
  list.hidden = false;
  place();
}

function close(): void {
  clearTimeout(restTimer);
  stay();
  newsStays = false;
  if (shade.hidden) return;
  for (const element of [shade, addList, moreList, news]) element.hidden = true;
  void api.send({ type: 'barCover', on: false });
}

function openAdd(): void {
  open(addList);
  addInput.value = '';
  addInput.removeAttribute('aria-invalid');
  addError.textContent = '';
  addInput.focus();
}

function stay(): void {
  clearTimeout(awayTimer);
  awayTimer = undefined;
}

function leaveNews(): void {
  if (!news.hidden && !newsStays) awayTimer ??= window.setTimeout(close, AWAY_MS);
}

async function add(input: string): Promise<void> {
  if (await api.send({ type: 'add', input })) {
    close();
    return;
  }
  addInput.setAttribute('aria-invalid', 'true');
  addError.textContent =
    (latest?.state.streams.length ?? 0) >= MAX_STREAMS
      ? `The window is full at ${MAX_STREAMS} streams.`
      : 'That is not a web link.';
  addInput.select();
  place();
}

setIcon(addButton, 'plus', 'Add stream');
setIcon(moreButton, 'more', 'More, and choose what is in the toolbar');
addButton.addEventListener('click', openAdd);
moreButton.addEventListener('click', () => open(moreList));
// Named without a tooltip, which would lie over the list.
infoButton.append(icon('info'));
infoButton.setAttribute('aria-label', 'What is new');
infoButton.addEventListener('pointerenter', () => {
  // Another list that is open stays.
  if (shade.hidden) restTimer = window.setTimeout(open, REST_MS, news);
});
infoButton.addEventListener('pointerleave', () => clearTimeout(restTimer));
infoButton.addEventListener('click', () => {
  if (news.hidden) open(news);
  newsStays = true;
});
// The page covers the window while the list is open, so it sees where the pointer goes.
document.addEventListener('pointermove', ({ target }) => {
  if ((target as Element).closest('#news, #info')) stay();
  else leaveNews();
});
document.documentElement.addEventListener('pointerleave', leaveNews);
shade.addEventListener('click', close);
window.addEventListener('resize', place);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});
addForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void add(addInput.value);
});
updateButton.addEventListener('click', send({ type: 'update' }));
resetButton.title = 'Let the app choose the sizes again';
resetButton.addEventListener('click', send({ type: 'resetSizes' }));
byId('done').addEventListener('click', send({ type: 'arranging', on: false }));

/** The window moves with any part of the toolbar that is not for something else. */
const bar = byId('toolbar');
const isEmpty = ({ target }: Event) => !(target as Element).closest('button, .tab, #edge');
bar.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !isEmpty(event)) return;
  bar.setPointerCapture(event.pointerId);
  void api.send({ type: 'windowDrag', on: true });
});
bar.addEventListener('lostpointercapture', (event) => {
  if (event.target === bar) void api.send({ type: 'windowDrag', on: false });
});
bar.addEventListener('dblclick', (event) => {
  if (isEmpty(event)) void api.send({ type: 'windowZoom' });
});

edge.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !latest) return;
  edge.setPointerCapture(event.pointerId);
  edge.classList.add('held');
  const start = latest.bar.width - event.screenX;
  const move = (e: PointerEvent) =>
    void api.send({ type: 'barWidth', width: start + e.screenX, done: false });
  const end = (e: PointerEvent) => {
    edge.removeEventListener('pointermove', move);
    edge.removeEventListener('lostpointercapture', end);
    edge.classList.remove('held');
    void api.send({ type: 'barWidth', width: start + e.screenX, done: true });
  };
  edge.addEventListener('pointermove', move);
  edge.addEventListener('lostpointercapture', end);
});

api.onSnapshot(render);
api.onOpenAdd(openAdd);
