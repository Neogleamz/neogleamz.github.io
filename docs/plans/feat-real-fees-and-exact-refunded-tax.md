# Implementation Plan — Real Processing Fees (Part A) and Exact Refunded Tax (Part B)

- **Branch:** `feat/real-fees-and-exact-refunded-tax` (cut from a freshly pulled `main`; `main` is the current branch) · **Priority:** P1 · **Roadmap:** B5 (fees) + B6 (refunded tax) of [feat-statz-profit-forensicz-1.md](feat-statz-profit-forensicz-1.md) §2
- **Status:** PLANNED. **HALT for owner approval.** Nothing below is implemented, applied or deployed. Part A is **blocked on Q-C and Q-S**. Part B is blocked only on Q-H, and its default is stated.
- **Method:** every `file:line` was re-read in the working tree on 2026-12-23 (HEAD `097fea9` plus uncommitted edits). The brief's line numbers are **stale**; the verified ones are in §2. No database, Shopify account or deployed function was queried, so every production-state claim is labelled **UNVERIFIED** and §5.3 lists what only a live check can settle.
- **Related:** ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md) (§1.3 D9, D10, D12, D16; §4 DR-4).
- **Schema change:** YES (two columns on `sales_ledger`, two new tables). SQL is in §8, **NOT APPLIED**. It is applied by the owner in the Supabase SQL Editor (remote migration history is empty; never `db push`). The Master Reference "Database Schemas" update ships in the same task (§13).

---

## 1. Objective

1. **Part A.** Replace the 100%-estimated processing fees (ADR D9, D10, D16) with fees read from a real source where one exists, keep an explicit per-order `fee_source`, and make every consumer honest about which fees are Actual and which are Estimated.
   - Web/Shopify orders: real fees from Shopify order-transaction data.
   - eBay/Etsy/TikTok: an owner-maintained, effective-dated per-channel rate table plus fee-report importers that write real per-order fees.
   - Stop the webhook, the engine write-backs and the backfill script from overwriting or fabricating "real" numbers.
2. **Part B.** Store the exact refunded sales tax from Shopify (`refund_line_items[].total_tax` plus shipping-refund tax) in a new `refunded_tax` column and use it in the engine in place of the pro-rata stopgap.
3. Keep today's hub numbers **unchanged on deploy** (seed rates equal the current constants, no real fee exists yet). Numbers move only as real data is imported, and every move is badged.

---

## 2. Evidence (verified in the working tree, 2026-12-23)

| # | Fact | Evidence | Note on the brief |
|---|---|---|---|
| E1 | The backfill script already requests Shopify transaction fees | `scripts/backfill-shopify-operational-data.js:83-110` (`fetchGraphQLFinancials`, query lists `transactions { kind status amountSet{shopMoney{amount}} fees{ amount{ amount } } }`) | Brief said ~59-125; the file was rewritten by the Group 1 payout-hygiene work |
| E2 | It computes a fee and a payout from the **first** SALE/CAPTURE SUCCESS transaction only | `:135-144` (`saleTx = ...find(...)`, `fee = totalFees`, `payout = amount - totalFees`) | Ignores multiple captures and refund-transaction fees |
| E3 | **Defect:** an empty `fees` list is indistinguishable from "zero fee". `totalFees` starts at 0, so a non-Shopify-Payments order (PayPal, draft, manual) yields `fee = 0` and `payout = amount` | `:138-143` | This is a plausible source of "payout = total" rows (ADR §3.1 payouts bullet). UNVERIFIED against production |
| E4 | The computed **fee is returned but never written**; only the payout is | return at `:147`; writes at `:371` (`orderLevel.actual_payout = gqlData.payout`); no `transaction_fees` write anywhere in the script | Brief said ~218; that is now `:371` |
| E5 | The script reads `actual_payout`/`refunded_amount` in its preview and rollback CSV, with no `transaction_fees`, `fee_source` or `refunded_tax` | `:196` (`LEDGER_COLUMNS`), `:253-256` | Rollback CSV must be extended (Step A6) |
| E6 | The webhook writes an **estimate** as the payout and as the fee | `supabase/functions/shopify-webhook/index.ts:353` (`fee = tot*0.029 + 0.30`), `:376-377` (`trueFee = fee`, `truePayout = tot - trueFee`), `:469`/`:472` (`rowFee`, `rowPayout` on the first active row), `:555` (`transaction_fees: rowFee`), `:581` (`actual_payout: rowPayout`) | Brief said ~353, 377, 578, 625; now 353, 377, 581, 628/633 |
| E7 | The webhook's update path **overwrites** `actual_payout` and `transaction_fees` with the estimate on every `orders/updated`, regardless of what is stored | `:625-633` (`updatedPayout = isReturnedRow ? 0 : row.total - row.transaction_fees`; `row.actual_payout = updatedPayout`; payload is `{...row}`) | Also recomputes `net_profit` from the **incoming** estimated fee (`:627`) |
| E8 | The webhook has no Shopify API access by design | `index.ts:50-51` ("GRAPHQL Fetch completely removed ... strictly relies on Webhook pushed payloads"), `:374-375` ("No API available to fetch exact payouts") | Real fees cannot be read inside the webhook as it stands; they must be supplied by another path |
| E9 | `shopify-force-sync` holds client-credentials access and proxies a REST order payload to the webhook | `supabase/functions/shopify-force-sync/index.ts:33-34`, `:208-241` | Candidate path for automatic capture (Step A9, optional) |
| E10 | The engine reads `dbActualPayout` but **no code ever assigns it** (the only other hits are a display sort-key and two display cells) | read at `assets/js/neogleamz-engine.js:329`; branch at `:496-497`; hits at `assets/js/sales-module.js:910`, `:943`, `:944`; no assignment in `index.html`, `assets/js`, `scripts`, `supabase/functions` | Brief said ~256; now `:329`/`:496`. The payout branch is **dead code** |
| E11 | Engine fee estimate is `getEngineStripeFee` with two constants, no per-channel table | `neogleamz-engine.js:20-25` (`STRIPE_PERCENTAGE 0.029`, `STRIPE_FLAT_FEE 0.30`, `EBAY_BLENDED_FEE 0.2388`), `:159-170`, call at `:499` | Etsy and TikTok use the Stripe formula; `manual` is 0 |
| E12 | Refund tax is **pro-rata** today | `neogleamz-engine.js:508-511` (`orderTaxRefunded = q2(min(tax, concession*tax/trueOrderCaptured))`), applied at `:544` (`r.net -= (orderConcession - orderTaxRefunded)`), emitted at `:567` | Brief said ~L509; confirmed |
| E13 | Engine harvests `refunded_amount` as the **max across rows** | `neogleamz-engine.js:339-340` | `refunded_tax` must use the same order-level pattern |
| E14 | The webhook computes the refund total from `order.total_refunded`, else from `refunds[].transactions` | `index.ts:479-495`; refunded line quantities from `refunds[].refund_line_items[].quantity` at `:363-371` | The `refund_line_items` structure is already parsed, so `total_tax` is on the same object (field name per Shopify docs; UNVERIFIED in a live payload) |
| E15 | Engine fee write-backs persist the **engine's estimate** into `sales_ledger.transaction_fees` | `sales-module.js:481`/`:487` (alias resolve), `:1007`/`:1013` (type edit + siblings), `:1092`/`:1102` (cell edit + siblings), `:1404`/`:1429`/`:1439` (Sandbox commit + memory mirrors); `analytics-module.js:425` (`backfillFinancials`) | These would silently replace a real fee with an estimate and break the new source contract (Step A5) |
| E16 | `sales_ledger` already has `transaction_fees numeric(10,2) DEFAULT 0.00`, `refunded_amount`, `actual_payout numeric DEFAULT 0`; it has **no** `fee_source` or `refunded_tax` | `supabase/migrations/00000000000000_schema.sql:1807`, `:1825`, `:1834` (table `:1786-1838`) | The brief's "add transaction_fees" is satisfied by the existing column; only `fee_source` is new for fees |
| E17 | RLS pattern for every app table: `ENABLE ROW LEVEL SECURITY`; one policy `authenticated_full_access ... TO "authenticated" USING (true) WITH CHECK (true)` | `schema.sql:3468` (`sales_ledger`), `:3742` (enable RLS) | |
| E18 | **Trap for new tables:** the schema grants `anon` everything, both per table and through default privileges | per-table `GRANT ALL ... TO "anon"` at `schema.sql:9784`; default privileges `:9960-9963` (`GRANT ALL ON TABLES TO "anon"`) | A new table created in the SQL Editor **inherits anon grants automatically**. RLS then blocks rows, but the grant must still be revoked explicitly (§8). Precedent: `supabase/migrations/20260617120000_harden_anon_rls.sql` header |
| E19 | `loadData` throws on any failed query in its `Promise.all` | `index.html:5124-5141` (sales ledger via `window.fetchAllSalesLedgerRows` at `:5130`) | A new table query must be **soft-fail** or an unapplied migration would block app boot (Step A4) |
| E20 | The Billing CSV importer is the in-app precedent for report importers | `assets/js/system-tools-module.js:2405-2563` (XLSX parse, match to ledger, review modal, `customCommitFn`); UI card `index.html:2969-2995`; Mermaid nodes `tools/SK8Lytz_App_Master_Reference.md:178-180` | Pattern to follow; its review modal is **not** assumed XSS-safe for report strings (§10) |
| E21 | Reference documents the Shopify scopes and the payout formula; it does **not** document the fee source or Shopify Payments scopes | Reference `:674` (`read_orders`, `read_fulfillments`, `read_all_orders`), `:675` (payout = captured − Shopify Payment fees), `:656` ("estimated fees") | Basis for Discovery Mode (§3) |
| E22 | The script and force-sync pin Admin API `2024-01` | script `:113`, `:156`, `:173`; force-sync `:119`, `:208`, `:220` | Shopify retires stable versions on a rolling window; the version actually served today is UNVERIFIED (§5.3) |
| E23 | Journal and PF module treat every non-zero fee as Estimated | `assets/js/profit-forensicz-module.js:279`, `:286` (`feesest` flag), `:287` (`actualInputs`), `:302`, `:333`, `:885` (text "estimated, not read from payouts") | Must read `engineParts.feeBasis` (Step A5) |
| E24 | `tests/math-engine.test.js:42-51` pins the constants (2.9% + $0.30 web, 0.2388 eBay) | test file | Must stay green **unmodified**; constants remain the table-missing fallback |

