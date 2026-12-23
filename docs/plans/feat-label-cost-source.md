# Implementation Plan: Label postage source (D15 / Q-D), root cause, fix, backfill

- **Branch:** `feat/label-cost-source` | **Priority:** P1 | **Target:** `main`
- **Origin:** PROFIT FORENSICZ batch B4 (`docs/plans/feat-statz-profit-forensicz-1.md` section 2 roadmap row B4; section 3.1 Q-D; risk R19). ADR: `docs/architecture/statz-profit-forensicz.md` section 1.3 defect D15, section 4.2 question 4.
- **Status:** PLANNED. **HALT for owner approval.** No code, SQL, deploy or data write may happen until the owner answers (or explicitly accepts the defaults for) the questions in section 4. Phase 0 is read-only and is the only thing that may start before approval of the fix.
- **How this plan was produced:** read-only, from code and repo files only. I had no database tool, so **every "today's data" figure below (40 of 71 orders, about $364, 8 Etsy orders, "since 2026-06-05") is quoted from the ADR replica and is unverified by me.** Section 3 lists the read-only live checks that must be run (by the owner or by an approved read-only session) before any hypothesis is accepted.
- **Discovery Mode:** declared for the Shopify Billing CSV column names and for any Shopify Admin API route to label cost. The Master Reference and repo do not document them. Statements about those are deduction, not confirmed reference data, and are marked "(unverified)".

---

## 1. Objective

1. **Find out why `sales_ledger.actual_shipping_cost` stopped being populated** (D15: 40 of 71 revenue orders at $0, every order since 2026-06-05, all 8 Etsy orders) and name the cause with evidence (Q-D).
2. **Fix it at the source, not in the UI** (CLAUDE.md "Database engineering (backend-first)"; ADR DR-14: no guessed postage in the frontend). Net profit is overstated by about $364 at the $9.11 average label until label cost is recorded.
3. **Record where each postage number came from** (`postage_source`), so the engine, RED FLAGZ and the ORDER X-RAY can distinguish an invoice amount from a tag typed by hand, and so a later webhook can never silently overwrite a better number with a worse one.
4. **Backfill** the missing orders from real documents (Shopify Billing CSV, Etsy statements), never from an average.

**Non-goals:** guessing or estimating postage; changing how Net is computed (engine arithmetic stays as is); redesigning Shopify ingestion; the fee source (batch B5).

---

## 2. Evidence (verified in code on 2026-12-23; file:line)

### 2.1 How `actual_shipping_cost` is written today (complete write-path inventory)

There are exactly **four** writers. Nothing else in `assets/js`, `scripts/` or `supabase/functions` writes this column (searched `actual_shipping_cost`, `actualShipCost`, `shippingCost`, `Label:`).

| # | Writer | Evidence | Behaviour |
|---|---|---|---|
| W1 | **Webhook tag parser** | `supabase/functions/shopify-webhook/index.ts:390-395` regex `/Label:\s*\$?(\d+(?:\.\d{1,2})?)/i` on `order.tags`; `:405` `extData.shippingCost`; `:473` `rowActualShippingCost = isFirstActiveRow ? extData.shippingCost : 0`; `:580` written to `actual_shipping_cost` | Needs a **human** to type a `Label: 4.55` tag in Shopify Admin. Default is `0` when no tag. Only the **first** match is read (`.match`, not `matchAll`), so two labels on one order record one. `Cost:` (accepted in the older plan `docs/plans/feat/shopify-tag-parser.md:36`) is **not** accepted by the shipped regex. Only the first non-returned line carries it. |
| W2 | **Webhook merge on update** | `index.ts:617-619` `row.actual_shipping_cost > 0 ? row.actual_shipping_cost : existing.actual_shipping_cost` | A tag value > 0 **overrides** whatever is in the DB, including a Billing CSV value. A 0 never overwrites. So the "Financial Idempotency" claim in Master Reference line 669 is true for zeros only. |
| W3 | **Ghost-row cancel** | `index.ts:683-693` sets `actual_shipping_cost: 0` for rows no longer in the payload | Intended (removed line). Will need to clear `postage_source` too. |
| W4 | **Billing CSV importer** (CEO dashboard panel) | `assets/js/system-tools-module.js:2405-2603` (`window.change_handleShopifyBillingUpload`); UI `index.html:2969-2999`; delegator `assets/js/system-event-delegator.js:794-798`, `:1806-1807`; the old copy in `ceo-module.js:823` is a "DELETED" stub | Manual, periodic, human-triggered upload. Sets (not adds) cost per ledger row. |

**Not writers (checked):** `fulfillments/create` handler `index.ts:207-246` writes only tracking number, carrier and `fulfillment_status`. The `shopify-force-sync` function (`supabase/functions/shopify-force-sync/index.ts:200-254`) only re-signs a REST order and proxies it to W1, so it can recover a tag but not an invoice amount. `scripts/backfill-shopify-operational-data.js` writes tracking, tags (`:349`), statuses, payout and hashes, and **explicitly omits label cost** (Master Reference line 676). The CSV/XLSX sales import path in `sales-module.js` (insert at `:769`, `customCommitFn` `:732`) has **no** label-cost field. `sales-module.js` cell edits (`:1024`, `:1111`) have no editable label-cost column (`lcost` at `:910` is read-only output mapping). `analytics-module.js` `runFinancialBackfill` (`:390-449`) writes only `transaction_fees`, `net_profit` and a guarded `cogs_at_sale`.

### 2.2 Findings that are facts, regardless of root cause

