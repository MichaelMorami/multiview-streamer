import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { BUTTONS } from '../../src/shared/bar';
import { CHANNELS } from '../../src/shared/channel';
import { columnHeightsAt, columnWidthAt, dividersOf, dropAction } from '../../src/shared/drop';
import type { Rect } from '../../src/shared/layout';
import { dragEdge, type Edge, toShares } from '../../src/shared/resize';
import {
  type Action,
  type AppState,
  arrangement,
  barOf,
  EMPTY_STATE,
  LAYOUTS,
  MAX_STREAMS,
  ownSizes,
  panelOf,
  parseState,
  placeStreams,
  reduce,
  SOUND_MODES,
  type SoundMode,
  soundFor,
  viewOf,
} from '../../src/shared/state';
import { STREAM_BUTTONS } from '../../src/shared/stream-bar';
import { expectTidy } from '../unit/tidy';

const NAMES = ['Left', 'Right', 'Left (2)'];
const share = fc.double({ min: -0.5, max: 1.5, noNaN: true });
const EDGES: Edge[] = ['left', 'right', 'top', 'bottom'];
const area: fc.Arbitrary<Rect> = fc.record({
  x: fc.constantFrom(0, 72, 340),
  y: fc.constantFrom(0, 30),
  width: fc.integer({ min: 300, max: 5_000 }),
  height: fc.integer({ min: 300, max: 3_000 }),
});

const web = fc.oneof(fc.webUrl(), fc.constantFrom('https://a.example/live', 'file:///x', '', 'x'));

/** What the user or the system does, with everything that any kind of step may need. */
const KINDS = [
  ...['add', 'add', 'add', 'remove', 'reopen', 'promote', 'swap', 'navigated', 'move'],
  ...['toggleFill', 'toggleMute', 'toggleAds', 'column', 'drag', 'drag', 'columnWidth'],
  ...['columnHeights', 'resize', 'resize', 'resetSizes', 'layout', 'sound', 'choose'],
  ...[
    'openScreens',
    'home',
    'toggleFavourite',
    'forgetSite',
    ...['visitPage', 'namePage', 'togglePage', 'forgetPage'],
    ...['pin', 'moveButton', 'goTo'],
    'bar',
    'panel',
    'trust',
    'distrustAll',
    'welcomed',
    'volume',
    'quiet',
  ],
];
const step = fc.record({
  kind: fc.constantFrom(...KINDS),
  stream: fc.nat(MAX_STREAMS),
  other: fc.nat(MAX_STREAMS),
  screen: fc.nat(3),
  x: share,
  y: share,
  flag: fc.boolean(),
  names: fc.uniqueArray(fc.constantFrom(...NAMES)),
  url: web,
});
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

