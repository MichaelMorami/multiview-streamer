import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isLocalAddress, literalAddress } from '../../src/shared/address';
import { barRect, besideBar, parseBar } from '../../src/shared/bar';
import { CHANNELS } from '../../src/shared/channel';
import { listedSite, packSites } from '../../src/shared/danger';
import { fromEdge } from '../../src/shared/edge';
import { focusLayout, gridLayout, type Rect } from '../../src/shared/layout';
import { panelRect } from '../../src/shared/panel';
import { usableRules } from '../../src/shared/rules';
import { isSameSite } from '../../src/shared/site';
import { MAX_STREAMS } from '../../src/shared/state';
import { newestRelease, parseManifest } from '../../src/shared/update';
import { hostname, hostOf, isWebUrl, parseStreamUrl, siteOf } from '../../src/shared/url';
import { compareVersions, isAtLeast, isVersion } from '../../src/shared/version';
import { expectApart } from '../unit/tidy';

const always = <T>(input: fc.Arbitrary<T>, check: (value: T) => void) =>
  fc.assert(fc.property(input, check));

const text = fc.string({ unit: 'binary', maxLength: 60 });
/** Text that is nearly a link, where mistakes are likely. */
const pieces = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        'http:',
        'https:',
        'file:',
        'javascript:',
        'data:',
        '//',
        '/',
        '\\',
        '@',
        ':',
      ),
      fc.constantFrom('localhost', 'a.example', '.', '[::1]', '127.1', '0x7f.1', '%00', '%2e', '#'),
      fc.constantFrom('<iframe src="', '"', "'", '>', '&amp;', ' ', '\t', '\n', '?', 'xn--', '。'),
      fc.string({ maxLength: 4 }),
    ),
    { maxLength: 8 },
  )
  .map((all) => all.join(''));
const link = fc.oneof(text, pieces, fc.webUrl({ withFragments: true, withQueryParameters: true }));

describe('links', () => {
  it('are refused, or become an address of the web that stays the same', () =>
    always(link, (input) => {
      const url = parseStreamUrl(input);
      if (url === null) return;
      expect(isWebUrl(url)).toBe(true);
      expect(new URL(url).protocol).toMatch(/^https?:$/);
      expect(parseStreamUrl(url)).toBe(url);
    }));

  it('never make the app stumble, and are of the same site both ways', () =>
    always(fc.tuple(link, link), ([a, b]) => {
      expect(typeof hostOf(a)).toBe('string');
      hostname(a);
      const site = siteOf(a);
      if (site) expect(isSameSite(site, a)).toBe(true);
      expect(isSameSite(a, b)).toBe(isSameSite(b, a));
    }));
});

describe('addresses', () => {
  const near = fc.oneof(
    fc.tuple(fc.constantFrom(0, 10, 127, 224, 239), fc.nat(255)),
    fc.tuple(fc.constant(192), fc.constant(168)),
    fc.tuple(fc.constant(169), fc.constant(254)),
    fc.tuple(fc.constant(172), fc.integer({ min: 16, max: 31 })),
    fc.tuple(fc.constant(100), fc.integer({ min: 64, max: 127 })),
  );
  const v4 = fc.oneof(
    fc.ipV4(),
    fc.tuple(near, fc.nat(255), fc.nat(255)).map(([start, c, d]) => [...start, c, d].join('.')),
  );

  it('are judged the same in every way of writing them', () =>
    always(v4, (address) => {
      const near = isLocalAddress(address);
      const [a, b, c, d] = address.split('.').map(Number) as [number, number, number, number];
      const number = ((a * 256 + b) * 256 + c) * 256 + d;
      expect(isLocalAddress(`::ffff:${address}`)).toBe(near);
      for (const host of [address, `${number}`, `0x${number.toString(16)}`, `${address}.`]) {
        const literal = literalAddress(hostname(`http://${host}/`) ?? '');
        expect(isLocalAddress(literal ?? ''), host).toBe(near);
      }
    }));

  it('near this computer are all known', () =>
    always(fc.tuple(near, fc.nat(255)), ([start, d]) => {
      expect(isLocalAddress(`${start.join('.')}.7.${d}`)).toBe(true);
    }));

  it('can be any text', () =>
    always(fc.oneof(text, fc.ipV6(), pieces), (input) => {
      isLocalAddress(input);
      literalAddress(input);
    }));
});

describe('lists', () => {
  const name = fc.domain().map((d) => d.toLowerCase());

  it('of dangerous sites cover everything under a site, and nothing beside it', () =>
    always(fc.tuple(name, fc.stringMatching(/^[a-z]{1,8}$/), text), ([site, word, noise]) => {
      const sites = packSites(`${noise.replaceAll('|', '')}\n||${site}^\n`);
      expect(listedSite(sites, site)).toBe(site);
      expect(listedSite(sites, `${word}.${site}`)).toBe(site);
      expect(listedSite(sites, `${word}${site}`)).toBeNull();
      listedSite(sites, noise);
    }));

  it('of adverts only ever lose lines', () =>
    always(fc.array(fc.oneof(text, pieces, fc.constant('/x/$to=a/'))), (lines) => {
      const all = lines.join('\n').split(/\r?\n/);
      for (const line of usableRules(lines.join('\n')).split('\n')) {
        expect(line === '' || all.includes(line)).toBe(true);
      }
    }));
});