- **F1. Every source is manual.** Shopify's API does not expose label cost to the webhook, and Shopify Flow cannot capture it (`docs/plans/research/shopify-flow-auto-tag.md:2-15`; Master Reference lines 660-661 and 676). The only recorded sources are (a) a tag the owner types and (b) a CSV the owner exports and uploads. If either habit stops, the cost silently becomes `0`. There is no alert, no reminder, and (before PROFIT FORENSICZ) no flag.
- **F2. Etsy cannot be covered by the current importer by design.** The importer reads **Shopify** billing charges (`system-tools-module.js:2436-2449`; UI text `index.html:2972-2973`). Etsy labels are bought on Etsy (unverified: ask the owner, section 4 Q2). So "all 8 Etsy orders at $0" is a **structural gap that predates 2026-06-05**, separate from the temporal regression.
- **F3. The importer drops data silently:**
  - `:2439` `parseFloat(row['Amount'])`: a value like `$9.11`, `9.11 USD` or `(9.11)` becomes `NaN` and the row is skipped with no report.
  - `:2442` `orderTag.startsWith('#')`: rows without `#` are skipped with no report; unmatched CSV orders are only reported when **zero** match (`:2509-2515`).
  - `:2441` category match is a substring test on `shipping`/`label` plus equality with `return`; the real Shopify column header and category names are **unverified** (`row['Charge category'] || row['Charge Category']`). A Shopify rename would yield `matchedCosts.length === 0` and an alert (`:2451-2457`), which is at least loud; a partial rename would be quiet.
  - `:2464-2468` `.in('order_id', orderTagsList)` is a single request with no paging: long URL for hundreds of orders, and the 1,000-row PostgREST cap (D18, `supabase/config.toml:18`) silently truncates `ledgerRows`.
  - `:2480-2498` sibling rows of an order with a cost in the CSV are set to `0` (overwrites any previously recorded value on those rows).
  - `:2550-2563` sequential per-row updates with no transaction and no rollback record; a mid-loop failure leaves a partial import.
  - `:2553` writes only `actual_shipping_cost`; stored `net_profit` stays stale until the separate BACKFILL button runs (`analytics-module.js:373-388`). The client engine recomputes net, so the UI is right, but stored `net_profit` (read by CEO/SIMULATORZ, D13) is not.
- **F4. Engine side is correct and already flags the gap.** `neogleamz-engine.js:331-337` and `:448-452` consume the column; `:554-557` sets `postageBasis` to `Missing`/`Recorded`/`None`; `profit-forensicz-module.js:241,278-306` raises the `nolabel` RED FLAG ("Shipped with no label cost", `:82`). The display never invents postage. Only the **source** distinction (tag vs invoice vs manual) is absent: `Recorded` is one bucket.
- **F5. The webhook has no test coverage.** `tests/fulfillment-engine.test.js:4-47` tests an in-test mock; no test imports `index.ts` (already R14 in the parent plan). The tag regex and merge rule are unguarded.
- **F6. The 2026-06-05 date is not explained by any repo change I could find.** The only repo entry on that date is release 1.4.0 "Label Inventory & Template Sync" (`CHANGELOG.md:130-133`), which concerns sticker stock (`BARCODE_LABEL:::`), not postage. The migrations (`20260630042151`, `20260724*`, `20261223071428`) post-date it and touch indexes/line ids. This **weakly suggests a process or Shopify-side change, not a code regression**, but only live data can confirm it (section 3).

### 2.3 Ranked root-cause hypotheses for Q-D (each with the discriminating read-only check)

| Rank | Hypothesis | Evidence for | Evidence against / unknown | Discriminating check (section 3) |
|---|---|---|---|---|
| **H1 (most likely)** | **The manual habit stopped.** No more `Label:` tags and no more Billing CSV uploads after about 2026-06-05. | F1 (both sources manual); F6 (no code change on that date); a clean date cut-off across **all** orders is typical of a human routine; the date matches no deploy. | Cannot be proven from code. | L2: orders after the cut-off whose `tags` contain no `label:`/`cost:` token. L1: coverage by week. |
| **H2** | **The `orders/updated` webhook subscription lapsed**, so a `Label:` tag added **after** order creation never reaches the ledger. Shopify deletes a subscription after repeated delivery failures. A tag is normally added after the label is bought, i.e. after `orders/create`. | Master Reference line 655-658 says the three subscriptions are configured by hand; W1 depends on `orders/updated` for any tag added later; orders still ingest through `orders/create`, which hides the loss. | `orders/create` also carries tags if the tag is added at checkout (unlikely for label cost). | L3: `shopify_webhook_logs` per topic per day since 2026-05-25; expect `orders/updated` to drop to zero if H2. L4: stored payload tags of recent orders contain `Label:` but ledger cost is `0`. |
| **H3** | **The deployed edge function differs from the repo** (older version without the tag parser, or a deploy that failed). | Deploy is manual (`npx supabase functions deploy ... --no-verify-jwt`, parent plan section 15); the parser was added late (`CHANGELOG.md:563`). | Pre-June orders did record costs, so an old version would have to be a **rollback** after June. | Supabase dashboard: Edge Functions, `shopify-webhook`, last deployed time and version vs `git log` of `index.ts`. L4 as above. |
| **H4** | **Tag syntax drift.** The owner types `Cost: 4.55`, `Postage: ...` or `Label 4.55` (no colon). The shipped regex accepts only `Label:`. | `index.ts:392` vs the earlier plan accepting `Cost:` (`docs/plans/feat/shopify-tag-parser.md:36`). | Would only explain it if the owner changed wording around 06-05. | L4: look at actual `tags` strings on recent zero-cost orders. |
| **H5** | **Importer silently dropped rows** (currency-formatted amounts, `#` missing, renamed Shopify columns, 1,000-row cap). | F3 bullets. | The importer is manual; if it was not run, this is moot. If run after 06-05 and still `0`, this becomes primary. | Ask the owner (Q1) whether a CSV was uploaded after 06-05; L1 shows whether any post-06-05 order has a cost. |
| **H6** | **Webhook failures** (HTTP 5xx/`failed` logs) are leaving rows stale. | `index.ts:707,720,754` mark logs `failed`; the new unique index (`20261223071428`) adds a 23505 retry path. | Orders are being ingested (D15 counts them). | L3 `status = 'failed'` counts. |

