import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { SavedLooks } from '../../src/main/looks';
import { meantBy, ownSites, pickSites } from '../../src/shared/sites';

const many = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => `https://${name}${i}.example/`);

test('lists each site once', () => {
  const [a = '', b = ''] = many('a', 2);
  expect(ownSites([a], [b, a])).toEqual({ favourites: [a], visited: [b] });
});

test('shows favourites first, and always some of the sites visited last', () => {
  const kinds = (favourites: number, visited: number, across: number, down: number) => {
    const sites = { favourites: many('f', favourites), visited: many('v', visited) };
    const picked = pickSites(sites, across, down);
    const first = picked.filter((site) => site.startsWith('https://f')).length;
    return [first, picked.length - first];
  };
  expect(kinds(2, 5, 4, 3)).toEqual([2, 5]);
  expect(kinds(50, 30, 4, 3)).toEqual([8, 4]);
  expect(kinds(50, 1, 4, 3)).toEqual([11, 1]);
  expect(kinds(50, 0, 4, 3)).toEqual([12, 0]);
  expect(kinds(3, 30, 4, 3)).toEqual([3, 9]);
  expect(kinds(50, 30, 4, 1)).toEqual([2, 2]);
});

test('knows a site by a part of its name, and leaves whole addresses alone', () => {
  const sites = ['https://alphabet.example/', 'https://www.bet.example/', 'https://live.example/'];
  expect(meantBy(sites, ' BET')).toBe('https://www.bet.example/');
  expect(meantBy(sites, 'pha')).toBe('https://alphabet.example/');
  expect(meantBy(sites, 'bet.example')).toBe('https://www.bet.example/');
  expect(meantBy(sites.slice(0, 1), 'bet.example')).toBe('bet.example');
  expect(meantBy(sites, 'live.example/match/7')).toBe('live.example/match/7');
  expect(meantBy(sites, 'nothing')).toBe('nothing');
  expect(meantBy(sites, '')).toBe('');
});

test('keeps the icons of the sites in the list, and no others', () => {
  const folder = mkdtempSync(join(tmpdir(), 'multiview-icons-'));
  const file = join(folder, 'site-icons.json');
  const icon = 'data:image/png;base64,AAAA';
  const [a = '', b = ''] = many('a', 2);
  try {
    writeFileSync(file, JSON.stringify({ 'a1.example': { icon: 'https://x.example/i.png' } }));
    const looks = new SavedLooks(file);
    expect(looks.of([b])[b]).toEqual({ site: 'a1.example', icon: null, hue: null });
    expect(looks.set('a0.example', { icon, hue: 20 })).toBe(true);
    expect(looks.set('a0.example', { icon, hue: 20 })).toBe(false);
    expect(new SavedLooks(file).of([a])[a]).toEqual({ site: 'a0.example', icon, hue: 20 });
    looks.of([b]);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({});
    writeFileSync(file, 'null');
    expect(new SavedLooks(file).of([])).toEqual({});
  } finally {
    rmSync(folder, { recursive: true });
  }
});
