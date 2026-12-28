import { expect, it } from 'vitest';
import { listedSite, parseSites } from '../../src/shared/danger';

const sites = parseSites(
  '[Adblock Plus]\n! ||comment.example^\n||bad.example^\n||host.co.uk^\r\n||com^\n||x.example^$third-party\n@@||good.example^\n',
);

it('reads only plain names', () => {
  expect([...sites]).toEqual(['bad.example', 'host.co.uk']);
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
