# How we work

1. **Issue.** Features and bugs start as an issue that says what the user gets. Proposals live there too, not in `docs/`.
   [Fill in its fields](#planning-a-sprint) when you open it.
2. **Branch and pull request.** One topic each. Nothing goes straight to `main`.
3. **Checks.** CI must pass before merging. It also fails for code, files and dependencies that nothing uses, and for new
   packages with a serious known weakness. Changes to nothing but text skip the app's tests.
   A fixed bug gets a test that failed before the fix.
   A change that users or developers notice also updates the [README](README.md) and [docs](docs), pictures included.
   What users notice gets a line under **Unreleased** in the [changelog](CHANGELOG.md), and no version number.
4. **Merge commit**, so that each commit keeps its [work log](docs/worklog.md) lines.

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`,
`fix:`, `docs:`, `test:`, `ci:`, `chore:`.

## Planning a sprint

Every issue is in the [project](https://github.com/MichaelMorami?tab=projects) and has these:

| Field         | When                         | What                                                                                  |
| ------------- | ---------------------------- | ------------------------------------------------------------------------------------- |
| Type          | When it is opened            | Bug: something broken. Feature: something users get. Task: the rest, such as research |
| Label         | When it is opened            | One or two: what it is about                                                          |
| Relationships | When it is opened, if any    | Parent: part of a larger issue. Blocked by: cannot be finished before another one     |
| Estimate      | Before it goes into a sprint | Its size in points, from the table below                                              |
| Milestone     | When it goes into a sprint   | The version that the sprint ends as. Ideas that nobody has planned have none          |
| Minutes       | After the sprint             | The time it took, breaks left out. A script fills it in                               |

A pull request names its issue with `Closes #1`, or with `Part of #1` if more is to come. The time is measured from that.

**A point is about 15 minutes of our time**, reading, testing and thinking included:

| Points | Time         | Finished issues of that size                                               |
| ------ | ------------ | -------------------------------------------------------------------------- |
| 1      | 15 minutes   | Favourite sites (#5), swapping streams (#3)                                |
| 2      | half an hour | Greyed out buttons (#88), site icons (#93), a YouTube fix (#120)           |
| 3      | 45 minutes   | Full-height columns (#42), volume for each stream (#7)                     |
| 5      | 1¼ hours     | Stats panel (#40), several screens (#37), back and forward (#80)           |
| 8      | 2 hours      | Windows and Linux (#13), the toolbar redesign (#48). Split anything larger |

`node scripts/planning.mjs time` measures finished issues from the times of their commits, comments and pull requests. A silence of more
than 30 minutes is a break. It counts as 10 minutes, for getting back into it, and so does the last look after the merge. So it does not
matter if an issue rests for a week. It is an estimate: a conversation that left no trace on GitHub is not in it, and two issues that were
worked on at the same time both count in full.

**After every sprint:**

1. Run `node scripts/planning.mjs time --save`, which fills in the minutes, and `npm run velocity`.
2. Look at "took / estimate". At 1.3, issues took 30% longer than planned. If two sprints in a row are off in the same direction by more
   than 20%, correct the estimates of the open issues by that much, and change the examples above. The 15 minutes stay, so that sprints
   can be compared.
3. Plan the next sprint with no more points than were done in the last ones. To get a date, divide the hours by those you have in a week.

Do not change an estimate once the work has begun, or it says nothing about how well we estimate. Issues finished before
2026-12-31 have minutes, and no estimate, because nobody made one.

`node scripts/planning.mjs setup` makes the fields and the project, and adds issues that are missing there. The owner runs it.

## License of contributions

The app is under the [GPL, version 3 only](LICENSE). Its owner, MichaelMorami, may later also offer it under
other terms, sell it or stop publishing its source. That needs the right to use every part of it that way,
so outside code is merged only after its author writes this in the pull request:

> I wrote this contribution, or have the right to submit it under these terms. I keep my copyright. I give
> MichaelMorami, and whoever takes over the project from them, a perpetual, worldwide, non-exclusive, royalty-free,
> irrevocable license to use, copy, change, publish, distribute, sublicense and sell it, under any license,
> open source or not, including any patent rights of mine that it needs. I provide it without warranty.

What is already published under the GPL stays available under it. Do not copy in code from elsewhere
without saying where it is from and what its license is: other people's GPL code would take that right away.
Issues and ideas need no agreement.

## Releases

We work in sprints. Before one starts, we agree on what goes into it and on the version it ends as. Then:

1. **Build.** Each piece is tried out from its branch and merged when a spot test went well. Nothing is published yet.
2. **Alpha**, once everything is in: for a few people who like to try unfinished things, to find what is plainly wrong. If the
   sprint already looks solid, skip it and start with the beta.
3. **Beta**, for a larger group on real matches. From here on, only fixes go in. When it comes out, we agree on the day that
   the test ends, and collect the bugs as issues until then. Then every urgent one is fixed, and the others go on the list for the next
   sprint.
4. **Release candidate**, with those fixes: what we would give to everyone. We use it for a few days, to see that the fixes broke nothing.
   If an urgent bug shows up, it is fixed and the next candidate comes out.
5. **Stable**, for everyone: the last candidate with nothing changed but the version and the notes.

One of each is the rule, so it is `0.8.0-alpha.1`, `0.8.0-beta.1`, `0.8.0-rc.1` and `0.8.0`. Another alpha or beta comes out only if
the first was too broken to use. To try a single piece, use a copy of its branch, not an alpha.

If somebody ever needs a feature early, that is a **preview**, and not an alpha. There was none yet, and the release script refuses
them: apps up to 0.7.0-alpha.4 would take `0.8.0-preview.1` for newer than the beta and offer it to everyone who tries out betas. So
settle first how it gets to the one who needs it.

Versions follow [Semantic Versioning](https://semver.org):

| Version           | Example         | When                                                                             |
| ----------------- | --------------- | -------------------------------------------------------------------------------- |
| Patch             | `0.6.1`         | A sprint with only fixes, or an [urgent fix](#an-urgent-fix)                     |
| Minor             | `0.7.0`         | A sprint with anything new. Before 1.0 it may also break things                  |
| Major             | `1.0.0`         | First: solid enough to give to friends. Later: a breaking change                 |
| Alpha             | `0.8.0-alpha.1` | The sprint is built, and a few people try it. Can be skipped                     |
| Beta              | `0.8.0-beta.1`  | Only fixes from here on. A larger group uses it                                  |
| Release candidate | `0.8.0-rc.1`    | The urgent bugs are fixed. Becomes the stable version if nothing urgent is found |

- A version gets its number when it is about to be published, never earlier. So no numbers are skipped.
- Work for the next sprint merges only after the stable version is on `main`. Otherwise it would become part of it.
- If something new joins a sprint that was planned as a patch, the sprint ends as a minor version instead.
- A published version is never renamed, moved or reused. A mistake gets a new number.

### Publishing a version

1. In a pull request, set the version with `npm version <x.y.z> --no-git-tag-version` and move everything under
   **Unreleased** in [CHANGELOG.md](CHANGELOG.md) into the version's section.
   - The sprint has one section. The alpha starts it, and the later versions add to it and rename it. So
     it always says what is new since the last stable version, and no early versions pile up. Leave out fixes for
     bugs that no stable version had.
   - It starts with **In short**: points that begin with `New:`, `Better:` or `Fixed:`, each up to 120 characters. Installed
     apps list them beside the Update button, so write for people who watch, not for developers.
   - It ends with **Broken or limited**, even if that says "nothing known".
2. Merge it.
3. On a Mac with Apple silicon, run `git checkout main && git pull && npm run release`. It needs the
   [GitHub CLI](https://cli.github.com), signed in.
4. Read the changes that it lists, and say yes. Installed apps trust what you publish.
5. After a stable version, the pages of its alphas, betas and candidates can go, so that people find the right file:
   `gh release delete <tag>`. That cannot be undone, but the tag stays, and with it the source. Never delete the page of the
   newest version, or of a stable one: apps update from the first, and people go back to the second.

What is merged later, with notes under **Unreleased**, waits for the next version. A fix that this version still needs
before it is out has its notes in the version's own section.

The script then:

1. repeats all checks and packages the app for both kinds of Mac, Windows and Linux;
2. tags the commit and publishes it with its notes and the work log;
3. installs the published Mac version in a temporary folder and checks that it opens. Your own copy can stay open;
4. waits a few minutes for GitHub to do the same with the Windows and Linux installers;
5. offers the version to installed apps.

- **If it stops**, the details are in `release.log`. If only step 3 or 4 fails, the version is already out: do not
  install it, and publish the fix under a new number.
- **If a test fails**, it is repeated once, right away. If it fails again, everything stops there, and the next try starts
  with that test. If it passes, the release goes on and names the test at the end. One that keeps coming back needs a
  fix. `npm run test:mac` does the same. CI runs all tests to the end and repeats none.
- `npm run release 0.8.0-beta.1` publishes just that version.
- It refuses a version that lacks the fixes in the newest stable one, or that leaves notes under **Unreleased**.
- It says so when a sprint is about to end without a beta or a release candidate, or with an app that differs from the last
  candidate.
- `npm run test:install` repeats step 3, for the newest stable version or the one you name.

GitHub shows alphas, betas and release candidates as pre-releases. Installed apps offer betas and candidates only to those who chose
them in the menu, and alphas only to testers. To make someone a tester, send them the link to the alpha's page, and nothing else is
needed: whoever installs an alpha gets the next ones as updates. Do not link to alphas in public.

### An urgent fix

A bug in the stable version that cannot wait for the sprint gets a patch of its own. While `main` has nothing newer than the
stable version, that is an ordinary release. Otherwise the fix goes on a branch without the sprint's work. For a
bug in `0.6.0`:

1. Make the branch, if an earlier fix has not: `git push origin 'v0.6.0^{commit}:refs/heads/stable/0.6'`. It has the
   same protection as `main`, and stays.
2. Fix the bug in a pull request into `stable/0.6`, with version `0.6.1` and its notes in the changelog.
3. On the Mac, run `git checkout main && git pull && npm run release 0.6.1`. The script finds the branch.
4. Bring the fix to `main`, in a pull request from a new branch: `git merge origin/stable/0.6`. Where the two differ, keep
   the version of `main` and the notes of both. Until then the script publishes no further alpha or beta.

People on the stable version are offered `0.6.1`, and people on an alpha get the fix with the next one. If they cannot wait, publish another alpha or beta. Only the newest
stable version gets fixes. If the sprint was itself going to end as `0.6.1`, it now ends as `0.6.2`.

The first release makes the key that updates are signed with, in
`~/.config/multiview-streamer/update-key.pem`. Keep a copy somewhere safe and offline, and never in this repository.
[security.md](docs/security.md#updates) says what happens without it.

## Dependencies

The libraries and the browser engine are inside the app, so users get their fixes only with a new version.

- Dependabot opens a pull request for a new Electron within a day, and for everything else after a week.
- If Electron's notes mention a security fix, publish it within a few days, by itself if nothing else is
  ready: set a new version, and write "Browser engine updated" in the changelog. A new major version of
  Electron also gets `npm run test:mac` before merging.
- Packages run no code of their own while they are installed (`.npmrc`). None of ours needs to.
- `overrides` in `package.json` gives electron-builder 26 newer versions of three tools, because the ones it asks for have
  known weaknesses. Remove them with electron-builder 27, which needs none of them.
- Electron supports its latest three major versions. Never publish with an older one.
- `npm run release` says so when it packages an Electron that is not the newest.

Run `npm run test:mac` before merging anything that touches windows, menus, packaging or Electron's
version. App windows open and close by themselves for about a minute.

## Settings on GitHub

[`scripts/repo-settings.sh`](scripts/repo-settings.sh) sets them and checks that they took. Change them there, in a pull
request, and then run it as the owner. `scripts/repo-settings.sh --check` only compares.

- `main` and the `stable/` branches change only through pull requests with a green "CI passed" and no new serious finding from
  CodeQL. That holds for the owner too.
- The tag of a version can never be moved or deleted.
- Workflows can only read, and use only GitHub's own actions, each in an exact version. A stranger's pull request runs
  nothing before the owner allows it.
- GitHub refuses pushes with a password or key in them.
- Immutable releases stay off: `update.json` is added to a release only after its installers were tested, and GitHub would
  refuse that. Updates are safe from swapped files anyway, because they are [signed](docs/security.md#updates).
