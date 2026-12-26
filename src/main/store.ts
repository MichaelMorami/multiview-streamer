import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AppState, parseState } from '../shared/state';

export function loadState(file: string): AppState {
  try {
    return parseState(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return parseState(null);
  }
}

/** Writes beside the file and renames, so that a crash cannot leave half a file behind. */
export function saveState(file: string, state: AppState): void {
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(temporary, file);
}
