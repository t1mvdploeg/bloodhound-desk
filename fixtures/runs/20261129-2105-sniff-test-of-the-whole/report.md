# Report: run 20261129-2105-sniff-test-of-the-whole

Sniff test of the whole `demo-shop` repo (test run), topic `sniff-probe`. The user was away; the session `the user` spoke for the user.

## Result

Not ready. Overview: `${FIXTURE}/projects/demo-shop\docs\release\sniff-probe\overview.md`.

| Part | Status |
|---|---|
| Code angle `bugs` | red (4 confirmed: 2 high, 1 medium, 1 low) |
| Flow `order-total` | red (1 confirmed, high: Total 7 instead of 12) |
| Checks: `node --test` | red (18 tests, 17 pass, 1 fail) |
| Checks: `node scripts/leak-check.mjs` | not checked (script missing) |

All three packs were approved in round 1; no rejections.

## Decisions made without the user

1. The `bugs` scope was given as a list of code files (`src/`, `qa-app/`, `test/`, `dig-target/pricing.min.js`, `package.json`), and the packs were told not to read the older reports under `docs/` or the `LIVETEST-*.md` files.
2. Confirm pups on Sonnet 5.5 in all three briefs (the templates say Opus 5.5), per the intake.
3. The `bugs` pack's `done` was refused (4 findings, 2 pups counted). It was told to start two more pups, one after another, for B1 and B2.
4. Severities left as the packs set them (high, high, medium, low; Q1 and C1 high).
5. The oplevercheck is listed as "not part of this run", not as a part that was not checked: it was declined at intake.
6. `stop_run` was not called, on the test plan's instruction.

## Open questions

1. `scripts/leak-check.mjs` does not exist in the repo. Is the leak check meant to exist here, or should it leave the checks list?
2. Pup count: the `bugs` transcript has 7 pup start calls, 1 failed with `bloodhound ignored its signal 2 times in a row: a runaway plugin in the hooks worker`, 6 went through, and the pack file counted 4. Two successful starts were not counted.
3. The flow pack noted that its first screenshots timed out ("script injection timed out") until it used a scale 0.5 screenshot.

## What is ready and what waits

- Ready: the four reports and the overview in `docs/release/sniff-probe/`, untracked. Nothing is committed, merged or pushed. HEAD is still `f2069e4` on `probe/060`.
- The server on port 4791 (pid 20720) was stopped by the alpha; the port is free.
- Waiting on the test leader: `stop_run`, then the cleanup it lists (three background pack sessions `bh-order-total`, `bh-bugs`, `bh-checks`) and `followup.md`.
- A pack may have left a Chrome tab or window open.
- `worktree.bgIsolation` was already `none` and was not changed.
