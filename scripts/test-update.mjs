// Checks on a Mac that the packaged app really updates itself: it packages an older copy, offers it
// the version in release/, clicks the button, and looks at what runs afterwards.
// Everything happens in a temporary folder, with a key and a profile of its own.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

process.chdir(resolve(process.argv[2] ?? join(import.meta.dirname, '..')));
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
/** An alpha, because a stable version would not be offered the alpha that is being tested. */
const OLD = '0.0.1-alpha.1';
const PORT = 19222;
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'mv-update-')));
const app = join(folder, 'MultiView Streamer.app');
const updateKey = join(import.meta.dirname, 'update-key.mjs');
const env = { ...process.env, MV_UPDATE_KEY_FILE: join(folder, 'key.pem') };
const run = (command, args, more = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    env: { ...env, ...more },
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
const installed = () =>
  run('plutil', [
    '-extract',
    'CFBundleShortVersionString',
    'raw',
    join(app, 'Contents/Info.plist'),
  ]);

/** The processes of this copy only, never of one that is in use. */
function pids() {
  try {
    return run('pgrep', ['-f', `^${app}/Contents/MacOS/`])
      .split('\n')
      .map(Number);
  } catch {
    return [];
  }
}

async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
    const result = await check();
    if (result) return result;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Waited ${seconds} seconds in vain: ${what}`);
}

const connect = () => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
const pageOf = (browser) =>
  browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().endsWith('/index.html'));

const server = createServer((req, res) => {
  if (req.url === '/releases.json') {
    const release = { tag_name: `v${version}`, assets: [{ name: 'update.json' }] };
    return res.end(JSON.stringify([release]));
  }
  try {
    res.end(readFileSync(join(folder, 'published', basename(req.url))));
  } catch {
    res.writeHead(404).end();
  }
});

try {
  const zips = ['arm64', 'x64'].map((arch) => `MultiView-Streamer-${version}-${arch}.zip`);
  for (const zip of zips) cpSync(join('release', zip), join(folder, 'published', zip));
  const key = run('node', [updateKey, 'public', '--new']);
  run('node', [updateKey, 'sign', version, '11.0', join(folder, 'published')]);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));

  run('node', ['scripts/build.mjs'], {
    MV_UPDATE_KEY: key,
    MV_UPDATE_URL: `http://127.0.0.1:${server.address().port}`,
  });
  run('npx', [
    'electron-builder',
    '--mac',
    'dir',
    '--arm64',
    '--publish',
    'never',
    `-c.extraMetadata.version=${OLD}`,
    `-c.directories.output=${join(folder, 'old')}`,
  ]);
  run('ditto', [join(folder, 'old/mac-arm64/MultiView Streamer.app'), app]);

  const args = [`--user-data-dir=${join(folder, 'profile')}`, `--remote-debugging-port=${PORT}`];
  // Started as Finder does, so that macOS treats it as an app of its own and not as part of Terminal.
  spawn('open', ['-n', '-g', app, '--args', ...args], { stdio: 'ignore' });
  let browser = await until('the old version opens', 90, connect);
  const old = pids();
  const button = (await until('its window', 30, () => pageOf(browser))).locator('#update');
  await button.filter({ hasText: /^Update$/ }).click({ timeout: 30_000 });
  await button.filter({ hasText: 'Restart to update' }).click({ timeout: 120_000 });
  await browser.close().catch(() => {});

  await until('the old version quits', 30, () => !pids().some((pid) => old.includes(pid)));
  browser = await until('the new version opens', 90, connect);
  await until('its window', 30, () => pageOf(browser));
  await browser.close().catch(() => {});
  if (installed() !== version) throw new Error(`${installed()} is installed, not ${version}`);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  console.log(`The app updated itself from ${OLD} to ${version} and opened again.`);
} finally {
  for (const pid of pids()) process.kill(pid);
  server.close();
  // Not left with the key of this test in it.
  run('node', ['scripts/build.mjs']);
  await new Promise((done) => setTimeout(done, 2000));
  rmSync(folder, { recursive: true, force: true });
}
