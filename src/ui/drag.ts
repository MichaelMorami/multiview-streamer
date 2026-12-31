// Buttons that the user can drag to another place in their bar. The others make room meanwhile.
import type { Command } from '../shared/ipc';
import type { PinnedBar } from '../shared/state';

/** How far a button has to be dragged before it counts as more than a click. */
const DRAG_START = 5;
const SLIDE_MS = 140;

interface Options {
  bar: PinnedBar;
  /** What a click does. */
  act(): void;
  send(command: Command): void;
  /** What moves along with it, if it is a part of something larger. */
  item?: HTMLElement;
  /** The user has hold of it, or let it go. */
  held?(on: boolean): void;
}

/** One drag. The dragged button stays where it is in the document, or it would lose the pointer. */
class Drag {
  private readonly bar: HTMLElement;
  private readonly start: { x: number; y: number };
  /** As they were at the start, or a button that makes room would change where the next one goes. */
  private readonly places: { button: HTMLElement; rect: DOMRect }[];

  constructor(
    private readonly item: HTMLElement,
    private readonly from: PointerEvent,
  ) {
    this.bar = item.parentElement as HTMLElement;
    this.start = { x: item.offsetLeft, y: item.offsetTop };
    this.places = this.buttons.map((button) => ({ button, rect: button.getBoundingClientRect() }));
    item.classList.add('held');
  }

  private get buttons(): HTMLElement[] {
    return [...this.bar.querySelectorAll<HTMLElement>(':scope > [data-id]')];
  }

  move({ clientX, clientY }: PointerEvent): void {
    const { item, from, start } = this;
    this.arrange(this.orderAt(clientX, clientY));
    const x = clientX - from.clientX + start.x - item.offsetLeft;
    const y = clientY - from.clientY + start.y - item.offsetTop;
    item.style.translate = `${x}px ${y}px`;
  }

  /** The id of the one that it is before now, or null at the end. Undefined if it did not move. */
  drop(): string | null | undefined {
    const now = this.buttons;
    this.letGo();
    if (this.places.every(({ button }, i) => button === now[i])) return undefined;
    return now[now.indexOf(this.item) + 1]?.dataset.id ?? null;
  }

  cancel(): void {
    this.arrange(this.places.map(({ button }) => button));
    this.letGo();
  }

  private letGo(): void {
    const { item } = this;
    const { translate } = item.style;
    item.classList.remove('held');
    item.style.translate = '';
    slide(item, translate);
  }

  /** It goes before the first one whose middle is beyond the pointer, in a bar of one row or more. */
  private orderAt(x: number, y: number): HTMLElement[] {
    const { item, places } = this;
    const after = places.find(({ rect }) => {
      const sameRow = y < rect.bottom;
      return y < rect.top || (sameRow && x < rect.left + rect.width / 2);
    })?.button;
    const all = places.map(({ button }) => button);
    if (after === item) return all;
    const others = all.filter((button) => button !== item);
    return others.toSpliced(after ? others.indexOf(after) : others.length, 0, item);
  }

  private arrange(order: HTMLElement[]): void {
    const { item, buttons } = this;
    if (order.every((button, i) => button === buttons[i])) return;
    const others = order.filter((button) => button !== item);
    const old = others.map((button) => button.getBoundingClientRect());
    const at = order.indexOf(item);
    item.before(...order.slice(0, at));
    item.after(...order.slice(at + 1));
    others.forEach((button, i) => {
      for (const animation of button.getAnimations()) animation.cancel();
      const { left, top } = button.getBoundingClientRect();
      const before = old[i] as DOMRect;
      if (before.left !== left || before.top !== top)
        slide(button, `${before.left - left}px ${before.top - top}px`);
    });
  }
}

/** Lets it glide to its place from this far away. */
function slide(element: HTMLElement, translate: string): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(
    { translate: [translate, '0px 0px'] },
    { duration: SLIDE_MS, easing: 'ease-out' },
  );
}

/** A click does what the button is for, a drag moves it, and a right click takes it out of the bar. */
export function sortable(
  element: HTMLElement,
  id: string,
  { bar, act, send, held, item = element }: Options,
): void {
  let drag: Drag | undefined;
  let dragged = false;
  item.dataset.id = id;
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
    const move = (now: PointerEvent) => {
      const far = Math.hypot(now.clientX - event.clientX, now.clientY - event.clientY) > DRAG_START;
      if (!drag && !far) return;
      dragged = true;
      drag ??= new Drag(item, event);
      drag.move(now);
    };
    const end = ({ type }: PointerEvent) => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      held?.(false);
      if (type === 'pointerup') {
        const before = drag?.drop();
        if (before !== undefined) send({ type: 'moveButton', bar, button: id, before });
      } else drag?.cancel();
      drag = undefined;
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  });
}
