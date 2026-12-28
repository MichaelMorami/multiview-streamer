// The app's own page around the site in the stats panel.
import type { Command, PanelInfo } from '../shared/ipc';
import { panelOf } from '../shared/state';
import { hostOf } from '../shared/url';

const api = window.multiview;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

const handle = byId('handle');
const back = byId<HTMLButtonElement>('back');
const home = byId('home');
const name = byId('page-name');
const input = byId<HTMLInputElement>('page-input');
const follow = byId('follow');
const reload = byId<HTMLButtonElement>('reload');
const pin = byId('pin');
const message = byId('message');
const again = byId('again');
let panel: PanelInfo | undefined;
let homeUrl: string | null = null;
let editing = false;

const ICONS = {
  back: 'M10 3L5 8l5 5',
  home: 'M2.5 7.5L8 3l5.5 4.5M4 6.5V13h8V6.5',
  leave: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.5 8.5',
  reload: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8',
  pin: 'M5.5 2.5h5l-.7 4 2.2 2.5H4l2.2-2.5zM8 9v4.5',
};

function setIcon(element: HTMLElement, icon: keyof typeof ICONS, label: string): void {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[icon]);
  svg.append(path);
  element.replaceChildren(svg);
  setLabel(element, label);
}

function setLabel(element: HTMLElement, label: string): void {
  element.title = label;
  element.setAttribute('aria-label', label);
}

setIcon(back, 'back', 'Back');
setIcon(home, 'home', 'Back to the page of this panel');
setIcon(follow, 'leave', '');
setIcon(reload, 'reload', 'Reload');
setIcon(pin, 'pin', '');

function render(): void {
  if (!panel) return;
  const { page, pinned } = panel;
  const asking = editing || !page;
  name.hidden = asking;
  input.hidden = !asking;
  name.textContent = page ? page.title || hostOf(page.url) : '';
  back.disabled = !page?.canGoBack;
  home.hidden = !page || page.url === homeUrl;
  reload.disabled = !page;
  follow.hidden = !page?.blockedUrl;
  if (page?.blockedUrl) {
    setLabel(follow, `This page tried to go to ${hostOf(page.blockedUrl)}. Click to allow it.`);
  }
  pin.setAttribute('aria-pressed', String(pinned));
  setLabel(pin, pinned ? 'Hide when the pointer leaves' : 'Keep open beside the streams');
  again.hidden = page?.status !== 'failed';
  if (!page) {
    message.textContent = 'Paste the link of the page you want here, such as live scores.';
  } else if (page.status === 'failed') {
    message.textContent = `${hostOf(page.url)} did not load.`;
  } else if (page.status === 'dangerous') {
    message.textContent =
      'The app did not open this page. Its site is on a list of dangerous ones, used for scams or malware.';
  } else if (page.status === 'asking' && page.blockedUrl) {
    message.textContent = `${hostOf(page.url)} wants to send you to ${hostOf(page.blockedUrl)}, which is another site. The arrow above takes you there.`;
  } else {
    message.textContent = `Loading ${hostOf(page.url)}…`;
  }
}

function edit(on: boolean): void {
  editing = on;
  render();
  input.removeAttribute('aria-invalid');
  if (!on) return;
  input.value = panel?.page?.url ?? '';
  input.focus();
  input.select();
}

for (const [element, command] of [
  [back, { type: 'panelBack' }],
  [home, { type: 'panelHome' }],
  [reload, { type: 'panelReload' }],
  [again, { type: 'panelReload' }],
] satisfies [HTMLElement, Command][]) {
  element.addEventListener('click', () => void api.send(command));
}
follow.addEventListener('click', () => {
  const url = panel?.page?.blockedUrl;
  if (url) void api.send({ type: 'panelFollow', url });
});
pin.addEventListener('click', () => {
  if (panel) void api.send({ type: 'panelPin', on: !panel.pinned });
});

name.addEventListener('click', () => edit(true));
input.addEventListener('focus', () => void api.send({ type: 'panelHold', on: true }));
input.addEventListener('blur', () => {
  void api.send({ type: 'panelHold', on: false });
  edit(false);
});
input.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') input.blur();
});
byId('page-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await api.send({ type: 'panelPage', input: input.value })) {
    input.blur();
  } else {
    input.setAttribute('aria-invalid', 'true');
    input.select();
  }
});
// Opened with the keyboard, and with nothing to show yet.
window.addEventListener('focus', () => {
  if (panel && !panel.page) input.focus();
});

// The panel moves with the pointer, so only the place on the screen says how far it went.
let start: { x: number; width: number } | undefined;
const widthAt = (event: PointerEvent) =>
  start ? start.width + start.x - event.screenX : innerWidth;
handle.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  start = { x: event.screenX, width: innerWidth };
  handle.setPointerCapture(event.pointerId);
  handle.classList.add('held');
});
handle.addEventListener('pointermove', (event) => {
  if (start) void api.send({ type: 'panelWidth', width: widthAt(event), done: false });
});
function release(event: PointerEvent): void {
  if (!start) return;
  void api.send({ type: 'panelWidth', width: widthAt(event), done: true });
  start = undefined;
  handle.classList.remove('held');
}
handle.addEventListener('pointerup', release);
handle.addEventListener('pointercancel', release);

api.onSnapshot((snapshot) => {
  const first = !panel;
  panel = snapshot.panel;
  homeUrl = panelOf(snapshot.state, snapshot.screen).url;
  render();
  if (first && !panel.page && document.hasFocus()) input.focus();
});
