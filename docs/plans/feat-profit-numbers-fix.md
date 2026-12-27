# Plan: Profit Numbers Fix (`feat/profit-numbers-fix`)

Read-only queries only were run while planning (Supabase MCP SELECT on `information_schema`). Nothing was applied or deployed. This is the third task of the 2026-12-25 ledger consolidation ([ledger-consolidation-2026-12-25.md](../architecture/ledger-consolidation-2026-12-25.md)); it merges two older plans: [feat-profit-engine-corrections.md](feat-profit-engine-corrections.md) (engine corrections "D19-D21") and [feat-real-fees-and-exact-refunded-tax.md](feat-real-fees-and-exact-refunded-tax.md) (real fees + exact refunded tax). It follows the accounting ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md). The old plans are not edited; where they conflict with this plan, this plan wins.

## Goal / Architecture
Make every profit dollar correct and explainable. Part 1 fixes five engine behaviours that mis-state profit on specific order types. Part 2 replaces guessed processing fees with real ones where a real source exists, stores the exact refunded sales tax, and stops the webhook from overwriting real numbers with estimates.

The single calculator is `runForensicAccounting` in `assets/js/neogleamz-engine.js`; the journal (`profit-forensicz-module.js`) only projects its output, so engine changes move ORDERZ, ACTUAL NET, SANDBOX NET, the STATZ hub and PROFIT FORENSICZ together. Owner-locked rules (ADR DR-1..DR-4) hold throughout: tax comes out of gross, COGS frozen at sale, net per unit sold, fees actual where trusted (estimates stay badged "Estimated"). Net must close to the cent with a $0.00 residual in the journal.

Order of work matters: both parts edit `runForensicAccounting`, so the engine corrections land first (owner decision), then fees/tax on top.

## Type
`[Type: numbers, backend]`: numbers kit = failing test first, cent-exact fixtures, list every number that moves; backend kit = schema read first, RLS on new tables, additive and old-code-safe SQL, deploy ordering.

## Global Constraints
- Vanilla JS only, `const`/`let` (no `var`), no framework, no new library or npm package. Web Bluetooth untouched.
- Flexbox with `clamp()`; no `position:absolute` structure, no negative margins; 48px minimum tap zones on the new rate panel.
- XSS: only the CLAUDE.md allowed patterns (direct `window.safeHTML(x)` call; never the ternary). Database strings and report values are built with `createElement` + `textContent`. Fee badge text comes from a fixed map keyed by the engine's `feeBasis`; a raw `fee_source` string is never placed into markup. Run `node scripts/xss-audit.js` and hand-review every changed sink.
- 4-state UX on the rate panel and fee badges: Loading ("Loading rates..."), Error with fallback (banner "Rate table unavailable" plus "Using built-in defaults" and a Retry button), Empty ("No custom rates, built-in defaults apply" plus the add form), Success (list with the current rate per channel marked).
- Mutation button: `window.executeWithButtonAction('chFeeAddRateBtn','SAVING...','✅ SAVED', ...)`, labels Save → Saving... → Saved!; the callback catches errors and reports into the card's status line.
- Zero-refresh after a rate is added: reload `window.channelFeeRatesDB`, then `renderChannelFeePanel()`, `renderSalesTable()` (re-runs the engine, repaints STATZ/ORDERZ/journal through the `neogleamz:processed-sales` event) and `renderAnalyticsDashboard()`. Webhook changes arrive through the existing realtime path.
- Close/Cancel buttons use the words "Close" / "Cancel" (red), never "X".
- RLS: the one new table has RLS on and a single `authenticated` policy; `anon` and `PUBLIC` privileges explicitly revoked (default privileges would otherwise grant them). `sales_ledger` policies are unchanged; the two new columns inherit them.
- Scope (CLAUDE.md § Scope): website objects only. `sales_ledger` (website), `channel_fee_rates` (new, website), edge function `shopify-webhook` (website). No SK8Lytz phone-app object is touched. No shared sign-up-path change.
- Frozen COGS: nothing in this task overwrites a non-zero `cogs_at_sale`.

## Files Touched
Code (grouped by batch in Approach):
- assets/js/neogleamz-engine.js
- assets/js/profit-forensicz-module.js
- assets/js/sales-module.js
- assets/js/analytics-module.js
- assets/js/system-tools-module.js
- assets/js/system-event-delegator.js
- index.html
- supabase/functions/shopify-webhook/index.ts
- scripts/backfill-shopify-operational-data.js
- .env.example
- supabase/migrations/20261225000100_real_fees_and_refunded_tax.sql
- docs/plans/feat-profit-numbers-fix_ROLLBACK.sql
- tests/forensic-engine.test.js
- tests/profit-journal.test.js
- tests/webhook-fee-tax-helpers.test.js (new)
- tests/shopify-fee-backfill.test.js (new)
- tests/ui-button-states.test.js (only if it lists mutex buttons)

