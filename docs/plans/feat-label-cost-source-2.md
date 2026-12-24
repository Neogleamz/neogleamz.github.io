# Execution Plan: feat/label-cost-source, Batch 2 ("B4b + B4f")

- **Branch:** `feat/label-cost-source` | **Priority:** P1 | **Target:** `main`
- **Builds on:** [feat-label-cost-source-1.md](feat-label-cost-source-1.md) (Batch 1, shipped as v1.6.2) and [feat-label-cost-source.md](feat-label-cost-source.md). Neither is modified.
- **Status:** PLANNED. **HALT for owner approval before any code.** This plan was written read-only (Read/Grep/Glob). Nothing was run, queried, applied or deployed.
- **State at planning time (2026-12-23):** production `sales_ledger.postage_source` exists (text, nullable, CHECK `label_tag|billing_csv|manual|etsy_statement|not_required`), all 93 rows NULL. Webhook v54 (summed `Label:`/`Cost:` parser, writes no source) is deployed. The engine, the PROFIT FORENSICZ module, the types and the migration file already know the column (Batch 1). The Billing CSV habit lapsed after 2026-05-26 and no order ever had a `Label:` tag.
- **Owner decisions already on file (not re-asked):** Q-3 precedence defaults, Q-5 tags summed, Q-6 unrecoverable orders stay $0 and flagged, Q-9 reject non-positive amounts, B4c (backfill from CSVs) PARKED by the owner.
- **Owner-action rule:** code in this batch never applies SQL and never deploys. Claude runs `npx supabase db query --linked` (read-only checks) and `npx supabase functions deploy shopify-webhook --no-verify-jwt` only after the owner's explicit yes (section 9).
- **Plain-English rule:** every label and gate below is explained in ordinary words in section 9 (OWNER CHECKLIST).

---

## 1. Recommended scope and why

**Recommended: B4b + B4f, delivered as two independent commit groups so either can be dropped.**

