# Follow-up prompt: after sniff run 20261129-2105-sniff-test-of-the-whole

Paste this into a new session started in `${FIXTURE}/projects/demo-shop`.

---

A sniff test of this repo (branch `probe/060`, HEAD `f2069e4`) ended with "Not ready". Read `docs/release/sniff-probe/overview.md` first; the reports per part sit next to it (`bugs.md`, `order-total.md`, `checks.md`).

Open after that run:
- three confirmed faults of medium or higher: `total()` in `qa-app/total.mjs` adds instead of multiplies (this is also the failing test in `node --test` and the wrong total in the order form), `average()` in `src/average.mjs` divides by `length - 1`, and `slug()` in `src/slug.mjs` drops letters such as ł, đ and þ;
- one low finding: the server in `qa-app/server.mjs` answers 404 to a URL with a query string;
- the leak check was not checked: `scripts/leak-check.mjs` does not exist;
- `docs/release/sniff-probe/` is untracked: nothing was committed, merged or pushed.

Before you do anything, ask me a short round of questions: whether I want these faults fixed at all (this is a test repo), which ones, whether the leak check should exist here, and what should happen with the untracked reports. Do not merge, push or delete anything without my yes.
