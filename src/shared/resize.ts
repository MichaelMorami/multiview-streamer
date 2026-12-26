import type { Rect } from './layout';

/** Sizes set by hand are shares of the stage, from 0 to 1, so that they survive a window resize. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** No tile gets smaller than this share of the stage in either direction. */
export const MIN_SHARE = 0.08;
/** Tiles were rounded to pixels, so edges that belong together can be this far apart. */
const NEAR = 0.004;

/** One direction of a rectangle: where it starts and ends, along the drag and across it. */
interface Span {
  start: number;
  end: number;
  from: number;
  to: number;
}

const spanOf = (r: Rect, sideways: boolean): Span =>
  sideways
    ? { start: r.x, end: r.x + r.width, from: r.y, to: r.y + r.height }
    : { start: r.y, end: r.y + r.height, from: r.x, to: r.x + r.width };

const rectOf = (s: Span, sideways: boolean): Rect =>
  sideways
    ? { x: s.start, y: s.from, width: s.end - s.start, height: s.to - s.from }
    : { x: s.from, y: s.start, width: s.to - s.from, height: s.end - s.start };

const near = (a: number, b: number) => Math.abs(a - b) <= NEAR;
const facing = (a: Span, b: Span) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > NEAR;

/**
 * Moves one edge of a tile. The tiles that touch the edge on its other side give or take the room,
 * together with everything else along the same line that touches those. Tiles never overlap, and an
 * edge next to empty space can move until it meets something.
 */
export function dragEdge(rects: readonly Rect[], index: number, edge: Edge, to: number): Rect[] {
  const sideways = edge === 'left' || edge === 'right';
  const spans = rects.map((r) => spanOf(r, sideways));
  const held = spans[index];
  if (!held || !Number.isFinite(to)) return [...rects];
  const atEnd = edge === 'right' || edge === 'bottom';
  const line = atEnd ? held.end : held.start;

  /** Tiles that end at the line, and tiles that start there. */
  const before = new Set<Span>(atEnd ? [held] : []);
  const after = new Set<Span>(atEnd ? [] : [held]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of spans) {
      if (!before.has(s) && near(s.end, line) && [...after].some((o) => facing(s, o))) {
        before.add(s);
        grew = true;
      }
      if (!after.has(s) && near(s.start, line) && [...before].some((o) => facing(s, o))) {
        after.add(s);
        grew = true;
      }
    }
  }

  let least = 0;
  let most = 1;
  for (const s of before) least = Math.max(least, s.start + MIN_SHARE);
  for (const s of after) most = Math.min(most, s.end - MIN_SHARE);
  for (const s of spans) {
    if (before.has(s) || after.has(s)) continue;
    if (s.start >= line - NEAR && [...before].some((o) => facing(s, o))) {
      most = Math.min(most, s.start);
    }
    if (s.end <= line + NEAR && [...after].some((o) => facing(s, o))) {
      least = Math.max(least, s.end);
    }
  }
  if (least > most) return [...rects];
  const moved = Math.min(most, Math.max(least, to));
  return spans.map((s) => {
    if (before.has(s)) return rectOf({ ...s, end: moved }, sideways);
    if (after.has(s)) return rectOf({ ...s, start: moved }, sideways);
    return rectOf(s, sideways);
  });
}

export function toShares(rects: readonly Rect[], stage: Rect): Rect[] {
  return rects.map((r) => ({
    x: (r.x - stage.x) / stage.width,
    y: (r.y - stage.y) / stage.height,
    width: r.width / stage.width,
    height: r.height / stage.height,
  }));
}

/** Whether saved shares can be used: inside the stage, large enough and apart from each other. */
export function areShares(value: unknown, count: number): value is Rect[] {
  if (!Array.isArray(value) || value.length !== count) return false;
  const rects = value as Rect[];
  return rects.every((r, i) => {
    if (typeof r !== 'object' || r === null) return false;
    if (![r.x, r.y, r.width, r.height].every(Number.isFinite)) return false;
    const inside =
      r.x >= -NEAR && r.y >= -NEAR && r.x + r.width <= 1 + NEAR && r.y + r.height <= 1 + NEAR;
    if (!inside || r.width < MIN_SHARE / 2 || r.height < MIN_SHARE / 2) return false;
    return rects.slice(i + 1).every((o) => {
      const [a, b] = [spanOf(r, true), spanOf(o, true)];
      return !facing(a, b) || a.end <= b.start + NEAR || b.end <= a.start + NEAR;
    });
  });
}
