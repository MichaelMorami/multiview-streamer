import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWAP, Updater, type UpdaterOptions } from '../../src/main/update';
import { CHANNELS, type Channel } from '../../src/shared/channel';
import { newestRelease, parseManifest } from '../../src/shared/update';
import { compareVersions, isAtLeast, isVersion } from '../../src/shared/version';

describe('versions', () => {
  it('are ordered as semver.org says', () => {
    const order =
      '0.4.0 0.5.0-alpha.1 0.5.0-alpha.2 0.5.0-alpha.10 0.5.0-beta.1 0.5.0-rc.1 0.5.0-rc.2 0.5.0 0.5.1 0.10.0 1.0.0';
    const shuffled = order.split(' ').reverse();
    expect(shuffled.sort(compareVersions).join(' ')).toBe(order);
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
  });

  it('are not just any text', () => {
    expect(['1.2.3', '1.2.3-alpha.4'].every(isVersion)).toBe(true);
    expect(['1.2', '../1.2.3', '1.2.3/..', '1.2.3-', '', null].some(isVersion)).toBe(false);
  });

  it('of macOS are compared by number', () => {
    expect(isAtLeast('26.6.2', '13.0')).toBe(true);
    expect(isAtLeast('13.0', '13')).toBe(true);
    expect(isAtLeast('12.7', '13.0')).toBe(false);
  });
});

const release = (version: string, more = {}) => ({
  tag_name: `v${version}`,
  draft: false,
  assets: [{ name: 'update.json' }],
  ...more,
});

describe('the version on offer', () => {
  const list = ['0.6.0-alpha.1', '0.5.0', '0.5.0-alpha.9', '0.4.0'].map((v) => release(v));

  it('is the newest, with alphas only for those who want them', () => {
    expect(newestRelease(list, '0.4.0', 'alpha')).toBe('0.6.0-alpha.1');
    expect(newestRelease(list, '0.4.0', 'beta')).toBe('0.5.0');
    expect(newestRelease(list, '0.4.0', 'stable')).toBe('0.5.0');
  });

  it('is a beta or a candidate only for those who get betas or alphas', () => {
    const offered = (version: string) =>
      CHANNELS.filter((channel) => newestRelease([release(version)], '0.1.0', channel));
    expect(offered('0.7.0')).toEqual(['stable', 'beta', 'alpha']);
    expect(offered('0.7.0-rc.1')).toEqual(['beta', 'alpha']);
    expect(offered('0.7.0-beta.1')).toEqual(['beta', 'alpha']);
    expect(offered('0.7.0-alpha.1')).toEqual(['alpha']);
    expect(offered('0.7.0-preview.1')).toEqual([]);
  });

  it('is never the same or an older one', () => {
    expect(newestRelease(list, '0.6.0-alpha.1', 'alpha')).toBeNull();
    expect(newestRelease(list, '0.7.0', 'alpha')).toBeNull();
  });

  it('is never a draft, an unsigned release or nonsense', () => {
    const bad = [release('9.0.0', { draft: true }), release('9.0.0', { assets: [] }), null, 5];
    expect(newestRelease([...bad, release('v../9')], '0.1.0', 'alpha')).toBeNull();
    expect(newestRelease({ message: 'rate limit' }, '0.1.0', 'alpha')).toBeNull();
  });
});

