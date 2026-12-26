import { describe, expect, it } from 'vitest';
import { focusLayout, gridLayout, type Rect } from '../../src/shared/layout';

const WINDOWS: Rect[] = [
  { x: 0, y: 40, width: 1512, height: 910 },
  { x: 0, y: 40, width: 2560, height: 1400 },
  { x: 0, y: 0, width: 1920, height: 1080 },
  { x: 0, y: 40, width: 700, height: 1200 },
  { x: 0, y: 40, width: 2400, height: 500 },
];
const COUNTS = Array.from({ length: 16 }, (_, i) => i + 1);

const size = (r: Rect) => r.width * r.height;
const coverage = (rects: Rect[], area: Rect) => rects.reduce((s, r) => s + size(r), 0) / size(area);

describe.each([
  ['grid', gridLayout],
  ['focus', focusLayout],
] as const)('%s layout', (_name, layout) => {
  it.each(WINDOWS)('keeps every tile inside, apart and 16:9 in %o', (area) => {
    for (const count of COUNTS) {
      const rects = layout(count, area);
      expect(rects).toHaveLength(count);
      for (const [i, r] of rects.entries()) {
        expect(r.x).toBeGreaterThanOrEqual(area.x);
        expect(r.y).toBeGreaterThanOrEqual(area.y);
        expect(r.x + r.width).toBeLessThanOrEqual(area.x + area.width);
        expect(r.y + r.height).toBeLessThanOrEqual(area.y + area.height);
        expect(Math.abs(r.width - (r.height * 16) / 9)).toBeLessThan(3);
        for (const other of rects.slice(i + 1)) {
          const apart =
            r.x + r.width <= other.x ||
            other.x + other.width <= r.x ||
            r.y + r.height <= other.y ||
            other.y + other.height <= r.y;
          expect(apart, `${count} tiles overlap`).toBe(true);
        }
      }
    }
  });

  it('copes with nothing to show and no room', () => {
    expect(layout(0, WINDOWS[0] as Rect)).toEqual([]);
    expect(layout(3, { x: 0, y: 0, width: 0, height: 0 })).toEqual([]);
  });
});

describe('use of space', () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1080 };

  it('leaves nothing empty for four equal streams on a 16:9 screen', () => {
    expect(coverage(gridLayout(4, screen), screen)).toBeCloseTo(1);
  });

  it('puts two equal streams side by side when neither way is larger', () => {
    const [a, b] = gridLayout(2, screen) as [Rect, Rect];
    expect(a.y).toBe(b.y);
    expect(a.width).toBe(960);
  });

  it('stacks two equal streams when that makes them clearly larger', () => {
    const [a, b] = gridLayout(2, WINDOWS[0] as Rect) as [Rect, Rect];
    expect(a.x).toBe(b.x);
    expect(a.width).toBeGreaterThan((WINDOWS[0] as Rect).width / 2);
  });

  it('leaves nothing empty for one large and five small on a 16:9 screen', () => {
    expect(coverage(focusLayout(6, screen), screen)).toBeCloseTo(1);
  });

  it('makes the main tile clearly the largest', () => {
    for (const count of COUNTS.slice(1)) {
      const [main, ...others] = focusLayout(count, screen) as [Rect, ...Rect[]];
      for (const other of others) expect(size(main)).toBeGreaterThan(size(other) * 3.5);
    }
  });

  it('uses at least 60% of a laptop window for two to nine streams', () => {
    const laptop = WINDOWS[0] as Rect;
    for (const count of COUNTS.slice(1, 9)) {
      expect(coverage(focusLayout(count, laptop), laptop), `${count}`).toBeGreaterThan(0.6);
    }
  });
});
