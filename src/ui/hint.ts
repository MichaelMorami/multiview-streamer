// The mark at the edge of a screen that shows where the stats panel or the toolbar is hidden.
import { byId, setLabel, showWanted } from './dom';

const show = byId('show');
const forToolbar = new URLSearchParams(location.search).get('for') === 'toolbar';
show.addEventListener(
  'click',
  () => void window.multiview.send({ type: forToolbar ? 'barShow' : 'panelShow' }),
);
window.multiview.onSnapshot((snapshot) => {
  const { panel, bar, platform, update } = snapshot;
  if (!forToolbar) showWanted(snapshot);
  const key = platform === 'darwin' ? 'Cmd' : 'Ctrl';
  show.className = forToolbar ? bar.side : '';
  show.classList.toggle('near', (forToolbar ? bar : panel).near);
  // The Update button is in the hidden toolbar.
  const waiting = forToolbar && update !== null;
  show.classList.toggle('waiting', waiting);
  const toolbar = waiting
    ? `Show the toolbar. Version ${update.version} is out`
    : 'Show the toolbar';
  setLabel(show, forToolbar ? toolbar : `Stats (${key}+I)`);
});
