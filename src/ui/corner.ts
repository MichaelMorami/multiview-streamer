// The buttons and the volume bar in the corner of the stream that the pointer is on.
import { heard, isSilenced } from '../shared/state';
import { percent, scrolledUp } from '../shared/volume';
import { byId, iconButton, setIcon, setLabel, showWanted } from './dom';

const api = window.multiview;
const volume = byId<HTMLInputElement>('volume');
const number = byId('percent');
let id = '';
let last = '';
let held = false;

const button = (type: 'back' | 'forward' | 'toggleMute' | 'reload' | 'streamMenu') => () =>
  void api.send({ type, id });
const back = iconButton('back', 'Back', button('back'));
const forward = iconButton('forward', 'Forward', button('forward'));
const mute = iconButton('sound', 'Mute', button('toggleMute'));
volume.before(back, forward, mute);
number.after(
  iconButton('reload', 'Reload', button('reload')),
  iconButton('more', 'More for this stream', button('streamMenu')),
);

/** While the user drags the bar, the corner stays with this stream, wherever the pointer goes. */
function hold(on: boolean): void {
  if (held === on) return;
  held = on;
  void api.send({ type: 'cornerHold', on });
}

volume.addEventListener('pointerdown', () => hold(true));
for (const end of ['pointerup', 'pointercancel', 'blur'] as const)
  window.addEventListener(end, () => hold(false));
volume.addEventListener('input', () => {
  void api.send({ type: 'volume', id, volume: volume.valueAsNumber / 100 });
});
window.addEventListener('wheel', (event) => {
  const pixels = scrolledUp(event);
  if (pixels !== 0) void api.send({ type: 'scroll', id, pixels });
});

api.onSnapshot((snapshot) => {
  const { state, tiles, corner } = snapshot;
  showWanted(snapshot);
  const stream = state.streams.find((s) => s.id === corner);
  if (!stream) return;
  const { muted } = stream;
  const { canGoBack = false, canGoForward = false } = tiles[stream.id] ?? {};
  const silenced = isSilenced(state, stream);
  const level = heard(state, stream);
  const key = `${stream.id} ${muted} ${canGoBack} ${canGoForward} ${silenced} ${level}`;
  if (key === last) return;
  last = key;
  id = stream.id;
  back.disabled = !canGoBack;
  setLabel(back, canGoBack ? 'Back' : 'Back: there is no earlier page');
  forward.disabled = !canGoForward;
  setLabel(forward, canGoForward ? 'Forward' : 'Forward: there is no later page');
  // Only when it differs, or a click could miss the sign that it began on.
  const label = muted ? 'Unmute' : 'Mute';
  if (mute.title !== label) setIcon(mute, muted ? 'muted' : 'sound', label);
  mute.classList.toggle('off', muted);
  volume.disabled = silenced;
  // The bar is already where the user drags it, and this answer to an earlier position would pull it back.
  if (!held) volume.value = `${Math.round(level * 100)}`;
  volume.style.setProperty('--level', percent(level));
  number.textContent = percent(level);
  volume.setAttribute('aria-valuetext', percent(level));
  volume.title = silenced
    ? 'Volume: silent, because only the main stream is chosen under Sound'
    : `Volume: ${percent(level)}. Scrolling on the stream changes it too`;
});