**Recommendation on Q-D:** treat **H1** as the working answer, **verify H2 and H3 first** (they are one-minute dashboard/SQL checks and, if true, are the cheapest fix: re-register the webhook or redeploy), and only then spend engineering on H5. Whatever the answer, F1 and F2 mean the **process is fragile**, so the fix in section 5 makes the gap visible and the source auditable even if the habit lapses again.

---

## 3. Phase 0: read-only root-cause investigation (no writes of any kind)

Every item is SELECT-only or a dashboard view. **None of these has been run.** Run in the Supabase SQL Editor with a read-only session, or ask the owner to run them and paste results. Never `db push`, never any INSERT/UPDATE/DELETE.

**Code-side steps (already done by this plan, repeat before implementing):**
- C1. Re-grep `actual_shipping_cost|actualShipCost|Label:` across `assets/js`, `scripts`, `supabase/functions`, `index.html` and confirm the four writers in section 2.1 are still the only ones.
- C2. Run `node scripts/xss-audit.js` baseline on `system-tools-module.js`, `profit-forensicz-module.js`, `neogleamz-engine.js` so later diffs are attributable.

**Live read-only checks (need DB or dashboard access):**
- **L1. Coverage by week and channel.** Group orders (not rows) by week of `sale_date::text` (column type is unverified; cast defensively) and `"Source"`: count, count with `MAX(actual_shipping_cost) > 0`, sum of cost. Confirms 40/71, the exact last order with a cost, and that Etsy is 0 for all time.
- **L2. Tag habit vs cost.** Per `order_id`: `MIN(sale_date)`, `bool_or(tags ~* 'label\s*:|cost\s*:')`, `MAX(actual_shipping_cost)`. Interpretation: tag present and cost `0` means a parser/deploy/webhook fault (H2/H3/H6); tag absent and cost `0` means the habit stopped (H1) or a different wording (H4).
- **L3. Webhook health.** `shopify_webhook_logs`: `date_trunc('day', created_at)`, `topic`, `status`, `count(*)` since 2026-05-25. Look for `orders/updated` falling to zero (H2), any `failed` (H6), and whether `fulfillments/create` keeps arriving.
- **L4. Raw tags.** For the last 20 post-cut-off orders, `payload->>'name'`, `payload->>'tags'` from `shopify_webhook_logs` joined to the ledger cost. The stored payload is the authoritative record of what Shopify sent.
- **L5. RLS/policies.** `select policyname, roles, cmd, qual, with_check from pg_policies where tablename = 'sales_ledger'`; `relrowsecurity`. Confirms the policy cited at `supabase/migrations/00000000000000_schema.sql:3468` and the anon hardening (`20260617120000_harden_anon_rls.sql`) are what is live.
- **L6. Column absence.** `information_schema.columns` for `sales_ledger.postage_source` (must not exist yet; the remote migration history is empty, so repo files do not prove the live schema).
- **L7. Deployed function.** Dashboard: last deploy time/version of `shopify-webhook` vs the last git commit touching `supabase/functions/shopify-webhook/index.ts`.
- **L8. Invoice reality check.** Owner opens Shopify Admin, Settings, Billing, Charges and confirms (a) whether post-06-05 label charges exist and what the **exact column headers and category names** are (for the importer), (b) which carrier/tool bought each label.

**Phase 0 exit criteria:** a written one-paragraph answer to Q-D (which of H1-H6, with the L-check output pasted into the batch notes), the exact Billing CSV headers (L8), and the list of orders needing backfill by channel (L1). The fix below is then confirmed or trimmed accordingly (for example H2 alone is fixed by re-registering the webhook and needs no code).

---

## 4. Owner decisions needed (with defaults; defaults are reversible assumptions, not decisions)

