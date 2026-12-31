import { describe, expect, it } from 'vitest';
import { panelRect } from '../../src/shared/panel';
import { retryDelay, stillWait } from '../../src/shared/retry';
import {
  type AppState,
  EMPTY_STATE,
  heard,
  isCustom,
  MAX_STREAMS,
  panelOf,
  parseState,
  placeStreams,
  QUIET_VOLUME,
  reduce,
  SOUND_MODES,
  type SoundMode,
  type Stream,
  screenOf,
  soundFor,
  viewOf,
} from '../../src/shared/state';

const url = (id: string) => `https://${id}.example/`;
const withStreams = (...ids: string[]) =>
  ids.reduce((s, id) => reduce(s, { type: 'add', id, url: url(id) }), EMPTY_STATE);
const order = (s: AppState) => s.streams.map((x) => x.id).join('');
const get = (s: AppState, id: string) => s.streams.find((x) => x.id === id) as Stream;

describe('streams', () => {
  it('makes the first stream the main one', () => {
    expect(withStreams('a', 'b').mainId).toBe('a');
  });

  it('refuses bad links and more than the maximum', () => {
    expect(reduce(EMPTY_STATE, { type: 'add', id: 'x', url: 'file:///x' })).toBe(EMPTY_STATE);
    const full = withStreams(...Array.from({ length: MAX_STREAMS + 3 }, (_, i) => `s${i}`));
    expect(full.streams).toHaveLength(MAX_STREAMS);
  });

  it('picks a new main stream when the main one is removed', () => {
    const s = reduce(withStreams('a', 'b', 'c'), { type: 'remove', id: 'a' });
    expect(s.mainId).toBe('b');
    expect(reduce(withStreams('a'), { type: 'remove', id: 'a' }).mainId).toBeNull();
  });
});

describe('stats panel', () => {
  const area = { x: 0, y: 40, width: 1440, height: 800 };

  it('is kept for each screen, and a new one starts with the page of the first', () => {
    const two = reduce(EMPTY_STATE, { type: 'openScreens', others: ['Second'] });
    const change = { url: url('scores'), width: 500 };
    const first = reduce(two, { type: 'panel', change, screen: 0 });
    expect(panelOf(first, 1)).toEqual({ url: url('scores'), width: 420, pinned: false });
    const both = reduce(first, { type: 'panel', change: { pinned: true }, screen: 1 });
    expect(panelOf(both, 0)).toEqual({ url: url('scores'), width: 500, pinned: false });
    const saved = parseState(JSON.parse(JSON.stringify(both)));
    const again = reduce(saved, { type: 'openScreens', others: ['Second'] });
    expect([panelOf(again, 0), panelOf(again, 1)]).toEqual([panelOf(both, 0), panelOf(both, 1)]);
  });

  it('drops what is malformed', () => {
    const panel = { url: 'file:///x', width: 'wide', pinned: 1 };
    expect(panelOf(parseState({ panel }), 0)).toEqual(panelOf(EMPTY_STATE, 0));
  });

  it('lies at the right side and leaves room for the streams', () => {
    expect(panelRect(area, 420)).toEqual({ x: 1020, y: 40, width: 420, height: 800 });
    expect(panelRect(area, 10).width).toBe(280);
    expect(panelRect(area, 5000).width).toBe(1008);
    expect(panelRect({ ...area, width: 200 }, 420)).toEqual({ ...area, width: 200 });
  });
});

