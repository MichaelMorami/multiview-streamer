// Columns stand at the sides of a screen and take its full height. The other streams share the rest.
import { place, type Rect } from './layout';

export type Side = 'left' | 'right';

/** The place of a stream in a column. Streams with the same number are stacked in one column. */
export interface Column {
  id: number;
  side: Side;
  /** Set by hand, as a share of the stage, and the same for everything in the column. */
  width: number | null;
  height: number | null;
}

interface Placed {
  id: string;
  column: Column | null;
}

/** One column from top to bottom. */
export interface Stack {
  id: number;
  side: Side;
  width: number | null;
  ids: string[];
  heights: (number | null)[];
}

export const MIN_COLUMN = 0.12;
/** All columns together leave the rest of the stage to the other streams. */
export const MAX_COLUMNS = 0.7;
/** Up to this share of the stage, a column takes room that the other streams cannot use. */
const WIDEST = 0.4;

export const isTiled = (stream: Placed) => !stream.column;

/** The columns from left to right, which is the order of their first streams. */
export function stacksOf(streams: readonly Placed[]): Stack[] {
  const stacks = new Map<number, Stack>();
  for (const { id, column } of streams) {
    if (!column) continue;
    const { side, width } = column;
    const stack = stacks.get(column.id) ?? { id: column.id, side, width, ids: [], heights: [] };
    stack.ids.push(id);
    stack.heights.push(column.height);
    stacks.set(column.id, stack);
  }
  const all = [...stacks.values()];
  return [...all.filter((s) => s.side === 'left'), ...all.filter((s) => s.side === 'right')];
}

const total = (numbers: readonly number[]) => numbers.reduce((sum, n) => sum + n, 0);

/** The least width of each column in pixels. Stats pages need about as much as on a phone. */
export function leastWidths(stacks: readonly Stack[], stageWidth: number): number[] {
  const usual = Math.min(420, Math.max(300, stageWidth * 0.24));
  const widths = stacks.map((s) => (s.width === null ? usual : s.width * stageWidth));
  const scale = Math.min(1, (stageWidth * MAX_COLUMNS) / total(widths));
  return widths.map((w) => Math.round(w * scale));
}

/** Gives room that is to spare to the columns whose width was not set by hand. */
export function widen(
  stacks: readonly Stack[],
  widths: readonly number[],
  spare: number,
  stageWidth: number,
): number[] {
  let left = Math.max(0, spare);
  let waiting = stacks.filter((s) => s.width === null).length;
  return stacks.map((stack, i) => {
    const width = widths[i] as number;
    if (stack.width !== null) return width;
    const more = Math.max(0, Math.min(left / waiting--, stageWidth * WIDEST - width));
    left -= Math.floor(more);
    return width + Math.floor(more);
  });
}

/** A stream without a height of its own gets the average of the others. */
function heightShares(heights: readonly (number | null)[]): number[] {
  const own = heights.filter((h) => h !== null);
  const usual = own.length > 0 ? total(own) / own.length : 1;
  const all = heights.map((h) => h ?? usual);
  return all.map((h) => h / total(all));
}

/** Where the streams of the columns go. Together the columns are as wide as their widths say. */
export function placeStacks(
  stacks: readonly Stack[],
  widths: readonly number[],
  stage: Rect,
): Map<string, Rect> {
  const places = new Map<string, Rect>();
  const onTheRight = total(widths.filter((_, i) => stacks[i]?.side === 'right'));
  let left = stage.x;
  let right = stage.x + stage.width - onTheRight;
  stacks.forEach((stack, i) => {
    const width = widths[i] as number;
    const x = stack.side === 'left' ? left : right;
    if (stack.side === 'left') left += width;
    else right += width;
    let y = stage.y;
    heightShares(stack.heights).forEach((share, n) => {
      places.set(stack.ids[n] as string, place(x, y, width, share * stage.height));
      y += share * stage.height;
    });
  });
  return places;
}
