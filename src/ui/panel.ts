// The app's own page around the site in the stats panel, with the user's pages for it.
import type { Command, PanelInfo } from '../shared/ipc';
import type { StatsPage, StatsPages } from '../shared/panel';
import { findNamed, meantNamed, type SiteLooks } from '../shared/sites';
import { MAX_FAVOURITES } from '../shared/state';
import { hostOf } from '../shared/url';
import { byId, DANGEROUS, redraw, setIcon, setLabel } from './dom';
import { button, forgetButton, row, sections, siteSign, span, starButton, tile } from './picker';

const api = window.multiview;

const handle = byId('handle');
const pagesButton = byId('pages');
const back = byId<HTMLButtonElement>('back');
const quick = byId('quick');
const name = byId('page-name');
const follow = byId('follow');
const star = byId<HTMLButtonElement>('star');
const reload = byId<HTMLButtonElement>('reload');
const pin = byId('pin');
const start = byId('start');
const input = byId<HTMLInputElement>('page-input');
const error = byId('page-error');
const ownPages = byId('own-pages');
const site = byId('state');
const message = byId('message');
const again = byId('again');
/** Icons side by side. */
const ACROSS = 3;
/** Favourites in the bar, if it is wide enough beside everything else in it. */
const QUICK = { most: 5, width: 26, rest: 250 };
let panel: PanelInfo | undefined;
let pages: StatsPages = { favourites: [], visited: [] };
let looks: SiteLooks = {};
/** Everything shows, and not only the first ones. */
let all = false;

setIcon(back, 'back', 'Back');
setIcon(follow, 'leave', '');
setIcon(star, 'star', '');
setIcon(reload, 'reload', 'Reload');
setIcon(pin, 'pin', '');

const nameOf = (page: StatsPage) => page.name || hostOf(page.url);
const namesOf = (page: StatsPage) => [nameOf(page), hostOf(page.url)];

function send(command: Command): void {
  void api.send(command);
}

/** The favourites, then the visited pages that are not among them. */
function everyPage(): StatsPage[] {
  const { favourites, visited } = pages;
  return [...favourites, ...visited.filter((v) => !favourites.some((f) => f.url === v.url))];
}

/** What the user is looking for. The link of the open page, which is there to be changed, is not a search. */
function typed(): string {
  const text = input.value.trim();
  return text === panel?.page?.url ? '' : text;
}

async function open(link: string): Promise<void> {
  if (await api.send({ type: 'panelPage', input: link })) {
    leaveField();
    return;
  }
  input.setAttribute('aria-invalid', 'true');
  error.textContent = 'That is not a web link.';
  input.select();
}

function leaveField(): void {
  input.value = '';
  clearError();
  input.blur();
  drawPages();
}

function clearError(): void {
  input.removeAttribute('aria-invalid');
  error.textContent = '';
}

const hint = (page: StatsPage) => `Open ${nameOf(page)}\n${page.url}`;

function marks(page: StatsPage): HTMLElement[] {
  const { url } = page;
  const starred = pages.favourites.map((f) => f.url);
  return [
    forgetButton(nameOf(page), () => send({ type: 'forgetPage', url })),
    starButton(nameOf(page), starred, url, () => send({ type: 'togglePage', url })),
  ];
}

function rows(title: string, list: StatsPage[], meant?: StatsPage): HTMLElement[] {
  const rows = list.map((page) => {
    const content = [siteSign(looks[page.url]), span('title', nameOf(page))];
    const [forget, star] = marks(page) as [HTMLElement, HTMLElement];
    const { element } = row(hint(page), content, () => void open(page.url), star);
    star.before(forget);
    element.classList.toggle('meant', page === meant);
    return element;
  });
  return rows.length > 0 ? [span('kind-name', title), ...rows] : [];
}

function drawPages(): void {
  const text = typed();
  redraw(ownPages, [pages, looks, all, text], () => {
    const every = everyPage();
    if (text) {
      return rows('Found', findNamed(every, text, namesOf), meantNamed(every, text, namesOf));
    }
    const own = { favourites: pages.favourites, visited: every.slice(pages.favourites.length) };
    const down = all ? Number.POSITIVE_INFINITY : 3;
    const small = { across: ACROSS, down: all ? down : 2 };
    const { drawn, count } = sections(own, { across: ACROSS, down, small }, (page, plain) =>
      tile(
        looks[page.url],
        nameOf(page),
        hint(page),
        () => void open(page.url),
        marks(page),
        plain,
      ),
    );
    const flip = () => {
      all = !all;
      drawPages();
    };
    const more = all ? 'Show fewer' : `Show all ${every.length}`;
    return [
      ...drawn,
      ...(count < every.length || all ? [button('whole', flip, more)] : []),
      ...(every.length === 0
        ? [
            span(
              'kind-name',
              'Live scores, a score sheet, your bets: any page that you want beside the streams.',
            ),
          ]
        : []),
    ];
  });
}

