// What lies behind the streams of a screen: a start page, and what to say while a stream loads.
import type { Command, Snapshot, TileInfo } from '../shared/ipc';
import { type Stream, viewOf } from '../shared/state';
import { hostOf } from '../shared/url';
import { byId, DANGEROUS, setPlace } from './dom';

const api = window.multiview;

const placeholders = byId('placeholders');
const empty = byId('empty');
const emptyTitle = byId('empty-title');
const emptyHint = byId('empty-hint');
const emptyAdd = byId('empty-add');
const forNew = [byId('empty-picture'), byId('empty-tour')];
const favourites = byId('favourites');

function button(label: string, command: Command) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', () => void api.send(command));
  return element;
}

function favourite(site: string): HTMLElement {
  const element = button(hostOf(site), { type: 'add', input: site });
  element.title = `Open ${hostOf(site)} as a new stream`;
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

function render({ state, tiles, screen, stage, tour }: Snapshot): void {
  const view = viewOf(state, screen);
  // The end of the tour asks for the first link itself.
  empty.hidden = view.streams.length > 0 || tour !== null;
  // Someone new gets to choose between the tour and their own first stream.
  const isNew = state.welcome && screen === 0;
  for (const element of forNew) element.hidden = !isNew;
  emptyTitle.textContent = isNew ? 'Watch every match at once' : 'Nothing playing yet';
  emptyAdd.textContent = isNew ? 'Add my first stream' : 'Add stream';
  emptyAdd.classList.toggle('primary', !isNew);
  // Beside a toolbar and a stats panel that stay open.
  setPlace(empty, stage);
  emptyHint.textContent = isNew
    ? 'New here? Take a two-minute tour with four practice matches, or go straight to your own.'
    : state.streams.length > 0
      ? 'Add a stream to this screen, or choose Arrange on any screen and drag one here.'
      : 'Add the link of any page that plays video. Add more and they share the window.';
  favourites.replaceChildren(...state.favourites.map(favourite));
  placeholders.replaceChildren(
    ...view.streams.flatMap((s) => {
      const info = tiles[s.id];
      return info ? [placeholder(s, info)] : [];
    }),
  );
}

byId('empty-tour').addEventListener('click', () => void api.send({ type: 'tour', to: 'start' }));
emptyAdd.addEventListener('click', () => void api.send({ type: 'openAdd' }));
api.onSnapshot(render);
