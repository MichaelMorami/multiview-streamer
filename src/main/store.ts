import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AppState, parseState } from '../shared/state';

export function loadState(file: string): AppState {
  try {
    return parseState(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return parseState(null);
  }
}

const PAUSE_MS = 50;

/**
 * Writes beside the file and renames, so that a crash cannot leave half a file behind. False if that
 * did not work: on Windows, a virus scanner that looks at the file keeps it from being replaced for
 * a moment. More than one try holds up the app, so that is for when it closes.
 */
export function saveState(file: string, state: AppState, tries = 1): boolean {
  const temporary = `${file}.tmp`;
  for (let left = tries; left > 0; left--) {
    try {
      writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
      renameSync(temporary, file);
      return true;
    } catch (error) {
      console.error('Could not save the streams:', error);
      if (left > 1) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
    }
  }
  return false;
}