| # | Question | Default if unanswered | Effect |
|---|---|---|---|
| **Q1 (= Q-D)** | What changed around 2026-06-05? Did you stop typing `Label:` tags? Stop uploading the Billing CSV? Change how labels are bought (new tool, Etsy labels, Shopify plan change)? Was any Shopify webhook removed or edited? | Assume H1 (habit stopped), verify H2/H3 in Phase 0. | Drives which fix is needed. |
| Q2 | Where are labels bought for each channel? (Shopify Shipping for web; Etsy labels for Etsy; any Pirate Ship/ShipStation/USPS direct; eBay labels?) | Web = Shopify Shipping, Etsy = Etsy labels, eBay = eBay labels. | Decides whether a Shopify-only importer can ever cover the gap; Etsy/eBay need their own statement import. |
| Q3 | Which postage figure is authoritative when two exist? | `billing_csv` (actual invoice) wins over `label_tag` (typed by hand) wins over `manual` is never auto-overwritten. A tag never overwrites a `billing_csv` value. | Webhook merge rule (W2) and importer behaviour. |
| Q4 | Add the `sales_ledger.postage_source` column (schema change, Reference update)? | **Yes.** It is already on the roadmap (parent plan section 14 "Future"). | Without it, W2 cannot be made safe and the X-Ray cannot show a basis. |
| Q5 | For orders whose label cost can never be recovered, leave `0` and flagged, or record an estimate (for example the $9.11 average) tagged `estimated`? | **Leave `0` and flagged** (ADR DR-14, CLAUDE.md backend-first). No estimate in the ledger. | Net stays overstated for those orders until a real figure exists. An `estimated` value is possible later but is a separate decision (not in this plan). |
| Q6 | How do legitimate no-label orders (local pickup, hand delivery, `manual` source, digital) get excluded from the RED FLAG? | Explicit value `postage_source = 'not_required'` set by the owner per order (no inference from shipping method or source). | Removes false positives with data, not heuristics. |
| Q7 | Tag syntax going forward. | Accept `Label:` and `Cost:`; **sum all matches** on one order (re-labels, return labels); keep `Type:` unchanged. | Webhook regex change (code only until deployed). |
| Q8 | Who supplies backfill documents? | Owner exports Shopify Billing CSV(s) covering 2026-06-05 to today, and Etsy (and eBay if applicable) statement CSVs. Implementer never touches the live DB; the owner runs the importer in **Sandbox/dry-run first**, then production. | Backfill scope and timing. |
| Q9 | Webhook deploy and live migration approvals are separate, explicit steps? | **Yes.** Same as parent plan Q-R. | Sequencing in section 6. |
| Q10 | Pursue a Shopify Admin API label-cost spike (for example Shopify Payments balance transactions of a shipping-label type, which needs an extra scope and a new function)? | **No for now.** Spike only if, after the fix, the monthly CSV remains the bottleneck. (Unverified whether the API exposes this; the earlier research concluded not.) | Avoids a speculative build. |
| Q11 | Credits/refunds of a label (negative amounts, "return" category) | Keep current behaviour (`return` category counted as cost); **reject and report** any non-positive amount for manual review instead of storing it. | Importer validation. |
| Q12 | Is production sign-up still disabled (parent Q-E)? Any authenticated account can write cost. | Treat as **unconfirmed**; reconfirm before merge. | Security acceptance. |

---

## 5. Fix options, comparison and recommendation

| Option | What it is | Pros | Cons | Verdict |
|---|---|---|---|---|
| **A. Harden Billing CSV ingestion** (existing importer, W4) | Fix silent drops (F3), add an import report (matched / unmatched / rejected / total $), pagination, rollback CSV, `postage_source='billing_csv'`. | Works today for Shopify orders; actual invoice amounts; reuses the sandbox review flow; no new surface; no Shopify scope. | Still manual; does not cover Etsy/eBay by itself; only as good as the owner's cadence. | **Recommended (core).** |
| **B1. Tag habit, made robust** (W1) | Accept `Label:`/`Cost:`, sum all, stamp `postage_source='label_tag'`, never overwrite `billing_csv`. | Zero new infrastructure; per-order immediacy. | Still manual; typo-prone; lower authority than an invoice. | **Recommended (secondary).** |
| **B2. Shopify Flow auto-tag** | Auto-write the tag. | Would remove the human. | Researched and impossible (no label trigger/data). | Rejected. |
| **B3. Admin API label cost** (Shopify Payments balance transactions or similar) | Automatic pull. | Would remove the human for Shopify labels. | Unverified it exists for label purchases; needs a new scope and function and a secret; sizeable. | Spike only (Q10), not in this batch. |
| **B4. Third-party label tool webhook** | If a tool such as Pirate Ship/ShipStation is used. | Exact cost per label at purchase time. | Only if Q2 says such a tool is used. | Conditional (Q2). |
| **C. Backfill** | Apply invoices to the 40 orders. | Removes the $364 overstatement for real. | Needs the owner's documents; Etsy/eBay need a statement importer (new code). | **Required, in two parts** (Shopify via A; Etsy/eBay as a follow-up unless Q2 shows it is small). |
| **D. `postage_source` column** | Basis per row: `label_tag`, `billing_csv`, `manual`, `etsy_statement`, `not_required`; `NULL` = unknown/legacy. | Auditable; makes W2 safe; feeds the X-Ray and flags; no frontend guessing. | Schema change (Reference update, ordered rollout). | **Recommended.** |

**Recommended package:** **A + B1 + D + C(Shopify)**, plus visibility improvements to the existing RED FLAG, with Etsy/eBay statement import and the API spike as explicit follow-ups. If Phase 0 shows H2 or H3 only, ship the webhook/subscription repair first and shrink the rest.

---

## 6. Scope

**In:**
- Importer hardening (`system-tools-module.js`): strict amount parsing, import report, unmatched/rejected lists, paged lookup, rollback CSV, `postage_source` stamp, post-commit refresh.
- Webhook (`index.ts`): `Label:`/`Cost:` sum-all parsing, `postage_source` stamping, merge precedence so a tag never overwrites `billing_csv`/`manual`, ghost-row clears the source. **Code only; no deploy without approval.**
- Schema: new nullable column `sales_ledger.postage_source` with a CHECK; migration file in repo; applied by the owner via the SQL Editor.
- Engine/PF: surface `postage_source` as the postage basis (X-Ray badge text), and let `not_required` suppress the `nolabel` flag.
- Master Reference `## Database Schemas` + tag-parsing text + Label Cost Limitation text corrected, in the same task.
- Tests for tag parsing, merge precedence, CSV parsing/report, and journal basis.
- Backfill procedure (owner-run) and verification queries.

**Out:** postage estimates/averages in any layer; Net arithmetic changes; fee source (B5); Etsy/eBay statement importers (follow-up unless Q2 makes them trivial); Shopify Admin API spike (Q10); the `sales_orders` header table (B9); any new modal or button (importer UI is unchanged; if a new control is added, the Mermaid blueprint must be updated in the same task, see section 8.3).

