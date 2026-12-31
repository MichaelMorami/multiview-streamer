// The buttons and the volume bar of a stream, for its corner, the strip above its whole page, and its menu.
import type { Command, Snapshot } from '../shared/ipc';
import { whyNoStar } from '../shared/practice';
import { heard, isSilenced, type Stream } from '../shared/state';
import {
  STREAM_BUTTONS,
  type StreamBar,
  type StreamButton,
  type StreamControlName,
} from '../shared/stream-bar';
import { hostOf, siteOf } from '../shared/url';
import { percent, scrolledUp } from '../shared/volume';
import { type Icon, iconButton, redraw, setIcon, setLabel } from './dom';
import { sortable } from './drag';

/** As wide as the menu is in stream-bar.css. */
const MENU_WIDTH = 226;

type Send = (command: Command) => void;

interface StreamControl {
  icon: Icon;
  /** In the menu, beside the icon. */
  name: string;
  /** On its button. */
  label: string;
  /** Stands out, as something that is on, or that the user turned off. */
  look?: 'on' | 'off';
  command: Command;
  /** Why it can do nothing now. It is grey then, and its tooltip says this. */
  off?: string | null;
}

export const STREAM_CONTROLS = STREAM_BUTTONS.filter((b) => b !== 'address');

export function streamControls(
  { state, tiles }: Snapshot,
  { id, url, muted, fill, blockAds }: Stream,
): Record<StreamControlName, StreamControl> {
  const { canGoBack = false, canGoForward = false } = tiles[id] ?? {};
  const site = siteOf(url) ?? '';
  const host = hostOf(url);
  const starred = state.favourites.includes(site);
  const plain = (icon: Icon, name: string) => ({ icon, name, label: name });
  return {
    back: {
      ...plain('back', 'Back'),
      command: { type: 'back', id },
      off: canGoBack ? null : 'There is no earlier page',
    },
    forward: {
      ...plain('forward', 'Forward'),
      command: { type: 'forward', id },
      off: canGoForward ? null : 'There is no later page',
    },
    reload: { ...plain('reload', 'Reload'), command: { type: 'reload', id } },
    sound: {
      ...plain(muted ? 'muted' : 'sound', muted ? 'Unmute' : 'Mute'),
      look: muted ? 'off' : undefined,
      command: { type: 'toggleMute', id },
    },
    star: {
      icon: 'star',
      name: 'Favourite',
      label: starred ? `Remove ${host} from favourites` : `Add ${host} to favourites`,
      look: starred ? 'on' : undefined,
      command: { type: 'toggleFavourite', url: site },
      off: whyNoStar(state, url),
    },
    whole: {
      ...plain(fill ? 'whole' : 'video', fill ? 'Show the whole page' : 'Show only the video'),
      command: { type: 'toggleFill', id },
    },
    ads: {
      icon: 'adverts',
      name: blockAds ? 'Adverts blocked' : 'Adverts allowed',
      label: blockAds
        ? 'Adverts blocked. Click to allow them'
        : 'Adverts allowed. Click to block them',
      look: blockAds ? 'on' : 'off',
      command: { type: 'toggleAds', id },
    },
  };
}

/** Shows what a control does now. Not `disabled`, which would also stop the clicks and drags that move a button. */
export function showControl(button: HTMLElement, { icon, label, look, off }: StreamControl): void {
  // Only when it differs, or a click could miss the sign that it began on.
  if (button.dataset.icon !== icon) setIcon(button, icon, label);
  button.dataset.icon = icon;
  setLabel(button, off ? `${label}\n${off}` : label);
  button.classList.toggle('on', look === 'on');
  button.classList.toggle('off', look === 'off');
  button.ariaDisabled = off ? 'true' : null;
}

/** Below a button, with their right edges in line. */
export function menuUnder(button: Element, id: string): Command {
  const { right, bottom } = button.getBoundingClientRect();
  return { type: 'streamMenu', id, x: right - MENU_WIDTH, y: bottom + 4 };
}

export class VolumeBar {
  readonly bar = document.createElement('input');
  readonly number = document.createElement('output');
  private id = '';
  private isHeld = false;

