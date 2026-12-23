# Implementation Plan — PROFIT FORENSICZ (STATZ Profit Breakdown)

- **Branch:** `feat/statz-profit-forensicz` · **Priority:** 🟠 P1 · **Target:** `main` (no active epic applies)
- **Status:** Planned. **HALT for owner approval before any code is written** (CLAUDE.md planning gate), and resolve the blocking decisions in §2 first.
- **Source ADR:** [docs/architecture/statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md) (defect register D1–D19, design decisions DR-1…DR-15, validator findings)
- **Prototype (private, synthetic data):** https://claude.ai/artifact/MbtXzFuk9v4QeQtArGy5sc
- **Discovery Mode:** declared for §5.7 (real gateway-fee capture). It is not documented in the Master Reference; steps there are logical deduction until verified against the Shopify API docs.
- **Swarm note:** the touch map below came from the whiteboard validators. `/bucketlist` must still run the pre-task swarm (`explore-mapper`, `implementation-planner`, `security-scout`) and the post-task swarm (`xss-validator`, `test-lint-runner`, `test-guide-generator`) before committing.

## 1. Objective & scope

Make every number on the REVENUEZ → STATZ hub card explainable to the penny, with an order-level ledger, a per-order X-Ray, and red flags for data problems.

- **In scope (one branch, two commit groups, shipped together):** Phase 0 *truth fixes* (§4) and Phase 1 *PROFIT FORENSICZ MVP* (§5).
- **Out of scope (log separately later):** Phase 2 (search operators, group-by pivots beyond MVP, STATZ-pane compact bridge and monthly trends, repointing ACTUAL NET, real fee sources) and Phase 3 (`sales_orders` header table, server view, period comparison). The PDF-link scheme check (ADR §3.2) is its own ledger item.
- **Owner-locked rules (2026-12-23):** (1) sales tax excluded from Gross, fee base keeps tax; (2) COGS frozen at sale; (3) net per unit = net ÷ units sold; (4) fees from actual gateway data only where trusted, otherwise Estimated and badged.
- **Option:** Phase 0 may be split into its own branch at `/bucketlist` time if smaller merges are preferred.

## 2. Blocking decisions (owner must answer before execution)

