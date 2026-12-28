import type { Command, Snapshot, TileInfo, UiApi } from '../shared/ipc';
import {
  type AppState,
  canArrange,
  canReset,
  MAX_STREAMS,
  type SoundMode,
  type Stream,
  screenOf,
  viewOf,
} from '../shared/state';
import type { UpdateInfo } from '../shared/update';
import { hostOf, siteOf } from '../shared/url';

declare global {
  interface Window {
    multiview: UiApi;
  }
}

const api = window.multiview;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

const addButton = byId('add');
const addForm = byId<HTMLFormElement>('add-form');
const addInput = byId<HTMLInputElement>('add-input');
const addError = byId('add-error');
const chips = byId('chips');
const placeholders = byId('placeholders');
const empty = byId('empty');
const emptyHint = byId('empty-hint');
const screensButton = byId('screens');
const resetButton = byId('reset-sizes');
const arrangeButton = byId('arrange');
const layoutButton = byId('layout');
const soundButton = byId('sound');
const hideButton = byId('hide');
const updateButton = byId('update');

const ICONS = {
  sound: 'M3 6h2.5L9 3v10L5.5 10H3zM11.5 5.5a3.5 3.5 0 0 1 0 5',
  muted: 'M3 6h2.5L9 3v10L5.5 10H3zM11.5 6.5l3 3m0-3l-3 3',
  video: 'M2 4h12v8H2zM7 6.3v3.4L10 8z',
  page: 'M2 3h12v10H2zM2 6h12M4.5 8.5h7M4.5 10.5h4',
  reload: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8',
  star: 'M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z',
  close: 'M4 4l8 8M12 4l-8 8',
  adverts: 'M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4zM3 13L13 3',
  column: 'M2 3h12v10H2zM10 3v10',
  screen: 'M1.5 3h8v6h-8zM11.5 7h3v6h-8v-2M4 11h1',
  leave: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.5 8.5',
};

const SOUND_LABELS: Record<SoundMode, string> = {
  quiet: 'others quiet',
  main: 'main only',
  all: 'all',
};
const NEXT_SOUND: Record<SoundMode, SoundMode> = { quiet: 'main', main: 'all', all: 'quiet' };

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function button(label: string, content: Node | string, command: Command, className = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.title = label;
  element.setAttribute('aria-label', label);
  element.className = className;
  element.append(content);
  element.addEventListener('click', () => void api.send(command));
  return element;
}

/** Writes what a button does and its setting. A narrow window shows only the setting. */
function label(element: HTMLElement, what: string, setting: string): void {
  if (element.textContent === what + setting) return;
  const prefix = document.createElement('span');
  prefix.className = 'what';
  prefix.textContent = what;
  element.replaceChildren(prefix, setting);
  element.setAttribute('aria-label', what + setting);
}

function favourite(site: string): HTMLElement {
  const element = document.createElement('div');
  element.className = 'favourite';
  const host = hostOf(site);
  const open = document.createElement('button');
  open.type = 'button';
  open.title = `Open ${host} as a new stream`;
  open.textContent = host;
  open.addEventListener('click', () => void add(site));
  element.append(
    open,
    button(`Remove ${host} from favourites`, icon('close'), { type: 'toggleFavourite', url: site }),
  );
  return element;
}

