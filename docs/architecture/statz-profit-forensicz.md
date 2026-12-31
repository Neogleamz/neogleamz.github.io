# ADR: STATZ Profit Forensicz — Penny-Exact P&L Bridge, Order Ledger & Order X-Ray

*Whiteboard session — 2026-12-23 · Status: **Phase 0, Phase 1, Phase 2 and Phase 3 delivered** (Phase 2 on 2026-12-27/28, see §4.5; Phase 3 on 2026-12-28 to 2026-12-31, branch `feat/profit-forensicz-phase-3`, see §4.6); no phase is open · Fees and refunded tax resolved 2026-12-27 (`feat/profit-numbers-fix` Batch 4)*

- **Clickable prototype (synthetic data, private):** https://claude.ai/artifact/MbtXzFuk9v4QeQtArGy5sc
- **Locked owner decisions (2026-12-23):** sales tax excluded from Gross · COGS frozen at sale · net per unit **sold** · fees from actual payouts **where trusted**, estimated otherwise, every fee badged.
- **Validation swarm:** Forensic Reconciliation Validator · Security & Performance Validator · UI/UX Enhancer (findings in §3).

---

## 1. Context & Objectives

### 1.1 The business question
The REVENUEZ → STATZ hub card (`index.html:2271-2282`) shows five numbers that do not explain each other:

| Row | Value | Painted by |
|---|---|---|
| Gross Revenue | $6,192.66 | `neogleamz-engine.js:979` (`totals.captured`) |
| Pure Net Margin | $3,726.08 | `neogleamz-engine.js:980` (`totals.net`) |
| Global Trailing ROI | 264.5% | `neogleamz-engine.js:976,981` (net ÷ cogs) |
| Net Yield Per Unit | $40.95 | `neogleamz-engine.js:977,982` (net ÷ **rows**) |
| Raw Component Exp | $1,408.53 | `neogleamz-engine.js:983` (`totals.cogs`) |

Gross − COGS − Net = **$1,058.05** that no screen accounts for.

### 1.2 The answer (verified to the penny)
A replica ran the **unmodified** `assets/js/neogleamz-engine.js` in a Node `vm` against the live `sales_ledger` (91 rows / 81 orders, byte-exact transcription: md5 `0f149d9d3dece08c7298579570113c18`; snapshot of 2026-12-23, on 2026-12-31 the live ledger holds 94 lines across 84 orders). It reproduced Gross **$6,192.66** and Net-before-COGS **$5,134.61** exactly. COGS cancels out of the gap because every row's COGS hits both `totals.cogs` and `net`; there are no `Partial Refund` rows, the one exception.

| Where the $1,058.05 went | Amount | Share |
|---|---|---|
| Sales tax counted in Gross, never in Net (`neogleamz-engine.js:443`) | $189.28 | 17.9% |
| Processing fees, **100% estimated** | $545.21 | 51.5% |
| ↳ of which eBay at the hard-coded 23.88% blend | $393.19 | (72% of all fees) |
| Label postage (`actShipCost`) | $323.56 | 30.6% |
| Refund concessions ($49.44), exchange credit ($20.00), shipping asymmetries (±$31.51) | $0.00 | each hits Gross and Net equally |
| **Residual** | **$0.00** | |
| **Total** | **$1,058.05** | 100% |

Independent ablation check: zeroing fees, then tax, then postage in the real engine shrinks the gap by exactly $545.209668, $189.28 and $323.56; what remains is $0.000000.

**Per $100 customers paid today:** $3.06 sales tax · $8.80 fees · $5.22 postage · $22.75 parts · **$60.17 kept** (largest-remainder rounding, sums to $100.00).

### 1.3 Defect register (why the card can't explain itself)
Every item was verified in code or live data unless marked *inferred*.