**Files Touched may grow after Phase 0** (for example an Etsy statement importer, a `scripts/` rollback helper, a webhook-subscription runbook doc, or only a dashboard fix with no code). The list at the end is the current best estimate.

---

## 7. Ordered steps per file

Order of execution matters because of the column dependency (see 7.0). Micro-commit per step with semantic prefixes. Branch `feat/label-cost-source` from current `main`; run `git merge main` before starting (ledger/Reference are being edited in parallel).

### 7.0 Rollout order (critical)

1. Phase 0 read-only investigation and owner answers (section 3, 4).
2. Branch, then code steps 7.1 to 7.6 (nothing deployed; tests green).
3. **Owner applies the migration in the Supabase SQL Editor** (7.1), verifies the column exists (L6 repeated). The client and the webhook **must not** be released before this: an unknown column in the webhook's `insert`/`update` payload makes **every** order write fail with a 5xx (the same `{...row}` spread at `index.ts:606,635`), and the importer's `update` would error.
4. Merge client (`/ship-it`).
5. **Separate approval:** deploy webhook (`npx supabase functions deploy shopify-webhook --no-verify-jwt`; never `db push`).
6. Owner runs backfill (7.7) with sandbox first.
7. Owner reviews hub and X-Ray numbers; Reference sync at `/wind-down` (Q-P in the parent plan).

### 7.1 `supabase/migrations/<timestamp>_add_sales_ledger_postage_source.sql` (new; **NOT APPLIED**)

Choose a timestamp later than `20261223071428` at implementation time. The remote migration history is empty, so this file is applied **only** by pasting into the SQL Editor; never `supabase db push` / `db reset` against the remote.

```sql
-- NOT APPLIED. Proposed only. Apply manually in the Supabase SQL Editor after owner approval.
-- Migration: record the provenance of sales_ledger.actual_shipping_cost.
-- NULL means unknown/legacy (cost may be present but its origin was never recorded).

BEGIN;

ALTER TABLE public.sales_ledger
  ADD COLUMN IF NOT EXISTS postage_source text;

-- Explicit allowed values; NULL permitted (legacy rows, rows with no label yet).
ALTER TABLE public.sales_ledger
  DROP CONSTRAINT IF EXISTS sales_ledger_postage_source_check;
ALTER TABLE public.sales_ledger
  ADD CONSTRAINT sales_ledger_postage_source_check
  CHECK (postage_source IS NULL OR postage_source IN
    ('label_tag', 'billing_csv', 'manual', 'etsy_statement', 'not_required'));

COMMENT ON COLUMN public.sales_ledger.postage_source IS
  'Origin of actual_shipping_cost: label_tag (Shopify order tag), billing_csv (Shopify Billing CSV import), manual (hand entry), etsy_statement, not_required (no label legitimately needed). NULL = unknown/legacy.';

COMMIT;

-- No new policy, grant or index: the column inherits the existing table policy
-- "authenticated_full_access" (supabase/migrations/00000000000000_schema.sql:3468).
-- No DEFAULT and no table rewrite: safe on a live table.
```

Optional, **separate, preview-first** data statement (NOT APPLIED; run the SELECT form first and review). It maps legacy rows deterministically (a recorded tag whose number equals the stored cost), not by guessing:

```sql
-- PREVIEW (read-only): rows whose stored cost exactly equals a Label tag amount.
-- SELECT id, order_id, actual_shipping_cost, tags
-- FROM public.sales_ledger
-- WHERE postage_source IS NULL AND actual_shipping_cost > 0
--   AND tags ~* 'label\s*:\s*\$?' || trim(trailing '.' from trim(trailing '0' from actual_shipping_cost::text));
-- APPLY form only after owner review of the preview. Rows not matched stay NULL (unknown).
```

(The implementer must validate the exact pattern against the preview output; rows that do not match stay `NULL`. Do not assign `billing_csv` retroactively without the original CSV.)

Rollback for this file: `ALTER TABLE public.sales_ledger DROP CONSTRAINT IF EXISTS sales_ledger_postage_source_check; ALTER TABLE public.sales_ledger DROP COLUMN IF EXISTS postage_source;` **only after** the webhook and client that write it are reverted/redeployed.

### 7.2 `supabase/functions/shopify-webhook/index.ts` (code only; **no deploy without approval**)

1. Replace the single-match tag parse (`:390-395`) with a named constant regex and `matchAll`, summing every `Label:`/`Cost:` amount (Q7). Parse in integer cents and sum, then divide, to avoid float drift. Reject non-finite and non-positive; cap at a sane maximum (for example $500) and `console.warn` when capped/ignored (never silently).
2. Add `tagPostageSource = tagShippingCost > 0 ? 'label_tag' : null` next to `extData` (`:405`).
3. In `ledgerRows.push` (`:538-585`): include `postage_source` only on the first active row and only when the tag cost is > 0; omit the key otherwise (do not write explicit `null`, so inserts leave it unset).
4. In the update branch (`:614-633`): implement precedence from Q3.
   - existing `postage_source` in (`billing_csv`, `manual`, `etsy_statement`) and existing cost > 0: **keep the DB cost and source**, ignore the tag, `delete updatePayload.postage_source`.
   - otherwise if the tag cost > 0: adopt tag cost and set `postage_source = 'label_tag'`.
   - otherwise keep existing cost and existing source (`delete updatePayload.postage_source`).
   Recompute `net_profit` from the **chosen** cost (`:625-627` already uses `dbShippingCost`).
5. Ghost-row cancel (`:683-693`): also set `postage_source: null`.
6. No change to `fulfillments/create`. Do not add any call that could write `0` over an existing cost.
7. Keep the monotonic/idempotency behaviour and the 23505 retry loop intact. Do not touch the fee, tax or refund logic (those belong to other batches).
8. Add a short header comment documenting precedence; no secrets; no new env vars.

