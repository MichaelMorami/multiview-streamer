import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newestRelease } from '../../src/shared/update';

let folder = '';
const at = (path: string) => join(folder, path);
const write = (path: string, content: string) => {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(path), content);
};
/** Stands in for a program that needs a Mac, the network or an account. */
const fake = (path: string, script: string) => {
  write(path, `#!/bin/bash\n${script}\n`);
  chmodSync(at(path), 0o755);
};
const environment = () => ({
  ...process.env,
  HOME: folder,
  PATH: `${at('bin')}:${process.env.PATH}`,
});

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'mv-release-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it('has something short to tell users about this version', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const news = execFileSync('node', ['scripts/release-notes.mjs', version, '--short'], {
    encoding: 'utf8',
  });
  const points = news.trim().split('\n');
  expect(points.length).toBeLessThanOrEqual(40);
  // The app shows it as plain text, in groups.
  for (const point of points) expect(point).toMatch(/^(New|Better|Fixed): [^*`[\]]{1,120}$/);
});

it('keeps notes only for stable versions, the last alpha or beta and what comes next', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const headings = readFileSync('CHANGELOG.md', 'utf8').match(/^## .*/gm) ?? [];
  const names = headings.map((heading) => /^## \[(.+?)\]/.exec(heading)?.[1] ?? heading);
  expect(names).toContain(version);
  const others = names.filter((name) => name !== version && name !== 'Unreleased');
  expect(others.filter((name) => !/^\d+\.\d+\.\d+$/.test(name))).toEqual([]);
});

// It runs only on a Mac, and Linux is close enough.
describe.skipIf(process.platform === 'win32')('publishing', { timeout: 60_000 }, () => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: at('repo'), encoding: 'utf8', stdio: 'pipe' }).trim();
  const commit = (version: string, subject: string, unreleased = '') => {
    write('repo/package.json', JSON.stringify({ version }));
    const notes = `## [${version}]\n\n### In short\n\n- What\n  ${subject} does\n`;
    write('repo/CHANGELOG.md', `## [Unreleased]\n\n${unreleased}\n${notes}`);
    write(`repo/${subject}`, '');
    git('add', '--all');
    git('commit', '--quiet', '-m', subject);
    git('push', '--quiet', 'origin', 'HEAD');
  };
  const release = (...args: string[]) => {
    const result = spawnSync('bash', ['scripts/release.sh', ...args], {
      cwd: at('repo'),
      encoding: 'utf8',
      env: environment(),
      input: '',
    });
    return { status: result.status, output: result.stdout + result.stderr };
  };
  /** What was published, with its options. */
  const published = () => (existsSync(at('gh.log')) ? readFileSync(at('gh.log'), 'utf8') : '');
  const branchOff = () => {
    git('switch', '--quiet', '-c', 'stable/0.6', 'v0.6.0');
    commit('0.6.1', 'urgent-fix');
    git('switch', '--quiet', 'main');
  };
  const bringToMain = (version: string) => {
    git('merge', '--quiet', '--no-commit', '-X', 'ours', 'stable/0.6');
    commit(version, 'merge-fixes');
  };

  beforeEach(() => {
    // Creates the tag, as GitHub does.
    fake(
      'bin/gh',
      `case "$1 $2" in
        'api repos'*) echo false ;;
        'release create')
          git push --quiet origin "refs/tags/$3"
          echo "$3 $(git rev-parse "$3^{commit}") $*" | sed "s|$HOME|~|g" >> '${at('gh.log')}' ;;
      esac`,
    );
    fake('bin/npm', '');
    fake('bin/plutil', 'echo 13.0');
    for (const name of ['release.sh', 'release-notes.mjs', 'update-key.mjs', 'worklog.mjs']) {
      mkdirSync(at('repo/scripts'), { recursive: true });
      copyFileSync(join('scripts', name), at(`repo/scripts/${name}`));
    }
    fake(
      'repo/scripts/test-mac.sh',
      `mkdir -p "$1/release"
      version=$(node -p 'JSON.parse(fs.readFileSync(process.argv[1])).version' "$1/package.json")
      for arch in arm64 x64; do
        for type in dmg zip; do echo x > "$1/release/MultiView-Streamer-$version-$arch.$type"; done
      done`,
    );
    fake('repo/scripts/test-install.sh', '');
    write('repo/electron-builder.yml', '');
    write('repo/.gitignore', 'release\nrelease.log\n');
    execFileSync('git', ['init', '--quiet', '--bare', at('origin')]);
    git('init', '--quiet', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'commit.gpgsign', 'false');
    git('remote', 'add', 'origin', at('origin'));
    for (const [version, subject] of [
      ['0.6.0', 'stable'],
      ['0.7.0-alpha.1', 'feature'],
    ] as const) {
      commit(version, subject);
      git('tag', `v${version}`);
      git('push', '--quiet', 'origin', `v${version}`);
    }
  }, 60_000);

  it('takes a fix to a stable version from its own branch, without the new features', () => {
    branchOff();
    const { status, output } = release('0.6.1');
    expect(output).toContain('urgent-fix');
    expect(output).not.toContain('feature');
    expect(status).toBe(0);
    expect(published()).toContain(`v0.6.1 ${git('rev-parse', 'origin/stable/0.6')} `);
    expect(published()).not.toMatch(/v0\.6\.1 .*--(prerelease|latest)/);
    const { signed } = JSON.parse(readFileSync(at('repo/release/v0.6.1/update.json'), 'utf8'));
    expect(JSON.parse(signed).news).toEqual(['What urgent-fix does']);
  });

  it('names tests at the end that passed only when repeated', () => {
    const checks = readFileSync(at('repo/scripts/test-mac.sh'), 'utf8');
    commit('0.7.0-alpha.2', 'more');
    expect(release().output).not.toContain('failed once');
    fake('repo/scripts/test-mac.sh', `${checks}\necho 'NOTE: failed once, then passed: a.ts › b'`);
    commit('0.7.0-alpha.3', 'even-more');
    const { status, output } = release();
    expect(status).toBe(0);
    expect(output.trim()).toMatch(
      /failed once and then passed.*\n {2}v0\.7\.0-alpha\.3: a\.ts › b$/,
    );
  });

  it('leaves out what was merged after a version for the next one', () => {
    commit('0.7.0-alpha.1', 'more', '- More');
    expect(release().output).toContain('nothing to publish');
    commit('0.7.0-alpha.2', 'cut');
    commit('0.7.0-alpha.2', 'late-fix');
    const wanted = git('rev-parse', 'HEAD');
    commit('0.7.0-alpha.2', 'next-feature', '- Next feature');
    commit('0.7.0-alpha.2', 'another-one', '- Next feature\n- Another one');
    const { status, output } = release();
    expect(status).toBe(0);
    expect(output).toContain('late-fix');
    expect(output).not.toContain('next-feature');
    expect(published()).toContain(`v0.7.0-alpha.2 ${wanted} `);
  });

  it('refuses a version that forgets notes under "Unreleased"', () => {
    commit('0.7.0-alpha.2', 'cut', '- Forgotten');
    expect(release().output).toContain('v0.7.0-alpha.2 leaves notes under "Unreleased"');
    expect(published()).not.toContain('alpha.2');
  });

  it('can use a number that was taken back before it was published', () => {
    commit('0.7.0-alpha.2', 'too-early');
    commit('0.7.0-alpha.3', 'too-early-again');
    commit('0.7.0-alpha.1', 'taken-back', '- More');
    expect(release().output).toContain('nothing to publish');
    expect(release('0.7.0-alpha.3').output).toContain('nothing to publish');
    commit('0.7.0-alpha.2', 'cut');
    expect(release('0.7.0-alpha.2').status).toBe(0);
    expect(published().trim().split('\n')).toHaveLength(1);
    expect(published()).toContain(`v0.7.0-alpha.2 ${git('rev-parse', 'HEAD')} `);
  });

  it('says which steps a sprint skipped before its stable version, but not for a fix', () => {
    commit('0.7.0', 'done');
    const { output } = release();
    expect(output).toContain('v0.7.0 was never out as a beta');
    expect(output).toContain('v0.7.0 was never out as a release candidate');
    commit('0.7.1', 'fix');
    expect(release().output).not.toContain('NOTE: v');
  });

  it('says when a stable version is not the same app as its last candidate', () => {
    const cut = (version: string) => {
      write('repo/package.json', JSON.stringify({ name: 'app', version }, null, 2));
      write('repo/CHANGELOG.md', `## [${version}]\n\n### In short\n\n- New: Things\n`);
      git('commit', '--quiet', '--all', '-m', `cut ${version}`);
      git('push', '--quiet', 'origin', 'HEAD');
      return release();
    };
    cut('0.8.0-beta.1');
    expect(cut('0.8.0-rc.1').status).toBe(0);
    const same = cut('0.8.0');
    expect(same.status).toBe(0);
    expect(same.output).not.toContain('NOTE: v');

    cut('0.9.0-beta.1');
    cut('0.9.0-rc.1');
    write('repo/feature', 'changed after the candidate');
    expect(cut('0.9.0').output).toContain('v0.9.0 is not the same app as v0.9.0-rc.1');
  });

  it.each(['0.8.0-preview.1', '0.8.0-alpha'])('refuses %s', (version) => {
    commit(version, 'odd');
    expect(release().output).toContain(`${version} is not a version like`);
    expect(published()).toBe('');
  });

  it('publishes nothing from a fix branch unless its version is named', () => {
    branchOff();
    expect(release().output).toContain('nothing to publish');
    expect(release('0.6.2').output).toContain('not on stable/0.6');
    expect(published()).not.toContain('0.6.1');
  });

  it('takes a fix from main while no new features are there', () => {
    git('reset', '--quiet', '--hard', 'v0.6.0');
    git('push', '--quiet', '--force', 'origin', 'main');
    commit('0.6.1', 'fix');
    expect(release('0.6.1').status).toBe(0);
    expect(published()).toContain(`v0.6.1 ${git('rev-parse', 'main')} `);
  });

  it('refuses an alpha that lacks the fixes in the stable version', () => {
    branchOff();
    expect(release('0.6.1').status).toBe(0);
    commit('0.7.0-alpha.2', 'more');
    const refused = release();
    expect(refused.status).toBe(1);
    expect(refused.output).toContain('v0.7.0-alpha.2 lacks the fixes in v0.6.1');
    expect(published()).not.toContain('alpha.2');

    bringToMain('0.7.0-alpha.2');
    expect(release().status).toBe(0);
    expect(published()).toMatch(/v0\.7\.0-alpha\.2 .*--prerelease/);
  });

  it('does not call a fix to an older version the latest one', () => {
    commit('0.7.0', 'done');
    expect(release().status).toBe(0);
    branchOff();
    expect(release('0.6.1').status).toBe(0);
    expect(published()).toMatch(/v0\.6\.1 .*--latest=false/);
  });
});

