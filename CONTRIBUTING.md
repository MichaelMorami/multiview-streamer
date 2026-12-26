# How we work

1. **Issue.** Features and bugs start as an issue that says what the user gets.
2. **Branch and pull request.** One topic each. Nothing goes straight to `main`.
3. **Checks.** CI must pass before merging. A fixed bug gets a test that failed before the fix.
4. **Merge commit**, so that each commit keeps its [work log](docs/worklog.md) lines.

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`,
`fix:`, `docs:`, `test:`, `ci:`, `chore:`.

## Releases

Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a minor version adds
features and may break things, and a patch only fixes them.

1. In a pull request, set the version with `npm version <x.y.z> --no-git-tag-version` and move the
   notes in [CHANGELOG.md](CHANGELOG.md) under it. Every release has a **Broken or limited**
   section, even if it says "nothing known".
2. Merge it, then on a Mac with Apple silicon run `git checkout main && git pull && npm run release`.
   For each version on `main` that is not out yet, oldest first, it repeats all checks, packages the
   app for both kinds of Mac, and only then tags the commit and publishes it with those notes and
   the work log. `npm run release 0.3.0` does just that one. It needs the
   [GitHub CLI](https://cli.github.com), signed in. If it stops, the details are in `release.log`.

A new feature first goes out by itself as an alpha, such as `0.4.0-alpha.1`, and becomes part of a
stable version after it has been used. GitHub shows these as pre-releases.

Run `npm run test:mac` before merging anything that touches windows, menus, packaging or Electron's
version. App windows open and close by themselves for about a minute.
