// The layer that covers the streams while the user arranges them.
import type { Snapshot } from '../shared/ipc';
import type { Edge } from '../shared/resize';
import { ownSizes, screenOf, viewOf } from '../shared/state';
import { hostOf } from '../shared/url';

const api = window.multiview;
const board = document.getElementById('board') as HTMLElement;
const goalHint = document.getElementById('goal-hint') as HTMLElement;
const ownScreen = document.getElementById('own-screen') as HTMLElement;
const layoutButton = document.getElementById('board-layout') as HTMLElement;
const resetButton = document.getElementById('board-reset') as HTMLElement;
const boxes = new Map<string, HTMLElement>();
let latest: Snapshot | undefined;
let held: { id: string; x: number; y: number; away?: boolean } | undefined;

function boxAt(x: number, y: number): string | undefined {
  const box = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile');
  return box?.dataset.id;
}

/** Past the edge of the window, only the main process knows what is there. */
const isOutside = (event: PointerEvent) =>
  event.clientX < 0 ||
  event.clientY < 0 ||
  event.clientX >= innerWidth ||
  event.clientY >= innerHeight;

function markGoal(id: string | undefined): void {
  for (const [key, box] of boxes) box.classList.toggle('goal', key === id);
}

function letGo(): void {
  const box = held && boxes.get(held.id);
  if (held?.away) void api.send({ type: 'dragEnd' });
  held = undefined;
  if (box) {
    box.classList.remove('held');
    box.style.translate = '';
  }
  markGoal(undefined);
  if (latest) render(latest);
}

/** Edges and corners. A corner moves two edges at once. */
const GRIPS: Edge[][] = [
  ['left'],
  ['right'],
  ['top'],
  ['bottom'],
  ['left', 'top'],
  ['right', 'top'],
  ['left', 'bottom'],
  ['right', 'bottom'],
];

function createGrip(id: string, edges: Edge[]): HTMLElement {
  const grip = document.createElement('div');
  grip.className = `grip ${edges.join(' ')}`;
  let next: { x: number; y: number } | undefined;
  grip.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    if (event.button === 0) grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', (event) => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    // Resizing every stream is work, so do it once for each picture on the screen.
    if (!next) requestAnimationFrame(move);
    next = { x: event.clientX / innerWidth, y: event.clientY / innerHeight };
  });
  const move = () => {
    const to = next;
    next = undefined;
    if (!to) return;
    const sideways = (edge: Edge) => edge === 'left' || edge === 'right';
    const moves = edges.map((edge) => ({ edge, to: sideways(edge) ? to.x : to.y }));
    void api.send({ type: 'resize', id, edges: moves });
  };
  // The last movement must count even if no further picture is drawn.
  grip.addEventListener('pointerup', (event) => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    next = { x: event.clientX / innerWidth, y: event.clientY / innerHeight };
    move();
  });
  return grip;
}

function createBox(id: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'tile';
  box.dataset.id = id;
  box.append(document.createElement('span'), ...GRIPS.map((edges) => createGrip(id, edges)));
  box.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    held = { id, x: event.clientX, y: event.clientY };
    box.setPointerCapture(event.pointerId);
    box.classList.add('held');
  });
  box.addEventListener('pointermove', (event) => {
    if (!held) return;
    box.style.translate = `${event.clientX - held.x}px ${event.clientY - held.y}px`;
    markGoal(boxAt(event.clientX, event.clientY));
    if (isOutside(event)) {
      held.away = true;
      void api.send({ type: 'dragOver', id, x: event.clientX, y: event.clientY });
    } else if (held.away) {
      held.away = false;
      void api.send({ type: 'dragEnd' });
    }
  });
  box.addEventListener('pointerup', (event) => {
    if (!held) return;
    const goal = boxAt(event.clientX, event.clientY);
    letGo();
    if (isOutside(event)) void api.send({ type: 'drop', id, x: event.clientX, y: event.clientY });
    else if (goal && goal !== id) void api.send({ type: 'swap', id, with: goal });
  });
  box.addEventListener('pointercancel', letGo);
  board.append(box);
  boxes.set(id, box);
  return box;
}

function render(snapshot: Snapshot): void {
  latest = snapshot;
  const here = new Set(
    snapshot.state.streams
      .filter((s) => snapshot.tiles[s.id] && screenOf(snapshot.state, s) === snapshot.screen)
      .map((s) => s.id),
  );
  const view = viewOf(snapshot.state, snapshot.screen);
  ownScreen.hidden = snapshot.screen === 0;
  layoutButton.textContent = view.layout === 'focus' ? 'Layout: one large' : 'Layout: equal';
  resetButton.hidden = !ownSizes(view);
  // The box under the pointer has to stay put until it is dropped.
  if (held && here.has(held.id)) return;
  for (const [id, box] of boxes) {
    if (here.has(id)) continue;
    box.remove();
    boxes.delete(id);
    if (held?.id === id) held = undefined;
  }
  for (const { id, url } of snapshot.state.streams) {
    const info = snapshot.tiles[id];
    if (!info || !here.has(id)) continue;
    const box = boxes.get(id) ?? createBox(id);
    box.style.left = `${info.rect.x - snapshot.stage.x}px`;
    box.style.top = `${info.rect.y - snapshot.stage.y}px`;
    box.style.width = `${info.rect.width}px`;
    box.style.height = `${info.rect.height}px`;
    const label = box.querySelector('span');
    if (label) label.textContent = info.title || hostOf(url);
  }
  const goal = snapshot.goal?.screen === snapshot.screen ? snapshot.goal : undefined;
  markGoal(goal?.id ?? undefined);
  document.body.classList.toggle('goal', !!goal && !goal.id);
  goalHint.hidden = !goal;
  goalHint.textContent = goal?.id
    ? 'Drop here to trade places'
    : 'Drop here to add it to this screen, or on the middle of a stream to trade places';
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (held) letGo();
  else void api.send({ type: 'arranging', on: false });
});
layoutButton.addEventListener('click', () => {
  if (!latest) return;
  const { layout } = viewOf(latest.state, latest.screen);
  void api.send({ type: 'layout', layout: layout === 'focus' ? 'grid' : 'focus' });
});
resetButton.addEventListener('click', () => void api.send({ type: 'resetSizes' }));
api.onSnapshot(render);
