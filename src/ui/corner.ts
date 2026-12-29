// The buttons in the corner of the stream that the pointer is on.
import { byId, iconButton, showWanted } from './dom';

const api = window.multiview;
const corner = byId('corner');
let last = '';

api.onSnapshot((snapshot) => {
  const { state, tiles, corner: id } = snapshot;
  showWanted(snapshot);
  const stream = state.streams.find((s) => s.id === id);
  if (!stream) return;
  const { muted } = stream;
  const { canGoBack = false, canGoForward = false } = tiles[stream.id] ?? {};
  // Built again only when something changed, or a click could miss its button.
  const key = `${stream.id} ${muted} ${canGoBack} ${canGoForward}`;
  if (key === last) return;
  last = key;
  const button = (type: 'back' | 'forward' | 'toggleMute' | 'reload' | 'streamMenu') => () =>
    void api.send({ type, id: stream.id });
  const back = iconButton(
    'back',
    canGoBack ? 'Back' : 'Back: there is no earlier page',
    button('back'),
  );
  const forward = iconButton(
    'forward',
    canGoForward ? 'Forward' : 'Forward: there is no later page',
    button('forward'),
  );
  back.disabled = !canGoBack;
  forward.disabled = !canGoForward;
  corner.replaceChildren(
    back,
    forward,
    iconButton(
      muted ? 'muted' : 'sound',
      muted ? 'Unmute' : 'Mute',
      button('toggleMute'),
      muted ? 'off' : '',
    ),
    iconButton('reload', 'Reload', button('reload')),
    iconButton('more', 'More for this stream', button('streamMenu')),
  );
});