| ID | Defect | Evidence | Impact |
|---|---|---|---|
| D1 | Gross includes sales tax | `neogleamz-engine.js:443` | Gross overstated by $189.28 (a liability counted as revenue) |
| D2 | "Net Yield Per Unit" divides by ledger **rows** | `sales-module.js:837` (`count: a.length`), `neogleamz-engine.js:977` | $40.95 shown; $45.44 per unit kept (82), $43.33 per `isRealSale` unit (86) |
| D3 | "Global Trailing ROI" is all-time Net ÷ live COGS | `neogleamz-engine.js:976` | Mislabeled; it is a return-on-COGS metric with no trailing window |
| D4 | "Raw Component Exp" drilldown reports **on-hand inventory**, not sold COGS | `kpi-reports-module.js:353-373`; hub row and STATZ-pane card share `statRevenuezRaw` (`index.html:2280`, `:2335`) | Clicking $1,408.53 opens a report with a different total |
| D5 | ROI and Yield rows have no drilldown | `kpi-reports-module.js:44-49` → default "under construction" | Dead ends |
| D6 | STATZ pane waterfall cannot close | `analytics-module.js:99-108` (starts at product-only gross, draws NET from zero) | The existing "Profit Waterfall" visibly doesn't add up |
| D7 | Trends chart uses a different "captured" (`s.total + s.exchAdj`), one point per day | `analytics-module.js:51`, `:195-202` | Chart totals disagree with the KPI |
| D8 | COGS uses today's BOM cost, contradicting Master Reference §10.C (snapshot-first) | `neogleamz-engine.js:315` vs `tools/SK8Lytz_App_Master_Reference.md:723` | Editing a recipe today rewrites past profit (live − snapshot = +$1.33 today) |
| D9 | `dbActualPayout` is never assigned anywhere in the client | read at `neogleamz-engine.js:450`; payout branch `:617-618` never runs (refs refreshed 2026-12-23) | Every fee is an estimate; Reference §10.B describes the opposite. *Update 2026-12-27: line refs here are stale; resolved for website orders by `feat/profit-numbers-fix` Batch 4 (real fees stored, `fee_source` `shopify_order_tx`).* |
| D10 | `actual_payout` is itself an estimate, not a payout | webhook writes `total − (2.9% + $0.30)` for every channel (`supabase/functions/shopify-webhook/index.ts:406`, written per row at `:523`, `:632`, `:679`); backfill duplicates order payouts onto every row for 6 orders (`scripts/backfill-shopify-operational-data.js:227-232` capture-row pick, `:234-237` duplicate detection, `:371-380` apply writes; refs refreshed 2026-12-23). **Payout de-dup deferred 2026-12-23** to `feat/real-fees-and-exact-refunded-tax` Step A6 (script rewrite) and A7 (webhook stops writing estimated payouts): running today's `--apply` changes no visible number, the next `orders/updated` re-writes estimated payouts onto every row, and the current script treats an empty Shopify `fees` list as a zero fee (false `payout = total` for non-Shopify-Payments orders). *Update 2026-12-27: the old branch name `feat/real-fees-and-exact-refunded-tax` is superseded by `feat/profit-numbers-fix`; the script was rewritten in its Batch 4 (empty fee list is now unknown, never zero; one payout row per order; wider rollback CSV) and the stale line refs above no longer apply.* | No trustworthy "actual fee" source exists today *(2026-12-27: now exists for website Shopify orders, see DR-4)* |
| D11 | Gross is order-dependent by $7.40 | the "first shippable" row can be cost-only (`neogleamz-engine.js:302-308`, `:440-444`); `loadData` orders only by `sale_date` (`index.html:4712`) | 512 of 1,024 tie orders give $6,185.26 instead of $6,192.66 (#1014) |
| D12 | Webhook type `'Refund'` is unknown to the engine and the dropdown | emitted at `index.ts:517`; absent from `neogleamz-engine.js:172-188` and all engine type lists | #1005, #1009, #1063 are treated as normal sales; #1063's partial refund is never deducted because `refunded_amount` is only stored on returned rows (`index.ts:493`) |
| D13 | Stored `net_profit` disagrees with the engine | Σ drift −$41.69 over 22 orders: old snapshots without shipping −$65.76; stale fees +$15.88; webhook counts tax as profit +$5.72 (`index.ts:533`, `:624`); IGNORE phantom fees +$2.45 | Two competing "nets" |
| D14 | Engine charges fees and applies refunds to all-IGNORE orders | `neogleamz-engine.js:300`, `:407-416`, `:433`, `:446-450` | $3.15 of phantom fees (5 orders); #1001 shows −$13.87 Gross / −$14.57 Net |
| D15 | **Postage gap:** 40 of 71 revenue orders have $0 label cost, including every order since 2026-06-05 and all 8 Etsy orders | live data | At the $9.11 average label, roughly **$364 of postage is missing**, so Net is overstated by about that much |
| D16 | eBay fees come from an unverifiable 23.88% constant; Etsy/TikTok use the Stripe web formula | `neogleamz-engine.js:23`, `:166-169` | 72% of fees rest on one unchecked number |
| D17 | Snapshot COGS gets overwritten with live cost | `backfillFinancials` (`analytics-module.js:339-343`); type/cell edits (`sales-module.js:980-987`, `:1052-1066`); the Sandbox multiplies the line-total snapshot by qty again (`sales-module.js:1211`) | Adopting D8's fix without guarding these would erase the frozen history |
| D18 | `loadData` has no pagination; Supabase caps responses at 1,000 rows | `index.html:4712`; `supabase/config.toml:18` | Past 1k rows, old orders vanish and orders at the cut split, producing false reconciliation failures |
| D19 *(inferred)* | Refund-loss lines zeroed with no money refunded; Exchange Replacement valued at list price; donor rows keep label cost | #1041, #1014 (`neogleamz-engine.js:283`, `:345-349`); #1017 (`:352-355`); #1019 counts $7.57 twice (`:369-377`) | Resolved 2026-12-26 by `feat/profit-numbers-fix` batch 1 (owner answers: keep paid revenue and deduct only money refunded; cap a replacement at the donor value plus money on the replacement row; drop a donor label only on same cost and tracking number) |

### 1.4 Objectives
1. **Explain every dollar.** A bridge from what customers paid to net profit that closes to the cent for *any* slice, with a $0.00 residual contract.
2. **Make every number traceable.** An order-level ledger and a per-order X-Ray where each journal entry names its source (Actual / Estimated / Snapshot / Live fallback / Missing).
3. **Fix the definitions** per the four locked decisions (§4, DR-1…DR-4).
4. **Surface data problems that change the numbers** (RED FLAGZ) instead of silently absorbing them.
5. **Export and print** an accountant-ready P&L.

**Out of scope:** the SIMULATORZ CFO waterfall (`ceo-module.js`, predictive, unaffected); a Shopify ingestion redesign beyond the listed fixes; any new chart library.

---

## 2. Architectural Overview (Context Level)

### 2.1 Data flow
```mermaid
flowchart TD
    subgraph Supabase["Supabase"]
        SL[("sales_ledger<br/>(94 lines / 84 orders, 2026-12-31)")]
    end
    subgraph Load["Load (index.html)"]
        LD["loadData()<br/>NEW: paged .range() loop (D18)"]
    end
    subgraph Engine["Forensic engine (neogleamz-engine.js)"]
        RFA["runForensicAccounting(orderRows)<br/>FIXED: snapshot COGS, tax as memo,<br/>deterministic carrier row, fee/postage/COGS basis fields"]
    end
    subgraph Sales["sales-module.js"]
        RST["renderSalesTable() totals pass<br/>NEW: dispatch 'neogleamz:processed-sales'"]
    end
    subgraph PF["NEW profit-forensicz-module.js"]
        PJ["buildProfitJournal(processedSalesDB)<br/>WeakMap memo · integer cents · residual check"]
        J[("journal: entries[] · orders[] · summary")]
    end
    subgraph UI["Consumers"]
        HUB["STATZ hub card<br/>syncStatzStats() — relabeled"]
        PANE["STATZ pane<br/>compact bridge + monthly trends"]
        MOD["PROFIT FORENSICZ dialog<br/>scope row · lens tiles + formula receipt ·<br/>PENNY BRIDGE · RED FLAGZ · ORDER LEDGER · ORDER X-RAY"]
        EXP["Export CSV · Print P&L"]
    end
    SL --> LD --> RFA --> RST --> PJ --> J
    J --> HUB
    J --> PANE
    J --> MOD
    MOD --> EXP
    MOD -->|Open in Sandbox| SBX["SANDBOX NET (existing, z-index 10010)"]
```

### 2.2 The journal: one ledger of signed, sourced entries
The engine stays the single authority. It gains **additive** per-row fields (`taxCollected`, `taxPassthrough`, `exchangeCredit`, `concession`, `feeBasis`, `postageBasis`, `cogsBasis`). A pure function projects them into journal entries:

```js
// integer cents; never floats in the reconciliation path
{ orderKey, lineKey, bucket, cents, basis, note }
```

| Bucket | Sign | In "Customer charges" | In Gross (ex-tax) | In Net | Basis values |
|---|---|---|---|---|---|
| `PRODUCT_SALES` | + | ✓ | ✓ | ✓ | channel |
| `DISCOUNTS` | − | ✓ | ✓ | ✓ | channel |
| `SHIPPING_COLLECTED` | + | ✓ | ✓ | ✓ | channel |
| `TAX_COLLECTED` | + | ✓ | — | — | channel |
| `TAX_PASSTHROUGH` | − | — | offsets `TAX_COLLECTED` | — | pass-through |
| `REFUNDS` | − | — | ✓ | ✓ | refund record |
| `EXCHANGE_CREDIT` | + | — | ✓ | ✓ | engine |
| `PROCESSING_FEES` | − | — | — | ✓ | actual · estimated(channel rule) · none |
| `LABEL_POSTAGE` | − | — | — | ✓ | label tag · billing CSV · manual · **missing** |
| `COGS` | − | — | — | ✓ | snapshot · live fallback |
| `RESIDUAL` | ± | — | — | — | must be 0; non-zero raises a red flag |

**Invariants (enforced by tests):** per order, Σ entries in cents = engine net in cents; globally, Σ journal = `salesEngineTotals.net`; ledger totals row = bridge for any scope.

**KPI formulas (all pure functions of the journal):**
- Gross revenue (ex-tax) = Customer charges + Refunds + Tax pass-through
- Net profit = Gross + Fees + Postage + COGS
- Net margin % = Net ÷ Gross
- Return on COGS = Net ÷ |COGS|
- Net per unit sold = Net ÷ units customers kept (DR-3)
- COGS (frozen at sale) = |COGS|, split into snapshot vs live-fallback

**Projected card values under the locked decisions,** before the engine bug fixes and data repairs in Phase 0: Gross (ex-tax) **$6,003.38** · Net **$3,727.41** (62.1% margin) · Return on COGS **264.9%** · Net per unit sold **$45.46** (82 units) · COGS **$1,407.20**. *Projection; confirm after implementation.*

### 2.3 Touch map
| File | Change |
|---|---|
| `assets/js/neogleamz-engine.js` | `runForensicAccounting` (236-457): snapshot-first COGS, tax memo out of `engineGrossCaptured` (keep tax in the fee base), deterministic carrier row, no fees/refunds on all-IGNORE orders, handle `'Refund'`, emit basis fields. `syncStatzStats` (972-984): new labels and per-unit math. Fee config (20-25, 159-170) → per-channel fee table. |
| `assets/js/sales-module.js` | Totals pass (837-878): dispatch `neogleamz:processed-sales`. Guard `cogs_at_sale` writes (980-987, 1052-1066). Sandbox ×qty fix (1211). Phase 2: point ACTUAL NET (1105, 1735) at the new modal *(delivered 2026-12-28, §4.5)*. |
| `assets/js/analytics-module.js` | Replace the waterfall (93-150) with the compact bridge; trends by month on journal values (46-59, 189-236); guard `backfillFinancials` (339-343). |
| `assets/js/kpi-reports-module.js` | `openKPIReport` (25-50): route `statRevenuez{Gross,Net,ROI,Yield,Cogs}` to `openProfitForensicz({lens})`. Reuse the fixed print pattern (130-164). |
| `assets/js/profit-forensicz-module.js` | **New:** journal builder + dialog renderer (DOM building only). |
| `assets/js/system-event-delegator.js` | New `case` tokens in the click switch (29-1579) and input switch (1887). |
| `index.html` | Hub rows (2276-2280): new labels, `role="button"`, `tabindex="0"`, new `statRevenuezCogs` id. STATZ pane (2317-2370). New `<dialog id="profitForensiczModal">`. `loadData` pagination (4712). |
| `supabase/functions/shopify-webhook/index.ts` | `net_profit` without tax (533, 624); `refunded_amount` for partial refunds (493); `'Refund'` mapping (517); real fee capture (353, 377). |
| `scripts/backfill-shopify-operational-data.js` | Stop writing the order payout and refund onto every row (218, 255-262). |
| `tools/SK8Lytz_App_Master_Reference.md` | Mermaid REVENUEZ subgraph (131-141); correct §10.B and §10.C. |
| `tests/` | Extend `sales-engine.test.js`; new `profit-journal.test.js`. |

### 2.4 Mermaid blueprint additions (topological integrity)
Add to the `H4 [REVENUEZ HUB Architecture]` subgraph in the Master Reference:
```
Revenuez --> ProfitForensiczModal[PROFIT FORENSICZ Modal<br>Trigger: STATZ hub card KPI rows]
RV_Analyticz --> ProfitForensiczModal
ProfitForensiczModal --> PF_OrderXray[ORDER X-RAY Drawer<br>Trigger: Order Ledger row]
ProfitForensiczModal --> PF_ExportCsv[Export CSV Action<br>Btn: Export CSV]
ProfitForensiczModal --> PF_PrintPnl[Print P&L Action<br>Btn: Print P&L]
PF_OrderXray --> MathSimulatorModal
```
Phase 2 adds `RV_Bridge --> ProfitForensiczModal` when the ACTUAL NET button is repointed, and removes `ActualNetModal`. **Delivered 2026-12-28 (§4.5).**

---

## 3. Industry Standard Validation

### 3.1 Forensic math (Forensic Reconciliation Validator)
- **Replica:** PASS on all four card values (Gross 6192.660000, Net before COGS 5134.610332, Yield 40.9459, ROI 264.54%).
- **Gap decomposition:** §1.2, cross-checked by ablation.
- **Transaction types:**

  | Type | Rows | Engine treatment | Gross | Net before COGS |
  |---|---|---|---|---|
  | Standard | 64 | standard | 5521.36 | 4623.95 |
  | Exchange Replacement | 7 | revenue = replacement list price | 369.76 | 287.68 |
  | `Refund` | 3 | **unhandled → treated as Standard** | 315.41 | 308.19 |
  | IGNORE | 7 | voided, but still charged fees | −13.87 | −17.02 |
  | Donors, refund-loss, Gift, NEEDS ATTENTION | 10 | cost-only / donor | 0 | −68.18 |

- **Payouts:** on 57 like-for-like single-row Standard orders, non-eBay "implied fees" match the estimate within $0.02. That agreement is circular, because the webhook *writes* the estimate as the payout. eBay implied fees are $25.35 against $393.19 estimated, because eBay payouts never include marketplace fees. Unreliable payout data: negative payouts (#1053 −$0.30, #1037 −$4.36), payouts on IGNORE orders, 7 eBay orders where payout = total, 6 orders duplicated across rows.
- **Fees by channel:** eBay $393.19, web $107.28, Etsy $23.01, TikTok $10.42, draft $6.72, other $4.59. $26.44 of fees are charged on the tax portion (mostly eBay).
- **Units:** 91 rows; 86 `isRealSale` units, which counts exchange donors as well as replacements; 82 units kept; 81 orders (snapshot of 2026-12-23; on 2026-12-31 the live ledger holds 94 lines across 84 orders).
- **Receipts** live in the session scratchpad (not the repo): `forensics/replica.js`, `ablation.js`, `analysis2-4.js`, `replica_out.json`.

### 3.2 Security & performance (Security & Performance Validator)
**MUST**
1. **Build the DOM; don't sanitize strings.** `window.safeHTML` (DOMPurify) *sanitizes* but does not *escape*, so database strings must never reach an HTML string. Every dynamic part of the modal is therefore built with `<template>` clones plus `textContent`, and attributes carry only internal numeric indices, never `order_id` or SKU. The prototype follows this pattern.
2. **Treat every string field as hostile.** `shipping_city`, `shipping_province` and `shipping_zip` are buyer-typed at Shopify checkout (`index.ts:564-566`). They are newly rendered by group-by-state and search, alongside `Source` and `tags`.
3. **Remember the scanner's blind spots.** `scripts/xss-audit.js:72-74` only sees `${` on the sink's line, and misses `+` concatenation, bare variables and most inline handlers. Review every sink in the diff by hand.
4. **CSV export:**
   - Use an explicit column allowlist. Engine rows spread every DB column (`neogleamz-engine.js:385`), including the `*_hash` PII columns.
   - Cell rule: finite numbers unquoted with `toFixed(2)`; numeric strings pass as-is; anything starting with `= + - @`, tab, CR or the full-width `＝＋－＠` gets a `'` prefix. All strings are quoted, with `"` doubled.
   - BOM, CRLF line endings, `text/csv;charset=utf-8` Blob, sanitized filename, `URL.revokeObjectURL`. Do not copy `socialz-module.js:564`.
5. **Print.** `DOMPurify.sanitize` on a full `<html>` document drops `<head>`. This is a live bug in `printKPIReport` (`kpi-reports-module.js:137-159`), `inventory-module.js:1059` and `production-module.js:2422`.
   - Write `STATIC_HEAD + DOMPurify.sanitize(body)` and set `document.title` as a property.
   - Null-check `window.open`.
   - Render charts via `toBase64Image()`.
6. **Events and lifecycle:**
   - Delegator `case` tokens; one delegated listener; an AbortController per modal lifetime and per render.
   - `<dialog>.showModal()` for the focus trap and Escape (Chrome 120+ baseline).
   - Destroy every chart on repaint and close; clear timers on close.
7. **Freshness.** `neogleamz:realtime` fires before `salesDB` mutates (`system-realtime-sync.js:151` vs `:260-277`). Rebuild on a new `neogleamz:processed-sales` event emitted after `sales-module.js:878`.
8. **Scale:**
   - Paginate `loadData` (D18).
   - Memoize the journal in a `WeakMap` keyed on the `processedSalesDB` array.
   - Never mutate engine rows (`sales-module.js:884` already sorts them in place).
   - Integer cents throughout.
   - Search: debounce 150 ms over precomputed `\u0001`-joined lowercase blobs; never read `innerText` (`kpi-reports-module.js:95`, `:112-113`).
   - Rendering: one pass up to 1,000 rows; above that, 200-row pages via IntersectionObserver; windowing only past 5,000.

**SHOULD**
- Cache COGS per recipe within each engine pass. `getEngineTrueCogs` re-walks the BOM for every row, and every sales-table sort re-runs the whole engine.
- Build the journal ahead of time in `requestIdleCallback`.

**RLS**
- **Today:** `sales_ledger` is `authenticated_full_access USING(true)` plus `GRANT ALL TO anon` (`schema.sql:3468`, `:9784`); the `TO authenticated` policy is what keeps anon out. The *local* config has open sign-ups with no email confirmation (`supabase/config.toml:169,204,209`). Production sign-ups were disabled on 2026-06-17 (`/auth/v1/settings` → `disable_signup: true`, prior security review). **Re-verify before shipping a financial export,** because any authenticated account can read every financial row. **Re-verified 2026-12-23:** see §4.4 (Q-E result).
- **Future `v_profit_journal` view:** `WITH (security_invoker = true)`, revoke `anon`/`public`, exclude `*_hash`.
- **Future RPC:** `SECURITY INVOKER`, `SET search_path = ''`.

**Pre-existing vulnerabilities this feature touches** (log in Bucket List §🧹 Technical Debt)
- **HIGH:** `click_openPdf` opens a `data-url` value with no URL-scheme validation (`system-event-delegator.js:1272-1276`; `packerz-module.js:2309-2311`).
  - **Fix:** parse with `new URL`, allow `https:` only, open with `noopener`. Track as its own ledger item; it should not wait for this feature.
- **MEDIUM:** unescaped interpolation of database values into HTML strings and attributes:
  - Raw `'${order_id}'` in attributes (`sales-module.js:1711`, `:1809`, `:1849`, `:1851`).
  - JS-style escaping inside HTML attributes (`:895`, `:903`).
  - `tracking_number` in an `href` (`:914`).
  - `safeHTML`-wrapped templates with dynamic text (`kpi-reports-module.js:413`, `:436`; `sales-module.js:900-913`; `analytics-module.js:294`).
- **LOW:**
  - No print-window null check.
  - A selector built without `CSS.escape` (`sales-module.js:1907`).
  - The ACTUAL NET search re-renders and logs on every keystroke.

*Update 2026-12-28 (resolved by removal):* Phase 2 retired the old Actual Net popup and the legacy Gross/Net KPI generators. Findings in this list that lived only in that retired code no longer apply; the others stand until they are re-checked against current code. Remaining items stay tracked in the ledger.

### 3.3 Vanilla JS & data flow
- **No framework, no build step.** One new module file loaded like the other `*-module.js` files. DOM built with `createElement`/`<template>`; events via the existing delegator tokens (`data-click`, `data-input`); no inline handlers.
- **Single source of truth.** The engine computes, the journal projects, and the UI only reads. The modal never calls `runForensicAccounting` itself.
- **Zero refresh.** Any ledger mutation (type edit, cell edit, Sandbox commit, realtime webhook) re-runs the engine. The engine emits `neogleamz:processed-sales`, the memo key changes, and the open modal re-renders. Search focus and scroll position are preserved.
- **Persistence.** `localStorage` key `sk8lytz_forensicz_v1` stores `{ v: 1, lens, sort }` only (the lens and sort preferences). The earlier idea of storing group-by and offering a "Restore last view" was never built and is dropped. Saved views (Phase 3 Batch 5) live under the separate key `sk8lytz_forensicz_views_v1`: at most 20, each `{ name, range, from, to, q, flag, focus, group, lens, sort }`, allowlist-validated on read, applied only by the **Apply** button and never automatically; a damaged views blob cannot reset the preference key. Column widths stay in the existing `cloudTablePrefs`. The `sk8lytz_` prefix convention is used by these two keys.
- **Root cause, backend-first (per CLAUDE.md).** `sales_ledger` mixes order-header money (shipping, tax, total, payout, label cost, refund) with line facts. That forces the "first active row" and "max across rows" heuristics behind D11, D13 and D14. The durable fix is a `sales_orders` header table keyed by `order_id`. The journal builder isolates the UI from this, so the later migration only changes the builder (Phase 3).

### 3.4 UI/UX strategy (UI/UX Enhancer)
- **Above the fold at 1280×720:**
  1. Header with the per-$100 headline.
  2. Scope row: All time / YTD / 90 days / 30 days, search, order count, breadcrumb, Clear all.
  3. Five lens tiles, with the clicked one pre-selected.
  4. Formula receipt.
  5. PENNY BRIDGE with the integrity meter, beside RED FLAGZ.
  6. The first ledger rows.
- **Scope vs focus (adopted; the prototype implements it):**
  - **Scope** controls (date range, search, red flags) recompute *everything*: tiles, headline, bridge, flags and ledger. Type `type:gift` and the whole page becomes a P&L for gift orders that still closes to $0.00.
  - **Focus** (clicking a bridge cost) only sorts the ledger by that bucket, highlights the column and dims zero rows.
  - Rejected: bar-click filtering, because the table totals would stop matching the bridge.
- **Order X-Ray is a flex-sibling drawer, not an inline row expansion.** Inline expansion would lose the scroll position and fights `applyTableInteractivity`'s prefs keying (`index.html:5542-5545`).
  - The drawer has ‹ Prev / Next ›, a mini-bridge, line items with cost basis, "Where each dollar came from" journal rows with source badges, a residual check, and **Open in Sandbox**.
  - At ≤600px it becomes a full-screen sheet and ledger rows become cards.
- **Keyboard:**
  - `/` search · ↑↓ or j/k move (the drawer follows) · Enter opens · Esc steps back (drawer → search → modal).
  - Stop propagation at the dialog root, because `task-engine.js:2169-2231` binds a global `t` shortcut.
- **Accessibility:**
  - `<dialog>` with focus trap; the tile strip is a `tablist`; sortable headers carry `aria-sort`.
  - `aria-live` on the count and the residual.
  - Hub `.kpi-row` divs are mouse-only today: add `role="button"`, `tabindex="0"` and Enter/Space.
  - Focus returns to the hub row that opened the modal.
- **Deep links** always open All-time with no filters, so the number clicked is the number shown. The hub COGS row gets its own id `statRevenuezCogs`; the STATZ-pane "Raw Component Value" card becomes "Raw Parts On Hand" and keeps `statRevenuezRaw`.
- **Stacking:** the modal sits at z-index **10005**, below the Sandbox (10010, `index.html:3493`). Re-render when the Sandbox closes, because `closeMathSimulator()` re-runs `renderSalesTable()`.
- **Bridge visual spec** (validated with `dataviz/scripts/validate_palette.js`; all checks pass in both themes against the real panel colors):

  | Role | Light (#ffffff panel) | Dark (#1e293b panel) | Notes |
  |---|---|---|---|
  | Totals (charges, gross) | `#1f2a3c` | `#e2e8f0` | neutral ink |
  | Net profit | `#0d9488` | `#14a394` | the only teal (emphasis) |
  | Money out | `#eb6834` | `#e0612b` | |
  | Money in | `#2a78d6` | `#3987e5` | |
  | Sales tax pass-through | `#64748b` (4.76:1) | `#6b7a91` (3.36:1) | the previous `#94a3b8` failed at 2.56:1 |

  - The sign is never carried by color alone: −/+/= lead every value, cost bars step down, and the value column is plain text.
  - Every bar is labeled, with % of gross beside it.
  - Residual: a "✓ Residual $0.00" chip when clean; otherwise a red "Unexplained" step and a chip that scopes to the offending orders.
  - Integrity meter in two parts: "Closes to the cent n/N" (anything below 100% is a bug) and "Actual inputs n/N" (data confidence).
- **Labels:** "Z" goes on section names only (PROFIT FORENSICZ · PENNY BRIDGE · RED FLAGZ · ORDER LEDGER · ORDER X-RAY), never on metrics.

  | Hub row today | Proposed |
  |---|---|
  | Gross Revenue | Gross Revenue (ex-tax) |
  | Pure Net Margin | **Net Profit** *(recommended rename; margin % shown as the tile note — owner sign-off needed)* |
  | Global Trailing ROI | Return on COGS |
  | Net Yield Per Unit | Net per Unit Sold |
  | Raw Component Exp | COGS (Frozen at Sale) |

- **Buttons:**
  - Close buttons use the existing red, bordered `.modal-close-btn` with the word "Close". The drawer's says "Close X-Ray". Avoid copying "✕ CLOSE" (`index.html:7012`) and the borderless Close (`index.html:3717`).
  - Export runs `Export CSV → Exporting… → Exported!`.
- **Undefined CSS variables:** `--bg-main`, `--brand` and `--primary-color` are used but never defined. Don't use them.
- **Four states:**

  | | Loading | Error, with fallback | Empty | Success |
  |---|---|---|---|---|
  | Modal | Tiles "--" plus "Reconciling 91 rows…" (only if over 150 ms) | `textContent` banner; tiles fall back to `salesEngineTotals`; Retry | "No orders match 'gift' in 30 days" + Clear all | Normal, or "Reconciled with estimates" with EST badges |
  | Bridge | Previous render at 40% opacity (no skeleton flash) | Table view: "numbers below are exact" | Flat baseline, "Nothing to reconcile" | ✓ chip or Unexplained step |
  | Ledger | Rows dimmed, "Updating…" | Failing row shows "! Engine error", counted, never dropped | One row + Clear all | Sticky totals row "= bridge" |
  | X-Ray | "Loading #1047…" | "Journal unavailable, engine math shown" | "No line items (orphan order)" | Mini-bridge closes to $0.00 |

---

## 4. Design Decisions & Trade-offs (ADR log)

| ID | Decision | Alternatives rejected | Why |
|---|---|---|---|
| **DR-1** | **Exclude sales tax from Gross** (owner, 2026-12-23). Tax appears as a pass-through step; **the fee base keeps tax**, because gateways charge on the full amount. | Keep tax in Gross | Tax is a liability owed to the state. Gross drops by about $189.28 today; Net is unchanged. |
| **DR-2** | **COGS frozen at sale** (owner, 2026-12-23). Rule: `lineCogs = cogs_at_sale > 0 ? cogs_at_sale : getEngineTrueCogs(recipe) × qty`. **× qty applies only to the fallback**, because `cogs_at_sale` is already a line total (`index.ts:527`). Correct the Reference §10.C formula to match. Guards: backfill fills only null or 0; edits re-snapshot only when qty or recipe changes; the Sandbox stops re-multiplying. Each line carries a basis badge. | Live BOM always; snapshot + toggle | Past profit must not move when a recipe cost changes. Matches the Reference's intent. |
| **DR-3** | **Net ÷ units sold** (owner, 2026-12-23). Definition detail to confirm in the plan: count units customers **kept** (Standard + Exchange Replacement + kept partial refunds), excluding exchange donors. `isRealSale` (`sales-module.js:860`) counts both donor and replacement. That gives 82 units / **$45.46**, against 86 / $43.34. | Net ÷ orders (it would duplicate ORDERZ "Average Order Net", `neogleamz-engine.js:939-949`); rows | A unit exchanged is one sale, not two. |
| **DR-4** | **Fees: actual where trusted** (owner, 2026-12-23). **Finding: nothing qualifies today** (D9, D10). *Update 2026-12-27: real Shopify fees are now stored for 41 website orders (`fee_source` `shopify_order_tx`) and exact refunded tax for 6 rows; 12 website orders stay estimated (no fee to read); marketplace orders stay on the dated rate table.* Plan: (a) a per-channel, owner-maintained fee table replaces the two constants; (b) every fee is badged Estimated until a real source lands; (c) **Discovery Mode** (not documented in the Master Reference): capture real Shopify processing fees from order transaction data or Shopify Payments balance transactions in the webhook / force-sync. This likely needs an extra API scope; verify before building. Import eBay/Etsy/TikTok fee or payout reports per order. (d) Trust rule for "Actual": comes from a real gateway record, de-duplicated per order, 0 ≤ implied fee ≤ 15% of charged (≤ 30% eBay), no unreconciled refund. | Estimates only | 72% of fees rest on an unverified 23.88% constant; the owner wants actuals, so the data source has to exist first. |
| DR-5 | **Journal layer** of signed, sourced entries | More fields on `salesEngineTotals` | A totals object can't be drilled into or proven. The journal makes every number a query and the invariant testable. |
| DR-6 | **Client-side journal** (decided by the owner 2026-12-28 and kept at the Phase 3 close-out 2026-12-31) | Postgres view `v_profit_journal` | No `v_profit_journal` view was built. The engine is client-side and one implementation avoids drift: a SQL view would have to copy the browser's money rules. Live size on 2026-12-31: 94 ledger lines, 84 orders, 84 `sales_orders` header rows. Revisit at about 5,000 orders or when a second consumer needs the same numbers (then a `security_invoker` view with no logged-out rights and no `*_hash` columns). Phase 3 added the `sales_orders` header table (DR-15) instead, so the builder reads one row per order. |
| DR-7 | Engine **emits component fields; the journal is a pure projection**; residual must be 0 | Derive buckets after the fact as a plug | A plug hides engine bugs. An explicit residual exposes them (e.g. D14). |
| DR-8 | **Integer cents** in all reconciliation math | Floats with epsilon | Penny-exact claims need exact arithmetic. |
| DR-9 | **New `profit-forensicz-module.js` + `<dialog>`** | Extend `#kpiReportModal`; extend ACTUAL NET | `kpiReportModal` is a single-table string-HTML shell with `innerText` sorting (XSS and performance risk). ACTUAL NET sums order-level fields across rows. Phase 2 repoints ACTUAL NET here and retires it (Mermaid update). *Delivered 2026-12-28 (§4.5).* |
| DR-10 | **Scope vs focus** interaction model | Bar click filters the table | The numbers on screen must always agree; "type gift → still ✓ $0.00" is the moment to protect. |
| DR-11 | **PENNY BRIDGE drawn as DOM/flexbox rows** (each row a ≥48px button) in the modal; Chart.js kept for time series | Chart.js vertical waterfall + datalabels (UI validator's sketch) | Keyboard and screen-reader access built in; prints without canvas conversion; no `destroy()` lifecycle; two-line layout on phones. The vertical Chart.js form stays acceptable for the compact STATZ-pane view if preferred. |
| DR-12 | **Drawer (flex sibling)** for Order X-Ray | Inline expandable rows | Keeps scroll position; compatible with `applyTableInteractivity`. |
| DR-13 | **Deterministic order-level carrier row** chosen in the engine (first revenue-bearing, non-cost-only row by `line_item_id`) | Rely on DB return order | Removes D11's $7.40 swing. |
| DR-14 | **Surface data gaps; don't patch them in the UI** (missing postage, unverified eBay rate, `'Refund'` type) via RED FLAGZ and X-Ray badges; fix at the source | Silent defaults (e.g. a $9 postage estimate) | Per CLAUDE.md backend-first: frontend guesses hide schema and data gaps. |
| DR-15 | **`sales_orders` header table** as the long-term root fix | Keep the first-row heuristics forever | Eliminates the class of bugs behind D11, D13 and D14. The journal isolates the UI from the migration. |

### 4.1 Phasing
- **Phase 0 — Truth fixes (small, high leverage):**
  - DR-1 to DR-3 and DR-13.
  - Engine fixes for D12 and D14; webhook `net_profit` without tax; `refunded_amount` on partial refunds; payout de-duplication.
  - `loadData` pagination (D18).
  - Hub-card relabel; hub COGS row id; ROI and Yield routed to lenses.
  - Owner review of D19.
  - Tests.
- **Phase 1 — PROFIT FORENSICZ MVP:**
  - Journal + invariant tests.
  - Dialog: date presets + plain search; lens tiles + formula receipts; per-$100 headline; PENNY BRIDGE with residual chip and integrity meter.
  - RED FLAGZ: lost money, doesn't reconcile, missing postage, estimated fees.
  - ORDER LEDGER with totals row; ORDER X-RAY with Prev/Next and Open in Sandbox.
  - Export CSV; Print P&L.
  - All four states, keyboard, Mermaid update.
- **Phase 2 — Power (delivered 2026-12-27/28, see §4.5):**
  - Search operators (`net:<0`, `type:gift`, `ch:ebay`, `state:tx`, `month:`), group-by pivots, remaining flags (stored-net drift, unknown type, COGS fallback), custom ranges and quarters. *Delivered.*
  - STATZ pane compact bridge + monthly trends. *Delivered.*
  - ACTUAL NET → Forensicz. *Delivered.*
  - DR-4 real fee sources and the per-channel fee table. *Delivered earlier by `feat/profit-numbers-fix` (see DR-4 and §4.4).*
- **Phase 3 — Foundation (delivered 2026-12-28 to 2026-12-31, §4.6):** `sales_orders` header table (DR-15, Batches 1 and 2); a server view if volume warrants (not built, DR-6); tax by state (Batch 3); period-over-period comparison (Batch 4); saved views (Batch 5).

### 4.2 Open questions for the implementation plan
1. Rename "Pure Net Margin" → "Net Profit"? (Recommended.)
2. Units: 82 (kept) or 86 (`isRealSale`)? (Recommended: 82.)
3. What is the real eBay fee rate? (Final value + promoted listings + per-order fee.) It drives 72% of fees.
4. What changed on 2026-06-05 that stopped label costs being recorded (the `Label:` tag habit? the Billing CSV import)? Fix at the source, then backfill.
5. ~~Re-confirm production sign-ups are still disabled (set 2026-06-17); any authenticated account can read all financial rows.~~ **RESOLVED 2026-12-23 (PASS):** `GET /auth/v1/settings` with the publishable key shows `disable_signup = true`; see §4.4. Re-run if auth settings ever change.
6. D19 inferred behaviors: confirm or correct each before the engine changes.

### 4.3 Acceptance criteria (carry into the plan)
- With today's data, Σ journal = engine net for 81/81 orders. Any non-zero residual is flagged with a reason, never hidden.
- The ledger totals row equals the bridge for every scope; hub-card values equal the modal's lens values on open (All-time, no filters).
- Gross (ex-tax) = Customer charges − Refunds − Tax, to the cent.
- `npm test`: new `profit-journal.test.js` fixtures (standard, multi-line, exchange chain, gift, warranty, IGNORE, partial refund, eBay, `'Refund'` type) pass; existing suites stay green.
- `node scripts/xss-audit.js` reports zero findings, **and** every new sink is reviewed by hand (scanner blind spot).
- CSV round-trips in Excel with no formula execution, negative numbers stay numeric, and no `*_hash` column appears.

### 4.4 Go-live record (2026-12-23)

Source plan: `docs/plans/chore-profit-forensicz-go-live-2.md`. Owner accepted all defaults on 2026-12-23.

| Step | Result |
|---|---|
| 1. Deploy `shopify-webhook` | **Done 2026-12-23, v54** (owner approved). |
| 2. Payout cleanup (`scripts/backfill-shopify-operational-data.js --apply`) | **Deferred** into `feat/real-fees-and-exact-refunded-tax` Step A6 (script rewrite with the empty-fees fix and a wider rollback CSV), with A7 stopping the webhook from re-writing estimated payouts. Not run; script unchanged. Reasons in the D10 row. *Update 2026-12-27: the old branch name is superseded by `feat/profit-numbers-fix`; the rewritten script ran in its Batch 4 (44 rows: real fees on 41 orders, exact refunded tax on 6 rows).* |
| 3. Q-E: production sign-ups disabled? | **PASS 2026-12-23.** Method (read-only, no secrets): `GET https://qefmeivpjyaukbwadgaz.supabase.co/auth/v1/settings` with the publishable key as `apikey`. Results: `disable_signup = true`; `external.anonymous_users = false`; email is the only enabled provider. Anonymous REST read of `sales_ledger` with the publishable key returned `[]` (anon blocked by the `TO authenticated` policy). `auth.users`: 8 accounts, 0 anonymous, none created since 2026-06-17; the owner confirmed all 8 are known people. Re-run if auth settings change. |
| 4. Export CSV | **Enabled 2026-12-23** (`PF_EXPORT_ENABLED = true`, the constant near the top of `profit-forensicz-module.js`). All 19 allowlisted columns kept: `order_id, date, channel, types, units_kept, charges, refunds, tax_passthrough, gross_ex_tax, fees, fee_basis, postage, postage_basis, cogs, cogs_basis, net, residual, flags, postage_source`. No PII, no `*_hash`, no `engineParts`. Exports the **current filtered scope**. Button is `#pfExportBtn` (`data-click="click_pfExportCsv"`), wrapped in `executeWithButtonAction('pfExportBtn','Exporting...','Exported!')`. Formula-injection guard covers `= + - @ TAB CR` and the full-width variants. |

**Rollback / kill switch:** set `PF_EXPORT_ENABLED` back to `false` and ship; the button is removed on next dialog open and the handler no-ops. Do this immediately if sign-ups or anonymous sign-ins are ever re-enabled, an unknown account appears in Users, or a PII column is found in the CSV.

### 4.5 Phase 2 delivered (2026-12-27/28)

Branch `feat/profit-forensicz-phase-2`; source plans in `docs/plans/feat-profit-forensicz-phase-2*.md`.

| Area | What shipped |
|---|---|
| PROFIT FORENSICZ dialog | Search operators; group-by pivots; quarter and custom date ranges; 8 RED FLAGZ in total. |
| STATZ pane | **Profit Bridge** card whose 8 rows equal the dialog's PENNY BRIDGE; monthly **Gross vs Net** bars with a month click-through into the dialog; a three-card layout with a capped chart height. |
| ORDERZ | **ACTUAL NET** now opens PROFIT FORENSICZ on the Net Profit lens. |
| Retired | The old Actual Net popup and the legacy Gross/Net KPI generators were removed (Mermaid blueprint updated in the same change). |
| Ship-review fixes | Footer label during a drill; a drill folded into "All other" is cleared; the hint mentions "Copy summary". |

- **Closed earlier, no Phase 2 action:** Q-E (production sign-ups disabled) passed on 2026-12-23 (§4.4 step 3), and the payout cleanup was closed by `feat/profit-numbers-fix` Batch 4 (§4.4 step 2).
- **Phase 3:** delivered (§4.6).

### 4.6 Phase 3 delivered (2026-12-28 to 2026-12-31)

Branch `feat/profit-forensicz-phase-3`; source plans in `docs/plans/feat-profit-forensicz-phase-3*.md`.

| Batch | What shipped | Commit | Shipped / release |
|---|---|---|---|
| 1 | `sales_orders` header table (admin-only row security), backfill of 84 orders, webhook and CSV-import header writers | `2825807` | `d12189e`, v1.7.4 |
| 2 | Profit engine reads shipping, tax, refund and refunded tax from the order header (lines stay the fallback); header-vs-lines drift check | `25e50d7` | `c55f23e`, v1.7.5 |
| 3 | Stored 2-letter ship-to state (`ship_state`, `us_state_code`) and the TAX BY STATE panel | `5c01128` | `dacb1bc`, v1.7.6 |
| 4 | COMPARE PERIODS panel (previous period or same period last year) | `625e327` | `b53c179`, v1.7.7 |
| 5 | SAVED VIEWS panel (this browser only) and this close-out | `8688f57` | ships next |

- **Owner decisions:** no `v_profit_journal` view (DR-6; revisit at about 5,000 orders or a second consumer); saved views stay in this browser; no Batch 6 (the per-line fallback in the engine is kept).
- **Moved out at close-out (owner, 2026-12-31):** per-line net can count an order's shipping more than once when it is copied across lines; it is its own ledger task.
- **Still open:** the owner questions listed in §4.2 that are not marked resolved.
