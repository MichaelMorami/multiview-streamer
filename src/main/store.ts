import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AppState, parseState } from '../shared/state';

export function loadState(file: string): AppState {
  try {
    return parseState(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return parseState(null);
  }
}

/**
 * Writes beside the file and renames, so that a crash cannot leave half a file behind. A full disk, or
 * another program that holds the file, must not get in the way of watching. The next change tries again.
 */
export function saveState(file: string, state: AppState): void {
  const temporary = `${file}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    renameSync(temporary, file);
  } catch (error) {
    console.error('Could not save the streams:', error);
  }
}