function actionOf(step: Step, state: AppState, area: Rect, count: number): Action | null {
  const { kind, flag, names, url, x, y } = step;
  const id = state.streams[step.stream]?.id ?? 'gone';
  const other = state.streams[step.other]?.id ?? 'gone';
  // Only the windows of open screens can ask for something.
  const screen = step.screen % state.openScreens.length;
  const view = viewOf(state, screen);
  const [atX, atY] = [area.x + x * area.width, area.y + y * area.height];
  switch (kind) {
    case 'add':
      return { type: 'add', id: `n${count}`, url, screen };
    case 'reopen':
      return { type: 'reopen', id: `r${count}` };
    case 'swap':
      return { type: 'swap', id, with: other };
    case 'navigated':
      return { type: 'navigated', id, url };
    case 'move':
      return { type: 'move', id, screen: step.screen };
    case 'column':
      return { type: 'column', id, to: flag ? 'left' : null, screen: step.screen };
    case 'drag':
      return dropAction(state, screen, area, id, atX, atY);
    case 'columnWidth': {
      const width = columnWidthAt(view, area, id, atX);
      return width === null ? null : { type: 'columnWidth', id, width };
    }
    case 'columnHeights': {
      const heights = columnHeightsAt(view, area, id, atY);
      return heights && { type: 'columnHeights', heights };
    }
    case 'resize': {
      const { tiles, room, widths } = arrangement(view, area);
      if (tiles.size === 0) return null;
      const now = ownSizes(view) ?? toShares([...tiles.values()], room);
      const edge = EDGES[step.other % 4] as Edge;
      const sizes = dragEdge(now, step.stream % tiles.size, edge, x);
      return { type: 'resize', sizes, widths, screen };
    }
    case 'layout':
      return { type: 'layout', layout: flag ? 'focus' : 'grid', screen };
    case 'sound':
      return { type: 'sound', sound: SOUND_MODES[step.other % 3] as SoundMode };
    case 'choose':
      // The menu does not offer the screen that the app's window is on.
      return { type: 'choose', names: names.filter((name) => name !== state.home) };
    case 'openScreens':
      return { type: 'openScreens', others: names, share: flag };
    case 'home':
      return { type: 'home', name: names[0] ?? 'Laptop' };
    case 'toggleFavourite':
      return { type: 'toggleFavourite', url };
    case 'forgetSite':
      return { type: 'forgetSite', url };
    case 'goTo':
      return { type: 'goTo', id, url };
    case 'pin':
    case 'moveButton': {
      const bar = flag ? 'buttons' : 'streamButtons';
      const all: readonly string[] = flag ? BUTTONS : STREAM_BUTTONS;
      const button = all[step.other % all.length] ?? 'none';
      return kind === 'pin'
        ? { type: kind, bar, button, on: x > 0.5 }
        : { type: kind, bar, button, before: all[step.stream % all.length] ?? null };
    }
    case 'bar':
      return { type: 'bar', change: { width: x * 300, hiding: flag }, screen };
    case 'visitPage':
      return { type: 'visitPage', url };
    case 'forgetPage':
      return { type: 'forgetPage', url };
    case 'namePage':
      return { type: 'namePage', url, name: `n${count}` };
    case 'togglePage':
      return { type: 'togglePage', url, name: `n${count}` };
    case 'panel':
      return { type: 'panel', change: { width: x * 900, pinned: flag }, screen };
    case 'volume':
      return { type: 'volume', id, volume: x };
    case 'quiet':
      return { type: 'quiet', volume: x };
    case 'trust':
      return { type: 'trust', site: `${step.other}.example` };
    case 'resetSizes':
      return { type: 'resetSizes', screen };
    case 'distrustAll':
      return { type: 'distrustAll' };
    case 'welcomed':
      return { type: 'welcomed' };
    default:
      return { type: kind, id } as Action;
  }
}

/** As it is after it was written to the file and read again. */
const written = (state: AppState): AppState => JSON.parse(JSON.stringify(state));

/** What has to be true at any time, whatever happened before. */
function expectSound(state: AppState, stage: Rect): void {
  const { streams, mainId } = state;
  expect(streams.length).toBeLessThanOrEqual(MAX_STREAMS);
  expect(new Set(streams.map((s) => s.id)).size).toBe(streams.length);
  expect(streams.some((s) => s.id === mainId)).toBe(streams.length > 0);
  const main = streams.find((s) => s.id === mainId);
  if (streams.some((s) => !s.column)) expect(main?.column).toBeNull();
  // Every stream is on exactly one screen.
  const shown = state.openScreens.flatMap((_, i) => [
    ...placeStreams(viewOf(state, i), stage).keys(),
  ]);
  expect(shown.toSorted()).toEqual(streams.map((s) => s.id).toSorted());
  state.openScreens.forEach((_, i) => {
    const view = viewOf(state, i);
    expectTidy(view, stage);
    for (const { x, y, length } of dividersOf(view, stage)) {
      expect([x, y, length].every(Number.isFinite)).toBe(true);
    }
  });
  if (main && !main.muted)
    expect(soundFor(state, main)).toEqual({ muted: false, volume: main.volume });
}

it('stays sound whatever the user does, and is the same after a restart', async () => {
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 60, size: 'max' }), area, (steps, stage) => {
      // The app finds out where its window is before anything else.
      let state = reduce(EMPTY_STATE, { type: 'home', name: 'Laptop' });
      steps.forEach((next, count) => {
        const action = actionOf(next, state, stage, count);
        if (action) state = reduce(state, action);
        expectSound(state, stage);
      });
      const saved = parseState(written(state));
      const again = reduce(saved, { type: 'openScreens', others: state.openScreens.slice(1) });
      expect(written(again)).toEqual(written(state));
    }),
  );
});

