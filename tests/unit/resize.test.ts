import { describe, expect, it } from 'vitest';
import { focusLayout, gridLayout, type Rect } from '../../src/shared/layout';
import { areShares, dragEdge, type Edge, MIN_SHARE, toShares } from '../../src/shared/resize';
import { EMPTY_STATE, parseState, placeStreams, reduce } from '../../src/shared/state';

const stage: Rect = { x: 0, y: 40, width: 1440, height: 810 };
const focus = (count: number) => toShares(focusLayout(count, stage), stage);
const grid = (count: number) => toShares(gridLayout(count, stage), stage);
const right = (r?: Rect) => (r ? r.x + r.width : Number.NaN);

describe('dragging an edge', () => {
  it('gives the main stream room and takes it from everything beside it', () => {
    const [main, ...others] = dragEdge(focus(4), 0, 'right', 0.9);
    expect(right(main)).toBeCloseTo(0.9);
    for (const o of others) {
      expect(o.x).toBeCloseTo(0.9);
      expect(right(o)).toBeCloseTo(1, 2);
    }
  });

  it('does the same from the other side of the line', () => {
    expect(dragEdge(focus(4), 2, 'left', 0.6)).toEqual(dragEdge(focus(4), 0, 'right', 0.6));
  });

  it('leaves tiles that do not touch the line alone', () => {
    const before = grid(4);
    const after = dragEdge(before, 0, 'right', 0.7);
    expect(right(after[0])).toBeCloseTo(0.7);
    expect(after[1]?.x).toBeCloseTo(0.7);
    expect(after[2]).toEqual(before[2]);
    expect(after[3]).toEqual(before[3]);
  });

  it('grows into empty space, up to the side of the window', () => {
    const wide = toShares(gridLayout(2, { ...stage, height: 1000 }), { ...stage, height: 1000 });
    const top = dragEdge(wide, 0, 'left', -5);
    expect(top[0]?.x).toBe(0);
    expect(right(top[0])).toBeCloseTo(right(wide[0]));
  });

  it('never overlaps, leaves the window or gets too small, whatever is dragged where', () => {
    const edges: Edge[] = ['left', 'right', 'top', 'bottom'];
    let seed = 7;
    const random = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (const start of [focus, grid]) {
      for (let count = 2; count <= 9; count++) {
        let sizes = start(count);
        for (let i = 0; i < 300; i++) {
          const edge = edges[Math.floor(random() * 4)] as Edge;
          sizes = dragEdge(sizes, Math.floor(random() * count), edge, random() * 1.4 - 0.2);
          expect(areShares(sizes, count), `${count} tiles, step ${i}`).toBe(true);
          for (const r of sizes) {
            expect(Math.min(r.width, r.height)).toBeGreaterThan(MIN_SHARE - 0.01);
          }
        }
      }
    }
  });
});

describe('own sizes', () => {
  const three = ['a', 'b', 'c'].reduce(
    (s, id) => reduce(s, { type: 'add', id, url: `https://${id}.example/` }),
    EMPTY_STATE,
  );
  const sizes = dragEdge(focus(3), 0, 'right', 0.8);
  const resized = reduce(three, { type: 'resize', sizes });

  it('belong to a place, not to a stream, and to one layout and number of streams', () => {
    expect(placeStreams(resized, stage).get('a')?.width).toBe(1152);
    const swapped = reduce(resized, { type: 'promote', id: 'b' });
    expect(placeStreams(swapped, stage).get('b')?.width).toBe(1152);
    const equal = reduce(resized, { type: 'layout', layout: 'grid' });
    expect(placeStreams(equal, stage).get('a')?.width).toBe(720);
    const two = reduce(resized, { type: 'remove', id: 'c' });
    expect([...placeStreams(two, stage).values()]).toEqual(focusLayout(2, stage));
  });

  it('can be reset, are remembered, and are dropped when damaged', () => {
    expect(placeStreams(reduce(resized, { type: 'resetSizes' }), stage)).toEqual(
      placeStreams(three, stage),
    );
    expect(parseState(JSON.parse(JSON.stringify(resized)))).toEqual(resized);
    for (const bad of [null, [1, 2, 3], sizes.slice(1), sizes.map((r) => ({ ...r, x: 0 }))]) {
      expect(parseState({ ...resized, sizes: { 'focus-3': bad } }).sizes).toEqual({});
    }
  });
});
