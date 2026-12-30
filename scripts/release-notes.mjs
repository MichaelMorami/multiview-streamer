// Prints one version's section of CHANGELOG.md, and fails when there is none.
// With --short, only the points under "In short", one on each line. That is what installed apps say about it.
import { readFileSync } from 'node:fs';

const version = process.argv[2]?.replace(/^v/, '');
const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
const section = sections.find((s) => s.startsWith(`[${version}]`));
if (!version || !section) {
  console.error(`CHANGELOG.md has no section for ${version}`);
  process.exit(1);
}
if (process.argv[3] === '--short') {
  const part = section.split(/^### /m).find((s) => s.startsWith('In short\n')) ?? '';
  const points = part.split(/^- /m).slice(1);
  console.log(points.map((point) => point.replace(/\s+/g, ' ').trim()).join('\n'));
} else {
  console.log(section.split('\n').slice(1).join('\n').trim());
}
