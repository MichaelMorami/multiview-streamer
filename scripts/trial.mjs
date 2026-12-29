// What the scripts that try out a packaged app have in common.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { chromium } from '@playwright/test';

/** An alpha, because a stable version would not be offered the alpha that is being tested. */
export const OLD = '0.0.1-alpha.1';
export const PORT = 19222;

export const run = (command, args, more = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    env: { ...process.env, ...more },
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();

export async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    const result = await check();
    if (result) return result;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Waited ${seconds} seconds in vain: ${what}`);
}

/** An app that was started with a debugging port, or null as long as it does not answer. */
export const connect = () => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);

export const toolbarOf = (browser) =>
  browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().endsWith('/toolbar.html'));

/** Answers like GitHub, with one version whose files are in a folder. Gives the server and its address. */
export async function publish(folder, version) {
  const server = createServer((req, res) => {
    if (req.url === '/releases.json') {
      const release = { tag_name: `v${version}`, assets: [{ name: 'update.json' }] };
      return res.end(JSON.stringify([release]));
    }
    try {
      res.end(readFileSync(join(folder, basename(req.url))));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}
