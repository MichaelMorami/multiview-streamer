import { expect, it } from 'vitest';
import { Scrolling, scrolledUp } from '../../src/shared/volume';

it('counts scrolling up and down, but not sideways or zooming', () => {
  expect(scrolledUp({ deltaX: 0, deltaY: -120, ctrlKey: false })).toBe(120);
  expect(scrolledUp({ deltaX: 3, deltaY: 40, ctrlKey: false })).toBe(-40);
  expect(scrolledUp({ deltaX: 50, deltaY: 40, ctrlKey: false })).toBe(0);
  expect(scrolledUp({ deltaX: 0, deltaY: 40, ctrlKey: true })).toBe(0);
});

it('makes 5% of a notch, and adds up the pixels of a touchpad', () => {
  const scrolling = new Scrolling();
  expect(scrolling.move('a', 120, 0)).toBe(0.05);
  expect(scrolling.move('a', -240, 10)).toBe(-0.1);
  const moves = Array.from({ length: 48 }, (_, i) => scrolling.move('a', 1, 20 + i));
  expect(moves.reduce((sum, by) => sum + by, 0)).toBeCloseTo(0.02);
});

it('forgets what was left over after a pause, or on another stream', () => {
  const scrolling = new Scrolling();
  scrolling.move('a', 23, 0);
  expect(scrolling.move('b', 1, 10)).toBe(0);
  scrolling.move('b', 22, 20);
  expect(scrolling.move('b', 1, 2_000)).toBe(0);
});