### 7.3 `assets/js/system-tools-module.js` (importer, `:2405-2603`)

1. **Strict amount parser** (pure function, unit-testable): accept `9.11`, `$9.11`, `9.11 USD`, `1,234.56`; reject empty/NaN/zero/negative per Q11; return a reason string for rejects. Replace `parseFloat(row['Amount'])` (`:2439`).
2. **Header detection** with a clear error naming the headers actually found when the expected ones are missing (L8 supplies the real names; keep both existing spellings). Never fall through to "no rows" without saying why.
3. **Reporting (4-state):** collect `{matched, rejected[], skippedNoOrder[], unmatchedInLedger[], totalCents}`. Print the summary through `billingTrace` (it uses `innerText`, so untrusted CSV text is safe). Report orders present in the CSV but absent from the ledger (today silently dropped except when zero match).
4. **Paged lookup** of ledger rows: chunk `orderTagsList` (for example 100 ids per request) and loop until a page returns fewer than the page size; remove reliance on the 1,000-row cap and URL length (`:2464-2468`).
5. **Safer distribution:** keep the "pool extra labels into the first row" semantics, but (a) do **not** overwrite a row whose existing `postage_source` is `manual` or `not_required` without it being listed in the pre-commit review, and (b) add `postage_source: 'billing_csv'` to each update object.
6. **Commit** (`customCommitFn`, `:2546-2569`): write `{ actual_shipping_cost, postage_source: 'billing_csv' }`. Before the first write, generate a **rollback CSV** (id, order_id, old cost, old source) via a Blob download so a bad import can be reversed. Escape leading `= + - @` in any text cell. Stop on first error (current behaviour) and report exactly how many rows were written so the owner can resume; the operation is idempotent because the importer **sets** values.
7. **Mutex:** the commit is already locked by `window.commitSandboxImport` (`:1143-1156` disables `btnSandboxSync`); the file-input handler must also ignore a second change event while an import is in flight (module-level in-flight flag, reset in `finally`). If a new standalone button is ever added, wrap it with `window.executeWithButtonAction('btnId','LOADING...','✅ SAVED', async () => {...})` (defined at `index.html:5058`).
8. **Zero-refresh:** after a successful commit call `window.loadData(true)` (already at `:2568`). Verify (do not assume) that it re-runs `renderSalesTable` and therefore the `neogleamz:processed-sales` fan-out that rebuilds the PROFIT FORENSICZ journal and `syncStatzStats`. If it does not, explicitly invoke the render functions the Sales module uses for those views.
9. **Dry-run parity:** `isTestMode` (`ceoBillingCsvUploadTest`) must exercise the same parse/report path and write nothing (`:2520-2534`).

### 7.4 `assets/js/neogleamz-engine.js` (additive; no arithmetic change)

1. At `:554-557` keep `postageBasis` values as they are for all existing consumers, and add `engineParts.postageSource` (string or `null`) copied from `r.postage_source`. Do **not** change `postageInNet`.
2. When `postage_source === 'not_required'` and cost is `0`, set `postageBasis = 'None'` so the order is not flagged `Missing` (Q6). Cost > 0 always wins as `Recorded`.
3. Bump `engineParts.v` only if the contract in the parent plan requires it (check section 4.1 of `docs/plans/feat-statz-profit-forensicz-1.md`).

### 7.5 `assets/js/profit-forensicz-module.js` (display only)

