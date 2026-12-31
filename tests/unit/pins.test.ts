import { describe, expect, it } from 'vitest';
import { moveButton, type Pins, parsePins, pin } from '../../src/shared/pins';
import { EMPTY_STATE, parseState, reduce } from '../../src/shared/state';
import {
  belowStrip,
  DEFAULT_STREAM_BUTTONS,
  fitStreamBar,
  withStrip,
} from '../../src/shared/stream-bar';

type Letter = 'a' | 'b' | 'c' | 'd';
const usual: Pins<Letter> = { order: ['a', 'b', 'c', 'd'], shown: ['a', 'b', 'c'] };

describe('the buttons in a bar', () => {
  it('come back to the place that they had', () => {
    const without = pin(usual, 'b', false);
    expect(without.shown).toEqual(['a', 'c']);
    expect(pin(without, 'b', true)).toEqual(usual);
    expect(pin(usual, 'd', true).shown).toEqual(['a', 'b', 'c', 'd']);
    expect(pin(usual, 'x', true)).toEqual(usual);
  });

  it('can be moved, also past one that is not in the bar', () => {
    const moved = moveButton(usual, 'c', 'a');
    expect(moved.shown).toEqual(['c', 'a', 'b']);
    expect(pin(pin(moved, 'a', false), 'a', true).shown).toEqual(['c', 'a', 'b']);
    expect(moveButton(usual, 'a', null).shown).toEqual(['b', 'c', 'a']);
    expect(moveButton(usual, 'a', 'a')).toBe(usual);
    expect(moveButton(usual, 'x', 'a')).toBe(usual);
  });

  it('are read from files of older versions, which only had those in the bar', () => {
    expect(parsePins(['c', 'nonsense', 'c', 4, 'a'], usual)).toEqual({
      order: ['c', 'd', 'a', 'b'],
      shown: ['c', 'a'],
    });
    expect(parsePins([], usual)).toEqual({ ...usual, shown: [] });
    expect(parsePins('c', usual)).toBe(usual);
    expect(parsePins({ order: ['b'], shown: 1 }, usual).shown).toEqual(['a', 'b', 'c']);
  });

  it('are saved for the toolbar and for the streams', () => {
    let state = reduce(EMPTY_STATE, {
      type: 'moveButton',
      bar: 'streamButtons',
      button: 'whole',
      before: 'back',
    });
    state = reduce(state, { type: 'pin', bar: 'buttons', button: 'sound', on: false });
    const again = parseState(JSON.parse(JSON.stringify(state)));
    expect(again.streamButtons.shown[0]).toBe('whole');
    expect(again.buttons.shown).toEqual(['layout', 'screens', 'arrange']);
  });

  it('start in the new order for whoever never changed them', () => {
    const shown = (buttons: unknown) => parseState({ streams: [], buttons }).buttons.shown;
    expect(shown(['layout', 'sound', 'arrange', 'screens'])).toEqual(EMPTY_STATE.buttons.shown);
    expect(shown(['sound', 'arrange', 'screens'])).toEqual(['sound', 'arrange', 'screens']);
    // Chosen again in a version that knows the new order.
    const { order } = EMPTY_STATE.buttons;
    expect(shown({ order, shown: ['layout'] })).toEqual(['layout']);
  });
});

describe('the buttons of a stream', () => {
  const fit = (room: number, kind: 'corner' | 'strip' = 'corner') =>
    fitStreamBar(DEFAULT_STREAM_BUTTONS, room, kind);

  it('lose the number of the volume first, then its bar, and then the last buttons', () => {
    expect(fit(400)).toMatchObject({ volume: 66, percent: true });
    expect(fit(270)).toMatchObject({ volume: 40, percent: true });
    expect(fit(240)).toMatchObject({ volume: 40, percent: false });
    expect(fit(210)).toMatchObject({ volume: 0, percent: false, buttons: { length: 5 } });
    expect(fit(150).buttons).toEqual(['back', 'forward', 'reload', 'whole']);
    expect(fit(10).buttons).toEqual([]);
    for (let room = 40; room < 500; room++) expect(fit(room).width).toBeLessThanOrEqual(room);
  });

  it('have the address among them in the strip, however narrow it is', () => {
    expect(fit(900, 'strip').buttons).toContain('address');
    expect(fit(10, 'strip').buttons).toEqual(['address']);
    expect(fit(900).buttons).not.toContain('address');
  });

  it('take the room of the strip from the page', () => {
    const rect = { x: 10, y: 20, width: 300, height: 200 };
    expect(belowStrip(rect)).toEqual({ x: 10, y: 50, width: 300, height: 170 });
    expect(withStrip(belowStrip(rect))).toEqual(rect);
  });
});
