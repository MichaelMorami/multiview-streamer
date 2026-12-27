// The app's own page around the site in the stats panel.
import type { Command, PanelInfo } from '../shared/ipc';
import { hostOf } from '../shared/url';

const api = window.multiview;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

const bar = byId('bar');
const form = byId<HTMLFormElement>('page-form');
const input = byId<HTMLInputElement>('page-input');
const cancel = byId('page-cancel');
const message = byId('message');
const again = byId('again');
let page: PanelInfo['page'] = null;
let changing = false;

const CHOOSE =
  'Choose the page you want at hand, such as a live scores list. One key then shows and hides it.';

function render(): void {
  const asking = changing || !page;
  const appeared = asking && form.hidden;
  bar.hidden = asking;
  form.hidden = !asking;
  cancel.textContent = page ? 'Cancel' : 'Hide';
  again.hidden = page?.status !== 'failed';
  if (!page) message.textContent = CHOOSE;
  else if (page.status === 'failed') message.textContent = `${hostOf(page.url)} did not load.`;
  else message.textContent = `Loading ${hostOf(page.url)}…`;
  const follow = document.getElementById('follow');
  follow?.remove();
  if (page?.blockedUrl) {
    const button = document.createElement('button');
    button.id = 'follow';
    button.type = 'button';
    button.textContent = 'Allow link';
    button.title = `This page tried to go to ${hostOf(page.blockedUrl)}. Click to allow it.`;
    button.addEventListener('click', () => void api.send({ type: 'panelFollow' }));
    byId('change').after(button);
  }
  if (appeared) {
    input.value = page?.url ?? '';
    input.removeAttribute('aria-invalid');
    input.focus();
    input.select();
  }
}

function change(on: boolean): void {
  changing = on;
  render();
}

for (const [id, command] of [
  ['back', { type: 'panelBack' }],
  ['home', { type: 'panelHome' }],
  ['reload', { type: 'panelReload' }],
  ['again', { type: 'panelReload' }],
  ['close', { type: 'panel', on: false }],
] satisfies [string, Command][]) {
  byId(id).addEventListener('click', () => void api.send(command));
}
byId('change').addEventListener('click', () => change(true));

function dismiss(): void {
  if (page) change(false);
  else void api.send({ type: 'panel', on: false });
}
cancel.addEventListener('click', dismiss);
form.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') dismiss();
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await api.send({ type: 'panelPage', input: input.value })) {
    change(false);
  } else {
    input.setAttribute('aria-invalid', 'true');
    input.select();
  }
});

api.onSnapshot((snapshot) => {
  page = snapshot.panel.page;
  render();
});
