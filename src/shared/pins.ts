// Which buttons a bar has, and in which order. A button that is out of the bar keeps its place for when it comes back.

export interface Pins<T extends string = string> {
  /** All buttons there are. */
  order: readonly T[];
  /** Those in the bar, in the same order. */
  shown: readonly T[];
}

const known = <T>(raw: unknown, all: readonly T[]): T[] =>
  [...new Set(Array.isArray(raw) ? raw : [])].filter((b): b is T => all.includes(b));

/** Buttons that the user's order does not know come after the one that they usually follow. */
function complete<T>(order: readonly T[], usual: readonly T[]): T[] {
  const all = [...order];
  usual.forEach((button, i) => {
    if (all.includes(button)) return;
    const before = usual[i - 1];
    all.splice(before === undefined ? 0 : all.indexOf(before) + 1, 0, button);
  });
  return all;
}

const inOrder = <T extends string>(order: readonly T[], shown: readonly T[]): Pins<T> => ({
  order,
  shown: order.filter((b) => shown.includes(b)),
});

export function pin<T extends string>(pins: Pins<T>, button: string, on: boolean): Pins<T> {
  const others = pins.shown.filter((b) => b !== button);
  return inOrder(pins.order, on ? [...others, button as T] : others);
}

/** Puts a button before another one, or at the end. */
export function moveButton<T extends string>(
  pins: Pins<T>,
  button: string,
  before: string | null,
): Pins<T> {
  const moved = pins.order.find((b) => b === button);
  if (moved === undefined || button === before) return pins;
  const others = pins.order.filter((b) => b !== button);
  const at = others.indexOf(before as T);
  return inOrder(others.toSpliced(at < 0 ? others.length : at, 0, moved), pins.shown);
}

/** Having none in the bar is a choice too. Older versions saved only the list of those in the bar. */
export function parsePins<T extends string>(raw: unknown, usual: Pins<T>): Pins<T> {
  if (typeof raw !== 'object' || raw === null) return usual;
  const { order, shown } = Array.isArray(raw)
    ? { order: raw, shown: raw }
    : (raw as Record<string, unknown>);
  return inOrder(
    complete(known(order, usual.order), usual.order),
    Array.isArray(shown) ? known(shown, usual.order) : usual.shown,
  );
}