it('remembers which tests failed, also across runs that stop early', async () => {
  vi.stubEnv('MV_FAILED_TESTS', at('failed'));
  vi.stubEnv('MV_REPEATED_TESTS', at('repeated'));
  // @ts-expect-error A plain script, without types.
  const { default: FailedTests } = await import('../../scripts/failed-tests.mjs');
  /** One run, with the outcome of each test. The ones that an early stop left out are "skipped". */
  const run = (outcomes: Record<string, string>) => {
    const tests = Object.entries(outcomes).map(([title, outcome]) => ({
      titlePath: () => ['', '', 'app.test.ts', 'group', title],
      outcome: () => outcome,
      expectedStatus: title === 'not here' ? 'skipped' : 'passed',
    }));
    const reporter = new FailedTests();
    reporter.onBegin(null, { allTests: () => tests });
    reporter.onEnd();
    return readFileSync(at('failed'), 'utf8');
  };
  const line = (title: string) => `app.test.ts › group › ${title}\n`;
  const rest = { 'not here': 'skipped' };

  expect(run({ ...rest, a: 'unexpected', b: 'unexpected', c: 'skipped' })).toBe(
    line('a') + line('b'),
  );
  expect(run({ a: 'unexpected', b: 'skipped' })).toBe(line('a') + line('b'));
  expect(run({ a: 'expected', b: 'flaky' })).toBe('');
  expect(readFileSync(at('repeated'), 'utf8')).toBe(line('b'));
  vi.unstubAllEnvs();
});

