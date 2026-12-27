# Plan: Refund Amount Sync (`fix/refund-amount-sync`)

## Batch 1 of 1: Pin the refunded-amount rule with a test, repair the one old row, update the docs

Batch 1 of 1 means this is the only batch and finishing it closes the task. There is no linked baseline plan; the cause was found by the explore-mapper (a read-only research agent) and by the owner's testing of `feat/profit-numbers-fix` (the Profit Numbers Fix task, shipped as v1.7.0). Short form of the structure used in [feat-profit-numbers-fix-pass4.md](feat-profit-numbers-fix-pass4.md) (read-only, not edited).

Only read-only queries were run while planning (Supabase MCP `SELECT`). Nothing was applied, deployed or written. No customer names, emails, addresses or tracking numbers appear in this file: order numbers, dollar amounts and synthetic labels only. All test fixtures are synthetic.

Plain-English labels used here: "Refunded amount" is the `refunded_amount` column of the sales ledger (how much Shopify says was refunded on the order). "Active row" means a ledger row for a line item that is still sold (not fully returned). "First active row" is the first such row of an order; the webhook puts all order-level money on it. "Sentinel block" means a marked section of the webhook source file (`// --- NAME (BEGIN) ---` ... `(END)`) that tests can cut out and run on its own, because Jest cannot import the webhook directly (it is Deno code). "Webhook" means the website's `shopify-webhook` edge function that turns Shopify orders into ledger rows. "BACKFILL" means the in-app **↻ BACKFILL** button (NEXUZ, then SALEZ, then 🛍️ SHOPIFY ORDERZ) that recomputes every row's stored net profit in the browser. "Replay" means re-running stored data through the engine read-only and comparing numbers (files under `scratch/`, never committed).

