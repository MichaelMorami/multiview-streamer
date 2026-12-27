// Work log kept in git itself. See docs/worklog.md.
//   start [time]     begin timing a piece of work, now or at an earlier ISO time
//   trailers [n]     print the commit trailers for the time since start (n = tokens, if known)
//   report           print every commit as CSV
//   summary <tag>    print totals for the commits that are new in a tag
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const [command, argument] = process.argv.slice(2);
const marker = () => git('rev-parse', '--git-path', 'worklog-start');
const now = () => Math.floor(Date.now() / 1000);

function commits(range) {
  const format =
    '%x1e%h%x1f%aI%x1f%(trailers:key=Work-Seconds,valueonly,separator=%x2C)%x1f%(trailers:key=Tokens,valueonly,separator=%x2C)%x1f%s%x1f';
  return git('log', '--no-merges', '--reverse', '--numstat', `--format=${format}`, range)
    .split('\x1e')
    .slice(1)
    .map((entry) => {
      const [hash, date, seconds, tokens, subject, stats = ''] = entry.split('\x1f');
      const lines = stats
        .trim()
        .split('\n')
        .filter((l) => l && !l.endsWith('package-lock.json'));
      const sum = (i) => lines.reduce((n, l) => n + (Number(l.split('\t')[i]) || 0), 0);
      return { hash, date, seconds, tokens, subject, added: sum(0), removed: sum(1) };
    });
}

function releaseOf(hash) {
  try {
    return git('describe', '--tags', '--contains', '--match', 'v*', hash).replace(/[~^].*/, '');
  } catch {
    return 'unreleased';
  }
}

if (command === 'start') {
  const time = argument ? Math.floor(Date.parse(argument) / 1000) : now();
  if (!(time <= now())) throw new Error(`Not a past time: ${argument}`);
  writeFileSync(marker(), String(time));
} else if (command === 'trailers') {
  const seconds = now() - Number(readFileSync(marker(), 'utf8'));
  console.log(`Work-Seconds: ${seconds}`);
  if (argument) console.log(`Tokens: ${argument}`);
} else if (command === 'report') {
  console.log('release,commit,date,work_seconds,tokens,lines_added,lines_removed,subject');
  for (const c of commits('HEAD')) {
    const subject = `"${c.subject.replaceAll('"', '""')}"`;
    console.log(
      [releaseOf(c.hash), c.hash, c.date, c.seconds, c.tokens, c.added, c.removed, subject].join(),
    );
  }
} else if (command === 'summary' && argument) {
  let range = argument;
  // A stable version counts from the last stable one, so it includes its alphas and betas.
  const skip = argument.includes('-') ? [] : ['--exclude', 'v*-*'];
  try {
    range = `${git('describe', '--tags', '--abbrev=0', '--match', 'v*', ...skip, `${argument}^`)}..${argument}`;
  } catch {
    // The first release covers everything before it.
  }
  const list = commits(range);
  const total = list.reduce((n, c) => n + (Number(c.seconds) || 0), 0);
  const added = list.reduce((n, c) => n + c.added, 0);
  const removed = list.reduce((n, c) => n + c.removed, 0);
  console.log(
    `${list.length} commits, ${Math.round(total / 60)} minutes of recorded work, +${added} −${removed} lines.`,
  );
} else {
  console.error('Usage: worklog.mjs start [time] | trailers [tokens] | report | summary <tag>');
  process.exit(1);
}