| Group | What | Why now |
|---|---|---|
| **B4b** | The column now exists in production, so the code that writes it is unblocked: the webhook decides one postage number per order and records where it came from; the Billing CSV importer records `billing_csv` on exactly the rows that get a cost; the rollback file remembers old sources. | Until this ships, a typed tag can overwrite a real invoice amount (the webhook's merge today is "any tag > 0 wins"), and the new column stays empty forever. It is the only batch that makes the column useful. |
| **B4f** | A "last label cost / how many shipped orders since have none" signal, derived from existing data (no new column). | The real root cause was a quiet lapsed habit. Nothing in the app said so for months. Without a guard, the same thing happens again. It is unblocked because Q-D was answered. |

**Why not split further or reduce:** B4b and B4f touch disjoint files (B4b: webhook, engine helpers, importer; B4f: PF module, one hub row) and share nothing but the tests file `profit-journal.test.js`. They can ship in one `/ship-it` but have separate micro-commits, so B4f's hub line (the only part needing new DOM and a Mermaid edit) can be cut without touching B4b. B4b is the larger, riskier half; if the owner wants the smallest possible first step, ship B4b alone and B4f next. No reason found to reduce B4b: it is internally coupled (webhook precedence, importer stamping and rollback format must agree on the same rule).

**Explicitly deferred (with reasons):**

| Item | Reason deferred |
|---|---|
| B4c: backfill from Billing CSVs and legacy source stamping (gate G3) | Owner parked it and will supply the CSVs. The importer built here is what B4c will use. |
| B4d: Etsy/eBay/TikTok statement importer | Needs a real sample statement; Etsy order ids are not `#1234` Shopify ids. Importer must fail closed on unknown headers. `etsy_statement` stays a value with no writer. |
| B4e: per-order "set label cost / mark no label needed" UI | New buttons, DOM ids, delegator tokens, `executeWithButtonAction`, Mermaid and nomenclature work. It is the only future writer of `manual` and `not_required`. |
| B4g: Shopify Admin API label-cost spike | Owner said no for now (Q-10 default). |
| B4h (new): a true "recorded on" timestamp column | `sales_ledger` has only `created_at` (insert time, stripped from webhook updates) and no `updated_at`. A real "when was this cost recorded" needs a new column written by the webhook and the importer. Not needed for the guard (section 6 uses an honest proxy). Offered as an owner question. |

---

## 2. Findings that shape the design (verified in the working tree on 2026-12-23)

Line numbers are the live ones (`index.ts` re-read in full for 340-812 and 1-140; mapper-confirmed where marked **[mapper]**). If a line moved at implement time, re-locate by the quoted text.

### 2.1 Webhook (`supabase/functions/shopify-webhook/index.ts`)
- Parser block `parseLabelTagCents`, sentinels `// --- LABEL TAG PARSER (BEGIN/END) ---` at `:59-110`; call at `:445-446`; `extData` at `:456`; `rowActualShippingCost = isFirstActiveRow ? extData.shippingCost : 0` at `:524` (the tag lands on the first **active** line only).
- `ledgerRows.push({...})` at `:589-636` (`actual_shipping_cost` `:631`, `isFirstRow` `:635`).
- Retry loop `:647-780`. `existingRecords = select('*')` at `:648-651` (so `existing.postage_source` is already available, no query change). Per-row `row = { ...baseRow }` at `:657`. The same `row` object is pushed to **insert** (`:718`, sent at `:749`) and spread into the **update** payload (`:686`, sent at `:716`). Any key added to `row` therefore goes to both.
- Update merge is **row-local** today: `dbShippingCost = row.actual_shipping_cost > 0 ? row.actual_shipping_cost : existing cost` (`:668-670`). That is the double-count hole (plan F-A): the engine sums postage across all rows of an order, and the importer puts invoice cost on the lowest-`id` row while the webhook puts the tag on the first active row.
- Net recompute `:674-679`, assignments `:681-684`.
- Ghost-row cancel `:723-745` (cost to 0 at `:741`). It zeroes cost even if that cost is an invoice amount.
- Insert rows never run through any merge, so an insert (a line added to an existing order) can add a second postage amount. Precedence must therefore apply to **inserts as well** (new finding, section 3.3).

### 2.2 Importer and helpers
- Helpers in `assets/js/neogleamz-engine.js`: `buildBillingImportPlan` `:1947-2002` (produces `sourceStampIds` `:1965/:1987/:1997`, currently **unused**), `fetchBillingLedgerRows` `:2014-2031` (select string at `:2023` is `'id, order_id, actual_shipping_cost'`: the importer never reads the existing source), `buildBillingRollbackCsv` `:2039-2051` (header `id,order_id,old_actual_shipping_cost,new_actual_shipping_cost`).
- Importer `window.change_handleShopifyBillingUpload` `assets/js/system-tools-module.js:2434-2614`; plan summary trace `:2523`; sandbox branch `:2528-2540`; `customCommitFn` `:2552-2580` writing only `{ actual_shipping_cost }` at `:2561-2564`; zero-refresh `window.loadData(true)` at `:2579`.
- Sandbox preview columns come from `Object.keys(data[0])` (system-tools `:867` [mapper]); a source column only appears if the update objects carry it. `applyDifferentialHighlighting` (`neogleamz-engine.js:726`) already defaults the conflict key to `id` for `sales_ledger`, so extra keys only add diff columns.
- The zeroed sibling today keeps whatever source it had (the F-B gap from Batch 1): nothing clears a zeroed sibling's `label_tag`.

### 2.3 A fifth writer the earlier plans missed: full backup restore
`system-tools-module.js:1482` (`APP_TABLES`: `sales_ledger`, sheet `Sales_Ledger`, conflict `id`) and the restore loop `:1802` (`upsert(parsedData, { onConflict })`) write **every column present in an uploaded backup sheet**, including `actual_shipping_cost` and, now, `postage_source`. Reading: `sheet_to_json` has no `defval` (`:1712`), so a NULL source exported as a blank cell is simply absent on re-import, so the upsert does not send a bad empty string (which the CHECK would reject). **Decision (recommended, section 10 Q-B2-8): accept.** A full restore is an owner-initiated, whole-database action and is by definition authoritative: it restores cost and source together as they were at backup time. Document it in the Master Reference; do not add a guard. No code change. One implement-time check: confirm the backup exporter at `:1662` writes the source column as a blank (not the string `''`) for NULL; if it writes `''`, restore of `sales_ledger` would fail on the CHECK, which is a loud failure, not a silent corruption, and would be fixed by omitting empty strings in that restore branch (separate small fix, flag it, do not fold in silently).

### 2.4 Other writers (unchanged)
`shopify-force-sync` only replays an order through the webhook (it inherits the new rule). `analytics-module.js` `runFinancialBackfill` (`:390-449`) never writes the cost. `fulfillments/create` writes tracking only. The sales-module cell editor does not edit cost. Net: **five** writers of `actual_shipping_cost`: webhook tag path (insert and update), webhook ghost cancel, Billing importer, backup restore. Only the importer (client) and the webhook (service role) will write `postage_source`; the restore path writes it only as a passenger column.

### 2.5 PROFIT FORENSICZ and hub (for B4f)
- `FLAG_KEYS` `profit-forensicz-module.js:35`; `FLAG_INFO.nolabel` `:105`; `nolabel` detection `:301-314`; idle journal build `scheduleIdleBuild` `:555-565` (runs on every `neogleamz:processed-sales`, listener `:1727`); `renderFlags` `:909-929` with the `nolabel` subtext at `:914`, filled into `.pf-rsub` (index.html `:4031` [mapper]) by JS; exported API `:1752-1773`.
- Each journal order already has `date` (`YYYY-MM-DD` text), `dateKey` (integer), `basis.postage` (`Recorded`/`Missing`/`None`) and `flags` (contains `nolabel`). Aging can be derived entirely from the memoized journal: no new query, no new column.
- STATZ hub card `index.html:2272-2283`; rows are `.kpi-row` (flex) with ids `statStatz*`; values painted by `syncStatzStats` (`neogleamz-engine.js:1227`) via `setStat` (`:874`, uses `innerText`). A hub line needs a **new element**.

---

## 3. B4b design: one postage number per order, with a recorded source

### 3.1 Principle
Postage is an **order-level** fact (the engine sums it across rows). Decide it once per order from **all** existing rows plus the tag, never row by row. Protected values are never regressed. Source is stamped only on a row that carries cost.

### 3.2 Source ranks (from owner Q-3)
- **Protected from the webhook:** `billing_csv`, `manual`, `etsy_statement` (when the row's cost > 0). Any unrecognised non-null string is treated as protected (the CHECK makes it impossible; fail safe).
- **Legacy-protected:** `NULL` source with cost > 0 (every pre-June cost). A tag, agreeing or not, never changes it and never stamps it. (Reason: a tag that happens to equal a legacy number does not prove the number came from the tag; stamping it `label_tag` would downgrade a possibly-invoice value to "replaceable". Legacy stamping is B4c/G3.)
- **Replaceable:** `label_tag` (a newer tag wins; if the old tag sat on a different row, that row is cleared so the order is not double counted).
- **Yields to evidence:** `not_required` with cost 0: a tag > 0 is evidence a label was bought, so the tag is adopted on the first active row (with a `console.warn`).
- A zero tag (no valid tag) never changes anything. Removing a tag in Shopify does not erase a stored label-tag cost (same as today).

### 3.3 Precedence decision table (webhook; "stored result" is what the DB holds after the event)
`T` = valid summed tag in cents (0 = none or all rejected). "First active" = the incoming row with `isFirstRow` true. `cost` per row, `src` per row.

| # | Existing rows of the order (before) | T | Stored result | Notes |
|---|---|---|---|---|
| 1 | none (new order) | 0 | all rows cost 0; source key omitted (NULL) | same as today |
| 2 | none (new order) | >0 | first active: cost T, `label_tag`; other rows 0, source omitted | |
| 3 | all cost 0, sources NULL | 0 | unchanged | |
| 4 | all cost 0, sources NULL | >0 | first active: cost T, `label_tag`; others unchanged | tag adopted |
| 5 | all cost 0, first-active row `not_required` | >0 | first active: cost T, `label_tag` (replaces `not_required`); warn | other rows' `not_required` left as is (harmless, cost 0) |
| 6 | `label_tag` cost X on first active | 0 | unchanged (cost X, `label_tag`) | tag removal does not erase |
| 7 | `label_tag` cost X on first active | T = X | unchanged values rewritten (idempotent replay) | |
| 8 | `label_tag` cost X on first active | T != X, T>0 | first active: cost T, `label_tag` | corrected tag |
| 9 | `label_tag` cost X on a **different** row than today's first active | T>0 | first active: cost T, `label_tag`; the old row: cost 0, source **NULL (explicit clear)** | prevents double count (F-A); total = T |
| 10 | any row `billing_csv` cost>0 | any | **all existing rows unchanged** (cost and source); tag ignored; warn if T differs from stored total | protected |
| 11 | any row `manual` cost>0 | any | as 10 | protected |
| 12 | any row `etsy_statement` cost>0 | any | as 10 | protected |
| 13 | legacy NULL cost>0 | 0 | unchanged, source stays NULL | |
| 14 | legacy NULL cost>0 | T = stored total | unchanged, source stays NULL (**no stamp**) | legacy-protected |
| 15 | legacy NULL cost>0 | T != stored total, T>0 | unchanged, source stays NULL; warn with both numbers | legacy-protected |
| 16 | mixed: protected or legacy row cost>0 **plus** a `label_tag` row cost>0 | T>0 | unchanged everywhere; warn "mixed postage rows left as is" | never regress; the importer normally prevents this shape |
| 17 | `billing_csv` (or other protected source) with cost **0** | T>0 | treated as no cost: behaves like row 4 | cannot normally exist (importer stamps only cost>0) |
| 18 | new **insert** row in an order whose existing rows are protected/legacy (a line was added) | T>0 | inserted first-active row gets cost **0**, source omitted | closes the insert double-count hole; stored `net_profit` of that insert adjusted by the same cents |
| 19 | ghost row (line removed in Shopify), source `label_tag` or cost 0 | any | cost 0 and source NULL | the owner brief's behaviour |
| 20 | ghost row, protected or legacy with cost>0 | any | **cost and source left untouched** (recommended default; owner Q-B2-3) | removing a line does not un-buy a label; the cancelled row is already excluded from Net by the engine (`isVoided`), so the order shows as "no label cost" and flagged for the owner to re-home. Alternative (zero both, literal brief) is one-line different. |
| 21 | order with **no active row** (all lines returned) | >0 | tag is not stored (no row carries it) | pre-existing limitation; add a `console.warn`; noted in the Reference |

### 3.4 Where the rule lives and how it is tested
Add a **second sentinel block** in `index.ts` next to the parser block: `// --- LABEL POSTAGE PRECEDENCE (BEGIN) ---` / `(END)`. It is self-contained (no imports, no outer variables, no `supabase.`, no `Deno.`) and holds three pure functions plus constants:
- `resolveOrderPostage(existingRows, tagCents)` returns `{ mode: 'idle' | 'keep' | 'adopt', clearIds: string[], warn: string }`. Cents come from `Math.round(parseFloat(cost) * 100)`; never float equality.
- `postageForRow(decision, existingRow, isFirstActive, tagCents)` returns `{ cents, source }` where `source` is `undefined` (omit the key), `null` (explicit clear) or `'label_tag'`.
- `ghostPostage(existingRow)` returns `{ clear: boolean }` (row 19 versus row 20).

Annotations inside the block are limited to `: string`, `: number`, `: any` (each optionally `[]`) and no return types or generics, so the test can strip them with one regex (the existing loader strips only `: string`/`: string[]`; extend its regex alternation to `string|number|any` in the same commit).

### 3.5 Webhook step list (micro-commit `feat(webhook): order-level postage precedence and source stamping`)
1. **Tests first** (section 7), failing.
2. Insert the precedence block after the parser block (`:110`). Do **not** change the parser block.
3. Inside the retry loop, immediately after `existingRecords` is read (`:651`) and before the `ledgerRows.forEach` (`:656`): `const postageDecision = resolveOrderPostage(existingRecords || [], labelTag.cents)`; `console.warn(postageDecision.warn)` when non-empty (order name and cents only; never raw tag text beyond what the parser already logs).
4. In the per-row loop (`:656-720`), for **both** branches compute `const pp = postageForRow(postageDecision, existing || null, !!row.isFirstRow, labelTag.cents)`:
   - **Update branch:** replace the row-local `dbShippingCost` expression (`:668-670`) with `pp.cents / 100`. The net recompute (`:674-679`) and assignment (`:681`) then run unchanged. After `updatePayload` is built (`:686-688`): if `pp.source === null` set `updatePayload.postage_source = null`; if `'label_tag'` set it to `'label_tag'`; if `undefined` make sure the key is absent (`delete`).
   - **Insert branch (`:717-719`):** if `pp.cents / 100 !== row.actual_shipping_cost`, set `row.net_profit = round2(row.net_profit + (row.actual_shipping_cost - pp.cents / 100))` and `row.actual_shipping_cost = pp.cents / 100`; set `row.postage_source = 'label_tag'` only when `pp.source === 'label_tag'`; otherwise leave the key absent (never write an explicit NULL on insert).
5. **Do not add `postage_source` to the `ledgerRows.push({...})` literal (`:589-636`).** Only the per-attempt `row` copy carries it, and only when needed. This keeps the existing pinned insert-key test stable and shrinks the textual conflict with the real-fees branch (which adds its own keys to that literal).
6. Ghost cancel (`:723-745`): for each ghost, `ghostPostage(ghost)`; when `clear` add `postage_source: null` next to `actual_shipping_cost: 0` (`:741`); when not, **omit both** `actual_shipping_cost` and `postage_source` from that ghost update (row 20).
7. Header comment: one paragraph naming the precedence and pointing at this plan. No new env vars, no secrets, no new imports.
8. Do not touch fees, tax, refunds, payout, the 23505 retry logic, or `fulfillments/create`.

### 3.6 Race: webhook read-then-update versus an importer write in between
The update writes back what was read at `:648-670` with no version check. If the owner commits an importer batch in the few milliseconds between the webhook's read and its update, the webhook can overwrite the importer's cost and source for that order (the same window already exists today for any column). **Accepted, not engineered around**, because: the window is milliseconds inside one invocation; the importer is a manual, monthly, review-modal action; the importer **sets** values so re-importing the same CSV repairs it; the rollback CSV records the old state; engine Net is recomputed from the ledger so no derived number is stale; and a compare-and-set update would need to split the order update into two statements (the update also carries fulfilment and tracking columns, which must not be lost). Detection after a big import is part of the owner verification query (section 8). A conditional-update hardening is listed in the roadmap (B4i) if it ever bites. Concurrent webhooks for the same order are covered by the existing 23505 retry and are out of scope.

### 3.7 Importer design (micro-commit `feat(billing): stamp billing_csv, protect manual and Etsy orders, source in rollback CSV`)
Changes live in the pure helpers (testable) and one write line.

1. **`fetchBillingLedgerRows`** (`neogleamz-engine.js:2023`): select `'id, order_id, actual_shipping_cost, postage_source'`.
2. **`buildBillingImportPlan`** (`:1947-2002`): ledger rows now carry `postage_source`. Per order:
   - **Protected order skip:** if any row has cost > 0 and source `manual`, `etsy_statement` or any unrecognised non-null value, skip the whole order (no updates for it), collect it into a new `protectedSkipped: [{ orderId, cents, source }]`, and exclude it from `totalCents`/`matchedOrders`. (Whole-order skip, never partial, so the importer cannot create the double count it exists to prevent.) Owner can clear the source by SQL to re-open an order. Default per Q-B2-2.
   - **Everything else is overwritten as today** (the CSV is the authority and the owner started it): legacy NULL, `label_tag`, `billing_csv` (re-import), `not_required` (a CSV charge is evidence a label was bought; counted in a new `notRequiredOverridden` figure for the trace).
   - **New source per row:** a row that receives cost > 0 gets `'billing_csv'` (this is exactly `plan.sourceStampIds`; keep that array and assert equality in a test). A zeroed sibling whose old source is `label_tag` or `billing_csv` gets `null` (cost cleared, so the source goes with it: closes the F-B gap). A zeroed sibling with any other old source (NULL or `not_required`) keeps it.
   - Each update object gains `postage_source` (the exact value to write: string or `null`) and `old_postage_source` (string or `null`), in addition to the existing four keys. Values are only from the fixed set or null, so they are safe in the Sandbox modal.
   - `unchangedCount` counts a row only when both cost **and** source are unchanged. A re-import of an applied CSV is still all-unchanged (idempotence test).
3. **`buildBillingRollbackCsv`** (`:2039-2051`): append two columns `old_postage_source,new_postage_source` after the existing four, so existing column positions do not move. Source cells go through the same text guard.
4. **Commit** (`system-tools-module.js:2561-2564`): `.update({ actual_shipping_cost: updateObj.actual_shipping_cost, postage_source: updateObj.postage_source })`. This is the **only client write of `postage_source`**. Keep the rollback-CSV-before-first-write order (`:2554`), stop-on-first-error, success totals and `window.loadData(true)` (`:2579`).
5. **Trace lines** (via `billingTrace`, text only): extend `:2523` with "N rows will be marked as Billing CSV"; add a protected-skipped report (up to 25 lines, same `billingTraceList`) and a "N no-label markers overridden" line. If **all** matched orders are protected-skipped, treat as the existing "nothing to write" path (alert plus trace), never a silent success.
6. Sandbox preview (test mode) now shows the two new columns, so the owner sees the source before committing.

### 3.8 Types and docs for B4b
- `types/types.ts` already has `postage_source` in Row/Insert/Update (`:1453`, `:1507`, `:1561`). **No change required.** Optional: narrow to the literal union. Skip unless the owner wants it.
- Master Reference (not in micro-commits, syncs at `/wind-down`): see section 11.

---

## 4. Webhook deploy and coordination with `feat/real-fees-and-exact-refunded-tax`

- **Recommendation: ship B4b first, as its own single owner-approved deploy ("v55").** The column already exists in production, so nothing here waits on a migration. The real-fees batch is still PLANNED (halted, needs its Step 0 spike, owner answers and a migration that is not applied), so it cannot go first.
- **Real-fees rebases on this.** When it resumes it must `git merge main`, take this batch's webhook precedence block as given, and then re-apply its own edits.
- **Overlapping webhook regions (live lines):** `dbShippingCost` and net recompute `:668-684` (real-fees E7 edits the same expression for fees), insert literal `:589-636` (real-fees adds `fee_source`, `refunded_tax`), update payload `:686-716`. To minimise conflict this plan: (a) adds **no key** to the insert literal, (b) replaces only the single `dbShippingCost` expression and adds the source assignment after `updatePayload` is built, (c) keeps all new logic inside the sentinel block. The real-fees plan's line references are stale; it must re-locate by text. It also has its own migration (`20261224000000_...`); the two migrations are independent files, and each deploy gate checks only the columns **that deploy writes**.
- **One deploy per batch.** Do **not** hold this deploy to bundle with real-fees: B4b only writes a column that exists today. If real-fees later needs the webhook, it is a second, separately approved deploy, and its pre-flight must confirm its own columns exist first.
- **Engine overlap:** none in the `engineParts` literal (this batch does not touch it). Helper-section edits (`neogleamz-engine.js:1936-2051`) are far from real-fees's engine regions.
- **Order of release (all safe in any order, recommended one):** (1) tests green; (2) `/ship-it` merges the client and webhook code to `main`; (3) owner yes, then read-only column check, then deploy v55 from `main`; (4) only after v55 is live, the owner runs any production importer commit. Reason: stamped rows are protected only once v55 is live. If the client ships first and the importer is used before the deploy, the old v54 would let a tag overwrite a stamped row exactly as it can today (no worse than now, but the protection would not yet exist).
- **K1 reminder:** the deployed function writes `postage_source`; the CHECK allows only the five values and the function only ever writes `'label_tag'` or `null`, so a CHECK failure is impossible by construction (a test asserts the only literal assigned to the column in `index.ts` is `'label_tag'` and `null`).
- **PostgREST schema cache:** the owner applied the DDL; PostgREST normally reloads on DDL, but if it did not, an insert carrying `postage_source` returns PGRST204 and every order write 5xxs. Pre-flight check (section 9, step C) proves the cache is current before deploy, and the deploy only adds the key on adopt/clear paths (so most orders never send it).

---

## 5. Security and platform constraints (apply to everything above)

- **XSS.** Only `element.innerHTML = window.safeHTML(x)` / `insertAdjacentHTML('pos', window.safeHTML(x))` for dynamic strings; never the `window.safeHTML ? ... : x` ternary; no `${}` of DB or CSV values into `innerHTML`/`outerHTML`; no `document.write` with data; no inline `onclick`/`onchange`. `window.safeHTML` sanitizes but does not escape, so untrusted strings use `textContent`/`innerText`. B4b adds **no** HTML sink: importer output goes through `billingTrace` (`innerText`); the new Sandbox columns hold only enum values or `null`; the hub line and Red Flagz subtext are set with `textContent` from **fixed templates** (the only dynamic parts are integers and the ISO date string produced by `parseDateParts`, which is matched by `/^\d{4}-\d{2}-\d{2}/` and rebuilt from regex groups, so it cannot carry markup). Run `node scripts/xss-audit.js` before and after and hand-review every new sink in `git diff` (the scanner only sees `${` on the sink's own line).
- **Print window / DOMPurify.** No print path is added or changed. (If a source column is ever added to the P&L print: assemble the string, `DOMPurify.sanitize` the body only, keep a static head, null-check `window.open`.)
- **RLS and privileges.** No change. `sales_ledger` keeps its single `authenticated_full_access` policy; the new column inherits it. The webhook writes with the service role (bypasses RLS by design; the CHECK is the value guard). The client writes the column only from the Sandbox importer, with values limited to `'billing_csv'`, `null`, or an echo of an allowed old value; no other client code writes it. Residual, unchanged: any authenticated user can edit cost (parent Q-E, sign-ups should stay disabled; reconfirm before merge).
- **Secrets.** No `.env` read, no new env var, no hardcoded credential. HMAC handling untouched.
- **Vanilla JS.** `let`/`const` only, no `var`, no framework, native DOM, Web Bluetooth not involved. The Deno function stays TypeScript. No `position:absolute` structure, no negative margins.
- **Data integrity rules (tested):** never regress a protected value (rows 10-16, 18, 20); never write the column from the client except the Sandbox importer; never stamp a source on a zero-cost row (except the explicit clear to NULL); integer cents for every comparison; the writes are idempotent (replaying the same event or CSV changes nothing).

---

## 6. B4f design: recurrence guard (no new column)

### 6.1 What it shows (honest wording)
The data has no "when was the cost recorded" field (section 1, B4h). The derivable fact is the **order date** of the newest order that has a label cost. Wording must not claim more:

- Red Flagz subtext, when the order count in scope is > 0 (existing rule: `n === 0` shows "None in this scope"): the existing sentence plus the aging sentence, one of:
  - lapsed: `Postage is missing, so net is overstated. Newest order with a label cost: 2026-05-26. 38 shipped orders since have none.` (singular "1 shipped order since has none")
  - never: `Postage is missing, so net is overstated. No order has a label cost on file yet.`
  - gaps only (missing orders exist but all are older than the newest costed order): the existing sentence plus `Newest order with a label cost: 2026-12-10.`
- STATZ hub line (only when lapsed or never; hidden otherwise): label `LABEL COSTS`, value `38 missing since 2026-05-26` (lapsed) or `None on file` (never); full sentence in the `title` tooltip.

### 6.2 Computation (pure, in `profit-forensicz-module.js`, exported as `ProfitForensicz.labelCostAging`)
`labelCostAging(journal)` over `journal.orders` (all time, **ignores the dialog's filters** on purpose: the guard is about the system, not the current view):
- `lastKey` = max `dateKey` (> 0) among orders with `basis.postage === 'Recorded'`; its `date` text is the displayed date. Undated orders (`dateKey` 0) never set it.
- `missingTotal` = count of orders with the `nolabel` flag; `missingSince` = those with `dateKey > lastKey` (strictly after; same-day orders are not "since").
- Returns `{ state, lastDate, missingSince, missingTotal }` where `state` is `'clear'` (`missingTotal` 0), `'never'` (`lastKey` 0 and `missingTotal` > 0), `'lapsed'` (`missingSince` > 0), else `'gaps'`.
- Orders marked `not_required` are not flagged, so they never count as missing (consistent with the engine).
- Memoized on the journal object (one pass over orders; the journal itself is already memoized per `processedSalesDB`).

### 6.3 Surfaces and justification
1. **Red Flagz subtext (always included).** `renderFlags` (`profit-forensicz-module.js:909-929`, `nolabel` text at `:914`) already writes `.pf-rsub` via `textContent`. No new DOM, no Mermaid change, no nomenclature change.
2. **STATZ hub line (recommended, separable commit).** Why include it: the lapse ran from June to December unnoticed because the only place it surfaced is a dialog the owner has to open; a guard nobody sees does not guard. The hub card is the first screen. Cost: one new element, a Mermaid node and nomenclature registration (below). If the owner prefers the smallest change, drop only the `feat(statz): hub label-cost line` commit; surface 1 stays.
   - Markup (static, in the STATZ `hub-kpi-grid` after the COGS row, `index.html:2281`): a non-interactive `.kpi-row` (no `data-click`, no `role="button"`, no `tabindex`) with ids `statStatzLabelRow` (the row) and `statStatzLabelNote` (the value `<strong>`), row initially `style="display:none;"`. Visibility is toggled with `style.display`, **not** the `hidden` attribute, because `.kpi-row` sets `display:flex` and would override `hidden`. No new CSS class, no inline handler.
   - Painter `paintLabelCostAging(journal, errorMessage)` in the PF module, called from the idle build (`scheduleIdleBuild` `run`, `:557`) after `getJournal()` succeeds, and from its `catch`. It is null-safe if the elements are absent (tests, other pages). Text via `textContent` and `title` via `setAttribute`, fixed templates only.
   - The existing `neogleamz:processed-sales` event already triggers the idle build after every import, tag-driven realtime update and `loadData`, so the line updates with no refresh.
3. **Not chosen:** a toast or banner (new surface, noisy); a separate column (rejected, B4h); changing `syncStatzStats` (would couple the engine to the journal).

### 6.4 Four states
| Surface | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Red Flagz `nolabel` subtext | existing dialog build status | existing in-dialog status plus fallback tiles; if aging cannot be computed the original sentence shows unchanged | `n === 0`: "None in this scope" (existing) | sentence with date and count |
| Hub line | row stays hidden until the first journal build finishes (no misleading text) | build failure: row shows `Check unavailable` with a tooltip "The label-cost check could not run. Open PROFIT FORENSICZ for details." (a silent guard is the original disease) | `clear` or `gaps`: row hidden | `lapsed` or `never`: row shown with the text above |
| Importer (B4b) | existing `setSysProgress` and trace lines | red trace line naming the cause; stop-on-first-error with rows-written count; fallback is rollback CSV plus idempotent re-import | "No shipping charges..." existing messages plus the new "all matched orders are protected" message | summary line with matched, written, marked Billing CSV, protected-skipped, not in ledger |

### 6.5 Mermaid and registration (only if the hub line ships)
- Add to the Master Reference Mermaid blueprint (REVENUEZ HUB subgraph, near `RV_Analyticz` `:134`/`ProfitForensiczModal` `:139`) a passive node, for example `HubLabelNote["STATZ hub passive line<br>DOM: statStatzLabelRow / statStatzLabelNote<br>Read-only: newest order with a label cost + shipped orders since without one"]` linked from the STATZ hub. Same task, as CLAUDE.md requires.
- Nomenclature: both ids are referenced by JS (`getElementById`), so the dead-emitter rules stay satisfied. Run `node scripts/nomenclature-audit.js --warn`; avoid `Bridge`, camelCase `Prod`, `Salez`, `Nexl` in any new identifier. Do not hand-edit `scripts/nomenclature-baseline.json` (shrink-only ratchet); regenerate the dictionary only if the audit says it is stale.
- Close buttons: none added. Tap zones: no new control.

### 6.6 UI mutex and zero-refresh
- **Mutex:** B4b/B4f add **no** new database-mutation button. The existing commit button `btnSandboxSync` is locked in `window.commitSandboxImport` (`system-tools-module.js:1143-1156`); the file input already has the in-flight guard (`billingUploadInFlight`). Any future mutation button (B4e) must use `window.executeWithButtonAction('btnId','LOADING...','✅ SAVED', async () => {...})`.
- **Zero-refresh after the importer commit:** the existing `window.loadData(true)` (`:2579`) reaches `renderSalesTable()`, which dispatches `neogleamz:processed-sales` (re-verify at implement time that the `loadData` call site, `index.html:~5340`, is not inside a `!silentUpdate` branch). That repaints ORDERZ/STATZ hub values, re-runs the idle journal build (repainting the new hub line) and re-renders the open PF dialog (Red Flagz subtext, X-Ray source text). If it does not reach it, call `renderSalesTable()` explicitly after `loadData`. Webhook-driven changes arrive through the existing realtime queue and the same event.

---

## 7. Tests (Jest; run `npm test`, `npx eslint .`, `node scripts/xss-audit.js`)

### 7.1 `tests/webhook-label-tags.test.js` (extend; sentinel-extraction pattern)
- Extend `loadParser` strip regex to `string|number|any` (optional `[]`); add `loadPrecedence()` that extracts `// --- LABEL POSTAGE PRECEDENCE (BEGIN/END) ---` once, evaluates it and returns the three functions. Assert the block exists exactly once, is self-contained (no `import`, `Deno.`, `supabase.`, `parseFloat(` is allowed only inside the block's cents conversion: assert the exact allowed form instead of a blanket ban), and that the parser block is byte-for-byte untouched except for being preceded by the new block (guard: parser tests still pass).
- **Change on purpose:** replace the "index.ts never mentions postage_source" test (`:107-110`) with: the only values ever assigned to `postage_source` in `index.ts` are `'label_tag'` and `null` (regex over the file); `ledgerRows.push({...})` literal contains **no** `postage_source` key. The exact insert-key test (`:112-126`) **stays as is** (design step 5 keeps the literal unchanged); if real-fees later adds keys it updates the list itself.
- **Decision table fixtures** (one test per row of section 3.3, rows 1-21): build `existingRows` with `{id, actual_shipping_cost, postage_source, line_item_id}`, call `resolveOrderPostage` then `postageForRow` for each incoming row and assert the exact `{cents, source}`: including multi-row orders, tag on a different row than the stored `label_tag` (row 9: old row `{cents:0, source:null}`), a protected row plus a tag (row 10: every row keeps its own cents, source `undefined`), insert into a protected order (row 18: cents 0), `not_required` (row 5, warn text), the mixed shape (row 16), and an unrecognised source string treated as protected.
- Property check: for every fixture, the sum of resulting row cents over the order equals either the original total (keep/idle) or `T` (adopt); never both (no double count).
- Idempotence: apply the result, rebuild `existingRows` from it, re-run with the same `T`: identical result.
- Ghost rule: `ghostPostage` for `label_tag`, cost 0, `billing_csv` cost>0, NULL cost>0.
- Float safety: `4.55`, `0.1+0.2`-style stored costs compare equal in cents.

### 7.2 `tests/billing-import.test.js` (change and extend)
- **Change on purpose:** `:148` exact update keys now include `postage_source` and `old_postage_source`; `:146-147` "no postage_source key" becomes "keys present with the expected values"; `:236` select string becomes `'id, order_id, actual_shipping_cost, postage_source'`; `:284-299` rollback header and rows gain the two source columns (assert source cells are quote-guarded like the other text cells); `:318` (`postage_source\s*:` forbidden in the importer block) becomes a **positive** guard: the importer block writes `postage_source` only inside the one `.update({ actual_shipping_cost..., postage_source: updateObj.postage_source })` call; `:324` keeps "rollback download before the update", with the `.indexOf(".update({ actual_shipping_cost")` anchor adjusted to the new text.
- New plan-builder fixtures: cost>0 rows get `'billing_csv'` and `sourceStampIds` equals exactly those ids; zeroed sibling with old `label_tag` gets `null` source, with old `billing_csv` gets `null`, with old `not_required` or NULL keeps it; manual/etsy_statement/unrecognised order is skipped entirely and reported in `protectedSkipped` (no partial skip: a mixed-source order is skipped as a whole); legacy NULL cost and `label_tag` and `not_required` orders are overwritten; re-import after apply is all-unchanged (cost and source); deterministic for any input order; `totalCents` and `matchedOrders` exclude skipped orders; every written source is in `{'billing_csv', null, old}`.
- Dry-run path still issues reads only; the Sandbox update objects contain only enum strings or null in the source fields.

### 7.3 `tests/profit-journal.test.js` (extend)
- `labelCostAging` fixtures using the existing `FX`/`line()` helpers with chosen `sale_date`s: lapsed (costed order 2026-03-01, two uncosted shipped orders 2026-03-10 and 2026-03-20: `missingSince` 2, last date `2026-03-01`); never; gaps only; clear; same-day order not counted as "since"; undated order never sets `lastKey`; `not_required` orders not counted; unfulfilled order not counted; permutation invariance (shuffled rows give the same result); the numbers equal `summary.flagCounts.nolabel` for `missingTotal`.
- DOM: add `<div class="kpi-row" id="statStatzLabelRow" style="display:none"><span>Label costs</span><strong id="statStatzLabelNote">--</strong></div>` to the test body (line `:23`); after a processed-sales event and the idle build, assert row visible and exact text for lapsed and never, hidden for clear and gaps, `textContent`-only (a hostile `sale_date` string such as `<img onerror>` never produces a date because `parseDateParts` rejects it; assert `statStatzLabelRow.innerHTML` has no `<img`), error path text on a forced build failure, and no throw when the elements are absent.
- Red Flagz subtext: dialog open with lapsed data shows the extended sentence; `n === 0` still shows "None in this scope"; the original sentence is intact when the state is `clear`.
- Regression: every existing assertion in the file stays green and unmodified (the 19-column CSV header at `:361` already includes `postage_source`; `:1024-1126` pins the source text). All Net values unchanged to the cent.
- Source self-check test (existing xss self-check on the module source) stays green: no `innerHTML` in the new code, no `var`.

### 7.4 Suites that must pass untouched
`forensic-engine`, `sales-engine`, `math-engine`, `ledger-paging`, `ui-button-states`, `backup-schema`, `orderz-ledger-visibility`, `precommit-version-scope`.

---

## 8. Ordered micro-commit steps

Branch work stays on `feat/label-cost-source`; run `git merge main` first (real-fees runs in parallel). Stage only the listed files per commit. Reference and Bucket List stay out of per-task commits (ledger exemption). Scratch scripts go in `scratch/`.

| # | Commit | Files | Gate |
|---|---|---|---|
| 0 | `chore: baseline` run `node scripts/xss-audit.js`, `npm test`, `npx eslint .` and record counts | none | - |
| 1 | `test(postage): precedence table, importer source and aging fixtures (failing)` | the three test files | - |
| 2 | `feat(webhook): order-level postage precedence and source stamping` (section 3.5) | `supabase/functions/shopify-webhook/index.ts`, `tests/webhook-label-tags.test.js` | tests green; **not deployed** |
| 3 | `feat(billing): stamp billing_csv, protect manual and Etsy orders, source in rollback CSV` (section 3.7) | `assets/js/neogleamz-engine.js`, `assets/js/system-tools-module.js`, `tests/billing-import.test.js` | tests green |
| 4 | `feat(forensicz): label-cost aging on the no-label flag` (section 6.3 item 1, `labelCostAging`, export) | `assets/js/profit-forensicz-module.js`, `tests/profit-journal.test.js` | tests green |
| 5 | `feat(statz): hub label-cost line` (section 6.3 item 2; **droppable**) | `index.html`, `assets/js/profit-forensicz-module.js`, `tests/profit-journal.test.js` | `xss-audit`, `nomenclature-audit --warn` |
| 6 | Post-implementation validation swarm (xss-validator, test-lint-runner, test-guide-generator), then `/ship-it` | - | all clean or explicitly accepted |
| G | **Deploy gate** (section 9): read-only checks, then deploy v55 | none | owner yes |
| 7 | `/wind-down`: Master Reference and ledger sync | `tools/SK8Lytz_App_Master_Reference.md` (+ ledger) | after ship |

`types/types.ts` is verified, not edited. Verification receipts to show after commits 2-5: test counts, `xss-audit` before/after, grep proof that the only `postage_source` assignments are the listed ones.

**Rollback:** `git revert` the commits (client is served from `main`); redeploy the previous function version (v54 source, `git show <v54 commit>:supabase/functions/shopify-webhook/index.ts`) with the same deploy command after an owner yes. Stamped sources already in the table are harmless to leave: nullable, unread by anything that is reverted, and the engine/PF read-side from Batch 1 is unaffected. The importer rollback CSV (old cost and old source per row) restores any bad import with a reviewed owner-run UPDATE. The column and CHECK stay.

---

## 9. OWNER CHECKLIST (plain English)

You do not run anything. Claude does the work; you say yes at the points below.

**What this batch changes, in one breath:** from now on the system remembers where each postage number came from, and a typed tag can no longer overwrite a real invoice amount. It also adds a warning that tells you, in plain words, when label costs stopped being recorded.

**You will be asked to say "yes" to:**
1. **The plan itself.** Nothing is written until you approve it (or tell Claude which questions in section 10 to answer differently).
2. **"Check the live setup (read only)."** Claude looks, never changes: that the new column is there and still has the five allowed values, that no row has an unexpected value, and that the database's API knows the column (a stale API is the one thing that could make every order fail to save after the deploy). Optionally Claude asks the API to reload its list of columns; that is harmless.
3. **"Update the live order-intake function (v55)."** This is the deploy. It is the only step that touches your live Shopify order flow. If anything looks wrong afterward, Claude puts v54 back the same way, and nothing already saved is lost.
4. **(Later, not in this batch)** importing your Billing CSVs, which stays parked until you send the files.

**What Claude does without asking (code only, in the repo):** writes and tests the changes on the `feat/label-cost-source` branch, runs the security scan and the tests, and merges to `main` through the normal ship step. Merging does not touch your live order intake; only step 3 does.

**What to look at afterwards (a few minutes):**
- **Shopify Admin:** pick a recent order and add the tag `Label: 4.55`. In STATZ, open PROFIT FORENSICZ, find that order in the ledger, open its ORDER X-RAY: the postage line should say "Label cost on file · Source: Shopify order tag". Change the tag to `Label: 5.55`: the number changes. (Use a small test order or remove the tag afterwards. Remove tags you added so your books stay clean.)
- **Protection test (optional, only if you agree to touch an old order):** an older order that already has a postage number: add a tag that disagrees, such as `Label: 1.11`. The stored number must not change. Remove the tag afterwards.
- **STATZ hub card:** a new small line "LABEL COSTS" appears only while shipped orders have no label cost recorded, for example "38 missing since 2026-05-26". Hover for the full sentence.
- **PROFIT FORENSICZ, RED FLAGZ:** "Shipped with no label cost" now also tells you the newest order that has a label cost.
- **Importer (CEO dashboard, SHOPIFY BILLING CSV):** a harmless check is INGEST TEST FILE with any small CSV you have; the preview table now shows two new columns for where the number came from. The real production import is verified the first time you use it for the backfill.

**Fine print in plain words:** the "last label cost" date is the **order date** of the newest order that has a label cost, not the day you typed it (the system does not store that day). If you want the true entry day, say so; it needs one more column and is a separate small change.

---

## 10. Owner questions (each with a proposed default; defaults are reversible assumptions)

| # | Question | Default |
|---|---|---|
| Q-B2-1 | Scope of this pass | B4b + B4f together as separate commit groups; deploy v55 once. |
| Q-B2-2 | Billing importer meeting an order whose postage was entered by hand (`manual`) or from an Etsy statement: overwrite or skip? | **Skip and report** the whole order; you can clear the source with SQL to re-open it. Orders with a typed tag, an old CSV, no recorded source, or "no label needed" are overwritten (the invoice is the authority). |
| Q-B2-3 | A line is removed from a Shopify order and that line held a protected or older postage number: zero it (literal original brief) or keep it? | **Keep it** (removing a line does not un-buy the label; deleting an invoice number is irreversible; the cancelled row is already ignored in Net, and the order will show as "no label cost" so you can re-home it). |
| Q-B2-4 | A tag that **agrees** with an older stored postage number: mark that number as "from a tag"? | **No.** Leave it unmarked; only the parked backfill (B4c) stamps older numbers, because a matching tag does not prove where the number came from. |
| Q-B2-5 | Add the STATZ hub line (new element), or Red Flagz text only? | **Hub line + Red Flagz text** (the dialog alone would not have caught a lapse). Dropping the hub line is a one-commit removal. |
| Q-B2-6 | When should the hub line appear: any shipped order since the last costed one, or only after a grace period (for example 7 days)? | **Any** (no grace). If it turns out noisy in the month before your CSV, add a grace window. |
| Q-B2-7 | "Newest order with a label cost" wording (no new column), or add a "recorded on" date column? | **Wording only, no column.** (B4h if you want the true entry date.) |
| Q-B2-8 | Full backup restore may carry the postage source with the rest of a row. Accept or guard? | **Accept** (a restore is whole-database and authoritative); documented. |
| Q-B2-9 | Accept the tiny read-then-write race between a webhook event and an importer commit? | **Accept**; importer is idempotent, rollback CSV exists (section 3.6). |
| Q-B2-10 | Order of releases with the real-fees batch | **This batch first** (the column exists today); real-fees rebases on it and gets its own later deploy. |
| Q-B2-11 | Confirm sign-ups on the production project are still disabled (any logged-in user can edit cost). | Treat as unconfirmed; please confirm before merge. |

---

## 11. Master Reference and docs (same task; synced at `/wind-down`, not in micro-commits)

`tools/SK8Lytz_App_Master_Reference.md` (re-read the file first; it has had parallel edits):
- `## Database Schemas`, `sales_ledger` bullet (`:534`): add who writes `postage_source` (webhook: `label_tag` or clear; importer: `billing_csv` or clear; restore: passenger), the order-level precedence summary and that legacy NULL is protected from a tag.
- **Shopify Tag Parsing Logic** (`:681-682`): replace "a tag cost > 0 replaces the stored value" with the new rule; note the no-active-row limitation (row 21).
- **Financial Idempotency** (`:689-690`): a tag never overwrites a `billing_csv`, `manual`, `etsy_statement` or legacy cost; zero never overwrites; ghost rule.
- **Label Cost Limitation** (`:697`): importer now stamps and protects; backfill parked; Etsy gap remains.
- Fifth-writer note (backup restore) and the aging-line definition ("order date, not entry date").
- **Mermaid:** the passive hub-line node (section 6.5) only if commit 5 ships. No other button, modal or element is created, moved or deleted.
- Master Reference "Database Schemas" needs **no schema change** this batch (no DDL), only the documentation above.

---

## 12. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | v55 deployed while PostgREST has a stale column list: orders fail to save | read-only check plus optional schema reload before deploy; key only sent on adopt/clear paths; instant rollback to v54 |
| R2 | A decision-table bug lets a tag overwrite protected cost or double counts | pure functions, 21-row fixture suite, sum-invariant and idempotence tests, exact key assertions |
| R3 | Insert branch double count when a line is added | row 18, tested; net adjusted |
| R4 | Real-fees merge conflict in the same webhook lines | no insert-literal key, minimal expression replacement, logic in sentinel block, this batch merges first |
| R5 | Importer skips more orders than expected because of source values | `protectedSkipped` is reported with counts and ids; Q-B2-2 default is explicit |
| R6 | Hub line is noisy or misread as an entry date | exact wording, tooltip, Q-B2-6/7 |
| R7 | Webhook race with importer | accepted, section 3.6 |
| R8 | Backup restore writes `''` into the source | check at implement time (section 2.3); loud failure, not silent |
| R9 | `kpi-row:hover` styling makes the passive line look clickable | cosmetic; the whole hub card is already clickable; no handler on the row |
| R10 | Same-day ties around "since" | strictly-after rule, documented and tested |

---

## 13. Forward roadmap

| Batch | Scope | Depends on |
|---|---|---|
| **B4c** | Owner-supplied Billing CSVs: sandbox, review, commit, rollback CSV, BACKFILL click, legacy source stamping (G3 preview-first SQL with parse-and-compare, not prefix matching), flagged-count and Net delta reported against the ADR estimate (about $364, an estimate) | owner CSVs; this batch live |
| **B4d** | Etsy/eBay/TikTok statement importer, fail-closed on unknown headers, writes `etsy_statement` | sample statement; Q-2 |
| **B4e** | Per-order "Set label cost / Mark no label needed": the only writer of `manual` and `not_required`; new ids, delegator tokens, `executeWithButtonAction`, Mermaid, nomenclature | owner Q-7 |
| **B4g** | Optional Shopify label-cost API spike | owner decision |
| **B4h** | `postage_recorded_at` column (webhook and importer write it) so the guard can say "recorded on" | owner Q-B2-7 |
| **B4i** | Conditional-update hardening for the webhook race (single RPC or compare-and-set) | only if the race is ever observed |
| **Cross** | A `sales_orders` header table would remove the first-row and pooling heuristics; a real importable webhook module for tests | parent roadmap B9 |

---

## 14. Files Touched

- supabase/functions/shopify-webhook/index.ts (new precedence sentinel block; per-row application in the retry loop for insert and update; ghost cancel; deploy is a separate owner-approved step)
- assets/js/neogleamz-engine.js (`buildBillingImportPlan`, `fetchBillingLedgerRows` select, `buildBillingRollbackCsv`; no `engineParts` change)
- assets/js/system-tools-module.js (importer commit write of `postage_source`; trace lines; no change to backup restore)
- assets/js/profit-forensicz-module.js (`labelCostAging`, `nolabel` subtext, hub painter, export)
- index.html (one passive hub row; commit 5 only; droppable)
- tests/webhook-label-tags.test.js
- tests/billing-import.test.js
- tests/profit-journal.test.js
- tools/SK8Lytz_App_Master_Reference.md (docs and Mermaid node; synced at `/wind-down`, not in micro-commits)
- tools/SK8Lytz_Bucket_List.md (ledger sync at `/wind-down`; pull `main` first, re-read before editing)

**Verified, not edited:** types/types.ts (already has `postage_source`), supabase/migrations/20261224010000_add_sales_ledger_postage_source.sql (applied), assets/js/sales-module.js, assets/js/analytics-module.js, assets/js/system-event-delegator.js, scripts/backfill-shopify-operational-data.js, supabase/functions/shopify-force-sync/index.ts.

**Not touched by design:** `.env*`, `.git/hooks`, `scripts/nomenclature-baseline.json` (shrink-only), any RLS policy or grant.
