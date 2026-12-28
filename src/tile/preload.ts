// Runs in an isolated world in every frame of a stream page. It finds the video that matters,
// makes it fill the tile, sets its volume, and reports when it freezes.
import { contextBridge, ipcRenderer, webFrame } from 'electron';
import type { TileConfig, TileHealth } from '../shared/ipc';
import { guardPasswords } from './password';

const TICK_MS = 1_000;
const MIN_AREA = 40_000;
/** A rival must be this much larger to take over from the video that is already enlarged. */
const TAKEOVER = 1.5;
/** A child frame's claim is dropped when it has not been repeated for this long. */
const CLAIM_MS = 5_000;
const CLAIM = 'multiview:has-video';
const PLAYING_REPORT_TICKS = 10;
const PICTURE_TICKS = 2;
/** How long a player may be without any video that is loading. Long enough to swap one for another. */
const GONE_MS = 1_500;
const ERROR_TEXT = /\berror\b|failed|went wrong|unavailable|not available|try again|reload/i;
const ERROR_LENGTH = 300;
/** A dark picture is given this share of the time that any other still picture gets. */
const DARK_SHARE = 1 / 3;
/** Of 255. A picture with nothing brighter than this is dark. */
const DARK = 24;
/** Pictures are compared at this size, where compression noise averages out. */
const SAMPLE = { width: 64, height: 36 };
/** Of 255. A colour that differs by more than this somewhere means that the picture moved. */
const SAMPLE_NOISE = 4;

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
  stallMs: 8_000,
  stillMs: 15_000,
};
let ready = false;
let target: Target | null = null;
let targetArea = 0;
let filled: Target | null = null;
let ticks = 0;

// A tile is a window of its own to its page. Otherwise a page finds itself in a corner of a much
// larger window, which some players take for open developer tools, and refuse to play.
contextBridge.executeInMainWorld({
  func: () => {
    for (const [outer, inner] of [
      ['outerWidth', 'innerWidth'],
      ['outerHeight', 'innerHeight'],
    ] as const) {
      Object.defineProperty(window, outer, { configurable: true, get: () => window[inner] });
    }
    // All of these reach outside the tile. A floating video lies over other apps, and pages use the
    // clipboard to plant a command that they then ask the user to paste somewhere.
    window.print = () => {};
    window.close = () => {};
    HTMLVideoElement.prototype.requestPictureInPicture = () =>
      Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
    Object.defineProperty(Document.prototype, 'pictureInPictureEnabled', { get: () => false });
    const run = Document.prototype.execCommand;
    Document.prototype.execCommand = function (command, ...rest) {
      return !/^(copy|cut)$/i.test(command) && run.call(this, command, ...rest);
    };
  },
});

guardPasswords();

const claims = new Map<MessageEventSource, number>();
const undo: (() => void)[] = [];
const volumes = new WeakMap<HTMLMediaElement, { chosen: number; applied: number }>();
const progress = { time: -1, at: 0, moved: false };
const picture = { pixels: null as Uint8ClampedArray | null, at: 0, dark: false, readable: true };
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

/** Whether a frame holds little more than an apology. Pages with more to read are left alone. */
function showsError(): boolean {
  if (innerWidth * innerHeight < MIN_AREA) return false;
  // biome-ignore lint/performance/useDomNodeTextContent: only what can be seen counts.
  const text = document.body?.innerText.trim() ?? '';
  return text.length < ERROR_LENGTH && ERROR_TEXT.test(text);
}

/** Notices a player that took its video away, or never got it going, usually to show an error. */
function checkPresence(): void {
  if (target) {
    presence.missingSince = 0;
    if (progress.moved || target instanceof HTMLIFrameElement) presence.seen = true;
    return;
  }
  const broken =
    presence.seen || find<HTMLVideoElement>('video').some((video) => video.error) || showsError();
  // While the whole page shows, the user may be logging in or choosing something else to watch.
  if (!broken || !config.fill) {
    presence.missingSince = 0;
    return;
  }
  presence.missingSince ||= Date.now();
  // After an advert, the next video may need time to load. A player that failed has none coming.
  const coming = find<Target>('video, iframe').some((element) =>
    element instanceof HTMLVideoElement
      ? !element.error && element.networkState === HTMLMediaElement.NETWORK_LOADING
      : area(element) >= MIN_AREA,
  );
  if (Date.now() - presence.missingSince > (coming ? config.stallMs : GONE_MS)) {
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
  // Every fourth value is the opacity.
  picture.dark = pixels.every((value, i) => i % 4 === 3 || value <= DARK);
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
    if (config.fill && picture.dark && stillFor > config.stillMs * DARK_SHARE) {
      picture.pixels = null;
      progress.moved = false;
      report('stalled');
    } else if (config.fill && stillFor > config.stillMs) {
      picture.pixels = null;
      report('still');
    } else if (ticks % PLAYING_REPORT_TICKS === 0 && stillFor < PLAYING_REPORT_TICKS * TICK_MS) {
      report('playing');
    }
    return;
  }
  if (!progress.moved) return;
  const liveEnded = video.ended && video.duration === Number.POSITIVE_INFINITY;
  // Someone who pauses a stream leaves it with video in store. A player that gave up has none.
  const waiting =
    !video.paused || (config.fill && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
  const frozen = waiting && !video.ended && now - progress.at > config.stallMs;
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
