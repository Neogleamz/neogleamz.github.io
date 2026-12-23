# Execution Plan: feat/label-cost-source (rev 1, independent re-verification of the intake plan)

- **Branch:** `feat/label-cost-source` | **Priority:** P1 | **Target:** `main`
- **Supersedes for execution:** [feat-label-cost-source.md](feat-label-cost-source.md) (intake plan, left untouched). Read that for the hypothesis table and the long-form rationale; this file is the corrected, phased, gated execution plan.
- **Status:** PLANNED. **HALT for owner approval before any code.** This plan was written read-only (Read/Grep/Glob only). No database, Shopify, dashboard, or deployed function was queried. Every production-data figure (40 of 71 orders, about $364, 8 Etsy orders, "since 2026-06-05") is quoted from the ADR and is **UNVERIFIED** until the Phase 0 live checks run.
- **Discovery Mode:** declared for (a) the exact Shopify Billing CSV headers and category names, (b) any Etsy/eBay statement format, (c) any Shopify Admin API route to label cost. None of these are in the Master Reference. Statements about them are deduction.
- **Owner-action rule for this whole batch:** code changes in this batch **never** apply a migration, deploy an edge function, or write to the live database. Those are owner-run, behind the HARD GATES in section 3.

---

## 1. Independent verification of the intake plan (what is still true, stale, or wrong)

Re-read against the working tree on 2026-12-23 (git status was clean at session start).

### 1.1 Confirmed (no change needed)
- Four writers of `sales_ledger.actual_shipping_cost`, and only four: webhook tag parser, webhook update-merge, webhook ghost-row cancel, Billing CSV importer. Webhook line refs are current: tag regex `supabase/functions/shopify-webhook/index.ts:392`; `extData` `:405`; first-active-row assignment `:473`; insert value `:580`; merge `:617-619`; ghost cancel `:681-695`. Importer is `assets/js/system-tools-module.js:2405-2603`.
- Engine consumption: `assets/js/neogleamz-engine.js:451` (harvest), `:569` (per-row), `:674-677` (`postageBasis` Missing/Recorded/None), `:679-695` (`engineParts`, `v: 1`). PF: `assets/js/profit-forensicz-module.js:241,278-287` (`nolabel` flag), `:304-306` (LABEL_POSTAGE journal entries, basis hard-coded `'Recorded'`).
- `window.loadData(true)` does reach `renderSalesTable()` (`index.html:5340`), which dispatches `neogleamz:processed-sales` (`sales-module.js:898`), repainting STATZ/ORDERZ hub cards (`neogleamz-engine.js:1588-1595`) and the open PF dialog (`profit-forensicz-module.js:1697`). Zero-refresh after an import is therefore already wired. Re-verify that `:5340` is not inside a `!silentUpdate` branch before relying on it.
- The importer's `billingTrace` uses `innerText` (`system-tools-module.js:2399`): safe for untrusted CSV text.
- New migration/no-UI facts: remote migration history is empty (apply via SQL Editor only); RLS on `sales_ledger` is the single `authenticated_full_access` policy (`schema.sql:3468`), so a new column needs no policy.

### 1.2 Stale in the intake plan
1. Master Reference line numbers moved: `## Database Schemas` header is now line 516 (not 512); the `sales_ledger` bullet is line 521 (not 517); Tag Parsing text is 664-665 (not 660-661); Financial Idempotency is 673 (not 669); Label Cost Limitation is 680 (not 676). Re-locate by heading text at implement time.
2. "Reference has uncommitted owner edits" is no longer true (clean tree). Still re-check `git status` before editing it.
3. `sales_ledger.sale_date` is type `date` (`schema.sql:1788`), so the intake's "cast defensively" note is moot; L1/L2 can group by `date_trunc('week', sale_date)` directly.
4. `tags` is plain `text` (`:1816`); `Source` is `text` (`:1802`). `isFirstRow boolean` exists (`:1830`) and the webhook already writes it (`index.ts:584`), so spreading `{...row}` into insert/update is why any unknown column would 5xx every order write (K1 is real).
5. The webhook-log table the L3/L4 checks need is documented (Reference line 524): `shopify_webhook_logs(shopify_event_id, topic, payload jsonb, status, created_at)`.

