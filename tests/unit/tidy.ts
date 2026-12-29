import { expect } from 'vitest';
import type { Rect } from '../../src/shared/layout';
import { type AppState, placeStreams } from '../../src/shared/state';

/** Everything is inside the area, large enough to see, and nothing lies over anything else. */
export function expectApart(rects: readonly Rect[], area: Rect): void {
  // One comparison for each tile, because this runs very often.
  const wrong = rects.find(
    (r, i) =>
      !(r.width > 0 && r.height > 0) ||
      r.x < area.x ||
      r.y < area.y ||
      r.x + r.width > area.x + area.width ||
      r.y + r.height > area.y + area.height ||
      rects
        .slice(i + 1)
        .some(
          (o) =>
            r.x < o.x + o.width &&
            o.x < r.x + r.width &&
            r.y < o.y + o.height &&
            o.y < r.y + r.height,
        ),
  );
  expect(wrong, `in ${JSON.stringify({ area, rects })}`).toBeUndefined();
}

export function expectTidy(state: AppState, area: Rect): void {
  const rects = [...placeStreams(state, area).values()];
  expect(rects).toHaveLength(state.streams.length);
  expectApart(rects, area);
}
