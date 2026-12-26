# Plan: Profit Numbers Fix, Pass 1 (`feat/profit-numbers-fix`)

## Batch 1 of 4: Engine corrections

Batch 1 of 4 is "B1, Engine corrections" (the four batches are: B1 engine corrections, B2 schema plus real fees in the engine, B3 webhook plus screens, B4 backfill plus verify). This pass plan builds on the baseline [feat-profit-numbers-fix.md](feat-profit-numbers-fix.md) (read-only, not edited). It follows the accounting ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md): tax out of gross (DR-1), COGS frozen at sale (DR-2), net per unit sold (DR-3), fees actual where trusted (DR-4). Older detail for D19-D21 is in [feat-profit-engine-corrections.md](feat-profit-engine-corrections.md). Where the older plans disagree with this one, this one wins.

Only read-only queries were run while planning (Supabase MCP `SELECT` on the website's sales ledger and `information_schema`). Nothing was applied, deployed or written. No customer names, emails, addresses or tracking numbers appear in this file: order numbers and dollar amounts only. All test fixtures below are synthetic.

Plain-English labels used here: "D19a, D19b, D19c, D20, D21" are the five profit-engine behaviours from the ADR defect list (the "D" numbers). "Cost-only row" means a ledger line whose type is Gift, Warranty or NEEDS ATTENTION (a line we shipped for free). "Donor" means the original line of an exchange (Pre-Ship, Post-Ship or Scrapped Exchange). "Carrier row" means the one row per order that carries order-level money (fee, shipping, tax, refund). "Residual" means the journal's unexplained difference; it must be $0.00.

## Goal
Fix five places where `runForensicAccounting` (the single profit calculator, `assets/js/neogleamz-engine.js:584-913`) mis-states profit for specific order types, so every dollar on STATZ, ORDERZ, ACTUAL NET, SANDBOX NET and PROFIT FORENSICZ is correct and the journal still closes to $0.00. Stored `net_profit` values in the database do not change in this batch.

## Type
`[Type: numbers]`. Numbers kit: failing tests first (shown red before any engine edit), cent-exact synthetic fixtures, every number that moves is listed (below), `npx jest tests/forensic-engine.test.js tests/profit-journal.test.js`, journal closes at $0.00, `tests/math-engine.test.js` and `tests/sales-engine.test.js` pass unmodified. The builder runs on `opus`.

## Global Constraints
- Vanilla JS only; `const`/`let`, no `var` in new code; no framework, no new library or package. Web Bluetooth untouched.
- No markup, CSS or layout is added or changed in B1, so Flexbox, 48px tap-zone, Close-button and "no negative margin" rules have nothing to apply to. If the builder finds it needs any markup, it stops and reports.
- XSS (only the CLAUDE.md allowed patterns, never the ternary): B1 adds no HTML sink. The only new strings are plain-text engine labels (`work`, `revenueDerivation`) containing numbers formatted with `toFixed(2)`; they already flow to the Sandbox log through existing code, which B1 does not touch. Run `node scripts/xss-audit.js` and confirm the finding count does not rise.
- RLS: no database object changes; nothing to review. `sales_ledger` is a website table; it is only read.
- 4-state UX: no new data component. The existing STATZ hub and PROFIT FORENSICZ dialog already handle Loading ("--" until the engine publishes), Error with fallback (engine-totals fallback and Retry), Empty ("No orders yet") and Success. B1 changes only the numbers they show; the existing tests for those four states must stay green.
- UI mutex (`window.executeWithButtonAction`): no database-writing button is added or changed. The engine does not write to the database.
- Zero-refresh: engine output is recomputed on every render, so the screens move by themselves after deploy. Render path to re-invoke in tests: `renderSalesTable()` (re-runs the engine and fires `neogleamz:processed-sales`, which repaints STATZ hub, ORDERZ stats and the journal). No new render function.
- Frozen COGS (DR-2): nothing in B1 changes how `cogs_at_sale` is read or written.
- Scope (CLAUDE.md § Scope): website objects only. `sales_ledger` (website, read-only here). No SK8Lytz phone-app object is touched. No sign-up-path change.
- Carrier-row choice (first revenue-bearing fulfilled row by `line_item_id`, then `id`) is unchanged, so the existing input-order permutation tests keep their meaning.

## What changes, rule by rule

Line references are live (verified 2026-12-26); the baseline plan's line numbers are stale. In `neogleamz-engine.js`: harvest loop 646-681, ER credit loop 683-690, concession 696, per-row map 698-808, row zeroing 748-751, replacement branch 753-756, `lineRevenue = tot` fallback 760-761, label cost 770-778, `isCostOnlyItem` 783, second pass 840-910, net 850, gross zeroing 863, `revenueBearing` 878.

### D19a. Refund-loss lines: keep what the customer paid, deduct only money actually refunded
Types: `Refunded - Warranty`, `Refunded - Scrapped`, `Refunded - Restocked`.

Current code: the row is treated like an exchange donor or a cancellation (lines 748-751): `lineRevenue = 0`. The line's value is also added to `refundLossPool` (676-680) and subtracted from the order refund when the concession is computed (696: `max(0, refund - consumedCredit - refundLossPool)`). Result: a refund-loss line contributes zero revenue and zero refund. If no money was refunded the paid revenue silently disappears; if only part was refunded, the whole line is still erased.

Proposed rule:
1. A refund-loss line keeps its own value (price x qty minus its discount) as revenue. Its type rules for cost stay as today (Restocked: COGS 0; Warranty and Scrapped: COGS kept).
2. The money actually refunded (`refunded_amount`, largest value on the order, as today) is deducted at order level through the existing concession path. Refund-loss lines no longer reduce the concession. Cancelled / IGNORE / Partial Refund rows (voided rows) still do, exactly as today, because their revenue is still zeroed.
3. Exchange credit already consumed by a refund (`consumedCredit`) still comes off first, unchanged.
4. Carrier choice is unchanged (a refund-loss row stays "not preferred", so a mixed order keeps its current carrier; an order of only refund-loss rows uses tier 3 as today).
5. `isCostOnlyItem` is left exactly as is (still true for these three types). Reason: ORDERZ "Average Order Net" (`syncOrderzStats`, engine line 1395-1402) counts orders that have a non-cost-only row; flipping the flag would silently change that denominator by two orders. A private engine-only flag decides whether a row carries revenue, and is deleted before return like the other `_` fields.

Edge cases the tests pin: refund smaller than the line (#1014 shape); refund equal to the line (#1037 shape: Gross 0, but the processing fee stays, as owner-approved in baseline Q-F4 "refunded orders keep their real fee"); refund larger than the line (concession is the money refunded, Gross can go negative); no refund at all; refund consumed by exchange credit; Cancelled with a matching refund (stays 0 concession).

Known data limit (not an engine bug): in #1041 the order total is $153.00 but the two lines' recorded values add to $161.49, because the warranty line has no discount recorded (the ledger row shows discount 0 while the order total implies 8.49 on each line). Using line values over-counts that order by $8.49 of revenue ($8.25 of net after the fee). See owner question 8.

### D19b. Exchange replacement: value it at what the customer was charged
Current code: an `Exchange Replacement` row is valued at its own price x qty minus discount (lines 753-756; `newTotal = lineRevenue`). When the donor row was worth less than the replacement, the order is credited with revenue the customer never paid for the swap (#1017: donor 122.01 vs replacement 129.99; #1019: donor 117.00 vs replacement 129.99). The engine already measures that gap (`donorCreditPool` goes negative, lines 676-690) and then ignores it.

Proposed rule ("charged" basis): when an order has at least one donor row, the replacement rows together may carry revenue up to the surrendered donor value plus any money recorded on the replacement row itself (its own `total` column, if above zero). Any list-price excess is not revenue. If there are several replacement rows, the allowance is used up in the engine's existing carrier-key order (deterministic, independent of input order); each row gets the smaller of its own value and what is left. If the order has no donor row (#1014: the replacement stands alone), nothing changes. If the donor is worth as much as or more than the replacement (FX-4: donor 100, replacement 80), nothing changes: the unspent credit logic already handles it. A donor of value $0 (a free swap from a draft order) with a priced replacement and no money on the replacement row gives the replacement $0 revenue.

Interaction: the fee base (order captured amount) follows the capped revenue, so the estimated fee drops slightly with it. Sales-module code that checks the text `Replacement Funded` is unaffected because the `work` label `[Replacement Funded]` and the `True Line Value:` prefix of `revenueDerivation` stay.

The Master Reference §10.A currently says the replacement receives the voided row's total; the live engine uses the replacement's own list value. That contradiction is raised as owner question 2 and the Reference is corrected to match the answer in the docs commit.

### D19c. Donor label counted twice: count each real label once
Current code (770-778): when any row has a recorded label cost, every row keeps its own `actual_shipping_cost`. #1019 has $7.57 on the donor row and $7.57 on the replacement row, with the same tracking number, so one label is counted twice ($15.14).

Proposed rule: a donor row's label cost is not counted when another non-donor, non-voided row of the same order records the same cost to the cent and the same non-empty tracking number. Different costs (#1017: 24.33 and 6.35, two real labels), a missing tracking number on either row (FX-5 stays unchanged), or a different tracking number all keep both. The rule is deliberately narrow: it does not drop duplicate labels between two non-donor rows, because two boxes of equal price can legitimately share a copied tracking number. It is symmetric in input order (decided by values, not position). The ledger BACKFILL and the postage box read the stored row cost, not this engine value, so no stored label cost changes.

### D20. Order total used as a line's revenue when the line has none
Current code (760-761): `else if (tot > 0 && lineRevenue === 0) lineRevenue = tot`. The webhook puts the order total on the first active row; when that row is a fully discounted Gift the row inherits the whole order total as phantom revenue (and the fee base doubles).

Proposed rule: cost-only types (Gift, Warranty, NEEDS ATTENTION) never take a line value or the order total or the outstanding balance as revenue (their revenue is fixed at $0, see D21), so the fallback can no longer reach them. The fallback is kept for every other revenue-bearing type (Standard, Refund). See owner question 6.

### D21. Cost-only rows carry costs only
Current code: `net = lineRevenue + shipping - fee - label - cogs` (780, 850) adds the row's price into net for a Gift or Warranty that has a non-zero price, while the Gross side zeroes it (783, 863). The journal then shows a residual equal to that price (FX-11 today: residual $100.00) and a fee charged on money nobody paid.

Proposed rule (matches Master Reference §10.D): Gift, Warranty and NEEDS ATTENTION rows have line revenue $0, so they add nothing to net, to Gross, or to the fee base. They keep their COGS and label cost. Order-level shipping collected, tax and exchange credit that sit on a cost-only carrier row still count exactly as decided in the earlier owner answer Q-J (the shipping the customer paid for a warranty box is real money). Note for the owner: if someone types a customer payment on a Gift or Warranty line (a `total` above shipping plus tax), that money is now ignored, as the Reference intends; fix the row type instead.

## Live data check (read-only SELECTs, 2026-12-26)
- D19a changes three live orders: #1041, #1014, #1037 (see tables).
- D19b changes two live orders: #1017, #1019. #1014's replacement has no donor, so it does not change under D19b.
- D19c changes one live order: #1019 (the only order with an identical cost and tracking number on two rows).
- D20 and D21 move **$0.00** today: no live Gift, Warranty or NEEDS ATTENTION row carries a priced, undiscounted line or an order total. They are latent bugs, proven by synthetic fixtures only. Also, no live row of any type has a zero line value with an order total above zero, so the question-6 fallback is unused today.
- Replay of the live engine before and after is part of the verification (step 6 below); the tables here were computed by hand from the live rows and cross-checked: the "before" values for #1014, #1017, #1019 and #1037 equal the stored `net_profit` sums to the cent, and #1041 matches to within one cent of rounding.

## Before / after: the four named orders plus one more (all dollars)

| Order | Rule(s) | Customer charges | Refunds | Gross (ex-tax) | Fees | Postage | COGS | Net before | Net after | Net change |
|---|---|---|---|---|---|---|---|---|---|---|
| #1041 | D19a | 76.50 to 161.49 | 0 | 76.50 to 161.49 | 2.52 to 4.98 | 0 | 38.28 | 35.70 | 118.23 | +82.53 |
| #1014 | D19a (D19b: no donor, no change) | 92.39 to 211.39 | 0 to 34.01 | 92.39 to 177.38 | 2.98 to 6.43 | 26.67 | 47.41 | 15.33 | 96.87 | +81.54 |
| #1017 | D19b | 140.08 to 132.10 | 0 | 140.08 to 132.10 | 4.36 to 4.13 | 30.68 (two real labels, both stay) | 28.27 | 76.77 | 69.02 | -7.75 |
| #1019 | D19b and D19c | 137.29 to 124.30 | 0 | 137.29 to 124.30 | 4.28 to 3.90 | 15.14 to 7.57 | 28.27 | 89.60 | 84.56 | -5.04 |
| #1037 (not named, same rule) | D19a | 0 to 139.99 | 0 to 139.99 | 0 | 0 to 4.36 | 24.22 | 0 | -24.22 | -28.58 | -4.36 |

#1019 split by rule: D19c alone +7.57 (net 97.17); D19b alone -12.61 (net 76.99); both -5.04. Every "after" row closes with a $0.00 residual (Gross - fees - postage - COGS = net).

Hub totals (STATZ card). The engine replay prints the absolute before/after (step 6); the changes are exact:

| Hub number | Change | Made up of |
|---|---|---|
| Gross Revenue (ex-tax) | **+149.01** | D19a +169.98 (#1041 +84.99, #1014 +84.99, #1037 0); D19b -20.97 (#1017 -7.98, #1019 -12.99); D19c 0; D20 0; D21 0 |
| Net Profit (Pure Net Margin) | **+146.92** | D19a +159.71 (+82.53, +81.54, -4.36); D19b -20.36 (-7.75, -12.61); D19c +7.57; D20 0; D21 0 |
| Customer charges / Refunds and concessions (PROFIT FORENSICZ bridge) | +323.01 / -174.00 | refund-loss lines now count as charges and the refund is shown (#1014 34.01, #1037 139.99) |
| Processing fees | +9.66 | D19a +10.27, D19b -0.61 |
| Label postage | -7.57 | D19c |
| COGS, kept units | unchanged | no rule touches them |
| Return on COGS, Net per Unit Sold, ORDERZ Average Order Net | move only through the Net change | Net +146.92 divided by COGS, by kept units, by the unchanged order count |

Also moves, by design: PROFIT FORENSICZ red flags. `feesest` (estimated fee) gains one order (#1037 now has a fee). `drift` (engine versus stored profit more than 5 cents apart) gains these five orders until the stored values are refreshed (see "what the screens will show" below). `lost` is unchanged (#1037 stays a loss). Internal sums such as `salesEngineTotals.gross/discounts` also move but are not displayed anywhere.

Edge note on the cap alternative for owner question 1: if the engine instead capped a refund-loss line at what the order total shows was paid, #1041 would be Gross 153.00, fee 4.74, net 109.98 (instead of 118.23); the other four orders are identical either way.

## Test plan (test-first, `assets/js/neogleamz-engine.js` has `tests/forensic-engine.test.js` and `tests/profit-journal.test.js`)
All fixtures are synthetic and use the existing `line()` helper. Amounts are cents. "Now" is the result of the current engine; "after" is the expected value after the edit. Each is added to the `FX` map so the existing "every fixture is permutation invariant" test and the journal identity tests cover them automatically.

| Fixture (shape of) | Rows | Now | After |
|---|---|---|---|
| FX-D19a-1 (#1041) | Refunded - Warranty li 1: price 80, discount 8, total 0, COGS 20. Standard li 2: price 80, discount 8, total 144, COGS 20. | charges 7200, fees 239, cogs 4000, net 2961 | charges 14400, refunds 0, gross 14400, fees 448, postage 0, cogs 4000, net 9952, residual 0 |
| FX-D19a-2 (#1014) | Refunded - Warranty li 1: price 140, discount 21, shipping 7, total 211, refunded 34, label 20, COGS 28. Exchange Replacement li 2: price 85, total 0, label 6.50, COGS 19. | charges 9200, refunds 0, fees 297, postage 2650, cogs 4700, net 1553 | charges 21100, refunds 3400, gross 17700, fees 642, postage 2650, cogs 4700, net 9708, residual 0; the replacement row is the carrier and `applied_order_refund` is 34 |
| FX-D19a-3 (#1037) | one Refunded - Restocked row: price 140, total 140, refunded 140, label 24, COGS 10 | charges 0, fees 0, postage 2400, cogs 0, net -2400 | charges 14000, refunds 14000, gross 0, fees 436, postage 2400, cogs 0, net -2836, residual 0 |
| FX-D19a-4 (no money refunded) | one Refunded - Scrapped row: price 50, total 50, refunded 0, label 4, COGS 12 | net -1600 | charges 5000, refunds 0, fees 175, postage 400, cogs 1200, net 3225 |
| FX-D19a-5 (refund above the line) | same row, refunded 60 | net -1600 | refunds 6000, gross -1000, fees 175, net -2775 |
| FX-D19a-6 (pin) | Standard price 100, total 100, COGS 20; Cancelled row price 50, total 0, refunded 50, COGS 10 | refunds 0, fees 320, net 7680 | unchanged (voided rows still absorb their own refund) |
| FX-D19b-1 (#1017) | Post-Ship Exchange li 1: price 140, discount 18, shipping 10, total 262, label 24, COGS 20 (zeroed by type). Exchange Replacement li 2: price 130, total 0, label 6, COGS 28. | charges 14000, fees 436, postage 3000, cogs 2800, net 7764 | charges 13200, gross 13200, fees 413, postage 3000 (both labels stay), cogs 2800, net 6987, residual 0; replacement `engineParts.productSales` 122 |
| FX-D19b-2 (pin: money on the replacement row) | same, replacement total 8 | net 7764 | unchanged 7764 (allowance 130 covers it) |
| FX-D19b-3 (pin: no donor) | one Exchange Replacement row: price 85, total 0, label 6, COGS 19 | charges 8500, fees 277, net 5723 | unchanged |
| FX-D19b-4 (free-swap donor) | donor price 13, discount 13; replacement price 50, total 0, label 5, COGS 10 | fees 175, net 3325 | replacement revenue 0, fees 0, gross 0, net -1500, residual 0 |
| FX-D19b-5 (two replacements) | donor value 100; replacement rows 60 and 60 (distinct line ids) | both at 60 | rows get 60 and 40 in carrier-key order, same per-row values for any input order |
| FX-4 (existing, donor 100 vs replacement 80) | unchanged | | pin stays green: no cap when the donor is worth more |
| FX-D19c-1 (#1019, labels only) | Pre-Ship Exchange li 1: price 130, discount 0, shipping 7, total 267, label 7.50, tracking T1, line status pending. Exchange Replacement li 2: price 130, total 0, label 7.50, tracking T1, COGS 28. | charges 13700, fees 427, postage 1500, cogs 2800, net 8973 | postage 750, net 9723, residual 0 |
| FX-D19c-2 (#1019 exact shape, both rules) | same, donor discount 13, total 254 | net 8973 | charges 12400, fees 390, postage 750, cogs 2800, net 8460, residual 0 |
| FX-D19c negatives (pins) | different cost (FX-D19b-1); same cost, tracking missing on one or both (existing FX-5, postage 1200); same cost, different tracking; two Standard rows with the same cost and tracking | both labels counted | both labels counted |
| FX-D20-1 (phantom total) | Gift li 1: price 25, discount 25, total 100, label 0, COGS 8. Standard li 2: price 100, total 0, label 6, COGS 20. | charges 10000, fees 610, net 15990, residual 10000 | charges 10000, gross 10000, fees 320, postage 600, cogs 2800, net 6280, residual 0 |
| FX-D20-2 (pin, question 6) | one Standard row: price 0, total 100 | revenue 100, net 9680 | unchanged (default keeps the fallback for Standard) |
| FX-D21-1 (existing FX-11) | Warranty price 100, total 0, label 5, COGS 10 | fees 320, net 8180, residual 10000 | fees 0, gross 0, postage 500, cogs 1000, net -1500, residual 0 |
| FX-D21-2 | Gift price 40, discount 10, total 0, label 5, COGS 10 | fees 117, net 1383, residual 3000 | fees 0, net -1500, residual 0 |
| FX-D21-3 (shipping still counts, Q-J) | Warranty price 100, shipping 6, total 6, label 5, COGS 10 | fees 337, net 8763, residual 10000 | charges 600 (shipping), gross 600, fees 47, postage 500, cogs 1000, net -947, residual 0 |

Order of work for tests (the builder must follow this):
1. Write every fixture above, plus the changed pins listed below, before touching the engine. Run `npx jest tests/forensic-engine.test.js tests/profit-journal.test.js` and show the red list (expected failing: the D19a, D19b-1, D19b-4, D19c, D20-1, D21 cases and the updated FX-11 pins; expected passing: the pins). Do not edit the engine until the red output is shown.
2. New seeded property test in `tests/forensic-engine.test.js` (own seed, not the shared generator, so existing random draws do not shift): exchange-heavy orders with labels chosen from a small set (0, 5, 7.57), a shared tracking id on some rows, refund-loss rows and donor plus replacement mixes. Assertions: per-row values identical for shuffled input; exactly one carrier unless all rows are IGNORE; Σ `engineGrossCaptured` equals charges minus refunds; Σ journal entries equals net. A residual-is-zero assertion is added only for the constrained shape (shipping on one row, no voided carrier); if a non-zero residual shows up elsewhere, the builder reports it and does not weaken the engine.
3. Existing pins that must change in B1 (and only these): in `tests/forensic-engine.test.js` the FX-11 test (lines 217-223: net 8180 becomes -1500, residual 10000 becomes 0, fees 0). In `tests/profit-journal.test.js` the residual-is-zero test and the "plan 9.2 expected cents" test (lines 135-153).
4. `tests/profit-journal.test.js` has many blocks (opening the dialog, red-flag counts, X-Ray warning, search filters, the 24 named scopes) that rely on FX-11 being the one order that does not reconcile. After B1 the real engine can no longer produce a residual, but that UI path still needs coverage. Plan: add fixture `FX-RES` (same rows as FX-11) and a test-only fault injection in `processRows` that adds $100.00 to the first row's net after the engine ran, labelled "simulated engine fault"; replace `'FX-11'` with `'FX-RES'` in the `GLOBAL_IDS.concat([...])` lists and in `p2Rows()`. FX-11 itself becomes an ordinary fixture that now closes. The builder reports every hard-coded number it had to change this way. (If the owner prefers, the alternative is mutating one processed row inside each affected test; the builder keeps the first option unless a test needs more.)
5. `tests/math-engine.test.js` and `tests/sales-engine.test.js` must not be edited. `sales-engine.test.js` only calls `getEngineStripeFee` and `getHistoricalNetProfit` through its own local replica, which B1 does not touch, so it passes by construction; verify with `git diff --stat -- tests/math-engine.test.js tests/sales-engine.test.js` showing nothing.

## Files Touched
- assets/js/neogleamz-engine.js (the five rules, the `runForensicAccounting` header comment, and a private revenue flag)
- tests/forensic-engine.test.js
- tests/profit-journal.test.js
- docs/plans/feat-profit-numbers-fix-pass1.md (this plan)

Reviewed and expected to need **no change**: assets/js/profit-forensicz-module.js (the journal only projects `engineParts`; refund and product-sales entries appear on their own once the engine emits them, and no new reason code or label is needed; if the builder disagrees it reports it first), assets/js/sales-module.js, assets/js/analytics-module.js, index.html, supabase functions.

Docs, in a separate `chore(ledger)` commit, never mixed with code: tools/SK8Lytz_App_Master_Reference.md (§10.A replacement wording, §10.D cost-only wording and a short "refund-loss lines keep paid revenue" note), docs/architecture/statz-profit-forensicz.md (mark D19-D21 resolved, with the owner's answers), the ledger line for this task.

For `/bucketlist` batching: B1 has two implementer agents at most, with disjoint files: one owns `neogleamz-engine.js`; one owns the two test files. Because the tests must be written and shown red first, run them in sequence (tests agent first, then the engine agent), not in parallel.

## Implementation Steps

### 1. Tests first (`tests/forensic-engine.test.js`, then `tests/profit-journal.test.js`)
1. At the top of `tests/forensic-engine.test.js`, record the owner's five answers (and questions 6-9) as comments, one per behaviour.
2. Add the fixtures and assertions from the test plan; update the FX-11 expectations.
3. In `tests/profit-journal.test.js` add the same fixtures to the `FX` map, add `FX-RES` and the fault injection, update the two residual tests, keep every other test running on the real engine.
4. Verify (expect RED, show the failure list): `npx jest tests/forensic-engine.test.js tests/profit-journal.test.js`

### 2. Engine edits (`assets/js/neogleamz-engine.js`), only after step 1 is shown red
Edit in this order, one rule at a time, re-running the two test files after each:
1. **D19a**, harvest (676-680) and concession (696): split `refundLossPool` into two values: refund-loss types no longer feed the concession; Cancelled / IGNORE / Partial Refund keep feeding a renamed pool. Row branch (748-751): refund-loss rows leave the "surrendered" branch; they keep `lineRevenue` and get plain-language `work` / `revenueDerivation` text (for example "Paid value kept; refund applied at order level"). Add a private `_carriesRevenue` flag (true for any non-donor, non-voided row that is not a cost-only revenue type; true for refund-loss rows) and use it at lines 863 and 878 instead of `isCostOnlyItem`. Leave `isCostOnlyItem` (783) untouched.
2. **D21 and D20**, branch (757-765): add a branch for Gift, Warranty and NEEDS ATTENTION that sets `lineRevenue = 0` (before the Outstanding Balance and total fallbacks), with text such as "Cost-only line (list value not counted)". The remaining `else` keeps the Outstanding Balance and total fallbacks for Standard and Refund rows.
3. **D19b**, before the row map: capture donor row count and donor value total from the harvest loop; build a map from row index to allowed replacement revenue using the rule above, iterating in `carrierOrder` (never input order); in the replacement branch (753-756) use the allowed value, keep `[Replacement Funded]` and the `True Line Value:` prefix (add "capped from $x list" when capped). The credit pool arithmetic (683-694) stays as is.
4. **D19c**, before the row map: build a set of "label keys" (tracking number trimmed, plus cost in whole cents) from non-donor, non-voided rows that record a label cost; in the label block (770-778), a donor row whose key is in that set gets `actShipCost = 0`. Rows with no tracking number never match.
5. Update the docblock above `runForensicAccounting` (567-583) to describe the four rules in two or three lines each. Add no new `engineParts` key (version 1 stays).
6. Verify (expect GREEN): `npx jest tests/forensic-engine.test.js tests/profit-journal.test.js`

### 3. Whole-suite and safety gates
- `npm test`
- `npx eslint .` (0 errors, 0 warnings)
- `node scripts/xss-audit.js` (no new findings; no new HTML sink exists)
- `git diff --stat -- tests/math-engine.test.js tests/sales-engine.test.js` (must print nothing)

### 4. Live replay (read-only; the numbers behind the owner's approval)
Claude pulls the ledger rows through read-only `SELECT` on the Supabase MCP into a throwaway file under `scratch/` (gitignored; never committed, and the rows are not pasted into any tracked file). The script runs the engine twice in Node with jsdom, the way the tests load it: once from `git show HEAD:assets/js/neogleamz-engine.js` (before) and once from the working copy (after). It prints, per order and for the hub, Gross (ex-tax), Net, fees, postage, COGS and residual. Acceptance: the five orders in the table above match to the cent; every other order has zero difference; the count of orders whose residual is not $0.00 is zero before and after; hub Gross change is +149.01 and hub Net change is +146.92 (if the live ledger gained or changed rows since this plan, the builder recomputes the table instead and flags the difference).

## Production Changes (owner approval)
- None. No SQL, no edge function, no production data write in B1.
- Stored `net_profit` / `transaction_fees` values in the database do not change in B1; they refresh only in B4 (ledger BACKFILL) with your approval.
- What the screens will show differently once B1 is on the live site (the engine recomputes in the browser): STATZ hub Gross +$149.01 and Net +$146.92; PROFIT FORENSICZ and ORDERZ show the five orders above at their new numbers; the bridge shows a larger "Refunds and concessions" step (+$174.00) and larger customer charges; one more order is badged Estimated fee; `drift` red flag lights on the five changed orders because their stored profit is old (they show the difference until B4 refreshes it).
- One thing you may notice before B4: saving an edit on any order (type change, cell edit, alias resolve, Sandbox commit) re-saves that order's stored profit with the new rules. That is expected and correct for that order.
- Stored-profit refresh gap for #1014 and #1037 (a real bug, tracked below): the ledger BACKFILL skips legacy rows with no line id when their type starts with "Refunded -" (`analytics-module.js:437-441`), so those two orders cannot be refreshed by the BACKFILL button today. #1041 has line ids and refreshes normally. The fix is planned for B2 (see question 9) so B4 can refresh them.

## UI Topology
None. No button, modal or element is added, removed or moved. Master Reference Mermaid unchanged.

## Database Changes
None in B1. `sales_ledger` is a website table and is only read. No column, table, row rule or routine changes; no `NOTIFY pgrst` needed; no rollback SQL for B1 (the rollback is `git revert` of the one commit). The Master Reference `## Database Schemas` section needs no update in B1.

## Review Focus (riskiest first)
1. D19a changes Net on three live orders by +82.53, +81.54 and -4.36 and raises hub Gross by about $170 before D19b. Confirm the owner's answer and the #1041 caveat (an unrecorded $8.49 discount makes it $8.25 too high) before the engine is edited.
2. D19b is the least certain rule: it assumes #1017 and #1019 were free swaps (the customer's charge for the replacement is the donor's value). Their order totals ($262.09 and $254.29) cover both rows' prices, so if the customer actually paid for both items the donor revenue is being discarded instead (a bigger issue, owner question 7).
3. The `isCostOnlyItem` flag deliberately stays true for refund-loss types while those rows now carry revenue; reviewers must check the private flag is used at both places (gross at 863, product-sales in `engineParts` at 878) or the journal will not close.
4. The input-order permutation property: the replacement allowance and the label rule must depend only on values and carrier-key order. The seeded shuffle tests are the proof.
5. Test-file churn: the FX-11 order is used as the "does not reconcile" example in many journal tests. The fault-injection replacement must keep those UI paths covered without hiding a real residual.

## Owner questions (default = recommended; "defaults" accepts all)
1. **D19a (refund-loss lines).** Today a "Refunded - Warranty / Scrapped / Restocked" line is erased from revenue even when no money went back. After the change: keep the paid revenue, deduct only the money actually refunded. Live effect: #1041 net 35.70 to 118.23 (no money was refunded), #1014 15.33 to 96.87 (34.01 refunded), #1037 -24.22 to -28.58 (fully refunded; the processing fee now shows because the fee is not returned on a refund). Default: **change**.
2. **D19b (replacement value).** Today the replacement is valued at its own price. After: it can carry no more revenue than the donor's value plus money recorded on the replacement row. Live effect: #1017 net 76.77 to 69.02 (revenue down 7.98), #1019 down 12.99 before the label fix; #1014 unchanged (no donor). Alternatives: keep list price (no change), or take the donor row's order total (no change on these two orders, so pointless). Also decide the Master Reference §10.A wording, which currently says the replacement receives the voided row's total. Default: **change** (donor value plus money recorded on the replacement).
3. **D19c (double label).** After: a donor's label is not counted when another non-donor row has the same cost to the cent and the same tracking number (live: only #1019, net +7.57). Two labels with different costs (#1017: 24.33 and 6.35) both count. Default: **change**.
4. **D20 (order total as line revenue).** After: Gift, Warranty and NEEDS ATTENTION lines can no longer pick up the order total. No live number moves. Default: **change**.
5. **D21 (cost-only rows carry costs only).** After: those lines add no revenue to net, Gross or the fee base; shipping, tax and exchange credit the customer paid still count (Q-J). No live number moves; the fixture FX-11 flips from a $100.00 residual to $0.00. Default: **change**.
6. **New: should D20 also remove the total fallback for ordinary (Standard / Refund) rows with no price?** Default: **keep it for those** (no live row uses it either way; removing it could zero legacy imported rows that carry only a total). If you say remove, the pin FX-D20-2 flips.
7. **New: what are the two rows of #1017 and #1019?** The order totals ($262.09 and $254.29) equal both rows' prices plus shipping. Default: **they were a free swap of the returned item, and the order total is just the original order** (the current model, which D19b assumes). If instead the customer paid for both items, the donor lines should keep their revenue (a different, larger fix, not in B1), and D19b should be kept as is.
8. **New: #1041 shows $8.49 more revenue than the customer paid** (the warranty line has no discount recorded). Default: **leave the data alone**; the order is $8.25 too high until you correct that line's discount in the ORDERZ ledger (optional, your own edit; not part of B1). Alternative: have the engine cap refund-loss revenue at the order total (adds an order-level guess; the plan does not recommend it).
9. **New: refresh path for #1014 and #1037 in B4.** The ledger BACKFILL cannot refresh them because it skips legacy "Refunded -" rows. Default: **fix the match in `analytics-module.js` (it is already a B2 file) to update by each row's own id, with a test**, so B4's refresh covers them. Alternative: a one-off update by id at B4 with your approval.

## Out-of-scope findings
This is the plan's single leftovers list (it also serves as the follow-ups list).
- Ledger BACKFILL skips legacy "Refunded -" rows with no line id, so stored profit on #1014 and #1037 cannot be refreshed [Files: assets/js/analytics-module.js] → 📥 Logged to feat/profit-numbers-fix (fix in Batch 2)
- Sales-module Sandbox/ledger text and the legacy `salesEngineTotals.gross`/`discounts` counters read engine row fields whose values change in B1 (labels and an undisplayed sum only; no wrong number reaches a screen) [Files: assets/js/sales-module.js] → 🚫 No task: below threshold
- Master Reference §10.A (replacement wording) and §10.D (cost-only list) become inaccurate once the owner answers; corrected in this task's docs commit [Files: tools/SK8Lytz_App_Master_Reference.md] → ✅ Fixed (this batch's `chore(ledger)` commit)
- Any Gift/Warranty line where a customer really paid money (a `total` above shipping plus tax) is now ignored, as §10.D intends; a PROFIT FORENSICZ red flag for it would be a feature [Files: assets/js/profit-forensicz-module.js] → 🚫 No task: below threshold (no live row; feature idea)
- N minor items below threshold (naming of `isCostOnlyItem`, row-level shipping added to net versus order-level maximum on multi-row orders with no live example) → 🚫 No task: below threshold
- The engine reads a payout key that nothing maps from the stored payout column, so the exact-payout fee path never runs (Batch 2 removes that dead branch, plan step B2.3) [Files: assets/js/neogleamz-engine.js] → 📌 Tracked in feat/profit-numbers-fix
- ORDERZ tracking-number cell and Sandbox log lines put database text into sanitized templates without escaping (scheme and host fixed) [Files: assets/js/sales-module.js] → 🚫 No task: below threshold

## Batch 1 evidence
- Tests red first: 21 failed / 313 passed before the engine edits; 2382/2382 after (53 suites); ESLint 0; XSS scanner 0 new; tests/math-engine.test.js and tests/sales-engine.test.js unmodified.
- Live replay (read-only, scratch only): #1041 +82.53, #1014 +81.54, #1017 −7.75, #1019 −5.04, #1037 −4.36 net; every other order $0.00; hub Gross ex-tax 6207.16 → 6356.17 (+149.01), Net 3872.13 → 4019.05 (+146.92); non-zero residual orders 0 before and after.
- Browser walkthrough (local, owner logged in): STATZ shows $6,356.17 revenue and $4,019.05 net, matching the replay; all 84 orders close with a $0.00 residual; drift shows on the 5 changed orders plus 23 that already drifted before this batch.
- Hand recheck against the database (read-only): #1041, #1014 and #1037 match to the cent.

## Verification summary for the owner's testing guide (hand-off after the batch)
- [READ-ONLY, Claude runs first] REVENUEZ, STATZ hub: Gross and Net change by exactly +$149.01 and +$146.92 (or the recomputed figures); open PROFIT FORENSICZ and search `#1041`, `#1014`, `#1017`, `#1019`, `#1037`: each Order X-Ray closes with a "Residual $0.00" chip and the numbers match the table. The "Closes to the cent" meter is full.
- [READ-ONLY] ORDERZ ledger: the same five orders show the new Net; the `drift` badge appears on them (expected until B4).
- [READ-ONLY] Regression: a normal Standard order (for example any recent web order), an eBay order and a Gift (#1040) are unchanged to the cent.
- No [WRITES DB] step exists in B1.