describe('reopening', () => {
  const remove = (s: AppState, id: string) => reduce(s, { type: 'remove', id });
  const reopen = (s: AppState, id: string) => reduce(s, { type: 'reopen', id });

  it('brings streams back one by one, the last removed first, where they were', () => {
    const start = reduce(withStreams('a', 'b', 'c', 'd'), { type: 'toggleMute', id: 'b' });
    const back = reopen(reopen(remove(remove(start, 'b'), 'd'), 'D'), 'B');
    expect(order(back)).toBe('aBcD');
    expect(get(back, 'B')).toEqual({ ...get(start, 'b'), id: 'B' });
    expect(reopen(back, 'x')).toBe(back);
  });

  it('gives the main stream its role back', () => {
    const s = reopen(remove(withStreams('a', 'b', 'c'), 'a'), 'A');
    expect(order(s)).toBe('Abc');
    expect(s.mainId).toBe('A');
  });

  it('works after everything was removed, and after a restart', () => {
    const none = remove(remove(withStreams('a', 'b'), 'a'), 'b');
    const saved = parseState(JSON.parse(JSON.stringify(none)));
    expect(saved).toEqual(none);
    expect(order(reopen(reopen(saved, 'B'), 'A'))).toBe('AB');
    const damaged = [null, { url: 'file:///x', index: 0 }, { url: url('a'), index: -1 }];
    expect(parseState({ closed: damaged }).closed).toEqual([]);
  });
});

describe('favourites', () => {
  it('keeps the front page of a site, once, and drops it again', () => {
    const toggle = (s: AppState, link: string) => reduce(s, { type: 'toggleFavourite', url: link });
    const one = toggle(EMPTY_STATE, 'https://a.example/match/7?token=secret');
    expect(one.favourites).toEqual(['https://a.example/']);
    expect(toggle(one, 'https://b.example/').favourites).toHaveLength(2);
    expect(toggle(one, 'https://a.example/other').favourites).toEqual([]);
    expect(toggle(one, 'file:///etc')).toBe(one);
  });

  it('reads saved ones without trusting them', () => {
    const kept = { ...EMPTY_STATE, favourites: [url('a')], recent: [url('b'), url('a')] };
    expect(reduce(kept, { type: 'forgetSite', url: 'https://a.example/x' })).toEqual({
      ...EMPTY_STATE,
      recent: ['https://b.example/'],
    });
    const favourites = ['https://a.example/x', 'https://a.example/', 5, 'javascript:1', null];
    expect(parseState({ favourites }).favourites).toEqual(['https://a.example/']);
  });
});

describe('swapping two streams', () => {
  const swap = (s: AppState, id: string, other: string) =>
    reduce(s, { type: 'swap', id, with: other });

  it('trades two small ones and keeps the main one', () => {
    const s = swap(withStreams('a', 'b', 'c', 'd'), 'b', 'd');
    expect(order(s)).toBe('adcb');
    expect(s.mainId).toBe('a');
  });

  it('makes a stream the main one when it moves to the large place, from either side', () => {
    for (const [from, to] of [
      ['a', 'c'],
      ['c', 'a'],
    ] as const) {
      const s = swap(withStreams('a', 'b', 'c'), from, to);
      expect(order(s)).toBe('cba');
      expect(s.mainId).toBe('c');
    }
  });

  it('leaves the main stream as it is in the equal layout, where all places are alike', () => {
    const grid = reduce(withStreams('a', 'b', 'c'), { type: 'layout', layout: 'grid' });
    const s = swap(grid, 'a', 'c');
    expect(order(s)).toBe('cba');
    expect(s.mainId).toBe('a');
  });

  it('ignores a stream that is gone, and one dropped on itself', () => {
    const s = withStreams('a', 'b');
    expect(swap(s, 'a', 'x')).toBe(s);
    expect(swap(s, 'b', 'b')).toBe(s);
  });
});

describe('changing the main stream', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };

  it('swaps two tiles and leaves the others where they were', () => {
    const before = withStreams('a', 'b', 'c', 'd');
    const after = reduce(before, { type: 'promote', id: 'd' });
    expect(order(after)).toBe('dbca');
    const [x, y] = [placeStreams(before, area), placeStreams(after, area)];
    expect(y.get('d')).toEqual(x.get('a'));
    expect(y.get('a')).toEqual(x.get('d'));
    expect(y.get('b')).toEqual(x.get('b'));
    expect(y.get('c')).toEqual(x.get('c'));
  });

  it('moves nothing in the equal layout', () => {
    const before = reduce(withStreams('a', 'b', 'c'), { type: 'layout', layout: 'grid' });
    const after = reduce(before, { type: 'promote', id: 'c' });
    expect(after.mainId).toBe('c');
    expect(placeStreams(after, area)).toEqual(placeStreams(before, area));
  });
});

