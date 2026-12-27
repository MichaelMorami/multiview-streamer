import { describe, expect, it } from 'vitest';
import {
  columnHeightsAt,
  columnWidthAt,
  dividersOf,
  dropAction,
  landing,
} from '../../src/shared/drop';
import type { Rect } from '../../src/shared/layout';
import { toShares } from '../../src/shared/resize';
import {
  type Action,
  type AppState,
  arrangement,
  canReset,
  EMPTY_STATE,
  HOME,
  LAYOUTS,
  parseState,
  placeStreams,
  reduce,
  type Stream,
  viewOf,
} from '../../src/shared/state';

const stage: Rect = { x: 0, y: 40, width: 1440, height: 810 };
const STAGES = [stage, { x: 0, y: 0, width: 2560, height: 1400 }, { ...stage, width: 640 }];
const run = (s: AppState, ...actions: Action[]) => actions.reduce(reduce, s);
const withStreams = (...ids: string[]) =>
  run(
    EMPTY_STATE,
    ...ids.map((id): Action => ({ type: 'add', id, url: `https://${id}.example/` })),
  );
const get = (s: AppState, id: string) => s.streams.find((x) => x.id === id) as Stream;
const order = (s: AppState) => s.streams.map((x) => x.id).join('');
const at = (s: AppState, id: string, area = stage) => placeStreams(s, area).get(id) as Rect;
const toSide = (id: string, to: 'left' | 'right' | null): Action => ({ type: 'column', id, to });
const under = (id: string, over: string): Action => ({
  type: 'column',
  id,
  to: { over, below: true },
});

/** Everything is on the stage, large enough to see, and nothing lies over anything else. */
function expectTidy(state: AppState, area: Rect): void {
  const rects = [...placeStreams(state, area).values()];
  expect(rects).toHaveLength(state.streams.length);
  rects.forEach((r, i) => {
    expect(Math.min(r.width, r.height)).toBeGreaterThan(0);
    expect(r.x).toBeGreaterThanOrEqual(area.x);
    expect(r.y).toBeGreaterThanOrEqual(area.y);
    expect(r.x + r.width).toBeLessThanOrEqual(area.x + area.width);
    expect(r.y + r.height).toBeLessThanOrEqual(area.y + area.height);
    for (const o of rects.slice(i + 1)) {
      const apart =
        r.x + r.width <= o.x ||
        o.x + o.width <= r.x ||
        r.y + r.height <= o.y ||
        o.y + o.height <= r.y;
      expect(apart).toBe(true);
    }
  });
}