### 1.3 Wrong or incomplete in the intake plan (these change the design)
- **F-A. Precedence must be order-level, not row-level (intake 7.2 step 4 is wrong).** The engine sums postage across *all* rows of an order (`neogleamz-engine.js:569`, journal `:229,234`). The webhook puts the tag cost on the first **active** row (`index.ts:473`), while the Billing CSV importer puts cost on whichever ledger row sorts first by `id`, which is a **UUID** (`.order('id')` at `system-tools-module.js:2468`), i.e. arbitrary, and pools extra labels into it. A row-level "keep DB cost" rule therefore lets a later `Label:` tag land on a *different* row than the CSV cost and **double count postage**. Required rule: compute protection across **all existing rows of the order** (`existingRecords` is already loaded at `index.ts:597`), and when a tag is adopted, clear any other row of that order whose own source is `label_tag`.
- **F-B. Zeroed sibling rows must not be stamped `billing_csv`.** Intake 7.3 item 5 stamps every update object. Importer sibling rows set to cost 0 (`:2489-2497`) get `postage_source = NULL`; only rows receiving a cost greater than 0 get `billing_csv`.
- **F-C. Legacy `NULL`-source rows with cost > 0 are the common case today and the intake rule overwrites them.** The intake says "tag vs NULL adopts". But every pre-June cost currently has `NULL` source (most from the Billing CSV), so a later tag edit would silently replace a real invoice amount. Proposed default (owner Q-3): `NULL` source with cost > 0 is **protected from a tag that disagrees**; a tag only updates a row whose source is `label_tag` or whose cost is 0. Owner can clear the source by SQL to re-open a row.
- **F-D. `manual` and `not_required` have no writer.** There is no UI anywhere to enter label cost or mark "no label needed" (`sales-module.js` has only a read-only display at `:1251,:1284`). The intake's Q6 default ("owner sets it per order") has no mechanism except hand-run SQL. That is a roadmap item (section 8, B4e), not part of this pass.
- **F-E. Intake optional legacy-stamping SQL (7.1) is unsound:** the trailing-zero trim breaks on values like `9.10`/`10.00`, a prefix match makes `Label: 4.55` match a stored `4.5`, `.` is an unescaped regex wildcard, and `~* 'x' || expr` has operator-precedence risk. Replace with parse-and-compare: extract the numeric tag amount with a capturing regex and compare numeric equality with `actual_shipping_cost`, preview first. (Spec only; no SQL in this plan.)
- **F-F. Importer test mode is not offline.** Trace line `:2412` says "Bypassing Supabase Connection", but the ledger `SELECT` (`:2464`) runs in both modes; only the writes are bypassed. Correct the text; it matters because "sandbox first" is the safety story.
- **F-G. Overlap with a parallel batch.** `docs/plans/feat-real-fees-and-exact-refunded-tax.md` (ledger line 34) edits the **same webhook update block** (`index.ts:625-633`, `{...row}` spread), the same engine/PF/`system-tools-module.js` files, adds its own `sales_ledger` columns (`fee_source`, `refunded_tax`, migration `20261224000000_real_fees_and_refunded_tax.sql`), and explicitly leaves `postage_source` to this batch. Consequences: (1) separate migration file, timestamp after `20261224000000` (suggest `20261224010000_add_sales_ledger_postage_source.sql`); (2) the two webhook edits will conflict textually, so whichever merges second must `git merge main` and re-run its tests; (3) **one deploy gate must verify every new column from both batches exists** before the single webhook deploy; (4) `runFinancialBackfill` (`analytics-module.js:390-449`) rewrites `transaction_fees` and `net_profit` for **every** row with engine estimates, so the post-import BACKFILL click would clobber real fees once that batch lands (its plan E15). Sequence the label backfill (this batch) **before** real fees go live, or guard first.
- **F-H. "Scope larger than the ledger line says."** The ledger line reads like one importer/parser fix. The real work is at least five separable batches (section 8): safe code, column-dependent code plus gated rollout, the backfill itself, an Etsy/eBay statement importer (Etsy orders can never be fixed by the Shopify-only importer), and a per-order entry/`not_required` UI plus a staleness monitor so the habit lapsing again is loud.

---

## 2. Design (corrected)

### 2.1 Root-cause stance (Q-D)
Working hypothesis H1 (manual `Label:` tag / Billing CSV habit lapsed about 2026-06-05); verify H2 (`orders/updated` subscription lapsed) and H3 (stale deployed function) first, because they are one-minute checks and, if true, need no new code. Full table: intake plan section 2.3. Etsy at $0 for all time is a **structural** gap independent of the date (F2 in the intake plan).

### 2.2 Data model
One nullable column `sales_ledger.postage_source text` with a CHECK allowing `NULL` and `label_tag`, `billing_csv`, `manual`, `etsy_statement`, `not_required`. No default, no index, no policy change (inherits `authenticated_full_access`). The CHECK is dropped-and-re-added idempotently, so adding `ebay_statement` or similar after owner answer Q-2 is a re-run, not a new design. `NULL` means unknown/legacy.

