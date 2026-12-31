// What the app's own pages share.
import type { Snapshot, UiApi } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import { MAX_STREAMS } from '../shared/state';
import { partOf } from '../shared/tour';

declare global {
  interface Window {
    multiview: UiApi;
  }
}

export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

/** A shortcut with Cmd or Ctrl, as the system writes it. `key` can start with "Shift+". */
export function keys(platform: string, key: string): string {
  if (platform !== 'darwin') return `Ctrl+${key}`;
  return key.startsWith('Shift+') ? `⇧⌘${key.slice(6)}` : `⌘${key}`;
}

/** Drawn again only when something in it changed, or it would lose what the pointer is on. */
export function redraw(list: HTMLElement, shown: unknown, draw: () => HTMLElement[]): void {
  const key = JSON.stringify(shown);
  if (list.dataset.shown === key) return;
  list.dataset.shown = key;
  list.replaceChildren(...draw());
}

/** Said when the app did not open what the user typed. */
export function whyNotAdded(snapshot: Snapshot | undefined): string {
  return (snapshot?.state.streams.length ?? 0) >= MAX_STREAMS
    ? `The window is full at ${MAX_STREAMS} streams.`
    : 'That is not a web link.';
}

/** Style sheets highlight what the tour is about by these words on the body. */
export function showWanted({ tour }: Snapshot): void {
  document.body.dataset.wanted = (tour && partOf(tour)?.wanted?.join(' ')) ?? '';
}

export function setPlace(element: HTMLElement, { x, y, width, height }: Rect): void {
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

/** Said in the place of a page that the app refused. */
export const DANGEROUS =
  'The app did not open this page. Its site is on a list of dangerous ones, used for scams or malware.';

const ICONS = {
  adverts: 'M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4zM3 13L13 3',
  arrange: 'M8 2v12M2 8h12M6 4l2-2 2 2M6 12l2 2 2-2M4 6L2 8l2 2M12 6l2 2-2 2',
  back: 'M10 3L5 8l5 5',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  edit: 'M3 13l.6-2.8L10.7 3.1l2.2 2.2-7.1 7.1z',
  focus: 'M2 3h12v10H2zM10.5 3v10M10.5 8H14',
  forward: 'M6 3l5 5-5 5',
  globe:
    'M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM2 8h12M8 1.8C4.6 5.5 4.6 10.5 8 14.2M8 1.8c3.4 3.7 3.4 8.7 0 12.4',
  grid: 'M2 3h12v10H2zM8 3v10M2 8h12',
  hide: 'M1.5 8S4 3.7 8 3.7 14.5 8 14.5 8 12 12.3 8 12.3 1.5 8 1.5 8zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM3 13.5l10-11',
  info: 'M8 1.8a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zM8 7.4v3.6M8 5h.01',
  leave: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.5 8.5',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  muted: 'M3 6h2.5L9 3v10L5.5 10H3zM11.5 6.5l3 3m0-3l-3 3',
  pin: 'M5.5 2.5h5l-.7 4 2.2 2.5H4l2.2-2.5zM8 9v4.5',
  pages: 'M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z',
  plus: 'M8 3v10M3 8h10',
  reload: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.8h-2.8',
  reloadAll:
    'M13.5 7A5.5 5.5 0 0 0 3.6 4.8M2.5 9a5.5 5.5 0 0 0 9.9 2.2M3 2.3v2.8h2.8M13 13.7v-2.8h-2.8',
  reopen: 'M6 3L2.5 6.5 6 10M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7',
  screens: 'M1.5 3h8.5v6.5H1.5zM4 12h3.5M12 6h2.5v6.5H9.5',
  show: 'M1.5 8S4 3.7 8 3.7 14.5 8 14.5 8 12 12.3 8 12.3 1.5 8 1.5 8zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
  sideTabs: 'M2 3h12v10H2zM6 3v10M3.5 5.5h1M3.5 8h1',
  sound: 'M3 6h2.5L9 3v10L5.5 10H3zM11.5 5.5a3.5 3.5 0 0 1 0 5',
  soundCustom: 'M2 6h2.5L8 3v10L4.5 10H2zM12.5 3v10M10.8 6h3.4',
  star: 'M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z',
  topTabs: 'M2 3h12v10H2zM2 6h12M4 4.5h1M7 4.5h1',
  video: 'M2 3h12v10H2zM6.8 5.8v4.4l3.6-2.2z',
  warning: 'M8 2.5L14.5 13.5h-13zM8 6.5v3.5M8 11.8h.01',
  whole: 'M2 3h12v10H2zM2 6h12M4.5 8.5h4M4.5 10.7h7',
};
export type Icon = keyof typeof ICONS;

export function icon(name: Icon): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.toggle('dots', name === 'more');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** What a button does, for the pointer that rests on it and for screen readers. */
export function setLabel(element: HTMLElement, label: string): void {
  element.title = label;
  element.setAttribute('aria-label', label);
}

export function setIcon(element: HTMLElement, name: Icon, label: string): void {
  element.replaceChildren(icon(name));
  setLabel(element, label);
}

export function iconButton(name: Icon, label: string, act: () => void, className = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = `icon ${className}`.trim();
  setIcon(element, name, label);
  element.addEventListener('click', act);
  return element;
}
