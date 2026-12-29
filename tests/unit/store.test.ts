import { mkdirSync, mkdtempSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadState, saveState } from '../../src/main/store';
import { parseState } from '../../src/shared/state';

let folder = '';
const file = () => join(folder, 'streams.json');
const state = { ...parseState(null), favourites: ['https://a.test/'] };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  folder = mkdtempSync(join(tmpdir(), 'mv-store-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

it('gives back what was saved', () => {
  expect(saveState(file(), state)).toBe(true);
  expect(loadState(file()).favourites).toEqual(['https://a.test/']);
});

it('does not stop the app when the file cannot be replaced, and can do it later', () => {
  // A folder in its place stands for a file that another program holds on to.
  mkdirSync(file());
  expect(saveState(file(), state, 2)).toBe(false);
  rmdirSync(file());
  expect(saveState(file(), state)).toBe(true);
});
