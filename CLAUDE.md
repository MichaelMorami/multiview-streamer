# Working in this repository

- Read `docs/principles.md` before proposing features, `docs/design.md` before changing structure,
  and `docs/security.md` before touching `src/main/tile.ts`, permissions or IPC. Keep them true.
- Follow `CONTRIBUTING.md`: issue, branch, pull request, green CI, merge commit.
- Run `node scripts/worklog.mjs start <ISO time the work began, thinking included>` and put the output of
  `node scripts/worklog.mjs trailers` in the commit message. Never guess token counts.
- No paid services, and no code that depends on one streaming site.
- `npm run check` and `npm run test:e2e` must pass. On Linux run the latter under `xvfb-run`.
- This repository is public: no personal details, private links or tokens.