---

## 3. Discovery Mode statement

**DISCOVERY MODE is declared for all of Part A.** The Master Reference does not document where Shopify processing fees come from, nor the Shopify Payments API scopes, nor the eBay/Etsy/TikTok report formats (E21). Everything in §5 and §9 about those sources is **logical deduction from the repo's own code and general knowledge of the Shopify Admin API**, not confirmed reference data. Each deduction is tagged **[DEDUCTION]** and each repo fact **[VERIFIED]**. Nothing tagged [DEDUCTION] may be treated as true until Step 0 (the gated read-only spike) confirms it.

Part B is **not** Discovery Mode for storage and engine behaviour (repo facts, E12-E14), but the Shopify field names and sign conventions for refund tax are [DEDUCTION] until Step 0 reads a real refunded order.

---

## 4. Scope

**In scope**
- Gated read-only spike (Step 0).
- Migration (§8), applied by the owner.
- Fee source: Shopify order-transaction fees captured by an owner-run script (A1); optional automatic capture through force-sync (A2, gated).
- `fee_source` contract, trust rule, writer lock, webhook no-clobber, no estimate written into `actual_payout`.
- Per-channel, effective-dated fee table (`channel_fee_rates`) with an owner-facing panel and engine lookup.
- eBay/Etsy/TikTok (and Shopify Payments export) fee-report importers, fail-closed on unknown headers.
- Fee basis badges in the journal, ledger cells and X-Ray.
- Part B: `refunded_tax` capture (webhook + script) and engine use.
- Tests, Master Reference and ADR updates.

**Out of scope** (each its own ledger item)
- Postage source / label-cost gap (B4, `postage_source` column; this migration is written so B4 can append).
- D19/D20/D21 engine behaviour changes (B7); `sales_orders` header table (B9).
- Bumping the Shopify API version (decision Q-F6; the script only gains an env override).
- Any change to `net_profit` storage semantics (D13). After real fees land, the owner runs the existing ledger BACKFILL to refresh stored `net_profit` (§12).
- Reading real eBay/Etsy/TikTok fees by API (these channels do not enter through Shopify).
- Realtime subscription for the new tables (single-operator config; reload on save is enough).

---

## 5. Fee source decision

### 5.1 Options compared

