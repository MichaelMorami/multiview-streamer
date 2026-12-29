import { describe, expect, it } from 'vitest';
import { isSameSite } from '../../src/shared/site';
import { parseStreamUrl } from '../../src/shared/url';

describe('parseStreamUrl', () => {
  it.each([
    ['https://example.com/live?a=1', 'https://example.com/live?a=1'],
    ['  example.com/match  ', 'https://example.com/match'],
    ['//player.example.com/e/1', 'https://player.example.com/e/1'],
    ['localhost:8080/x', 'http://localhost:8080/x'],
    [
      '<iframe width="5" src="https://a.example/e?x=1&amp;y=2"></iframe>',
      'https://a.example/e?x=1&y=2',
    ],
  ])('accepts %s', (input, expected) => {
    expect(parseStreamUrl(input)).toBe(expected);
  });

  it.each([
    '',
    'hello',
    'two words',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,x',
    'ftp://a.example/',
  ])('refuses %s', (input) => {
    expect(parseStreamUrl(input)).toBeNull();
  });
});

describe('isSameSite', () => {
  it('goes by registrable domain', () => {
    expect(isSameSite('https://a.example.co.uk/', 'http://b.example.co.uk/x')).toBe(true);
    expect(isSameSite('https://one.co.uk/', 'https://two.co.uk/')).toBe(false);
    expect(isSameSite('https://me.github.io/', 'https://you.github.io/')).toBe(false);
    expect(isSameSite('http://127.0.0.1:1/', 'http://localhost:1/')).toBe(false);
  });
  it('reads an address as the browser does', () => {
    expect(isSameSite('http:\\\\a.example', 'http://a.example/')).toBe(true);
    expect(isSameSite('http:。a.example', 'http://.a.example/')).toBe(true);
  });
  it('is false for anything that is not a web page', () => {
    expect(isSameSite('', 'https://a.example/')).toBe(false);
  });
});
