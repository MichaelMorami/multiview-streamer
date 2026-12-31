// What lies behind the streams of a screen: a start page, and what to say while a stream loads.
import type { Command, Snapshot, TileInfo } from '../shared/ipc';
import { type OwnSites, ownSites, type Room } from '../shared/sites';
import { type Stream, viewOf } from '../shared/state';
import { hostOf } from '../shared/url';
import { byId, DANGEROUS, setPlace, showWanted, whyNotAdded } from './dom';
import { Picker } from './picker';
import { Strip } from './strip';

const api = window.multiview;

const placeholders = byId('placeholders');
const empty = byId('empty');
const emptyTitle = byId('empty-title');
const emptyHint = byId('empty-hint');
const homeInput = byId<HTMLInputElement>('home-input');
const homeError = byId('home-error');
const picture = byId('empty-picture');
const tourButton = byId('empty-tour');

/** The least that a large icon needs, with the gap beside it, and what else is on the start page. */
const TILE = { width: 150, height: 138 };
const REST_HEIGHT = 280;
/** Beyond this many sites, the icons get smaller and more of them fit side by side. */
const FEW = 8;

let latest: Snapshot | undefined;
let wasEmpty = false;
/** Kept while they are in use, so that a button does not change under the pointer. */
const strips = new Map<string, Strip>();

/** The row of those visited last, with its heading. */
const SMALL = { width: 112, height: 126 };

/** How many icons fit on the start page. */
function room({ favourites, visited }: OwnSites): Room {
  const { width, height } = latest?.stage ?? { width: 0, height: 0 };
  const fit = (space: number, each: number, most: number) =>
    Math.min(most, Math.max(1, Math.floor(space / each)));
  const spare = height - REST_HEIGHT;
  const both = favourites.length > 0 && visited.length > 0 && spare >= TILE.height + SMALL.height;
  return {
    across: fit(width - 48, TILE.width, (favourites.length || visited.length) > FEW ? 6 : 4),
    down: fit(both ? spare - SMALL.height : spare, TILE.height, both ? 2 : 3),
    small: { across: fit(width - 48, SMALL.width, 8), down: both ? 1 : 0 },
  };
}

const picker = new Picker(byId('home-sites'), {
  input: homeInput,
  send: (command) => void api.send(command),
  open: (input) => void open(input),
  room,
});

async function open(input: string): Promise<void> {
  if (await api.send({ type: 'add', input })) {
    picker.reset();
    return;
  }
  homeInput.setAttribute('aria-invalid', 'true');
  homeError.textContent = whyNotAdded(latest);
  homeInput.select();
}

function button(label: string, command: Command) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', () => void api.send(command));
  return element;
}

function placeholder(stream: Stream, info: TileInfo) {
  const element = document.createElement('div');
  element.className = 'placeholder';
  setPlace(element, info.rect);
  const text = document.createElement('span');
  const host = hostOf(stream.url);
  const { id } = stream;
  if (info.status === 'dangerous') {
    text.textContent = DANGEROUS;
    element.append(text, button('Open anyway', { type: 'openAnyway', id }));
  } else if (info.status === 'asking' && info.blockedUrl) {
    const next = hostOf(info.blockedUrl);
    text.textContent = `${host} wants to send you to ${next}, which is another site.`;
    const go = { type: 'followBlocked', id, url: info.blockedUrl } as const;
    element.append(text, button(`Go to ${next}`, go));
  } else if (info.status === 'failed') {
    text.textContent = `${host} keeps failing to load.`;
    element.append(text, button('Try again', { type: 'reload', id }));
  } else {
    text.textContent =
      info.status === 'reconnecting' ? `Lost ${host}. Reconnecting…` : `Loading ${host}…`;
    element.append(text);
  }
  // A link that leads nowhere should not be the end of the stream.
  if (info.canGoBack && info.status !== 'loading') {
    element.append(button('Go back', { type: 'back', id }));
  }
  return element;
}

function render(snapshot: Snapshot): void {
  latest = snapshot;
  showWanted(snapshot);
  const { state, tiles, screen, stage, tour } = snapshot;
  const view = viewOf(state, screen);
  // The end of the tour asks for the first link itself.
  const isEmpty = view.streams.length === 0 && tour === null;
  empty.hidden = !isEmpty;
  // Someone new gets to choose between the tour and their own first stream.
  const isNew = state.welcome && screen === 0;
  tourButton.hidden = !isNew;
  emptyTitle.textContent = isNew ? 'Watch every match at once' : 'What are you watching?';
  // Beside a toolbar and a stats panel that stay open.
  setPlace(empty, stage);
  picker.update(snapshot);
  picture.toggleAttribute('hidden', picker.size > 0);
  // In the middle, but the field must stay where it is while the sites under it change.
  const sites = ownSites(state.favourites, state.recent);
  const { across, down, small } = room(sites);
  const large = sites.favourites.length || sites.visited.length;
  const rows = Math.min(down, Math.ceil(large / across));
  const icons = rows * TILE.height + small.down * SMALL.height;
  const above = Math.max(16, (stage.height - REST_HEIGHT - icons) / 2);
  empty.style.paddingTop = picker.size > 0 ? `${above}px` : '';
  empty.style.justifyContent = picker.size > 0 ? 'flex-start' : '';
  homeInput.placeholder =
    picker.size === 0 ? 'Paste the link of a page that plays video' : 'Type a site or paste a link';
  emptyHint.textContent =
    state.streams.length > 0
      ? 'Or choose Arrange on any screen and drag a stream here.'
      : picker.size === 0
        ? 'The sites you open will be waiting here the next time.'
        : 'This list stays on your computer.';
  if (isEmpty && !wasEmpty) homeInput.focus();
  wasEmpty = isEmpty;
  placeholders.replaceChildren(
    ...view.streams.flatMap((s) => {
      const info = tiles[s.id];
      return info ? [placeholder(s, info)] : [];
    }),
  );
  drawStrips(snapshot, view.streams);
}

function drawStrips(snapshot: Snapshot, streams: Stream[]): void {
  const whole = streams.filter((s) => !s.fill);
  for (const [id, { element }] of strips) {
    if (whole.some((s) => s.id === id)) continue;
    element.remove();
    strips.delete(id);
  }
  for (const stream of whole) {
    const info = snapshot.tiles[stream.id];
    if (!info) continue;
    const strip =
      strips.get(stream.id) ?? new Strip(stream.id, (command) => void api.send(command));
    if (!strips.has(stream.id)) byId('strips').append(strip.element);
    strips.set(stream.id, strip);
    strip.update(snapshot, stream, info);
  }
}

tourButton.addEventListener('click', () => void api.send({ type: 'tour', to: 'start' }));
homeInput.addEventListener('input', () => {
  homeInput.removeAttribute('aria-invalid');
  homeError.textContent = '';
});
homeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') picker.reset();
});
byId<HTMLFormElement>('home-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void open(picker.meant);
});
api.onLooks((looks) => picker.setLooks(looks));
api.onSnapshot(render);