const tool = (file: string, ...args: string[]) =>
  execFileSync('node', ['scripts/update-key.mjs', ...args], {
    encoding: 'utf8',
    env: { ...process.env, MV_UPDATE_KEY_FILE: file },
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

describe('getting an update', () => {
  let folder = '';
  let server: Server;
  let options: UpdaterOptions;
  let served: Record<string, string>;
  const keyFile = () => join(folder, 'key.pem');
  const work = () => join(folder, 'Applications/.multiview-update');

  /** Publishes a version the way the release script does. */
  function publish(version: string, system = '13.0', key = keyFile(), news = ''): void {
    for (const arch of ['arm64', 'x64'])
      writeFileSync(
        join(folder, `MultiView-Streamer-${version}-${arch}.zip`),
        `${version} ${arch}`,
      );
    tool(key, 'sign', version, system, folder, news);
    served['/releases.json'] = JSON.stringify([release(version)]);
    served[`/download/v${version}/update.json`] = readFileSync(join(folder, 'update.json'), 'utf8');
    served[`/download/v${version}/MultiView-Streamer-${version}-x64.zip`] = `${version} x64`;
  }

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    folder = mkdtempSync(join(tmpdir(), 'mv-update-'));
    const bundle = join(folder, 'Applications/MultiView Streamer.app');
    mkdirSync(bundle, { recursive: true });
    served = {};
    server = createServer((req, res) => {
      const body = served[req.url ?? ''];
      res.writeHead(body === undefined ? 404 : 200).end(body);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const own = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    options = {
      key: tool(keyFile(), 'public', '--new'),
      list: `${own}/releases.json`,
      files: `${own}/download`,
      version: '0.5.0',
      platform: 'darwin',
      arch: 'x64',
      system: '15.1',
      bundle,
      channel: () => 'stable',
      changed: () => {},
      unpack: async (zip, to) => {
        mkdirSync(to);
        writeFileSync(join(to, 'content'), readFileSync(zip));
      },
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('offers a signed version and downloads the right file', async () => {
    publish('0.6.0');
    const updater = new Updater(options);
    await updater.start();
    expect(updater.info).toMatchObject({ version: '0.6.0', status: 'available' });
    await updater.download();
    expect(updater.info?.status).toBe('ready');
    expect(readFileSync(join(work(), 'new/content'), 'utf8')).toBe('0.6.0 x64');
  });

  it('says what is new, as it was signed', async () => {
    publish('0.6.0', '13.0', keyFile(), 'New: Louder goals\nFixed: Quieter adverts');
    const updater = new Updater(options);
    await updater.check();
    expect(updater.info?.news).toEqual([
      { kind: 'New', text: 'Louder goals' },
      { kind: 'Fixed', text: 'Quieter adverts' },
    ]);
  });

  it('offers a version that says nothing, or something odd, all the same', () => {
    const file = { name: 'a.zip', size: 1, sha256: 'a'.repeat(64) };
    const read = (news?: unknown) =>
      parseManifest(
        JSON.stringify({ version: '0.6.0', system: '13.0', files: { x64: file }, news }),
      ).news;
    expect(read()).toEqual([]);
    expect(read('text')).toEqual([]);
    const odd = [7, 'New: a\nb', `New: ${'x'.repeat(201)}`, 'New:  ', 'Old: x', 'fine'];
    expect(read([...odd, 'Better: Fine'])).toEqual([{ kind: 'Better', text: 'Fine' }]);
    expect(read(Array(99).fill('New: x'))).toHaveLength(40);
  });

  it('prefers the smaller download, and leaves the zip to older versions', async () => {
    const name = (arch: string) => `MultiView-Streamer-0.6.0-${arch}.tar.xz`;
    for (const arch of ['arm64', 'x64']) writeFileSync(join(folder, name(arch)), `small ${arch}`);
    publish('0.6.0');
    served[`/download/v0.6.0/${name('x64')}`] = 'small x64';
    const updater = new Updater(options);
    await updater.check();
    await updater.download();
    expect(updater.info?.status).toBe('ready');
    expect(readFileSync(join(work(), 'new/content'), 'utf8')).toBe('small x64');
  });

  it('drops an alpha when the user leaves for stable versions, even one that is ready', async () => {
    let channel: Channel = 'alpha';
    options.channel = () => channel;
    publish('0.6.0-alpha.1');
    const updater = new Updater(options);
    await updater.check();
    await updater.download();
    expect(updater.info?.status).toBe('ready');
    channel = 'stable';
    await updater.check();
    expect(updater.info).toBeNull();
    expect(existsSync(work())).toBe(false);

    // The same while it is being downloaded.
    channel = 'alpha';
    await updater.check();
    const downloading = updater.download();
    channel = 'stable';
    await downloading;
    expect(updater.info).toBeNull();
    expect(existsSync(work())).toBe(false);
  });

  it('refuses a version signed by someone else', async () => {
    const other = join(folder, 'other.pem');
    tool(other, 'public', '--new');
    publish('0.6.0', '13.0', other);
    const updater = new Updater(options);
    expect(await updater.check()).toBe(false);
    expect(updater.info).toBeNull();
  });

  it('refuses an old version that is passed off as a new one', async () => {
    publish('0.4.0');
    served['/releases.json'] = JSON.stringify([release('0.6.0')]);
    served['/download/v0.6.0/update.json'] = served['/download/v0.4.0/update.json'] as string;
    const updater = new Updater(options);
    expect(await updater.check()).toBe(false);
    expect(updater.info).toBeNull();
  });

  it.each([
    ['another file of the same length', '0.6.0 x65'],
    ['a longer file', '0.6.0 x64 and more'],
    ['a file that was cut off', '0.6.0'],
  ])('refuses %s and leaves nothing behind', async (_, content) => {
    publish('0.6.0');
    served['/download/v0.6.0/MultiView-Streamer-0.6.0-x64.zip'] = content;
    const updater = new Updater(options);
    await updater.check();
    await updater.download();
    expect(updater.info?.status).toBe('failed');
    expect(existsSync(work())).toBe(false);
  });

  it('does not offer a version that this macOS cannot open', async () => {
    publish('0.6.0', '16.0');
    const updater = new Updater(options);
    expect(await updater.check()).toBe(true);
    expect(updater.info).toBeNull();
  });

  describe('on Windows', () => {
    const setup = 'MultiView-Streamer-Setup.exe';
    beforeEach(() => {
      Object.assign(options, { platform: 'win32', system: '10.0.26100' });
    });
    const publishSetup = (version: string) => {
      writeFileSync(join(folder, setup), 'a setup');
      publish(version);
      served[`/download/v${version}/${setup}`] = 'a setup';
    };

    it('downloads the installer, and nothing if that was changed', async () => {
      publishSetup('0.6.0');
      const updater = new Updater(options);
      await updater.start();
      await updater.download();
      expect(updater.info?.status).toBe('ready');
      expect(readFileSync(join(work(), 'setup.exe'), 'utf8')).toBe('a setup');

      served[`/download/v0.6.0/${setup}`] = 'b setup';
      const other = new Updater(options);
      await other.check();
      await other.download();
      expect(other.info?.status).toBe('failed');
      expect(existsSync(work())).toBe(false);
    });

    it('does not offer a version that is only for macOS', async () => {
      publish('0.6.0');
      const updater = new Updater(options);
      expect(await updater.check()).toBe(true);
      expect(updater.info).toBeNull();
    });

    it('says that an installer failed only if its version is still on offer', async () => {
      publishSetup('0.6.0');
      const statusWith = async (left: string) => {
        mkdirSync(work(), { recursive: true });
        writeFileSync(join(work(), 'version'), left);
        const updater = new Updater(options);
        await updater.start();
        return updater.info?.status;
      };
      expect(await statusWith('0.6.0')).toBe('failed');
      expect(await statusWith('0.5.0')).toBe('available');
    });
  });

  it('on Linux only says that there is a version, because installing it takes an administrator', async () => {
    writeFileSync(join(folder, 'MultiView-Streamer.deb'), 'a package');
    publish('0.6.0');
    const updater = new Updater({ ...options, platform: 'linux', system: '6.8.0' });
    await updater.check();
    expect(updater.info?.status).toBe('blocked');
  });

  it('can be read by versions up to 0.5.0, which want nothing but zip files', () => {
    const small = ['arm64', 'x64'].map((arch) => `MultiView-Streamer-0.6.0-${arch}.tar.xz`);
    for (const name of ['MultiView-Streamer-Setup.exe', 'MultiView-Streamer.deb', ...small])
      writeFileSync(join(folder, name), 'x');
    publish('0.6.0');
    const { files } = JSON.parse(
      JSON.parse(served['/download/v0.6.0/update.json'] as string).signed,
    );
    expect(Object.keys(files)).toEqual(['arm64', 'x64']);
    expect(Object.values<{ name: string }>(files).every((f) => f.name.endsWith('.zip'))).toBe(true);
  });

  it('says so when the last try did not work', async () => {
    publish('0.6.0');
    mkdirSync(work());
    writeFileSync(join(work(), 'failed'), '');
    const updater = new Updater(options);
    await updater.start();
    expect(updater.info?.status).toBe('failed');
  });
});

describe('trading the app for the new one', () => {
  let folder = '';
  const at = (path: string) => join(folder, path);
  const app = 'Applications/MultiView Streamer.app';
  const work = 'Applications/.multiview-update';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'mv-swap-'));
    for (const [path, content] of [
      [app, 'old'],
      [`${work}/new/MultiView Streamer.app`, 'new'],
      ['bin', ''],
    ] as const) {
      mkdirSync(at(path), { recursive: true });
      if (content) writeFileSync(at(`${path}/version`), content);
    }
    writeFileSync(at('bin/open'), `#!/bin/bash\nprintf '%s\\n' "$@" > '${at('opened')}'\n`);
    chmodSync(at('bin/open'), 0o755);
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const swap = (pid: number | undefined, again: string) =>
    spawn('/bin/bash', ['-c', SWAP, 'update', `${pid}`, at(work), at(app), again, '--flag=a b'], {
      env: { PATH: `${at('bin')}:${process.env.PATH}` },
    });
  const ended = (child: ReturnType<typeof spawn>) =>
    new Promise((done) => child.once('exit', done));
  const version = () => readFileSync(at(`${app}/version`), 'utf8');

  it('waits until the app has quit, then opens the new one as before', async () => {
    const running = spawn('sleep', ['30']);
    const script = swap(running.pid, 'yes');
    await new Promise((done) => setTimeout(done, 500));
    expect(version()).toBe('old');
    running.kill();
    await ended(script);
    expect(version()).toBe('new');
    expect(existsSync(at(work))).toBe(false);
    expect(readFileSync(at('opened'), 'utf8')).toBe(`-n\n${at(app)}\n--args\n--flag=a b\n`);
  });

  it('opens nothing after a normal quit', async () => {
    await ended(swap(2 ** 30, 'no'));
    expect(version()).toBe('new');
    expect(existsSync(at('opened'))).toBe(false);
  });

  it('puts the old one back and leaves a note if the new one is not there', async () => {
    rmSync(at(`${work}/new`), { recursive: true });
    await ended(swap(2 ** 30, 'yes'));
    expect(version()).toBe('old');
    expect(existsSync(at(`${work}/failed`))).toBe(true);
    expect(existsSync(at('opened'))).toBe(true);
  });
});