  constructor(send: Send, held?: (on: boolean) => void) {
    const { bar, number } = this;
    bar.type = 'range';
    bar.className = 'volume';
    bar.max = '100';
    bar.setAttribute('aria-label', 'Volume');
    number.className = 'percent';
    /** While the user drags the bar, the corner stays with this stream, wherever the pointer goes. */
    const hold = (on: boolean) => {
      if (this.isHeld === on) return;
      this.isHeld = on;
      held?.(on);
    };
    bar.addEventListener('pointerdown', () => hold(true));
    for (const end of ['pointerup', 'pointercancel', 'blur'] as const)
      window.addEventListener(end, () => hold(false));
    bar.addEventListener('input', () => {
      send({ type: 'volume', id: this.id, volume: bar.valueAsNumber / 100 });
    });
  }

  update({ state }: Snapshot, stream: Stream): void {
    const { bar, number } = this;
    this.id = stream.id;
    const silenced = isSilenced(state, stream);
    const level = heard(state, stream);
    bar.disabled = silenced;
    // The bar is already where the user drags it, and this answer to an earlier position would pull it back.
    if (!this.isHeld) bar.value = `${Math.round(level * 100)}`;
    bar.style.setProperty('--level', percent(level));
    number.textContent = percent(level);
    bar.setAttribute('aria-valuetext', percent(level));
    const scrolls = stream.fill ? '. Scrolling on the stream changes it too' : '';
    bar.title = silenced
      ? 'Volume: silent, because only the main stream is chosen under Sound'
      : `Volume: ${percent(level)}${scrolls}`;
  }
}

/** The wheel over the buttons changes the volume, as on the stream. */
export function scrollable(element: HTMLElement, id: () => string, send: Send): void {
  element.addEventListener('wheel', (event) => {
    const pixels = scrolledUp(event);
    if (pixels !== 0) send({ type: 'scroll', id: id(), pixels });
  });
}

/** The user's choice of buttons, in their order, and the button of the menu at the end. */
export class StreamButtons {
  private readonly volume: VolumeBar;
  /** The volume belongs to its button, also while that is dragged. */
  private readonly sound = document.createElement('div');
  private readonly more: HTMLElement;
  private readonly buttons = new Map<StreamButton, HTMLElement>();
  private controls: Record<StreamControlName, StreamControl> | undefined;
  private id = '';

  constructor(
    private readonly place: HTMLElement,
    private readonly send: Send,
    private readonly options: { held?(on: boolean): void; address?: HTMLElement } = {},
  ) {
    this.volume = new VolumeBar(send, options.held);
    this.more = iconButton('more', 'More for this stream', () =>
      send(menuUnder(this.more, this.id)),
    );
    this.more.classList.add('more');
    this.sound.className = 'sound';
    if (options.address) this.buttons.set('address', options.address);
    scrollable(place, () => this.id, send);
  }

  update(snapshot: Snapshot, stream: Stream, bar: StreamBar): void {
    this.id = stream.id;
    const controls = streamControls(snapshot, stream);
    this.controls = controls;
    const { buttons, volume, percent } = bar;
    const { place } = this;
    redraw(place, [buttons, volume > 0, percent], () => [
      ...buttons.map((b) => {
        const button = this.button(b);
        if (b !== 'sound') return button;
        const { bar, number } = this.volume;
        this.sound.replaceChildren(
          button,
          ...(volume > 0 ? [bar] : []),
          ...(percent ? [number] : []),
        );
        return this.sound;
      }),
      this.more,
    ]);
    place.style.setProperty('--volume', `${volume}px`);
    for (const b of buttons) if (b !== 'address') showControl(this.button(b), controls[b]);
    this.volume.update(snapshot, stream);
  }

  private button(id: StreamButton): HTMLElement {
    const old = this.buttons.get(id);
    if (old || id === 'address') return old as HTMLElement;
    const button = iconButton('more', '', () => {}, id === 'star' ? 'star' : '');
    const act = () => {
      const control = this.controls?.[id];
      if (control && !control.off) this.send(control.command);
    };
    const { send } = this;
    const item = id === 'sound' ? this.sound : button;
    sortable(button, id, { bar: 'streamButtons', act, send, item, held: this.options.held });
    this.buttons.set(id, button);
    return button;
  }
}
