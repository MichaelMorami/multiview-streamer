import { expect, test } from 'vitest';
import {
  forgetPage,
  namePage,
  parsePages,
  type StatsPages,
  togglePage,
  visitPage,
} from '../../src/shared/panel';
import { meantNamed } from '../../src/shared/sites';
import { parseState } from '../../src/shared/state';

const url = (name: string) => `https://${name}.example/page?id=1`;
const none: StatsPages = { favourites: [], visited: [] };

test('remembers the pages opened in the panel, the latest first', () => {
  let pages = none;
  for (const name of ['a', 'b', 'c', 'a']) pages = visitPage(pages, url(name), 2);
  expect(pages.visited.map((page) => page.url)).toEqual([url('a'), url('c')]);
});

test('names a page once, because titles change with every goal', () => {
  let pages = togglePage(visitPage(none, url('a'), 9), { url: url('a'), name: '' }, 9);
  pages = namePage(pages, url('a'), ' Live scores ');
  const named = { url: url('a'), name: 'Live scores' };
  expect(pages).toEqual({ favourites: [named], visited: [named] });
  expect(namePage(pages, url('a'), '1:0 Live scores')).toBe(pages);
  expect(namePage(pages, url('b'), 'Other')).toBe(pages);
  // Opened again, it still has that name.
  expect(visitPage({ ...pages, visited: [] }, url('a'), 9).visited).toEqual([named]);
});

test('stars exact pages, up to a limit', () => {
  const page = (name: string) => ({ url: url(name), name });
  const one = togglePage(none, page('a'), 1);
  expect(one.favourites).toEqual([page('a')]);
  expect(togglePage(one, page('b'), 1)).toBe(one);
  expect(togglePage(none, { url: 'file:///x', name: '' }, 1)).toBe(none);
  expect(togglePage(one, page('a'), 1).favourites).toEqual([]);
  expect(forgetPage({ ...one, visited: [page('a'), page('b')] }, url('a'))).toEqual({
    favourites: [],
    visited: [page('b')],
  });
});

test('reads saved pages, and takes over the page of older versions', () => {
  const raw = [
    { url: url('a'), name: 'A' },
    { url: url('a') },
    { url: 'x' },
    null,
    { url: url('b') },
  ];
  expect(parsePages(raw, 9)).toEqual([
    { url: url('a'), name: 'A' },
    { url: url('b'), name: '' },
  ]);
  expect(parsePages('x', 9)).toEqual([]);
  const old = {
    panel: { url: url('a') },
    screens: { Left: { panel: { url: url('b') } }, Right: null },
  };
  expect(parseState(old).pages.visited.map((page) => page.url)).toEqual([url('a'), url('b')]);
  expect(parseState({ ...old, pages: {} }).pages).toEqual(none);
});

test('finds a page by its name or its site', () => {
  const pages = [
    { url: url('odds'), name: 'My bets' },
    { url: url('scores'), name: 'All results' },
  ];
  const find = (typed: string) =>
    meantNamed(pages, typed, (page) => [page.name, new URL(page.url).hostname])?.name;
  expect(find('bets')).toBe('My bets');
  expect(find('SCO')).toBe('All results');
  expect(find('nothing')).toBeUndefined();
  expect(find(url('odds'))).toBeUndefined();
});