## Goal
1. **Regression test:** pin the webhook's refunded-amount rule so it cannot silently regress to the old behaviour that skipped shipping-only refunds.
2. **Data repair:** correct the single historical ledger row (order #1063) whose refunded amount is 0 although Shopify refunded $11.97 (shipping only).
3. **Docs:** record the writer rule for the refunded amount in the Master Reference and fix two small drifts.

**Acceptance bar:** the new tests are seen red first and then green; after the repair, order #1063's row shows refunded 11.97 and refunded tax 0; after the in-app BACKFILL its stored net is 107.01; hub net moves by exactly -11.97 and nothing else moves; a read-only replay proves it.

## Type
`[Type: bug, numbers]`.
- **Bug kit:** regression test first and seen red; the root cause is already established (below), so no re-investigation; the fix for new orders is already live, so this batch closes the test gap and repairs the one leftover row.
- **Numbers kit:** every number that moves is listed (see "Numbers that move"); a read-only replay through the real engine must match the list to the cent; any other order moving stops the batch.

## Root cause (evidence)
- **Old rule:** until webhook v53 the refunded amount was stored only on fully returned lines (`rowRefundedAmount = isReturned ? orderTotalRefunded : 0`, commit b9ec924). Order #1063 was refunded for **shipping only**, which Shopify records with no returned line item, so its single row stored 0 on all 21 deliveries processed from the refund time (2026-11-24 20:11 UTC) onwards.
- **Already fixed in live code:** commit 2ad1d90 (2026-12-23) changed the rule to `(isReturned || isFirstActiveRow) ? orderTotalRefunded : 0`. It is live from v54 and is in v58 (live, equal to `main`) at `supabase/functions/shopify-webhook/index.ts:928`. The total itself is `parseFloat(order.total_refunded) || 0` with a fallback that sums successful refund transactions (lines 916-927).
- **Why the row stayed wrong:** Shopify sent no delivery for #1063 after 2026-11-30, so the stored 0 was never rewritten by the fixed rule. Nothing else writes the refunded amount of an existing row (the CSV import only inserts new rows; the browser BACKFILL, alias recalculation, type edit and the Node backfill script do not write it; no database triggers). A replay of the latest stored event through v58 would give refunded 11.97 and refunded tax 0, stored net unchanged at 118.98 (locked real fee).
- **Only #1063 is affected today** (live read-only check 2026-12-27: it is the only partly refunded row whose refunded amount is 0; the Batch 4 preview file listed the same single difference).
- **Live row (read-only, 2026-12-27):** id `aec10ba4-bbc8-43a1-882c-4a8cdc31c468`, source `web`, type Refund, financial status partially refunded, refunded amount 0, refunded tax NULL, stored net 118.98, shipping 11.97, total 151.96, taxes 0, fee 4.71 (real, `shopify_order_tx`), one row for the order.
- **Test gap:** no test pins lines 916-928 (searched `tests/` for the variable names: none). A future edit could bring the old rule back with every test still green.

## Global Constraints
- Vanilla JS only: the test is plain Jest JavaScript, `const`/`let`, no `var`, no framework, no new npm package and no CDN library. Web Bluetooth untouched.
- UI: **none**. No button, modal, element, style or script tag is added, removed or moved; `index.html` is not touched. The in-app BACKFILL button already exists and keeps its mutex (`window.executeWithButtonAction`, labels ↻ BACKFILLING... then ✅ BACKFILLED) and its zero-refresh (`loadData(true)` then `renderAnalyticsDashboard()`); nothing in it changes. No new Close button, tap-zone or Flexbox work, so those constraints are not applicable.
- 4-state UX: not applicable (no data component is added); the BACKFILL button's existing states are unchanged.
- XSS: no DOM code is added or changed. `node scripts/xss-audit.js` must show no new finding.
- RLS: no row-security change. The one data write uses the owner's own command-line credentials (as the earlier SQL steps did); the admin-only rule on the ledger stays.
- Secrets: no `.env` file is opened or edited.
- Scope (CLAUDE.md § Scope): website objects only. `sales_ledger` (website table, one row written), `shopify-webhook` (website edge function, edited only if Owner question 1 is answered "extract"). No SK8Lytz phone-app table, rule, routine, right, edge function, scheduled job or limit is touched or logged. **This batch does not touch the sign-up path**, so no "also affects SK8Lytz phone-app sign-ups" line is needed.
- Engine files untouched: `tests/math-engine.test.js`, `tests/sales-engine.test.js`, `tests/forensic-engine.test.js`, `tests/fee-source-contract.test.js` and `tests/edge-function-security.test.js` pass **unmodified**. The 47-key insert pin in `tests/webhook-label-tags.test.js` (lines 138-155) is not edited.

## Options

### Option set 1: how to pin the rule (Owner question 1)
| | (a) Extract into a new sentinel block and test the real code | (b) Source-text pin plus a test of an equivalent copy, no webhook change |
|---|---|---|
| What changes | Webhook: lines 916-928 become two small named functions in a new marked block placed after the FEE TAX DECISIONS block and before `serve(async`; the handler calls them. Behaviour is identical. | Only tests change. |
| Tests run | The **real** webhook code, cut out of the source file (same loader as `tests/webhook-fee-tax-helpers.test.js` lines 10-29) | A copy of the rule written in the test file, plus a text match on the live line |
| Red first | Yes, naturally: the block does not exist, so every case fails until it does | Possible only by evaluating the old rule against a shipping-only fixture; the copy and the live line can drift apart while both stay green |
| Deploy | **Yes**: a webhook deploy at the end of `/ship-it` (automatic, after pre-flight checks). The code is a pure move, so live behaviour does not change. | None |
| Risk | Touches the order-intake path for a no-behaviour-change edit; mitigated by the parity cases below, the handler pins and the existing 47-key and handler-count pins, which stay intact because the new block sits **outside** the handler | None to production; weaker protection (text pins catch reformatting, not meaning) |
| Checked against the constraints | Trivial extraction: about 20 lines; no `import`, `Deno.`, `await` or database call inside; the existing guard "no `parseFloat(`" applies only to the **fee tax** block and the label-tag block, not to the new one (the label postage block already uses it once); the handler loses `parseFloat(order.total_refunded)` and keeps the `const rowRefundedAmount =` line that the existing pin at `tests/webhook-fee-tax-helpers.test.js` 431-438 expects | |
| **Decision** | **Recommended** (the extraction is trivial and every existing pin stays intact; this is the project's established pattern for webhook rules) | Alternative |

### Option set 2: how to repair #1063 (Owner question 2)
| | (A) One-row SQL data write | (B) Owner replays the latest stored event from the Webhook Events Log |
|---|---|---|
| How | `supabase/migrations/<timestamp>_repair_refunded_amount_one_row.sql` applied with `npx supabase db query --linked -f <file>`, after validation | Webhook Events Log window, select the stored event, press **Manually Run Selected** |
| Result | refunded amount 11.97, refunded tax 0 on that one row, nothing else | Same values, written by the real webhook code |
| Safety | Guarded by id, source and `refunded_amount = 0`; zero rows matched means "changed since review" and is reported; rollback file ready | Rewrites the whole row from the payload (fees locked, so unchanged) |
| Reliability | Deterministic | Not confirmed reliable; an unrelated admin-tool issue is open |
| **Decision** | **Recommended** | Fallback if the owner prefers it |

## What changes, by file

### `tests/webhook-refunded-amount.test.js` (new; default jsdom environment, no network, no database)
Written and shown RED before any webhook edit. See "Test plan".

### `supabase/functions/shopify-webhook/index.ts` (only if Owner question 1 = extract; Option (a))
- **New sentinel block** `// --- REFUNDED AMOUNT DECISION (BEGIN) ---` ... `(END)` placed directly after `// --- FEE TAX DECISIONS (END) ---` (line 408) and before `serve(async` (line 410). Only the allowed type notes (`: string`, `: number`, `: any`, optionally `[]`, as the other blocks); no return types, no `import`, no `Deno.`, no `supabase.`, no `await`.
  - `orderRefundedTotal(totalRefunded: any, refunds: any)`: the same arithmetic as lines 916-927 moved verbatim (the order's `total_refunded` as `parseFloat(...) || 0`; when that is 0 and there are refunds, the sum of every transaction whose `kind` is `refund` and `status` is `success`). Returns a number.
  - `rowRefundedAmountFor(orderTotal: any, isReturned: any, isFirstActiveRow: any)`: `(isReturned || isFirstActiveRow) ? orderTotal : 0`.
- **Handler (lines 912-929):** the comment block is kept and updated to name the rule; `let orderTotalRefunded ... forEach` becomes `const orderTotalRefunded = orderRefundedTotal(order.total_refunded, order.refunds);` and `const rowRefundedAmount = rowRefundedAmountFor(orderTotalRefunded, isReturned, isFirstActiveRow);`. The next line (`const rowRefundedTax = refundedTaxForRow(orderRefundedTax, rowRefundedAmount);`) and the insert literal (`refunded_amount: rowRefundedAmount,`, line 1012) are not touched.
- No change to the update path (lines 1080-1125), the fee lock, the label-tag blocks or any key list. `isFirstActiveRow` and `isReturned` stay computed in the handler (lines 853-863).
- Builder note: stored net is **not** changed by this (refunds stay out of stored net by design, lines 912-915).

### `supabase/migrations/<timestamp>_repair_refunded_amount_one_row.sql` (new; only if Owner question 2 = A) and `docs/plans/fix-refund-amount-sync_ROLLBACK.sql` (new)
Forward file, one statement inside one transaction: set `refunded_amount` to 11.97 and `refunded_tax` to 0 on the row id above, `WHERE id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468' AND "Source" = 'web' AND refunded_amount = 0 AND refunded_tax IS NULL`, `RETURNING id`. Exactly one row must come back. Rollback file: `UPDATE ... SET refunded_amount = 0, refunded_tax = NULL WHERE id = ... AND refunded_amount = 11.97`. The `<timestamp>` is fixed when the file is written. Never `supabase db push`.

### `tools/SK8Lytz_App_Master_Reference.md` (separate `chore(ledger)` commit, after the data lands)
- `## Database Schemas` (line 556 area, the `refunded_amount` writer note): **writer rule:** the webhook writes the order's total refunded amount on every fully returned row **and** on the first active row, so shipping-only and amount-only refunds are recorded; the total is Shopify's `total_refunded`, or the sum of successful refund transactions when that is empty; the engine takes the largest value across the order's rows, so the repeat on several rows never double counts; the CSV import writes it on new rows only; nothing else rewrites an existing row.
- Drift note: since the pre-v54 rule skipped shipping-only refunds, one historical row (#1063) was repaired on its run date by a one-row data write.
- Line 21 area: the 2026-12-23 webhook deploy is called v55 there and v54 in the ledger; make both read the same (the explore-mapper found the new rule live from v54; the builder re-checks the deploy history before choosing the wording).
- Line 799: wording "ledger BACKFILL" becomes "the in-app ↻ BACKFILL button".
- A line recording that the #1063 refund difference is cleared after the repair (only after Step 7 passes).

## Files Touched
For `/bucketlist` batching (the two parallel groups use disjoint files):
- tests/webhook-refunded-amount.test.js (new)
- supabase/functions/shopify-webhook/index.ts (only if Owner question 1 = extract)
- supabase/migrations/<timestamp>_repair_refunded_amount_one_row.sql (new; only if Owner question 2 = A)
- docs/plans/fix-refund-amount-sync_ROLLBACK.sql (new; only if Owner question 2 = A)
- tools/SK8Lytz_App_Master_Reference.md (separate `chore(ledger)` commit)
- docs/plans/fix-refund-amount-sync.md (this plan)

Throwaway files (gitignored `scratch/`, never committed): the replay script and its output, the before and after row exports.
Not touched: `assets/js/*`, `index.html`, `scripts/*`, `tests/setup.js`, `jest.config.js`, `eslint.config.mjs`, any `tests/*` other than the new file. If a builder finds one must change, it stops and reports.

## Test plan (red first)
`tests/webhook-refunded-amount.test.js`. Loader: reads the webhook source, cuts the block between the new sentinels, strips the allowed annotations and evaluates it (same pattern as `tests/webhook-fee-tax-helpers.test.js` 10-29). Cent-exact synthetic fixtures; amounts as strings the way Shopify sends them.

**Red first (Option (a)):** before any webhook edit the block does not exist, so the loader throws "REFUNDED AMOUNT DECISION block not found" and every case below fails. The builder shows `npx jest tests/webhook-refunded-amount.test.js` red, then edits the webhook, then shows it green.

**Red first (Option (b), if chosen):** no webhook edit exists, so redness comes from the fixture: the test evaluates the **pre-v54 rule text** (kept in the test as a labelled constant) on the shipping-only fixture and the case "first active row must carry the order refund" fails against it; the live-source pin (the exact line `const rowRefundedAmount = (isReturned || isFirstActiveRow) ? orderTotalRefunded : 0;`) fails against the pre-v54 source text. Weaker: shown only by evaluating the old text, not by running new code.

Cases (Option (a); Option (b) keeps cases 1-4 as a copy of the rule plus the text pins in case 5):
1. **Order total:** `total_refunded` `"11.97"` gives 11.97; `null`, missing, `""`, `"abc"` and `"0"` with no refunds give 0; with `total_refunded` empty and one refund holding a successful refund transaction of `"11.97"`, the fallback gives 11.97; two refunds of 5.00 and 6.97 give 11.97 (compared with `toBeCloseTo`, since the sum is a float sum exactly as the live code); a transaction that is not kind `refund`, or not status `success` (pending, failure, a `sale`) adds nothing; a refund with no `transactions` array adds nothing; `refunds` not an array gives 0; a non-zero `total_refunded` wins over the transactions (no double count).
2. **Row placement:** returned row gets the total; first active row gets the total; a second active row gets 0; an order with every line returned gives the total on each returned row and there is no active row (the same total on several rows is allowed because the engine takes the largest, pinned in the engine tests, not here).
3. **The #1063 shape (the regression):** one line item, no refunded line items (so not returned, first active), shipping-only refund of `"11.97"` (`order_adjustments` entry of kind `shipping_refund`, one refund transaction `"11.97"`, `total_refunded` once present and once null): the first active row gets **11.97**. A labelled constant holding the pre-v54 rule `isReturned ? total : 0` is evaluated on the same fixture and returns 0, proving the fixture really distinguishes old from new.
4. **Amount-only partial refund with several items:** two active lines, refund of 5.00 with no line items: first active row 5.00, second row 0.
5. **Handler wiring (source pins on the text from `serve(async` onwards, like `webhook-fee-tax-helpers.test.js` 400-440):** the handler calls `orderRefundedTotal(order.total_refunded, order.refunds)` and `rowRefundedAmountFor(orderTotalRefunded, isReturned, isFirstActiveRow)` exactly once each; no `parseFloat(order.total_refunded)` and no `kind === 'refund'` remains in the handler; `isFirstActiveRow = !isReturned && !orderLevelAssigned` is still the first-active rule; the insert literal still contains `refunded_amount: rowRefundedAmount,`; the update path never deletes `refunded_amount` (no `delete updatePayload.refunded_amount`); the existing `rowRefundedTax` line still follows the `rowRefundedAmount` line.
6. **Block hygiene:** the new sentinel pair exists exactly once each, BEGIN before END, after the FEE TAX DECISIONS end and before `serve(async`; the block has no `import`, `Deno.`, `supabase.`, `await`; it compiles as plain JavaScript after annotation stripping; it contains no `.insert(`, `.update(` or network call.

**Verify (green) commands:** `npx jest tests/webhook-refunded-amount.test.js tests/webhook-fee-tax-helpers.test.js tests/webhook-label-tags.test.js tests/edge-function-security.test.js` (the last three unmodified); `npm test` (current total plus the new cases); `npx eslint .` (0 errors, 0 warnings); `node scripts/xss-audit.js` (no new finding); `git diff --stat -- tests/edge-function-security.test.js tests/webhook-label-tags.test.js tests/webhook-fee-tax-helpers.test.js tests/setup.js` prints nothing; `git diff -- supabase/functions/shopify-webhook/index.ts` read line by line: only the block, the two handler lines and the comment.

### Read-only live replay (numbers kit; scratch only, not committed)
Dispatcher-written script in `scratch/` (same harness as the Profit Numbers Fix replays: the real `neogleamz-engine.js` in jsdom fed by read-only exports of the ledger saved through the read-only database tool; no write, no credential):
1. Run the engine over every ledger row as stored today ("old values").
2. Overlay refunded amount 11.97 and refunded tax 0 on the #1063 row ("new values") and run it again.
3. List every order whose engine net, gross or concession changes. **Expected set: exactly #1063.** Expected: net 118.98 to 107.01; gross captured 151.96 to 139.99; concession 11.97. Hub net 4,019.97 to 4,008.00 (an exact difference of 11.97). Any other order moving stops the batch.
4. After the repair and the in-app BACKFILL, re-run against the live stored values; the result must equal step 3 to the cent.

## Order of work (how /bucketlist should run the batch)
1. **Tests agent first** (file: `tests/webhook-refunded-amount.test.js`): write the failing tests and show them red.
2. **Then, in parallel with disjoint files:** (a) webhook builder (`supabase/functions/shopify-webhook/index.ts` only; money-path file, so run the implementer on `opus`); (b) data-repair author (migration and rollback files only; not applied yet).
3. Validation swarm (XSS validator, test and lint runner, test guide generator), then **one code commit** (implementers never commit).
4. Production sequence (below), the replay, then the docs `chore(ledger)` commit and the close gate.

## Implementation steps (per file, with verify commands)
1. **Tests first:** write `tests/webhook-refunded-amount.test.js`. Verify (expect RED): `npx jest tests/webhook-refunded-amount.test.js`.
2. **Webhook (Option (a)):** add the block, wire the two handler lines. Verify (expect GREEN): the Jest command in "Test plan", then `git diff -- supabase/functions/shopify-webhook/index.ts`. If any pin outside the new file goes red, stop (do not edit that test): that means the extraction is not trivial, switch to Option (b) and report.
3. **Repair files:** write the forward SQL and rollback SQL. Validate by reading only: the `WHERE` guard, one row, one transaction, `RETURNING id`; a read-only `SELECT` with the same `WHERE` returns exactly one row.
4. **Whole-suite gates:** `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.
5. **Pre-run checks (read-only, Claude):** re-read the live row and confirm it still has refunded amount 0 and refunded tax NULL; confirm no other partly refunded row has refunded amount 0; export `id, order_id, refunded_amount, net_profit` for all rows to `scratch/` (before-snapshot); confirm the Webhook Events Log still holds the latest #1063 event (for the Option (B) fallback only).
6. **Apply the repair (Claude, after validation, under the owner's single "proceed"):** `npx supabase db query --linked -f supabase/migrations/<timestamp>_repair_refunded_amount_one_row.sql`. Expected: exactly one row returned. No `NOTIFY pgrst` is needed (no column added).
7. **Verify (read-only, Claude):** `select id, refunded_amount, refunded_tax, net_profit, transaction_fees, fee_source from sales_ledger where id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468'` shows 11.97, 0.00, 118.98 (still), 4.71, `shopify_order_tx`; a count of rows whose refunded amount differs from the before-snapshot is exactly 1.
8. **Your turn (owner click):** reload the app, then NEXUZ, then SALEZ, then 🛍️ SHOPIFY ORDERZ, press **↻ BACKFILL** once (↻ BACKFILL, then ↻ BACKFILLING..., then ✅ BACKFILLED). Reload first so the browser holds the repaired row; the button reads the browser's copy. Claude then reads back #1063's stored net (expect 107.01) and the sum of stored net over all rows (expect today's total minus 11.97), and runs the replay step 4.
9. **Screens (Claude, read-only, local app with the owner logged in):** STATZ hub Net shows 4,008.00; PROFIT FORENSICZ still closes every order at $0.00 residual; no new console error. Screenshots only under `scratch/`.
10. **Webhook deploy (Option (a) only):** automatic at the end of `/ship-it` from `main`, after pre-flight checks (see below). The live version afterwards is read back and the next real order update confirms the refunded amount is still written.
11. **Docs and close gate:** Master Reference edits in a separate `chore(ledger)` commit; resolve this task's follow-up tokens; run `node scripts/followup-audit.js --closing fix-refund-amount-sync`.

## Production Changes (owner approval)
Your single "proceed" approves every line below; nothing asks again.
- **SQL (one row of data, no schema change):** `supabase/migrations/<timestamp>_repair_refunded_amount_one_row.sql`, applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`. In plain English: on one ledger row of one website Shopify order (#1063) it sets the refunded amount from 0 to 11.97 (Shopify's shipping-only refund) and the refunded tax to 0. It cannot touch any other row (guarded by the row id, source and "refunded amount is still 0"). Additive and safe for the old code: the old and new webhook write the same value on a later delivery. No `NOTIFY pgrst` (no column added). Verified with read-only queries. Never `supabase db push`. *Rollback:* `docs/plans/fix-refund-amount-sync_ROLLBACK.sql` (puts 0 and NULL back on that one row, guarded).
- **Production data write 2 (your click): the in-app ↻ BACKFILL button** after reloading the app. It rewrites stored net profit on every ledger row from the engine; the only value expected to change is #1063's (118.98 to 107.01). Rollback: the before-snapshot taken in Step 5 (kept under `scratch/`), and the owner's FULL SQL BACKUP if one was taken.
- **Owner's FULL SQL BACKUP (optional, Owner question 3):** CONNECT ENGINE, then FULL SQL BACKUP before Step 6; Claude first checks that Docker and the local engine are up and offers to start them. The repair changes one row and has its own rollback file, so this is a safety net, not a gate.
- **Edge function deploy (Option (a) only):** `shopify-webhook`, deployed automatically at the end of `/ship-it` from `main`, after the pre-flight checks (diff against the deployed v58 shows only the moved refunded-amount code, every column the function writes exists, the schema cache is current), then the live version is verified. The change is a no-behaviour-change move of existing code. If Option (b) is chosen: **None**.
- **Option (B) fallback (only if the owner chooses it instead of the SQL write):** one **Manually Run Selected** click in the Webhook Events Log on the stored #1063 event; it would write the same two values through the real webhook. No SQL file then.
- **Read-only items:** the replay, the verification queries, the browser checks. No environment file is opened by Claude.
- **Listed so nothing surprises you (not production changes):** the code commit on the branch (tests, webhook, migration file, rollback file) and the docs commit; both merge only through `/ship-it`.

## UI Topology
None. No button, modal or element is added, removed or moved; the Master Reference Mermaid blueprint is unchanged. (The in-app ↻ BACKFILL button and the Webhook Events Log button already exist and are only clicked.)

## Database Changes
- **Schema:** none. No new table, column, index, policy or grant. All columns used (`refunded_amount`, `refunded_tax`, `net_profit`) already exist; row security on `sales_ledger` is unchanged.
- **Data:** one row of the website table `sales_ledger` (see Production Changes). No SK8Lytz phone-app object is touched.
- **Rollback SQL path:** `docs/plans/fix-refund-amount-sync_ROLLBACK.sql` (data only; created if Owner question 2 = A).
- **Master Reference `## Database Schemas` update (required, docs commit):** the writer rule for `refunded_amount` described under "What changes, by file".

## Numbers that move
Read-only expectation, 2026-12-27. The replay is authoritative.

| Number | Before | After | Why |
|---|---|---|---|
| #1063 stored refunded amount | 0.00 | 11.97 | the repair |
| #1063 stored refunded tax | NULL | 0.00 | the repair (Shopify attributed no tax to the shipping refund; the order's tax is 0) |
| #1063 stored net profit | 118.98 | 107.01 | after the in-app BACKFILL: engine subtracts the 11.97 concession (118.98 - 11.97 = 107.01) |
| #1063 gross captured (engine) | 151.96 | 139.99 | concession of 11.97 comes off the captured amount |
| Hub net (STATZ) | 4,019.97 | 4,008.00 | 4,019.97 - 11.97 |

- **Expected set:** only #1063. The hub gross figure moves by whatever the replay reports for #1063's gross (expected 11.97); the exact before and after are taken from the replay, not estimated here.
- **Unchanged:** every other order's refunded amount, refunded tax, fee, net and journal line; the PROFIT FORENSICZ bridge still closes to $0.00 on every order; the fee on #1063 (4.71, real) and its real-fee label.
- **New orders:** no behaviour change (the live rule already records shipping-only refunds).

## Review Focus
1. **The repair guard:** the `WHERE` clause must match exactly one row and nothing else; check the SQL returns one id and the rollback restores it.
2. **Extraction parity (Option (a)):** the new functions must behave exactly like lines 916-928 did (same float sum, same `|| 0`, same fallback only when the total is 0); a wrong move would change what the webhook stores on every order.
3. **The new block stays outside the handler:** the handler-count pins in `tests/edge-function-security.test.js` and the 47-key pin must pass unmodified; the `const rowRefundedAmount =` line must remain before the `rowRefundedTax` line.
4. **The test really fails against the old rule:** case 3 must show the old rule returning 0 for the shipping-only fixture, and the whole file must be red before the webhook edit.
5. **BACKFILL order:** the in-app button reads the browser's copy of the ledger, so it must be pressed after the repair and after a reload; otherwise stored net stays 118.98.

## Owner questions
1. **How should the rule be pinned?** (a) Extract it into a small tested block in the webhook: needs one automatic webhook deploy at `/ship-it`, behaviour unchanged. (b) A text pin plus a test of a copy: no deploy, weaker. **Default: (a).**
2. **How should #1063 be repaired?** (A) One guarded SQL data write with a rollback file, applied during `/bucketlist`; (B) you replay the stored event from the Webhook Events Log (not confirmed reliable). **Default: (A).**
3. **Take a FULL SQL BACKUP first?** The change is one row with its own rollback file. **Default: no, skip it** (you may say yes for extra safety).
4. **Docs wording:** record the refunded-amount writer rule, the v54/v55 fix and "in-app ↻ BACKFILL button" in the Master Reference after the data lands. **Default: yes.**

## Out-of-scope findings
Threshold applied (website scope; a real bug a user can hit, or Medium-or-higher security). Details of the first two stay private in `scratch/` until fixed (neutral wording here).
- Database review items found during mapping; details held in scratch → 📥 Logged to Inbox
- One server-side maintenance item found during mapping; details held in scratch → 📥 Logged to Inbox
- An admin-tool issue seen once during testing, not yet explained → 📥 Logged to Inbox
- One further preview-flagged item awaits owner review → 🚫 No task: below threshold (explained by exchange pricing from Batch 1)
- N minor items below threshold (documentation wording drift and similar): not listed. → 🚫 No task: below threshold

## Follow-ups
(none yet; filled at the close gate)

## Batch 1 evidence
- Root cause: the pre-v54 webhook rule stored a refund only on fully returned rows; #1063's shipping-only refund stayed 0 on all 21 processed deliveries; the rule was fixed in v54 (2026-12-23) and #1063 received no later delivery.
- Tests red first: 37 failed / 3 passed of 40 (block missing); after the move 40/40; whole suite 64 suites, 3254/3254; ESLint 0; XSS scanner unchanged.
- Repair applied 2026-12-27 with `npx supabase db query --linked -f` (exactly one row): #1063 refunded amount 0 → 11.97, refunded tax NULL → 0.00.
- Owner reloaded and clicked ↻ BACKFILL: #1063 stored net 118.98 → 107.01; total stored net 4,019.97 → 4,008.00 (exactly −11.97, no other order moved); 41 real fees intact.
