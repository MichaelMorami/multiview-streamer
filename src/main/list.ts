import { readFile, stat, writeFile } from 'node:fs/promises';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/** A public list that is fetched once a day, and kept in a file for the next start. */
export interface ListSource {
  /** What it is, for the log. */
  name: string;
  file: string;
  urls: readonly string[];
  /** Starts using what the file holds. Throws if that is no good. */
  load(saved: Buffer): void;
  /** Starts using what was fetched, and returns what the file should hold. Throws if it is no good. */
  use(texts: string[]): string | Uint8Array;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

/** Uses the saved list at once, then keeps it fresh for as long as the app runs. */
export async function keepFresh(source: ListSource): Promise<void> {
  const { name, file, urls } = source;
  let loaded = false;
  const update = async () => {
    try {
      const saved = source.use(await Promise.all(urls.map(fetchText)));
      loaded = true;
      await writeFile(file, saved);
    } catch (error) {
      console.error(`Could not update the ${name}:`, error);
    }
    // An old list is better than none, so only the lack of one is urgent.
    updateIn(loaded ? MAX_AGE_MS : RETRY_MS);
  };
  const updateIn = (delay: number) => {
    setTimeout(() => void update(), delay).unref();
  };
  let age = Number.POSITIVE_INFINITY;
  try {
    source.load(await readFile(file));
    loaded = true;
    age = Date.now() - (await stat(file)).mtimeMs;
  } catch {
    // The first start, or saved by a version that kept it in another way: fetch it again.
  }
  if (age < MAX_AGE_MS) updateIn(MAX_AGE_MS - age);
  else await update();
}
