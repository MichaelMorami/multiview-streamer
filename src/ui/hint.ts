// The mark at the edge of a screen that shows where the stats panel or the toolbar is hidden.
import { byId, setLabel, showWanted } from './dom';

const show = byId('show');
const forToolbar = new URLSearchParams(location.search).get('for') === 'toolbar';
show.addEventListener(
  'click',
  () => void window.multiview.send({ type: forToolbar ? 'barShow' : 'panelShow' }),
);
window.multiview.onSnapshot((snapshot) => {
  const { panel, bar, platform } = snapshot;
  if (!forToolbar) showWanted(snapshot);
  const key = platform === 'darwin' ? 'Cmd' : 'Ctrl';
  show.className = forToolbar ? bar.side : '';
  show.classList.toggle('near', (forToolbar ? bar : panel).near);
  setLabel(show, forToolbar ? 'Show the toolbar' : `Stats (${key}+I)`);
});