function chip(
  stream: Stream,
  info: TileInfo | undefined,
  index: number,
  isMain: boolean,
  isFavourite: boolean,
  nextScreen: string | undefined,
) {
  const { id } = stream;
  const element = document.createElement('div');
  element.className = isMain ? 'chip main' : 'chip';
  element.dataset.id = id;
  const title = info?.title || hostOf(stream.url);
  const note = info?.blockedPopups ? `\n${info.blockedPopups} pop-ups blocked` : '';
  const name = button(title, `${index + 1}  ${title}`, { type: 'promote', id }, 'name');
  const role = isMain
    ? 'Main stream'
    : stream.column
      ? 'In a column at the side'
      : 'Click to make this the main stream';
  name.title = `${title}\n${role}${note}`;
  element.append(name);
  if (info?.blockedUrl) {
    const label = `This page tried to go to ${hostOf(info.blockedUrl)}. Click to allow it.`;
    element.append(
      button(label, icon('leave'), { type: 'followBlocked', id, url: info.blockedUrl }, 'off'),
    );
  }
  if (!stream.blockAds) {
    const label = 'Adverts are allowed here. Click to block them.';
    element.append(button(label, icon('adverts'), { type: 'toggleAds', id }, 'off'));
  }
  const host = hostOf(stream.url);
  element.append(
    button(
      isFavourite ? `Remove ${host} from favourites` : `Add ${host} to favourites`,
      icon('star'),
      { type: 'toggleFavourite', url: stream.url },
      isFavourite ? 'star on' : 'star',
    ),
    button(
      stream.muted ? 'Unmute' : 'Mute',
      icon(stream.muted ? 'muted' : 'sound'),
      { type: 'toggleMute', id },
      stream.muted ? 'off' : '',
    ),
    button(
      stream.fill ? 'Show the whole page' : 'Show only the video',
      icon(stream.fill ? 'page' : 'video'),
      { type: 'toggleFill', id },
      stream.fill ? '' : 'off',
    ),
    button(
      stream.column ? 'Put back among the streams' : 'Use the full height',
      icon('column'),
      { type: 'column', id, to: stream.column ? null : 'right' },
      stream.column ? 'column on' : 'column',
    ),
    ...(nextScreen
      ? [button(`Move to ${nextScreen}`, icon('screen'), { type: 'nextScreen', id })]
      : []),
    button('Reload', icon('reload'), { type: 'reload', id }),
    button('Remove', icon('close'), { type: 'remove', id }),
  );
  return element;
}

/** The name of the screen after the one a stream is on, if there are several. */
function nextScreen(state: AppState, stream: Stream): string | undefined {
  const { openScreens, home } = state;
  if (openScreens.length < 2) return undefined;
  return openScreens[(screenOf(state, stream) + 1) % openScreens.length] || home;
}

