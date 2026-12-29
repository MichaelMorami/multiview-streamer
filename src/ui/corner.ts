// The buttons in the corner of the stream that the pointer is on.
import { byId, iconButton, showWanted } from './dom';

const api = window.multiview;
const corner = byId('corner');
let last = '';

api.onSnapshot((snapshot) => {
  const { state, corner: id } = snapshot;
  showWanted(snapshot);
  const stream = state.streams.find((s) => s.id === id);
  if (!stream) return;
  const { muted } = stream;
  // Built again only when something changed, or a click could miss its button.
  const key = `${stream.id} ${muted}`;
  if (key === last) return;
  last = key;
  const button = (type: 'toggleMute' | 'reload' | 'streamMenu') => () =>
    void api.send({ type, id: stream.id });
  corner.replaceChildren(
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
