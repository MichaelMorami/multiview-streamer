import { expect, test } from 'vitest';
import { brandHeader, plainUserAgent, withHints } from '../../src/shared/identity';

const PLAIN =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

test.each([
  'MultiViewStreamer/0.7.0 ',
  'MultiViewStreamer/0.7.0-alpha.3 ',
  'multiview-streamer/0.7.0-beta.1 ',
  '',
])('leaves the names of the app and of Electron out: "%s"', (own) => {
  const full = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ${own}Chrome/156.0.8078.159 Electron/45.8.2 Safari/537.36`;
  expect(plainUserAgent(full)).toBe(PLAIN);
});

test('writes the brands as browsers do', () => {
  const brands = [
    { brand: 'Not:A-Brand', version: '8' },
    { brand: 'Chromium', version: '156' },
  ];
  expect(brandHeader(brands)).toBe('"Not:A-Brand";v="8", "Chromium";v="156"');
  expect(brandHeader([{ brand: 'a"b\\', version: '1' }])).toBe('"a\\"b\\\\";v="1"');
  for (const wrong of [undefined, null, [], [{}], [null], 'Chromium'])
    expect(brandHeader(wrong)).toBeNull();
});

test('adds only the hints that the engine did not send', () => {
  const hints = { 'sec-ch-ua': 'ours', 'sec-ch-ua-mobile': '?0' };
  expect(withHints({ 'Sec-CH-UA': 'its own', accept: '*/*' }, hints)).toEqual({
    'Sec-CH-UA': 'its own',
    accept: '*/*',
    'sec-ch-ua-mobile': '?0',
  });
});