### 2.3 Money handling (integer cents)
- All parsing in integer cents, by **string** parsing of the amount (digits and one decimal point, up to 2 decimals), never `parseFloat(x) * 100`. Sum in cents; convert to dollars once at the boundary with `window.quantizeEngineMoney` (`neogleamz-engine.js:358`, half-away-from-zero, never -0) when writing the numeric column or comparing with stored values.
- Tag parser (webhook, TypeScript/Deno): sum every `Label:`/`Cost:` match in cents; reject non-finite and non-positive; cap one amount at a sane maximum (default $500) and `console.warn` on any reject/cap (never silent). Anchor the keyword at a tag boundary (start or after a comma) so `Relabel: 3` does not match. Keep `Type:` parsing exactly as is.
- Importer: strict amount parser accepts `9.11`, `$9.11`, `9.11 USD`, `1,234.56`; rejects empty, NaN, zero, negative, parentheses-negative, more than 2 decimals, over cap, each with a reason string. Shopify refund/credit lines (negative) are **reported, never stored** (owner Q-9).

### 2.4 Precedence contract (order-level; owner Q-3 and Q-4 settle the defaults)
Source rank for a non-zero cost: `billing_csv`, `etsy_statement`, `manual` are **protected** (never changed by the webhook); `NULL` with cost > 0 is **legacy-protected against a disagreeing tag** (F-C); `label_tag` is replaceable by a newer tag; `not_required` with cost 0 yields to a tag > 0 (a tag is evidence a label was bought) with a `console.warn`. A zero cost never overwrites. Ghost-row cancel clears cost **and** source. The decision function must be a pure function over (all existing rows of the order, tag cents) so it is unit-testable and cannot be row-local.

### 2.5 Engine and PF surface (additive; no arithmetic change)
- Engine: copy `r.postage_source` into `engineParts.postageSource` (string or `null`; do **not** bump `v` unless the journal contract in `feat-statz-profit-forensicz-1.md` section 4.1 demands it). `postageBasis` stays `Missing/Recorded/None`. If source is `not_required` **and** cost is 0, `postageBasis = 'None'` (suppresses `nolabel`). Cost > 0 always wins as `Recorded`. `postageInNet` unchanged.
- PF journal: keep `basis = 'Recorded'` and the existing `BASIS_ATTR`/CSS (so `index.html` is **not** touched and no new DOM ID or CSS selector is added). Carry the source in the entry **note** (the existing field rendered with `textContent`), through a **fixed label table** mapping the five allowed values (plus "Source not recorded" for `NULL`, "Source not recognised" for anything else). The raw DB string is never rendered. Optional (default yes, last column): `postage_source` in `CSV_HEADER` (`profit-forensicz-module.js:465`); the existing test derives the header from `PF.CSV_HEADER`, so it stays green.

---

## 3. Phases and HARD GATES

Legend: **[CODE]** may be done by the implementer in this repo. **[GATE]** requires an explicit owner action or "yes"; the implementer must stop and ask. No [CODE] step ever performs a [GATE] action.

| Phase | What | Type | Blocks |
|---|---|---|---|
| **P0** | Read-only root-cause investigation (L1-L8) | Owner / approved read-only session | scope of P3 and P4 |
| **P1 (this pass, "Batch 1")** | Column-independent safe code, tests, migration file authored (not applied), types, docs marked PENDING | [CODE] | nothing |
| **G1** | Owner applies the migration in the Supabase SQL Editor, then re-runs L6 to prove the column and CHECK exist | **[GATE]** | all P2 merges |
| **P2 ("Batch 2")** | Column-dependent code: importer stamping, webhook precedence and source stamping, engine/PF passthrough, Reference flipped from PENDING to live | [CODE] after G1 | G2 |
| **G2** | Owner approves and runs `npx supabase functions deploy shopify-webhook --no-verify-jwt` (never `db push`), after confirming every column from **both** this batch and the real-fees batch exists, and the `orders/updated` subscription is healthy | **[GATE]** | tag path going live |
| **G3** | Legacy source stamping: owner runs the PREVIEW (SELECT) form, reviews it, then explicitly says "yes, apply" | **[GATE]** | nothing else |
| **P3 ("Batch 3")** | Backfill from the owner's Billing CSVs: sandbox ingest, review, commit, rollback CSV, BACKFILL click | Owner-run, [GATE] | needs CSVs + Q-D |
| **P4+** | Roadmap batches (section 8) | separate plans | owner Q-2 etc. |

### 3.1 G1 detail (migration)
Authoring the file is [CODE]; applying it is not. The implementer delivers the file, a one-line verification query for the owner (column exists, CHECK exists, no rows violate it), and the rollback statements. Nothing client- or webhook-side that **writes** `postage_source` may merge before the owner confirms G1, because an unknown column in the importer update or the webhook `{...row}` spread makes the write fail (webhook: every order write returns 5xx).

