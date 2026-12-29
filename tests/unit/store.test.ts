import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadState, saveState } from '../../src/main/store';
import { EMPTY_STATE, reduce } from '../../src/shared/state';

describe('the saved file', () => {
  const state = reduce(EMPTY_STATE, { type: 'add', id: 'a', url: 'https://a.example/' });
  let folder = '';
  let file = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'multiview-store-'));
    file = join(folder, 'streams.json');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true });
  });

  it('gives back what was saved, and only the user can read it', () => {
    saveState(file, state);
    expect(loadState(file)).toEqual(state);
    expect(readdirSync(folder)).toEqual(['streams.json']);
    // Windows has no such marks. There, the folder is the user's own.
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it.each(['', '{"streams": [', 'null', '\0'])('starts empty when it holds %j', (text) => {
    writeFileSync(file, text);
    expect(loadState(file)).toEqual(EMPTY_STATE);
  });

  it('does not stop the app when it cannot be written', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => saveState(join(folder, 'missing', 'streams.json'), state)).not.toThrow();
    mkdirSync(file);
    expect(() => saveState(file, state)).not.toThrow();
    expect(log).toHaveBeenCalledTimes(2);
    // It says so, and can do it once the way is free.
    expect(saveState(file, state, 2)).toBe(false);
    rmdirSync(file);
    expect(saveState(file, state)).toBe(true);
  });
});
