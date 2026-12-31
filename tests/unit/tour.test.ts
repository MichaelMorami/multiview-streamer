import { expect, test } from 'vitest';
import { BUTTONS } from '../../src/shared/bar';
import { practiceState } from '../../src/shared/practice';
import { EMPTY_STATE, parseState, reduce } from '../../src/shared/state';
import {
  follow,
  onward,
  partOf,
  STEP_NAMES,
  type Tour,
  type TourEvent,
} from '../../src/shared/tour';

/** What someone does who follows every step. */
const DONE: Record<string, TourEvent[]> = {
  switch: ['switched'],
  sound: ['soundMenu', 'soundChosen'],
  page: ['played', 'wholePage', 'videoOnly'],
  arrange: ['arranging', 'moved', 'resized'],
  stats: ['statsOut'],
  more: ['moreOpen'],
};

test('leads through every step to the first own stream', () => {
  let tour: Tour = { phase: 'welcome' };
  for (const name of STEP_NAMES) {
    tour = onward(tour);
    expect(tour).toMatchObject({ step: name, part: 0 });
    // Not before it is done.
    expect(onward(tour)).toBe(tour);
    for (const event of DONE[name] ?? []) tour = follow(tour, event);
    expect(partOf(tour)?.next).toBe(true);
  }
  expect(onward(tour)).toEqual({ phase: 'add' });
});

test('takes no notice of anything that the step is not about', () => {
  const tour = onward({ phase: 'welcome' });
  expect(follow(tour, 'resized')).toBe(tour);
  expect(follow({ phase: 'welcome' }, 'switched')).toEqual({ phase: 'welcome' });
});

test('goes back when the user stops arranging before the end', () => {
  const at = (part: number): Tour => ({ phase: 'steps', step: 'arrange', part, stream: null });
  expect(follow(at(1), 'arranged')).toEqual(at(0));
  expect(follow(at(2), 'arranged')).toEqual(at(3));
});

test('offers the tour only to people who are new', () => {
  expect(parseState(null).welcome).toBe(true);
  expect(parseState({ version: 1, streams: [] }).welcome).toBe(false);
  expect(reduce(EMPTY_STATE, { type: 'welcomed' }).welcome).toBe(false);
  const added = reduce(EMPTY_STATE, { type: 'add', id: 'a', url: 'https://a.example/' });
  expect(added.welcome).toBe(false);
});

test('has everything in view that the tour points at', () => {
  const bar = { side: 'left', width: 200, hiding: true } as const;
  const practice = practiceState({
    ...EMPTY_STATE,
    bar,
    buttons: { order: BUTTONS, shown: ['side'] },
  });
  expect(practice.streams).toHaveLength(4);
  expect(practice.bar).toEqual({ ...bar, hiding: false });
  expect(practice.buttons.shown).toEqual(['sound', 'arrange', 'side']);
});
