// Prints one version's section of CHANGELOG.md, and fails when there is none.
import { readFileSync } from 'node:fs';

const version = process.argv[2]?.replace(/^v/, '');
const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m);
const section = sections.find((s) => s.startsWith(`[${version}]`));
if (!version || !section) {
  console.error(`CHANGELOG.md has no section for ${version}`);
  process.exit(1);
}
console.log(section.split('\n').slice(1).join('\n').trim());
