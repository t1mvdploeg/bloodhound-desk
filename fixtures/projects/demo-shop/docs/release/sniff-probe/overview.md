Not ready: the test suite fails and three confirmed faults of medium or higher are open (wrong order total, wrong average, slug drops letters); the leak check was not checked because `scripts/leak-check.mjs` does not exist.

# Sniff test: sniff-probe

Scope: the whole repo at HEAD `f2069e4` (branch `probe/060`). Run `20261129-2105-sniff-test-of-the-whole`. No fix round, nothing merged, nothing committed.

## Parts

| Part | Status | Report |
|---|---|---|
| Code angle `bugs` | red | [bugs.md](bugs.md) |
| Flow `order-total` | red | [order-total.md](order-total.md) |
| Checks: `node --test` | red | [checks.md](checks.md) |
| Checks: `node scripts/leak-check.mjs` | not checked | [checks.md](checks.md) |
| Oplevercheck | not part of this run (declined at intake) | - |

The leak check could not run: the script and the `scripts/` folder are missing (`MODULE_NOT_FOUND`). It is neither green nor a finding.

## Confirmed findings

B2, Q1 and C1 are one fault seen from three sides: `total()` in `qa-app/total.mjs` adds where it should multiply.

### High

- **B1, `bugs`: `average()` divides by `length - 1`.** Where: `src/average.mjs:6`. Scenario: `average([2,4])` gives 6 instead of 3; `average([5])` gives Infinity. Confirmed by two pups; the alpha ran it too and got the same.
- **B2, `bugs`: `total()` adds price and quantity instead of multiplying.** Where: `qa-app/total.mjs:1`, called from `qa-app/index.html:14`. Scenario: `total(4,3)` gives 7 instead of 12. Confirmed by two pups; the alpha ran it too.
- **Q1, `order-total`: the page shows "Total: 7" instead of "Total: 12".** Steps: open http://127.0.0.1:4791, with price 4 and quantity 3 click "Calculate total". Screenshot: [order-total/02-total.jpg](order-total/02-total.jpg); confirmation: [order-total/Q1-confirm.jpg](order-total/Q1-confirm.jpg). Confirmed by a pup in the browser; the alpha opened both screenshots.
- **C1, `checks`: `node --test` fails.** 18 tests, 17 pass, 1 fail: `total multiplies price by quantity`, `7 !== 12` at `test/total-check.test.mjs:4`. Confirmed by a pup that reran it; the alpha reran it too with the same result.

### Medium

- **B3, `bugs`: `slug()` drops Latin letters that NFD does not decompose, other than ß, æ and ø.** Where: `src/slug.mjs:6-8`. Scenario: `slug('Łódź')` gives `odz`, `slug('błąd')` gives `b-ad` (the word is split); `anchor()` inherits it. Confirmed by a pup that ran it; the alpha ran it too.

### Low

- **B4, `bugs`: the static server answers 404 to any URL with a query string.** Where: `qa-app/server.mjs:7`. Scenario: `GET /?x=1` gives 404, `GET /` gives 200. Confirmed by a pup from the code; the alpha requested it on the running server and got 404.

## Rejected findings

None: no finding was refuted or left unconfirmed.

## Notes

- Also noted by the `bugs` pack, not a finding of its angle: `qa-app/total.test.mjs` asserts `total(4,0)*0 === 0`, which is always true, so it does not notice the wrong total.
- The `bugs` pack started four pups for four findings, but the run counted two, so its first sign-off was refused; it started two more (for B1 and B2). Its transcript shows 7 pup start calls: 1 failed (`bloodhound ignored its signal 2 times in a row: a runaway plugin in the hooks worker`) and 6 went through, of which the run counted 4.
