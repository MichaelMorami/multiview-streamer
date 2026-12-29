import { compareVersions, isPreview, isVersion } from './version';

/** What the app's own pages show about a newer version. */
export interface UpdateInfo {
  version: string;
  /** Blocked means that this copy of the app is in a place that it cannot change. */
  status: 'available' | 'blocked' | 'downloading' | 'ready' | 'failed';
  /** How much has been downloaded, in percent. */
  percent: number;
}

/** The file with a release's checksums and its signature. Releases without it are not offered. */
export const MANIFEST = 'update.json';

export interface Download {
  name: string;
  size: number;
  sha256: string;
}

/** The signed part of the manifest. */
export interface Manifest {
  version: string;
  /** The oldest macOS that this version runs on. */
  system: string;
  files: Record<string, Download>;
}

/** From GitHub's list of releases, the newest version that this copy may be offered. */
export function newestRelease(list: unknown, current: string, previews: boolean): string | null {
  const versions = (Array.isArray(list) ? list : []).flatMap((release) => {
    const { tag_name, draft, assets } = (release ?? {}) as Record<string, unknown>;
    const version = typeof tag_name === 'string' ? tag_name.replace(/^v/, '') : '';
    const signed = Array.isArray(assets) && assets.some((a) => a?.name === MANIFEST);
    if (draft || !signed || !isVersion(version) || (isPreview(version) && !previews)) return [];
    return compareVersions(version, current) > 0 ? [version] : [];
  });
  return versions.sort(compareVersions).at(-1) ?? null;
}

/** Reads the signed part. Called only after its signature was found to be right. */
export function parseManifest(text: string): Manifest {
  const { version, system, files } = JSON.parse(text) as Manifest;
  // A pattern alone would also let through a number or a list that reads like the right text.
  const matches = (pattern: RegExp, value: unknown) =>
    typeof value === 'string' && pattern.test(value);
  const fine =
    isVersion(version) &&
    matches(/^\d+(\.\d+)*$/, system) &&
    Object.values(files).every(
      ({ name, size, sha256 }) =>
        matches(/^[\w.-]+\.zip$/, name) &&
        Number.isSafeInteger(size) &&
        size > 0 &&
        matches(/^[0-9a-f]{64}$/, sha256),
    );
  if (!fine) throw new Error('The update description is malformed');
  return { version, system, files };
}
