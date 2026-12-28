import type { OnBeforeRequestListenerDetails } from 'electron';
import { describe, expect, it } from 'vitest';
import { HomeGuard } from '../../src/main/home';
import { isLocalAddress } from '../../src/shared/address';

describe('isLocalAddress', () => {
  it.each([
    '127.0.0.1',
    '0.0.0.0',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.1.1',
    '100.64.0.1',
    '239.1.1.1',
    '::1',
    '::',
    'fd00::1',
    'fe80::1%en0',
    'ff02::1',
    '::ffff:192.168.1.1',
    '::ffff:7f00:1',
  ])('knows that %s is near', (address) => {
    expect(isLocalAddress(address)).toBe(true);
  });

  it.each([
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '192.169.0.1',
    '100.128.0.1',
    '2606:4700::1111',
    '::ffff:8.8.8.8',
    'fd.example.com',
    '',
  ])('lets %s through', (address) => {
    expect(isLocalAddress(address)).toBe(false);
  });
});

describe('HomeGuard', () => {
  const names: Record<string, string> = {
    'stream.example': '203.0.113.5',
    'cdn.example': '203.0.113.6',
    'sneaky.example': '192.168.1.1',
    'tv.home': '192.168.1.9',
  };
  const guard = new HomeGuard({
    resolveHost: async (host) => {
      const address = names[host];
      if (!address) throw new Error('unknown');
      return { endpoints: [{ address, family: 'ipv4' as const }] };
    },
  });
  const blocks = (url: string, from: string | undefined, resourceType = 'xhr') =>
    guard.blocks(
      { url, resourceType, initiatorOrigin: from } as OnBeforeRequestListenerDetails,
      'https://stream.example/live',
    );

  it.each([
    'http://192.168.1.1/admin',
    'http://localhost:8080/',
    'http://x.localhost/',
    'http://[::1]/',
    'http://2130706433/',
    'http://sneaky.example/',
    'ws://127.0.0.1/',
  ])('keeps a page from the internet away from %s', async (url) => {
    expect(await blocks(url, 'https://stream.example')).toBe(true);
    // Sandboxed frames hide where they come from.
    expect(await blocks(url, 'null')).toBe(true);
    expect(await blocks(url, undefined)).toBe(true);
  });

  it('lets pages use the internet', async () => {
    expect(await blocks('https://cdn.example/a.ts', 'https://stream.example')).toBe(false);
    expect(await blocks('https://unknown.example/', 'https://stream.example')).toBe(false);
    expect(await blocks('blob:https://stream.example/1', 'https://stream.example')).toBe(false);
  });

  it('lets a server at home work, and lets the user open one', async () => {
    expect(await blocks('http://192.168.1.9/video.ts', 'http://tv.home')).toBe(false);
    expect(await blocks('http://192.168.1.9/', undefined, 'mainFrame')).toBe(false);
  });
});
