import { execFile, spawn } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { constants, createWriteStream, existsSync } from 'node:fs';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { type Channel, gets } from '../shared/channel';
import {
  type Build,
  buildFor,
  type Download,
  MANIFEST,
  type Manifest,
  newestRelease,
  parseManifest,
  type UpdateInfo,
} from '../shared/update';
import { isAtLeast } from '../shared/version';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const APP_NAME = 'MultiView Streamer.app';
const INSTALLER = 'setup.exe';
const run = promisify(execFile);

/**
 * Trades the app for the new one after it has quit, and puts the old one back if that fails. It runs
 * outside the app, because a running app still reads from its own files.
 * Arguments: process, work folder, app, "yes" to open it again, and what to open it with.
 */
export const SWAP = `
pid=$1 work=$2 app=$3 again=$4
shift 4
tries=0
while kill -0 "$pid" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 150 ] || exit 1
  sleep 0.2
done
finish() {
  if [ -e "$work/old.app" ] && [ ! -e "$app" ]; then mv "$work/old.app" "$app"; fi
  if [ "$swapped" = yes ]; then rm -rf "$work"; else rm -rf "$work"/*; touch "$work/failed"; fi
}
swapped=no
trap finish EXIT
trap 'exit 1' HUP INT TERM
if mv "$app" "$work/old.app" && mv "$work/new/${APP_NAME}" "$app"; then swapped=yes; fi
trap - EXIT
finish
if [ "$again" = yes ]; then open -n "$app" --args "$@"; fi
`;

export interface UpdaterOptions {
  /** The public half of the key that releases are signed with. */
  key: string;
  /** The address of the list of releases, and the one that their files are under. */
  list: string;
  files: string;
  version: string;
  platform: string;
  arch: string;
  /** The version of the system. */
  system: string;
  /** The app on disk: on macOS the app itself, on Windows its folder. */
  bundle: string;
  channel: () => Channel;
  changed: () => void;
  unpack?: (archive: string, folder: string) => Promise<void>;
}

/** Unlike a browser, these tools and this app leave no download mark, which can freeze the app. */
async function unpackApp(archive: string, folder: string): Promise<void> {
  await mkdir(folder);
  if (archive.endsWith('.zip')) await run('/usr/bin/ditto', ['-x', '-k', archive, folder]);
  else await run('/usr/bin/tar', ['-xf', archive, '-C', folder]);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', join(folder, APP_NAME)]);
}

/** Finds newer versions, and installs one when the user asks. See "Updates" in docs/security.md. */
export class Updater {
  info: UpdateInfo | null = null;
  private manifest: Manifest | undefined;
  private build: Build | null = null;
  private failedBefore = false;
  /** The version whose Windows installer is left from before. If it is still on offer, that has failed. */
  private leftover = '';
  private readonly work: string;

  constructor(private readonly options: UpdaterOptions) {
    // Beside the app, so that putting the new one in place is only a rename.
    this.work = join(dirname(options.bundle), '.multiview-update');
  }

  async start(): Promise<void> {
    setInterval(() => void this.check(), CHECK_EVERY_MS).unref();
    this.failedBefore = existsSync(join(this.work, 'failed'));
    this.leftover = await readFile(join(this.work, 'version'), 'utf8').catch(() => '');
    await rm(this.work, { recursive: true, force: true }).catch(() => {});
    await this.check();
  }

  /** False if it could not find out. */
  async check(): Promise<boolean> {
    if (this.info?.status === 'downloading') return true;
    if (this.info && !this.isWanted(this.info.version)) await this.drop();
    if (this.info?.status === 'ready') return true;
    try {
      const { list, version, channel } = this.options;
      const newest = newestRelease(JSON.parse(await this.text(list)), version, channel());
      const manifest = newest ? await this.readManifest(newest) : undefined;
      // The user can choose another channel in the meantime.
      if (manifest && !this.isWanted(manifest.version)) return this.check();
      this.manifest = manifest;
      this.build = this.manifest ? buildFor(this.manifest, this.options.platform) : null;
      // An update that needs a newer system would leave the user with an app that does not open.
      if (!this.build || !isAtLeast(this.options.system, this.build.system)) {
        this.manifest = undefined;
      }
      if (this.manifest) {
        const failed = this.failedBefore || this.leftover === this.manifest.version;
        this.set(!(await this.isFree()) ? 'blocked' : failed ? 'failed' : 'available');
      } else {
        this.info = null;
        this.options.changed();
      }
      return true;
    } catch (error) {
      console.error('Could not look for updates:', error);
      return false;
    }
  }

