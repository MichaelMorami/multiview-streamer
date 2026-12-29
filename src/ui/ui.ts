// What lies behind the streams of a screen: a start page, and what to say while a stream loads.
import type { Command, Snapshot, TileInfo } from '../shared/ipc';
import { type Stream, viewOf } from '../shared/state';
import { hostOf } from '../shared/url';
import { byId } from './dom';

const api = window.multiview;

const placeholders = byId('placeholders');
const empty = byId('empty');
const emptyHint = byId('empty-hint');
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
  const { rect } = info;
  element.style.left = `${rect.x}px`;
  element.style.top = `${rect.y}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
  const text = document.createElement('span');
  const host = hostOf(stream.url);
  const { id } = stream;
  if (info.status === 'dangerous') {
    text.textContent =
      'The app did not open this page. Its site is on a list of dangerous ones, used for scams or malware.';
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
  return element;
}

function render({ state, tiles, screen, stage }: Snapshot): void {
  const view = viewOf(state, screen);
  empty.hidden = view.streams.length > 0;
  // Beside a toolbar and a stats panel that stay open.
  empty.style.left = `${stage.x}px`;
  empty.style.top = `${stage.y}px`;
  empty.style.width = `${stage.width}px`;
  empty.style.height = `${stage.height}px`;
  emptyHint.textContent =
    state.streams.length > 0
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

byId('empty-add').addEventListener('click', () => void api.send({ type: 'openAdd' }));
api.onSnapshot(render);
