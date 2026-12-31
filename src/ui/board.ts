// The layer that covers the streams while the user arranges them.

import type { Side } from '../shared/columns';
import { type Divider, dividersOf, dropAction, landing } from '../shared/drop';
import type { Snapshot } from '../shared/ipc';
import type { Rect } from '../shared/layout';
import type { Edge } from '../shared/resize';
import { type Action, screenOf, viewOf } from '../shared/state';
import { withStrip } from '../shared/stream-bar';
import { hostOf } from '../shared/url';
import { byId, setPlace, showWanted } from './dom';

const api = window.multiview;
const board = byId('board');
const zones = [...document.querySelectorAll<HTMLElement>('.zone')];
const landingBox = byId('landing');
const goalHint = byId('goal-hint');
const boxes = new Map<string, HTMLElement>();
const dividers = new Map<string, HTMLElement>();
let latest: Snapshot | undefined;
let held: { id: string; x: number; y: number; moved?: boolean; away?: boolean } | undefined;

/** A click must not count as a drag, because a stream can lie where dropping it does something. */
const DRAG_START = 5;

const area = (): Rect => ({ x: 0, y: 0, width: innerWidth, height: innerHeight });

/** What letting go here would do in this window. */
function actionAt(event: PointerEvent): Action | null {
  if (!held?.moved || !latest || isOutside(event)) return null;
  const { state, screen } = latest;
  return dropAction(state, screen, area(), held.id, event.clientX, event.clientY);
}

function markZones(which: Side | 'both' | undefined): void {
  for (const zone of zones) {
    zone.hidden = which !== 'both' && !(which && zone.classList.contains(which));
  }
}

/** Marks the stream to trade places with, or else the place that the dragged one would take. */
function preview(action: Action | null): void {
  markGoal(action?.type === 'swap' ? action.with : undefined);
  const rect =
    latest && held && action?.type === 'column'
      ? landing(latest.state, latest.screen, area(), held.id, action)
      : undefined;
  landingBox.hidden = !rect;
  if (!rect || action?.type !== 'column') return;
  setPlace(landingBox, rect);
  const stacked = action.to && typeof action.to === 'object';
  landingBox.textContent = stacked ? 'Share this column' : action.to ? 'Full height' : '';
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
  preview(null);
  markZones(undefined);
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

/** Something that can be dragged, and reports where it is as shares of the window. */
function createHandle(className: string, send: (to: { x: number; y: number }) => void) {
  const grip = document.createElement('div');
  grip.className = className;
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
    if (to) send(to);
  };
  // The last movement must count even if no further picture is drawn.
  grip.addEventListener('pointerup', (event) => {
    if (!grip.hasPointerCapture(event.pointerId)) return;
    next = { x: event.clientX / innerWidth, y: event.clientY / innerHeight };
    move();
  });
  return grip;
}

function createGrip(id: string, edges: Edge[]): HTMLElement {
  return createHandle(`grip ${edges.join(' ')}`, (to) => {
    const sideways = (edge: Edge) => edge === 'left' || edge === 'right';
    const moves = edges.map((edge) => ({ edge, to: sideways(edge) ? to.x : to.y }));
    void api.send({ type: 'resize', id, edges: moves });
  });
}

function createDivider({ kind, id }: Divider): HTMLElement {
  const divider = createHandle(`divider ${kind}`, ({ x, y }) => {
    if (kind === 'width') void api.send({ type: 'columnWidth', id, to: x });
    else void api.send({ type: 'columnHeight', id, to: y });
  });
  divider.dataset.id = id;
  board.append(divider);
  return divider;
}

