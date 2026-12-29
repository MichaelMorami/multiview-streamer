// Checks on a Mac that the packaged app really updates itself: it packages an older copy, offers it
// the version in release/, clicks the button, and looks at what runs afterwards.
// With --by-hand it opens the older copy for you, and you click. Everything happens in a temporary
// folder, with a key and a profile of its own.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { connect, OLD, PORT, publish, run as start, toolbarOf, until } from './trial.mjs';

const byHand = process.argv.includes('--by-hand');
const source = process.argv.slice(2).find((a) => !a.startsWith('--'));
process.chdir(resolve(source ?? join(import.meta.dirname, '..')));
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'mv-update-')));
const app = join(folder, 'MultiView Streamer.app');
const updateKey = join(import.meta.dirname, 'update-key.mjs');
const run = (command, args, more = {}) =>
  start(command, args, { MV_UPDATE_KEY_FILE: join(folder, 'key.pem'), ...more });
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

/** Opens the old copy and leaves the rest to the user. */
async function tryByHand() {
  spawn('open', ['-n', app, '--args', `--user-data-dir=${join(folder, 'profile')}`], {
    stdio: 'ignore',
  });
  console.log(`
A trial copy is opening. It calls itself ${OLD}, starts without your streams, and leaves your own copy alone.
  1. Add a stream, so that you can see that it is kept.
  2. Click Update in the toolbar, and then Restart to update.
  3. It opens again. MultiView Streamer > About should say ${version}.
`);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+C ends the trial too, and still cleans up.
  const stop = new AbortController();
  terminal.on('SIGINT', () => stop.abort());
  await terminal
    .question('Press Enter here when you are done. That closes the trial copy and deletes it. ', {
      signal: stop.signal,
    })
    .catch(() => {});
  terminal.close();
  console.log(`\nThe trial copy was at version ${installed()}.`);
}

/** Clicks through the update and checks what comes of it. */
async function tryByItself() {
  const args = [`--user-data-dir=${join(folder, 'profile')}`, `--remote-debugging-port=${PORT}`];
  // Started as Finder does, so that macOS treats it as an app of its own and not as part of Terminal.
  spawn('open', ['-n', '-g', app, '--args', ...args], { stdio: 'ignore' });
  let browser = await until('the old version opens', 90, connect);
  const old = pids();
  const button = (await until('its window', 30, () => toolbarOf(browser))).locator('#update');
  await button.filter({ hasText: /^Update$/ }).click({ timeout: 30_000 });
  await button.filter({ hasText: 'Restart to update' }).click({ timeout: 120_000 });
  await browser.close().catch(() => {});

  await until('the old version quits', 30, () => !pids().some((pid) => old.includes(pid)));
  browser = await until('the new version opens', 90, connect);
  await until('its window', 30, () => toolbarOf(browser));
  await browser.close().catch(() => {});
  if (installed() !== version) throw new Error(`${installed()} is installed, not ${version}`);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  console.log(`The app updated itself from ${OLD} to ${version} and opened again.`);
}

let server;

try {
  for (const arch of ['arm64', 'x64']) {
    for (const type of ['zip', 'tar.xz']) {
      const name = `MultiView-Streamer-${version}-${arch}.${type}`;
      // Older versions have only the zip.
      if (type === 'zip' || existsSync(join('release', name)))
        cpSync(join('release', name), join(folder, 'published', name));
    }
  }
  const key = run('node', [updateKey, 'public', '--new']);
  run('node', [updateKey, 'sign', version, '11.0', join(folder, 'published')]);
  const github = await publish(join(folder, 'published'), version);
  server = github.server;

  run('node', ['scripts/build.mjs'], {
    MV_UPDATE_KEY: key,
    MV_UPDATE_URL: github.url,
  });
  run('npx', [
    'electron-builder',
    '--mac',
    'dir',
    `--${process.arch}`,
    '--publish',
    'never',
    `-c.extraMetadata.version=${OLD}`,
    `-c.directories.output=${join(folder, 'old')}`,
  ]);
  run('ditto', [
    join(folder, 'old', process.arch === 'x64' ? 'mac' : 'mac-arm64', 'MultiView Streamer.app'),
    app,
  ]);

  await (byHand ? tryByHand() : tryByItself());
} finally {
  for (const pid of pids()) process.kill(pid);
  server?.close();
  // Not left with the key of this test in it.
  run('node', ['scripts/build.mjs']);
  await new Promise((done) => setTimeout(done, 2000));
  rmSync(folder, { recursive: true, force: true });
  // Left there, these are easily opened instead of the installed app, and they cannot update themselves.
  if (byHand) {
    for (const build of ['mac', 'mac-arm64'])
      rmSync(join('release', build), { recursive: true, force: true });
  }
}