function drawQuick(): void {
  const room = Math.floor((innerWidth - QUICK.rest) / QUICK.width) + 1;
  const shown = pages.favourites.slice(0, Math.min(QUICK.most, Math.max(1, room)));
  const here = panel?.start ? undefined : panel?.page?.url;
  redraw(quick, [shown, looks, here], () =>
    shown.map((page) => {
      const go = button('go', () => void open(page.url), siteSign(looks[page.url]));
      setLabel(go, nameOf(page));
      if (page.url === here) go.setAttribute('aria-current', 'page');
      return go;
    }),
  );
}

function render(): void {
  if (!panel) return;
  const { page, pinned } = panel;
  const wasStart = !start.hidden;
  start.hidden = !panel.start;
  site.hidden = panel.start;
  if (wasStart && !panel.start) all = false;
  setIcon(pagesButton, 'pages', page && panel.start ? 'Back to the page' : 'All your pages');
  pagesButton.setAttribute('aria-pressed', String(panel.start));
  name.textContent = page && !panel.start ? page.title || hostOf(page.url) : '';
  back.disabled = panel.start || !page?.canGoBack;
  reload.disabled = panel.start || !page;
  follow.hidden = panel.start || !page?.blockedUrl;
  if (page?.blockedUrl) {
    setLabel(follow, `This page tried to go to ${hostOf(page.blockedUrl)}. Click to allow it.`);
  }
  const starred = pages.favourites.some((f) => f.url === page?.url);
  const isFull = !starred && pages.favourites.length >= MAX_FAVOURITES;
  star.disabled = panel.start || !page || isFull;
  star.setAttribute('aria-pressed', String(starred && !panel.start));
  setLabel(star, starred ? 'Remove this page from favourites' : 'Add this page to favourites');
  if (isFull) star.title += `\nThere are ${MAX_FAVOURITES} already, which is the most`;
  pin.setAttribute('aria-pressed', String(pinned));
  setLabel(pin, pinned ? 'Hide when the pointer leaves' : 'Keep open beside the streams');
  drawPages();
  drawQuick();
  if (!page) return;
  again.hidden = page.status !== 'failed';
  if (page.status === 'failed') {
    message.textContent = `${hostOf(page.url)} did not load.`;
  } else if (page.status === 'dangerous') {
    message.textContent = DANGEROUS;
  } else if (page.status === 'asking' && page.blockedUrl) {
    message.textContent = `${hostOf(page.url)} wants to send you to ${hostOf(page.blockedUrl)}, which is another site. The arrow above takes you there.`;
  } else {
    message.textContent = `Loading ${hostOf(page.url)}…`;
  }
}

back.addEventListener('click', () => send({ type: 'panelBack' }));
for (const element of [reload, again]) {
  element.addEventListener('click', () => send({ type: 'panelReload' }));
}
pagesButton.addEventListener('click', () => {
  if (panel?.page) send({ type: 'panelStart', on: !panel.start });
});
star.addEventListener('click', () => {
  if (panel?.page) send({ type: 'togglePage', url: panel.page.url });
});
follow.addEventListener('click', () => {
  const url = panel?.page?.blockedUrl;
  if (url) send({ type: 'panelFollow', url });
});
pin.addEventListener('click', () => {
  if (panel) send({ type: 'panelPin', on: !panel.pinned });
});
name.addEventListener('click', async () => {
  const url = panel?.page?.url;
  if (!url || panel?.start) return;
  await api.send({ type: 'panelStart', on: true });
  // The field may not be there yet, and one that is hidden takes no focus.
  start.hidden = false;
  input.value = url;
  input.focus();
  input.select();
});

input.addEventListener('focus', () => send({ type: 'panelHold', on: true }));
input.addEventListener('blur', () => send({ type: 'panelHold', on: false }));
input.addEventListener('input', () => {
  clearError();
  drawPages();
});
input.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  leaveField();
  if (panel?.page) send({ type: 'panelStart', on: false });
});
byId('page-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void open(meantNamed(everyPage(), typed(), namesOf)?.url ?? input.value);
});
// Opened with the keyboard, and with nothing to show yet.
window.addEventListener('focus', () => {
  if (panel && !panel.page) input.focus();
});

// The panel moves with the pointer, so only the place on the screen says how far it went.
let held: { x: number; width: number } | undefined;
const widthAt = (event: PointerEvent) => (held ? held.width + held.x - event.screenX : innerWidth);
handle.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  held = { x: event.screenX, width: innerWidth };
  handle.setPointerCapture(event.pointerId);
  handle.classList.add('held');
});
handle.addEventListener('pointermove', (event) => {
  if (held) void api.send({ type: 'panelWidth', width: widthAt(event), done: false });
});
function release(event: PointerEvent): void {
  if (!held) return;
  void api.send({ type: 'panelWidth', width: widthAt(event), done: true });
  held = undefined;
  handle.classList.remove('held');
}
handle.addEventListener('pointerup', release);
handle.addEventListener('pointercancel', release);

api.onLooks((next) => {
  looks = next;
  drawPages();
  drawQuick();
});
api.onSnapshot((snapshot) => {
  const first = !panel;
  panel = snapshot.panel;
  pages = snapshot.state.pages;
  render();
  if (first && !panel.page && document.hasFocus()) input.focus();
});