describe('with a fix to the stable version beside alphas', () => {
  // GitHub lists by date.
  const tags = ['0.6.1', '0.7.0-alpha.10', '0.7.0-alpha.9', '0.6.0', '0.6.0-beta.1'];
  const list = tags.map((version) => ({
    tag_name: `v${version}`,
    draft: false,
    assets: [{ name: 'update.json' }],
  }));

  it('the app offers the fix to stable users, and never an older version to alpha users', () => {
    expect(newestRelease(list, '0.6.0', 'stable')).toBe('0.6.1');
    expect(newestRelease(list, '0.7.0-alpha.9', 'alpha')).toBe('0.7.0-alpha.10');
    expect(newestRelease(list, '0.7.0-alpha.10', 'alpha')).toBeNull();
  });

  // It is a script for the Mac, but finding the version works anywhere that has Perl.
  it.skipIf(process.platform === 'win32').each([
    ['the newest stable version, not a newer alpha', tags, '', '0.6.1'],
    ['no beta or candidate either', ['0.8.0-rc.1', '0.8.0-beta.2', '0.7.0'], '', '0.7.0'],
    ['the highest number, not the latest date', ['0.9.1', '0.10.0', '0.9.0'], '', '0.10.0'],
    ['the version that is named', tags, '0.6.0', '0.6.0'],
    ['an alpha that is named', tags, '0.7.0-alpha.9', '0.7.0-alpha.9'],
  ])('the install command takes %s', (_, versions, wanted, expected) => {
    const releases = versions.map((version) => ({
      tag_name: `v${version}`,
      draft: false,
      assets: ['arm64', 'x64'].map((arch) => ({
        name: `MultiView-Streamer-${version}-${arch}.zip`,
        browser_download_url: 'https://example.com/app.zip',
        digest: 'sha256:0',
      })),
    }));
    write('releases.json', JSON.stringify(releases));
    fake('bin/uname', 'echo Darwin');
    fake('bin/sysctl', 'echo 1');
    fake('bin/pgrep', 'exit 1');
    // Gives the list, and fails for the app itself.
    fake('bin/curl', `[[ "$*" = *api.github.com* ]] && cp '${at('releases.json')}' "\${@: -1}"`);
    const { stdout } = spawnSync('bash', ['scripts/install-mac.sh', wanted, at('Applications')], {
      encoding: 'utf8',
      env: environment(),
    });
    expect(stdout).toContain(`Downloading v${expected} (arm64)`);
  });
});