describe('several screens', () => {
  const open = (s: AppState, count: number) =>
    reduce(s, { type: 'openScreens', others: ['X', 'Y', 'Z'].slice(0, count - 1), share: true });
  /** The streams of each screen, the large one first where there is one. */
  const shown = (s: AppState) =>
    s.openScreens
      .map((_, i) =>
        [...placeStreams(viewOf(s, i), { x: 0, y: 0, width: 1600, height: 900 }).keys()].join(''),
      )
      .join('|');
  const five = open(withStreams('a', 'b', 'c', 'd', 'e'), 2);

  it('keeps the main stream in the window and shares out the others', () => {
    expect(shown(five)).toBe('a|bcde');
    expect(shown(open(withStreams('a', 'b', 'c', 'd', 'e'), 3))).toBe('a|bd|ce');
    expect(shown(open(withStreams('a'), 2))).toBe('a|');
  });

  it('brings streams home when a screen goes, and back when it returns', () => {
    const away = open(five, 1);
    expect(shown(away)).toBe('abcde');
    expect(viewOf(away, 0)).toEqual(away);
    expect(shown(open(away, 2))).toBe('a|bcde');
  });

  it('leaves the streams in the window at a restart, if the user put them all there', () => {
    const home = ['b', 'c', 'd', 'e'].reduce(
      (s, id) => reduce(s, { type: 'move', id, screen: 0 }),
      five,
    );
    const saved = parseState(JSON.parse(JSON.stringify(home)));
    expect(shown(reduce(saved, { type: 'openScreens', others: ['X'] }))).toBe('abcde|');
  });

  it('trades a new main stream with the large one, across screens', () => {
    const s = reduce(five, { type: 'promote', id: 'd' });
    expect(shown(s)).toBe('d|bcae');
    expect(s.mainId).toBe('d');
    expect(shown(reduce(five, { type: 'swap', id: 'a', with: 'c' }))).toBe('c|bade');
  });

  it('moves only the sound when every screen has equal tiles', () => {
    const equal = reduce(five, { type: 'layout', layout: 'grid' });
    const s = reduce(equal, { type: 'promote', id: 'd' });
    expect(shown(s)).toBe('a|bcde');
    expect(s.mainId).toBe('d');
  });

  it('uses the large place of the other screen when the main one had none', () => {
    const equal = reduce(five, { type: 'layout', layout: 'grid' });
    const mixed = reduce(equal, { type: 'layout', layout: 'focus', screen: 1 });
    expect(shown(reduce(mixed, { type: 'promote', id: 'd' }))).toBe('a|dcbe');
  });

  it('moves a stream to another screen, behind the ones already there', () => {
    const s = reduce(five, { type: 'move', id: 'b', screen: 0 });
    expect(shown(s)).toBe('ab|cde');
    expect(shown(reduce(s, { type: 'move', id: 'a', screen: 1 }))).toBe('b|cdea');
    for (const screen of [1, 2, -1, 0.5]) {
      expect(reduce(five, { type: 'move', id: 'b', screen })).toBe(five);
    }
  });

  it('puts a new stream on the screen it was added from', () => {
    const add = (s: AppState, id: string, screen?: number) =>
      reduce(s, { type: 'add', id, url: url(id), screen });
    expect(shown(add(add(five, 'f', 1), 'g', 0))).toBe('ag|bcdef');
    expect(shown(add(five, 'f'))).toBe('af|bcde');
  });

  it('makes a new main stream large on its own screen, if one is large there', () => {
    const both = reduce(five, { type: 'layout', layout: 'focus', screen: 1 });
    const s = reduce(both, { type: 'promote', id: 'd' });
    expect(shown(s)).toBe('a|dcbe');
    expect(s.mainId).toBe('d');
    const only = reduce(both, { type: 'promote', id: 'b' });
    expect(shown(only)).toBe('a|bcde');
    expect(only.mainId).toBe('b');
    expect(shown(reduce(both, { type: 'swap', id: 'a', with: 'c' }))).toBe('c|bade');
  });

  it('keeps the large stream of a screen when the main one is elsewhere', () => {
    const start = open(withStreams('a', 'b', 'c', 'd'), 2);
    const home = reduce(start, { type: 'move', id: 'c', screen: 0 });
    const equal = reduce(home, { type: 'layout', layout: 'grid' });
    const large = reduce(reduce(equal, { type: 'promote', id: 'c' }), {
      type: 'layout',
      layout: 'focus',
    });
    expect(shown(large)).toBe('ca|bd');
    const away = reduce(large, { type: 'layout', layout: 'focus', screen: 1 });
    expect(shown(reduce(away, { type: 'promote', id: 'd' }))).toBe('ca|db');
  });

  it('fills the place of a removed main stream from a screen with several', () => {
    expect(shown(reduce(five, { type: 'remove', id: 'a' }))).toBe('b|cde');
    const two = open(withStreams('a', 'b'), 2);
    expect(shown(reduce(two, { type: 'remove', id: 'a' }))).toBe('|b');
  });

  it('keeps a layout and sizes for each screen', () => {
    const sizes = [0, 0.25, 0.5, 0.75].map((x) => ({ x, y: 0, width: 0.25, height: 1 }));
    const s = reduce(five, { type: 'resize', sizes, screen: 1 });
    expect(s.sizes).toEqual({});
    expect(viewOf(s, 1).sizes).toEqual({ 'grid-4': sizes });
    expect(viewOf(reduce(s, { type: 'resetSizes', screen: 1 }), 1).sizes).toEqual({});
    const focus = reduce(s, { type: 'layout', layout: 'focus', screen: 2 });
    expect([0, 1, 2].map((i) => viewOf(focus, i).layout)).toEqual(['focus', 'grid', 'focus']);
  });

  it('gives every screen the same freedom: any number of streams, in either layout', () => {
    const all = ['b', 'c', 'd', 'e'].reduce(
      (s, id) => reduce(s, { type: 'move', id, screen: 0 }),
      five,
    );
    expect(shown(all)).toBe('abcde|');
    const three = ['a', 'd'].reduce((s, id) => reduce(s, { type: 'move', id, screen: 1 }), all);
    expect(shown(reduce(three, { type: 'layout', layout: 'focus', screen: 1 }))).toBe('bce|ad');
  });

  it('leaves the other screens alone when one is no longer used', () => {
    const three = open(withStreams('a', 'b', 'c', 'd', 'e'), 3);
    const without = reduce(three, { type: 'openScreens', others: ['Y'] });
    expect(shown(three)).toBe('a|bd|ce');
    expect(shown(without)).toBe('abd|ce');
    expect(shown(open(without, 3))).toBe('a|bd|ce');
  });

  it('trades two screens when the window of the app moves to one in use', () => {
    const home = (s: AppState, name: string) => reduce(s, { type: 'home', name });
    const start = reduce(home(five, 'Laptop'), { type: 'choose', names: ['X'] });
    const styled = reduce(start, { type: 'layout', layout: 'focus', screen: 1 });
    const moved = reduce(home(styled, 'X'), { type: 'openScreens', others: ['Laptop'] });
    expect(moved.chosen).toEqual(['Laptop']);
    expect(shown(moved)).toBe('a|bcde');
    expect(viewOf(moved, 1).layout).toBe('focus');
    expect(home(styled, 'Unused').chosen).toEqual(['X']);
  });

  it('remembers all of it, and starts with one screen until the others are found', () => {
    const before = reduce(five, { type: 'layout', layout: 'focus', screen: 1 });
    const saved = parseState(JSON.parse(JSON.stringify(before)));
    expect(saved).toEqual({ ...before, openScreens: [''] });
    expect(open(saved, 2)).toEqual(before);
    const odd = {
      streams: [{ id: 'a', url: url('a'), screen: 99 }],
      screens: { X: null, Y: 3, '': {} },
    };
    const read = parseState(odd);
    expect(screenOf(read, get(read, 'a'))).toBe(0);
    expect(Object.keys(read.screens)).toEqual(['X', 'Y']);
    expect(read.screens.X?.layout).toBe('grid');
    expect(parseState({ chosen: ['X', 'X', 4, ''], home: 5 })).toMatchObject({
      chosen: ['X'],
      home: '',
    });
  });
});

