# Work log

Every commit records how long it took, in its own message, so the log cannot drift from the code:

```
Work-Seconds: 540
Tokens: 12000
```

- `Work-Seconds` is wall-clock time from starting that piece of work to committing it.
- `Tokens` is AI usage. It is left out when the tool that did the work cannot see its own usage,
  which is the case for the first releases. Blank means "not measured", not zero.

```sh
node scripts/worklog.mjs start [time]     # when starting, or the ISO time the work began
node scripts/worklog.mjs trailers [n]     # paste the output at the end of the commit message
npm run worklog > worklog.csv             # every commit: release, time, lines, subject
node scripts/worklog.mjs summary v0.1.0   # totals for one release (a stable one includes its alphas)
```

Each GitHub release shows its totals and has the full `worklog.csv` attached.

Known gap: the last four `ci:` commits in v0.1.0 were timed from the first edit, not from the start
of the investigation, so their times are too low. Give `start` the time the work began.
