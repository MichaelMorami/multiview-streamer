import { expect, it } from 'vitest';
import { fromEdge } from '../../src/shared/edge';

const area = { x: 0, y: 30, width: 1000, height: 500 };

it('measures from each edge, and only inside the area', () => {
  expect(fromEdge('top', area, 500, 32)).toBe(2);
  expect(fromEdge('left', area, 3, 200)).toBe(3);
  expect(fromEdge('right', area, 999, 200)).toBe(0);
  for (const [x, y] of [
    [-1, 200],
    [1000, 200],
    [500, 29],
    [500, 530],
  ] as const)
    for (const edge of ['top', 'left', 'right'] as const)
      expect(fromEdge(edge, area, x, y)).toBe(-1);
});

it('counts a pointer above a window that starts below the camera of a Mac', () => {
  const window = { x: 0, y: 0, width: 1512, height: 949 };
  expect(fromEdge('top', window, 700, -33, 33)).toBe(0);
  expect(fromEdge('top', window, 700, -34, 33)).toBe(-1);
  expect(fromEdge('top', window, 700, 5, 33)).toBe(5);
  expect(fromEdge('top', window, -5, -10, 33)).toBe(-1);
});