1. In the ORDER X-RAY postage line, show the source text beside the basis badge (`Label tag`, `Billing CSV`, `Manual`, `Etsy statement`, `Not required`, `Source not recorded`). Build with DOM methods and `textContent` (this module's existing convention); no `innerHTML`.
2. Keep the `nolabel` flag logic (`:278`); it now respects `not_required` via the engine basis.
3. Four states for the affected component: Loading (existing journal build), Error (existing in-dialog status region), Empty (no flagged orders, existing "Every shipped order has a label cost", `:823`), Success.

### 7.6 `types/types.ts`

Add `postage_source: string | null` to `sales_ledger` `Row` and optional to `Insert`/`Update` (the three blocks near `:1426`, `:1479`, `:1532`). Type-only.

### 7.7 Backfill procedure (owner-run; the implementer never writes to the DB)

1. Owner downloads Shopify Billing charges CSV(s) for 2026-06-05 to today. Optional: Etsy statements.
2. CEO dashboard, **SHOPIFY BILLING CSV** panel: first **INGEST TEST FILE** (sandbox) and review the report (matched, rejected, unmatched).
3. Then **IMPORT BILLING CSV**, review the Sandbox modal, commit. The rollback CSV downloads automatically.
4. Click **BACKFILL** (`click_backfillFinancials_billing`) to refresh stored `net_profit` (its COGS guard already protects snapshots, `analytics-module.js:423-428`).
5. Verify with the section 9 queries. Orders still at `0` remain flagged (correct); decide per order whether the source is `not_required` (Q6) or still missing.

### 7.8 Documentation (same task; `## Database Schemas` rule)

`tools/SK8Lytz_App_Master_Reference.md` (**currently has uncommitted owner edits: edit after the owner has committed or stashed them, preserve their changes, and do not include this file in micro-commits, per the CLAUDE.md ledger exemption**):
- `## 🗄️ 3. Database Schemas (Supabase)` (line 512, `sales_ledger` bullet at 517): document `postage_source`, its allowed values and `NULL` meaning.
- Shopify Tag Parsing Logic (line 660-661): `Label:`/`Cost:`, sum of all matches, precedence rule.
- Financial Idempotency (line 669): correct the statement (a tag never overwrites a `billing_csv`/`manual` value; zero never overwrites).
- The Label Cost Limitation (line 676): record the Phase 0 conclusion and the supported sources.
- Mermaid blueprint: **no change** unless a UI element is created, moved or deleted. Existing node is at line 178 (`SalezImportBilling`). If the implementation adds a control, update the blueprint in the same task.
- Also add a Reference note on postage precedence and on the Etsy gap (F2).

---

## 8. Cross-cutting requirements

### 8.1 Security

- **XSS:** only `element.innerHTML = window.safeHTML(html)` / `insertAdjacentHTML('pos', window.safeHTML(html))` for dynamic strings; **never** `window.safeHTML ? window.safeHTML(x) : x`; no dynamic interpolation into `innerHTML`/`outerHTML`; no `document.write` with DB or CSV strings; no inline `onclick`/`onchange` (use `data-click`/`data-change` tokens). The importer's output goes through `billingTrace` (`innerText`, `system-tools-module.js:2399`), which is safe for untrusted CSV text, filenames and order ids. Do **not** change it to `innerHTML`. All new PROFIT FORENSICZ text uses `textContent`. Run `node scripts/xss-audit.js` before and after and **hand-review every new sink** (the scanner only matches `${` on the sink's own line).
- **Print window / DOMPurify:** this task adds **no** print path. If the source text is later included in the P&L print, it must go through the existing `DOMPurify.sanitize(html)` pattern with a static head (parent plan section 8.5).
- **CSV hygiene:** treat the uploaded file as untrusted: strict numeric validation, bounded amount, order-id shape check `^#\d+`, rollback CSV neutralizes leading `= + - @` in text cells, never export `*_hash` columns.
- **RLS/privileges:** the new column inherits `authenticated_full_access USING (true) WITH CHECK (true)` on `sales_ledger` (`schema.sql:3468`). No new policy, no grant, no anon exposure (verify L5 that anon access remains removed). The webhook writes with the service role and bypasses RLS by design; its writes are limited to allowed `postage_source` values (and the CHECK enforces it). Residual risk, unchanged and out of scope: any authenticated user can edit cost (parent Q-E; Q12).
- **Secrets:** no new secrets, no `.env` access, no hardcoded credentials. `SHOPIFY_WEBHOOK_SECRET` handling stays as is.
- **Auth on importer:** runs under the logged-in user's Supabase session only.

### 8.2 Vanilla JS and platform constraints

No `var`; no framework/jQuery/TypeScript in the client (the Deno edge function is already TypeScript and stays so); native DOM only; no new libraries (the importer reuses the CDN SheetJS already loaded, `index.html:16`). No Bluetooth involvement. No absolute-position structural hacks or negative margins in any UI change. Any visible change is mobile-first and keeps 48px tap zones.

### 8.3 4-state UX (every data component touched)

| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Billing importer | `setSysProgress` + `billingTrace` stages | Red `billingTrace` line, toast, no partial silent success; fallback is sandbox review + rollback CSV | "No shipping charges with valid order tags", plus the reason counts (rejected, no order tag) | Summary: matched N, rejected N, not in ledger N, total $, rows written |
| X-Ray postage line | existing journal build | existing in-dialog status region | "Source not recorded" when `postage_source` is `NULL` | Source badge text |
| RED FLAG `nolabel` | existing | existing | "Every shipped order has a label cost" (`profit-forensicz-module.js:823`) | Flag count |

### 8.4 UI mutex and zero-refresh

- **Mutex:** the live commit button is `btnSandboxSync`, locked inside `window.commitSandboxImport` (`system-tools-module.js:1147-1156`). Add an in-flight guard for the file input (7.3 item 7). Any **new** DB-mutation button must use `window.executeWithButtonAction('btnId','LOADING...','✅ SAVED', async () => {...})`.
- **Zero-refresh after the mutation:** `window.loadData(true)` then the render chain that `renderSalesTable()` triggers (`neogleamz:processed-sales` consumers: PROFIT FORENSICZ journal, `syncStatzStats`, STATZ pane). Confirm by test and manual check that ORDERZ, ACTUAL NET, SANDBOX NET, STATZ hub and the open PF dialog all update without a page reload.

### 8.5 Schema and Master Reference

One schema change (`postage_source`, section 7.1). Reference `## Database Schemas` update is **mandatory in the same task** (CLAUDE.md "Corporate brain sync"). Migration is applied via the SQL Editor only (remote history is empty; never `db push`). Not applied by this plan.

---

## 9. Tests and acceptance

### 9.1 Automated (`npm test`, `npx eslint .`, `node scripts/xss-audit.js`)

- **Webhook tag parse** (test reads the regex constant out of `supabase/functions/shopify-webhook/index.ts` and evaluates it against fixtures, so the test guards the real source; Jest cannot import the Deno file directly): `Label: 4.55`, `label:$5.00`, `Label: 4.5`, `Cost: 6`, two tags summing, garbage (`Label: abc`), huge value capped, `Label: 0`, tags with `Type: Warranty` alongside.
- **Merge precedence** (pure function mirrored by a source-reading guard): tag vs existing `billing_csv` keeps DB; tag vs `NULL` adopts; no tag keeps DB cost and source; ghost row clears both.
- **Amount parser and importer report** (new `tests/billing-import.test.js`, loaded like `tests/ledger-paging.test.js`): `$9.11`, `9.11 USD`, `1,234.56`, `(9.11)` rejected, empty, `0`, negative; header-missing error text; chunking of `.in()` lookups across a mocked 1,000-row cap; same CSV twice yields the same writes (idempotent); order `#1055-F1` base-tag handling; sandbox mode writes nothing.
- **Engine/journal** (extend `tests/profit-journal.test.js`): `postage_source` carried into `engineParts.postageSource`; `not_required` with cost 0 does not raise `nolabel`; cost > 0 with `NULL` source still `Recorded`; existing Net values unchanged (regression, exact cents).
- Existing suites stay green (`forensic-engine`, `profit-journal`, `sales-engine`, `ledger-paging`, `ui-button-states`).

