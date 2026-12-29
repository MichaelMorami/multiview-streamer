import type { Rect } from './layout';

export type EdgeSide = 'top' | 'left' | 'right';

/**
 * How far a position is from an edge of an area, or -1 when it is not beside it. `beyond` is how much
 * further out still counts as being at the edge. In full screen on a Mac with a camera in its screen, a
 * window starts below that, and a pointer at the top of the screen is above the window.
 */
export function fromEdge(edge: EdgeSide, area: Rect, x: number, y: number, beyond = 0): number {
  const [right, down] = [x - area.x, y - area.y];
  const [along, length] = edge === 'top' ? [right, area.width] : [down, area.height];
  const depth = edge === 'top' ? area.height : area.width;
  const distance = { top: down, left: right, right: area.width - 1 - right }[edge];
  if (along < 0 || along >= length || distance < -beyond || distance >= depth) return -1;
  return Math.max(0, distance);
}