describe('sound', () => {
  const s = withStreams('a', 'b');
  it('plays the main stream in full and the others quietly by default', () => {
    expect(soundFor(s, get(s, 'a'))).toEqual({ muted: false, volume: 1 });
    expect(soundFor(s, get(s, 'b'))).toEqual({ muted: false, volume: QUIET_VOLUME });
  });
  it('can play the main stream only, or everything', () => {
    const main = reduce(s, { type: 'sound', sound: 'main' });
    expect(soundFor(main, get(main, 'b')).muted).toBe(true);
    const all = reduce(s, { type: 'sound', sound: 'all' });
    expect(soundFor(all, get(all, 'b'))).toEqual({ muted: false, volume: 1 });
  });
  it('always respects a stream that was muted by hand', () => {
    const muted = reduce(s, { type: 'toggleMute', id: 'a' });
    expect(soundFor(muted, get(muted, 'a')).muted).toBe(true);
  });
});

describe('volume of a stream', () => {
  const s = withStreams('a', 'b', 'c');
  const set = (state: AppState, id: string, volume: number) =>
    reduce(state, { type: 'volume', id, volume });
  const all = (state: AppState) => state.streams.map((x) => heard(state, x));

  it('is what the user hears, in either role, and each role keeps its own', () => {
    const louder = set(s, 'b', 0.4);
    expect(all(louder)).toEqual([1, 0.4, QUIET_VOLUME]);
    const main = reduce(louder, { type: 'promote', id: 'b' });
    expect(heard(main, get(main, 'b'))).toBe(1);
    const lower = set(main, 'b', 0.7);
    expect(heard(lower, get(lower, 'b'))).toBe(0.7);
    const back = reduce(lower, { type: 'promote', id: 'a' });
    expect(heard(back, get(back, 'b'))).toBe(0.4);
  });
  it('mutes at zero, and comes back at the usual volume', () => {
    const silent = set(set(set(s, 'b', 0.4), 'b', 0.01), 'b', 0);
    expect(get(silent, 'b')).toMatchObject({ muted: true, quiet: null });
    const back = reduce(silent, { type: 'toggleMute', id: 'b' });
    expect(all(back)).toEqual([1, QUIET_VOLUME, QUIET_VOLUME]);
    expect(get(set(silent, 'b', 0.3), 'b')).toMatchObject({ muted: false, quiet: 0.3 });
  });
  it('stays between silent and full, and ignores what is not a volume', () => {
    expect(all(set(s, 'b', 7))[1]).toBe(1);
    expect(get(set(s, 'b', -7), 'b').muted).toBe(true);
    for (const wrong of [Number.NaN, Number.POSITIVE_INFINITY]) expect(set(s, 'b', wrong)).toBe(s);
    expect(set(s, 'gone', 0.5)).toBe(s);
  });
  it('cannot change while the choice for all streams silences this one', () => {
    const only = reduce(s, { type: 'sound', sound: 'main' });
    expect(set(only, 'b', 0.5)).toBe(only);
    expect(all(set(only, 'a', 0.5))).toEqual([0.5, 0, 0]);
  });
  it('goes back to what the choice for all streams says, once one is picked', () => {
    const own = set(set(reduce(s, { type: 'sound', sound: 'all' }), 'a', 0.5), 'b', 0.5);
    expect(all(own)).toEqual([0.5, 0.5, 1]);
    const pick = (sound: SoundMode) => all(reduce(own, { type: 'sound', sound }));
    expect(pick('all')).toEqual([1, 1, 1]);
    expect(pick('quiet')).toEqual([1, QUIET_VOLUME, QUIET_VOLUME]);
    expect(pick('main')).toEqual([1, 0, 0]);
    // A stream that returns later should not bring its old volume back.
    const closed = reduce(reduce(own, { type: 'remove', id: 'b' }), {
      type: 'sound',
      sound: 'all',
    });
    expect(all(reduce(closed, { type: 'reopen', id: 'b' }))).toEqual([1, 1, 1]);
  });
  it('counts as custom while something that plays differs from the choice', () => {
    expect(isCustom(s)).toBe(false);
    const own = set(s, 'b', 0.4);
    expect(isCustom(own)).toBe(true);
    expect(isCustom(set(own, 'b', QUIET_VOLUME))).toBe(false);
    expect(isCustom(set(own, 'b', 0))).toBe(false);
    for (const sound of SOUND_MODES) {
      expect(isCustom(reduce(own, { type: 'sound', sound }))).toBe(false);
    }
    expect(isCustom(reduce(own, { type: 'quiet', volume: 0.25 }))).toBe(false);
  });
  it('can be set for all of the quiet others at once', () => {
    const quieter = reduce(set(s, 'b', 0.4), { type: 'quiet', volume: 0.05 });
    expect(all(quieter)).toEqual([1, 0.05, 0.05]);
    for (const volume of [0, 0.001, -1, Number.NaN])
      expect(reduce(s, { type: 'quiet', volume })).toBe(s);
  });
  it('is kept in the file, and an older file has the usual volumes', () => {
    const changed = reduce(set(set(s, 'a', 0.6), 'b', 0.4), { type: 'quiet', volume: 0.25 });
    const own = set(changed, 'c', 0.1);
    expect(all(parseState(JSON.parse(JSON.stringify(own))))).toEqual([0.6, 0.25, 0.1]);
    const old = parseState({
      streams: [
        { id: 'a', url: url('a') },
        { id: 'b', url: url('b') },
      ],
    });
    expect(all(old)).toEqual([1, QUIET_VOLUME]);
  });
});

