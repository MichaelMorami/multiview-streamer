// Buttons that the user can drag to another place in their bar.
import type { Command } from '../shared/ipc';
import type { PinnedBar } from '../shared/state';

/** How far a button has to be dragged before it counts as more than a click. */
const DRAG_START = 5;

interface Options {
  bar: PinnedBar;
  /** What a click does. */
  act(): void;
  send(command: Command): void;
  /** The user has hold of it, or let it go. */
  held?(on: boolean): void;
}

/** The first one whose middle is beyond the pointer, in a bar of one row or more. */
function buttonAfter(bar: Element, x: number, y: number): HTMLElement | undefined {
  return [...bar.querySelectorAll<HTMLElement>('[data-id]')].find((other) => {
    const r = other.getBoundingClientRect();
    const sameRow = y >= r.top && y < r.bottom;
    return y < r.top || (sameRow && x < r.left + r.width / 2);
  });
}

/** A click does what the button is for, a drag moves it, and a right click takes it out of the bar. */
export function sortable(
  element: HTMLElement,
  id: string,
  { bar, act, send, held }: Options,
): void {
  let dragged = false;
  element.dataset.id = id;
  element.addEventListener('click', () => {
    if (!dragged) act();
  });
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    send({ type: 'pin', bar, button: id, on: false });
  });
  element.addEventListener('pointerdown', (event) => {
    dragged = false;
    if (event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    held?.(true);
    const move = ({ clientX, clientY }: PointerEvent) => {
      const [x, y] = [clientX - event.clientX, clientY - event.clientY];
      if (Math.hypot(x, y) > DRAG_START) dragged = true;
      if (!dragged) return;
      element.classList.add('held');
      element.style.translate = `${x}px ${y}px`;
    };
    const end = ({ type, clientX, clientY }: PointerEvent) => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.classList.remove('held');
      element.style.translate = '';
      held?.(false);
      if (!dragged || type !== 'pointerup' || !element.parentElement) return;
      const next = buttonAfter(element.parentElement, clientX, clientY);
      if (next !== element)
        send({ type: 'moveButton', bar, button: id, before: next?.dataset.id ?? null });
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  });
}