| ID | Question | Default if unanswered |
|---|---|---|
| D-A | Rename "Pure Net Margin" to "Net Profit" (margin % moves under the tile)? | Yes |
| D-B | Units: 82 kept (Standard + Exchange Replacement) or 86 (`isRealSale`, counts exchange donors too)? | 82 |
| D-C | Real eBay fee rate (final value + promoted + per-order). It drives 72% of fees. | Keep 23.88%, badged Estimated |
| D-D | Why were label costs not recorded after 2026-06-05 (Label tag habit? Billing CSV import)? Fix at the source, then backfill. | No postage guess in the UI |
| D-E | Re-confirm production sign-ups are still disabled (2026-06-17). Any authenticated account reads all financial rows. | Block the CSV export until confirmed |
| D-F | D19 inferred engine behaviors (refund-loss lines zeroed with no refund, #1041/#1014; exchange replacement at list price, #1017; donor label counted twice, #1019): confirm or correct. | No behavior change; flag only |
| D-G | How should a Shopify partial refund be modeled: keep the line and deduct the refund (customer kept the item), or void the line like the existing "Partial Refund" dropdown type? The webhook emits an unhandled `'Refund'` type today. | Keep line, deduct refund |
| D-H | How much of a refund is sales tax (needed so Gross ex-tax stays exact)? | Pro-rata by tax ÷ charges on the order |

Re-derive the ADR's projected values (Gross ex-tax $6,003.38, Net $3,727.41, Return on COGS 264.9%, Net/unit $45.46 on 82 units) after P0.7 and the owner's answers; P0.7 can move Gross by up to $7.40 (order #1014).

## 3. Preconditions & constraints

- Vanilla JS only; no framework, no build step; Web Bluetooth untouched; flexbox/`clamp()` layouts, no `position:absolute` structural hacks or negative margins.
- The Master Reference contradicts live code in two places (§10.B describes payout-based fees the client never runs; §10.C says snapshot COGS and gives a formula that multiplies a line total by qty). The owner's decisions resolve the first; both Reference sections are corrected in P0.9.
- **No schema or RLS change in Phase 0–1.** Every column needed already exists on `sales_ledger`. If implementation discovers otherwise, update "Database Schemas" in the Master Reference in the same task.
- Webhook deploys must use `--no-verify-jwt` (Master Reference §7.A). Agents must not deploy or run data writes without explicit owner approval.

## 4. Phase 0 — Truth fixes (commit group 1)

| ID | Change | Where | Acceptance |
|---|---|---|---|
| P0.1 | **Snapshot-first COGS.** `lineCogs = cogs_at_sale > 0 ? cogs_at_sale : getEngineTrueCogs(recipe) × qty`. `cogs_at_sale` is already a line total (webhook, backfill and cell edit all write line totals), so never multiply the snapshot by qty. Keep the existing type-based zeroing rules. Emit `cogsBasis` (`Snapshot` / `Live fallback`). | `neogleamz-engine.js` ~315 | Changing a recipe cost does not change net for snapshot rows (test); Σ COGS reports snapshot vs fallback split. |
| P0.2 | **Gross ex-tax.** Add `taxCollected` per capture row and `totals.taxCollected`, `totals.grossExTax`. Keep `captured` (customer charges) for consumers that need it. Fee base is unchanged (includes tax). Refund tax split per D-H. | `neogleamz-engine.js` 436–450; `sales-module.js` 837–878 | `charges − refunds − tax = gross` in integer cents; hub Gross equals `grossExTax`. |
| P0.3 | **Units kept.** `totals.units` counts Standard + Exchange Replacement qty (per D-B). | `sales-module.js` 860–861 | Units equals the agreed number; Net/unit = net ÷ units. |
| P0.4 | **Hub card math and labels.** `syncStatzStats` paints Gross ex-tax, Net, Return on COGS, Net per Unit Sold, COGS. Relabel the five rows (D-A). Hub COGS row gets `data-kpi-id="statRevenuezCogs"`; the STATZ-pane "Raw Component Value" card becomes "Raw Parts On Hand" and keeps `statRevenuezRaw`. STATZ-pane "All-Time Captured (Gross)" becomes "All-Time Customer Charges". | `neogleamz-engine.js` 972–984; `index.html` 2276–2280, 2328, 2336; `analytics-module.js` ~69 | Labels match the ADR table; no row opens a report with a different total. |
| P0.5 | **Webhook net without tax; partial refunds recorded.** Remove `+ rowTax` from `net_profit` (two places). Store `refunded_amount` on the capture row for partially refunded orders (engine takes the max across rows). Map the `'Refund'` type per D-G. | `shopify-webhook/index.ts` ~533, ~624, ~493, ~517 | Unit/fixture test of the net formula; redeploy with `--no-verify-jwt` after approval. |
| P0.6 | **Payout data hygiene.** The backfill script must write order-level payout and refund to the capture row only. One-time repair of the 6 orders with duplicated payouts (#1020, #1019, #1017, #1006, #1003, #1001): read-only preview first, export previous values, run only after owner approval. `actual_payout` stays an estimate and is never mapped to `dbActualPayout` (it would double-count). | `scripts/backfill-shopify-operational-data.js` ~218, 255–262 | Preview lists exactly the affected rows; rollback CSV saved. |
| P0.7 | **Deterministic carrier row.** The row that carries order shipping/tax is the first revenue-bearing, non-cost-only fulfilled row by (`line_item_id`, `id`), not DB return order. No fees or refund concessions on all-IGNORE orders. | `neogleamz-engine.js` 302–308, 407–416, 433, 446–450 | Permuting input row order never changes outputs (test); IGNORE-only orders net $0.00. |
| P0.8 | **Stop overwriting snapshots.** `backfillFinancials` fills `cogs_at_sale` only where null/0. `updateSaleType` stops writing `cogs_at_sale`; `updateSaleCell` re-snapshots only when `qty_sold` or recipe changes. Sandbox stops re-multiplying the snapshot by qty. | `analytics-module.js` 339–343; `sales-module.js` 478–485, 980–987, 1052–1063, 1211 | A type-only edit leaves `cogs_at_sale` untouched; Sandbox COGS equals the ledger. |
| P0.9 | **Load all rows.** Page `loadData` with `.range()` in 1,000-row pages until a short page, ordered by `sale_date desc, id desc` for stability (precedent: `sales-module.js` ~2576). Per-recipe COGS cache scoped to one engine pass. | `index.html` 4702–4712; `neogleamz-engine.js` | 2,500-row mock returns all rows once; same order every run. |
| P0.10 | **Docs.** Correct Master Reference §10.B and §10.C (line-total convention) and the STATZ pane description. | `tools/SK8Lytz_App_Master_Reference.md` | Reference matches shipped code. |
| P0.11 | **Tests.** Extend engine tests for P0.1–P0.3, P0.7, P0.8 and the `'Refund'` handling. | `tests/sales-engine.test.js` | `npm test` green; new cases fail on old code. |

## 5. Phase 1 — PROFIT FORENSICZ MVP (commit group 2)

### 5.1 Journal module (`assets/js/profit-forensicz-module.js`, new, loaded after `kpi-reports-module.js` in `index.html` ~6195)
- `window.buildProfitJournal(processedRows)` returns `{ orders, entries, summary }`. Pure and read-only: it never mutates engine rows and never calls the engine.
- Entries are `{ orderIdx, bucket, cents, basis, note }` in **integer cents** (round half away from zero). Buckets: `PRODUCT_SALES`, `DISCOUNTS`, `SHIPPING_COLLECTED`, `TAX_COLLECTED`, `TAX_PASSTHROUGH`, `REFUNDS`, `EXCHANGE_CREDIT`, `PROCESSING_FEES`, `LABEL_POSTAGE`, `COGS`, `RESIDUAL`. Basis: fees `Estimated` (or `Gateway` only when a verified source field exists; none today), postage `Label tag` / `Billing CSV` / `Missing`, COGS `Snapshot` / `Live fallback`.
- Invariant per order: Σ entries = engine net in cents; non-zero becomes a `RESIDUAL` entry and a red flag, never silently absorbed.
- Memoize in a `WeakMap` keyed on the `window.processedSalesDB` array (a new array each engine run). `sales-module.js` dispatches `neogleamz:processed-sales` right after it assigns `processedSalesDB` (~878); the open dialog re-renders on it, preserving focus and scroll. Idle pre-build via `requestIdleCallback({ timeout: 2000 })` with a `setTimeout` fallback.
- Each order gets a precomputed lowercase search blob (fields joined by `\u0001`).

### 5.2 Dialog and layout
- `<dialog id="profitForensiczModal">` opened with `showModal()` (Chrome 120+ baseline). Escape uses the `cancel` event: step back drawer → search → dialog. Focus goes to the active lens tab on open and returns to the triggering hub row on close.
- Layout: header (headline per $100 customers paid, Export CSV, Close) → scope row (date presets All time / YTD / 90 days / 30 days, search, count, breadcrumb, Clear all) → five lens tiles → formula receipt → Penny Bridge beside Red Flagz → Order Ledger with the X-Ray drawer as a flex sibling.
- Flexbox/grid with `clamp()`/`min()`; ≥48px tap targets; ≤600px the drawer becomes a full-screen sheet and bridge rows stack to two lines.
- Styles are scoped under `#profitForensiczModal`; no new global utility classes. Colors come from existing app tokens plus scoped `--pf-*` tokens for the bridge. The prototype's palette (totals neutral, net teal, money-out orange, money-in blue, pass-through slate) passed the dataviz validator against `#ffffff` / `#1e293b`; **re-run `validate_palette.js --surface <actual panel color>` for both themes during implementation**, because the app's panel tokens differ from the validator's defaults.
- Typography follows the app (body Righteous, monospace numerals per existing usage), not the prototype's review-only stack.
- Close buttons: the word "Close", red and bordered (`.modal-close-btn`, `index.html` ~1132); the drawer's says "Close X-Ray". Never ✕/×.

### 5.3 Components
- **Lens tiles** (`role=tab`, arrow-key navigation) with a **formula receipt** whose operands are buttons that set the focus bucket.
- **Penny Bridge:** DOM rows, each ≥48px, built from integer cents. Rows: customer charges → refunds → sales tax (pass-through) → **gross ex-tax** → fees → postage → COGS → **net**. Sign is never color-only (−/+/= glyphs and text). Residual chip reads "✓ Residual $0.00" or shows a red Unexplained step. Integrity pill is two-part: "Closes to the cent n/N" and "Actual inputs n/N".
- **Scope vs focus:** date range, search and Red Flagz re-scope *everything*; clicking a bridge cost only sorts the ledger by it, highlights the column and dims zero rows. The totals row always equals the bridge.
- **Red Flagz (MVP):** lost money, doesn't reconcile, shipped with no label cost, fees are estimates.
- **Order Ledger:** sticky header with sort buttons (`aria-sort`), one row per order, sticky totals row. Rows ≤1,000 render in one pass via a `<template>` clone into a `DocumentFragment`; above 1,000, 200-row pages via an `IntersectionObserver` sentinel (precedent `socialz-module.js` ~34). Sort index arrays on precomputed keys with a cached `Intl.Collator`.
- **Order X-Ray drawer:** mini bridge, line items with cost-basis badge, "Where each dollar came from" journal with source badges, residual check, flags, ‹ Prev / Next ›, Close X-Ray, **Open in Sandbox**, Copy summary. Because a top-layer `<dialog>` sits above the Sandbox (z-index 10010, not a dialog), Open in Sandbox must close this dialog first (state kept in memory), call `openSandboxForOrder`, and re-open on the same order when the Sandbox closes.
- **Headline per $100:** largest-remainder rounding so the parts add to exactly $100.00.
- **Search:** debounce 150 ms; plain text plus an allowlisted operator set (`net:`, `type:`, `ch:`, `state:`, `month:`, `fees:` and similar numeric/text fields); never builds a `RegExp` from input.
- **Persistence:** `localStorage` key `sk8lytz_forensicz_v1` for `{ lens, sort, groupBy }`, wrapped in try/catch and validated against allowlists. Deep links from the hub always open All time with no filters.
- **Four states (all components):** Loading ("Reconciling N rows…" only if >150 ms, `aria-busy`), Error (banner via `textContent`, fall back to `salesEngineTotals`, Retry), Empty ("No orders match this scope" + Clear all), Success (plus a "Reconciled with estimates" state).
- **Keyboard:** `/` search, ↑↓ or j/k move, Enter opens, Esc steps back. Stop key propagation at the dialog root (`task-engine.js` ~2169–2231 binds a global `t`). Hub `.kpi-row` divs gain `role="button"`, `tabindex="0"` and Enter/Space handling via one scoped listener.

### 5.4 Wiring
- `kpi-reports-module.js` `openKPIReport` (25–50): route `statRevenuezGross/Net/ROI/Yield/Cogs` to `openProfitForensicz({ lens })`; `statRevenuezRaw` keeps the on-hand report. Fix `printKPIReport` (sanitizing a full `<html>` document drops `<head>`): write a static head plus `DOMPurify.sanitize(bodyFragment)`, set `document.title` as a property, null-check `window.open`.
- `system-event-delegator.js`: new `case` tokens in the click switch (29–1579) and input switch (~1887): lens, focus, flag, sort, open/step/close X-Ray, open sandbox, export, print, search, range. No catch-all dispatch exists, so each token must be added.
- STATZ pane: the existing waterfall and trends chart read journal totals so they close and match the KPI cards (`Chart.getChart(canvas)?.destroy()` before every repaint). Monthly bucketing is Phase 2.
- **Export CSV:** `window.executeWithButtonAction('pfExportBtn','Exporting...','Exported!', fn)` (confirm it is exposed on `window`; defined at `index.html` ~4640). Explicit column allowlist only, never the engine row spread (it carries `*_hash` PII columns). Cell rule: finite numbers unquoted `toFixed(2)`; numeric strings pass; any other string starting with `= + - @`, tab, CR or full-width `＝＋－＠` gets a `'` prefix; all strings quoted with `"` doubled. `﻿` BOM, CRLF, `text/csv;charset=utf-8` Blob, sanitized filename, `URL.revokeObjectURL`.
- **Print P&L:** table-form bridge and ledger, built from the module's own DOM.

### 5.5 Security requirements (MUST)
1. No database string is interpolated into an HTML string. Dynamic content is built from `<template>` clones with `textContent`; `safeHTML` is not used for dynamic data in this feature.
2. Attributes carry only integers (indices into the in-memory order array) and fixed enum keys validated against allowlists. Never `order_id`, SKU, tracking number, city or state.
3. Treat every string field as hostile, including buyer-typed `shipping_city`/`province`/`zip`, `Source` and `tags`.
4. Search term echoed with `textContent` only; deep-link and `localStorage` values checked against allowlists.
5. No inline event handlers; no `insertAdjacentHTML`; no new `window.open` of externally sourced URLs.
6. Journal projects explicit fields only; the X-Ray, logs (`sysLog`) and CSV never show PII hashes or emails.
7. `scripts/xss-audit.js` cannot see bare-variable sinks, so a **manual review of every `innerHTML` / `document.write` / `window.open` / `href` in the diff** is required in addition to a clean scan.
8. Same authenticated data access as today; no new RLS, grants or anon exposure. A future view must be `security_invoker`, revoked from `anon`, and exclude `*_hash` columns.

### 5.6 Performance requirements
- Targets: journal build <50 ms at today's 91 rows and <1.5 s at 20,000 synthetic rows; search filter <150 ms at 20,000 blobs (measured in tests and reported).
- Never read `innerText` in loops; never re-run the engine on filter, sort or search; no per-row listeners (one delegated listener); AbortController per modal lifetime and per render; clear timers and observers on close.

### 5.7 Fee-source spike (Discovery Mode; separate sub-task, not blocking the MVP)
Today nothing qualifies as an "actual" fee: `actual_payout` is a webhook estimate and `dbActualPayout` is never assigned. To honor rule 4, investigate capturing real processing fees from Shopify order transactions or balance transactions (likely needs an additional API scope) and importing eBay/Etsy/TikTok fee reports. Trust rule for "Actual": a real gateway record, de-duplicated per order, implied fee within 0–15% of the charge (≤30% for eBay), no unreconciled refund. Until then every fee shows Estimated, and a per-channel owner-maintained fee table replaces the two hard-coded constants (`neogleamz-engine.js` 20–25, 159–170).

## 6. Tests & verification

- **`tests/profit-journal.test.js` (new):** fixtures for standard, multi-line, pre-ship exchange chain, post-ship exchange, replacement, gift, warranty, IGNORE, partial refund, `'Refund'` type, eBay, missing postage, tax on a cost-only first row. Assert: Σ journal cents = engine net per order and globally; bridge rows close; ledger totals = bridge for every scope; input-permutation invariance; snapshot COGS unaffected by recipe cost changes; units kept; CSV cell guard (negatives stay numeric); a seeded random-order property test; a 20,000-row timing check. Load the module through a `vm`/jsdom context with its own stubs so `tests/setup.js` stays unchanged.
- `npm test`, `npx eslint .` (0 errors/warnings), `node scripts/xss-audit.js` (0 new findings) plus the manual sink review in §5.5.
- Acceptance: with today's data, 81/81 orders reconcile or each exception is flagged with a reason; hub values equal the modal lens values on open; Gross ex-tax = charges − refunds − tax to the cent; CSV opens in Excel without executing cells and has no `*_hash` column.
- **Manual testing guide** (CLAUDE.md format, required at task end): REVENUEZ → STATZ hub card, each of the five rows; search `type:gift`; each Red Flag; X-Ray Prev/Next and Open in Sandbox; Export CSV and Print P&L; regressions on ORDERZ → ACTUAL NET and SANDBOX NET, STATZ pane charts and the other KPI drilldowns; DB spot-checks in `sales_ledger` for #1014 (carrier row), #1063 (partial refund) and #1020 (payout after repair).

## 7. Blueprint & doc sync (same task)

- **Mermaid** in the Master Reference, H4 REVENUEZ subgraph (~131–141): add `ProfitForensiczModal` (trigger: STATZ hub KPI rows and STATZ pane), `PF_OrderXray` (trigger: ledger row), `PF_ExportCsv`, `PF_PrintPnl`, and `PF_OrderXray --> MathSimulatorModal`. Phase 2 adds `RV_Bridge --> ProfitForensiczModal` and removes `ActualNetModal`.
- Master Reference §10.B / §10.C corrections (P0.10) and the STATZ pane description (~614).
- ADR status moves from Proposed to Accepted after the §2 decisions.

## 8. Rollout & rollback

1. Owner approves this plan and answers §2. 2. Data repair (P0.6) after read-only preview and approval. 3. Webhook deploy after approval: `npx supabase functions deploy shopify-webhook --no-verify-jwt`. 4. Frontend via `/ship-it`.
- **Rollback:** revert the merge commit (no schema change). Redeploy the previous webhook version from git with the same flag. Restore repaired payout values from the saved CSV with a reviewed `UPDATE`.

## Files Touched

- assets/js/neogleamz-engine.js
- assets/js/sales-module.js
- assets/js/analytics-module.js
- assets/js/kpi-reports-module.js
- assets/js/profit-forensicz-module.js
- assets/js/system-event-delegator.js
- index.html
- supabase/functions/shopify-webhook/index.ts
- scripts/backfill-shopify-operational-data.js
- tools/SK8Lytz_App_Master_Reference.md
- tests/sales-engine.test.js
- tests/profit-journal.test.js
