import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepFresh } from '../../src/main/list';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('a list that is fetched once a day', () => {
  let folder = '';
  let file = '';
  /** What it was given to use, in order. */
  let used: string[] = [];
  let answer: () => Response;
  const later = vi.fn((_run: () => void, _delay: number) => ({ unref() {} }));
  const delays = () => later.mock.calls.map(([, delay]) => delay);
  /** Lets the time of the last timer come. */
  const next = async () => {
    const before = later.mock.calls.length;
    later.mock.lastCall?.[0]();
    while (later.mock.calls.length === before) await new Promise((done) => setImmediate(done));
  };
  const start = (to = file) =>
    keepFresh({
      name: 'list',
      file: to,
      urls: ['https://a.example/1', 'https://a.example/2'],
      load: (saved) => {
        if (saved.toString() === 'damaged') throw new Error('No good');
        used.push(`saved ${saved}`);
      },
      use: (texts) => {
        if (texts.includes('wrong')) throw new Error('No good');
        used.push(texts.join('+'));
        return texts.join('+');
      },
    });

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'multiview-list-'));
    file = join(folder, 'list.txt');
    used = [];
    answer = () => new Response('new');
    later.mockClear();
    vi.stubGlobal('setTimeout', later);
    vi.stubGlobal('fetch', async () => answer());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true });
  });

  it('is fetched and saved at the first start, and again a day later', async () => {
    await start();
    expect(used).toEqual(['new+new']);
    expect(readFileSync(file, 'utf8')).toBe('new+new');
    expect(delays()).toEqual([DAY]);
    answer = () => new Response('newer');
    await next();
    expect(used.at(-1)).toBe('newer+newer');
  });

  it('comes from the file until that is a day old', async () => {
    writeFileSync(file, 'old');
    await start();
    expect(used).toEqual(['saved old']);
    expect(delays()).toHaveLength(1);
    expect(delays()[0]).toBeGreaterThan(DAY - MINUTE);
    const yesterday = new Date(Date.now() - DAY - MINUTE);
    utimesSync(file, yesterday, yesterday);
    await start();
    expect(used).toEqual(['saved old', 'saved old', 'new+new']);
  });

  it('is fetched at once when the file is damaged', async () => {
    writeFileSync(file, 'damaged');
    await start();
    expect(used).toEqual(['new+new']);
  });

  it.each([
    ['the server fails', () => new Response('', { status: 503 })],
    ['the list is no good', () => new Response('wrong')],
  ])('is tried again soon when %s and there is no other', async (_why, wrong) => {
    answer = wrong;
    await start();
    expect(used).toEqual([]);
    expect(delays()).toEqual([10 * MINUTE]);
    answer = () => new Response('new');
    await next();
    expect(used).toEqual(['new+new']);
    expect(delays().at(-1)).toBe(DAY);
    // There is one to use from now on, so nothing is urgent.
    answer = wrong;
    await next();
    expect(delays().at(-1)).toBe(DAY);
  });

  it('plans one next time, also when it cannot be saved', async () => {
    await start(join(folder, 'missing', 'list.txt'));
    expect(used).toEqual(['new+new']);
    expect(delays()).toEqual([DAY]);
  });
});