Docs, in a separate `chore(ledger)` commit (never mixed with code): tools/SK8Lytz_App_Master_Reference.md (Database Schemas, §10.B fee contract, Mermaid), docs/architecture/statz-profit-forensicz.md (mark fee/tax items resolved).
`tests/math-engine.test.js` and `tests/sales-engine.test.js` must pass **unmodified** (they pin today's fee constants, which stay as the fallback).

## Approach (4 batches; each batch = one validation + one commit, implementers never commit)
Disjoint files inside a batch so agents can run in parallel; batches run one after another.

**B1 — Engine corrections (D19a/b/c, D20, D21).** Files: neogleamz-engine.js, profit-forensicz-module.js (journal labels only if a new reason needs a note), tests/forensic-engine.test.js, tests/profit-journal.test.js.
1. Owner answers (see Owner Questions) are recorded at the top of the test file as comments per behaviour.
2. Write failing tests first, one per approved behaviour, with synthetic fixtures shaped like the named orders (#1041, #1014 refund-loss; #1017 exchange replacement; #1019 donor label). Run `npx jest tests/forensic-engine.test.js tests/profit-journal.test.js`; expect red.
3. Minimal edits in `runForensicAccounting` (live line refs, re-verify first): refund-loss zeroing `:545-551`, exchange replacement revenue, donor label cost, the `lineRevenue = tot` fallback `:560`, cost-only revenue in net (`net = lineRevenue + shipping - ...`; `engineGrossCaptured` already zeroes cost-only rows). A behaviour the owner keeps as-is gets no code, only a pinning test.
4. Green: `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Record before/after for every moved number in the batch report (hub Gross, Net, per-order for the four named orders).

**B2 — Schema + engine fees/refunded tax.** Files: migration, ROLLBACK sql, neogleamz-engine.js, sales-module.js, analytics-module.js, index.html (soft-fail load of `channel_fee_rates` in `loadData` only), tests/forensic-engine.test.js.
1. Step 0, read-only spike (Claude): MCP SELECTs for rows whose payout differs from the estimate and rows with refunds (Part 2 targets), plus one throwaway `scratch/` script that asks Shopify, read-only, whether order-transaction `fees` is populated for the owner's payments and which refund tax fields appear. The script loads its own credentials; Claude never opens or prints env files. The result picks the fee source (default: order-transaction fees; fallback Shopify Payments balance data only if the spike shows access is denied).
2. Write the migration + rollback (see Database Changes). Tests first: fee-source contract (real fee on any row used, max across rows; NULL `fee_source` means Estimated even with a stored fee; hostile/negative/over-15% (eBay 30%)/conflicting values rejected back to the estimate with a reason; `actual_payout` ignored), channel-rate lookup by effective date with built-in constants as fallback, refunded tax exact capped at concession and order tax, NULL falls back to the existing pro-rata.
3. Engine: remove the dead payout-derived fee branch (`exactPayoutTotal`, `:433/:450/:617`), harvest real fee and `refunded_tax`, emit `feeBasis`, `feeSource`, `feeRejected`, `taxRefundBasis`; `getEngineStripeFee` gains an optional sale-date argument and table lookup.
4. Writer lock: a `feePersistFields()` helper so type edit, cell edit, alias resolve, Sandbox commit and `backfillFinancials` never replace a real stored fee with an estimate.
5. After B2 validation, Claude applies the migration (Deploys section), verifies with read-only queries, then B3 starts.

**B3 — Webhook + UI.** Files: supabase/functions/shopify-webhook/index.ts, tests/webhook-fee-tax-helpers.test.js, profit-forensicz-module.js, index.html (CHANNEL FEES card + PF badge CSS), system-tools-module.js, system-event-delegator.js, tests/profit-journal.test.js.
1. Webhook: new orders write `fee_source = 'estimated'` and `actual_payout = 0`; an update never overwrites a stored real fee or any payout, and recomputes `net_profit` from the stored real fee; `refunded_tax` = line-item tax + shipping-refund tax (absolute value), NULL when there is no refund or only an amount-only refund. The fee/tax decisions live in small type-free pure functions between `// BEGIN PURE` / `// END PURE` markers so Jest can load them with `new Function` (no Deno tooling). Code only; deployed at `/ship-it`.
2. Journal: `feesest` flag, entry basis and "Actual inputs" count read `engineParts.feeBasis`; new `data-pf-basis` values `actual` and `report`; the tax pass-through entry shows Exact vs Estimated. Only labels change, never amounts (identity tests stay green).
3. CHANNEL FEES card (CEO/System Tools area, beside the Shopify Billing card): rate list + add-rate form (channel, percent, flat fee, effective-from date, note), append-only by convention. Tokens `click_chFeeAddRate`, `click_chFeeRetry` get `case` branches in the delegator.

**B4 — Backfill + verify.** Files: scripts/backfill-shopify-operational-data.js, .env.example, tests/shopify-fee-backfill.test.js.
1. Script: sum fees over all successful capture transactions; an empty or missing `fees` list means "unknown", never zero, and never `payout = total`; skip non-USD; write `transaction_fees`, `actual_payout`, `fee_source = 'shopify_order_tx'`, `refunded_tax` to the order's one capture row only; never lower an existing higher-trust source; `SHOPIFY_API_VERSION` env override (default unchanged). `--preview` is the default and read-only; the rollback CSV (all touched columns) is written before any update.
2. After merge/deploy steps, with the owner's approval: preview, review, `--apply`, then the ledger BACKFILL button refreshes stored `net_profit`. Verify with read-only queries and the PROFIT FORENSICZ dialog (bridge closes to $0.00).

## Owner Questions (default = recommended; "defaults" accepts all)
Accounting answers needed before B1 code (each: keep current / change):
1. **D19a** refund-loss orders (#1041, #1014) are zeroed even when no money was refunded. Default: **change** — keep the revenue the customer paid and deduct only money actually refunded.
2. **D19b** exchange replacement (#1017) is valued at list price. Default: **change** — value it at what the customer was actually charged.
3. **D19c** donor label (#1019, $7.57) is counted twice. Default: **change** — count each real shipping label once.
4. **D20** an order total is used as a line's revenue when the line has none. Default: **change** — remove the fallback for cost-only rows (no phantom revenue).
5. **D21** cost-only rows (Gift, Warranty, NEEDS ATTENTION) add their price into net although gross zeroes them. Default: **change** — cost-only rows carry costs only (matches Master Reference §10.D).
Real-fees answers:
6. **Q-S** was the old payout backfill ever run? Default: unknown; the spike lists suspicious payouts and nothing is repaired without your review. Old estimated payout values stay in place (the engine ignores them).
7. **Q-E** re-confirm sign-ups are still disabled (check noted in ADR §4.4) before the fee data ships. Default: Claude re-checks read-only; merge only on pass.
8. **Q-F5** sample reports for non-Shopify channels. Default: **no statement importers in this task** (they were the large, header-guessing half of the old plan); eBay/Etsy/TikTok stay on the dated rate table and stay badged Estimated.
9. **Q-C (eBay rate)** your sample implies 13.6% + $0.40 per order, plus a promoted-listing ad fee that varies per order. Default: seed rates equal today's constants so **no number moves on deploy**; after seeing before/after, add the eBay row (13.6% + $0.40, ads not included, dated from a day you pick).
10. **Q-F3/Q-F4/Q-F6/Q-F7** (already approved 2026-12-24, restated): small in-app rate panel; refunded orders keep their real fee; API version stays pinned; no force-sync enrichment in this task.

## Test Plan
- **Test-first (engine, has `tests/*.test.js`):** B1 and B2 tests are written and seen failing before any `neogleamz-engine.js` edit. Assertions are to the cent; the existing input-order permutation test must still pass.
- B1: one fixture per behaviour (named-order shapes, synthetic data), net reconciles with `RESIDUAL = 0` in `tests/profit-journal.test.js`; a kept behaviour gets a pinning test.
- B2: fee-source cases (real on capture row, real on other row, rejected values, NULL source, hostile string treated as estimated, payout ignored), rate-by-date lookup, Etsy/TikTok seeds reproduce the old formula, exact tax capped, NULL → pro-rata (existing refund fixture values unchanged), journal identities with real fees.
- B3: `tests/webhook-fee-tax-helpers.test.js` loads the marked pure block: new order, update with a stored real fee (preserved), capture row moves after a return, refund with line tax, amount-only refund (NULL), no refund. Plus a static self-check that the new UI code has no `var`, no inline handlers and no banned ternary.
- B4: `tests/shopify-fee-backfill.test.js`: empty/absent fees → unknown, multiple captures summed, non-USD skipped, refund-tax null rules, a higher-trust source is not downgraded.
- Gates every batch: `npm test`, `npx eslint .` (0/0), `node scripts/xss-audit.js`.
- Manual (Claude first, read-only): REVENUEZ → STATZ hub and the PROFIT FORENSICZ dialog (fee badges, bridge closes to $0.00); ORDERZ ledger fee cell; CHANNEL FEES card (add rate); regression: type edit, cell edit, Sandbox commit, ledger BACKFILL keep a real fee. The owner is handed only what writes data.
- Known gap: the webhook runs on Deno and is not exercised end to end by Jest; the pure-block tests plus a post-deploy replay check (below) cover it.

## Database Changes (plain English)
- `sales_ledger` (website): two new optional columns. `fee_source` records where an order's fee came from (estimated / Shopify order transaction / Shopify balance / channel report); empty counts as estimated. `refunded_tax` holds the exact sales tax refunded; empty means unknown (engine uses the old pro-rata), 0 means captured with none.
- `channel_fee_rates` (new, website): effective-dated fee rate per channel (web, ebay, etsy, tiktok, manual); the latest row dated on or before the sale wins. Seeded with today's constants so no number moves. RLS on; one policy for logged-in users; anon revoked.
- The old plan's second table (report import lines) is **dropped** with the importers.
- Additive and safe for the old code; the new columns are read as empty by old code. `NOTIFY pgrst, 'reload schema'` after the columns are added.
- Rollback: `docs/plans/feat-profit-numbers-fix_ROLLBACK.sql` (drop table, drop the two columns, only after the previous webhook is redeployed). Leaving the nullable columns in place is also safe.
- Master Reference `## Database Schemas` updated in the same task (separate `chore(ledger)` commit).
- Stored `net_profit` values change only through the approved backfill step.

## Deploys & Owner Approvals
Your single "proceed" approves every line below; nothing asks again.
- SQL: `supabase/migrations/20261225000100_real_fees_and_refunded_tax.sql`, applied by Claude at the end of B2 after validation with `npx supabase db query --linked -f <file>`, then `NOTIFY pgrst, 'reload schema'`; verified with read-only queries (columns exist, one policy, anon has no privileges, five seed rows). Never `supabase db push`; you never paste SQL into the SQL Editor.
- Edge function: `shopify-webhook` redeployed automatically at the end of `/ship-it` from `main` after pre-flight checks (diff vs deployed, written columns exist, schema cache knows them). Order is fixed: migration first, webhook last, otherwise inserts with unknown columns would fail and drop orders.
- Production data writes: (1) the backfill `--apply` of real fees, refunded tax and `fee_source` onto existing orders, run only after you review the preview; a rollback CSV of every touched column is saved first under `scratch/`; (2) the ledger BACKFILL refreshing stored `net_profit`; (3) optional seed row for the eBay rate if you choose it (question 9).
- Read-only Shopify probe with credentials the script loads itself; no env file is opened by Claude.
- Post-deploy check: replay one order with a stored real fee and confirm the fee, payout and `fee_source` survive.

## UI Topology
Master Reference Mermaid edits (same task, `chore(ledger)` commit): add a CHANNEL FEES card node beside the Shopify Billing nodes in the CEO/System Tools group, with children Add Rate and Retry; add a note on the PROFIT FORENSICZ fee badges (Actual / Channel report / Estimated). No other button, modal or element is added, removed or moved.

## Review Focus (riskiest first)
1. Engine behaviour changes move hub Gross/Net and several order totals at once; every moved number must be listed before/after and approved per behaviour.
2. Overwriting real numbers: the webhook update path and the five client write-back sites must never replace a stored real fee or payout with an estimate.
3. Deploy ordering: migration before client reads and before the webhook; webhook last.
4. The production backfill write: preview accuracy, an empty fee list never written as zero, rollback CSV complete, higher-trust source never downgraded.
5. Fee trust rule and tax cap: rejected real fees fall back to the estimate with a visible reason; exact refunded tax never exceeds the concession or the order's tax; the journal still closes to $0.00.

## Out-of-scope findings
- Missing label postage on recent orders overstates net by roughly a few hundred dollars (real wrong-money bug; confirm it is covered by the open label-cost task or log it) [Files: assets/js/neogleamz-engine.js, assets/js/sales-module.js] → 🚫 No task: one-off owner action (import the label Billing CSVs; the importer shipped in feat/label-cost-source)
- N minor items below threshold (parked ideas such as statement importers, a header-level order table and PROFIT FORENSICZ phases 2-3 are features, not bugs, and stay parked in the ledger). → 🚫 No task: below threshold
