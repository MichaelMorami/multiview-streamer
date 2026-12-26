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
2. After merging, tag that commit `v<x.y.z>` and push the tag. The release workflow builds the Mac
   app and publishes it with those notes and the work log.
