# Plan: Profit Numbers Fix, Pass 2 (`feat/profit-numbers-fix`)

## Batch 2 of 4: Schema + engine fees / refunded tax

Batch 2 of 4 is "B2, Schema plus real fees and exact refunded tax in the engine" (the four batches are: B1 engine corrections, already built; B2 this one; B3 webhook plus screens; B4 backfill plus verify). This pass plan builds on the baseline [feat-profit-numbers-fix.md](feat-profit-numbers-fix.md) (read-only, not edited) and the older detail in [feat-real-fees-and-exact-refunded-tax.md](feat-real-fees-and-exact-refunded-tax.md) (read-only). Batch 1 is in [feat-profit-numbers-fix-pass1.md](feat-profit-numbers-fix-pass1.md). It follows the accounting ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md): tax out of gross (DR-1), COGS frozen at sale (DR-2), net per unit sold (DR-3), fees actual where trusted and estimates badged (DR-4). Where the older plans disagree with this one, this one wins (the baseline's file names, line numbers and "any signed-in account" row rule are stale; see "What changed since the baseline").

Only read-only queries were run while planning (Supabase MCP `SELECT` on `information_schema`, `pg_policies`, `pg_class`, `pg_proc` and the website sales ledger). Nothing was applied, deployed or written. No customer names, emails, addresses or tracking numbers appear in this file: order numbers and dollar amounts only. All test fixtures are synthetic.

Plain-English labels used here: "Carrier row" means the one row per order that carries order-level money (fee, shipping, tax, refund). "REAL fee source" means a fee that came from a payment record (`shopify_order_tx`, `shopify_balance_tx`, `channel_report`) rather than from our own estimate. "Writer lock" means the rule that no screen or button may replace a stored real fee with an estimate. "Replay" means running the old and the new engine over every live ledger row (read-only, files under `scratch/`) and comparing every number. "Soft-fail" means a failed optional load never stops the app from opening.

## Goal
Give the single profit calculator (`runForensicAccounting`, `assets/js/neogleamz-engine.js`) the ability to use (1) a dated per-channel fee-rate table instead of two hard-coded constants, (2) a real processing fee when a trusted record is stored on the order, and (3) the exact refunded sales tax when it is stored, and teach every save button to leave a stored real fee alone. The database gets two empty columns and one small rate table (seeded with today's constants).

**The acceptance bar for B2 is that no number on any screen moves.** Nothing in the live ledger has a fee source or a refunded-tax value yet (B2 writes no data into existing rows), so every order must take the exact same arithmetic path as today, and the replay must show zero differences down to the cent.

## Type
`[Type: numbers, backend]`.
- Numbers kit: failing tests first (shown red before any engine edit), cent-exact synthetic fixtures, every number that moves is listed (none expected), a live replay of the old engine against the new one over all live rows, the builder for the engine file runs on `opus`.
- Backend kit: schema read first (done, see below), an options table for each schema choice, rollback SQL written in advance, RLS on the new table, additive and safe for the old code, `NOTIFY pgrst` after the columns are added, read-only verification queries listed.

## What changed since the baseline (verified 2026-12-26, read-only)
- Sales ledger rows are now readable only by admin accounts (policy `sales_ledger_admin_all`, condition `(SELECT is_admin())`). The new rate table follows the same pattern (admin only). The baseline's "one policy for any logged-in user" wording is stale.
- The ledger-load function `loadData` is in `assets/js/system-app-core.js` (about :513-533), not `index.html` (there are no inline scripts). `index.html` is not touched in B2.
- The baseline migration name `20261225000100_...` sorts before migrations already in the folder (the latest is `20261225170000_restrict_sop_media_to_admin.sql`). B2 uses `20261226100000_real_fees_and_refunded_tax.sql`.
- Line numbers moved after Batch 1; the live ones are quoted below.
- **New finding that changes B2's file list:** the FULL SQL BACKUP export (NEXUZ, `executeExport` in `assets/js/system-tools-module.js` about :1723-1741) asks the database for every table in the `public` schema and stops with "Export stopped: the database has tables the backup does not know about" if one is in neither `APP_TABLES` nor `IGNORED_TABLES` (pinned by `tests/backup-schema.test.js`). Creating `channel_fee_rates` therefore **blocks the live site's FULL SQL BACKUP** (it fails closed: nothing is exported, nothing is lost) from the moment the migration is applied until a client that lists the new table ships. B2 adds the table to `APP_TABLES` and handles the ordering (Owner question 15, Production Changes).
- A sixth writer of the fee columns exists: the BRAINZ backup restore upserts whole ledger rows (`system-tools-module.js` about :1482 and :1903). See Owner question 14.

## Global Constraints
- Vanilla JS only; `const`/`let` (no `var` in new code); no framework, no new library or npm package. Web Bluetooth untouched. No new script file is added to `index.html`, so the pinned script order in `tests/csp-policy.test.js` does not change.
- No markup, CSS or layout is added or changed in B2 (the rate panel and the fee badges are B3). Flexbox, 48px tap zones, the "Close"-button wording and the no-negative-margin rule therefore have nothing to apply to. If a builder finds it needs any markup it stops and reports.
- XSS (only the CLAUDE.md allowed patterns, never the ternary): B2 adds **no HTML sink**. New engine text fields (`feeBasis`, `feeSource`, `feeRejected`, `taxRefundBasis`) are values from fixed lists chosen in code; a raw `fee_source` string from the database is never copied into any output, log line or attribute (a value not on the fixed list is treated as "estimated" and echoed as an empty string). The new `sysLog` lines are fixed text with no database or error text. Run `node scripts/xss-audit.js` and confirm the finding count does not rise; hand-read every changed line near a sink in `sales-module.js` and `system-tools-module.js` (one list entry only).
- RLS (see Security below): one new table, RLS on, one admin-only policy, rights revoked from the logged-out role and from PUBLIC. `sales_ledger` rules are unchanged; the two new columns inherit them.
- 4-state UX (B2 is data loading only, nothing is drawn): Loading = the existing boot progress; Error with fallback = the rate query fails or the table is missing, the app still opens and the engine uses the built-in constants (status `error`); Empty = the table exists but has no rows, constants apply (status `empty`); Success = rows loaded (status `ok`). The status is exposed as `window.channelFeeRatesStatus` for B3's panel.
- UI mutex (`window.executeWithButtonAction`): no new database-writing button. The existing BACKFILL button and the Sandbox "COMMIT TO LEDGER" button keep their current mutex wrappers and labels untouched.
- Zero-refresh: engine output is recomputed on every render, so nothing needs a manual refresh. Existing re-render calls are kept exactly: after a type edit `renderSalesTable()`, `renderInventoryTable()`, `renderAnalyticsDashboard()`; after a cell edit the same set; after an alias resolve the same set it has today; after BACKFILL `loadData(true)` (which re-renders everything including `renderSalesTable()`) then `renderAnalyticsDashboard()`; after Sandbox commit `renderSalesTable()`.
- Frozen COGS (DR-2): no change to how `cogs_at_sale` is read or written. The BACKFILL fix (below) still fills a snapshot only when it is missing.
- Scope (CLAUDE.md § Scope): website objects only. `sales_ledger` (website; two new columns), `channel_fee_rates` (new, website), RPC `get_active_schema_tables` (website, read-only, unchanged), `is_admin()` (shared helper, called read-only, **not changed**). No edge function is touched in B2 (`shopify-webhook` and `shopify-force-sync` are B3 and later). No SK8Lytz phone-app table, rule, routine, right, edge function, scheduled job or limit is touched. **This batch does not touch the sign-up path**, so no "also affects SK8Lytz phone-app sign-ups" line is needed.
- Carrier-row choice, line revenue rules and the cent quantizer from Batch 1 are unchanged.
- Old-code safety: before and after the migration the previous client keeps working (it reads `select('*')` and ignores unknown columns; it never writes the two new columns), except the one backup-export behaviour above.

## Security: XSS and RLS
**XSS.** No new `innerHTML`, `insertAdjacentHTML`, `outerHTML` or `document.write`. Hostile values are handled in the engine contract: a `fee_source` such as `<img onerror=...>` or `SHOPIFY_ORDER_TX` (wrong case) is not in the fixed list, so the fee is treated as an estimate and `engineParts.feeSource` stays `''`. A `transaction_fees` or `refunded_tax` that is not a finite number is rejected (fee) or treated as unknown (tax). The database `CHECK` on `fee_source` is the second guard.

**RLS and rights for `channel_fee_rates` (website table).**

| Option | What it is | Why / why not |
|---|---|---|
| **A (chosen): one admin-only rule for every command** | `FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()))`, same shape as `sales_ledger_admin_all` | The rates only matter to the profit math over ledger rows that only admin accounts can read anyway; matches the existing admin-only rule on the sales ledger; one rule, easy to check |
| B: any signed-in account | `USING (true)` for `authenticated` | A looser rule than the sales ledger's; a rate table is not sensitive, but it would be the only finance table with a different rule; no benefit |
| C: read for any signed-in account, write for admins | two rules | More rules to verify for no gain (non-admin accounts cannot read the ledger the rates feed) |

Rights: `REVOKE ALL ON TABLE public.channel_fee_rates FROM PUBLIC, anon, authenticated` (then re-grant); `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated`; `service_role` keeps its full rights. No TRUNCATE, REFERENCES, TRIGGER or MAINTAIN is granted to the app roles. A non-admin account would get "no rows"/an error from the rate query; the app then soft-fails to constants (and a non-admin cannot read the ledger anyway).

## Schema options (backend kit: engineering:architecture options table)

| Question | Option | Pros | Cons | Decision |
|---|---|---|---|---|
| Where do fee rates live? | **A. New table `channel_fee_rates`**, one row per (channel, start date) | typed columns with checks (percent 0..1, flat >= 0, channel list), clear history by date, one row per rate change, owner-approved in the baseline, easy to list in the B3 panel | a new public table is a new object to secure and to add to the backup list | **Chosen** |
| | B. One JSON row in the existing `app_settings` table | no new table, already admin-only, already in the backup list (so no export-guard problem) | no database checks on values, history is one blob that is overwritten, harder to add one row at a time, validation only in JS | Alternative if the owner prefers no new table (Owner question 15) |
| | C. Keep constants in code | nothing to deploy | the owner cannot change a rate without a code release; no history | Rejected (baseline Q-F3 asked for an in-app panel) |
| How is the fee origin stored? | **A. One nullable text column `fee_source` with a CHECK** (`estimated`, `shopify_order_tx`, `shopify_balance_tx`, `channel_report`), NULL = estimated | additive, no mass update, old code unaffected, one value per row | none material | **Chosen** |
| | B. A boolean `fee_is_real` | simpler | cannot say which source; B4 needs to avoid downgrading a higher-trust source | Rejected |
| | C. A separate fee-detail table | full history | far larger; baseline dropped the report-lines table | Rejected |
| How is refunded tax stored? | **A. `refunded_tax numeric(10,2)` NULL, NULL = unknown (engine uses the existing pro-rata), 0 = captured, none** | the engine can tell "none" from "not captured yet" | none | **Chosen** |
| | B. Default 0 | simpler | cannot tell "not captured" from "none"; would move numbers for every refund today | Rejected |
| Rate history edits | **A. One rule for every command, history is append-only by convention** | the owner can fix a typo | an admin can edit history (the B3 panel only offers "add") | **Chosen** (Owner question 12) |
| | B. Only SELECT and INSERT rules (no edit, no delete) | history cannot be altered through the app | a typo needs a SQL fix run by Claude with approval | Alternative |

## What changes, by file

### `assets/js/neogleamz-engine.js` (live line numbers, verified 2026-12-26)
1. **Rate lookup (`getEngineStripeFee`, :480-491).**
   - Signature becomes `(amt, source, saleDate)`; the two-argument call used by `getHistoricalNetProfit` (:534, tests only), `getEnginePredictiveMetrics` (:545, used by `ceo-module.js` and the engine's forecast code) and the unmodified `tests/math-engine.test.js` / `tests/sales-engine.test.js` keeps working and gives identical numbers.
   - New helper `window.normalizeFeeChannel(source)`: lower-case and trim; contains `manual` -> `manual`; contains `ebay` -> `ebay` (so `ebay-us` is eBay); contains `etsy` -> `etsy`; contains `tiktok` -> `tiktok`; anything else, including `shopify_draft_order`, an empty value and the odd numeric source seen in live data -> `web`. The order of the checks (manual first, then eBay) is exactly today's.
   - If `window.channelFeeRatesDB` has a usable row for the channel whose start date is on or before the sale date (string compare of `YYYY-MM-DD`; no sale date means the latest row), the fee is `amount x percent + flat fee`; the latest start date wins. A row with a non-finite value, a negative value, or a percent above 1 is skipped as if it were not there (the previous valid row, else the built-in constants, apply). With no table or no row the built-in constants apply (`manual` -> 0, eBay -> `amount x EBAY_BLENDED_FEE`, others -> Stripe formula). `amount <= 0` still returns 0 first, and the result is never quantized here (the engine quantizes once, as today).
   - Because the seed rows hold the same decimal values as the constants (0.029 / 0.30, 0.2388 / 0, 0.029 / 0.30, 0.029 / 0.30, 0 / 0), the arithmetic is the same two operations on the same doubles, so results are bit-identical (pinned by an exact-equality grid test, below).
2. **Rate-load helper.** New `window.applyChannelFeeRatesResult(res)`: given the `{ data, error }` of the soft-fail query it sets `window.channelFeeRatesDB` (array, or `null` on error or a non-array) and `window.channelFeeRatesStatus` (`'ok'` rows loaded, `'empty'` zero rows, `'error'` failed). It never throws. `loadData` only calls it (tested without loading `system-app-core.js`).
3. **Fee source contract in `runForensicAccounting`** (harvest loop at :664-703, fee at :900-907).
   - Remove the dead payout branch: `exactPayoutTotal` (:646), its harvest (:669) and the `if (exactPayoutTotal > 0)` branch (:902-906). The engine then never reads a payout under any key.
   - New helper `window.isRealFeeSource(src)`: true only for the three REAL values by exact string match (no trimming, no case folding).
   - Harvest, in carrier-key order like the other order-level maxima: among rows whose `fee_source` is a REAL value, collect `transaction_fees`. The order-level real fee is the **largest** value, so the capture row can be any row and input order cannot matter.
   - Trust rule (ADR DR-4(d), all compared in whole cents to avoid float edges): reject with `feeRejected` = `'invalid'` (a real row with a non-finite fee), `'negative'` (any real row below 0), `'conflict'` (two real rows holding different non-zero values; equal copies are fine), `'over-cap'` (fee above 15% of the order's captured amount, 30% for eBay). A rejected fee falls back to the estimate and the reason is emitted. An accepted fee is quantized once with the same cent quantizer. A real fee of exactly $0 on a priced order is accepted as a real zero (ADR rule 0 <= fee); it is pinned by a test and listed in Review Focus.
   - The estimate path passes the carrier row's `sale_date` as the new third argument.
   - `fee_source` of `NULL`, empty, `estimated`, or any value not on the list means "estimate"; a stored non-zero `transaction_fees` is then ignored, exactly as today.
   - A real fee is accepted on refunded orders (owner default Q-F4: refunded orders keep their real fee).
4. **Emit in `engineParts` (v stays 1, additive keys only)** at :972-989: `feeBasis` becomes `'Actual'` (Shopify sources), `'Channel report'`, `'Estimated'` (fee non-zero, estimate) or `'None'` (fee 0, as today); new `feeSource` (the accepted fixed value or `''`), `feeRejected` (`''` or one of the four reasons) and `taxRefundBasis` (`'Exact'`, `'Estimated'`, `'None'`). They are set on the carrier row; other rows get `'None'`/`''`. Update the docblock (:567-593). `engineParts` is never a database column and is already stripped by every writer.
5. **Exact refunded tax** (:915-917 and the use at :956-957). Harvest `refunded_tax` as the largest finite value >= 0 across rows (null, empty, negative or non-numeric counts as "unknown"). If one exists: `orderTaxRefunded = q2(min(refunded_tax, concession, order tax collected))` when there is a concession and order tax, else 0; `taxRefundBasis = 'Exact'`. If none exists: the existing pro-rata line runs **unchanged** (`q2(min(tax, concession x tax / trueOrderCaptured))`), basis `'Estimated'`. No concession or no tax: basis `'None'`. The net adjustment (`r.net -= (orderConcession - orderTaxRefunded)`) and the Gross subtraction keep their form, so the journal identity (entries sum to net) still holds for any value up to the cap.
6. **Writer-lock helper.** New `window.feePersistFields(orderRows, fee)`: returns `{}` when **any** row of the order carries a REAL `fee_source` in its stored value (not the engine's trust decision), else `{ transaction_fees: fee }`. Always returns a fresh object. This keeps a rejected-but-stored real fee from being replaced by an estimate later.
7. **Not touched in the engine:** carrier choice, line revenue rules, the D19-D21 rules, the `isCostOnlyItem` flag.

### `assets/js/system-app-core.js` (soft-fail load only)
In `loadData` (:513-533) add a tenth query to the `Promise.all`: `supabaseClient.from('channel_fee_rates').select('*').order('effective_from', { ascending: false })`, with a rejection handler so a thrown network error becomes `{ data: null, error }` instead of failing the whole boot. Right after the `Promise.all` resolves (before `salesDB` is set at :675 and before the first `renderSalesTable()` at :747) call `window.applyChannelFeeRatesResult(rateR)`. **Do not** add it to the throw list at :530-533. On error: `console.warn` and one fixed-text `sysLog` ("Fee rate table unavailable, built-in rates in use."), never the error text. `loadData(true)` (silent refresh) reloads the rates too.

### `assets/js/sales-module.js` (writer lock at four write sites, plus memory mirrors)
Replace each direct `transaction_fees` write with `window.feePersistFields(forensicResults, <fee>)`, keeping `net_profit` writes as they are:
- Alias resolve, about :470-495 (`mainRow.transaction_fees = fLine.fee` and the `dbPayload` key).
- Type edit, about :1029 (row) and :1035 (siblings).
- Cell edit, about :1114 (row) and :1124 (siblings).
- Sandbox commit `click_commitSimToLedger`, about :1426 (payload) and the two in-memory mirrors about :1451 and :1461.
The sibling memory mirror loops (`Object.keys(sibPayload).forEach`) already copy whatever was written, so they follow automatically. The CSV sync insert (:680-694, :762-767) never writes the engine fee and is unchanged. The display cells that read `dbActualPayout` (:906, :939-940) are left for B3 (they only show `--`).

### `assets/js/analytics-module.js` (ledger BACKFILL)
1. Writer lock: `backfillPayload = { net_profit: roundedNet, ...window.feePersistFields(forensicResults, roundedFee) }` (about :419-428). The COGS-snapshot fill rule stays exactly as it is.
2. **Owner-approved gap fix (B1 answer Q9):** replace the three-way row match at about :430-441 with a match on the row's own unique id: `.eq('id', sim.id)`. Today a row without a `line_item_id` is matched by order + SKU and **skipped when its type starts with "Refunded -"**, so stored profit on #1014 and #1037 cannot be refreshed. Every engine row carries the ledger `id` (uuid primary key). Live check: 54 of 94 rows have no line id and none share an order + SKU, so matching by id updates exactly the same rows as today plus the two skipped refund rows. A defensive fallback to the old match is kept only for a row object with no `id` (cannot happen with ledger rows). This only changes what the BACKFILL button will write **when you click it**; B2 itself writes nothing.

### `assets/js/system-tools-module.js` (backup list, one line)
Add `{ tableName: 'channel_fee_rates', sheetName: 'Channel_Fee_Rates', conflictKey: 'id' }` to `APP_TABLES` (about :1465-1493, keep alphabetical), so FULL SQL BACKUP keeps working and the rate table is backed up and restorable. The sheet name is 17 characters (limit 31). No other change in this file (the fee columns in the Sandbox column lists at :910 and :981 are display only).

### `supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql` (new, applied during /bucketlist after validation)
One transaction, idempotent, additive. Statements in order:
1. Before-record in transaction-local settings: count and fingerprint of all existing `public` row rules, the `sales_ledger` table rights, the row-security setting of every public table, the routine rights, and the `sales_ledger` row count.
2. `ALTER TABLE public.sales_ledger ADD COLUMN IF NOT EXISTS fee_source text;` plus a `CHECK` named `sales_ledger_fee_source_check` (NULL or one of `estimated`, `shopify_order_tx`, `shopify_balance_tx`, `channel_report`), dropped and re-added so the list can be widened later by re-running an edited copy.
3. `ALTER TABLE public.sales_ledger ADD COLUMN IF NOT EXISTS refunded_tax numeric(10,2);` (NULL = unknown, 0 = captured, none). Both columns are nullable with no default, so no existing row changes and no table rewrite happens. `COMMENT ON COLUMN` for both (the meaning of NULL).
4. `CREATE TABLE IF NOT EXISTS public.channel_fee_rates` with these columns: `id uuid` primary key (`gen_random_uuid()`), `channel text not null` (CHECK in `web`, `ebay`, `etsy`, `tiktok`, `manual`), `pct_rate numeric(7,5) not null` (CHECK 0 to 1), `flat_fee numeric(10,2) not null default 0` (CHECK >= 0), `effective_from date not null`, `note text`, `created_at timestamptz not null default now()`, `created_by uuid default auth.uid()`; `UNIQUE (channel, effective_from)`.
5. Seed five rows dated `2000-01-01` equal to today's engine constants: web 0.02900 + 0.30, ebay 0.23880 + 0.00, etsy 0.02900 + 0.30, tiktok 0.02900 + 0.30, manual 0 + 0 (`ON CONFLICT DO NOTHING`). Notes say "seed = engine constant, placeholder".
6. `ENABLE ROW LEVEL SECURITY`; the admin-only rule `channel_fee_rates_admin_all` (see Security); `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (then re-grant); `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated`; `GRANT ALL ... TO service_role`.
7. Self-check (a `DO` block; any failure raises and cancels the whole transaction): both columns exist and are nullable; the CHECK exists and has no violating rows; the new table has row security on and exactly one rule with the expected role, command and admin condition; the logged-out role and PUBLIC hold no right on the new table; exactly five seed rows with the planned values; the `sales_ledger` rule set, row count and rights, every other table's rule fingerprint, and all routine rights are unchanged; the total rule count rose by exactly one.
8. After `COMMIT`: `NOTIFY pgrst, 'reload schema';`.
The file header records the plan, the rollback path, the apply command, the verification queries, and "never `supabase db push`".

### `docs/plans/feat-profit-numbers-fix_ROLLBACK.sql` (new, written before the migration is applied)
Contains, as commented steps the owner approves before running: (1) precondition read-only counts of rows whose `fee_source` or `refunded_tax` is not NULL (if non-zero, save them first; B4 will have written some); (2) **only after** the B3 webhook version that writes these columns is rolled back and redeployed and the client that lists the table in the backup list is reverted: drop the rule, drop the table, drop the CHECK and both columns; (3) a note that leaving the nullable columns and the table in place is also a safe rollback; (4) a note that if the table is dropped while a client with the backup-list line is live, the backup export will fail on that table, so revert the client first.

### Tests (details below)
`tests/forensic-engine.test.js` (extended), `tests/fee-source-contract.test.js` (new), `tests/ledger-backfill.test.js` (new), `tests/backup-schema.test.js` (extended by one pin). `tests/math-engine.test.js` and `tests/sales-engine.test.js` must pass **unmodified**.

## Files Touched
For `/bucketlist` batching (parallel agents get disjoint files; see "Order of work"):
- assets/js/neogleamz-engine.js
- assets/js/system-app-core.js
- assets/js/sales-module.js
- assets/js/analytics-module.js
- assets/js/system-tools-module.js (one `APP_TABLES` line only)
- tests/forensic-engine.test.js
- tests/fee-source-contract.test.js (new)
- tests/ledger-backfill.test.js (new)
- tests/backup-schema.test.js (one added pin)
- supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql (new)
- docs/plans/feat-profit-numbers-fix_ROLLBACK.sql (new)
- docs/plans/feat-profit-numbers-fix-pass2.md (this plan)

Deviations from the baseline's B2 list, with reasons: `index.html` is **not** needed (the loader is in `system-app-core.js`); `system-tools-module.js` and `tests/backup-schema.test.js` are **added** (backup-list guard); two new test files are added (helper contract, BACKFILL). `scratch/b2-replay.js` and its data files are gitignored and are not Files Touched entries.

Docs, in a separate `chore(ledger)` commit right after the migration is applied and verified (never mixed with code): `tools/SK8Lytz_App_Master_Reference.md` (`## Database Schemas`: the two new `sales_ledger` columns plus the fee, payout, refund and tax columns the reference does not document today, the `channel_fee_rates` table with its admin-only rule and revoked rights, the backup-list entry; §10.B fee contract: rate table, trust rule, writer lock, dead payout branch removed, exact refunded tax), and the ledger line. `docs/architecture/statz-profit-forensicz.md` is **not** marked resolved in B2 (fees are not "resolved" until real data lands in B4).

## Test plan (test-first for `assets/js/neogleamz-engine.js`; it has `tests/forensic-engine.test.js`)
All fixtures are synthetic and use the existing `line()` helper. Amounts in cents. Every new fixture is added to the `FX` map so the existing "every fixture is permutation invariant" test and the residual checks cover it automatically. Cents below were hand-calculated from the engine arithmetic; the builder re-derives each by hand and shows the derivation.

**New fixtures in `tests/forensic-engine.test.js`** (base shape "FX-1": price 100, discount 10, shipping 8, tax 5, total 103, snapshot COGS 20, label 6.50; estimate fee 3.29; net 68.21):

| Fixture | Rows / change | Expected |
|---|---|---|
| FF-1 real fee on the carrier row | FX-1 with `fee_source` `shopify_order_tx`, stored fee 2.75 | fees 275, net 6875, residual 0; `feeBasis` `Actual`, `feeSource` `shopify_order_tx`, `feeRejected` `''` |
| FF-2 real fee on a non-carrier row | two Standard rows (line ids 1 and 2): row 1 price 60, shipping 8, tax 5, total 0, COGS 10; row 2 price 40, total 113, COGS 10, stored fee 3.50 with source `shopify_order_tx` | carrier is row 1; fees 350, gross 10800, cogs 2000, net 8450, residual 0; identical for reversed input |
| FF-3a negative | FX-1, real, fee -1.00 | fee 329, net 6821, `feeRejected` `negative`, `feeBasis` `Estimated` |
| FF-3b cap boundary | FX-1, real, fee 15.45 then 15.46 (15% of 103.00) | 15.45 accepted: fees 1545, net 5605; 15.46 rejected `over-cap`: fee 329 |
| FF-3c eBay and web caps | eBay shape (price 50, total 50, label 5, COGS 10): real 15.00 / 15.01; same shape on web: 7.50 / 7.51 | eBay 15.00 accepted, net 2000; 15.01 rejected, fee 1194, net 2306; web 7.50 accepted; 7.51 rejected, fee 175, net 3325 |
| FF-3d conflict | FF-2 with row 1 real 3.00 and row 2 real 3.50; then both 3.50 | different: `conflict`, estimate 3.58, fees 358, net 8442; equal copies: accepted, fees 350 |
| FF-3e invalid / hostile | real source with a non-numeric fee; `fee_source` set to markup text and to `SHOPIFY_ORDER_TX` (wrong case) with a stored fee | non-numeric: `invalid`, estimate; hostile or wrong-case source: treated as estimated, `feeSource` `''`, fee 329, nothing echoed |
| FF-3f real zero (pin) | FX-1, real, fee 0 | fees 0, net 7150, `feeBasis` `Actual` |
| FF-4 unlabelled stored fee | FX-1 with stored fee 2.00 and `fee_source` NULL, empty or `estimated` | fee 329, `feeRejected` `''` (the stored value is ignored) |
| FF-5 payout ignored | FX-1 with `dbActualPayout: 90` and `actual_payout: 90` | fee 329, net 6821. **Red first**: today's engine returns fee 1300 for this input (that is the dead branch the test pins away) |
| FF-6 voided base | an order whose captured base is 0 with a real fee | fee rejected `over-cap`, fee 0 (documented limitation, no live example) |
| FR-rate-1 dated lookup | table = five seeds plus web 3% + 0.25 from 2026-06-01; FX-1 with `sale_date` 2026-05-31, 2026-06-01, and none | 329; 334 (net 6816); 334 (latest) |
| FR-rate-2 | table absent; table empty; table with an invalid row (percent 2, or text) as the latest | all 329 (invalid row skipped) |
| FR-rate-3 eBay flat fee | eBay row 13.6% + 0.40 from 2026-12-01; eBay shape on 2026-12-05 and 2026-11-30 | 720 (net 2780); 1194 |
| FR-grid exact equality | amounts 0.01, 1, 9.99, 49.5, 123.45, 1000 x sources none, `web`, `eBay`, `ebay-us`, `etsy`, `tiktok`, `manual`, `shopify_draft_order`, `3890849` | `getEngineStripeFee` with the seeded table, with no table, and the inline old formula are strictly equal (`toBe`, no tolerance) |
| FT-1 exact refunded tax (FX-7 shape: Refund, price 100, shipping 8, tax 6, total 114, refunded 30, label 6, COGS 20) | `refunded_tax` 2.50 | taxRefunded 250, gross 8050, fees 361, net 5089, residual 0, `taxRefundBasis` `Exact` |
| FT-2 | `refunded_tax` 0 | taxRefunded 0, gross 7800, net 4839, `Exact` |
| FT-3 caps | `refunded_tax` 9.00 (above the order's 6.00 tax); then `refunded_tax` 5 with a refund of 3 | taxRefunded 600, gross 8400, net 5439; then taxRefunded 300, net 7839, residual 0 |
| FT-4 unknown | `refunded_tax` NULL, empty, negative, text | existing FX-7 values stay: fees 361, taxRefunded 158, gross 7958, net 4997; `Estimated` |
| FT-5 difference | exact 2.50 versus unknown | net differs by exactly +92 cents and Gross by +92 cents (pro-rata 1.58 versus exact 2.50) |
| FT-6 | two rows, `refunded_tax` 2.50 on one and 4.00 on the other; no refund at all with a stored value | largest value (4.00, then capped); no concession: taxRefunded 0, basis `None` |

**Seeded property test (own seed, existing generators untouched):** 300 random orders with random `fee_source` (NULL, `estimated`, each real value, hostile text), random stored fee / payout fields and random `refunded_tax`. Assertions: per-row values identical for shuffled input; exactly one carrier unless all IGNORE; for orders whose rows have no real source, results are identical to the same order with every stored fee, payout and `dbActualPayout` zeroed (proves stored estimates are ignored); an accepted real fee never exceeds its cap; Σ `engineGrossCaptured` equals charges minus refunds; `taxRefunded` never exceeds concession or tax.

**New `tests/fee-source-contract.test.js`:** `isRealFeeSource` (exact matches only); `feePersistFields` (`{}` when any row is real even if a different row is the carrier, a fresh object each call, empty order); `normalizeFeeChannel` table; `applyChannelFeeRatesResult` (error -> null + `error`; `[]` -> `empty`; rows -> `ok`; non-array -> `error`; never throws); **static guards** reading source text: in `sales-module.js` and `analytics-module.js` every `transaction_fees` write goes through `feePersistFields` (the only allowed bare mentions are display reads), no client file writes the keys `fee_source` or `refunded_tax`; `loadData` does not put the rate query in its throw list and calls `applyChannelFeeRatesResult`; no `var`, no inline handler, no banned ternary in the new code.

**New `tests/ledger-backfill.test.js`** (behavioural, mocked Supabase client recording each call chain; loads `analytics-module.js` with the globals it needs): a legacy "Refunded -" row with no line id, a normal row with a line id, a legacy ordinary row, and an order with a real fee on one row. Expect every update to be `.eq('id', <that row's id>)`, exactly one call per row, never an order + SKU match, never a "Refunded -%" exclusion; the real-fee order's payloads carry `net_profit` but no `transaction_fees`; a missing COGS snapshot is still filled and an existing one is not. **Red first:** the legacy refund row currently produces no update at all. If loading the module under Jest proves impractical, the builder reports it and falls back to a source-text pin plus a pure helper test (decision left to the builder, reported to the owner).

**`tests/backup-schema.test.js`:** add one pin that `channel_fee_rates` is on the backup list and not on the skip list (the existing source pin already forbids a name on both lists).

**Whole suite:** `npm test`, `npx eslint .` (0 errors, 0 warnings), `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`, `git diff --stat -- tests/math-engine.test.js tests/sales-engine.test.js` (prints nothing).

## Order of work (how /bucketlist should run the batch)
1. **Tests agent first** (files: the three test files above): write every failing test, run `npx jest tests/forensic-engine.test.js tests/fee-source-contract.test.js tests/ledger-backfill.test.js tests/backup-schema.test.js` and show the red list. Do not edit any source file until the red output is shown.
2. **Then, in parallel, three agents with disjoint files:** (a) engine agent (`neogleamz-engine.js`, runs on `opus`); (b) callers agent (`system-app-core.js`, `sales-module.js`, `analytics-module.js`, `system-tools-module.js`; the helper names `feePersistFields`, `applyChannelFeeRatesResult`, `isRealFeeSource` are fixed by this plan so the two sides can be written at once); (c) SQL agent (migration and rollback files only, nothing else).
3. Validation swarm (XSS validator, test and lint runner, test-guide generator), then one commit for the batch (implementers never commit), then the production steps below.

## Implementation Steps (per file, with verify commands)

### 1. Tests (before any source edit)
- `tests/forensic-engine.test.js`: record the owner's answers at the top as comments (Q6-Q15 of this plan). Add the fixtures above into the `FX` map and the new describe blocks. Verify (expect RED): `npx jest tests/forensic-engine.test.js`.
- `tests/fee-source-contract.test.js`, `tests/ledger-backfill.test.js`, `tests/backup-schema.test.js`: write as described. Verify (expect RED): `npx jest tests/fee-source-contract.test.js tests/ledger-backfill.test.js tests/backup-schema.test.js`.

### 2. `assets/js/neogleamz-engine.js` (only after step 1 is shown red)
Edit in this order, re-running `npx jest tests/forensic-engine.test.js tests/fee-source-contract.test.js` after each: (a) `normalizeFeeChannel`, rate lookup and the three-argument `getEngineStripeFee`; (b) `applyChannelFeeRatesResult`, `isRealFeeSource`, `feePersistFields`; (c) remove the dead payout branch; (d) fee harvest, trust rule, carrier sale date, `engineParts` keys; (e) exact refunded tax; (f) docblock. Verify (expect GREEN): `npx jest tests/forensic-engine.test.js tests/fee-source-contract.test.js tests/math-engine.test.js tests/sales-engine.test.js tests/profit-journal.test.js`.

### 3. `assets/js/system-app-core.js`, `sales-module.js`, `analytics-module.js`, `system-tools-module.js`
Apply the edits in "What changes, by file". Verify: `npx jest tests/ledger-backfill.test.js tests/fee-source-contract.test.js tests/backup-schema.test.js tests/realtime-sync.test.js tests/csp-policy.test.js` and `node scripts/xss-audit.js` (no new finding). Hand-read the diff of each write site and confirm `net_profit` writes are unchanged.

### 4. SQL files (`supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql`, `docs/plans/feat-profit-numbers-fix_ROLLBACK.sql`)
Write both. Verify (read-only): `node -e "require('fs').readFileSync('supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql','utf8')"` only confirms the file exists; the real verification is the apply and the read-only queries listed under Production Changes. Nothing is applied in this step.

### 5. Whole-suite and safety gates
`npm test`; `npx eslint .` (0/0); `node scripts/xss-audit.js`; `node scripts/nomenclature-audit.js --warn`; `git diff --stat -- tests/math-engine.test.js tests/sales-engine.test.js` (empty).

### 6. Live replay (read-only; the proof that no number moves)
Claude pulls the ledger rows through read-only `SELECT` on the Supabase MCP into throwaway files under `scratch/` (gitignored, never committed, never pasted into a tracked file). Select only the columns the engine reads (ids, order and line ids, type, source, fulfillment statuses, quantities, prices, discount, shipping, taxes, total, outstanding balance, refunded amount, label cost, tracking number, postage source, cogs snapshot, sale date, stored fee, stored net) and **no** name, email, address or hash column. `scratch/b2-replay.js` loads the engine twice with jsdom, the way the tests do and the way the Batch 1 replay did: the old engine from `git show HEAD:assets/js/neogleamz-engine.js` and the working copy, with the same live-cost stub on both. It compares, for **every row of every order** (94 rows, 84 orders), every output field except the three added keys: fee, net, cogs, postage, `engineGrossCaptured`, `applied_order_refund`, every pre-existing `engineParts` key, and the hub totals (Gross ex-tax, Net, fees, COGS, postage, refunds). Variants: (A) no rate table; (B) the five seed rows typed exactly as the migration seeds them; (C) `fee_source` set to NULL, `estimated`, and a hostile string on every row, with stored fees and payouts left as they are in the database; (D) the live payout column placed under `dbActualPayout`. Also compare the three added keys to expectations (`feeBasis` as before, `taxRefundBasis` `Estimated` on refund orders with tax, `None` elsewhere). **Acceptance: 0 differences in every variant; hub Gross ex-tax stays $6,356.17 and Net stays $4,019.05 (the Batch 1 results).** **Harness sensitivity check:** in a scratch-only copy, give one order a real fee and one a refunded-tax value; the replay must then report exactly those two orders (and only them) as changed, then revert. If the live ledger changed since this plan, the builder recomputes and flags it.

### 7. Read-only checks (Claude runs; nothing is written)
- Owner question 7: a one-off read-only configuration re-check, reported in the step report only. Nothing is changed and the shared sign-up path is not touched.
- Payout review list (Owner question 6): read-only SELECT listing orders whose stored payout is zero, equals the order total, or differs from the old estimate formula, saved under `scratch/` for the owner; nothing is repaired.
- Rows in `sales_ledger`, and its rule set, before the migration (for the after-comparison).

## Production Changes (owner approval)
Your single "proceed" approves every line below; nothing asks again. B2 has **no edge-function deploy** and **no write into any existing row**.
- **SQL (1 file):** `supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql`, applied by Claude during `/bucketlist` after validation with `npx supabase db query --linked -f supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql`. In plain English it: adds two empty optional columns to the website sales ledger (where a fee came from, and the exact refunded sales tax); creates the small `channel_fee_rates` table with its admin-only row rule and no rights for the logged-out role; and inserts five starter rate rows equal to today's constants. It is additive and safe for the old code, runs in one transaction with a self-check that cancels everything if anything unexpected changed, and never touches SK8Lytz phone-app objects. The five starter rows are the only data written (a new table; no existing row changes).
- **After it:** `NOTIFY pgrst, 'reload schema';` (so the API knows the new columns and table).
- **Verified with read-only queries (Claude runs them):** (1) `information_schema.columns` shows `fee_source` (text) and `refunded_tax` (numeric) on the sales ledger, both nullable; (2) `pg_get_constraintdef` shows the `fee_source` CHECK and a count of violating rows is 0; (3) both new columns are NULL on all 94 rows; (4) `pg_class` shows row security on for `channel_fee_rates`; (5) `pg_policies` shows exactly one rule on it, role `authenticated`, condition `is_admin()`; (6) `has_table_privilege` is false for the logged-out role for SELECT, INSERT, UPDATE and DELETE, and the table's rights list has no PUBLIC entry; (7) `SELECT channel, pct_rate, flat_fee, effective_from FROM channel_fee_rates ORDER BY channel` returns exactly the five seed rows; (8) the `sales_ledger` rule, its row count (94) and the total number of rules (one more than before) match the before-record; (9) in the local browser (owner logged in, read-only) the app opens, `window.channelFeeRatesDB` has 5 rows and `window.channelFeeRatesStatus` is `ok`, and the STATZ numbers equal the Batch 1 numbers.
- **Ordering rule (important):** apply the migration **before** the client that lists the new table in the backup list reaches the live site. Because the live site (old client) will refuse FULL SQL BACKUP from the moment the table exists until this batch is shipped (it stops with "Export stopped", exports nothing, and loses nothing), Claude asks you to run a FULL SQL BACKUP right **before** the apply and ships soon after. If you would rather avoid even that window, choose the alternative in Owner question 15.
- **Rollback in advance:** `docs/plans/feat-profit-numbers-fix_ROLLBACK.sql` (written before the apply). Reverting the client commit is also safe at any time (without the columns it reads, the engine uses estimates; without the table it uses constants).
- **No edge function** is deployed in B2. The B3 webhook deploys at the end of `/ship-it` and must come after this migration.
- **Production data writes:** none other than the five seed rows. Stored `net_profit` and `transaction_fees` do not change in B2. Clicking the ledger BACKFILL button is your own action and is not part of B2's apply; after the id-match fix it will also refresh #1014 and #1037 (planned for B4).
- **Read-only items:** the replay, the payout review list and the one-off configuration re-check above; no environment file is opened; no credentials are used by Claude.

## UI Topology
None in B2. No button, modal or element is added, removed or moved; the Master Reference Mermaid blueprint is unchanged (the CHANNEL FEES card nodes arrive with B3).

## Database Changes
- `sales_ledger` (website): add `fee_source text` (CHECK, NULL = estimated) and `refunded_tax numeric(10,2)` (NULL = unknown, 0 = captured, none). Rules and row count unchanged.
- `channel_fee_rates` (new, website): effective-dated percent + flat fee per channel; latest row dated on or before the sale wins; RLS on; one admin-only rule; logged-out role and PUBLIC revoked; five seed rows equal to today's constants (so no number moves).
- Nothing in the SK8Lytz phone-app objects, no function change (`is_admin()` and `get_active_schema_tables()` are only used, not changed), no other table.
- Additive and safe for the old code; `NOTIFY pgrst, 'reload schema'` after the migration.
- Rollback: `docs/plans/feat-profit-numbers-fix_ROLLBACK.sql`.
- Master Reference `## Database Schemas` update (required): in the docs `chore(ledger)` commit after the apply. It also adds the sales-ledger fee, payout, refund and tax columns that are undocumented today.

## Numbers that move in B2
**None.** Expected: every row, every order and every hub total identical to the cent between the old and the new engine (STATZ Gross ex-tax $6,356.17, Net $4,019.05; the five Batch 1 orders keep their Batch 1 values). The unit that proves it is the exact-equality fee grid; the live proof is the replay. A number can start moving only after a real fee or an exact refunded-tax value is stored on an order (B4's approved backfill) or a new rate row is added (B3 panel), and each such change is badged in B3.

## Review Focus (riskiest first)
1. **No live number may move.** Table-driven fees must be bit-identical to the constants (same doubles, same operation order); channel names such as `ebay-us`, `shopify_draft_order`, the odd numeric source and blank must map exactly as today; the replay must show 0 differences in all four variants and the sensitivity check must prove the harness can see a change.
2. **Writer lock completeness.** Four client sites and their memory mirrors plus the BACKFILL must never replace a stored real fee with an estimate (dormant in B2, live from B4). Check that `net_profit` writes are untouched, that siblings are covered, and that the static guard fails when a new bare `transaction_fees` write is added.
3. **Migration safety and the backup-list guard.** Additive, old-code safe, RLS on, admin-only rule, rights revoked, self-check, `NOTIFY` done; the new table is on the backup list in the same batch, and the apply happens right after a fresh backup.
4. **Trust rule and input-order independence.** Largest-real-fee across rows, conflict detection, cents-based cap comparison (15.45 versus 15.46 on a $103.00 order), hostile and wrong-case sources, a real fee of $0 accepted, a real fee on a zero-base order rejected, exact tax capped at both the refund and the order tax; every case permutation-stable.
5. **BACKFILL id match.** Exactly one update per row by its own id; no cross-row writes; the two skipped refund rows now refresh (when you click it); the COGS snapshot fill rule is unchanged; the soft-fail rate load never blocks boot.

## Owner questions (default = recommended; "defaults" accepts all)
Questions 6-10 are carried from the baseline (questions 1-5 were answered in Batch 1). New ones start at 11.
6. **Q-S: was the old payout backfill ever run?** Default: **unknown.** B2 produces a read-only list of orders whose stored payout is zero, equals the total or differs from the old estimate, saved under `scratch/` for you to read. Nothing is repaired; the engine ignores stored payouts either way (the dead branch is removed here).
7. **Q-E: a read-only configuration re-check** at B2 verification and again before B4's real-fee write. Claude reports the result in chat and stops if anything looks wrong. No setting is changed.
8. **Q-F5: importers for non-Shopify statements.** Default: **none in this task.** eBay, Etsy and TikTok stay on the dated rate table and stay badged Estimated.
9. **Q-C: eBay rate.** Default: the rate table is seeded **equal to today's constants** (eBay 23.88%, no flat fee), so no number moves. After you have seen before/after, you may add an eBay row (13.6% plus $0.40 per order, promoted-listing ad fee not included, effective from a day you pick). Open point: whether eBay charges its fee on sales tax is not yet proven.
10. **Q-F3 / Q-F4 / Q-F6 / Q-F7 (already approved 2026-12-24, restated):** small in-app rate panel (B3); refunded orders keep their real fee (the engine accepts a real fee on a refunded order); the Shopify API version stays pinned (the B4 script only gains an override); no force-sync enrichment in this task.
11. **New: who may read and change the rate table?** Default: **admin accounts only** (same as the sales ledger). Alternative: any signed-in account (not recommended).
12. **New: rate history.** Default: append-only **by convention** (one rule for every command; the B3 panel only adds rows). Alternative: the database refuses edits and deletes; a typo then needs a SQL fix.
13. **New: when to run the read-only Shopify probe (Step 0 of the baseline).** Default: **start of B3, not B2.** B2's engine works with an empty fee source everywhere and needs no Shopify answer. The probe's answers (which fee field is filled, which refund-tax fields and signs appear) are first needed for B3's webhook refund-tax code and B4's backfill. It stays a read-only throwaway script under `scratch/` that loads its own credentials; Claude never opens an environment file. Alternative: run it now, in parallel with B2.
14. **New: the BRAINZ backup restore is a sixth writer of the fee columns.** It upserts whole ledger rows from a backup file. Default: **no lock** (a restore is your deliberate whole-database overwrite, documented as authoritative in the Reference; new columns travel as passengers because the export reads every column). Consequence to know: restoring a backup made before real fees were stored brings back the older fee numbers. Alternative: make the restore skip the fee columns on rows that have a real fee source.
15. **New: the FULL SQL BACKUP guard.** A new public table makes the live site's backup export stop (safely) until this batch ships. Default: **keep the new table**, add it to the backup list in this batch, take a FULL SQL BACKUP right before the apply, and ship soon after. Alternative: store the rates in one row of the existing `app_settings` table instead (no new table, no backup-list change, but no database checks on the values and a single overwritten history); this changes the approved baseline design.

## Out-of-scope findings
This is the plan's single leftovers list.
- The ORDERZ ledger "Actual Payout" column and the fee-cell tooltip read a key nothing ever sets, so the column always shows `--` and the tooltip never describes a payout [Files: assets/js/sales-module.js] → 📌 Tracked in feat/profit-numbers-fix (Batch 3 fee badges replace it)
- Stored payout values from the old backfill remain in the payout column; the engine ignores them and the owner decides after the review list (Owner question 6) whether they are cleaned up [Files: sales ledger payout column] → 📌 Tracked in feat/profit-numbers-fix (Batch 4, owner question 6)
- Master Reference § Database Schemas documents only two of the sales-ledger columns [Files: tools/SK8Lytz_App_Master_Reference.md] → ✅ Fixed (this batch's `chore(ledger)` commit)
- N minor items below threshold (naming of the two helper globals, a duplicated seed-row comment, display-only column lists in the Sandbox table). → 🚫 No task: below threshold

- While the client listed the new table but the migration had not run yet, the XLSX export stopped with "Could not find the table" (found by the owner before the apply). Fixed in this batch: a listed table that does not exist in the database yet is skipped with a note instead of stopping the export; regression test in tests/backup-schema.test.js [Files: assets/js/system-tools-module.js] → ✅ Fixed (this batch's code commit)
- The plan and test guide called the XLSX export "FULL SQL BACKUP" in two places; FULL SQL BACKUP is the local engine's database dump (needs the local engine and Docker Desktop running) and is not affected by the table list → 🚫 No task: below threshold (wording; corrected in the Batch 2 evidence below)

## Batch 2 evidence
- Tests red first: engine and contract tests 83 failed / 101 passed before the engine edits; callers tests 5 failed before their edits; export-skip test failed before its fix. After: 55 suites, 2509/2509; ESLint 0; XSS scanner 0 new; tests/math-engine.test.js and tests/sales-engine.test.js unmodified.
- Live replay (read-only, scratch only): 0 row differences and identical hub totals in all 9 variants (no table, seeded table as numbers and as text, five fee_source values, payout key set); hub Gross ex-tax 6356.17, Net 4019.05; the sensitivity check changed exactly the two injected orders.
- Backups before the apply: the owner's FULL SQL BACKUP (schema 480 KB, data 14.9 MB, restore-hardening line present) taken through the local engine with Docker Desktop running.
- SQL applied 2026-12-26 with `npx supabase db query --linked -f` (self-check passed, schema cache refreshed). Read-only verification: both new columns nullable with no default and empty on all 94 rows; CHECK present; rate table row security on with exactly one admin-only rule; logged-out role has no rights; the 5 seed rows match; the sales ledger rule unchanged; total rule count 118 → 119.
- Read-only configuration re-check (owner question 7) passed.
- Browser (local, owner logged in): `channelFeeRatesStatus` ok with 5 rates; STATZ $6,356.17 / $4,019.05 unchanged; every fee basis Estimated or None, no rejected fee; XLSX export "Backup downloaded."; no new console error.

## Hand-off to Batch 3 (so the next pass plan starts informed)
- The journal still raises its estimated-fee flag from "fee is non-zero"; B3 switches it to `engineParts.feeBasis` and adds the new badge values. B2 changes no journal number or label.
- B3 must update `tests/webhook-label-tags.test.js` (it pins the webhook's insert key list) when the webhook starts writing `fee_source` / `refunded_tax`, and its pre-flight must diff the deployed function source against the local file before deploy.
- B3's panel reads `window.channelFeeRatesDB` and `window.channelFeeRatesStatus`, and must reload them (`loadData(true)` or the same helper) after adding a rate, then call `renderChannelFeePanel()`, `renderSalesTable()` and `renderAnalyticsDashboard()`.

## Verification summary for the owner's testing guide (hand-off after the batch)
- [READ-ONLY, Claude runs first] Local app (owner logged in): STATZ hub Gross $6,356.17 and Net $4,019.05 unchanged; PROFIT FORENSICZ opens, all 84 orders still close with a $0.00 residual; console shows no new error; before the migration the rate query fails quietly and the app opens, after it `window.channelFeeRatesDB` holds 5 rows.
- [READ-ONLY] Database checks 1-8 above.
- [WRITES DB, owner only, optional] NEXUZ -> BRAINZ -> FULL SQL BACKUP works on the branch build and lists the Channel_Fee_Rates sheet (writes a file, not the database). The ledger BACKFILL button is **not** needed for B2; if you run it later it also refreshes #1014 and #1037.
