// Installs the app on Windows or Linux as a user would, and checks that it opens and can be removed.
//   test-installer.mjs <installer> [version]   the .exe or .deb, and the version that should come of it
//   test-installer.mjs <installer> --update    on Windows: installs an older one first, which has to update
//                                              itself to this one. Run from the repository.
// It really installs, so it refuses to run on a computer that has the app, and is meant for CI.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { connect, OLD, PORT, publish, run, toolbarOf, until } from './trial.mjs';

const [installer, more] = process.argv.slice(2);
const windows = process.platform === 'win32';
const { version: own } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../package.json'), 'utf8'),
);
const updates = more === '--update';
const version = updates || !more ? own : more.replace(/^v/, '');
const folder = mkdtempSync(join(tmpdir(), 'mv-installer-'));

const powershell = (script) => run('powershell', ['-NoProfile', '-Command', script]);
const UNINSTALL = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*';
/** What Windows has in its list of apps, which is also where people remove them. */
const entry = (property) =>
  powershell(
    `(Get-ItemProperty '${UNINSTALL}' | Where-Object DisplayName -like 'MultiView Streamer*').${property}`,
  );

const system = windows
  ? {
      exe: join(
        process.env.LOCALAPPDATA ?? '',
        'Programs/multiview-streamer/MultiView Streamer.exe',
      ),
      install: (file) => run(resolve(file), ['/S']),
      version: () => entry('DisplayVersion'),
      remove() {
        run(join(dirname(system.exe), 'Uninstall MultiView Streamer.exe'), ['/S']);
      },
      /** The command lines of the app's main processes. */
      processes: () =>
        powershell(
          `Get-CimInstance Win32_Process -Filter "Name='MultiView Streamer.exe'" | Where-Object CommandLine -notlike '*--type=*' | ForEach-Object ProcessId`,
        )
          .split(/\s+/)
          .filter(Boolean),
    }
  : {
      exe: '/usr/bin/multiview-streamer',
      install: (file) => run('sudo', ['apt-get', 'install', '-y', resolve(file)]),
      // An alpha is 1.0.0~alpha.1 there, which sorts before 1.0.0.
      version: () =>
        run('dpkg-query', ['--show', 'multiview-streamer']).split('\t')[1].replace('~', '-'),
      remove: () => run('sudo', ['apt-get', 'remove', '-y', 'multiview-streamer']),
    };

/** Opens the app with a profile of its own, and gives its browser once the toolbar is there. */
async function open(env = {}) {
  // As the entry in the menu of Linux does.
  const args = windows ? [] : ['--ozone-platform=x11'];
  const app = spawn(
    system.exe,
    [...args, `--user-data-dir=${join(folder, 'profile')}`, `--remote-debugging-port=${PORT}`],
    { stdio: 'inherit', env: { ...process.env, ...env } },
  );
  const browser = await until('the app opens', 60, () => {
    if (app.exitCode !== null) throw new Error(`The app quit by itself, with ${app.exitCode}`);
    return connect();
  });
  const toolbar = await until('its toolbar', 30, () => toolbarOf(browser));
  return { app, browser, toolbar };
}

/** Its pages have to be in the sandbox, or a hostile one could reach the computer. */
async function checkSandbox() {
  if (windows) return;
  const pages = run('pgrep', ['-f', '^/opt/MultiView Streamer/.*--type=renderer']).split('\n');
  let checked = 0;
  for (const pid of pages) {
    if (!existsSync(`/proc/${pid}/status`)) continue;
    const [status, command] = ['status', 'cmdline'].map((f) =>
      readFileSync(`/proc/${pid}/${f}`, 'utf8'),
    );
    if (!/^Seccomp:\s*2$/m.test(status) || command.includes('--no-sandbox'))
      throw new Error('A page runs without the sandbox');
    checked++;
  }
  if (!checked) throw new Error('No page was found to check');
}

async function installAndOpen() {
  system.install(installer);
  if (system.version() !== version)
    throw new Error(`${system.version()} is installed, not ${version}`);
  writeFileSync(join(folder, 'adverts.txt'), '/ad.js$script\n');
  writeFileSync(join(folder, 'dangers.txt'), '||danger.test^\n');
  const { server, url } = await publish(folder, version);
  const { app, browser } = await open({
    MV_AD_LISTS: `${url}/adverts.txt`,
    MV_DANGER_LIST: `${url}/dangers.txt`,
  });
  await checkSandbox();
  // They are read in a thread whose code has to be found inside the packaged app.
  const saved = ['advert-rules.bin', 'dangerous-sites.bin'].map((f) => join(folder, 'profile', f));
  await until('the lists of adverts and dangerous sites', 30, () =>
    saved.every((f) => existsSync(f)),
  );
  await new Promise((done) => setTimeout(done, 5000));
  if (app.exitCode !== null) throw new Error('The app opened, but did not stay open');
  await browser.close().catch(() => {});
  app.kill();
  server.close();
  console.log(`${version} installs and opens.`);
}

async function installOldAndUpdate() {
  const key = { MV_UPDATE_KEY_FILE: join(folder, 'key.pem') };
  const tool = join(import.meta.dirname, 'update-key.mjs');
  const published = join(folder, 'published');
  cpSync(installer, join(published, 'MultiView-Streamer-Setup.exe'));
  // The updater is offered whole releases, and those have Mac files.
  for (const arch of ['arm64', 'x64'])
    writeFileSync(join(published, `MultiView-Streamer-${version}-${arch}.zip`), 'not used here');
  const publicKey = run('node', [tool, 'public', '--new'], key);
  run('node', [tool, 'sign', version, '13.0', published], key);
  const { server, url } = await publish(published, version);
  try {
    run('node', ['scripts/build.mjs'], { MV_UPDATE_KEY: publicKey, MV_UPDATE_URL: url });
    const output = join(folder, 'old');
    run('node', [
      'node_modules/electron-builder/cli.js',
      '--win',
      '--publish',
      'never',
      `-c.extraMetadata.version=${OLD}`,
      `-c.directories.output=${output}`,
      '-c.compression=store',
    ]);
    system.install(join(output, 'MultiView-Streamer-Setup.exe'));
    if (system.version() !== OLD) throw new Error(`${system.version()} is installed, not ${OLD}`);

    const { app, browser, toolbar } = await open();
    const button = toolbar.locator('#update');
    await button.filter({ hasText: /^Update$/ }).click({ timeout: 30_000 });
    await button.filter({ hasText: 'Restart to update' }).click({ timeout: 60_000 });
    await browser.close().catch(() => {});
    await until('the old version quits', 30, () => app.exitCode !== null);
    await until('the new version is installed', 90, () => system.version() === version);
    // The installer opens it, and only after that is it done.
    await until('the new version opens', 60, () => system.processes().length > 0);
    await new Promise((done) => setTimeout(done, 5000));
    const [pid] = system.processes();
    if (!pid) throw new Error('The new version opened, but did not stay open');
    process.kill(Number(pid));
    console.log(`The app updated itself from ${OLD} to ${version} and opened again.`);
  } finally {
    server.close();
    run('node', ['scripts/build.mjs']);
  }
}

if (existsSync(system.exe)) {
  console.error('Stopped: MultiView Streamer is already installed here.');
  process.exit(1);
}
await (updates ? installOldAndUpdate() : installAndOpen());
system.remove();
await until('it is removed', 60, () => !existsSync(system.exe));
console.log('It can be removed.');
rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
process.exit(0);
