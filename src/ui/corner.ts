// The buttons and the volume bar in the corner of the stream that the pointer is on.
import type { Command } from '../shared/ipc';
import { CORNER_GAP, fitStreamBar } from '../shared/stream-bar';
import { byId, showWanted } from './dom';
import { StreamButtons } from './stream-bar';

const api = window.multiview;
const send = (command: Command) => void api.send(command);
/** Meanwhile they stay with this stream, wherever the pointer goes. */
const held = (on: boolean) => send({ type: 'cornerHold', on });
const buttons = new StreamButtons(byId('corner'), send, { held });

api.onSnapshot((snapshot) => {
  const { state, tiles, corner } = snapshot;
  showWanted(snapshot);
  const stream = state.streams.find((s) => s.id === corner);
  const info = corner && tiles[corner];
  if (!stream || !info) return;
  const room = info.rect.width - 2 * CORNER_GAP;
  buttons.update(snapshot, stream, fitStreamBar(state.streamButtons, room, 'corner'));
});
