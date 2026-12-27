import { FiltersEngine, Request } from '@ghostery/adblocker';
import { describe, expect, it } from 'vitest';
import { ORDINARY, usableRules } from '../../src/shared/rules';

/** Taken from the uBlock Origin list. The engine read it as "block every address with de or in". */
const MISREAD =
  '/^https:\\/\\/[0-9a-z]{6,12}\\.(?:com|de|in)(?:\\/[a-z]{2,10}){1,3}$/$script,xhr,3p,from=~edu|~gov,to=com|de|in,ipaddress=/^64\\.120\\.116\\.15[34]$/';
const RULES = [
  '||ads.example^',
  '/banner[0-9]+/$script',
  MISREAD,
  '/^https:.*x/$script,to=com|in,badfilter/',
  '||cdn.example^$script,header=x-ads',
  '||cdn.example^$method=post',
].join('\n');

const blocked = (rules: string) => {
  const engine = FiltersEngine.parse(rules, { loadCosmeticFilters: false });
  return (url: string, type: 'script' | 'xhr' | 'sub_frame' = 'script') =>
    engine.match(Request.fromRawDetails({ url, type, sourceUrl: 'https://page.example/' })).match;
};

describe('advert rules', () => {
  it('leaves out rules that the engine would misunderstand', () => {
    expect(usableRules(RULES).split('\n')).toEqual(['||ads.example^', '/banner[0-9]+/$script']);
  });

  it('would block a player without that, and does not with it', () => {
    const before = blocked(RULES);
    const after = blocked(usableRules(RULES));
    expect(ORDINARY.some(({ url, type }) => before(url, type))).toBe(true);
    expect(ORDINARY.some(({ url, type }) => after(url, type))).toBe(false);
    expect(after('https://ads.example/x.js')).toBe(true);
    expect(after('https://cdn.example/banner7')).toBe(true);
  });
});
