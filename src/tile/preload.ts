// Runs in an isolated world in every frame of a stream page. It finds the video that matters,
// makes it fill the tile, sets its volume, and reports when it freezes.
import { ipcRenderer, webFrame } from 'electron';
import type { TileConfig, TileHealth } from '../shared/ipc';

const TICK_MS = 1_000;
const MIN_AREA = 40_000;
/** A rival must be this much larger to take over from the video that is already enlarged. */
const TAKEOVER = 1.5;
/** A child frame's claim is dropped when it has not been repeated for this long. */
const CLAIM_MS = 5_000;
const CLAIM = 'multiview:has-video';
const PLAYING_REPORT_TICKS = 10;
const PICTURE_TICKS = 3;
/** Pictures are compared at this size, where compression noise averages out. */
const SAMPLE = { width: 32, height: 18 };
/** Of 255. A colour that differs by more than this somewhere means that the picture moved. */
const SAMPLE_NOISE = 10;

/**
 * Added as a user style, the only kind that a page cannot overrule. Hiding covers elements outside
 * the body and in the layer for pop-overs. Clipping covers closed shadow roots, whose content this
 * style cannot reach. Neither changes the size of anything, so scripts on the page notice nothing.
 */
const HIDE_CSS = `
  *:not([data-multiview-target]), *::before, *::after, *::backdrop {
    visibility: hidden !important;
  }
  *:not([data-multiview-target], [data-multiview-path]) { clip-path: inset(100%) !important; }
  html { overflow: hidden !important; }
  html, body { background: #000 !important; }`;

/** For a player inside an open shadow root, which the style above does not reach either. */
const SHADOW_HIDE_CSS = `
  *:not([data-multiview-target], [data-multiview-path]) {
    visibility: hidden !important; clip-path: inset(100%) !important;
  }`;

const TARGET_STYLE: Record<string, string> = {
  position: 'fixed',
  inset: '0',
  width: '100vw',
  height: '100vh',
  'min-width': '0',
  'min-height': '0',
  'max-width': 'none',
  'max-height': 'none',
  margin: '0',
  padding: '0',
  border: '0',
  'border-radius': '0',
  transform: 'none',
  translate: 'none',
  scale: 'none',
  opacity: '1',
  display: 'block',
  visibility: 'visible',
  background: '#000',
  'object-fit': 'contain',
  'z-index': '2147483647',
};
// Anything here would trap a fixed-position child inside the ancestor, clip it or fade it.
const ANCESTOR_STYLE: Record<string, string> = {
  transform: 'none',
  translate: 'none',
  scale: 'none',
  rotate: 'none',
  perspective: 'none',
  filter: 'none',
  'backdrop-filter': 'none',
  contain: 'none',
  'container-type': 'normal',
  'content-visibility': 'visible',
  'will-change': 'auto',
  'clip-path': 'none',
  mask: 'none',
  opacity: '1',
  animation: 'none',
  transition: 'none',
};

type Target = HTMLVideoElement | HTMLIFrameElement;

let config: TileConfig = {
  fill: false,
  audible: false,
  volume: 1,
  stallMs: 20_000,
  stillMs: 60_000,
};
let ready = false;
let target: Target | null = null;
let targetArea = 0;
let filled: Target | null = null;
let ticks = 0;

const claims = new Map<MessageEventSource, number>();
const undo: (() => void)[] = [];
const volumes = new WeakMap<HTMLMediaElement, { chosen: number; applied: number }>();
const progress = { time: -1, at: 0, moved: false };
const picture = { pixels: null as Uint8ClampedArray | null, at: 0, readable: true };
/** Whether this page has shown a video, and since when there has been none to show. */
const presence = { seen: false, missingSince: 0 };
let sampler: OffscreenCanvasRenderingContext2D | null = null;

/** All matching elements, including those inside open shadow roots. */
function find<T extends Element>(selector: string, root: ParentNode = document): T[] {
  const found = [...root.querySelectorAll<T>(selector)];
  for (const element of root.querySelectorAll('*')) {
    if (element.shadowRoot) found.push(...find<T>(selector, element.shadowRoot));
  }
  return found;
}

