// The menu of a stream, and the box to type another address for it. They cover the window while one is open.
import type { Command, Snapshot, StreamMenuInfo } from '../shared/ipc';
import type { Stream } from '../shared/state';
import type { StreamControlName } from '../shared/stream-bar';
import { hostOf } from '../shared/url';
import { byId, icon, iconButton, redraw, setLabel } from './dom';
import { button, Picker, row, siteSign, span } from './picker';
import { STREAM_CONTROLS, scrollable, showControl, streamControls, VolumeBar } from './stream-bar';

const api = window.multiview;
const send = (command: Command) => void api.send(command);
const close = () => send({ type: 'closeMenu' });

const menu = byId('menu');
const where = byId('where');
const controls = byId('controls');
const box = byId('address');
const input = byId<HTMLInputElement>('add-input');
const error = byId('add-error');
const volume = new VolumeBar(send);
const mute = iconButton('sound', 'Mute', () => send({ type: 'toggleMute', id }));
/** Around the window's edge. */
const MARGIN = 8;
const BOX_WIDTH = 360;

let open: StreamMenuInfo | null = null;
let id = '';
/** The box for an address is open, from the strip or from the menu. */
let typing = false;

const picker = new Picker(byId('sites'), {
  input,
  send,
  open: (typed) => void go(typed),
  opens: (host) => `Open ${host} in this place`,
  room: () => ({ across: 4, down: 2, small: { across: 4, down: 1 } }),
  drawn: place,
});

async function go(typed: string): Promise<void> {
  if (await api.send({ type: 'goTo', id, input: typed })) return close();
  input.setAttribute('aria-invalid', 'true');
  error.textContent = 'That is not a web link.';
  input.select();
  place();
}

function type(url: string): void {
  typing = true;
  input.removeAttribute('aria-invalid');
  error.textContent = '';
  menu.hidden = true;
  box.hidden = false;
  picker.reset(url);
  input.focus();
  input.select();
  place();
}

/** Where it was asked for, but always inside the window. */
function place(): void {
  if (!open) return;
  const list = typing ? box : menu;
  if (typing) {
    const width = Math.max(BOX_WIDTH, open.address ?? 0);
    list.style.width = `${Math.min(width, innerWidth - 2 * MARGIN)}px`;
  }
  const inside = (wanted: number, size: number, room: number) =>
    `${Math.max(MARGIN, Math.min(wanted, room - size - MARGIN))}px`;
  list.style.left = inside(open.x, list.offsetWidth, innerWidth);
  list.style.top = inside(open.y, list.offsetHeight, innerHeight);
}

function drawWhere(url: string, snapshot: Snapshot): HTMLElement[] {
  const host = hostOf(url);
  const go = button('go', () => type(url), siteSign(snapshot.tiles[id]), span('title', host));
  go.append(icon('edit'));
  go.title = `${host}\nClick to open another address in this place`;
  // The practice matches of the tour have to stay.
  go.disabled = snapshot.tour !== null;
  const line = document.createElement('div');
  line.className = 'row';
  line.append(go);
  return [line];
}

const flip = (button: StreamControlName, on: boolean) =>
  send({ type: 'pin', bar: 'streamButtons', button, on });
const pinLabel = (on: boolean) => (on ? 'Take out of the bar' : 'Put in the bar');
const pinButton = (name: StreamControlName, on: boolean) =>
  iconButton('pin', pinLabel(on), () => flip(name, !on), on ? 'on' : '');
let soundIn = true;
const soundPin = iconButton('pin', pinLabel(true), () => flip('sound', !soundIn), 'on');
/** Always the same one, because the user may be dragging its bar when something changes. */
const sound = document.createElement('div');
sound.className = 'row sound';
sound.dataset.id = 'sound';
sound.append(mute, volume.bar, volume.number, soundPin);

function drawControls(snapshot: Snapshot, stream: Stream): HTMLElement[] {
  const all = streamControls(snapshot, stream);
  const { shown } = snapshot.state.streamButtons;
  return STREAM_CONTROLS.map((name) => {
    if (name === 'sound') return sound;
    const control = all[name];
    const pin = pinButton(name, shown.includes(name));
    const act = () => {
      if (control.off) return;
      send(control.command);
      // The stream looks different then, and what the menu was opened from is gone.
      if (name === 'whole') close();
    };
    const { element, go } = row(control.label, [icon(control.icon), control.name], act, pin);
    if (control.off) {
      go.title = `${control.label}\n${control.off}`;
      go.ariaDisabled = 'true';
    }
    if (control.look) go.classList.add(name, control.look);
    element.dataset.id = name;
    return element;
  });
}

function render(snapshot: Snapshot): void {
  const { state, tiles, menu: wanted } = snapshot;
  const stream = state.streams.find((s) => s.id === wanted?.id);
  const isNew = JSON.stringify(wanted) !== JSON.stringify(open);
  open = wanted;
  if (!wanted || !stream) {
    menu.hidden = true;
    box.hidden = true;
    typing = false;
    return;
  }
  id = stream.id;
  picker.update(snapshot);
  if (isNew) {
    typing = false;
    box.hidden = true;
    menu.hidden = false;
    if (wanted.address !== null) type(stream.url);
  }
  const { icon, site } = tiles[id] ?? {};
  redraw(where, [stream.url, icon, site, snapshot.tour !== null], () =>
    drawWhere(stream.url, snapshot),
  );
  const { sound: muting, ...others } = streamControls(snapshot, stream);
  redraw(controls, [others, state.streamButtons.shown], () => drawControls(snapshot, stream));
  showControl(mute, muting);
  soundIn = state.streamButtons.shown.includes('sound');
  setLabel(soundPin, pinLabel(soundIn));
  soundPin.classList.toggle('on', soundIn);
  volume.update(snapshot, stream);
  place();
}

const remove = () => {
  send({ type: 'remove', id });
  close();
};
byId('close').append(
  row('Close this stream', [icon('close'), 'Close'], remove, span('', '')).element,
);
scrollable(menu, () => id, send);
byId('shade').addEventListener('pointerdown', close);
byId('shade').addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('resize', place);
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  // Back to the menu that it was opened from.
  if (typing && open?.address === null) {
    typing = false;
    box.hidden = true;
    menu.hidden = false;
    place();
  } else close();
});
byId<HTMLFormElement>('add-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void go(picker.meant);
});
api.onLooks((looks) => picker.setLooks(looks));
api.onSnapshot(render);
