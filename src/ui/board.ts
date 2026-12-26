// The layer that covers the streams while the user arranges them.
import type { Snapshot } from '../shared/ipc';
import type { Edge } from '../shared/resize';
import { hostOf } from '../shared/url';

const api = window.multiview;
const board = document.getElementById('board') as HTMLElement;
const boxes = new Map<string, HTMLElement>();
let latest: Snapshot | undefined;
let held: { id: string; x: number; y: number } | undefined;

function boxAt(x: number, y: number): string | undefined {
  const box = document.elementFromPoint(x, y)?.closest<HTMLElement>('.tile');
  return box?.dataset.id;
}

function markGoal(id: string | undefined): void {
  for (const [key, box] of boxes) box.classList.toggle('goal', key === id);
}

function letGo(): void {
  const box = held && boxes.get(held.id);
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
  });
  box.addEventListener('pointerup', (event) => {
    if (!held) return;
    const goal = boxAt(event.clientX, event.clientY);
    letGo();
    if (goal && goal !== id) void api.send({ type: 'swap', id, with: goal });
  });
  box.addEventListener('pointercancel', letGo);
  board.append(box);
  boxes.set(id, box);
  return box;
}

function render(snapshot: Snapshot): void {
  latest = snapshot;
  // The box under the pointer has to stay put until it is dropped.
  if (held && snapshot.tiles[held.id]) return;
  for (const [id, box] of boxes) {
    if (snapshot.tiles[id]) continue;
    box.remove();
    boxes.delete(id);
    if (held?.id === id) held = undefined;
  }
  for (const { id, url } of snapshot.state.streams) {
    const info = snapshot.tiles[id];
    if (!info) continue;
    const box = boxes.get(id) ?? createBox(id);
    box.style.left = `${info.rect.x - snapshot.stage.x}px`;
    box.style.top = `${info.rect.y - snapshot.stage.y}px`;
    box.style.width = `${info.rect.width}px`;
    box.style.height = `${info.rect.height}px`;
    const label = box.querySelector('span');
    if (label) label.textContent = info.title || hostOf(url);
  }
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (held) letGo();
  else void api.send({ type: 'arranging', on: false });
});
api.onSnapshot(render);
