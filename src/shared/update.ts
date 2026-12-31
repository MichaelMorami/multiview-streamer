import { type Channel, gets } from './channel';
import { compareVersions, isVersion } from './version';

export const NEWS_KINDS = ['New', 'Better', 'Fixed'] as const;

interface News {
  kind: (typeof NEWS_KINDS)[number];
  text: string;
}

/** What the app's own pages show about a newer version. */
export interface UpdateInfo {
  version: string;
  /** Blocked means that this copy of the app cannot replace itself. */
  status: 'available' | 'blocked' | 'downloading' | 'ready' | 'failed';
  /** How much has been downloaded, in percent. */
  percent: number;
  /** What is new, for users. Empty if the version does not say. */
  news: News[];
}

/** The file with a release's checksums and its signature. Releases without it are not offered. */
export const MANIFEST = 'update.json';

export interface Download {
  name: string;
  size: number;
  sha256: string;
}

/** What a version has for one system. */
export interface Build {
  /** The oldest version of the system that it runs on. */
  system: string;
  /** By processor. */
  files: Record<string, Download>;
}

/** The signed part of the manifest. At the top are zips for macOS, the only thing that versions up to 0.5.0 accept. */
export interface Manifest extends Build {
  version: string;
  /** Since 0.7.0. */
  news: News[];
  systems: { darwin?: Build; win32?: Build; linux?: Build };
}

/** Null if the version is not for this system. */
export function buildFor(manifest: Manifest, platform: string): Build | null {
  if (platform === 'darwin') return manifest.systems.darwin ?? manifest;
  if (platform === 'win32' || platform === 'linux') return manifest.systems[platform] ?? null;
  return null;
}

/** From GitHub's list of releases, the newest version that this copy may be offered. */
export function newestRelease(list: unknown, current: string, channel: Channel): string | null {
  const versions = (Array.isArray(list) ? list : []).flatMap((release) => {
    const { tag_name, draft, assets } = (release ?? {}) as Record<string, unknown>;
    const version = typeof tag_name === 'string' ? tag_name.replace(/^v/, '') : '';
    const signed = Array.isArray(assets) && assets.some((a) => a?.name === MANIFEST);
    if (draft || !signed || !gets(channel, version)) return [];
    return compareVersions(version, current) > 0 ? [version] : [];
  });
  return versions.sort(compareVersions).at(-1) ?? null;
}

/** A pattern alone would also let through a number or a list that reads like the right text. */
const matches = (pattern: RegExp, value: unknown) =>
  typeof value === 'string' && pattern.test(value);

function isBuild({ system, files }: Build, names: RegExp): boolean {
  return (
    matches(/^\d+(\.\d+)*$/, system) &&
    Object.values(files).every(
      ({ name, size, sha256 }) =>
        matches(names, name) &&
        Number.isSafeInteger(size) &&
        size > 0 &&
        matches(/^[0-9a-f]{64}$/, sha256),
    )
  );
}

const MAX_NEWS = 40;
const NEWS_LINE = new RegExp(`^(${NEWS_KINDS.join('|')}): (\\P{C}{1,200})$`, 'u');

/** Reads lines like "Fixed: …". Odd ones are left out, because they must not keep anyone from an update. */
function parseNews(raw: unknown): News[] {
  const lines = Array.isArray(raw) ? raw : [];
  return lines
    .flatMap((line) => {
      const [, kind, text] = (typeof line === 'string' && NEWS_LINE.exec(line)) || [];
      return kind && text?.trim() ? [{ kind: kind as News['kind'], text }] : [];
    })
    .slice(0, MAX_NEWS);
}

/** Reads the signed part. Called only after its signature was found to be right. */
export function parseManifest(text: string): Manifest {
  const { version, system, files, news, systems = {} } = JSON.parse(text) as Manifest;
  const { darwin, win32, linux } = systems;
  const fine =
    isVersion(version) &&
    isBuild({ system, files }, /^[\w.-]+\.zip$/) &&
    (!darwin || isBuild(darwin, /^[\w.-]+\.tar\.xz$/)) &&
    (!win32 || isBuild(win32, /^[\w.-]+\.exe$/)) &&
    (!linux || isBuild(linux, /^[\w.-]+\.deb$/));
  if (!fine) throw new Error('The update description is malformed');
  return { version, system, files, news: parseNews(news), systems: { darwin, win32, linux } };
}