| | **(1) Order transaction fees** (GraphQL `order.transactions[].fees`) | **(2) Shopify Payments balance transactions** | **(3) Payments transactions CSV export through the importer** |
|---|---|---|---|
| Already in repo | Yes: query at script `:83-110` [VERIFIED] | No | No (importer framework is new) |
| Granularity | Per order, per transaction | Per balance transaction; carries payout id, fee, net, and the source order | Per transaction row |
| Extra Shopify scope | **Expected none beyond the documented `read_orders`/`read_all_orders`** [DEDUCTION, UNVERIFIED] | Expected `read_shopify_payments_payouts` (and a Payments account on the shop) [DEDUCTION, UNVERIFIED]; may need app re-authorisation | None (manual download) |
| Covers fees on refunds, disputes, payouts reconciliation | Partial (fees on the order's own transactions only) | Best | Depends on export |
| Non-Payments orders (PayPal, draft, manual) | `fees` empty (must be read as **unknown**, never zero; E3) | Absent | Absent |
| Automation | Script now; force-sync later | Script/force-sync | Manual each time |

### 5.2 Recommendation

**Primary: (1) order transaction fees**, captured per order by the owner-run script (`--apply`), because the code path already exists, it is per order (it maps onto the one-capture-row-per-order ledger layout), and it is the only option expected to need **no new scope** [DEDUCTION]. **Secondary: (2)** only if the spike shows (1) is denied or empty for Shopify Payments orders. **Fallback: (3)** through the same importer used for eBay/Etsy/TikTok, which needs no API access. All three write the same `fee_source` enum (`shopify_order_tx`, `shopify_balance_tx`, `channel_report`), so the engine does not care which one produced a number.

**Scope question for Shopify (blocking Part A source choice):** Does the Custom App behind `SHOPIFY_CLIENT_ID` (client-credentials grant) currently return `OrderTransaction.fees` for a Shopify Payments order with only its documented scopes (`read_orders`, `read_fulfillments`, `read_all_orders`)? If the spike gets `ACCESS_DENIED` or an empty `fees` list on Payments orders, the owner must add **`read_shopify_payments_payouts`** (and possibly `read_shopify_payments_accounts`) to the app in the Shopify Dev Dashboard and re-approve it. [DEDUCTION: scope names are from general Shopify API knowledge and must be confirmed against the live scope list in the app configuration.]

### 5.3 What cannot be verified offline (all become Step 0 outputs)

1. Whether `fees` is populated, permitted and in which currency for the owner's orders, and which API version is actually served for `2024-01` requests today (E22).
2. Whether balance transactions are reachable and which scope they need.
3. Real field names and sign conventions for refund tax in a live payload (`refund_line_items[].total_tax`, `refunds[].order_adjustments[].tax_amount`; adjustments may be negative).
4. Column headers of the eBay, Etsy, TikTok and Shopify Payments exports. The importers are therefore **fail-closed** until an owner-supplied redacted sample proves each header map.
5. The real eBay fee rate (Q-C) and which fee components exist.
6. Production state: whether the backfill ever ran and on which orders (Q-S), whether sign-ups are disabled (Q-E), live `max_rows`, current anon grants.
7. Webhook behaviour after deploy (no automated test is possible for the Deno function; known gap R14 in the parent plan).

---

## 6. Owner decisions (defaults are reversible assumptions, not decisions)

| ID | Question | Default if accepted | Blocks |
|---|---|---|---|
| **Q-C** | What is the real eBay fee structure and rate (final value fee, promoted listings, per-order fee, regulatory fees)? It drives 72% of estimated fees ($393.19). | Seed `ebay` at the current 23.88% flat, badged Estimated. Real per-order fees arrive through the eBay report import; the import review shows the implied rate (Σ fee / Σ gross) so the owner can then set the table rate. | **Part A.** Does not block migration or Part B |
| **Q-S** | Was `scripts/backfill-shopify-operational-data.js` ever run in production, and on which orders? Some `actual_payout` values may already be real Shopify figures that a later webhook overwrote (E7), or false "payout = total" values (E3). | Treat as unknown. Step 0 lists every order whose payout differs from the estimate formula. **No data repair or classification write** until the owner reviews that list. | **Part A.** Blocks the classification SQL (§8 block C) only |
| **Q-H** | How much of a refund is sales tax? (Restated: it changes Net as well as Gross, parent plan C13.) | Use the exact Shopify figure when captured; fall back to the existing pro-rata only when `refunded_tax` is NULL (unknown); never exceed the concession or the order's tax. | **Part B** (default is safe to proceed on) |
| Q-F1 | Confirm the recommended source: order transaction fees first, balance transactions only if the spike requires them, CSV export as fallback (§5.2). | Yes | Step A1 |
| Q-F2 | Stop writing an **estimate** into `actual_payout`? That column then holds only real figures; engine ignores it either way (E10). | Yes: webhook inserts `0`, and never writes an estimated payout on update. Existing estimated values stay until the Q-S review. | Webhook change |
| Q-F3 | Fee-rate table maintenance: in-app panel or SQL Editor only? | Minimal in-app panel (add-rate form + read list, append-only by convention). | Step A8 UI |
| Q-F4 | Orders with a refund keep their real fee? Shopify may or may not return fees on refund (UNVERIFIED). | Yes: accept the real fee, show badge "Actual (refunded order)". If Step 0 shows refunds change fees, add a re-fetch step before ship. | Trust rule |
| Q-F5 | Supply **redacted sample reports** (eBay transaction report, Etsy payment/deposit CSV, TikTok settlement export, Shopify Payments transactions export). | Importers ship **fail-closed** (blocked with "missing columns" until a sample validates the alias map); no guessed headers. | Importer acceptance |
| Q-F6 | Bump the pinned `2024-01` Admin API version? | No change in this task. Script gains `SHOPIFY_API_VERSION` env override (default `2024-01`); Step 0 reports the served version. | None |
| Q-F7 | Automatic capture of real fees for **new** orders through `shopify-force-sync` enrichment (Step A9)? | Not in the first merge. Decide after the spike. | A9 only |
| Q-E | Confirm production sign-ups are still disabled (set 2026-06-17); any authenticated account can read all fee rows. | Merge only after confirmation. | Merge gate |

---

## 7. Design contracts

### 7.1 Schema summary (full SQL in §8)

- `sales_ledger.fee_source text` NULL or one of `estimated | shopify_order_tx | shopify_balance_tx | channel_report`. **NULL is treated everywhere as `estimated`** (no mass UPDATE at migration time).
- `sales_ledger.refunded_tax numeric(10,2)` NULL. **NULL means "unknown, use pro-rata"; `0` means "captured, no tax refunded".**
- `channel_fee_rates`: effective-dated rate rows per channel (`web`, `ebay`, `etsy`, `tiktok`, `manual`). Latest `effective_from <= sale_date` wins; no end date, so overlaps are impossible.
- `channel_fee_report_lines`: one row per imported report line (dedupe hash, matched ledger order, previous values for undo).
- Both new tables: RLS on, one `authenticated_full_access` policy, **anon revoked** (E17, E18).

### 7.2 Fee source precedence and the REAL set

`REAL = { shopify_order_tx, shopify_balance_tx, channel_report }`. A row carries a real fee when `fee_source` is in REAL.

Writers may only move a fee **up** this order: `estimated` < `shopify_order_tx` < `shopify_balance_tx` < `channel_report`. A Shopify path never overwrites `channel_report`. Re-running the same source replaces its own earlier value (idempotent).

### 7.3 Engine contract (additive, inside the existing `engineParts`, `v` stays 1)

| Field | Values |
|---|---|
| `feeBasis` | `'Actual'` (shopify_*), `'Channel report'`, `'Estimated'`, `'None'` (replaces today's `'Estimated'`/`'None'`) |
| `feeSource` | the raw enum, or `''` |
| `feeRejected` | `''`, `'negative'`, `'over-cap'`, `'conflict'` (a real fee was stored but failed the trust rule, so the estimate was used) |
| `taxRefundBasis` | `'Exact'`, `'Estimated'` (pro-rata), `'None'` |

Order-level real fee: among rows whose `fee_source` is in REAL, take the **max** `transaction_fees` (same order-level pattern as `refunded_amount`, E13, so the capture row can be any row and input order cannot matter). If two real rows hold different non-zero values, `feeRejected = 'conflict'`.

**Trust rule (ADR DR-4(d), implemented):** accept the real fee only if it is finite, `>= 0`, `<= 15%` of `trueOrderCaptured` (`<= 30%` for eBay), and not in conflict. Otherwise use the estimate and report the rejection reason. The "no unreconciled refund" clause is implemented as the Q-F4 badge, not a rejection, because refund-fee behaviour is unverifiable offline.

The dead payout-derived branch (`exactPayoutTotal`, `neogleamz-engine.js:312`, `:329`, `:496-497`) is **removed**: the engine never derives a fee from a payout (eBay payouts exclude marketplace fees, ADR §3.1).

Estimate path: `getEngineStripeFee(amt, source, saleDate?)` gains an optional third argument and looks up `window.channelFeeRatesDB`. If the table is not loaded or has no row for the channel/date it falls back to `window.NEOGLEAMZ_CONFIG` constants (so E24 holds). Channel normalisation: contains `ebay` -> `ebay`; `etsy` -> `etsy`; `tiktok` -> `tiktok`; contains `manual` -> `manual`; anything else (including draft orders) -> `web`.

Refund tax: `orderTaxRefunded = min(exact, concession, orderTaxCollected)` when any row has a non-NULL `refunded_tax` (max across rows); otherwise the existing pro-rata. Net adjustment at `:544` is unchanged in form; `taxRefundBasis` is emitted.

### 7.4 Writer lock (E15)

New helper `window.isRealFeeSource(src)` and `window.feePersistFields(orderResults, fLine)`. The helper returns `{}` when **any row of the order** has a REAL `fee_source` (read from the stored DB value, not from the engine's trust decision), else `{ transaction_fees: fLine.fee }`. Every site in E15 spreads it instead of writing `transaction_fees` directly, including the in-memory mirrors. `net_profit` writes are unchanged. This prevents a rejected-but-stored real fee from being replaced by an estimate.

---

## 8. Proposed migration SQL — **NOT APPLIED**

Target: Supabase SQL Editor, run as the project owner, **after** owner approval of this plan. Do not run `supabase db push` or any CLI against the remote. The same text is saved in the repo as `supabase/migrations/20261224000000_real_fees_and_refunded_tax.sql` for the record (header comment: "NOT APPLIED via CLI; applied by hand in the SQL Editor on <date>"). Block B is independent and may be applied and shipped first.

```sql
-- NOT APPLIED. Proposed 2026-12-23 for plan feat-real-fees-and-exact-refunded-tax.
-- Apply in the Supabase SQL Editor. Never `supabase db push`.

-- ===== BLOCK A: fee source + tables =====
BEGIN;

ALTER TABLE "public"."sales_ledger"
  ADD COLUMN IF NOT EXISTS "fee_source" text
  CONSTRAINT "sales_ledger_fee_source_check"
  CHECK ("fee_source" IS NULL OR "fee_source" IN
    ('estimated','shopify_order_tx','shopify_balance_tx','channel_report'));

CREATE TABLE IF NOT EXISTS "public"."channel_fee_rates" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "channel" text NOT NULL,
    "pct_rate" numeric(7,5) NOT NULL,
    "flat_fee" numeric(10,2) DEFAULT 0.00 NOT NULL,
    "effective_from" date NOT NULL,
    "note" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "created_by" uuid DEFAULT auth.uid(),
    CONSTRAINT "channel_fee_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "channel_fee_rates_channel_check"
      CHECK ("channel" IN ('web','ebay','etsy','tiktok','manual')),
    CONSTRAINT "channel_fee_rates_pct_check" CHECK ("pct_rate" >= 0 AND "pct_rate" <= 1),
    CONSTRAINT "channel_fee_rates_flat_check" CHECK ("flat_fee" >= 0),
    CONSTRAINT "channel_fee_rates_channel_from_unique" UNIQUE ("channel","effective_from")
);

CREATE TABLE IF NOT EXISTS "public"."channel_fee_report_lines" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "import_batch_id" uuid NOT NULL,
    "channel" text NOT NULL,
    "report_name" text NOT NULL,
    "line_hash" text NOT NULL,
    "marketplace_order_ref" text NOT NULL,
    "ledger_order_id" text,
    "ledger_row_id" uuid,
    "fee_total" numeric(10,2) NOT NULL,
    "gross_amount" numeric(10,2),
    "net_payout" numeric(10,2),
    "fee_breakdown" jsonb,
    "report_date" date,
    "prev_transaction_fees" numeric(10,2),
    "prev_actual_payout" numeric,
    "prev_fee_source" text,
    "applied_at" timestamptz,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "created_by" uuid DEFAULT auth.uid(),
    CONSTRAINT "channel_fee_report_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "channel_fee_report_lines_channel_check"
      CHECK ("channel" IN ('web','ebay','etsy','tiktok')),
    CONSTRAINT "channel_fee_report_lines_hash_unique" UNIQUE ("line_hash")
);
CREATE INDEX IF NOT EXISTS "idx_cfrl_channel_ref"
  ON "public"."channel_fee_report_lines" ("channel","marketplace_order_ref");
CREATE INDEX IF NOT EXISTS "idx_cfrl_ledger_order"
  ON "public"."channel_fee_report_lines" ("ledger_order_id");
CREATE INDEX IF NOT EXISTS "idx_cfrl_batch"
  ON "public"."channel_fee_report_lines" ("import_batch_id");

-- Seed = the CURRENT engine constants (neogleamz-engine.js:20-25), so deploy changes no number.
-- These are placeholders, not verified rates (Q-C). effective_from is old enough to cover all history.
INSERT INTO "public"."channel_fee_rates" ("channel","pct_rate","flat_fee","effective_from","note") VALUES
  ('web',   0.02900, 0.30, '2000-01-01', 'seed = engine constant, unverified'),
  ('ebay',  0.23880, 0.00, '2000-01-01', 'seed = engine blended constant, UNVERIFIED (Q-C)'),
  ('etsy',  0.02900, 0.30, '2000-01-01', 'seed = engine Stripe formula, placeholder'),
  ('tiktok',0.02900, 0.30, '2000-01-01', 'seed = engine Stripe formula, placeholder'),
  ('manual',0.00000, 0.00, '2000-01-01', 'manual invoices bypass gateways')
ON CONFLICT ("channel","effective_from") DO NOTHING;

-- RLS: same policy shape as schema.sql:3468, but NO anon access.
ALTER TABLE "public"."channel_fee_rates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."channel_fee_report_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated_full_access" ON "public"."channel_fee_rates"
  TO "authenticated" USING (true) WITH CHECK (true);
CREATE POLICY "authenticated_full_access" ON "public"."channel_fee_report_lines"
  TO "authenticated" USING (true) WITH CHECK (true);

-- Default privileges would grant anon ALL on creation (schema.sql:9960-9963). Revoke explicitly.
REVOKE ALL ON TABLE "public"."channel_fee_rates" FROM PUBLIC;
REVOKE ALL ON TABLE "public"."channel_fee_rates" FROM "anon";
REVOKE ALL ON TABLE "public"."channel_fee_report_lines" FROM PUBLIC;
REVOKE ALL ON TABLE "public"."channel_fee_report_lines" FROM "anon";
GRANT ALL ON TABLE "public"."channel_fee_rates" TO "authenticated";
GRANT ALL ON TABLE "public"."channel_fee_rates" TO "service_role";
GRANT ALL ON TABLE "public"."channel_fee_report_lines" TO "authenticated";
GRANT ALL ON TABLE "public"."channel_fee_report_lines" TO "service_role";

COMMIT;

-- ===== BLOCK B: exact refunded tax (independent of Block A) =====
ALTER TABLE "public"."sales_ledger"
  ADD COLUMN IF NOT EXISTS "refunded_tax" numeric(10,2);
COMMENT ON COLUMN "public"."sales_ledger"."refunded_tax" IS
  'Exact sales tax refunded on the order (Shopify refund_line_items total_tax + shipping-refund tax). NULL = unknown (engine uses pro-rata); 0 = captured, none.';

NOTIFY pgrst, 'reload schema';

-- ===== BLOCK C: OPTIONAL classification, run ONLY after the owner reviews the Q-S list =====
-- Marks historical real payouts. Do NOT run before Step 0 output is reviewed. Save the SELECT result first.
-- UPDATE "public"."sales_ledger" SET "fee_source" = 'shopify_order_tx'
--   WHERE "id" IN (<ids the owner confirmed as real from the Step 0 list>);
```

**Post-apply verification (read-only, owner runs):**
- `SELECT has_table_privilege('anon','public.channel_fee_rates','SELECT'), has_table_privilege('anon','public.channel_fee_report_lines','SELECT');` must both be `false`.
- `SELECT tablename, policyname, roles FROM pg_policies WHERE tablename IN ('channel_fee_rates','channel_fee_report_lines');` shows only `{authenticated}`.
- `SELECT column_name, data_type FROM information_schema.columns WHERE table_name='sales_ledger' AND column_name IN ('fee_source','refunded_tax');` returns 2 rows.
- `SELECT channel, pct_rate, flat_fee FROM channel_fee_rates ORDER BY channel;` returns the 5 seeds.

---

## 9. Ordered steps

### Step 0 — Gated read-only spike (FIRST; nothing else starts until its report is accepted)

**Gate G0 (inputs):** owner approves running the spike and answers Q-C and Q-S, or accepts the §6 defaults for them. The implementer never opens `.env` or `.env.local`; the owner runs the commands, and the credentials stay in the owner's `.env.local` (CLAUDE.md secrets rule).

0.1 **Read-only SQL (SQL Editor, SELECT only).**
- Orders whose `actual_payout` differs from `total - (total*0.029 + 0.30)` by more than $0.005, grouped by `Source`, with `transaction_fees`, `refunded_amount`, `transaction_type` (answers Q-S candidates and E3).
- Orders where `actual_payout = total` (the E3 signature).
- Rows with `refunded_amount > 0`, grouped by `order_id` (Part B targets).
- `information_schema` check that `fee_source` and `refunded_tax` do not exist yet.
- Current anon table privileges on `sales_ledger` and the production `disable_signup` value (Q-E).

0.2 **Shopify read-only probe**, as a throwaway `scratch/spike-shopify-fees.js` (gitignored, never committed, no database writes, no PII columns in output, throttled, `SHOPIFY_API_VERSION` env respected). For each Shopify-sourced order it records: gateway names, each transaction `kind`/`status`/`gateway`/amount/currency, whether `fees` is **null, empty or populated**, per-fee amount and currency, GraphQL `errors[].extensions.code` (looking for `ACCESS_DENIED`), and the response header naming the served API version (header name [DEDUCTION: `X-Shopify-API-Version`]). It also makes **one** `shopifyPaymentsAccount { balanceTransactions(first: 3) }` request purely as a scope probe, and reads two or three refunded orders (#1005, #1009, #1063 per ADR) to dump the refund tax field names, values and signs.

0.3 **Offline analysis** over the exported ledger in `scratch/` (owner export per parent plan Q-Q, `*_hash` stripped): per-order implied fee vs estimate, per-channel totals, and eBay implied-rate distribution.

0.4 **Samples request:** owner supplies redacted sample reports (Q-F5).

**Exit criteria and branching (spike report goes to the owner, then Gate G1):**

| Spike result | Decision |
|---|---|
| `fees` populated for Shopify Payments orders under current scopes | Proceed with source (1). No scope request |
| `ACCESS_DENIED` or empty `fees`, balance transactions reachable | Owner adds `read_shopify_payments_payouts`; switch Step A1 to source (2) |
| Neither works | Source (3) only (importer); Shopify orders stay Estimated until a Payments export is imported |
| Refund payload shows `total_tax` and/or `order_adjustments[].tax_amount` as documented | Part B as designed; otherwise re-plan the formula |

**Gate G1:** owner approves the chosen source, the Q-F decisions and the migration text. Only then create the branch and proceed.

### Part A and Part B steps (each file; micro-commit per step, semantic format; stage only the listed files)

**Step M — Migration (owner action, not code).** Owner applies §8 Block A and/or B in the SQL Editor and runs the verification queries. The repo record file is committed afterwards. **Nothing below that writes the new columns may ship or deploy before this step.**

#### `assets/js/neogleamz-engine.js`
- **A3 `feat(engine): fee source contract and channel fee table`**
  1. Add `window.isRealFeeSource`, `window.normalizeFeeChannel`, `window.feePersistFields` (§7.4).
  2. `getEngineStripeFee(amt, source, saleDate?)`: table lookup via `window.channelFeeRatesDB`, constants as fallback (E11, E24). Callers at `:213`, `:224` unchanged (no date, latest rate).
  3. In `runForensicAccounting`: delete the `exactPayoutTotal` harvest and branch (`:312`, `:329`, `:496-497`); harvest the REAL-source fee (max across rows) and `refunded_tax` (max across non-null rows) in the existing harvest loop (`:324-359`); apply the trust rule; pass the carrier's `sale_date` to the estimator.
  4. Emit `feeBasis`, `feeSource`, `feeRejected`, `taxRefundBasis` in `engineParts` (`:559-575`); update the doc comment at `:250-254`.
  5. **Tests first** (§11).
- **B1 `feat(engine): exact refunded tax`** replace `:508-511` per §7.3; keep `:544` form; add `taxRefundBasis`.

#### `index.html`
- **A4 `feat(data): load channel fee rates (soft-fail)`** in `loadData` (`:5124`): add one query for `channel_fee_rates`; on error or missing table do **not** throw (E19): `console.warn`, `sysLog` a count/enum-only message, set `window.channelFeeRatesDB = null` so the engine uses constants, and surface the Error state in the panel (§10.2). Assign `window.channelFeeRatesDB` before the first engine run.
- **A8 markup:** new "CHANNEL FEES" card beside the Shopify Billing card (`:2969`): rate list container, add-rate form (channel select, percent, flat fee, effective-from date, note), channel + file input + Preview/Commit/Cancel buttons, an in-card `role="status"` region. Static markup only: `data-click`/`data-change` tokens, no inline handlers, no ids inside `<template>`, 48px minimum tap zones, Flexbox with `clamp()`, no `position:absolute` structure, no negative margins. Close/cancel wording follows CLAUDE.md ("Close"/"Cancel", never "X").
- PF block CSS: add `data-pf-basis` styles for `actual` and `report` (Step A5).

#### `assets/js/sales-module.js` and `assets/js/analytics-module.js`
- **A5 `fix(sales): never overwrite a real fee`** replace the `transaction_fees` writes at `sales-module.js:481/487`, `:1007/1013`, `:1092/1102`, `:1404/1429/1439` and `analytics-module.js:425` with `window.feePersistFields(...)` (§7.4); mirror the lock in the in-memory updates. Display: `sales-module.js:943-944` read `engineParts.feeBasis` (tooltip text chosen from a fixed map: Estimated / Actual / Channel report; **no `fee_source` string from the DB is ever interpolated**) and show the real payout (`actual_payout`) only when the row's `fee_source` is REAL. The sort key at `:910` (`payout:'dbActualPayout'`) is repointed to the same derived field or removed.

#### `assets/js/profit-forensicz-module.js` (and its `index.html` PF block)
- **A5b** `:279` read `engineParts.feeBasis`; `:286` raise `feesest` only for Estimated; `:287` `actualInputs` treats Actual/Channel report/None as actual; `:302` entry basis from the engine; `:333` count Estimated only; `:74` and `data-pf-basis` allowlist gain `actual`/`report`; `:885` text becomes "estimated fees"; Part B adds a basis note on the `TAX_PASSTHROUGH` entry (Exact vs Estimated). Journal identities (Σ entries = engine net) must still hold: only basis labels change, not amounts.

#### `assets/js/system-tools-module.js` and `assets/js/system-event-delegator.js`
- **A8 `feat(channel-fees): panel and report importers`**
  - Rate panel: load/list/add, `renderChannelFeePanel()`; insert via `supabaseClient.from('channel_fee_rates')`, then reload `window.channelFeeRatesDB` and re-render (§10.4).
  - Importers: one parametric flow (channel select; frozen per-channel header-alias map; `XLSX` parse as in `:2405-2427`). **Fail closed:** if any required column is not found the import is blocked and the missing columns are listed. Required logical columns: marketplace order reference, total fee (or components that sum to it), gross amount, payout (optional), report date (optional). Compute `line_hash` (SHA-256 of the normalised line plus channel) for dedupe. Match to the ledger by normalised `order_id` (strip `#`/whitespace) **within the channel's own `Source`** (so eBay refs cannot hit Shopify orders) [DEDUCTION: eBay/Etsy ledger order ids resemble the marketplace order number; Step 0.3 confirms]. Ambiguous or multi-order matches are blocked, never guessed.
  - Review step builds its own table with `createElement`/`textContent`; commit writes, per matched order, to the one capture row (largest `total > 0`, else lowest `id`, same rule as the script's `pickCaptureRow`): `transaction_fees`, `actual_payout` (only when the report supplies a real payout), `fee_source = 'channel_report'`, after saving `prev_*` values and the `import_batch_id` into `channel_fee_report_lines`. Commit stops on the first error and reports what was applied.
  - Tokens: `click_chFeeAddRate`, `click_chFeePreview`, `click_chFeeCommit`, `click_chFeeCancel`, `click_chFeeRetry`, `change_chFeeFile` (each needs a `case` in the delegator; token names are static and carry no data).

#### `supabase/functions/shopify-webhook/index.ts` (code only; **no deploy without approval**)
- **A7 `fix(webhook): never clobber real fees or payouts; stop estimating payouts`**
  1. Insert path (`:469-472`, `:555`, `:581`): write `fee_source: 'estimated'` when `rowFee > 0`; write `actual_payout: 0` (Q-F2); keep the estimated `transaction_fees` (constants are acceptable here because the engine recomputes estimates from the rate table on any edit).
  2. Update path (`:614-635`): before the row loop, look for any existing record of the order with a REAL `fee_source`. If found, for every incoming row set `transaction_fees` and `fee_source` from the matching existing record (or `0`/preserved when none matches), do **not** assign an estimated fee to a different row (covers the capture row moving when a line is returned), do **not** write `actual_payout`, and compute `net_profit` (`:625-627`) with the **stored** real fee, not the incoming estimate. If no REAL source exists, behave as today minus the payout write.
  3. **Part B:** compute `rowRefundedTax` beside `:479-495`: Σ `refunds[].refund_line_items[].total_tax` + |Σ `refunds[].order_adjustments[].tax_amount`| (absolute value because the sign convention is UNVERIFIED), `isFinite` guarded; **NULL** when the order has no refunds, **and NULL when a money refund exists but there are no refund line items or adjustments** (amount-only refund: tax is unknown, so the engine falls back). Store on the same rows as `refunded_amount` (returned rows and the first active row; the engine takes the max).
  4. Leave `'Refund'` type mapping (`:519`) and ghost rows (`:688`) alone.
  5. Verification is a local `supabase functions serve` run against a **non-production** project with signed fixtures (first insert; update with a stored real fee, which must be preserved; capture row moving; refund with line tax; amount-only refund; no refund). No production call.

#### `scripts/backfill-shopify-operational-data.js`
- **A6 `feat(scripts): capture real Shopify fees and refund tax`**
  1. Make helpers importable: move the credential check into `main()` and guard `main()` with `require.main === module`, export pure helpers for tests.
  2. `fetchGraphQLFinancials`: sum fees over **all** SUCCESS SALE/CAPTURE transactions; empty or absent `fees` -> `fee: null` (**unknown, not zero**, fixes E3); skip and log non-USD shop money; never emit `payout = amount` when fee is unknown.
  3. `--apply`: write `transaction_fees`, `actual_payout` (captured minus fees) and `fee_source = 'shopify_order_tx'` to the capture row only when fee is known; never overwrite a `channel_report` row (§7.2); add `refunded_tax` via a new `sumOrderRefundTax(restOrder)` (same null rules as the webhook). Extend `LEDGER_COLUMNS` and the rollback CSV with `transaction_fees, fee_source, refunded_tax`; the CSV is written before any update (existing pattern, `:253-256`, `:319`).
  4. `--preview` (default, read-only) prints, per candidate order, current vs would-write fee/payout/refund-tax and the pro-rata vs exact tax difference. `SHOPIFY_API_VERSION` env override (Q-F6).
  5. Owner runs preview, reviews, then `--apply` (needs explicit owner approval; prints the exact UPDATE count).

#### `supabase/functions/shopify-force-sync/index.ts` (**optional A9, only if Q-F7 = yes after the spike**)
- Enrich the proxied payload with a clearly namespaced `neogleamz_enrichment` object (fee total and source computed from the GraphQL transactions) that the webhook consumes on insert/update. The payload stays HMAC-signed by the same secret; real Shopify webhooks can never carry that key. Not part of the first merge. If adopted, the Files Touched list grows (§14).

#### Docs
- **D `docs(ref): schemas, fee and tax contracts`** see §13.

---

## 10. Security requirements

### 10.1 XSS (CLAUDE.md allowed patterns only)
- All new UI is built with `createElement`/`textContent` or static markup. **No** dynamic string reaches `innerHTML`, `insertAdjacentHTML`, `outerHTML` or `document.write`. Where an existing helper is used with a static literal (`window.safeHTML('')`), only the direct call is allowed; the FORBIDDEN ternary (`window.safeHTML ? window.safeHTML(x) : x`) must not appear anywhere in the diff.
- Report cells (marketplace order refs, file names, any text) are **hostile strings**. They are shown through `textContent` only and never placed in an attribute, a `data-*` token or a selector. Do **not** reuse `openSandboxModal` for report-derived text unless the implementer first proves it escapes (`:2528-2529` precedent passes row data to it).
- No inline handlers; tokens only. Every token has a `case` (nomenclature scanner flags dead emitters).
- The ledger-cell tooltip text comes from a fixed map keyed by `engineParts.feeBasis`; `fee_source` and `feeRejected` are used as map keys, never concatenated into markup.
- **Print windows:** this task adds no new print window. The PF "Print P&L" already follows the sanitised-body pattern; only its static basis labels change. If any print output is added, assemble the string and call `DOMPurify.sanitize` on the body (static head literal) per CLAUDE.md before `document.write`.
- Run `node scripts/xss-audit.js` (blocking pre-commit) **and** hand-review every sink in `git diff` (the scanner only sees `${` on the sink's own line). Record SAFE/GUARDED/UNGUARDED per sink.

### 10.2 RLS and grants
- New tables: RLS enabled, single `authenticated_full_access` policy (E17), **anon revoked and verified** (E18, §8 verification). No table is exposed to `anon` or `PUBLIC`.
- `sales_ledger` policy and grants are unchanged. The two new columns inherit them. Note the pre-existing `GRANT ALL ... TO anon` on `sales_ledger` (`schema.sql:9784`) is only neutralised by the `TO authenticated` policy; this task does not change that, but flags it for the Technical Debt ledger.
- Real fees and refund tax are financial data readable by any authenticated account; production sign-ups must be confirmed disabled before merge (Q-E).
- The webhook uses the service role (bypasses RLS) and writes only numbers and enum strings. Validate every parsed number with `isFinite`.
- No secrets: Shopify credentials stay in `.env.local` read by the owner-run script; nothing is hardcoded; `.env.example` gains `SHOPIFY_API_VERSION` as a placeholder only.
- Importer writes use the authenticated client; matched ledger ids come from the DB, never from the file.

### 10.3 Vanilla JS constraints
- `let`/`const` only (no `var`), no framework or build step, native DOM, browser APIs through `window.` (ESLint globals list; zero warnings), Web Bluetooth untouched. No `position:absolute` structure or negative margins; Flexbox with `clamp()`; 48px minimum tap zones; "Close"/"Cancel" wording, never "X"; avoid identifiers containing `Bridge`, camelCase `Prod`, `Salez`, `Nexl` (nomenclature audit).
- ChartJS: no chart added. Caching: no `localStorage` for rates (financial config must always be current).

---

## 11. UX states, UI mutex and zero-refresh

### 11.1 Four states
| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Fee-rate panel | "Loading rates..." | Banner "Rate table unavailable (migration not applied or network)"; **fallback:** "Using built-in defaults"; Retry (`click_chFeeRetry`) | Table exists, 0 rows: "No custom rates, built-in defaults apply" plus the add form | Sorted list (channel, rate, flat fee, from-date) with current row per channel marked |
| Report import review | "Parsing report..." | Missing-header list (fail-closed), parse error, file too large, "migration not applied"; nothing written | 0 matched rows: "No rows matched; N unmatched" with the unmatched list | Counts (matched / unmatched / ambiguous / duplicates), Σ fee, implied rate, Commit enabled |
| Ledger fee cell, X-Ray, PF journal | `--` until the engine has run | Falls back to the estimate and shows "Estimated (stored fee rejected: reason)" | `$0.00` only for genuine zero-fee orders (manual, gift) | Badge Actual / Channel report / Estimated |
| Hub STATZ values | existing `--` guard | last painted values stay | existing | repainted by the existing `neogleamz:processed-sales` listener |

### 11.2 UI mutex
- `#chFeeAddRateBtn`: `window.executeWithButtonAction('chFeeAddRateBtn','SAVING...','✅ SAVED', async () => {...})`.
- `#chFeeCommitBtn`: `window.executeWithButtonAction('chFeeCommitBtn','IMPORTING...','✅ IMPORTED', async () => {...})`.
- Preview does not write to the database; it still disables itself while parsing to stop double-parse. Labels are plain text (the helper writes labels through `safeHTML` and rethrows callback errors, so callbacks must catch and report into the in-card status region, never `showToast`).
- The script and the webhook are not UI.

### 11.3 Zero-refresh (re-invoke after each async mutation resolves)
- **Rate added:** reload `window.channelFeeRatesDB`, `renderChannelFeePanel()`, then `renderSalesTable()` (re-runs the engine and dispatches `neogleamz:processed-sales`, which repaints STATZ/ORDERZ hub stats and the PF journal), then `renderAnalyticsDashboard()`.
- **Report committed:** `await loadData(true)` (same pattern as `backfillFinancials`), `renderChannelFeePanel()`, `renderSalesTable()`, `renderAnalyticsDashboard()`.
- **Webhook-driven updates** already flow through the realtime queue and `renderSalesTable()`; no new subscription.
- The user is never asked to refresh.

---

## 12. Tests, acceptance, expected effect

### 12.1 Tests (jest; `npm test`, `npx eslint .` 0/0, `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`)
- `tests/forensic-engine.test.js` (extend; write first). New fixtures, all asserted to the cent, plus the existing permutation invariance:
  - FF-1 real Shopify fee on the capture row is used; basis Actual; net uses it.
  - FF-2 real fee stored on a **non-carrier** row is still used (max-across-rows).
  - FF-3 fee rejected: negative; over 15%; eBay over 30%; two different real values (`conflict`). Each falls back to the estimate with `feeRejected` set.
  - FF-4 NULL `fee_source` with a stored non-zero fee is Estimated (stored value ignored).
  - FF-5 `actual_payout` is ignored (dead branch removed): same net with and without it.
  - FF-6 `channel_report` basis label; per-channel table lookup by effective date; table absent -> constants; Etsy/TikTok seeds reproduce the old formula exactly.
  - FT-1 exact refund tax used and capped at concession and at order tax; FT-2 `refunded_tax = 0` (captured, none); FT-3 NULL -> pro-rata (current FX-7 values: fee 361, taxRefunded 158, net 4997 remain); FT-4 exact value changes Net by exactly (pro-rata − exact) and Gross identically.
  - Hostile values (`'<img onerror>'` in `fee_source`) are treated as `estimated`.
- `tests/channel-fee-import.test.js` (new, pure functions): header fail-closed; alias map; money parsing; dedupe hash stable; matching within channel `Source`; ambiguous order blocked; hostile cells never reach attributes; static source self-check (no `innerHTML =` except `''`, no `insertAdjacentHTML`, no `\bvar\s`, no inline handlers, no FORBIDDEN ternary).
- `tests/shopify-fee-backfill.test.js` (new): `fee:null` for empty/absent `fees` (E3 regression), multi-capture sum, non-USD skip, `sumOrderRefundTax` (line tax, shipping-adjustment sign handling, amount-only -> null), precedence never downgrades `channel_report`.
- `tests/profit-journal.test.js` (extend): basis labels, `feesest` only for Estimated, identities (Σ entries = engine net) hold with real fees, `actualInputs` semantics.
- `tests/math-engine.test.js` and `tests/sales-engine.test.js` must pass **unmodified** (E24).
- Webhook: no jest test is possible (Deno, inline logic). Use the local `functions serve` checklist in Step A7 and record "no automated webhook test" as a known gap.
- Diff harness (parent plan G1.0 pattern): export the ledger to gitignored `scratch/`, run the **current** engine and save per-order output; re-run after Step A3 with only seed rates and assert **zero per-order diffs** (acceptance for "no number moves on deploy").

### 12.2 Acceptance
1. With seed rates and no real fees stored, every order's fee, net and Gross is **identical** to before (diff harness shows 0 differences across 91 rows / 81 orders).
2. Importing or applying one real fee changes only that order, shows the Actual/Channel-report badge, keeps the journal residual at $0.00, and survives a type edit, a cell edit, a Sandbox commit, ledger BACKFILL and a webhook `orders/updated` replay (all five are explicit manual checks).
3. A Shopify order with an empty `fees` list is never written as a real fee and never gets `payout = total`.
4. Unknown report headers block the import with a message naming the missing columns; nothing is written.
5. Anon cannot read or write the new tables (verification queries and a read-only anon REST probe by the owner); the new tables have exactly one policy.
6. Part B: for an order with a refund and captured `refunded_tax`, `engineParts.taxRefundBasis = 'Exact'`; for NULL it is `'Estimated'` and results equal today's.
7. `node scripts/xss-audit.js` clean and the manual sink review recorded; ESLint 0 errors/0 warnings; all suites green.

### 12.3 Expected effect on numbers (estimates, to be confirmed by the diff harness)
- On deploy: **0** change (acceptance 1).
- Part B: bounded by the parent plan's upper estimate, about **±$1.50** on Gross and Net combined across today's refunded orders; the per-order list comes from the script preview.
- Part A: web fees move by cents per order as real fees are applied (estimate and real converge near 2.9% + $0.30, so agreement proves nothing, ADR §3.1). **eBay can move Net by hundreds of dollars** once real fees replace the 23.88% constant ($393.19 estimated); the owner should expect the hub Net to change visibly when the first eBay report is imported.

---

## 13. Master Reference and ADR updates (same task, per CLAUDE.md "Corporate brain sync")

`tools/SK8Lytz_App_Master_Reference.md` has intentional uncommitted owner edits. At implementation time: read the file as it then is, edit surgically, and leave it out of per-task micro-commits (ledger exemption; syncs at `/wind-down`). Required edits:
1. **§3 Database Schemas** (`:512-521`): add `sales_ledger` columns `fee_source`, `refunded_tax` with semantics (NULL meanings), and new tables `channel_fee_rates`, `channel_fee_report_lines` with columns, RLS (`authenticated` only, anon revoked) and the anon-default-privileges warning (E18). Update the table count referenced in CLAUDE.md/Reference.
2. **§10.B** (Gateway fee paragraph, already scheduled for rewrite in the parent plan §13.2): fee basis contract (Actual / Channel report / Estimated), trust rule, per-channel table, writer lock; state that the payout-derived branch is removed.
3. **§7.A/§7.D:** webhook no longer writes estimated payouts and never overwrites a real fee; script writes real fees and refund tax; add the Shopify fee-source finding and the Shopify Payments scope note **once the spike confirms it** (until then mark "unverified").
4. **Mermaid blueprint** (topological integrity): add a CHANNEL FEES card node under the CEO/System Tools group beside the billing nodes (`:178-180`) with child nodes for Add Rate, Preview, Commit, Cancel, Retry, file input. Names in the diagram are labels, not code identifiers.
5. **Local State Caching Matrix / event list:** note that no new `localStorage` key is used and no new event is added.
6. **ADR** `docs/architecture/statz-profit-forensicz.md`: mark D9, D10 (fee/payout part) and D16 as resolved-by-this-plan with status, record the `fee_source` contract in DR-4, add the finding E3.

---

## 14. Rollout order and rollback

**Order (each step needs its gate):** G0 spike -> G1 owner approval -> branch + tests-first engine commits -> **owner applies migration (Block B and/or A) and runs verification** -> client code merge via `/ship-it` (after the validation swarm: xss-validator, test-lint-runner, test-guide-generator) -> owner runs script preview, then `--apply` with rollback CSV -> **webhook deploy last** (`npx supabase functions deploy shopify-webhook --no-verify-jwt`, only after the migration, because inserting unknown columns fails with PGRST204 and would drop orders) -> owner runs ledger BACKFILL to refresh stored `net_profit` (so CEO/SIMULATORZ stored-net readers, D13, do not drift) -> Q-S classification (Block C) only if approved.

**Rollback:**
- Client: revert the merge commit (engine ignores the columns if present; table absent -> constants).
- Webhook: redeploy the previous version from git with the same flag **before** dropping any column.
- Data: restore from the script's rollback CSV with a reviewed `UPDATE`; importer undo by `import_batch_id` using `prev_transaction_fees`, `prev_actual_payout`, `prev_fee_source` (SQL, owner-reviewed).
- Schema (only after webhook rollback): `DROP TABLE channel_fee_report_lines, channel_fee_rates;` and `ALTER TABLE sales_ledger DROP COLUMN fee_source, DROP COLUMN refunded_tax;`. Columns are nullable and additive, so leaving them in place is also a safe rollback.

**Testing guide (produced at task end in the CLAUDE.md format):** REVENUEZ -> STATZ hub rows and PROFIT FORENSICZ dialog (fee badges, bridge still closes to $0.00); ORDERZ ledger fee cell tooltip; the CHANNEL FEES card in the CEO/System Tools area (add rate, preview a sample report, commit, verify badge); regression checks on type edit, cell edit, Sandbox commit, ledger BACKFILL; Supabase checks on `sales_ledger` (`fee_source`, `transaction_fees`, `refunded_tax` for a refunded order such as #1063) and both new tables.

---

## 15. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Webhook deployed before the migration drops orders (PGRST204) | Order in §14; deploy last; local serve check |
| R2 | `fees` unavailable or scope-denied | Step 0 branch table; fallbacks (2) and (3) |
| R3 | E3: earlier backfill may have written `payout = total` | Step 0.1 query; no repair without owner review (Q-S); engine never reads payout |
| R4 | Engine write-backs clobber real fees | Writer lock (§7.4) + five manual checks in acceptance 2 |
| R5 | Report header guesses | Fail-closed importer; sample required (Q-F5) |
| R6 | Capture row moves after a returned line | Webhook preserves stored fee by matching existing row; engine uses max across rows |
| R7 | Pinned API `2024-01` behaves differently from current | Step 0 reports served version; Q-F6 |
| R8 | eBay Net moves materially | Communicate before import; badges; per-batch undo |
| R9 | New financial tables readable by any authenticated user | Q-E; no anon; flagged for debt ledger |
| R10 | Shared hot files (`sales-module.js`, `index.html`, engine) conflict with parallel branches | `git merge main` hydration; batch alone |
| R11 | Rate table edited retroactively changes history | Append-only convention (new `effective_from` row); effective-dated lookup; optional DB hardening later |

---

## Files Touched

- supabase/migrations/20261224000000_real_fees_and_refunded_tax.sql
- assets/js/neogleamz-engine.js
- assets/js/sales-module.js
- assets/js/analytics-module.js
- assets/js/profit-forensicz-module.js
- assets/js/system-tools-module.js
- assets/js/system-event-delegator.js
- index.html
- supabase/functions/shopify-webhook/index.ts
- scripts/backfill-shopify-operational-data.js
- .env.example
- tools/SK8Lytz_App_Master_Reference.md
- docs/architecture/statz-profit-forensicz.md
- tests/forensic-engine.test.js
- tests/profit-journal.test.js
- tests/channel-fee-import.test.js
- tests/shopify-fee-backfill.test.js

**May grow (not yet in the list above):**
- supabase/functions/shopify-force-sync/index.ts (Step A9, only if Q-F7 = yes)
- tests/ui-button-states.test.js (if it enumerates mutex buttons and must learn the two new ids)
- assets/js/system-realtime-sync.js (only if the owner later wants live rate updates)
- `scratch/spike-shopify-fees.js` is gitignored and is **not** a Files Touched entry.

## Regroom update (2026-12-24)

- Q-C answered by the owner from one sample promoted eBay order (order total $151.07; transaction fee $20.95; ad fee $13.60). Model: transaction fee = 13.6% of order total (item + shipping) + $0.40 per order (13.6% × 151.07 + 0.40 = 20.95, matches). Ad fee on Promoted Listings sales = the listing's promotion rate × order total (9% on the sample → 13.60, matches). Non-promoted eBay sales are about 13.9% real vs today's 23.88% estimate.
- Not yet proven: whether eBay charges its fee on sales tax (the sample buyer was in Oregon, no sales tax). Confirm via a taxed order or the eBay report import.
- Owner approved the defaults for every other question (Q-H, Q-F1..F4, Q-F6, Q-F7) and for Q-S and Q-E as build gates. Q-F5 stays: importers fail closed until redacted sample reports arrive.
- Absorbs the Etsy/eBay/TikTok statement importer (B4d) from `feat/label-cost-source`.
- Seed choice for the Real Fees plan stop: keep today's constant seed (default) and show the implied rate in the import review.