function area(element: Element): number {
  const { width, height } = element.getBoundingClientRect();
  return width * height;
}

function isUsable(element: Target): boolean {
  if (!element.isConnected) return false;
  if (element instanceof HTMLIFrameElement) {
    const source = element.contentWindow;
    return !!source && Date.now() - (claims.get(source) ?? 0) < CLAIM_MS;
  }
  return element.readyState >= 2 && (!element.paused || element.currentTime > 0);
}

function chooseTarget(): void {
  const current = target && isUsable(target) ? target : null;
  let best: Target | null = null;
  let bestArea = current ? targetArea * TAKEOVER : MIN_AREA;
  for (const element of find<Target>('video, iframe')) {
    if (element === current || !isUsable(element)) continue;
    const size = area(element);
    if (size >= bestArea) {
      best = element;
      bestArea = size;
    }
  }
  if (best) {
    unfill();
    target = best;
    targetArea = bestArea;
    progress.time = -1;
    progress.moved = false;
    picture.pixels = null;
    picture.readable = true;
    if (best instanceof HTMLVideoElement && config.audible) best.muted = false;
  } else if (!current) {
    target = null;
  }
}

function setStyle(element: HTMLElement, style: Record<string, string>): void {
  const old = Object.keys(style).map(
    (name) =>
      [
        name,
        element.style.getPropertyValue(name),
        element.style.getPropertyPriority(name),
      ] as const,
  );
  for (const [name, value] of Object.entries(style)) {
    element.style.setProperty(name, value, 'important');
  }
  undo.push(() => {
    for (const name of Object.keys(style)) element.style.removeProperty(name);
    for (const [name, value, priority] of old) {
      if (value) element.style.setProperty(name, value, priority);
    }
  });
}

function mark(element: Element, name: string): void {
  element.setAttribute(name, '');
  undo.push(() => element.removeAttribute(name));
}

function addSheet(root: ShadowRoot, css: string): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  undo.push(() => {
    root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
  });
}

function fill(element: Target): void {
  filled = element;
  setStyle(element, TARGET_STYLE);
  let node: Node | null = element;
  while (node && node !== document.documentElement) {
    if (node instanceof ShadowRoot) {
      addSheet(node, SHADOW_HIDE_CSS);
      node = node.host;
      continue;
    }
    if (node !== element && node instanceof HTMLElement) {
      setStyle(node, ANCESTOR_STYLE);
      mark(node, 'data-multiview-path');
    }
    node = node.parentNode;
  }
  const css = webFrame.insertCSS(HIDE_CSS, { cssOrigin: 'user' });
  mark(element, 'data-multiview-target');
  mark(document.documentElement, 'data-multiview-path');
  undo.push(() => {
    webFrame.removeInsertedCSS(css);
  });
}

function unfill(): void {
  for (const step of undo.splice(0).reverse()) step();
  filled = null;
}

function applyFill(): void {
  const wanted = config.fill && !document.fullscreenElement ? target : null;
  // Sites restyle or re-parent their players; when ours was undone, do it again.
  const intact =
    filled?.style.getPropertyValue('position') === 'fixed' &&
    filled.hasAttribute('data-multiview-target');
  if (filled && (filled !== wanted || !intact)) unfill();
  if (wanted && !filled) fill(wanted);
}

/** Scales the volume and remembers the level that the site or the user picked in the player. */
function applyVolume(media: HTMLMediaElement): void {
  const known = volumes.get(media);
  if (!known && config.volume === 1) return;
  const record = known ?? { chosen: media.volume, applied: media.volume };
  if (Math.abs(media.volume - record.applied) > 0.005) record.chosen = media.volume;
  record.applied = record.chosen * config.volume;
  if (Math.abs(media.volume - record.applied) > 0.005) media.volume = record.applied;
  volumes.set(media, record);
}

function report(health: TileHealth): void {
  ipcRenderer.send('tile:health', health);
}

