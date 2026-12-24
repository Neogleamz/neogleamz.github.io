# Plan: Profit Engine Corrections (D19 / D20 / D21, roadmap batch B7)

**Task:** `feat/profit-engine-corrections`
**Type:** numbers
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `docs/plans/feat-statz-profit-forensicz-1.md` section 2 roadmap, batch B7 (line 118, "after owner review"), owner question Q-F (line 136), findings N4/N5 (lines 82-83); ADR `docs/architecture/statz-profit-forensicz.md:66` (D19). Plus the B1-ops follow-on "replay of refund-bearing orders" (roadmap line 112).

## Goal
Change the inferred D19/D20/D21 engine behaviors only after the owner confirms each one, so every dollar in the journal, ORDERZ, ACTUAL NET, SANDBOX NET, STATZ hub and stored `net_profit` readers is correct and explainable.

## Items
All five behaviors (the owner answers Q-F per item; the default so far is "no behavior change, journal shows `RESIDUAL`"). Engine lines re-verified at HEAD in `assets/js/neogleamz-engine.js` (the ADR's old `:283/:345-377` references are stale):
1. **D19a Refund-loss lines zeroed with no money refunded** (orders #1041, #1014). `isRefundLoss` (`Refunded - Warranty` / `- Scrapped` / `- Restocked`, line 545) sets `lineRevenue = 0` at 547-551 even when no refund money moved. Decide: keep revenue and deduct the actual refund, or keep zeroing.
2. **D19b Exchange Replacement valued at list price** (#1017). `type === 'Exchange Replacement'` uses `lineRevenue` from list price x qty (lines 552-555, `newTotal = lineRevenue`) rather than money actually paid. Decide the basis (list vs charged).
3. **D19c Donor label counted twice** (#1019, $7.57). Donor rows (`Pre-Ship` / `Post-Ship` / `Scrapped Exchange`) keep their label cost (`actShipCost`, lines 569-577) while the replacement carries its own; owner decides whether the donor's label is a real loss or double-counted.
4. **D20 `lineRevenue = order total` fallback** (N4). `else if (tot > 0 && lineRevenue === 0) lineRevenue = tot` (line 560) fires for cost-only rows that carry the order total (webhook puts `total` on the first active row, which may be a fully discounted Gift). Phantom revenue in net and the fee base.
5. **D21 Cost-only line revenue in net** (N5). `net = lineRevenue + shipping - fee - actShipCost - cogs` (line 579) adds revenue for Gift/Warranty/NEEDS ATTENTION rows with a non-zero price, while `engineGrossCaptured` zeroes them (`isCostOnlyItem`, lines 582, 662). Reference section 10.D requires cost-only rows to zero gross revenue and compute only COGS/shipping loss.
6. **Replay of refund-bearing orders** (B1-ops follow-on): after the engine and webhook agree, replay affected orders through `shopify-force-sync` so stored `net_profit` (read by `assets/js/ceo-module.js` and `neogleamz-engine.js`) is refreshed. Owner-gated (see Deploys).

## Security Considerations
- Owner's locked accounting rules apply to every change: tax comes out of gross, frozen COGS (snapshot `cogs_at_sale` is never overwritten), per-unit math, actual fees (estimates stay badged Estimated).
- Every change needs a **failing Jest test first** (`tests/forensic-engine.test.js`, `tests/profit-journal.test.js`), with fixtures for the named orders, then the minimal engine edit. Net must reconcile to the cent with a `$0.00` residual in the journal.
- Engine changes shift ORDERZ, ACTUAL NET, SANDBOX NET, STATZ hub and stored net readers at once (nine call sites at plan time): list every number that moves in the PR notes.
- No new HTML sinks; any new journal text uses `textContent` or a direct `window.safeHTML(x)` call (never the ternary form). Vanilla JS, no `var`.

## Database Changes
None (no schema change). Stored `net_profit` rows change only through the owner-approved replay.

## Deploys & Owner Approvals
Plain English: (1) the owner must answer, per behavior, "keep current behavior" or "change to X" before any code changes; (2) after merge, an owner-approved replay of refund-bearing orders rewrites stored profit figures for those orders in the live ledger (and needs a deployed webhook that matches the engine, if the webhook math changed). Neither happens without an explicit yes.

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test` (new failing-first cases per item), `npx eslint .`, `node scripts/xss-audit.js`.
- Manual: REVENUEZ -> STATZ -> PROFIT FORENSICZ modal for the named orders (#1041, #1014, #1017, #1019): bridge closes to the cent, `RESIDUAL` flags clear, before/after numbers recorded. Regression: ORDERZ totals, ACTUAL NET, Sandbox.

## Files Touched
- assets/js/neogleamz-engine.js
- assets/js/profit-forensicz-module.js
- tests/profit-journal.test.js
- tests/forensic-engine.test.js

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
