// What dragging does in a window, so that the drag layer can show it before it happens.
import { isTiled, MAX_COLUMNS, MIN_COLUMN, type Side, stacksOf } from './columns';
import type { Rect } from './layout';
import { type Action, type AppState, placeStreams, reduce, viewOf } from './state';

/** Dropping a stream this close to the side of a screen makes it a column there. */
export const SIDE_ZONE = 72;
/** The upper and lower part of a stream in a column, where another one can be stacked. */
const STACK_ZONE = 0.35;
/** A stream in a column does not get lower than this. */
const MIN_HEIGHT = 80;

const inside = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

export function sideAt(area: Rect, x: number): Side | null {
  if (x < area.x + SIDE_ZONE) return 'left';
  return x >= area.x + area.width - SIDE_ZONE ? 'right' : null;
}

/** What letting go of a stream at this position on its own screen does. */
export function dropAction(
  state: AppState,
  screen: number,
  area: Rect,
  id: string,
  x: number,
  y: number,
): Action | null {
  const view = viewOf(state, screen);
  const held = view.streams.find((s) => s.id === id);
  if (!held) return null;
  const side = sideAt(area, x);
  if (side) {
    const there = stacksOf(view.streams).filter((s) => s.side === side);
    const outermost = side === 'left' ? there[0] : there.at(-1);
    const alone = outermost?.ids.length === 1 && outermost.ids[0] === id;
    return alone ? null : { type: 'column', id, to: side };
  }
  const [over, rect] = [...placeStreams(view, area)].find(([, r]) => inside(r, x, y)) ?? [];
  if (over === id) return null;
  if (over && rect && view.streams.some((s) => s.id === over && s.column)) {
    const depth = (y - rect.y) / rect.height;
    if (depth < STACK_ZONE) return { type: 'column', id, to: { over, below: false } };
    if (depth > 1 - STACK_ZONE) return { type: 'column', id, to: { over, below: true } };
    return { type: 'swap', id, with: over };
  }
  if (held.column) return { type: 'column', id, to: null };
  return over ? { type: 'swap', id, with: over } : null;
}

/** Where the stream would be after that, if anything changed. */
export function landing(
  state: AppState,
  screen: number,
  area: Rect,
  id: string,
  action: Action | null,
): Rect | undefined {
  const after = action ? reduce(state, action) : state;
  return after === state ? undefined : placeStreams(viewOf(after, screen), area).get(id);
}

/** The width that a column gets when its inner edge is dragged to `x`. */
export function columnWidthAt(view: AppState, area: Rect, id: string, x: number): number | null {
  const stack = stacksOf(view.streams).find((s) => s.ids.includes(id));
  const places = placeStreams(view, area);
  const own = places.get(id);
  if (!stack || !own || !Number.isFinite(x)) return null;
  const others = stacksOf(view.streams)
    .filter((s) => s.id !== stack.id)
    .reduce((sum, s) => sum + (places.get(s.ids[0] as string)?.width ?? 0), 0);
  const width = stack.side === 'left' ? x - own.x : own.x + own.width - x;
  const most = MAX_COLUMNS - others / area.width;
  return Math.max(MIN_COLUMN, Math.min(most, width / area.width));
}

/** The heights in a column when the lower edge of one of its streams is dragged to `y`. */
export function columnHeightsAt(
  view: AppState,
  area: Rect,
  id: string,
  y: number,
): Record<string, number> | null {
  const ids = stacksOf(view.streams).find((s) => s.ids.includes(id))?.ids ?? [];
  const below = ids[ids.indexOf(id) + 1];
  const places = placeStreams(view, area);
  const upper = places.get(id);
  const lower = below && places.get(below);
  if (!upper || !lower || !Number.isFinite(y)) return null;
  const both = upper.height + lower.height;
  const least = Math.min(MIN_HEIGHT, both / 2);
  const height = Math.max(least, Math.min(both - least, y - upper.y));
  return Object.fromEntries(
    ids.map((other) => {
      const now = places.get(other)?.height ?? 0;
      return [other, (other === id ? height : other === below ? both - height : now) / area.height];
    }),
  );
}

/** The lines between columns and the rest, and between the streams in a column. */
export interface Divider {
  kind: 'width' | 'height';
  /** The stream whose edge it is: the inner one of its column, or its own lower one. */
  id: string;
  x: number;
  y: number;
  length: number;
}

export function dividersOf(view: AppState, area: Rect): Divider[] {
  const places = placeStreams(view, area);
  const beside = view.streams.some(isTiled);
  return stacksOf(view.streams).flatMap(({ side, ids }) => {
    const rects = ids.map((id) => places.get(id) as Rect);
    const first = rects[0] as Rect;
    const x = side === 'left' ? first.x + first.width : first.x;
    const width: Divider = {
      kind: 'width',
      id: ids[0] as string,
      x,
      y: area.y,
      length: area.height,
    };
    const heights = rects.slice(1).map(
      (r, i): Divider => ({
        kind: 'height',
        id: ids[i] as string,
        x: r.x,
        y: r.y,
        length: r.width,
      }),
    );
    return beside ? [width, ...heights] : heights;
  });
}