function renderDividers(wanted: Divider[]): void {
  const keys = new Set(wanted.map(({ kind, id }) => `${kind} ${id}`));
  for (const [key, divider] of dividers) {
    if (keys.has(key)) continue;
    divider.remove();
    dividers.delete(key);
  }
  for (const line of wanted) {
    const key = `${line.kind} ${line.id}`;
    const divider = dividers.get(key) ?? createDivider(line);
    dividers.set(key, divider);
    divider.style.left = `${line.x}px`;
    divider.style.top = `${line.y}px`;
    divider.style[line.kind === 'width' ? 'height' : 'width'] = `${line.length}px`;
  }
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
    // Now and then this event reaches another box than the held one. That one must stay where it is.
    const heldBox = boxes.get(held.id);
    if (heldBox)
      heldBox.style.translate = `${event.clientX - held.x}px ${event.clientY - held.y}px`;
    held.moved ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) > DRAG_START;
    markZones(held.moved && !isOutside(event) ? 'both' : undefined);
    preview(actionAt(event));
    if (isOutside(event)) {
      held.away = true;
      void api.send({ type: 'dragOver', id: held.id, x: event.clientX, y: event.clientY });
    } else if (held.away) {
      held.away = false;
      void api.send({ type: 'dragEnd' });
    }
  });
  box.addEventListener('pointerup', (event) => {
    if (!held) return;
    const action = actionAt(event);
    const { id } = held;
    letGo();
    if (isOutside(event)) void api.send({ type: 'drop', id, x: event.clientX, y: event.clientY });
    else if (action?.type === 'swap' || action?.type === 'column') void api.send(action);
  });
  // Without the capture, the end of the drag would go unnoticed and everything would stay stuck.
  box.addEventListener('lostpointercapture', () => {
    if (held?.id === id) letGo();
  });
  board.append(box);
  boxes.set(id, box);
  return box;
}

/** For the tour: a stream to drag, and the edge between the main one and the others. */
function showSubjects({ state, tiles }: Snapshot): void {
  const wanted = document.body.dataset.wanted ?? '';
  const others = state.streams.filter((s) => s.id !== state.mainId);
  const example = others[1] ?? others[0];
  const main = state.mainId ? tiles[state.mainId]?.rect : undefined;
  const beside = others.some((s) => main && (tiles[s.id]?.rect.x ?? 0) >= main.x + main.width);
  for (const [id, box] of boxes) {
    const isExample = wanted === 'tile' && id === example?.id;
    box.classList.toggle('subject', isExample);
    box.classList.toggle('subject-right', wanted === 'edge' && id === state.mainId && beside);
    box.classList.toggle('subject-bottom', wanted === 'edge' && id === state.mainId && !beside);
    const label = box.querySelector('span');
    if (isExample && label) label.textContent = 'Drag me onto another match';
  }
}

function render(snapshot: Snapshot): void {
  latest = snapshot;
  showWanted(snapshot);
  const here = new Set(
    snapshot.state.streams
      .filter((s) => snapshot.tiles[s.id] && screenOf(snapshot.state, s) === snapshot.screen)
      .map((s) => s.id),
  );
  // The box under the pointer has to stay put until it is dropped.
  if (held && here.has(held.id)) return;
  for (const [id, box] of boxes) {
    if (here.has(id)) continue;
    box.remove();
    boxes.delete(id);
    if (held?.id === id) held = undefined;
  }
  for (const { id, url, column, fill } of snapshot.state.streams) {
    const info = snapshot.tiles[id];
    if (!info || !here.has(id)) continue;
    const box = boxes.get(id) ?? createBox(id);
    box.classList.toggle('column', !!column);
    const { x, y } = snapshot.stage;
    const rect = fill ? info.rect : withStrip(info.rect);
    setPlace(box, { ...rect, x: rect.x - x, y: rect.y - y });
    const label = box.querySelector('span');
    if (label) label.textContent = info.title || hostOf(url);
  }
  if (snapshot.tour) showSubjects(snapshot);
  renderDividers(
    dividersOf(viewOf(snapshot.state, snapshot.screen), { ...snapshot.stage, x: 0, y: 0 }),
  );
  const goal = snapshot.goal?.screen === snapshot.screen ? snapshot.goal : undefined;
  markGoal(goal?.id ?? undefined);
  markZones(goal?.side ?? undefined);
  document.body.classList.toggle('goal', !!goal && !goal.id && !goal.side);
  goalHint.hidden = !goal;
  if (goal?.side) goalHint.textContent = 'Drop here to give it the full height of this screen';
  else if (goal?.id) goalHint.textContent = 'Drop here to trade places';
  else
    goalHint.textContent =
      'Drop here to add it to this screen, or on the middle of a stream to trade places';
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (held) letGo();
  else void api.send({ type: 'arranging', on: false });
});
api.onSnapshot(render);