  async download(): Promise<void> {
    const file = this.build?.files[this.options.arch];
    if (!this.info || !this.manifest || !['available', 'failed'].includes(this.info.status)) return;
    this.set('downloading');
    try {
      if (!file) throw new Error(`There is no file for ${this.options.arch}`);
      await rm(this.work, { recursive: true, force: true });
      await mkdir(this.work, { mode: 0o700 });
      const url = `${this.options.files}/v${this.manifest.version}/${file.name}`;
      if (this.options.platform === 'win32') {
        await this.fetchFile(url, file, join(this.work, INSTALLER));
        await writeFile(join(this.work, 'version'), this.manifest.version);
      } else {
        const archive = join(this.work, file.name);
        await this.fetchFile(url, file, archive);
        await (this.options.unpack ?? unpackApp)(archive, join(this.work, 'new'));
        await rm(archive);
      }
      this.set('ready');
      if (!this.isWanted(this.manifest.version)) await this.check();
    } catch (error) {
      console.error('Could not get the update:', error);
      await rm(this.work, { recursive: true, force: true }).catch(() => {});
      this.set('failed');
    }
  }

  /** Called while the app quits. The new version takes its place as soon as it is gone. */
  install(reopen: boolean, args: string[]): void {
    if (this.info?.status !== 'ready') return;
    if (this.options.platform === 'win32') {
      // The installer waits for the app to quit, and shows nothing.
      const flags = ['--updated', '/S', ...(reopen ? ['--force-run'] : [])];
      const options = { detached: true, stdio: 'ignore', cwd: dirname(this.work) } as const;
      spawn(join(this.work, INSTALLER), flags, options).unref();
      return;
    }
    const again = reopen ? 'yes' : 'no';
    spawn(
      '/bin/bash',
      ['-c', SWAP, 'update', `${process.pid}`, this.work, this.options.bundle, again, ...args],
      { detached: true, stdio: 'ignore', cwd: '/' },
    ).unref();
  }

  private isWanted(version: string): boolean {
    return gets(this.options.channel(), version);
  }

  /** Forgets a version that the user no longer wants. If it was ready, it would install itself at the next quit. */
  private async drop(): Promise<void> {
    this.info = null;
    this.manifest = undefined;
    this.options.changed();
    await rm(this.work, { recursive: true, force: true }).catch(() => {});
  }

  /** Whether this copy can be replaced. On Linux that takes an administrator, so the app leaves it to the system. */
  private async isFree(): Promise<boolean> {
    const { platform, bundle } = this.options;
    if (platform === 'linux') return false;
    try {
      for (const path of [dirname(bundle), bundle]) await access(path, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  private set(status: UpdateInfo['status'], percent = 0): void {
    if (!this.manifest) return;
    const { version, news } = this.manifest;
    this.info = { version, status, percent, news };
    this.options.changed();
  }

  private async text(url: string): Promise<string> {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.text();
  }

  /** Accepts only what was signed with our key, for exactly this version. */
  private async readManifest(version: string): Promise<Manifest> {
    const { key, files } = this.options;
    const { signed, signature } = JSON.parse(await this.text(`${files}/v${version}/${MANIFEST}`));
    const ours = verify(
      null,
      Buffer.from(String(signed)),
      createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }),
      Buffer.from(String(signature), 'base64'),
    );
    if (!ours) throw new Error(`The signature of ${version} is wrong`);
    const manifest = parseManifest(signed);
    // Otherwise an old version with a known weakness could be passed off as a new one.
    if (manifest.version !== version) throw new Error(`${version} is really ${manifest.version}`);
    return manifest;
  }

  private async fetchFile(url: string, file: Download, to: string): Promise<void> {
    const response = await fetch(url, { signal: AbortSignal.timeout(60 * 60 * 1000) });
    if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform: (chunk: Buffer, _encoding, done) => {
        size += chunk.length;
        if (size > file.size) return done(new Error('The download is too long'));
        hash.update(chunk);
        const percent = Math.floor((size / file.size) * 100);
        if (percent !== this.info?.percent) this.set('downloading', percent);
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(to));
    if (size !== file.size || hash.digest('hex') !== file.sha256) {
      throw new Error('The download does not match its checksum');
    }
  }
}