describe('columns', () => {
  const four = run(withStreams('a', 'b', 'c', 'd', 's'), toSide('s', 'right'));

  it('take the full height at their side and leave the rest to the others', () => {
    const right = at(four, 's');
    expect([right.y, right.height, right.x + right.width]).toEqual([40, 810, 1440]);
    const left = at(run(four, toSide('s', 'left')), 's');
    expect([left.x, left.height]).toEqual([0, 810]);
    for (const area of STAGES) {
      for (const layout of LAYOUTS) expectTidy(run(four, { type: 'layout', layout }), area);
    }
  });

  it('take room that the videos cannot use, without making them smaller', () => {
    const one = run(withStreams('a', 's'), toSide('s', 'right'));
    const wide = { ...stage, width: 2400 };
    expect(at(one, 's', wide).width).toBe(2400 * 0.4);
    expect(at(one, 'a', wide).height).toBe(810);
  });

  it('can be put back, and several fit on either side', () => {
    const back = run(four, toSide('s', null));
    expect(placeStreams(back, stage)).toEqual(
      placeStreams(withStreams('a', 'b', 'c', 'd', 's'), stage),
    );
    const three = run(four, toSide('d', 'right'), toSide('c', 'left'));
    expect(at(three, 'c').x).toBe(0);
    expect(at(three, 's').x + at(three, 's').width).toBe(at(three, 'd').x);
    expectTidy(three, stage);
  });

  it('share the whole stage when there is nothing else', () => {
    const s = run(withStreams('a', 'b'), toSide('a', 'left'), toSide('b', 'right'));
    expect([at(s, 'a').width, at(s, 'b').width]).toEqual([720, 720]);
    expect(dividersOf(s, stage)).toEqual([]);
  });

  it('stack several pages, in the order in which they were put', () => {
    const stacked = run(four, under('d', 's'));
    const [upper, lower] = [at(stacked, 's'), at(stacked, 'd')];
    expect([upper.x, upper.width]).toEqual([lower.x, lower.width]);
    expect([upper.height, lower.y]).toEqual([405, 445]);
    const turned = run(stacked, { type: 'column', id: 'd', to: { over: 's', below: false } });
    expect(at(turned, 'd').y).toBe(40);
    expect(run(turned, { type: 'column', id: 'd', to: { over: 's', below: false } })).toBe(turned);
    // Out of the stack, both are as high as the screen again.
    const apart = run(stacked, toSide('d', 'left'));
    expect([at(apart, 's').height, at(apart, 'd').height]).toEqual([810, 810]);
  });

  it('never hold the main stream while there are others', () => {
    const s = run(four, toSide('a', 'left'));
    expect(s.mainId).toBe('b');
    expect(run(s, { type: 'promote', id: 's' })).toBe(s);
    expect(run(withStreams('a'), toSide('a', 'left')).mainId).toBe('a');
    const next = run(withStreams('a'), toSide('a', 'left'), {
      type: 'add',
      id: 'b',
      url: 'https://b.example/',
    });
    expect(next.mainId).toBe('b');
    expect(run(four, { type: 'remove', id: 'a' }).mainId).toBe('b');
  });

  it('trade places with another stream, also with the main one', () => {
    const s = run(four, { type: 'swap', id: 'a', with: 's' });
    expect(order(s)).toBe('sbcda');
    expect(s.mainId).toBe('s');
    expect(at(s, 'a')).toEqual(at(four, 's'));
    expect(at(s, 's')).toEqual(at(four, 'a'));
  });

  it('come back when a removed one is reopened, next to its neighbour', () => {
    const wide = run(four, under('d', 's'), { type: 'columnWidth', id: 's', width: 0.4 });
    const gone = run(wide, { type: 'remove', id: 'd' }, toSide('c', 'left'));
    const back = run(gone, { type: 'reopen', id: 'D' });
    expect(get(back, 'D').column?.id).toBe(get(back, 's').column?.id);
    expect(get(back, 'c').column?.id).not.toBe(get(back, 's').column?.id);
    expect(at(back, 'D').width).toBe(at(back, 's').width);
  });

  it('go to another screen as a column of their own', () => {
    const two = run(four, under('d', 's'), { type: 'openScreens', others: ['TV'] });
    const s = run(two, { type: 'move', id: 'd', screen: 1 });
    expect(get(s, 'd').screen).toBe('TV');
    expect(get(s, 'd').column?.side).toBe('right');
    expect(get(s, 'd').column?.id).not.toBe(get(s, 's').column?.id);
    const plain = run(two, { type: 'column', id: 'd', to: null, screen: 1 });
    expect(get(plain, 'd')).toMatchObject({ screen: 'TV', column: null });
    expect(get(two, 's').screen).toBe(HOME);
  });

  it('are remembered, and read without trust', () => {
    const s = run(four, under('d', 's'), { type: 'columnWidth', id: 's', width: 0.3 });
    expect(parseState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    const odd = (column: unknown) =>
      parseState({ streams: [{ id: 'x', url: 'https://x.example/', column }] }).streams[0]?.column;
    expect(odd({ id: 0, side: 'left' })).toBeNull();
    expect(odd({ id: 1, side: 'top' })).toBeNull();
    expect(odd({ id: 1, side: 'left', width: -1, height: 'x' })).toEqual({
      id: 1,
      side: 'left',
      width: null,
      height: null,
    });
  });
});

describe('sizes of columns', () => {
  const s = run(withStreams('a', 'b', 'c', 'd', 's'), toSide('s', 'right'), under('d', 's'));

  it('follow the dragged edge, within limits', () => {
    const to = (x: number) => {
      const width = columnWidthAt(s, stage, 's', x) as number;
      return at(run(s, { type: 'columnWidth', id: 's', width }), 'd').width;
    };
    expect(to(940)).toBe(500);
    expect(to(1439)).toBe(Math.round(1440 * 0.12));
    expect(to(0)).toBe(1008);
  });

  it('change the heights in a stack', () => {
    const heights = columnHeightsAt(s, stage, 's', 240) as Record<string, number>;
    const after = run(s, { type: 'columnHeights', heights });
    expect([at(after, 's').height, at(after, 'd').height]).toEqual([200, 610]);
    expect(columnHeightsAt(s, stage, 'd', 240)).toBeNull();
    expect(canReset(s)).toBe(false);
    expect(canReset(after)).toBe(true);
    expect(run(after, { type: 'resetSizes' })).toEqual({ ...s, sizes: {} });
  });

  it('stay when the streams beside them are resized, which keep to their room', () => {
    const { tiles, room, widths } = arrangement(s, stage);
    const sizes = toShares([...tiles.values()], room);
    const after = run(s, { type: 'resize', sizes, widths });
    expect(placeStreams(after, stage)).toEqual(placeStreams(s, stage));
  });
});

describe('dropping', () => {
  const s = run(withStreams('a', 'b', 'c', 's'), toSide('s', 'right'));
  const drop = (id: string, x: number, y: number) => dropAction(s, 0, stage, id, x, y);
  const column = at(s, 's');

  it('makes a column at the side of the screen', () => {
    expect(drop('b', 10, 300)).toEqual(toSide('b', 'left'));
    expect(drop('b', 1430, 300)).toEqual(toSide('b', 'right'));
    expect(drop('s', 1430, 300)).toBeNull();
  });

  it('stacks on the ends of a stream in a column, and swaps in its middle', () => {
    const x = column.x + 20;
    expect(drop('b', x, 60)).toEqual({ type: 'column', id: 'b', to: { over: 's', below: false } });
    expect(drop('b', x, 840)).toEqual(under('b', 's'));
    expect(drop('b', x, 440)).toEqual({ type: 'swap', id: 'b', with: 's' });
  });

  it('puts a column back among the others, which otherwise swap', () => {
    const a = at(s, 'a');
    const [x, y] = [a.x + a.width / 2, a.y + a.height / 2];
    expect(drop('s', x, y)).toEqual(toSide('s', null));
    expect(drop('b', x, y)).toEqual({ type: 'swap', id: 'b', with: 'a' });
    expect(drop('a', x, y)).toBeNull();
  });

  it('keeps everything tidy whatever is done, and lands where it was shown', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    let state = withStreams('a', 'b', 'c');
    for (let step = 0; step < 2_000; step++) {
      const area = STAGES[Math.floor(step / 200) % STAGES.length] as Rect;
      const id = state.streams[random(state.streams.length || 1)]?.id ?? '';
      const [x, y] = [area.x + random(area.width), area.y + random(area.height)];
      const actions: (() => Action | null)[] = [
        () => dropAction(state, 0, area, id, x, y),
        () => {
          const width = columnWidthAt(viewOf(state, 0), area, id, x);
          return width === null ? null : { type: 'columnWidth', id, width };
        },
        () => {
          const heights = columnHeightsAt(viewOf(state, 0), area, id, y);
          return heights && { type: 'columnHeights', heights };
        },
        () => ({ type: 'add', id: `n${step}`, url: 'https://n.example/' }),
        () => (random(2) ? { type: 'remove', id } : { type: 'reopen', id: `r${step}` }),
        () => ({ type: 'promote', id }),
        () => (random(9) ? { type: 'layout', layout: 'grid' } : { type: 'resetSizes' }),
        () => ({ type: 'layout', layout: 'focus' }),
      ];
      const kind = Math.max(0, random(12) - 4);
      const action = actions[kind]?.() ?? null;
      const shown = kind === 0 && landing(state, 0, area, id, action);
      if (action) state = reduce(state, action);
      if (shown) expect(at(state, id, area)).toEqual(shown);
      expectTidy(state, area);
      const main = state.streams.find((s) => s.id === state.mainId);
      if (state.streams.some((s) => !s.column)) expect(main && !main.column).toBe(true);
    }
  });
});