### 3.2 G2 detail (webhook deploy)
Pre-flight checklist the implementer prints for the owner: migration confirmed (L6) for **all** pending columns; `git log` shows the intended `index.ts` commit; Shopify Admin shows `orders/create`, `orders/updated`, `fulfillments/create` subscriptions (Reference lines 659-662); a test order plan (add `Label: 4.55`, expect cost and `label_tag`; add a second tag, expect sum; confirm a `billing_csv` row is not overwritten). Rollback is redeploying the previous commit (section 7).

### 3.3 G3/P3 detail (data writes)
Preview first, always. The importer's sandbox (INGEST TEST FILE) is the preview for CSV imports; a SELECT is the preview for the legacy stamp. The owner states an explicit yes before the production import or any UPDATE. The rollback CSV (old cost, old source per row) must download **before** the first write.

---

## 4. Batch 1 (this pass): what can ship now, without the owner's CSVs or answers

All of it is column-independent and mergeable via `/ship-it` immediately. Micro-commit per step. Branch from current `main`; `git merge main` first (the real-fees batch is in parallel).

1. **Tests first** (section 6): fixtures for the amount parser, importer plan builder, tag parser, and precedence function.
2. **Pure helpers in `assets/js/neogleamz-engine.js`** (already loaded everywhere and already `require`d by tests; hosts `quantizeEngineMoney` and `fetchAllRowsByKeyset`). New `window.*` functions, no `var`, arrow/`const`/`let` only, JSDoc'd:
   - strict amount parser returning `{ ok, cents, reason }`;
   - CSV row normalizer (accepts both existing header spellings `Charge category` / `Charge Category`, `Order`, `Amount`; trims; base-tag extraction `#1055-F1` to `#1055`; shape check `^#\d+`);
   - header detector that returns the headers actually found, so a rename produces a specific error;
   - plan builder: takes normalized charges plus the ledger rows (id, order_id, current cost, current source) and returns `{ updates[], rejected[], skippedNoOrder[], unmatchedInLedger[], totalCents }`, applying the "pool extra labels into the first row" semantics and F-B.
   This split exists because `system-tools-module.js` is not loadable in Jest (no test loads it; `backup-schema.test.js` only reads it as text).
3. **Importer hardening in `assets/js/system-tools-module.js` (`window.change_handleShopifyBillingUpload`, `:2405-2603`)**, **without** writing `postage_source` (that is Batch 2):
   - replace `parseFloat` and the silent skips with the helpers; named errors listing headers found; every reject/skip/unmatched counted and reported;
   - report unmatched CSV orders always (today only when zero match, `:2509`);
   - paged ledger lookup: chunk `order_id` values (about 100 per request) and page each chunk with `window.fetchAllRowsByKeyset` (keyset on `id`), removing both the URL-length and the 1,000-row cap exposure (D18);
   - sort the ledger rows deterministically before the "first row" pooling so the target row is stable across runs (idempotent re-import);
   - rollback CSV downloaded via Blob **before** the first write: id, order_id, old cost; text cells neutralized for leading `= + - @`, tab, CR; no `*_hash` columns; `URL.revokeObjectURL` after use;
   - correct the misleading "Bypassing Supabase Connection" trace (F-F); replace the generic `alert("Error parsing...")` with the specific message;
   - module-level in-flight flag ignoring a second file-change event until `finally`;
   - stop on first write error and report exactly how many rows were written (re-running is safe because the importer **sets** values);
   - keep `window.loadData(true)` after commit (zero-refresh, section 5.4).
4. **Webhook tag parser, code only, in `supabase/functions/shopify-webhook/index.ts`**: the parse change only (sum-all in cents, `Label:`/`Cost:` per owner Q-5, boundary anchor, caps and warnings). **No new column in any payload.** The merge-precedence and `postage_source` stamping stay in Batch 2. Nothing is deployed.
5. **Migration file** `supabase/migrations/20261224010000_add_sales_ledger_postage_source.sql` authored with header "NOT APPLIED. Apply manually in the Supabase SQL Editor after owner approval", wrapped in a transaction, idempotent (`ADD COLUMN IF NOT EXISTS`, drop-then-add CHECK), column COMMENT stating the allowed values and the meaning of `NULL`, and a rollback block in comments. Legacy-stamping SQL is **not** in this file (it is a separate G3 artifact, preview first).
6. **Engine/PF read-side passthrough** (safe before the column exists: `r.postage_source` is `undefined`, treated as `NULL`): `engineParts.postageSource`, `not_required` suppression, note text via the fixed label table. These are harmless before G1 and are exercised by tests with synthetic rows.
7. **`types/types.ts`:** add `postage_source: string | null` to `sales_ledger` Row and optional to Insert/Update (the three blocks near `:1426`, `:1479`, `:1532`). Type-only.
8. **Master Reference `## Database Schemas` (line 521 `sales_ledger` bullet):** document `postage_source`, allowed values, `NULL` meaning, **marked PENDING (migration authored, not yet applied)**. Also correct the three text blocks (tag parsing 664-665, idempotency 673, Label Cost Limitation 680) and add the postage-precedence rule and the Etsy gap. Per CLAUDE.md ledger-exemption, **do not include the Reference or the Bucket List in per-task micro-commits**; they sync at `/wind-down`. Flip PENDING to live when G1 is confirmed.

