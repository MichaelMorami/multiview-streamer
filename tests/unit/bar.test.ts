import { describe, expect, it } from 'vitest';
import {
  barRect,
  besideBar,
  DEFAULT_BAR,
  DEFAULT_BUTTONS,
  menuCover,
  NARROW,
  parseBar,
  parseButtons,
} from '../../src/shared/bar';
import { barOf, EMPTY_STATE, MAX_RECENT, parseState, reduce } from '../../src/shared/state';

const area = { x: 0, y: 0, width: 1440, height: 900 };

describe('the toolbar', () => {
  it('shares the window with the streams, without a gap or an overlap', () => {
    expect(barRect(area, DEFAULT_BAR)).toEqual({ ...area, height: 30 });
    expect(besideBar(area, DEFAULT_BAR)).toEqual({ ...area, y: 30, height: 870 });
    const side = { ...DEFAULT_BAR, side: 'left' as const };
    expect(barRect(area, side)).toEqual({ ...area, width: 196 });
    expect(besideBar(area, side)).toEqual({ ...area, x: 196, width: 1244 });
  });

  it('is either wide enough for names or only as wide as the numbers', () => {
    const width = (wanted: number) => parseBar({ width: wanted }).width;
    expect([-50, 129, 130, 200.4, 9_000].map(width)).toEqual([NARROW, NARROW, 130, 200, 340]);
  });

  it('drops what makes no sense in saved settings', () => {
    expect(parseBar({ side: 'bottom', width: 'wide', hiding: 1 })).toEqual(DEFAULT_BAR);
    expect(parseButtons(['sound', 'nonsense', 'sound', 4, 'layout'])).toEqual(['sound', 'layout']);
    expect(parseButtons([])).toEqual([]);
    expect(parseButtons('sound')).toEqual(DEFAULT_BUTTONS);
  });

  it('comes out below the menu bar of macOS in full screen', () => {
    const screen = { x: 0, y: 0, width: 1920, height: 1080 };
    expect(menuCover(screen, { ...screen, y: 34 }, 0)).toBe(34 + 32);
    // Without a word from the system, and on a screen below another one.
    expect(menuCover(screen, screen, 0)).toBe(30 + 32);
    expect(menuCover({ ...screen, y: 900 }, { ...screen, y: 930 }, 900)).toBe(62);
    // The window starts below the camera, where the menu bar is too.
    expect(menuCover(screen, { ...screen, y: 38 }, 38)).toBe(32);
  });

  it('is kept for each screen, and starts out like that of the app window', () => {
    let state = reduce(EMPTY_STATE, { type: 'openScreens', others: ['Second'] });
    state = reduce(state, { type: 'bar', change: { side: 'left' }, screen: 0 });
    expect(barOf(state, 1).side).toBe('left');
    state = reduce(state, { type: 'bar', change: { hiding: true }, screen: 1 });
    state = reduce(state, { type: 'bar', change: { side: 'top' }, screen: 0 });
    state = reduce(state, { type: 'buttons', buttons: ['sound'] });
    const saved = parseState(JSON.parse(JSON.stringify(state)));
    const again = reduce(saved, { type: 'openScreens', others: ['Second'] });
    expect(barOf(again, 0)).toEqual(DEFAULT_BAR);
    expect(barOf(again, 1)).toEqual({ ...DEFAULT_BAR, side: 'left', hiding: true });
    expect(again.buttons).toEqual(['sound']);
  });
});

it('remembers the sites that streams were added from, the latest first', () => {
  let state = EMPTY_STATE;
  const add = (url: string) => {
    state = reduce(state, { type: 'add', id: 'a', url });
    state = reduce(state, { type: 'remove', id: 'a' });
  };
  for (let i = 0; i < MAX_RECENT + 2; i++) add(`https://site${i}.example/match`);
  add('https://site5.example/other');
  expect(state.recent).toHaveLength(MAX_RECENT);
  expect(state.recent.slice(0, 3)).toEqual([
    'https://site5.example/',
    'https://site31.example/',
    'https://site30.example/',
  ]);
  expect(parseState(JSON.parse(JSON.stringify(state))).recent).toEqual(state.recent);
});