/** Notices a player that took its video away, or never got it going, usually to show an error. */
function checkPresence(): void {
  if (target) {
    presence.missingSince = 0;
    if (progress.moved || target instanceof HTMLIFrameElement) presence.seen = true;
    return;
  }
  const broken = presence.seen || find<HTMLVideoElement>('video').some((video) => video.error);
  // While the whole page shows, the user may be logging in or choosing something else to watch.
  if (!broken || !config.fill) {
    presence.missingSince = 0;
    return;
  }
  presence.missingSince ||= Date.now();
  if (Date.now() - presence.missingSince > config.stallMs) {
    presence.missingSince = 0;
    report('stalled');
  }
}

/** Compares the picture with the last different one, which was seen at `picture.at`. */
function samplePicture(video: HTMLVideoElement): void {
  if (!picture.readable) return;
  const { width, height } = SAMPLE;
  sampler ??= new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!sampler) return;
  let pixels: Uint8ClampedArray;
  try {
    sampler.drawImage(video, 0, 0, width, height);
    pixels = sampler.getImageData(0, 0, width, height).data;
  } catch {
    // A video file straight from another site may be shown but not read.
    picture.readable = false;
    sampler = null;
    return;
  }
  const old = picture.pixels;
  if (old && !pixels.some((value, i) => Math.abs(value - (old[i] as number)) > SAMPLE_NOISE))
    return;
  picture.pixels = pixels;
  picture.at = Date.now();
}

function checkHealth(): void {
  checkPresence();
  if (!(target instanceof HTMLVideoElement)) return;
  const video = target;
  const now = Date.now();
  if (video.currentTime !== progress.time) {
    if (progress.time >= 0) progress.moved = true;
    progress.time = video.currentTime;
    progress.at = now;
    if (!progress.moved) return;
    if (ticks % PICTURE_TICKS === 0) samplePicture(video);
    const stillFor = picture.pixels && picture.readable ? now - picture.at : 0;
    if (config.fill && stillFor > config.stillMs) {
      picture.pixels = null;
      report('still');
    } else if (ticks % PLAYING_REPORT_TICKS === 0 && stillFor < PLAYING_REPORT_TICKS * TICK_MS) {
      report('playing');
    }
    return;
  }
  if (!progress.moved) return;
  const liveEnded = video.ended && video.duration === Number.POSITIVE_INFINITY;
  const frozen = !video.paused && !video.ended && now - progress.at > config.stallMs;
  if (video.error || liveEnded || frozen) {
    progress.moved = false;
    report('stalled');
  }
}

function tick(): void {
  if (!ready || !document.documentElement) return;
  ticks++;
  chooseTarget();
  applyFill();
  for (const media of find<HTMLMediaElement>('video, audio')) applyVolume(media);
  checkHealth();
  // Frames can be on different origins, so each tells its parent and the parent enlarges it.
  if (target && window.parent !== window) window.parent.postMessage(CLAIM, '*');
}

function apply(next: TileConfig): void {
  const newlyAudible = ready && next.audible && !config.audible;
  config = next;
  ready = true;
  if (newlyAudible) unmute();
  tick();
}

function unmute(): void {
  if (target instanceof HTMLVideoElement) target.muted = false;
}

window.addEventListener('message', (event) => {
  if (event.data !== CLAIM || !event.source || event.source === window) return;
  const isNew = !claims.has(event.source);
  claims.set(event.source, Date.now());
  if (isNew) tick();
});
// Turn a new player down as soon as it starts, not up to a second later.
document.addEventListener(
  'play',
  (event) => {
    if (ready && event.target instanceof HTMLMediaElement) applyVolume(event.target);
  },
  true,
);

ipcRenderer.on('tile:config', (_event, next: TileConfig) => apply(next));
ipcRenderer.on('tile:unmute', unmute);
void ipcRenderer.invoke('tile:hello').then((initial: TileConfig | null) => {
  if (initial && !ready) apply(initial);
});
setInterval(tick, TICK_MS);