/** Close to what is saved, with anything in the places where something else belongs. */
const wrong = fc.oneof({ weight: 1, arbitrary: fc.jsonValue() });
const mostly = <T>(right: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 4, arbitrary: right as fc.Arbitrary<unknown> }, wrong);
const column = fc.record(
  {
    id: mostly(fc.integer({ min: 1, max: 4 })),
    side: mostly(fc.constantFrom('left', 'right')),
    width: mostly(share),
    height: mostly(share),
  },
  { requiredKeys: [] },
);
const stream = fc.record(
  {
    id: mostly(fc.constantFrom('a', 'b', 'c', 'd', 'e')),
    url: mostly(web),
    fill: mostly(fc.boolean()),
    muted: mostly(fc.boolean()),
    volume: mostly(share),
    quiet: mostly(share),
    screen: mostly(fc.constantFrom('', ...NAMES)),
    column: mostly(column),
    index: mostly(fc.integer()),
    main: mostly(fc.boolean()),
  },
  { requiredKeys: [] },
);
const rect = fc.record(
  { x: mostly(share), y: mostly(share), width: mostly(share), height: mostly(share) },
  { requiredKeys: [] },
);
const layout = {
  layout: mostly(fc.constantFrom(...LAYOUTS)),
  sizes: mostly(
    fc.dictionary(
      fc.constantFrom('focus-2', 'grid-2', 'focus-3', 'x'),
      mostly(fc.array(mostly(rect), { maxLength: 3 })),
    ),
  ),
  panel: mostly(
    fc.record(
      { url: mostly(web), width: mostly(fc.double()), pinned: mostly(fc.boolean()) },
      { requiredKeys: [] },
    ),
  ),
  bar: mostly(
    fc.record(
      {
        side: mostly(fc.constantFrom('left', 'top')),
        width: mostly(fc.double()),
        hiding: mostly(fc.boolean()),
      },
      { requiredKeys: [] },
    ),
  ),
};
const someOf = (all: readonly string[]) => fc.array(mostly(fc.constantFrom(...all)));
const pinsOf = (all: readonly string[]) =>
  fc.record({ order: mostly(someOf(all)), shown: mostly(someOf(all)) }, { requiredKeys: [] });
const saved = fc.record(
  {
    ...layout,
    streams: mostly(fc.array(mostly(stream), { maxLength: 20 })),
    closed: mostly(fc.array(mostly(stream), { maxLength: 30 })),
    mainId: mostly(fc.constantFrom('a', 'b', 'x')),
    sound: mostly(fc.constantFrom(...SOUND_MODES)),
    quiet: mostly(share),
    favourites: mostly(fc.array(mostly(web))),
    recent: mostly(fc.array(mostly(web))),
    buttons: mostly(fc.oneof(someOf(BUTTONS), pinsOf(BUTTONS))),
    streamButtons: mostly(pinsOf(STREAM_BUTTONS)),
    trusted: mostly(fc.array(mostly(fc.string()))),
    previews: mostly(fc.boolean()),
    channel: mostly(fc.constantFrom(...CHANNELS)),
    ran: mostly(fc.constantFrom('0.7.0', '0.8.0-alpha.1')),
    home: mostly(fc.constantFrom(...NAMES)),
    chosen: mostly(fc.array(mostly(fc.constantFrom(...NAMES)))),
    screens: mostly(
      fc.dictionary(
        fc.oneof(fc.constantFrom(...NAMES), fc.string()),
        mostly(fc.record(layout, { requiredKeys: [] })),
      ),
    ),
  },
  { requiredKeys: [] },
);

it('reads a damaged file into something that works, and reads that again unchanged', async () => {
  await fc.assert(
    fc.property(fc.oneof(saved, fc.jsonValue()), area, (raw, stage) => {
      const state = parseState(raw);
      expect(written(parseState(written(state)))).toEqual(written(state));
      const open = reduce(state, { type: 'openScreens', others: NAMES });
      expectSound(open, stage);
      const reopened = reduce(open, { type: 'reopen', id: 'back' });
      expectSound(reopened, stage);
      for (const i of open.openScreens.keys()) {
        expect(barOf(open, i).width).toBeGreaterThan(0);
        expect(panelOf(open, i).width).not.toBeNaN();
      }
    }),
  );
});