function placeholder(stream: Stream, info: TileInfo) {
  const element = document.createElement('div');
  element.className = 'placeholder';
  const { rect } = info;
  element.style.left = `${rect.x}px`;
  element.style.top = `${rect.y}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
  const text = document.createElement('span');
  const host = hostOf(stream.url);
  if (info.status === 'dangerous') {
    text.textContent =
      'The app did not open this page. Its site is on a list of dangerous ones, used for scams or malware.';
    const go = { type: 'openAnyway', id: stream.id } as const;
    element.append(text, button('Open anyway', 'Open anyway', go));
  } else if (info.status === 'asking' && info.blockedUrl) {
    const next = hostOf(info.blockedUrl);
    text.textContent = `${host} wants to send you to ${next}, which is another site.`;
    const go = { type: 'followBlocked', id: stream.id, url: info.blockedUrl } as const;
    element.append(text, button(`Go to ${next}`, `Go to ${next}`, go));
  } else if (info.status === 'failed') {
    text.textContent = `${host} keeps failing to load.`;
    element.append(text, button('Try again', 'Try again', { type: 'reload', id: stream.id }));
  } else {
    text.textContent =
      info.status === 'reconnecting' ? `Lost ${host}. Reconnecting…` : `Loading ${host}…`;
    element.append(text);
  }
  return element;
}

/** The only place where the app speaks of updates, besides its menu. Pages can never draw here. */
function showUpdate(update: UpdateInfo | null): void {
  updateButton.hidden = !update;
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
}

let latest: Snapshot | undefined;
let lastChips = '';
let lastFavourites = '';

function render(snapshot: Snapshot): void {
  latest = snapshot;
  showUpdate(snapshot.update);
  const { state, tiles } = snapshot;
  // Only the app's own window has its window buttons inside the toolbar.
  document.body.classList.toggle('mac', snapshot.platform === 'darwin' && snapshot.screen === 0);
  document.body.classList.toggle('fullscreen', snapshot.fullScreen);
  document.body.classList.toggle(
    'no-toolbar',
    !snapshot.toolbarVisible && !snapshot.toolbarPeeking,
  );
  hideButton.textContent = snapshot.toolbarVisible ? 'Hide' : 'Keep';
  hideButton.title = snapshot.toolbarVisible
    ? 'Hide the toolbar. Move the pointer to the top of the window to see it again.'
    : 'Keep the toolbar in view';
  const view = viewOf(state, snapshot.screen);
  empty.hidden = view.streams.length > 0;
  // A stats panel that stays open takes the rest.
  empty.style.right = `${innerWidth - snapshot.stage.width}px`;
  emptyHint.textContent =
    state.streams.length > 0
      ? 'Add a stream to this screen, or choose Arrange on any screen and drag one here.'
      : 'Add the link of any page that plays video. Add more and they share the window.';
  screensButton.hidden = snapshot.displays < 2;
  label(screensButton, 'Screens: ', `${state.openScreens.length} of ${snapshot.displays}`);
  resetButton.hidden = !snapshot.arranging || !canReset(view);
  arrangeButton.hidden = !canArrange(state);
  arrangeButton.textContent = snapshot.arranging ? 'Done' : 'Arrange';
  arrangeButton.classList.toggle('primary', snapshot.arranging);
  label(layoutButton, 'Layout: ', view.layout === 'focus' ? 'one large' : 'equal');
  label(soundButton, 'Sound: ', SOUND_LABELS[state.sound]);

  // Snapshots come often while resizing; rebuilding unchanged chips would lose hover and focus.
  const favouriteKey = JSON.stringify(state.favourites);
  if (favouriteKey !== lastFavourites) {
    lastFavourites = favouriteKey;
    for (const list of document.querySelectorAll('.favourites')) {
      list.replaceChildren(...state.favourites.map(favourite));
    }
  }
  const chipKey = JSON.stringify([
    state.favourites,
    state.streams,
    state.mainId,
    state.openScreens,
    state.home,
    state.streams.map(({ id }) => {
      const t = tiles[id];
      return [t?.title, t?.blockedUrl, t?.blockedPopups];
    }),
  ]);
  if (chipKey !== lastChips) {
    lastChips = chipKey;
    const isFavourite = (s: Stream) => state.favourites.includes(siteOf(s.url) ?? '');
    chips.replaceChildren(
      ...view.streams.map((s) =>
        chip(
          s,
          tiles[s.id],
          state.streams.indexOf(s),
          s.id === state.mainId,
          isFavourite(s),
          nextScreen(state, s),
        ),
      ),
    );
  }
  placeholders.replaceChildren(
    ...state.streams.flatMap((s) => {
      const info = tiles[s.id];
      return info && screenOf(state, s) === snapshot.screen ? [placeholder(s, info)] : [];
    }),
  );
}

function showAdd(open: boolean): void {
  addForm.hidden = !open;
  addButton.hidden = open;
  chips.hidden = open;
  addInput.removeAttribute('aria-invalid');
  addError.textContent = '';
  // Typing a link takes longer than the pointer may stay at the top.
  if (open && !latest?.toolbarVisible) void api.send({ type: 'toolbar', visible: true });
  if (open) addInput.focus();
  else addInput.value = '';
}

addButton.addEventListener('click', () => showAdd(true));
byId('empty-add').addEventListener('click', () => showAdd(true));
byId('add-cancel').addEventListener('click', () => showAdd(false));
addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  await add(addInput.value);
});

async function add(input: string): Promise<void> {
  if (await api.send({ type: 'add', input })) {
    showAdd(false);
  } else {
    addInput.setAttribute('aria-invalid', 'true');
    addError.textContent =
      (latest?.state.streams.length ?? 0) >= MAX_STREAMS
        ? `The window is full at ${MAX_STREAMS} streams.`
        : 'That is not a web link.';
    addInput.select();
  }
}
addForm.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') showAdd(false);
});
resetButton.title = 'Let the app choose the sizes again';
resetButton.addEventListener('click', () => void api.send({ type: 'resetSizes' }));
arrangeButton.title = 'Drag streams to other places, and their edges to resize them';
arrangeButton.addEventListener('click', () => {
  if (latest) void api.send({ type: 'arranging', on: !latest.arranging });
});
layoutButton.addEventListener('click', () => {
  if (!latest) return;
  const { layout: current } = viewOf(latest.state, latest.screen);
  const layout = current === 'focus' ? 'grid' : 'focus';
  void api.send({ type: 'layout', layout });
});
screensButton.title = 'Choose the screens that the app uses';
layoutButton.title = 'Layout of this screen: one large stream, or all equal';
soundButton.title = 'Sound: which streams you hear, on every screen';
screensButton.addEventListener('click', () => {
  void api.send({ type: 'chooseScreens' });
});
soundButton.addEventListener('click', () => {
  if (latest) void api.send({ type: 'sound', sound: NEXT_SOUND[latest.state.sound] });
});
updateButton.addEventListener('click', () => void api.send({ type: 'update' }));
hideButton.addEventListener('click', () => {
  if (latest) void api.send({ type: 'toolbar', visible: !latest.toolbarVisible });
});

api.onSnapshot(render);
api.onOpenAdd(() => showAdd(true));
