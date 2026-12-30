import { expect, test } from 'vitest';
import { hueOf, ICON_SIZE, letterOf, mainHue, toBitmap } from '../../src/shared/icon';

const filled = (...pixel: number[]) =>
  Uint8Array.from({ length: ICON_SIZE * ICON_SIZE * 4 }, (_, i) => pixel[i % 4] as number);
const pixel = (bitmap: Uint8Array | null, x: number, y: number) => {
  const at = (y * ICON_SIZE + x) * 4;
  return [...(bitmap?.slice(at, at + 4) ?? [])];
};

test('puts the pixels of an icon in the order that the system wants', () => {
  expect(pixel(toBitmap(filled(200, 100, 50, 255)), 0, 0)).toEqual([50, 100, 200, 255]);
  // With the colours multiplied by alpha.
  expect(pixel(toBitmap(filled(200, 100, 50, 128)), 0, 0)).toEqual([25, 50, 100, 128]);
});

test('puts a light plate behind an icon that is too dark for the toolbar', () => {
  const dark = filled(0, 0, 0, 0);
  const middle = (16 * ICON_SIZE + 16) * 4;
  for (let i = 0; i < 44; i++) dark[middle + i * 4 + 3] = 255;
  const bitmap = toBitmap(dark);
  expect(pixel(bitmap, 16, 16)).toEqual([0, 0, 0, 255]);
  expect(pixel(bitmap, 16, 5)).toEqual([241, 236, 232, 255]);
  // Its corners are round.
  expect(pixel(bitmap, 0, 0)).toEqual([0, 0, 0, 0]);
  expect(pixel(bitmap, ICON_SIZE - 1, ICON_SIZE - 1)).toEqual([0, 0, 0, 0]);
});

test('takes nothing that shows nothing or has the wrong size', () => {
  expect(toBitmap(filled(255, 255, 255, 0))).toBeNull();
  expect(toBitmap(new Uint8Array(7))).toBeNull();
});

test('finds the colour that an icon has most of', () => {
  expect(mainHue(filled(255, 0, 0, 255))).toBe(0);
  expect(mainHue(filled(0, 200, 0, 255))).toBe(120);
  expect(mainHue(filled(20, 20, 220, 255))).toBe(240);
  expect(mainHue(filled(90, 92, 90, 255))).toBeNull();
  // What cannot be seen has no colour.
  expect(mainHue(filled(255, 0, 0, 0))).toBeNull();
});

test('gives a site without an icon a letter and a colour', () => {
  expect(letterOf('example.com')).toBe('E');
  expect(letterOf('365live.example')).toBe('L');
  expect(letterOf('192.168.1.20')).toBeNull();
  expect(letterOf('[fe80::1]')).toBeNull();
  expect(hueOf('example.com')).toBe(hueOf('example.com'));
  expect(hueOf('example.com')).not.toBe(hueOf('example.org'));
});
