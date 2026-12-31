// The user's own sites, to pick one with a click or by typing a part of its name.
import { hueOf, letterOf } from '../shared/icon';
import type { Command, Snapshot } from '../shared/ipc';
import {
  findSites,
  meantBy,
  type OwnSites,
  ownSites,
  pickSites,
  type SiteLook,
  type SiteLooks,
} from '../shared/sites';
import { MAX_FAVOURITES } from '../shared/state';
import { hostOf } from '../shared/url';
import { icon, iconButton, redraw } from './dom';

export function span(className: string, text: string): HTMLElement {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

/** The site's own icon, or else its first letter in a colour of its own. */
export function siteSign(look: Pick<SiteLook, 'site' | 'icon'> | undefined): HTMLElement {
  if (look?.icon) {
    const image = document.createElement('img');
    image.className = 'site';
    image.alt = '';
    image.draggable = false;
    image.src = look.icon;
    return image;
  }
  const site = look?.site ?? '';
  const letter = letterOf(site);
  const sign = span('site letter', letter ?? '');
  // The name beside it says it better to a screen reader.
  sign.setAttribute('aria-hidden', 'true');
  if (letter) sign.style.backgroundColor = `hsl(${hueOf(site)} 42% 40%)`;
  else sign.append(icon('globe'));
  return sign;
}

export function button(className: string, act: () => void, ...content: (Node | string)[]) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.append(...content);
  element.addEventListener('click', act);
  return element;
}

export function row(name: string, content: (Node | string)[], act: () => void, mark: HTMLElement) {
  const element = document.createElement('div');
  element.className = 'row';
  const go = button('', act, ...content);
  go.title = name;
  element.append(go, mark);
  return { element, go };
}

/** A large icon with its name, and what else can be done with it in the corners. */
export function tile(
  look: SiteLook | undefined,
  name: string,
  label: string,
  open: () => void,
  marks: HTMLElement[],
): HTMLElement {
  const element = document.createElement('div');
  element.className = 'tile';
  const face = button('face', open, siteSign(look), span('title', name));
  face.title = label;
  const hue = look && !look.icon && letterOf(look.site) ? hueOf(look.site) : look?.hue;
  if (typeof hue === 'number') face.style.backgroundColor = `hsl(${hue} 32% 15%)`;
  element.append(face, ...marks);
  return element;
}

export const forgetButton = (name: string, forget: () => void) =>
  iconButton('close', `Take ${name} off this list`, forget, 'forget');

export function starButton(name: string, favourites: string[], url: string, flip: () => void) {
  const starred = favourites.includes(url);
  const label = starred ? `Remove ${name} from favourites` : `Add ${name} to favourites`;
  const star = iconButton('star', label, flip, starred ? 'star on' : 'star');
  star.disabled = !starred && favourites.length >= MAX_FAVOURITES;
  if (star.disabled) {
    star.title = `${label}\nThere are ${MAX_FAVOURITES} already, which is the most`;
  }
  return star;
}

interface PickerOptions {
  /** Where the user types a name or a link. The sites follow what is in it. */
  input: HTMLInputElement;
  send(command: Command): void;
  open(input: string): void;
  /** How many icons there is room for, if there are this many sites. */
  room(sites: number): { across: number; down: number };
  /** Its size may have changed. */
  drawn?(): void;
}

export class Picker {
  private sites: OwnSites = { favourites: [], visited: [] };
  private looks: SiteLooks = {};
  /** The whole list shows, instead of the icons. */
  private all = false;
  private kind: keyof OwnSites = 'favourites';

  constructor(
    private readonly place: HTMLElement,
    private readonly options: PickerOptions,
  ) {
    options.input.addEventListener('input', () => this.draw());
  }

  /** What Enter opens. */
  get meant(): string {
    return meantBy(this.everything, this.options.input.value);
  }

  /** How many sites there are to pick from. */
  get size(): number {
    return this.everything.length;
  }

  private get everything(): string[] {
    return [...this.sites.favourites, ...this.sites.visited];
  }

  setLooks(looks: SiteLooks): void {
    this.looks = looks;
    this.draw();
  }

  update({ state }: Snapshot): void {
    this.sites = ownSites(state.favourites, state.recent);
    this.draw();
  }

  /** Back to the icons, with nothing typed. */
  reset(): void {
    this.options.input.value = '';
    this.all = false;
    this.draw();
  }

  private draw(): void {
    const { sites, looks, all, kind } = this;
    const typed = this.options.input.value.trim();
    const total = this.everything.length;
    const { across, down } = this.options.room(total);
    redraw(this.place, [sites, looks, all, kind, typed, across, down], () => {
      if (total === 0) return [];
      if (typed) return this.found(typed);
      return all ? this.list() : this.icons(across, down);
    });
    this.options.drawn?.();
  }

  private icons(across: number, down: number): HTMLElement[] {
    const total = this.everything.length;
    const grid = document.createElement('div');
    grid.className = 'grid';
    grid.style.gridTemplateColumns = `repeat(${across}, minmax(0, 1fr))`;
    grid.append(...pickSites(this.sites, across, down).map((site) => this.tile(site)));
    if (total <= across * down) return [grid];
    return [grid, button('whole', () => this.show(true), `Show all ${total}`)];
  }

  private list(): HTMLElement[] {
    const tabs = document.createElement('div');
    tabs.className = 'kinds';
    const back = button('kind back', () => this.show(false), icon('back'), 'Back');
    back.title = 'Back to the icons';
    tabs.append(back);
    for (const [kind, name] of [
      ['favourites', 'Favourites'],
      ['visited', 'Visited last'],
    ] as const) {
      const go = () => {
        this.kind = kind;
        this.draw();
      };
      const tab = button('kind', go, `${name} (${this.sites[kind].length})`);
      tab.setAttribute('aria-pressed', String(kind === this.kind));
      tabs.append(tab);
    }
    return [tabs, this.rows(this.sites[this.kind])];
  }

  private found(typed: string): HTMLElement[] {
    const found = findSites(this.everything, typed);
    if (found.length === 0) return [];
    const rows = this.rows(found);
    rows.children[found.indexOf(this.meant)]?.classList.add('meant');
    return [rows];
  }

  private show(all: boolean): void {
    this.all = all;
    this.kind = this.sites.favourites.length > 0 ? 'favourites' : 'visited';
    this.draw();
  }

  private rows(sites: string[]): HTMLElement {
    const rows = document.createElement('div');
    rows.className = 'rows';
    rows.append(
      ...sites.map((site) => {
        const host = hostOf(site);
        const content = [siteSign(this.looks[site]), span('title', host)];
        const open = () => this.options.open(site);
        return row(`Open ${host} as a new stream`, content, open, this.star(site)).element;
      }),
    );
    return rows;
  }

  private tile(site: string): HTMLElement {
    const host = hostOf(site);
    const open = () => this.options.open(site);
    const forget = () => this.options.send({ type: 'forgetSite', url: site });
    return tile(this.looks[site], host, `Open ${host} as a new stream`, open, [
      forgetButton(host, forget),
      this.star(site),
    ]);
  }

  private star(site: string): HTMLButtonElement {
    const flip = () => this.options.send({ type: 'toggleFavourite', url: site });
    return starButton(hostOf(site), this.sites.favourites, site, flip);
  }
}
