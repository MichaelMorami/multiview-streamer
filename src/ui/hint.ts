// The mark at the edge of a screen that shows where the stats panel is hidden.
const show = document.getElementById('show') as HTMLElement;
show.addEventListener('click', () => void window.multiview.send({ type: 'panelShow' }));
window.multiview.onSnapshot(({ panel, platform }) => {
  show.classList.toggle('near', panel.near);
  show.title = `Stats (${platform === 'darwin' ? 'Cmd' : 'Ctrl'}+I)`;
});
