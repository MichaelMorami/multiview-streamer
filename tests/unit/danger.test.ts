import { expect, it } from 'vitest';
import { listedSite, packSites } from '../../src/shared/danger';

const sites = packSites(
  '[Adblock Plus]\n! ||comment.example^\n||bad.example^\n||host.co.uk^\r\n||com^\n||x.example^$third-party\n@@||good.example^\n',
);

it('reads only plain names', () => {
  expect(sites).toHaveLength(2);
  for (const site of ['bad.example', 'host.co.uk']) expect(listedSite(sites, site)).toBe(site);
});

it('finds every one of many names, and no others', () => {
  const names = Array.from({ length: 50_000 }, (_, i) => `site-${i}.example`);
  const many = packSites(names.map((name) => `||${name}^`).join('\n'));
  expect(many).toHaveLength(names.length);
  expect(names.filter((name) => listedSite(many, name) !== name)).toEqual([]);
  expect(names.filter((name) => listedSite(many, `x${name}`))).toEqual([]);
});

it.each([
  ['bad.example', 'bad.example'],
  ['bad.example.', 'bad.example'],
  ['login.www.bad.example', 'bad.example'],
  ['notbad.example', null],
  ['bad.example.org', null],
  ['example', null],
  ['127.0.0.1', null],
])('judges %s', (host, site) => {
  expect(listedSite(sites, host)).toBe(site);
});
