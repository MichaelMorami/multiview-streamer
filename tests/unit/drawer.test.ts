import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Drawer } from '../../src/main/drawer';

const pointer = vi.hoisted(() => ({ x: 0, y: 50 }));
vi.mock('electron', () => ({
  screen: { getCursorScreenPoint: () => pointer },
  systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: true }) },
}));

const MIDDLE = 500;
const EDGE = 999;
let drawer: Drawer;

beforeEach(() => {
  vi.useFakeTimers();
  pointer.x = MIDDLE;
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    getContentBounds: () => ({ x: 0, y: 0 }),
  } as unknown as BrowserWindow;
  drawer = new Drawer(window, {
    place: () => ({ edge: 'right', area: { x: 0, y: 0, width: 1000, height: 100 }, depth: 200 }),
    pinned: () => false,
    free: () => true,
    held: () => false,
    show: () => drawer.open(false),
    hide: () => drawer.shut(),
    draw: () => {},
    gone: () => {},
    changed: () => {},
  });
});
afterEach(() => {
  drawer.close();
  vi.useRealTimers();
});

it('comes out again when the pointer is back at the edge right after it went in', () => {
  pointer.x = EDGE;
  vi.advanceTimersByTime(500);
  expect(drawer.out).toBe(true);
  pointer.x = MIDDLE;
  while (drawer.out) vi.advanceTimersToNextTimer();
  pointer.x = EDGE;
  vi.advanceTimersByTime(500);
  expect(drawer.out).toBe(true);
});

it('stays in when it was closed under the pointer, until that has left the edge', () => {
  pointer.x = EDGE;
  vi.advanceTimersByTime(500);
  drawer.shut();
  vi.advanceTimersByTime(500);
  expect(drawer.out).toBe(false);
  pointer.x = MIDDLE;
  vi.advanceTimersByTime(100);
  pointer.x = EDGE;
  vi.advanceTimersByTime(500);
  expect(drawer.out).toBe(true);
});