describe('updates', () => {
  const part = fc.oneof(fc.nat(20).map(String), fc.constantFrom('alpha', 'beta', 'rc-1'));
  const version = fc
    .tuple(fc.nat(3), fc.nat(3), fc.nat(3), fc.array(part, { maxLength: 3 }))
    .map(([a, b, c, rest]) => [`${a}.${b}.${c}`, rest.join('.')].filter(Boolean).join('-'));

  it('have versions with one clear order', () =>
    always(fc.tuple(version, version, version), ([a, b, c]) => {
      expect(isVersion(a)).toBe(true);
      expect(Math.sign(compareVersions(a, b))).toBe(0 - Math.sign(compareVersions(b, a)));
      expect(compareVersions(a, b) === 0).toBe(a === b);
      const [first, , last] = [a, b, c].sort(compareVersions) as [string, string, string];
      expect(compareVersions(first, last)).toBeLessThanOrEqual(0);
    }));

  it('are never older, unsigned or drafts, whatever the server says', () => {
    const release = fc.record(
      {
        tag_name: fc.oneof(
          version.map((v) => `v${v}`),
          fc.jsonValue(),
        ),
        draft: fc.oneof(fc.boolean(), fc.jsonValue()),
        assets: fc.oneof(fc.constant([{ name: 'update.json' }]), fc.jsonValue()),
      },
      { requiredKeys: [] },
    );
    const list = fc.oneof(fc.array(fc.oneof(release, fc.jsonValue())), fc.jsonValue());
    return always(
      fc.tuple(list, version, fc.constantFrom(...CHANNELS)),
      ([answer, current, channel]) => {
        const newest = newestRelease(answer, current, channel);
        if (newest === null) return;
        expect(compareVersions(newest, current)).toBeGreaterThan(0);
        if (channel === 'stable') expect(newest).not.toContain('-');
        if (channel === 'beta') expect(newest).not.toContain('-alpha');
        const offered = (
          answer as { tag_name?: unknown; draft?: unknown; assets?: unknown }[]
        ).some((r) => r?.tag_name === `v${newest}` && !r.draft && Array.isArray(r.assets));
        expect(offered).toBe(true);
      },
    );
  });

  it('have a description that is refused, or safe to use as it is', () => {
    const odd = <T>(right: fc.Arbitrary<T>) =>
      fc.oneof({ weight: 6, arbitrary: right as fc.Arbitrary<unknown> }, fc.jsonValue());
    const file = fc.record(
      {
        name: odd(fc.constantFrom('a.zip', '../a.zip', 'a/b.zip', 'a.zip\n', '..zip', ['a.zip'])),
        size: odd(fc.integer()),
        sha256: odd(
          fc.constantFrom('a'.repeat(64), 'A'.repeat(64), `${'a'.repeat(64)}\n`, ['a'.repeat(64)]),
        ),
      },
      { requiredKeys: [] },
    );
    const manifest = fc.record(
      {
        version: odd(version),
        system: odd(fc.constantFrom('13.0', '13', 'x', 13, ['13'])),
        files: odd(fc.dictionary(fc.constantFrom('arm64', 'x64'), odd(file))),
        news: odd(
          fc.array(odd(fc.string({ unit: 'binary', maxLength: 300 }).map((s) => `New: ${s}`))),
        ),
      },
      { requiredKeys: [] },
    );
    return always(manifest, (raw) => {
      let read: ReturnType<typeof parseManifest>;
      try {
        read = parseManifest(JSON.stringify(raw));
      } catch {
        return;
      }
      expect(isVersion(read.version)).toBe(true);
      expect(typeof isAtLeast('13.6.1', read.system)).toBe('boolean');
      expect(read.news.length).toBeLessThanOrEqual(40);
      for (const { text } of read.news) expect(text).toMatch(/^\P{C}{1,200}$/u);
      for (const { name, size, sha256 } of Object.values(read.files)) {
        expect(typeof name).toBe('string');
        expect(name).not.toMatch(/[/\\\s]/);
        expect(size).toBeGreaterThan(0);
        expect(typeof sha256).toBe('string');
        expect(sha256).toHaveLength(64);
      }
    });
  });
});

describe('places', () => {
  const area: fc.Arbitrary<Rect> = fc.record({
    x: fc.integer({ min: -3_000, max: 3_000 }),
    y: fc.integer({ min: -3_000, max: 3_000 }),
    width: fc.integer({ min: 200, max: 8_000 }),
    height: fc.integer({ min: 150, max: 5_000 }),
  });

  it.each([
    ['equal', gridLayout],
    ['one large', focusLayout],
  ])('of streams are apart and in view in any window: %s', (_name, layout) =>
    always(fc.tuple(fc.integer({ min: 1, max: MAX_STREAMS }), area), ([count, stage]) => {
      const rects = layout(count, stage);
      expect(rects).toHaveLength(count);
      expectApart(rects, stage);
    }),
  );

  it('of the toolbar and the panel share the window without a gap', () =>
    always(fc.tuple(area, fc.constantFrom('top', 'left'), fc.double()), ([window, side, width]) => {
      const settings = parseBar({ side, width });
      const [bar, rest] = [barRect(window, settings), besideBar(window, settings)];
      const size = (r: Rect) => r.width * r.height;
      expect(size(bar) + size(rest)).toBe(size(window));
      const panel = panelRect(window, settings.width);
      expect(panel.x).toBeGreaterThanOrEqual(window.x);
      expect(panel.x + panel.width).toBe(window.x + window.width);
      for (const edge of ['top', 'left', 'right'] as const) {
        expect(fromEdge(edge, window, window.x - 1, window.y - 1)).toBe(-1);
        const { x, y } = { x: window.x + window.width / 2, y: window.y + window.height / 2 };
        expect(fromEdge(edge, window, x, y)).toBeGreaterThanOrEqual(0);
      }
    }));
});