### 9.2 Manual acceptance (CLAUDE.md format guide to be produced by `test-guide-generator`)

Surfaces: **STOCKPILEZ/REVENUEZ hub names to confirm with the owner**; the importer lives in the CEO dashboard "SHOPIFY BILLING CSV" panel (`index.html:2969-2999`); impact is visible in **REVENUEZ, ORDERZ** (net per order), **STATZ** hub card and the **PROFIT FORENSICZ** dialog (RED FLAGZ "Shipped with no label cost", ORDER X-RAY postage line).
- Sandbox import of a real CSV: report counts correct; nothing written; rollback CSV not produced in sandbox.
- Production import: rows written, rollback CSV downloaded, views refresh with no reload; `nolabel` flag count drops by the matched orders; Net decreases by the imported total.
- Importer error cases: wrong file, missing headers (named error), amounts with `$`, order not in ledger (reported), second import of the same file (no change).
- Tag path (after deploy approval): add `Label: 4.55` to a test order in Shopify, confirm the cost and `label_tag` appear after `orders/updated`; add a second tag, confirm the sum; confirm a `billing_csv` row is not overwritten by a later tag edit.
- Regression: ORDERZ totals row, ACTUAL NET, SANDBOX NET, STATZ hub values unchanged for orders that already had cost; unaffected writers (tracking number/carrier via `fulfillments/create`) still work.
- DB check (owner): `sales_ledger` rows for a sample of imported orders show the cost and `postage_source`; `postage_source` values are all within the allowed set.

### 9.3 Success criteria (acceptance)

1. Q-D is answered in writing with the L-check evidence attached to the batch notes.
2. A single documented, repeatable process records label cost for Shopify orders, and its source is stored.
3. After backfill, the orders with an obtainable invoice amount show cost and a non-null source; the remaining zero-cost orders are explicitly either flagged or marked `not_required`. The post-backfill count of flagged orders and the new Net are reported next to the ADR's projection (Net about $364 lower than today's overstated figure, **as an estimate, not a promise**).
4. No tag or webhook update can overwrite a `billing_csv`/`manual` cost.
5. `npm test`, `npx eslint .` clean; `node scripts/xss-audit.js` clean with every new sink hand-reviewed.
6. Master Reference updated (Database Schemas and the three text corrections) in the same task.

---

## 10. Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | Webhook or client deployed before the column exists, so every order write fails (5xx) | Strict rollout order (7.0); the webhook step is a separate approval after the owner confirms L6 |
| K2 | Billing CSV header names differ from what the importer expects (unverified) | L8 captures the real headers; importer names the headers found when they do not match |
| K3 | Importer overwrites a good value | Rollback CSV, sandbox first, precedence rules, `manual`/`not_required` protection |
| K4 | Cap of 1,000 rows or long URL truncates the lookup | Chunked, looped lookup (7.3 item 4) |
| K5 | Owner's habit lapses again | RED FLAG remains; source badge makes staleness visible; optional follow-up: surface "last label cost recorded on" in the flag subtext (not in scope unless owner asks) |
| K6 | H2 (webhook subscription lapsed) means other tag changes (`Type:`) have been lost too | Phase 0 L3; re-register the subscription and replay affected orders through `shopify-force-sync` after approval |
| K7 | Reference has uncommitted owner edits | Edit after the owner commits/stashes; preserve their text |
| K8 | Etsy/eBay stay at $0 until a statement importer exists | Explicit follow-up; Q5/Q6 define how they appear in the meantime |
| K9 | Dates and counts in this plan come from the ADR, not from a live read | Section 3 L1 re-measures before anything is changed |

---

## 11. Rollback

- **Client and edge code:** revert the merge commit; redeploy the previous webhook version from git (`npx supabase functions deploy shopify-webhook --no-verify-jwt`, with approval).
- **Data:** the rollback CSV (old cost and old source per row) written before each production import; restore via a reviewed `UPDATE`. The importer writes one column pair, so rollback is exact.
- **Schema:** only after the webhook and client that write `postage_source` are reverted, run the drop statements in 7.1. The column is nullable with no default, so leaving it in place is harmless if rollback of code alone is enough.
- **Docs:** revert the Reference edits with the code.

---

## Commit grouping (micro-commits, semantic)

`test(postage)` fixtures first; `feat(webhook)` tag parse and precedence (code only); `feat(billing)` importer hardening; `feat(engine)` postage source passthrough; `feat(forensicz)` X-Ray source text; `chore(types)` types; `docs` migration file and Reference at `/wind-down` per the ledger exemption. No scratch or diagnostic files in the repo root; verification scripts go in `scratch/`.

## Files Touched

(Current estimate; may grow after the Phase 0 investigation, for example an Etsy/eBay statement importer, a runbook doc for re-registering webhooks, or a shrink to dashboard-only fixes if H2/H3 is confirmed.)

- supabase/migrations/<timestamp>_add_sales_ledger_postage_source.sql
- supabase/functions/shopify-webhook/index.ts
- assets/js/system-tools-module.js
- assets/js/neogleamz-engine.js
- assets/js/profit-forensicz-module.js
- types/types.ts
- tests/billing-import.test.js
- tests/profit-journal.test.js
- tools/SK8Lytz_App_Master_Reference.md