describe('saved state', () => {
  it('survives a round trip', () => {
    const s = reduce(withStreams('a', 'b'), { type: 'toggleFill', id: 'b' });
    expect(parseState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it.each([null, 'x', 7, [], {}, { streams: 'no' }])('falls back to empty for %j', (raw) => {
    // Without a file, somebody is new. A file that says nothing is from an older version.
    const welcome = typeof raw !== 'object' || raw === null;
    expect(parseState(raw)).toEqual({ ...EMPTY_STATE, welcome });
  });
  it('drops unsafe and duplicate streams and unknown settings', () => {
    const s = parseState({
      streams: [
        { id: 'a', url: 'file:///x' },
        { id: 'b', url: url('b') },
        { id: 'b', url: url('c') },
        3,
      ],
      mainId: 'gone',
      layout: 'spiral',
      sound: 'loud',
    });
    expect(s.streams).toEqual([
      {
        id: 'b',
        url: url('b'),
        fill: true,
        muted: false,
        volume: 1,
        quiet: null,
        blockAds: true,
        screen: '',
        column: null,
      },
    ]);
    expect(s).toMatchObject({ mainId: 'b', layout: 'focus', sound: 'quiet' });
  });
});

describe('retries', () => {
  it('waits longer each time and then gives up', () => {
    const waits: number[] = [];
    for (let i = 0, d = retryDelay(i); d !== null; d = retryDelay(++i)) waits.push(d);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(waits.length).toBeLessThan(12);
  });

  it('reloads a still picture at once, then ever less often', () => {
    const waits = [0, 1, 2, 3].map(stillWait);
    expect(waits[0]).toBe(0);
    expect(waits).toEqual([0, 300_000, 900_000, 900_000]);
  });
});