Mermaid blueprint: **no change in Batch 1 or 2** (no button, modal or element is created, moved, or deleted; existing importer nodes at Reference lines 178-180 stay). If any control is added in a later batch, the blueprint update ships in the same task.

---

## 5. Cross-cutting requirements (apply to every batch)

### 5.1 Security
- **XSS:** dynamic strings only via `element.innerHTML = window.safeHTML(html)` or `insertAdjacentHTML('pos', window.safeHTML(html))`; **never** `window.safeHTML ? window.safeHTML(x) : x`; no `${...}` of DB/CSV values into `innerHTML`/`outerHTML`; no `document.write` with DB/CSV strings; no inline `onclick`/`onchange` (use `data-click`/`data-change` tokens). `window.safeHTML` sanitizes but does **not** escape (memory: security-posture), so untrusted strings use `textContent`/`innerText`. Importer report goes through `billingTrace` only (`innerText`). The Sandbox modal receives only DB-sourced `order_id` values and numbers, never raw CSV strings: unmatched/rejected CSV text stays in `billingTrace`. PF note text comes from the fixed label table, never from the DB value. Run `node scripts/xss-audit.js` before and after, and hand-review every new sink (the scanner only sees `${` on the sink's own line).
- **Print window / DOMPurify:** this batch adds no print path. If source text is later added to the P&L print, assemble the string, then `DOMPurify.sanitize` the body only, keep a static head (a full-document sanitize drops `<head>`), null-check `window.open`.
- **CSV/file hygiene:** uploaded file is untrusted: strict numeric validation, bounded amounts, order-id shape check, size sanity, rollback CSV neutralizes formula prefixes, no hash columns. No CDN or library added (SheetJS is already loaded).
- **RLS:** column inherits `authenticated_full_access USING (true) WITH CHECK (true)` (`schema.sql:3468`). No new policy or grant; confirm via L5 that anon access stays removed (`20260617120000_harden_anon_rls.sql`). The webhook writes with the service role (bypasses RLS by design); the CHECK constrains `postage_source` values. Residual, unchanged and out of scope: any authenticated user can edit cost; re-confirm production sign-ups are still disabled (owner Q-11, parent Q-E) before merge.
- **Secrets:** no `.env` read, no new secrets or env vars, no hardcoded credentials. `SHOPIFY_WEBHOOK_SECRET` handling untouched.

### 5.2 Vanilla JS and platform
No `var`; no framework, jQuery or client-side TypeScript (the Deno edge function is already TypeScript and stays so); native DOM only; Web Bluetooth not involved; no new libraries. No `position:absolute` structural hacks or negative margins in any UI change (none planned). Follow the `nomenclature` baseline: add **no** new DOM IDs in Batch 1 or 2.

### 5.3 4-state UX
| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Billing importer | `setSysProgress` + `billingTrace` stage lines | red `billingTrace` line naming the cause (for example the headers found), toast, no partial silent success; fallback is the sandbox review plus rollback CSV | "No shipping charges with valid order tags" plus counts of rejected, no-order-tag, not-in-ledger | summary: matched N, rejected N, not in ledger N, total $, rows written N |
| PF postage entry / X-Ray | existing journal build state | existing in-dialog status region; unknown source shows "Source not recognised" | `NULL` source shows "Source not recorded" | source label beside "Label cost on file" |
| RED FLAG `nolabel` | existing | existing | existing text "Every shipped order has a label cost" (`profit-forensicz-module.js:823`) | flag count |

### 5.4 UI mutex and zero-refresh
- **Mutex:** the live commit button `btnSandboxSync` is locked inside `window.commitSandboxImport` (`system-tools-module.js:1143-1156`: disabled, "SYNCING TO CLOUD", discard hidden). Add the in-flight guard for the file input (Batch 1 item 3). The existing BACKFILL button is already wrapped by `executeWithButtonAction` (`analytics-module.js:379-381`). **Any new standalone DB-mutation button** (roadmap B4e) must use `window.executeWithButtonAction('btnId','LOADING...','✅ SAVED', async () => {...})` and show `Save` then `Saving...` then `Saved!`; close buttons say the word "Close".
- **Zero-refresh:** after a successful commit, `window.loadData(true)` (kept at `system-tools-module.js:2568`) re-runs `renderSalesTable()` which fires `neogleamz:processed-sales`, repainting ORDERZ/STATZ hub cards (`syncOrderzStats`, `syncStatzStats`) and the open PF dialog. Test and manually confirm that ORDERZ net, ACTUAL NET, SANDBOX NET, the STATZ hub card, and the open PROFIT FORENSICZ dialog (flag count, X-Ray postage line) update with no reload. If `loadData` turns out not to reach `renderSalesTable` on the silent path, call `renderSalesTable()` explicitly.

### 5.5 Schema and Master Reference
One schema change (`postage_source`). Reference `## Database Schemas` update is mandatory in the same task (CLAUDE.md corporate-brain rule) but does not go in micro-commits (ledger exemption); it syncs at `/wind-down`. Do not mark the column as live until G1 is confirmed.

---

## 6. Tests to add (Jest; `npm test`, `npx eslint .`, `node scripts/xss-audit.js`)

- **`tests/billing-import.test.js` (new)**, loaded like `tests/ledger-paging.test.js` (`require` the real engine; mock a PostgREST-like client with a server row cap):
  - amount parser: `9.11`, `$9.11`, `9.11 USD`, `1,234.56`, `(9.11)` rejected, empty, `0`, negative, three decimals, over cap; exact cents (no float drift: `0.1 + 0.2`-style sums, `1.005`-style inputs go through string parsing);
  - header detection: both spellings accepted; missing header gives an error naming the headers found;
  - base-tag extraction (`#1055-F1` to `#1055`), non-`#` rows counted as skipped;
  - plan builder: multiple labels on one order distributed then pooled; F-B (zeroed siblings keep source `NULL`); unmatched CSV orders reported; same CSV twice yields identical plan (idempotent); deterministic target row regardless of input order;
  - paged lookup across a mocked 1,000-row cap and chunked `.in()`; failure mid-page surfaces an error, never a partial silent result;
  - dry-run path writes nothing; rollback CSV neutralizes `=cmd` text and has no hash columns.
- **`tests/webhook-label-tags.test.js` (new)**: the webhook is Deno TypeScript and cannot be imported by Jest. Test reads `supabase/functions/shopify-webhook/index.ts` as text, extracts the parser between explicit sentinel comments, strips the (few, simple) type annotations in the test, and evaluates it, so the test guards the **real** source. Fixtures: `Label: 4.55`, `label:$5.00`, `Label: 4.5`, `Cost: 6`, two tags summing to cents-exact, `Label: abc`, `Label: 0`, over-cap, `Relabel: 3` (no match), `Type: Warranty` alongside (type parse unchanged). Add a guard that the tag parser source contains no `postage_source` in Batch 1 and that no new key is added to the insert payload before G1 (cheap protection against deploying a column-dependent function early).
- **Precedence (Batch 2)**: pure decision function fixtures over multi-row orders: tag vs existing `billing_csv` on a *different* row keeps DB and drops tag (F-A); tag vs legacy `NULL`+cost keeps DB (F-C); tag vs `label_tag` replaces and clears the other `label_tag` rows; tag vs `not_required` adopts with warning; no tag keeps cost and source; zero never overwrites; ghost-row clears both.
- **`tests/profit-journal.test.js` (extend)**: `engineParts.postageSource` carried; `not_required` with cost 0 does not raise `nolabel`; cost > 0 with `NULL` source stays `Recorded` with note "Source not recorded"; unknown source string renders "Source not recognised" (and the raw string never appears in the DOM); optional CSV column present; all existing Net values unchanged to the cent (regression); xss self-check still passes.
- Existing suites stay green unmodified: `forensic-engine`, `sales-engine`, `math-engine` (pins the fee constants), `ledger-paging`, `ui-button-states`, `backup-schema`.

---

## 7. Rollback

- **Code:** revert the merge commit(s) on `main` (client is served from `main`). Webhook: redeploy the previous good commit of `index.ts` with `npx supabase functions deploy shopify-webhook --no-verify-jwt` (owner-approved, G2-style).
- **Data:** the rollback CSV downloaded before each production import holds old cost and old source per row; restore with a reviewed UPDATE (owner runs). Because the importer sets values, a re-import of the same CSV is also a safe no-op.
- **Schema:** the column is nullable with no default, so leaving it in place after a code revert is harmless. To remove it, first revert and redeploy everything that writes it, then drop the CHECK and then the column (statements live in the migration file comment).
- **Docs:** revert the Reference edits with the code; flip the PENDING marker back if G1 is undone.
- **Process rollback if H2 is the cause:** re-registering the `orders/updated` subscription is itself reversible; replay affected orders through `shopify-force-sync` only with approval.

---

## 8. Owner questions (with proposed defaults; defaults are reversible assumptions, not decisions)

Blocking Phase 0 / backfill: Q-1 and the CSVs. Everything else has a default and does not block Batch 1.

| # | Question | Proposed default | Blocks |
|---|---|---|---|
| **Q-1 (= Q-D)** | What changed around 2026-06-05? Stopped typing `Label:` tags? Stopped uploading the Billing CSV? New label tool or channel? Any webhook edited or removed? | Assume H1; verify H2/H3 in P0 | root-cause statement; P3 scope |
| Q-2 | Where is each channel's label bought (Shopify Shipping for web; Etsy labels; eBay labels; Pirate Ship/ShipStation/USPS direct)? | Web = Shopify Shipping; Etsy = Etsy labels; eBay = eBay labels | roadmap B4d |
| Q-3 | Precedence when two numbers exist, and treatment of legacy `NULL` + cost | `billing_csv`/`etsy_statement`/`manual` protected; `NULL`+cost protected from a disagreeing tag (F-C); `label_tag` replaceable by a newer tag | Batch 2 |
| Q-4 | Add `postage_source` column | Yes | Batch 2 |
| Q-5 | Tag syntax | Accept `Label:` and `Cost:`; **sum all matches** on one order (second tag = second/return label); `Type:` unchanged. Note: if the owner retypes a corrected tag as a second tag instead of editing, sum-all double counts; confirm habit | Batch 1 item 4 |
| Q-6 | Orders whose label can never be recovered | Leave $0 and flagged; no estimate in the ledger (ADR DR-14) | Net stays overstated for those |
| Q-7 | How do legitimate no-label orders (pickup, hand delivery, digital, manual) get excluded? | Explicit `not_required` set per order by the owner (SQL for now; UI is roadmap B4e); no inference from shipping method or channel | roadmap B4e |
| Q-8 | Who supplies backfill documents, and when? | Owner exports Shopify Billing CSV(s) 2026-06-05 to today (and Etsy/eBay statements); implementer never touches the live DB; owner runs sandbox, then production | P3 |
| Q-9 | Credits/refunds of a label (negative amounts, `return` category) | Keep counting `return` category as cost when positive; **reject and report** non-positive amounts for manual review | importer |
| Q-10 | Shopify Admin API label-cost spike? | No for now; only if the monthly CSV stays a bottleneck | roadmap B4g |
| Q-11 | Production sign-up still disabled (parent Q-E)? | Treat as unconfirmed; reconfirm before merge | security acceptance |
| Q-12 | Ship Batch 1 now, ahead of the Q-D answer and CSVs? | Yes: it is column-independent and nothing in it deploys or writes | sequencing |
| Q-13 | Order of this batch vs `feat/real-fees-and-exact-refunded-tax` (shared webhook block, shared deploy, BACKFILL clobber) | Label backfill and Batch 2 first, or coordinate one combined webhook deploy gated on both migrations | G2, P3 |

---

## 9. Phase 0 live checks (read-only; owner or approved read-only session; none run)

Unchanged from intake section 3 with two corrections (F-A context, `sale_date` is `date`). Summary: **L1** coverage by week and channel (orders, orders with `MAX(actual_shipping_cost) > 0`, sum); **L2** tag habit vs cost per order (tag present + cost 0 means parser/deploy/webhook fault; tag absent + cost 0 means habit lapsed or different wording); **L3** `shopify_webhook_logs` per day, topic, status since 2026-05-25 (does `orders/updated` fall to zero? any `failed`?); **L4** raw `payload->>'tags'` of the last 20 post-cut-off orders joined to ledger cost; **L5** `pg_policies` and `relrowsecurity` for `sales_ledger`; **L6** `information_schema.columns` for `postage_source` (must be absent now, present after G1); **L7** Edge Function last-deploy time vs `git log` of `index.ts`; **L8** Shopify Admin, Settings, Billing, Charges: exact CSV headers and category names, and who bought each label. Additional check: **L9** does any post-06-05 order have a cost at all (any sign a CSV was uploaded)? Exit criteria: a one-paragraph Q-D answer naming H1-H6 with the L output pasted into the batch notes, the real CSV headers, and the backfill order list by channel.

---

## 10. Roadmap: forward-looking batches this ledger line really implies

| Batch | Scope | Depends on |
|---|---|---|
| **B4a (this pass)** | Section 4: safe code, tests, migration authored, types, Reference marked PENDING | nothing |
| **B4b** | Column-dependent code (importer stamping, webhook precedence, journal source) plus G1/G2 rollout; coordinate with real-fees webhook edits | G1, Q-3, Q-13 |
| **B4c** | Owner-run Shopify backfill, rollback CSV, BACKFILL click, legacy source stamping (G3), post-backfill count of flagged orders and Net delta reported against the ADR's estimate (about $364; an estimate, not a promise) | CSVs, G1-G3 |
| **B4d** | Etsy (and eBay if Q-2) label statement importer: new importer reusing the sandbox flow, **fail closed** on unknown headers, writes `etsy_statement`; Etsy orders are not `#`-numbered Shopify orders, so order matching rules need a sample file | Q-2, statement sample |
| **B4e** | Per-order "Set label cost / Mark no label needed" entry (ORDER X-RAY or ORDERZ cell), the only writer for `manual`/`not_required`: new DOM IDs, delegator tokens, `executeWithButtonAction`, Mermaid blueprint update, nomenclature baseline | Q-7 |
| **B4f** | Recurrence guard: "last label cost recorded on" aging in the `nolabel` flag subtext or a hub warning; webhook-health runbook (re-registering subscriptions, replay via `shopify-force-sync`) | after Q-D |
| **B4g** | Optional Shopify label-cost API spike (Shopify Payments balance transactions or a carrier tool webhook) | Q-10, Q-2 |
| **Cross** | Webhook tests via a real importable module (today F5: no test imports `index.ts`); `sales_orders` header table (ADR DR-15) would remove the first-row/pooling heuristics behind F-A | parent roadmap B9 |

---

## 11. Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | Column-dependent code deployed before G1: every webhook order write returns 5xx; importer update errors | Batch split, G1/G2 gates, source-guard test, pre-flight checklist |
| K2 | Real Billing CSV headers differ from the two spellings the importer knows | L8; named-header error; fail closed |
| K3 | Importer or tag overwrites a good value or double counts postage across rows (F-A) | Order-level precedence, rollback CSV, sandbox first, deterministic row choice |
| K4 | 1,000-row cap or URL length truncates the lookup | Chunked, keyset-paged lookup |
| K5 | Habit lapses again | RED FLAG stays; roadmap B4f recurrence guard |
| K6 | H2 means other tag changes (`Type:`) were also lost | L3; re-register subscription; replay after approval |
| K7 | Merge conflicts and double deploy with the real-fees batch | Separate migration, `git merge main`, single gated deploy (Q-13) |
| K8 | BACKFILL button later clobbers real fees | Sequence before real fees or guard first (F-G) |
| K9 | Dates and counts come from the ADR, not a live read | L1 re-measures before anything is changed |
| K10 | Etsy/eBay stay at $0 until B4d | Explicit roadmap item; flagged, not guessed |

---

## 12. Commit grouping (micro-commits, semantic)

`test(postage)` fixtures first; `feat(billing)` helpers and importer hardening; `feat(webhook)` tag parser only (code, no deploy); `feat(engine)` and `feat(forensicz)` read-side source passthrough; `chore(types)` types; `chore(db)` migration file (**NOT APPLIED** in the message); Reference and Bucket List only at `/wind-down` (ledger exemption). Scratch scripts go in `scratch/`, never the repo root.

## Files Touched

**Batch 1 (this pass)**
- supabase/migrations/20261224010000_add_sales_ledger_postage_source.sql (new; authored only, never applied by code)
- supabase/functions/shopify-webhook/index.ts (tag parser only; not deployed)
- assets/js/neogleamz-engine.js (pure billing/label helpers; `engineParts.postageSource`; `not_required` suppression)
- assets/js/system-tools-module.js (importer hardening; no `postage_source` write yet)
- assets/js/profit-forensicz-module.js (fixed-table source note; optional CSV column)
- types/types.ts
- tests/billing-import.test.js (new)
- tests/webhook-label-tags.test.js (new)
- tests/profit-journal.test.js (extend)
- tools/SK8Lytz_App_Master_Reference.md (Database Schemas PENDING note plus three text corrections; not in micro-commits)

**Batch 2 (after G1; same files plus)**
- supabase/functions/shopify-webhook/index.ts (order-level precedence, `postage_source` stamping, ghost-row clear)
- assets/js/system-tools-module.js (stamp `billing_csv`, rollback CSV with source)
- tests/webhook-label-tags.test.js (precedence fixtures)
- tools/SK8Lytz_App_Master_Reference.md (flip PENDING to live)

**Not touched in this batch:** `index.html`, `assets/js/system-event-delegator.js`, `assets/js/analytics-module.js`, `assets/js/sales-module.js`, `scripts/backfill-shopify-operational-data.js` (the real-fees batch owns the last three; B4e would add the first two).
