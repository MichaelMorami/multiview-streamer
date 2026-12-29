// The bubble of the tour. What the user does in the app moves it on, so it only shows where it is.
import type { Snapshot } from '../shared/ipc';
import { partOf, STEP_NAMES, type Tour } from '../shared/tour';
import { byId, keys } from './dom';

const api = window.multiview;
const welcome = byId('welcome');
const step = byId('step');
const own = byId('own');
const next = byId('next');
const input = byId<HTMLInputElement>('own-input');
const error = byId('own-error');
let phase: Tour['phase'] | undefined;

function render({ tour, platform }: Snapshot): void {
  if (!tour) return;
  document.body.classList.toggle('over', tour.phase !== 'steps');
  welcome.hidden = tour.phase !== 'welcome';
  step.hidden = tour.phase !== 'steps';
  own.hidden = tour.phase !== 'add';
  const part = partOf(tour);
  if (part && tour.phase === 'steps') {
    // The user's own first link is a step too.
    const text = `Step ${STEP_NAMES.indexOf(tour.step) + 1} of ${STEP_NAMES.length + 1}`;
    byId('progress').textContent = text;
    byId('title').textContent = part.title;
    byId('text').textContent = part.text.replace(/\{(.+?)\}/g, (_, key) => keys(platform, key));
    next.hidden = !part.next;
  }
  if (tour.phase === phase) return;
  phase = tour.phase;
  if (phase === 'welcome') byId('begin').focus();
  if (phase !== 'add') return;
  const help = platform === 'darwin' ? 'choose Help' : 'press Alt and choose Help';
  byId('own-text').textContent =
    `Copy the address of a page that plays video and paste it here. The plus sign or ${keys(platform, 'N')} adds more. To see this tour again, ${help}, then Take the Tour.`;
  input.focus();
}

const go = (to: 'next' | 'skip') => () => void api.send({ type: 'tour', to });
byId('begin').addEventListener('click', go('next'));
next.addEventListener('click', go('next'));
for (const id of ['skip-welcome', 'skip', 'later']) byId(id).addEventListener('click', go('skip'));
input.addEventListener('input', () => {
  error.textContent = '';
});
byId<HTMLFormElement>('own-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await api.send({ type: 'add', input: input.value })) return;
  error.textContent = 'That is not a web link, or the window is full.';
  input.select();
});
new ResizeObserver(() => {
  if (!step.hidden) void api.send({ type: 'tourSize', height: step.offsetHeight });
}).observe(step);
api.onSnapshot(render);
