# Batch Implementation Plan — PROFIT FORENSICZ (STATZ Profit Breakdown), execution-ready

- **Branch:** `feat/statz-profit-forensicz` · **Priority:** P1 · **Target:** `main`
- **Plan role:** independent re-verification and execution plan. It **builds on, and does not replace**, the intake plan [feat-statz-profit-forensicz.md](feat-statz-profit-forensicz.md) and the ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md).
- **Status:** PLANNED. **HALT for owner approval.** No code may be written until the owner answers (or explicitly accepts the stated defaults for) the questions in §3. Section 3 marks the ones that block Group 1.
- **Method:** every claim and line number in the intake plan was re-checked against live code on 2026-12-23. The ledger line numbers below are the verified ones. I could not query the live database (no Supabase tool in this run), so every "today's data" number is the ADR replica's number, labelled as such, and §9.4 lists the read-only checks the implementer must run to confirm them.
- **Discovery Mode:** declared for §6.9 (fee source). The Master Reference does not document it. Steps there are deduction from repo code, not confirmed reference data.

---

## 0. Verdict in brief

1. The intake plan's **direction is sound and most line numbers are correct** (§1.1). There are **22 corrections** (§1.2), several of which would have broken things if executed as written (CSV import insert path, ORDERZ unit stats, tests that test a copy of the engine, a pagination loop that can stop early, a Net-changing refund rule, a STATZ-pane card that deep-links to a different number).
2. **Scope is larger than the ledger line says** (§2). It is a multi-batch program. This batch should deliver Phase 0a (client truth fixes) + Phase 1 (modal). Phase 0b (webhook deploy + data repair) is an ops step needing separate approvals.
3. **Recommendation:** ship Group 1 (Phase 0) as its own merge before Group 2 (§12). Phase 0 visibly moves the hub numbers; Phase 1 is additive.
4. **No schema or RLS change** is needed for Phase 0 or Phase 1 (§14). Two Phase 2 items will need one (a fee/postage basis column, an exact refunded-tax column).
5. **20 owner questions** (§3). The plan lists a reversible assumption for each so the work can proceed once accepted. Do not treat the assumptions as decisions.

---

## 1. Independent re-verification

### 1.1 Intake claims confirmed against live code

| Intake claim | Live evidence | Verdict |
|---|---|---|
| Hub rows at `index.html` 2276–2280; STATZ-pane card titles at 2328 and 2336 | Hub rows 2276–2280 (`statRevenuezGross/Net/ROI/Yield/Raw`); `All-Time Captured (Gross)` at 2328; `Raw Component Value` at 2336 | OK |
| `syncStatzStats` at `neogleamz-engine.js` 972–984 | 972–984; uses `totals.captured`, `totals.net`, `net ÷ cogs`, `net ÷ totals.count` (rows) | OK |
| Engine COGS at ~315 | 315 `getEngineTrueCogs(recipe) × qty` (live BOM, ignores `cogs_at_sale`) | OK |
| Carrier row 302–308, fee 407–416, 433, concession 446–450, tax at 443 | 302–308 `firstShippableIndex` (excludes Pre-Ship/IGNORE/Cancelled/Scrapped/Post-Ship but **not** Gift/Warranty/refund-loss/Partial Refund/NEEDS ATTENTION, so it can pick a cost-only row); 407–416 fee; 433 `r.net -= r.fee`; 439–450 gross capture (tax at 443); 446–450 concession | OK |
| `sales-module.js` totals 837–878, units 860–861, export 877–878 | 837 totals init (`count: a.length` = rows), 842–871 loop, 860–861 `isRealSale` includes **Pre-Ship and Post-Ship donors**, 877–878 exports | OK |
| `cogs_at_sale` overwrites at `sales-module.js` 478–485, 980–987, 1052–1063, 1211; `analytics-module.js` 339–343 | All present. 980/1052 write `sim.cogs` (the **type-zeroed** value); 987/1063 write sibling `fLine.cogs`; 1211 multiplies the snapshot by qty again; analytics 342 writes `sim.cogs` | OK, but **incomplete** (see C3) |
| Webhook net includes tax at ~533 and ~624; `refunded_amount` only on returned rows ~493; `'Refund'` at ~517; payout/fee estimate at 353/377 | 533 `subtotal + rowShip + rowTax − …`; 624 `row.subtotal + row.shipping + row.taxes − …`; 493 `isReturned ? orderTotalRefunded : 0`; 517 `tType = 'Refund'`; 353 `fee = tot×0.029+0.30`; 377 `truePayout = tot − fee` | OK |
| Backfill script duplicates order payout/refund onto every row | It loops over **every ledger row** (`select id, order_id, Source`), fetches the order once per row, writes order-level `actual_payout` (218) and `refunded_amount` (258) to that row | OK, line refs wrong (C5) |
| `loadData` has no pagination | `index.html` 4712 plain `select('*').order('sale_date')` inside one `Promise.all`; `supabase/config.toml:18` `max_rows = 1000` | OK |
| `neogleamz:realtime` fires before `salesDB` mutates | `system-realtime-sync.js` 151 dispatch vs 264–277 mutation | OK. Also proves `salesDB.push(newRecord)` makes input order unstable after the first realtime INSERT (extra reason for P0.7) |
| Global `t` shortcut at `task-engine.js` 2169–2231 | Document-level `keydown`; handles Ctrl/Cmd+K, Escape (closes planner/flyout/palette), `t`, `c` | OK |
| `socialz-module.js` ~34 `IntersectionObserver` precedent | 34 `new window.IntersectionObserver(` (confirms the `window.`-prefix style needed for ESLint, C19) | OK |
| `kpi-reports-module.js` `openKPIReport` 25–50; `printKPIReport` 130–164 | Switch is 25–50; ROI/Yield fall to "under construction". `printKPIReport` sanitizes a full `<html>` string | OK |
| Delegator click switch 29–1579; input switch ~1887 | `switch(action)` at 29, closes at 1579; input `switch` at 1887. **No `keydown` listener exists in the delegator** (only `keyup` at 1586) | OK (see N6) |
| Sandbox modal z-index 10010, not a dialog | `index.html:3493` `#math-simulator-modal` `position:fixed; z-index:10010` | OK |
| Reference §10.B / §10.C contradict code | §10.B (line 719) describes payout-based fees; code never assigns `dbActualPayout` (only reads at engine 256 and sales-module 885/918/919). §10.C (line 723) formula multiplies a line total by qty | OK |
| Mermaid H4 subgraph at Reference 131–141 | 131 `subgraph H4 [REVENUEZ HUB Architecture]` … 141 `end` | OK |
| `executeWithButtonAction` defined at `index.html` ~4640 | 4640, a **top-level function declaration in a classic inline `<script>` (starts 4188)**, so it is a global/`window` property. `sales-module.js` already calls it bare (1353) and guards with `typeof window.executeWithButtonAction === 'function'` (2010, 2102, 3044) | OK: exposed on `window` |
| Webhook must deploy with `--no-verify-jwt` | Reference §7.A line 630 | OK |
| ADR: `xss-audit.js` only sees `${` on the sink's line | `scripts/xss-audit.js` 71–74 `hasDynamic` = `/\$\{/`; comment lines skipped; **it is blocking in `.githooks/pre-commit`** | OK. Consequence: a line like `el.innerHTML = html;` passes silently |

### 1.2 Corrections to the intake plan

| # | Intake says | Live reality | Required change |
|---|---|---|---|
| C1 | P0.11: "Extend engine tests in `tests/sales-engine.test.js`" | That file **never calls `runForensicAccounting`**. It tests `runSalesLedgerMath`, a copy defined inside the test. Extending it would test nothing. `getHistoricalNetProfit` is the only engine function it touches | New file `tests/forensic-engine.test.js` that `require`s the engine and calls `window.runForensicAccounting` (precedent: `tests/ceo-engine.test.js:45`). Leave `sales-engine.test.js` untouched. Replace it in Files Touched |
| C2 | P0.3: "`totals.units` counts Standard + Exchange Replacement" | `totals.units` also feeds ORDERZ hub **Unit Vol Deployed** and **Warranty Burden %** (`syncOrderzStats` 947, 950; `burdenPct` at `sales-module.js` 874) | Add a **new** `totals.unitsKept`; leave `totals.units` unchanged. Net per unit uses `unitsKept`. (Q-B asks whether ORDERZ should also change) |
| C3 | P0.8 lists 478–485, 980–987, 1052–1063, 1211, analytics 339–343 | Missed: `click_commitSimToLedger` writes `cogs_at_sale: fLine.cogs` (`sales-module.js` 1362) and mirrors it to memory (1388, 1399). Every writer uses `sim.cogs`, which is **zeroed by transaction type** (Pre-Ship, IGNORE, Cancelled, Post-Ship, Refunded-Restocked, abandoned partial). Changing a row to IGNORE therefore destroys its snapshot today | Engine must emit the **unzeroed** line cost (`engineParts.cogsLine`). Writers use it, never `cogs`. Add 1362/1388/1399 to the guard list. Webhook ghost-row `cogs_at_sale: 0` (`index.ts:686`) is for cancelled ghost lines and stays |
| C4 | P0.9: page with `.range()` "until a short page", precedent `sales-module.js` ~2576 | 2576 is a single-page fetch, not a loop. "Until a short page" **ends early if the server cap (`max_rows`) is lower than the page size** (production setting unverified) | Keyset pagination on `id` (unique, immutable), page size 1000, **stop on an empty page**, hard cap 100 pages, de-dupe by `id`, then sort client-side by `sale_date desc, id desc`. Offset paging can duplicate or drop rows when the webhook inserts mid-load |
| C5 | P0.6: backfill "~218, 255–262" | Payout assign is 218; refund calc/assign is 246–258; per-row update is 261–265 | Use the corrected lines. Also see N3 (the script already queries real Shopify fees) |
| C6 | §5.2: close buttons use `.modal-close-btn` | `.modal-close-btn` (`index.html` 1132–1159) is `height:32px !important` and forces uppercase. It breaks the 48px tap-zone rule and cannot be overridden without `!important` fights | Use `class="btn-red"` (red, bordered, line 571) with a scoped `min-height:48px`. Label text is `Close` (drawer: `Close X-Ray`) |
| C7 | §5.2: re-validate palette "against the actual panel color" | The actual surfaces are **light** `--bg-container #ffffff` / `--bg-panel #f8fafc`; **dark** `--bg-container #0b1526` / `--bg-panel #0d1a30` (the later `[data-theme='dark']` block at 1174–1178 uses `!important` and overrides the earlier `#1e293b` values at 46–49). The ADR validated against `#1e293b` | Re-run `validate_palette.js --surface` for `#ffffff` and `#0b1526` (and `#f8fafc` / `#0d1a30` for panels) |
| C8 | Journal postage basis `Label tag` / `Billing CSV` / `Missing` | Both write the same column (`actual_shipping_cost`); nothing records the source | Phase 1 basis values are `Recorded` / `Missing` / `None`. Splitting needs a new column (Phase 2) |
| C9 | §5.3 persistence `{ lens, sort, groupBy }` | Group-by is Phase 2 (intake §1) | Persist `{ v, lens, sort }` only |
| C10 | §5.3 search has an operator set (`net:`, `type:`, `ch:`, …); §1 and ADR §4.1 put operators in Phase 2; the §6 test guide uses `search type:gift` | Internal contradiction | Q-L. Plan default: Phase 1 = plain text; operators Phase 2; drop `type:gift` from the Phase 1 guide |
| C11 | P0.4: rename the pane card "All-Time Captured (Gross)" to "All-Time Customer Charges" but keep `data-kpi-id="statRevenuezGross"` | Clicking it would open the Gross lens (ex-tax, ≈$6.0k) from a card showing charges (≈$6.2k). That breaks the intake's own rule "no row opens a report with a different total" | Q-K. Plan default: repaint the card with Gross ex-tax and title it "Gross Revenue (ex-tax)"; customer charges live in the bridge |
| C12 | ADR §2.2: `EXCHANGE_CREDIT` is "In Customer charges: —" but "Gross = charges + refunds + tax passthrough" and P0.2 acceptance "charges − refunds − tax = gross" | With a $20.00 unspent exchange credit in Gross but not in charges, the identity fails by $20.00 | `EXCHANGE_CREDIT` **counts inside Customer charges** (bridge row 1 shows "includes $X exchange credit"). Correct ADR §2.2 |
| C13 | P0.2/D-H frame the refund tax split as a Gross-only presentation issue | The engine subtracts the **whole** concession from net (`r.net -= trueConcessionRefund`, line 447). Refunded tax was never in net, so the tax portion understates Net. Exact Gross needs `net -= (concession − taxRefunded)`. Worked case in §9.2 FX-7 (+$1.58 on one order) | D-H changes **Net as well as Gross**. Q-H restated |
| C14 | P0.5: "Unit/fixture test of the net formula" for the webhook | `index.ts` is a Deno edge function with inline logic; jest here has no TS transform and cannot import it. A copy in a test repeats C1 | Verification is a **local `supabase functions serve` run against the sandbox DB (127.0.0.1:54321)** with a signed fixture payload, plus code review. Record "no automated webhook test" as a known gap (R14) |
| C15 | Journal and engine fields added freely | The CSV import commit (`sales-module.js` 760–769) spreads each engine row into `.insert()` after deleting an **explicit blocklist** (line 763). New engine fields would reach PostgREST (`PGRST204 column not found`). `isCostOnlyItem`, `engineGrossCaptured`, `applied_order_refund` are already absent from that list, so the path may already be broken | All new engine output lives under **one key** `engineParts`; add `'engineParts'` to the blocklist; verify the import path in sandbox mode and report whether it was already broken |
| C16 | §6: load the module "through a `vm`/jsdom context" | Unnecessary. Classic scripts attach to `window`; the engine test does `require(...)` in jest-jsdom | Use `require`. Keep the module free of load-time DOM access. Stub only `requestIdleCallback`, `IntersectionObserver`, `HTMLDialogElement.showModal/close` if absent |
| C17 | "re-open on the same order when the Sandbox closes" | Nothing signals Sandbox close. `closeMathSimulator()` (`sales-module.js:1122`) is called by two delegator tokens | Add `window.dispatchEvent(new CustomEvent('neogleamz:sandbox-closed'))` at the end of `closeMathSimulator()` |
| C18 | Error feedback via existing patterns | `showToast` (`index.html:4367`) is a z-index 2000 div; a `showModal()` dialog sits in the top layer **above everything**, so toasts and `setMasterStatus` text are invisible while it is open. (`socialz-module.js:87` redefines `showToast` too) | All dialog feedback goes in an in-dialog `role="status"` region via `textContent`. Never call `showToast` from the module |
| C19 | (not mentioned) | `eslint.config.mjs` has an explicit globals allowlist and `no-undef: warn`. `requestIdleCallback`, `IntersectionObserver`, `requestAnimationFrame`, `HTMLElement`, `HTMLDialogElement`, `KeyboardEvent` are **not** listed. The zero-warning rule is in Reference line 203 | Always use `window.`-qualified access (the `socialz-module.js:34` style). Do **not** edit `eslint.config.mjs` |
| C20 | (not mentioned) | `scripts/nomenclature-audit.js` (pre-commit, advisory `--warn --changed-only`) flags **any identifier containing "Bridge" longer than 6 chars**, camelCase `Prod`, and `Salez`/`Salz`/`Nexl` (N4); un-prefixed localStorage keys (N5); dead emitters (N2 CRITICAL) | Name code `pfWalk…` / `pf-walk` (user-facing text may say "Penny Bridge"); avoid `Salez`/`Prod[A-Z]`; key `sk8lytz_forensicz_v1` conforms; every `data-click` token needs a `case`; no `id` inside `<template>` clones |
| C21 | "dispatch `neogleamz:processed-sales`; open dialog re-renders" | The hub stats (`syncStatzStats`) are only repainted by `updateHubStats` (tab switches, realtime queue). A local `updateSaleType` re-runs the engine but the hub card stays stale until the next tab switch. `updateHubStats` runs 13 syncs | Engine file registers a listener for the new event that calls only `syncStatzStats()` and `syncOrderzStats()` |
| C22 | §5.4 says the STATZ-pane charts "read journal totals" in Phase 1 while §1 puts "compact bridge and monthly trends" in Phase 2 | Ambiguous | Phase 1 = rewrite the **datasets** of the existing waterfall and doughnut, and the per-day trends series, to read journal totals. No new chart, no monthly bucketing |

### 1.3 New findings not in the intake plan

| # | Finding | Evidence | Handling |
|---|---|---|---|
| N1 | **No `<dialog>` and no `<template>` exists anywhere** in `index.html` or `assets/js`; every modal is a `.modal-overlay` div. Reference §6A line 559 mandates `class="modal-overlay"` for all overlays | grep for `<dialog`, `showModal(`, `<template` returns nothing | First-of-kind. Q-M (dialog vs overlay) and a Reference exception line (§13) |
| N2 | The rounding policy is undefined. Fees (`amt × 0.029 + 0.30`, `× 0.2388`), live COGS and snapshot COGS (webhook writes unrounded floats) have sub-cent fractions. Rounding components separately can differ ±1¢ from rounding the net, so "Σ journal = engine net in cents" would fail on most non-eBay orders and raise false "doesn't reconcile" flags | engine 169/167, webhook 527, ADR replica "$545.209668" | Engine **quantizes each money component to cents** (half away from zero) before netting (Q-I). Shifts totals by a few cents |
| N3 | The backfill script already requests `transactions { fees { amount } }` and writes `payout = amount − fees`, which is a **real Shopify Payments figure** where Shopify returns fees. The webhook's `orders/updated` path then **overwrites `actual_payout` with the estimate** (`index.ts:625`, `updatedPayout = row.total − row.transaction_fees`). The ADR's "no trustworthy source exists" and "circular agreement" need nuance: web-order estimates and real fees converge at 2.9%+$0.30, so agreement proves nothing either way | `backfill…js` 60–127, `index.ts` 622–630 | §6.9: spike step "find rows where `actual_payout` ≠ `total − (0.029·total+0.30)`". Webhook must not clobber a non-estimate payout (needs a basis column, Phase 2). Q-S |
| N4 | `else if (tot > 0 && lineRevenue === 0) lineRevenue = tot` (engine 360) fires for **cost-only rows that carry the order total** (webhook puts `total` on the first active row, which may be a fully-discounted Gift). That row then gets phantom revenue in net and in the fee base while Gross excludes it | engine 357–361; webhook 471, 549 | Do not change in Phase 0. The journal surfaces it as `RESIDUAL` + "doesn't reconcile". Logged as D20 (Q-F) |
| N5 | Engine adds line revenue to **net** for Gift/Warranty/NEEDS ATTENTION rows with a non-zero price, while `engineGrossCaptured` zeroes them. Reference §10.D says cost-only rows must zero gross revenue and compute only COGS/shipping loss | engine 427 vs 439; Reference 726 | Same handling: `RESIDUAL` + flag, logged as D21 (Q-F). Fixture FX-11 |
| N6 | The delegator has **no `keydown` listener** and Escape/`cancel`/`close` events on a dialog do not bubble | delegator listener list | Dialog-level `keydown`, `cancel`, `close` listeners bound once per open with an `AbortController` |
| N7 | `.kpi-row` has **no focus style**; hub card parent also has `data-click` | `index.html` 231–234, 2271 | Scoped `.kpi-row[role="button"]:focus-visible` outline. Delegator uses `closest('[data-click]')`, so the row (innermost) wins and the card action does not fire |
| N8 | Master Reference **duplicates whole sections** (§2 appears at lines 226 and 354; Dynamic Event Delegation at 205 and 324; Local State Caching Matrix at 220 and 343; close-button standard at 299 and 427) | Reference headings | Edit **both** copies |
| N9 | Reference §2.G mandates `✕ CLOSE` and an absolutely-positioned close button; §2.J allows inline `onclick`. CLAUDE.md forbids both | Reference 299–303, 269–271 | CLAUDE.md wins. Q-N asks for permission to correct the Reference |
| N10 | `Chart.js` waterfall is module-level (`waterfallChart.destroy()` exists at `analytics-module.js:97`). The doughnut takes `totals.shipping`, which **includes label cost on voided rows** that net excludes | analytics 160, 167; engine net forced to 0 for voided | Doughnut/waterfall read journal values (postage "as included in net") |
| N11 | The two **↻ BACKFILL** buttons have no mutex (`confirm()` only); `forEach(async …)` sibling writes in `updateSaleType`/`updateSaleCell` are fire-and-forget, so renders can run before writes finish | `index.html` 2954, 2988; `sales-module.js` 985, 1061 | Boy Scout item (one only): give the BACKFILL buttons the mutex. Sibling-write race is logged as known debt |
| N12 | `types/types.ts` `sales_ledger` is stale (no `line_item_id`, no `recipe_item_uuid`). `line_item_id` is nullable `varchar`, legacy rows have NULL or `''` | `types.ts` 1422+, migration `20260630042151` | Carrier ordering must handle NULL/`''` ids. Not fixing `types.ts` here |
| N13 | `'Refund'` rows are excluded from **both** the 82 and 86 unit counts (`isRealSale` has no `'Refund'`), yet the engine treats them as revenue (fallthrough) | `sales-module.js` 860; engine 356 | Q-B (sub-question) |
| N14 | `socialz-module.js:92` uses the FORBIDDEN ternary but across two lines, so the scanner misses it | scanner is per-line | Out of scope; add to Technical Debt |

---

## 2. Scope check and Roadmap

**Is the true scope larger than the ledger line?** Yes. The ledger line reads as one task with two phases. Measured scope:

- **9 engine call sites** (`sales-module.js` 469, 678, 833, 977, 1049, 1356, 1424, 1624; `analytics-module.js` 330) plus **7 `cogs_at_sale` writers** (6 client, 1 webhook). Every engine change shifts ORDERZ, ACTUAL NET, SANDBOX NET, STATZ hub, STATZ pane and (for stored `net_profit`) CEO/SIMULATORZ numbers at once.
- **First `<dialog>` and first `<template>` in the codebase**, about 150 lines of markup, about 40 lines of templates, about 250 lines of CSS in a 650 KB `index.html`, and a 900–1,200 line new module.
- **Two out-of-band operations** that need explicit owner approval (webhook deploy, data repair) and cannot be tested by jest.
- **20 owner questions**, five of which change dollar values (rounding, refund tax, carrier fallback, units, refund model).
- **A data gap larger than the feature:** 40 of 71 revenue orders have no label cost (about $364). Net stays overstated by roughly that amount until the label-cost source is fixed (D15). PROFIT FORENSICZ will *display* it but not fix it.
- **Documentation debt:** duplicated Reference sections, two wrong Reference sections, a contradictory close-button standard.

**Forward-looking Roadmap (likely future batches, each its own ledger item):**

| Batch | Contents | Depends on |
|---|---|---|
| B1 (this) | Group 1 Phase 0a client truth fixes + Group 2 Phase 1 modal | Owner answers §3 |
| B1-ops | Phase 0b: webhook deploy, payout repair, replay of refund-bearing orders | B1 Group 1 merged; owner approvals |
| B2 | Phase 2a: search operators, group-by pivots, custom ranges/quarters, remaining flags (stored-net drift, unknown type, COGS fallback, tax-on-cost-only) | B1 |
| B3 | Phase 2b: STATZ-pane compact bridge and monthly trends; repoint ACTUAL NET to the new modal and retire `actual-net-modal`; retire legacy Gross/Net KPI generators; Mermaid removal of `ActualNetModal` | B1, B2 |
| B4 | **Label-cost source fix** (D15/D-D): Billing CSV importer or Shopify label capture, backfill, `postage_source` basis column (schema + Reference update) | Owner root-cause answer (Q-D) |
| B5 | **Fee source** (DR-4): spike result, per-channel fee table (new table, RLS), `fee_source`/`payout_source` column, webhook stops clobbering real payouts, eBay/Etsy/TikTok report importers | Q-C, Q-S |
| B6 | **Exact refunded tax** (`refunded_tax` column from Shopify `refund_line_items[].total_tax`), replacing the pro-rata stopgap | Q-H |
| B7 | D19/D20/D21 engine behavior changes after owner review (refund-loss zeroing, replacement at list price, donor label double count, `lineRevenue = total` fallback, cost-only line revenue in net) | Q-F |
| B8 | Security debt: `click_openPdf` URL-scheme check (HIGH), unescaped DB interpolation in `sales-module.js`/`kpi-reports-module.js` (MEDIUM), `printKPIReport`-style head-dropping in `inventory-module.js:1059` and `production-module.js:2422`, `socialz-module.js:92` ternary | Independent |
| B9 | Phase 3: `sales_orders` header table, `v_profit_journal` `security_invoker` view, period comparison, tax by state, saved views | B4–B6 |
| B10 | Test infra: Deno test harness for webhook math; shared pure-math module consumed by webhook and engine | Independent |

---

## 3. Questions for the owner (do not proceed on these without an answer or explicit acceptance)

Format: **question** · *plan assumes (reversible, not a decision)* · effect. **Blocking Group 1** is marked.

### 3.1 Intake decisions D-A … D-H, restated with what verification added

- **Q-A (rename)** Rename "Pure Net Margin" to "Net Profit" with margin % moving under the lens tile? · *Yes* · label only.
- **Q-B (units)** 82 (Standard + Exchange Replacement) or 86 (`isRealSale`, counts Pre-Ship/Post-Ship donors)? **Sub-questions:** (i) the 3 `'Refund'` rows are in neither number today but are revenue in the engine. If D-G keeps the line, they are kept units, so the count would be 82 + their qty (at least 85). Include them? (ii) Should ORDERZ "Unit Vol Deployed" and Warranty Burden % also change to the kept-unit count? · *82 as the ADR defined it, plus `'Refund'` rows only if Q-G = keep line; ORDERZ left unchanged (new `unitsKept` field)* · **Blocking Group 1** (changes Net per Unit).
- **Q-C (eBay rate)** Real eBay fee (final value + promoted + per-order)? It drives about 72% of fees. · *Keep 23.88%, badged Estimated* · none in Phase 0–1.
- **Q-D (label-cost gap)** Why were label costs not recorded after 2026-06-05 (the `Label:` tag habit? the Billing CSV import?). Fix at the source, then backfill. · *No postage guess in the UI; flagged "No label cost recorded"* · Net stays overstated by about $364 until fixed. Also confirm that local pickup/`manual` orders legitimately have no label (flag false positives).
- **Q-E (sign-ups)** Re-confirm production sign-ups are still disabled (set 2026-06-17); any authenticated account reads all financial rows. · *Group 2 does not merge, and the Export CSV button is omitted, until confirmed* · **Blocking Group 2 merge.**
- **Q-F (D19 plus new D20/D21)** Confirm or correct each inferred behavior: refund-loss lines zeroed with no money refunded (#1041, #1014); Exchange Replacement valued at list price (#1017); donor label counted twice (#1019); **D20** `lineRevenue = order total` fallback applies to cost-only rows carrying the total (N4); **D21** cost-only rows with a non-zero price still add revenue to net (N5). · *No behavior change; the journal shows `RESIDUAL` and flags them* · none in this batch.
- **Q-G (partial refund model)** Keep the line and deduct the refund (customer kept the item), or void the line like the existing "Partial Refund" type? **Also:** the webhook uses one `'Refund'` type for both `refunded` and `partially_refunded`. A full amount-only refund with no return would be "keep line, deduct everything", so Net becomes a loss of COGS + label. Is that the intended treatment, or should full refunds map to a refund-loss type? · *Keep line, deduct refund; no webhook type change* · changes Net on #1005/#1009/#1063 after a replay. **Blocking Group 1** (P0.5 mapping).
- **Q-H (refund tax split)** How much of a refund is sales tax? **Restated:** this changes Net too (C13). Shopify's refund payload carries exact tax (`refund_line_items[].total_tax`), so pro-rata is only a stopgap. · *Pro-rata by order tax ÷ order charges; exact tax column deferred (B6)* · upper-bound illustration in §10: about +$1.51 on both Gross and Net if every refunded order carried the average 3.06% tax share. **Blocking Group 1.**

### 3.2 New questions

- **Q-I (rounding policy)** Quantize fees, live COGS, snapshot COGS and the refund tax split to cents inside the engine, so cents reconcile exactly? · *Yes, half away from zero* · totals move by a few cents. The alternative is a visible `ROUNDING` bucket. **Blocking Group 1.**
- **Q-J (carrier fallback)** When an order has no revenue-bearing fulfilled row, use this order: revenue-bearing unfulfilled → any non-voided non-donor row (even cost-only) → first row (any type) unless **all** rows are IGNORE. And when the carrier is cost-only, include customer-paid shipping/tax in Gross? · *Yes (§5.1.3)* · can move Gross on all-cost-only orders with shipping; measured by the diff harness. **Blocking Group 1.**
- **Q-K (STATZ-pane card)** The "All-Time Captured (Gross)" card: repaint with Gross ex-tax and rename (assumed), or keep customer charges with its own non-Gross target? · *Repaint as Gross ex-tax* · label and value only.
- **Q-L (search operators)** Phase 1 plain text only (ADR phasing) or include an allowlisted operator set now? · *Plain text; operators in B2* · changes the manual test guide.
- **Q-M (dialog vs overlay)** The ADR chose `<dialog>.showModal()`. It gives native focus trap/Escape/inert background but it (a) is the first one in the app, (b) violates Reference §6A "all modals use `.modal-overlay`", (c) sits above the Sandbox (forces close-and-reopen), (d) hides toasts. A `.modal-overlay` at z-index 10005 sits below the Sandbox (no close/reopen) but needs a hand-written focus trap and Escape handling. · *`<dialog>` per the ADR, with a documented Reference exception* · changes Group 2 plumbing, not the data model.
- **Q-N (Reference contradictions)** Approve correcting Reference §2.G (`✕ CLOSE`, absolute positioning) and §2.J (inline `onclick`), which contradict CLAUDE.md? · *CLAUDE.md wins; Reference edit proposed in §13* · docs only.
- **Q-O (qty edit snapshot)** When `qty_sold` changes on a row that has a snapshot, scale the snapshot per unit (preserves frozen unit cost) or re-snapshot at today's cost? · *Scale per unit; recipe change re-snapshots at live cost* · only for future edits.
- **Q-P (Reference commit timing)** CLAUDE.md exempts the Master Reference from per-task micro-commits (they sync at `/wind-down`) yet requires Mermaid/schema updates "simultaneously". `/bucketlist` stages every listed file. Commit Reference edits in the batch commit or leave to `/wind-down`? · *Edit during the task; commit with `/wind-down`* · process only.
- **Q-Q (diff harness data)** May the implementer export the live `salesDB` to the gitignored `scratch/` (with `*_hash` columns stripped) to run an old-vs-new per-order diff? · *Yes, strip PII hashes, never commit* · needed to confirm §10; no substitute exists without DB access.
- **Q-R (merge order)** Approve shipping Group 1 as its own merge before Group 2 (§12), and Phase 0b ops (webhook, repair) as separate approvals? · *Yes*.
- **Q-S (actual payouts)** Has `scripts/backfill-shopify-operational-data.js` been run in production, and on which orders? If yes, some `actual_payout` values may be **real Shopify Payments** figures that later webhooks overwrote. Treat any order whose payout ≠ the estimate formula as a candidate "Actual" for the spike? · *Spike only; every fee stays Estimated in Phase 1* · fee basis.
- **Q-T (print/pop-ups)** Is a pop-up print window acceptable, or should P&L print use an in-page print stylesheet? · *Pop-up with the sanitized static-head pattern (§8.5)* · UX only.

---

## 4. Design contracts

### 4.1 Engine output contract (`runForensicAccounting`, additive only)

Every processed row keeps all current fields. New output lives under **one key**, `engineParts` (blocklisted at `sales-module.js:763`, C15). All money values are dollars quantized to 2 decimals (Q-I).

| Field | Meaning |
|---|---|
| `v` | `1` |
| `cogsLine` | Snapshot-or-live line total **before** type zeroing (what writers may persist) |
| `cogsBasis` | `'Snapshot'` / `'Live fallback'` / `'None'` (basis of `cogsLine`) |
| `productSales`, `discount` | `lineRevenue + discount` and `discount` when the row is revenue-bearing (not voided/donor/cost-only) **and** `lineRevenue ≠ 0`; else `0` |
| `shipCollected` | Order shipping (max across rows) on the **carrier row only** |
| `taxCollected` | Order tax on the carrier row only |
| `taxRefunded` | Pro-rata tax share of the concession on the carrier row only |
| `exchangeCredit` | `unspentExchangeCredit` on the carrier row only |
| `concession` | `trueConcessionRefund` on the carrier row only (equals `applied_order_refund`) |
| `feeBasis` | `'Estimated'` / `'None'` |
| `postageInNet` | Label cost actually included in `net` (0 for voided rows) |
| `postageBasis` | `'Recorded'` if `actShipCost > 0`, else `'Missing'`; `'None'` for voided/donor |
| `isCarrier`, `carrierTier` | boolean; `1`–`4` (§5.1.3) |

Unchanged consumers: `engineGrossCaptured` stays "charges after refund concession, including tax"; `applied_order_refund` stays the full concession; per-row `net` keeps adding each row's own `forensic_shipping` (so per-row ORDERZ nets stay stable). The journal reconciles at the **order** level; any difference becomes `RESIDUAL`.

### 4.2 Journal data shapes (integer cents, round half away from zero)

`toCents(x) = sign(x) · round(|x|·100 + 1e-7)` (so 0.285 → 29, 1.005 → 101, −0.285 → −29).

```
window.buildProfitJournal(processedRows) -> {
  version: 1,
  orders:  Order[],      // Order.idx === index in this array (stable, used in data-pf-idx)
  entries: Entry[],
  summary: Summary
}

Order {
  idx: int, orderId: string,            // orderId only ever rendered with textContent
  date: 'YYYY-MM-DD'|'', dateKey: int,  // YYYYMMDD, 0 if invalid
  month: 'YYYY-MM'|'',
  channel: 'web'|'ebay'|'etsy'|'tiktok'|'manual'|'draft'|'other',   // normalized allowlist
  typeKeys: string[],                   // from the transaction-type allowlist, else 'other'
  lineCount: int, unitsKept: int,
  cents: { charges, refunds, taxPassthrough, gross, fees, postage, cogs, net, residual },
  engineNetCents: int,
  basis: { fees:'Estimated'|'None', postage:'Recorded'|'Missing'|'None',
           cogs:'Snapshot'|'Live fallback'|'Mixed'|'None' },
  flags: ('lost'|'noreconcile'|'nolabel'|'feesest')[],
  lines: [{ sku, recipe, qty, type, cogsCents, cogsBasis, revenueCents }],  // display via textContent only
  searchBlob: string                    // lowercase, fields joined by '\u0001'
}

Entry { orderIdx:int, lineIdx:int(-1 = order level), bucket:BucketKey, cents:int,
        basis:'Estimated'|'Snapshot'|'Live fallback'|'Recorded'|'Missing'|'Engine'|'Pass-through'|'Refund record',
        note:string }                   // note is a fixed phrase from code constants, never DB text

Summary { orderCount, rowCount, cents:{ same keys as Order.cents },
          unitsKept, taxCollectedCents, cogsSnapshotCents, cogsFallbackCents,
          closesCount, closesTotal, actualInputsCount, flagCounts:{lost,noreconcile,nolabel,feesest} }
```

Buckets and signs: `PRODUCT_SALES +`, `DISCOUNTS −`, `SHIPPING_COLLECTED +`, `TAX_COLLECTED +`, `EXCHANGE_CREDIT +`, `REFUNDS −`, `TAX_PASSTHROUGH −` (= −(taxCollected − taxRefunded)), `PROCESSING_FEES −`, `LABEL_POSTAGE −`, `COGS −`, `RESIDUAL ±` (always emitted last: `engineNetCents − Σ(all other entries except the tax pair)`, which is 0 for clean orders).

Identities (cents, enforced by tests):

```
charges = PRODUCT_SALES + DISCOUNTS + SHIPPING_COLLECTED + TAX_COLLECTED + EXCHANGE_CREDIT
gross   = charges + REFUNDS + TAX_PASSTHROUGH
net     = gross + PROCESSING_FEES + LABEL_POSTAGE + COGS + RESIDUAL   (and == engineNetCents)
```

Flags: `lost` = `net < 0`; `noreconcile` = `residual ≠ 0`; `nolabel` = revenue-bearing, any row fulfilled, postage cents = 0; `feesest` = fees ≠ 0 and basis Estimated (100% today, so it is shown as an informational chip and drives the "Reconciled with estimates" state).

### 4.3 Events

| Event | Dispatcher | Detail | Listeners |
|---|---|---|---|
| `neogleamz:processed-sales` (new) | `sales-module.js` `renderSalesTable()`, immediately after `window.processedSalesDB = a;` (line 878; the in-place sort at 884 follows, so builders must not retain row references or depend on array order) | `{ rowCount, orderCount }` numbers only | (1) `neogleamz-engine.js`: `syncStatzStats()` + `syncOrderzStats()`; (2) PF module: memo invalidation, idle pre-build, re-render if the dialog is open (preserving focus/scroll, never replacing the search input node) |
| `neogleamz:sandbox-closed` (new) | end of `closeMathSimulator()` (`sales-module.js:1122`) | none | PF module one-shot resume (§6.7) |

### 4.4 Delegator tokens (exact names; each needs a `case`; names are globally unique)

| Token | Type | Element / attributes | Handler (`window.…`) |
|---|---|---|---|
| `click_pfClose` | click | Close button | `click_pfClose()` |
| `click_pfLens` | click | tab, `data-pf-lens` ∈ {`gross`,`net`,`roc`,`unit`,`cogs`} | `click_pfLens(el)` |
| `click_pfFocus` | click | formula operand or bridge row, `data-pf-focus` ∈ {`charges`,`refunds`,`tax`,`gross`,`fees`,`postage`,`cogs`,`net`,`units`} | `click_pfFocus(el)` |
| `click_pfRange` | click | `data-pf-range` ∈ {`all`,`ytd`,`d90`,`d30`} | `click_pfRange(el)` |
| `click_pfFlag` | click | `data-pf-flag` ∈ {`lost`,`noreconcile`,`nolabel`,`feesest`} | `click_pfFlag(el)` |
| `click_pfRemoveScope` | click | breadcrumb chip, `data-pf-scope` ∈ {`range`,`search`,`flag`,`focus`} | `click_pfRemoveScope(el)` |
| `click_pfClearAll` | click | Clear all button | `click_pfClearAll()` |
| `click_pfSort` | click | header button, `data-pf-sort` ∈ {`date`,`order`,`channel`,`units`,`charges`,`refunds`,`tax`,`gross`,`fees`,`postage`,`cogs`,`net`,`flags`} | `click_pfSort(el)` |
| `click_pfOpenXray` | click | ledger row, `data-pf-idx` (integer index into `journal.orders`) | `click_pfOpenXray(el)` |
| `click_pfXrayPrev` | click | drawer `‹ Prev` | `click_pfXrayPrev()` |
| `click_pfXrayNext` | click | drawer `Next ›` | `click_pfXrayNext()` |
| `click_pfCloseXray` | click | drawer `Close X-Ray` | `click_pfCloseXray()` |
| `click_pfOpenSandbox` | click | drawer `Open in Sandbox` | `click_pfOpenSandbox()` |
| `click_pfCopySummary` | click | drawer `Copy summary` | `click_pfCopySummary()` |
| `click_pfExportCsv` | click | `#pfExportBtn` | `click_pfExportCsv()` |
| `click_pfPrintPnl` | click | `#pfPrintBtn` | `click_pfPrintPnl()` |
| `click_pfRetry` | click | error banner Retry | `click_pfRetry()` |
| `input_pfSearch` | input | `#pfSearch` | `input_pfSearch(el)` (150 ms debounce inside) |

Total: **17 new click cases + 1 new input case (18 `case` labels)**, added to the click switch (before line 1579) and the input switch (after line 1932). Each handler body is the existing pattern `if (typeof window.click_pfX === 'function') window.click_pfX(el);`. The existing token `click_openKPIReport` is reused: routing lives inside `openKPIReport`. Handlers validate every attribute value against a frozen allowlist and parse indexes with `Number.isInteger` and bounds checks. **No token or attribute ever contains an order id, SKU, city, state, zip or tracking number.** (The delegator logs the token via `sysLog` telemetry; keep tokens static.)

Keyboard (dialog root `keydown`, one listener per open, `AbortController`): `/` focus search; `ArrowUp`/`ArrowDown`/`j`/`k` move the active ledger row (roving `tabindex`); `Enter` on a row calls `row.click()`; `Escape` steps back drawer → search text → close dialog. It calls `stopPropagation()` for every key without Ctrl/Meta/Alt (so `task-engine.js:2213` `t` and `c` shortcuts cannot open the Task Planner behind the modal) and for `Escape` always.

### 4.5 Allowlists and storage

- All enums above are frozen `Set`s in the module. Unknown value: ignore the action and do not throw.
- `localStorage` key `sk8lytz_forensicz_v1`: `{"v":1,"lens":<allowlisted>,"sort":{"key":<allowlisted>,"dir":"asc"|"desc"}}`. Read and write inside `try/catch`. Anything invalid is replaced by defaults (`net`, `date desc`). Search text, range, flags and drawer state are **never stored**; deep links from the hub always open All time with no filters.
- Journal memo: `WeakMap` keyed on the `processedSalesDB` array.

---

## 5. Group 1 — Phase 0 (ordered steps, micro-commit per step, semantic format)

Pre-step **G1.0 (no commit): baseline harness** in `scratch/` (gitignored): load the engine in Node with the same stubs as `tests/ceo-engine.test.js`, run the **current** engine over the exported ledger (Q-Q) and save a per-order CSV (`order_id, captured, net, fee, cogs, postage`). Re-run after each step and diff. This is the receipt for §10.

### 5.1 `assets/js/neogleamz-engine.js`

**G1.1 `fix(engine): snapshot-first COGS and cent quantization` (P0.1 + Q-I)**
1. Add a small private cents-quantizer used for fees, `lineCogs`, concession tax split (half away from zero, +1e-7 epsilon).
2. `lineCogs` = `cogs_at_sale > 0 ? cogs_at_sale : getEngineTrueCogs(recipe) × qty` (parse with `parseFloat`, NaN → 0). **Never multiply the snapshot by qty.** Store `engineParts.cogsLine`, `engineParts.cogsBasis`, then apply the existing type-zeroing rules to produce `cogs`.
3. Per-order cache for live COGS keyed by recipe name, created at the top of `runForensicAccounting` and discarded at return (an engine pass, not global, so BOM edits are never stale).
4. Add `{ val: 'Refund', color: '#8b5cf6' }` to `getTransactionTypeOptions` (lines 172–188) so a `'Refund'` row does not silently render as `Standard` in the dropdown (the select would otherwise change the type on any accidental edit).
5. Tests first: FX-1, FX-2a, FX-2b (snapshot unaffected by recipe cost change, never ×qty).

**G1.2 `fix(engine): deterministic carrier row and IGNORE-only guard` (P0.7)** — rule in §5.1.3 below. Move carrier selection before the `processed` map; derive `src` for the fee from the carrier row, not `processed[0]`; remove fee/concession/credit on all-IGNORE orders; keep per-row shipping in net. Tests: FX-3 (permute input; fails on old code: old captured $80.00 vs new $90.00), FX-6.

**G1.3 `fix(engine): tax memo, refund tax split and kept units` (P0.2 + P0.3)**
1. At the carrier add `taxCollected`, compute `taxRefunded = quantize(concession × totalTaxes ÷ trueOrderCaptured)` (default Q-H), and change the net adjustment to `r.net -= (concession − taxRefunded)`. `engineGrossCaptured` still subtracts the full concession and keeps tax (fee base unchanged). Cost-only carriers now include shipping/tax/credit in `engineGrossCaptured` (Q-J).
2. Emit the remaining `engineParts` fields.
3. Tests: FX-1 (tax), FX-7 (refund tax split, plus the 100%-non-tax alternative), FX-4, FX-5.

**G1.4 `fix(stats): hub card math` (P0.4)** — rewrite `syncStatzStats` (972–984):
- Guard: if `window.salesEngineTotals` is undefined, leave every hub value at `--` (Loading) instead of painting `$0.00`.
- `statStatzRev` ← `totals.grossExTax`; `statStatzNet` ← `totals.net`; `statStatzRoi` ← `net ÷ cogs × 100` with one decimal; `statStatzAvgProf` ← `net ÷ unitsKept` (0 when none); `statStatzRawExp` ← `totals.cogs`. Element ids unchanged.
- Add at file end `window.addEventListener('neogleamz:processed-sales', …)` calling `syncStatzStats()` and `syncOrderzStats()` inside `try/catch` (C21).

### 5.1.3 Carrier selection (spec, deterministic, input-order independent)

Order the rows by `(line_item_id, id, input index)`: NULL/`''` last; digit-only strings compare by (length, then lexicographic); otherwise plain `<`/`>` (never `localeCompare`). Then choose the first row in the first non-empty tier:

1. Revenue-bearing (not voided/donor/cost-only), fulfilled.
2. Revenue-bearing, not fulfilled (a paid, not-yet-shipped order stays `Standard`, per the webhook).
3. Any non-voided, non-donor row (Gift/Warranty/refund-loss/NEEDS ATTENTION), so fee and shipping have a home (net already adds shipping on such rows).
4. First row of any type, **unless every row is `IGNORE`** (then no carrier: no fee, no credit, no concession, net `$0.00`).

Order-level items (fee, `shipCollected`, `taxCollected`, `taxRefunded`, `exchangeCredit`, `concession`, and the fee's `Source`) attach to the carrier only. Return rows in **input order** (callers index positionally, e.g. `forensicResults[0]` in the Sandbox).

### 5.2 `assets/js/sales-module.js`

**G1.5 `fix(sales): totals, event, snapshot guards, sandbox` (P0.2/P0.3/P0.8)**
1. `renderSalesTable` totals (837–878): add `taxCollected`, `taxRefunded`, `grossExTax`, `refunds`, `unitsKept`, `cogsSnapshot`, `cogsFallback` accumulations from `engineParts`; keep `captured`, `units`, `count` as is. `unitsKept` counts `Standard` + `Exchange Replacement` (+ `Refund` per Q-B/Q-G).
2. Immediately after line 878 dispatch `neogleamz:processed-sales` (§4.3).
3. **Snapshot guards:**
   - `updateSaleType` (980, 987): remove `cogs_at_sale` from both the row payload and sibling payloads. Siblings still receive `net_profit` and `transaction_fees`.
   - `updateSaleCell` (1052, 1063): write `cogs_at_sale = engineParts.cogsLine` **only** when `col` is `qty_sold` (Q-O scaling rule) or `internal_recipe_name`. For a recipe/qty change, clone the line with `cogs_at_sale: 0` before calling the engine so it falls back to live cost. Siblings never receive `cogs_at_sale`.
   - Alias resolve (478–485): write `cogsLine` only where the stored snapshot is null/0 (these rows were unmapped, so the snapshot is 0).
   - Sandbox commit (1362, 1388, 1399): drop `cogs_at_sale` from the payload and from the memory mirrors.
   - Sandbox render (1211): `rawCogs` = the snapshot **as stored** (no `× qty`), else `liveCogs`.
4. CSV import insert (763): add `'engineParts'` to the strip list; verify the import path in sandbox mode (C15).
5. `closeMathSimulator()` (1122): dispatch `neogleamz:sandbox-closed` last (C17).
6. Boy Scout (exactly one): the two BACKFILL buttons use `window.executeWithButtonAction` (N11).

### 5.3 `assets/js/analytics-module.js`

**G1.6** `backfillFinancials` (339–343): write `cogs_at_sale` **only where the current value is null/0**, using `engineParts.cogsLine` (never `sim.cogs`); fees/net writes stay. Line 69: repaint `kpiTotalRev` from `grossExTax` and retitle the card in `index.html` (Q-K). Waterfall/doughnut data changes are Group 2.

### 5.4 `index.html`

**G1.7** Hub rows 2276–2280: labels "Gross Revenue (ex-tax)", "Net Profit" (Q-A), "Return on COGS", "Net per Unit Sold", "COGS (Frozen at Sale)"; row 5 `data-kpi-id="statRevenuezCogs"` (ids `statStatz*` unchanged). Pane card 2328 → "Gross Revenue (ex-tax)" (Q-K); card 2336 → "Raw Parts On Hand", keeps `statRevenuezRaw`. Add `title` tooltips with the formula. Check hub-card wrapping at 1280 and 375 px.

**G1.8 `fix(data): page the sales ledger` (P0.9)** Replace the `sales_ledger` query inside `loadData`'s `Promise.all` (line 4712) with a call to a new helper `fetchAllSalesLedgerRows()` that returns `{ data, error }` so the downstream `saleR.error` / `saleR.data` code (4721, 4830, 4852) is unchanged. Keyset pages of 1000 ordered by `id`; stop on an empty page or 100 pages; de-dupe by `id`; sort client-side by `sale_date desc, id desc`; on a page error return `{ data: null, error }` (Error state, not a partial load). Test with a mock that caps pages at 1000 (2,500 rows → 3 data pages + 1 empty; also a mock with cap 500).

### 5.5 `supabase/functions/shopify-webhook/index.ts` (code only; **no deploy without approval**)

**G1.9 `fix(webhook): net without tax; record partial refunds` (P0.5)**
1. Remove `+ rowTax` at 533 and `+ row.taxes` at 624.
2. 493: `rowRefundedAmount = (isReturned || isFirstActiveRow) ? orderTotalRefunded : 0` (the engine takes the max across rows, so duplicates cannot double count).
3. 517: leave `'Refund'` as is (Q-G default). If Q-G changes, only this mapping changes.
4. Do not touch payout/fee logic here (N3/Q-S).
5. Verification: local `supabase functions serve` + signed fixture (partially refunded, fully refunded, tax-bearing) against the sandbox DB; read the rows back (C14).

### 5.6 `scripts/backfill-shopify-operational-data.js`

**G1.10 `fix(scripts): payout hygiene + repair preview` (P0.6)** Group rows by `order_id`; fetch each order once; write order-level `actual_payout` and `refunded_amount` to **one capture row per order** (the row with `total > 0`, else the lowest `id`), and write per-row fields (tracking, status) to all rows. Never set `actual_payout` for non-capture rows. Add `--preview` (default) and `--apply` modes. Preview lists the six duplicated orders (#1020, #1019, #1017, #1006, #1003, #1001), prints current values and writes a rollback CSV to `scratch/`; `--apply` requires an explicit flag and prints the exact `UPDATE` count. The repair itself runs only after owner approval (Q-R). `actual_payout` is never mapped to `dbActualPayout`.

### 5.7 `tests/`

**G1.11** New `tests/forensic-engine.test.js` (fixtures §9.2, permutation and property tests §9.3). `tests/sales-engine.test.js` stays untouched. Also a paging test for G1.8 using an extracted pure pager.

### 5.8 Docs (P0.10; committed per Q-P)

Correct Reference §10.B, §10.C (draft text in §13), the STATZ pane description, the localStorage matrix and the event list; update the ADR (status, C12, D20/D21, C8).

---

## 6. Group 2 — Phase 1 (ordered steps)

### 6.1 `assets/js/profit-forensicz-module.js` (new; loaded after `kpi-reports-module.js`, `index.html:6195`, with the same `?v=` token form so `scripts/bump-system-version.js` rewrites it)

**G2.1 `feat(forensicz): journal builder`** — `buildProfitJournal` (§4.2): pure and read-only, no DOM at load time, no `var`, `Map` keyed by order id (`__proto__` and `constructor` are legal order ids; the engine's own `orderGroups = {}` is not safe for them, but the journal must be). Memo in a `WeakMap`. Idle pre-build with `window.requestIdleCallback ? requestIdleCallback(…, { timeout: 2000 }) : setTimeout(…, 200)`. Search blob fields: order id, SKU, recipe, channel label, type labels. Excluded: city, state, zip, tags, tracking (Phase 2 / PII-adjacent).

**G2.2 `feat(forensicz): dialog renderer`** — `window.openProfitForensicz({ lens, trigger, resume })`:
- Build or reuse the journal inside `try/catch`.
- State object `{ lens, range, q, flag, focus, sort, drawerOrderId }`. Selection is kept by **order id string in memory**, re-resolved to the new `idx` after every rebuild; if it disappeared, close the drawer and say so in the status region.
- Scope filter produces an array of order indexes; bridge, tiles, flags, headline and ledger totals are all sums of per-order `cents` over that array, so the totals row equals the bridge by construction.
- Sorting works on index arrays and precomputed keys with one cached `Intl.Collator('en', { numeric: true })`.
- Render: ≤1,000 rows in one pass via `<template>` clone into a `DocumentFragment`; above that, 200-row pages with an `IntersectionObserver` sentinel.
- Per-render `AbortController`; dialog-lifetime `AbortController` (aborted in the `close` event handler together with observer `disconnect()`, `clearTimeout` of the search debounce and idle callbacks).
- Escape: `keydown` handler does `preventDefault()` and steps back; `cancel` is a fallback that `preventDefault()`s while a step remains. **Verify in Chrome** that a second Escape without intervening user activation still steps back (Chrome limits repeated `cancel` prevention).
- Focus: on open → the active lens tab; on close → the trigger (or `document.activeElement` before open if the trigger is gone).

**G2.4 `feat(forensicz): export and print`** — see §8.4–§8.5.

### 6.2 `index.html` — markup, templates, CSS (G2.2, G2.5)

Wrap everything in sentinel comments `<!-- PF:BEGIN -->` … `<!-- PF:END -->` so tests can extract the real markup. Place after the `kpiReportModal` block (~line 3725). No inline handlers, no ids inside `<template>`, ids only on singletons.

Static dialog structure (outline, not final HTML):

```
<dialog id="profitForensiczModal" class="pf-dialog" aria-labelledby="pfTitle">
  .pf-shell [data-pf-ref="shell"] aria-busy
    header.pf-head   h2#pfTitle "PROFIT FORENSICZ"   p#pfHeadline[aria-live=polite]  ("Per $100 customers kept: …")
                     actions: button#pfExportBtn.btn-green  "Export CSV"   click_pfExportCsv
                              button#pfPrintBtn.btn-blue    "Print P&L"    click_pfPrintPnl
                              button#pfCloseBtn.btn-red     "Close"        click_pfClose
    div.pf-status[role=status][data-pf-ref="status"][hidden]          (Loading / Error text, textContent only; Retry button click_pfRetry)
    section.pf-scope
        div[role=group][aria-label="Date range"]  4 × button[aria-pressed][data-pf-range]
        input#pfSearch[type=search][maxlength=80][data-input="input_pfSearch"][autocomplete=off]
        span.pf-count[aria-live=polite]      ol.pf-crumbs      button "Clear all" click_pfClearAll
    div.pf-lenses[role=tablist]   5 × button[role=tab][aria-selected][tabindex][data-pf-lens]
                                      children: span.label, strong.value, small.note
    div.pf-receipt[role=tabpanel][aria-live=polite]   operand buttons (static slots, text set per lens)
    div.pf-two-col
        section.pf-walk[aria-label="Penny Bridge"]            (identifier deliberately not "Bridge", C20)
            h3 "PENNY BRIDGE"    div.pf-integrity  2 pills: "Closes to the cent n/N" · "Actual inputs n/N"
            ol.pf-walk-rows   8 fixed li > button.pf-wrow[data-click=click_pfFocus][data-pf-focus]
                li order: charges(=) refunds(−) tax(−) gross(=) fees(−) postage(−) cogs(−) net(=)
                each button: span.sign  span.label  span.amount  span.pct  span.bar[aria-hidden]  (--pf-w custom property)
            li.pf-unexplained[hidden] (red step, click_pfFlag noreconcile)      div.pf-residual[role=status]
        section.pf-flags[aria-label="Red Flagz"]   h3 "RED FLAGZ"   4 fixed li > button[data-click=click_pfFlag][data-pf-flag][aria-pressed]
    section.pf-ledger
        h3 "ORDER LEDGER"
        div.pf-ledger-main (flex row)
            div.pf-table-wrap[tabindex=0]
                table.pf-table  thead th[scope=col][aria-sort] > button[click_pfSort][data-pf-sort]  (13 columns)
                                tbody[data-pf-ref="rows"]        tfoot tr.pf-totals (sticky; must equal the walk)
            aside.pf-xray[hidden][aria-label="Order X-Ray"]
                header: h3 "ORDER X-RAY"  span order id (textContent)  buttons ‹ Prev · Next ›  · button.btn-red "Close X-Ray"
                mini walk (6 rows, dl)     ul[data-pf-ref="xr-lines"]     ol[data-pf-ref="xr-entries"]
                div residual check    ul flags
                footer: button.btn-blue "Open in Sandbox"   button.btn-ghost-base "Copy summary"
```

Templates (three only; the walk and flags are fixed-structure, so they are static):

```
<template id="pfTplLedgerRow">
  tr.pf-row[tabindex=-1][data-click="click_pfOpenXray"][data-pf-idx]
     td.date  th[scope=row].order  td.channel  td.units  td.charges … td.net  td.flags(span.pf-chip*)
<template id="pfTplXrayLine">
  li.pf-xl  span.name  span.qty  span.type  span.cogs  span.pf-badge[data-pf-basis]
<template id="pfTplXrayEntry">
  li.pf-xe  span.sign  span.label  span.amount  span.pf-badge[data-pf-basis]
```

`data-pf-basis` values come only from the allowlist (`snapshot`, `fallback`, `estimated`, `recorded`, `missing`, `engine`, `passthrough`, `refund`). Row/button heights at least 48px (`min-height: 48px`), flex/grid with `clamp()`/`min()`, no `position:absolute`, no negative margins. Sticky header/totals use `position: sticky`. At ≤600px the drawer replaces the table (flex swap, not an overlay) and walk rows stack to two lines. All CSS is scoped under `#profitForensiczModal`, tokens `--pf-*` set on the dialog with a `[data-theme="dark"]` override. Colors: totals neutral, net teal, money-out orange, money-in blue, pass-through slate, **after re-validating against `#ffffff`/`#f8fafc` and `#0b1526`/`#0d1a30` (C7)**. Typography: body inherits Righteous; numerals `'JetBrains Mono', monospace` (as `.kpi-row strong`). Sign is never color-only: `−`/`+`/`=` glyphs and text. Add `.kpi-row[role="button"]:focus-visible` outline (N7).

Hub row changes: the five STATZ `.kpi-row`s gain `role="button"`, `tabindex="0"`, `aria-haspopup="dialog"`.

### 6.3 `assets/js/kpi-reports-module.js`

**G2.3** `openKPIReport` (6–59): at the top, if `kpiId` is in the frozen map `{ statRevenuezGross:'gross', statRevenuezNet:'net', statRevenuezROI:'roc', statRevenuezYield:'unit', statRevenuezCogs:'cogs' }` and `typeof window.openProfitForensicz === 'function'`, call `openProfitForensicz({ lens, trigger: el })` and return **before** touching `#kpiReportModal`. **Fallback:** if the module is missing, fall through to the legacy generators (Gross/Net) or the existing "under construction" text, so the hub is never a dead click. `statRevenuezRaw` and `statRevenuezBuilt` unchanged.
`printKPIReport` (130–164): write a static head literal plus `DOMPurify.sanitize(bodyFragment)`, set the title as a property, null-check `window.open` (§8.5). The Boy Scout slot is already spent on the BACKFILL mutex; this fix is in scope, not extra.

### 6.4 `assets/js/system-event-delegator.js`

Add the 18 cases from §4.4 (17 click, 1 input). Click cases before line 1579 (`}` closing the switch), the input case after `input_window_filterRecipeList`. Keep case labels unique (ESLint `no-duplicate-case`, Reference §12.D).

### 6.5 STATZ pane (`analytics-module.js`, G2.5)

`renderAnalyticsDashboard`: call `window.buildProfitJournal(window.processedSalesDB)` when available (memoized, read-only). `renderWaterfallChart`: data series become charges, refunds, tax, Gross, fees, postage, COGS, Net (floating `[start,end]` bars as today). `renderExpenseDoughnut`: COGS, postage, fees, net from the journal. `renderTrendsChart`: per-day gross ex-tax and net from journal orders. **Chart.js:** keep the module-level `destroy()` and add `window.Chart.getChart(ctx)` destroy before each `new Chart(...)`. Fallback if the journal is unavailable or throws: the existing `salesEngineTotals` rendering, and `sysLog` the failure.

### 6.6 Four-state UX (every data component)

| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Modal shell | Tiles `--`, status "Reconciling N rows…" only if the build exceeds 150 ms, `aria-busy="true"` | Banner via `textContent`; tiles fall back to `salesEngineTotals` (Gross ex-tax, Net, COGS); Retry (`click_pfRetry`) rebuilds | "No orders yet" with no filters | Normal, or "Reconciled with estimates (fees n/N estimated)" |
| Penny walk | Previous render at 40% opacity (no skeleton flash) | Plain table of the same numbers with "numbers below are exact" | Flat baseline "Nothing to reconcile" | `✓ Residual $0.00` chip, or a red Unexplained step that scopes to `noreconcile` |
| Ledger | Rows dimmed, "Updating…" | A row that fails to build shows "Engine error", counted, never dropped | "No orders match this scope" + Clear all | Sticky totals row equal to the walk |
| X-Ray | "Loading #…" | "Journal unavailable, engine math shown" (uses `engineNetCents`) | "No line items (orphan order)" | Mini walk closes to $0.00 or shows the residual |
| STATZ charts | Existing | Fallback to `salesEngineTotals` | Existing | Journal-backed |
| Hub card | `--` until the engine has run | Last painted values stay | `$0.00` only when the engine ran with zero rows | Painted values |

### 6.7 Open in Sandbox vs `<dialog>` top layer

1. `click_pfOpenSandbox` reads the selected order id from in-memory state (never from the DOM).
2. Save `resume = { orderId, lens, range, q, flag, focus, sort, scrollTop }` in a module variable.
3. `dialog.close('sandbox')`. The `close` handler tears down listeners/observers but keeps `resume` when `returnValue === 'sandbox'`.
4. Register a **one-shot** `neogleamz:sandbox-closed` listener, then call `window.openSandboxForOrder(orderId)`. If the dialog is opened again by another route first, drop the stale listener.
5. On the event: `openProfitForensicz({ resume })` rebuilds from fresh data (the Sandbox close re-ran `renderSalesTable`), restores scope, reselects the order if it still exists, restores focus to its row.

### 6.8 Hub-row keyboard accessibility

One document-level `keydown` listener (registered at module load) acts only when `event.target.closest('.kpi-row[role="button"]')` matches and the key is `Enter` or `Space`: `preventDefault()` then `row.click()`. The existing click delegator does the rest. The listener ignores events while the dialog is open.

### 6.9 Fee-source spike (Discovery Mode; separate sub-task, not blocking the MVP)

Read-only investigation, no code merged with this batch: (a) count rows where `actual_payout` differs from `total − (0.029·total + 0.30)` by more than $0.005 (candidate real Shopify Payments payouts; Q-S); (b) check whether Shopify's `OrderTransaction.fees` is populated for web orders in the repo's GraphQL query (needs the Payments read scope); (c) design `fee_source` / `payout_source` and `postage_source` columns for Phase 2. Until then every fee badge reads **Estimated**.

---

## 7. Security plan

### 7.1 Principles (MUST)

1. **No database string is ever interpolated into an HTML string** in this feature. All dynamic UI is `cloneNode` of `<template>` content plus `textContent`, or `createElement`. `window.safeHTML` is not used for dynamic data here (it sanitizes but does not escape, so DB text must never reach an HTML string). The FORBIDDEN ternary does not appear.
2. **Attributes carry only integers and enum keys.** `data-pf-idx` is an integer index into the in-memory array; every other `data-pf-*` is a value from a frozen allowlist. Never `order_id`, SKU, tracking number, city, state, zip, `Source`, `tags`.
3. **Treat every string field as hostile**, including buyer-typed shipping city/province/zip and `Source`/`tags`. Search text is echoed via `textContent` only; no `RegExp` is built from input.
4. **No inline handlers, no `insertAdjacentHTML`, no `outerHTML`, no `eval`/`Function`, no new `window.open` of externally sourced URLs.** The only `innerHTML` use is `= ''` to clear a container.
5. Journal, X-Ray, logs and CSV project **explicit fields only**; `*_hash` PII columns and emails never appear. `sysLog` messages carry counts and enum keys only.
6. **No new RLS, grants or anon exposure** (§14).

### 7.2 Print window (§8.5) and CSV (§8.4) — see below.

### 7.3 Manual sink-review checklist (required **in addition to** a clean `node scripts/xss-audit.js`; the scanner only matches `${` on the sink's own line)

Review the full diff of every changed file (`git diff main -- <file>`) for each row. Mark SAFE / GUARDED / UNGUARDED in the PR notes; any UNGUARDED with data is Critical.

| Sink or risk | What to look for | Required |
|---|---|---|
| `.innerHTML =` / `.outerHTML =` | Any assignment whose right side is not `''` or a static literal, including bare variables the scanner misses (`el.innerHTML = html;`) | None in `profit-forensicz-module.js` |
| `insertAdjacentHTML`, `document.write` | Any occurrence | `document.write` only in the print function, with `DOMPurify.sanitize(` in the same statement and no `${` |
| `window.open`, `location`, `a.href`, `img/script/iframe .src`, `setAttribute('href'|'src'|'style'|'on*')` | Any value derived from data | None (print window opens `''`; export link is a `blob:` URL created by the module) |
| `<template>` and static markup in `index.html` | `onclick=`, `onchange=`, `id=` inside templates, `javascript:` | None |
| `new RegExp(` / `eval` / `Function(` | Anywhere in the module | None |
| `style.cssText` / `style.x =` | Concatenated data | Only numeric widths via `style.setProperty('--pf-w', n + '%')` with `n` computed |
| `localStorage` | Read value used unvalidated | Allowlist-validate on read; wrap in `try/catch` |
| Attribute values | Does any attribute ever hold an order id, SKU, tracking, city, state, zip? | No |
| `textContent` vs `innerText` | `innerText` reads in loops (layout thrash) | `textContent` only |
| Clipboard | `navigator.clipboard.writeText` of text only | No HTML |
| Download filename | Built from data | Fixed `profit-forensicz-YYYY-MM-DD.csv`, sanitized to `[A-Za-z0-9._-]` |
| Telemetry | `sysLog` with ids/PII | Counts and enums only |
| Other files in the diff | `sales-module.js`, `analytics-module.js`, `kpi-reports-module.js` string templates | Do not add new dynamic HTML strings; the edits in Group 1 are data-path only |
| Static self-check | Jest test that reads the module source | Asserts no `innerHTML =` except `''`, no `insertAdjacentHTML`, no `outerHTML`, no `new RegExp`, no `\bvar\s`, no `onclick=`, and `document.write` only alongside `DOMPurify.sanitize(` |

Run `node scripts/xss-audit.js` (blocking in the pre-commit hook, so every micro-commit must pass) and `node scripts/nomenclature-audit.js --warn`; both should report no new findings. Pre-existing findings in other files stay in Technical Debt (B8, N14).

---

## 8. Vanilla JS, mutex, CSV, print

### 8.1 Vanilla JS constraints

`let`/`const` only (no `var`), no framework, native DOM, no `position:absolute` structural hacks, no negative margins, Web Bluetooth untouched. Every browser API outside the ESLint globals list is accessed through `window.` (C19). The module registers no per-row listeners. Module is a classic script that attaches `window.buildProfitJournal`, `window.openProfitForensicz`, `window.click_pf*`.

### 8.2 UI mutex (`executeWithButtonAction`)

`window.executeWithButtonAction(btnIdOrElement, loadingStr, successStr, asyncCallback)` is a global (verified, §1.1). It writes labels through `window.safeHTML` and restores the original `innerHTML` after 1 s, so pass **plain text labels** and never HTML. It rethrows callback errors, so the callback must catch and report into the status region. This feature has **no database mutation button**. The mutex is still applied for double-click protection on `#pfExportBtn` (`Export CSV` → `Exporting...` → `Exported!`). The Group 1 Boy Scout adds it to the two BACKFILL buttons, which do mutate. The Sandbox commit already uses it.

### 8.3 Zero-refresh matrix

| Mutation source | Existing refresh | New refresh |
|---|---|---|
| `updateSaleType`, `updateSaleCell`, alias resolve, Sandbox commit, realtime webhook, `loadData` | `renderSalesTable()` (+ inventory/analytics renders, unchanged) | `renderSalesTable()` dispatches `neogleamz:processed-sales` → hub STATZ/ORDERZ stats repaint (engine listener) and PF memo rebuild + open-dialog re-render |
| `backfillFinancials` | `loadData(true)` then `renderAnalyticsDashboard()` | same event chain via `loadData` → `renderSalesTable` |
| PF dialog | none (read-only) | re-renders on the event; never replaces the search input node (the realtime Active Focus Guard already buffers while an input is focused) |

### 8.4 CSV export (explicit allowlist, never the engine row spread)

Columns (fixed order): `order_id, date, channel, types, units_kept, charges, refunds, tax_passthrough, gross_ex_tax, fees, fee_basis, postage, postage_basis, cogs, cogs_basis, net, residual, flags`. Money cells are `(cents/100).toFixed(2)` as finite numbers, unquoted, so negatives stay numeric. String cells: if the value is a numeric string it passes; otherwise a leading `=`, `+`, `-`, `@`, tab, CR or full-width `＝ ＋ － ＠` gets a `'` prefix; every string is quoted with `"` doubled; null/NaN/Infinity become empty. UTF-8 BOM, CRLF, Blob `text/csv;charset=utf-8`, fixed filename, `URL.revokeObjectURL` after the click. Do not copy `socialz-module.js:564`.

### 8.5 Print P&L

Build a **detached DOM** (title, scope text, walk table, flags, ledger table) with `createElement`/`textContent`. Serialize it with `.innerHTML` of the detached container (serialization escapes text). Then `printWin.document.write(STATIC_HEAD + DOMPurify.sanitize(bodyHtml))` on one statement (static head literal contains no data), `document.close()`, set the title as a **property** after close, `window.open` null-checked (blocked → in-dialog status "Pop-up blocked"). The alternative `DOMPurify.sanitize(wholeDoc, { WHOLE_DOCUMENT: true })` also keeps `<head>` and is closer to the CLAUDE.md snippet; the implementer should compare both in print preview and keep the one that preserves styles. Print opens from a user click (not delayed beyond the 50 ms the mutex adds, which stays inside Chrome's activation window).

---

## 9. Tests and verification

### 9.1 Files

- `tests/forensic-engine.test.js` (new): engine behavior, fixtures FX-1…FX-11, permutation and seeded property tests, quantization.
- `tests/profit-journal.test.js` (new): journal identities, scope sums, flags, headline, CSV guard, static source self-check, performance, hostile strings, DOM render test using markup extracted from `index.html` between `PF:BEGIN`/`PF:END` (stub `HTMLDialogElement.showModal/close`, `IntersectionObserver`, `requestIdleCallback` if jsdom lacks them).
- `tests/ledger-paging.test.js` (new, small): pager mock with server cap 1000 and 500.
- `npm test`, `npx eslint .` (0 errors and 0 warnings), `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`.

### 9.2 Engine fixtures with expected cent values

Conventions for every fixture unless stated: web source, `fulfillment_status` and `lineitem_fulfillment_status` both `fulfilled`, `Outstanding Balance` 0, fee = `round(base × 0.029 + 0.30)` to cents, `getEngineTrueCogs` stub A = $20.00, B = $10.00. "Old" = current engine.

| ID | Rows (key fields) | Expected (new engine), cents | Old engine / what it proves |
|---|---|---|---|
| FX-1 | Standard, price 100, qty 1, discount 10, shipping 8, taxes 5, total 103, `cogs_at_sale` 20.00 (live A would be 25), label 6.50 | charges 10300, tax 500, gross 9800, fee **329** (103×0.029+0.30 = 3.287), postage 650, cogs **2000** (Snapshot), **net 6821**. Entries: PRODUCT +10000, DISCOUNT −1000, SHIP +800, TAX +500, TAX_PASS −500, FEE −329, POST −650, COGS −2000 | Old net uses live cost 25 → 6321 (fails) |
| FX-2a | Standard, price 100, qty 2, discount 0, shipping 0, tax 0, total 200, `cogs_at_sale` null, label 7.00 | fee **610**, cogs **4000** (`Live fallback` 20×2), **net 14690** | basis badge |
| FX-2b | FX-2a with `cogs_at_sale` = 36.00 (line total) | cogs **3600** (Snapshot), **net 15090**. A ×qty bug gives 7200 → 11490 | proves never multiplying the snapshot |
| FX-3 | Order of 2 rows. G: Gift, price 25, discount 25, shipping 0, tax 0, total 0, `cogs_at_sale` 8.00, label 5.00, line id 3001. S: Standard, price 80, shipping 6, taxes 4, total 90, `cogs_at_sale` 30.00, label 0, line id 3002. Run with input orders [G,S] and [S,G] | Carrier = S (tier 1). charges 9000, tax 400, gross **8600**, fee **291**, postage 500, cogs 3800, **net 4009**; identical for both input orders and identical per-row values by `id` | Old [G,S]: carrier G (cost-only) → captured **$80.00** (loses $10 ship+tax), net 40.09 same; old [S,G]: captured 90.00. Fails permutation test on old code |
| FX-4 | Pre-ship exchange. D: Pre-Ship Exchange, price 100, shipping 7, total 107, lineitem `pending`, `cogs_at_sale` 20, label 0. R: Exchange Replacement, price 80, total 0, `cogs_at_sale` 15, label 6 | credit 2000 (100−80); carrier R; fee base 107 → **340**; charges **10700** (includes credit), gross 10700, postage 600, cogs 1500, **net 8260** | C12: identity charges − refunds − tax = gross holds only because credit is inside charges |
| FX-5 | Post-ship exchange. D: Post-Ship Exchange, price 100, shipping 7, total 107, `cogs_at_sale` 20 (zeroed), label 6. R: Exchange Replacement, price 100, `cogs_at_sale` 20, label 6 | credit 0; fee **340**; gross 10700; postage **1200**; cogs **2000**; **net 7160** | donor label retained |
| FX-6 | IGNORE-only: type IGNORE, price 50, shipping 5, total 55, `refunded_amount` 55, label 4, `cogs_at_sale` 10 | no carrier: fee 0, concession 0, credit 0, **net 0, captured 0, journal all zero, residual 0** | Old: fee 0.445 + concession 5.00 → net −5.445, captured −5.00 |
| FX-7 | `'Refund'` partial refund: price 100, shipping 8, taxes 6, total 114, `refunded_amount` 30, label 6, `cogs_at_sale` 20 | fee **361** (3.606); concession 3000; taxRefunded **158** (30×6/114); charges 11400, refunds −3000, tax passthrough −442, gross **7958**, postage 600, cogs 2000, **net 4997**. Alternative if refund treated 100% non-tax: net 4839, gross 7800 | Old net 4839 (C13) |
| FX-8 | eBay, `Source` "eBay", price 50, no ship/tax, total 50, label 5, `cogs_at_sale` 10 | fee **1194**, **net 2306**, fee basis Estimated | |
| FX-9 | Missing postage: price 60, no label, `cogs_at_sale` 15 | fee **204**, postage 0 (`Missing`), **net 4296**, flag `nolabel` | |
| FX-10 | Gift: price 40, discount 40, label 5, `cogs_at_sale` 10 | fee 0 (base ≤ 0), gross 0, **net −1500**, flag `lost` | |
| FX-11 | Warranty with list price and no discount: price 100, total 0, label 5, `cogs_at_sale` 10 | Engine net **8180** (100 − 3.20 fee − 5 − 10) but gross 0. Journal Σ = −1820, so **RESIDUAL +10000**, flag `noreconcile` | proves the residual contract and N5 |

**Global dataset** (FX-1, 2a, 3, 4, 5, 6, 7, 8, 9, 10; any dates): charges **83100**, refunds −3000, captured 80100, tax passthrough −1342, gross **78758**, fees **3669**, postage **5250**, cogs **18800**, **net 51039** (= 78758 − 3669 − 5250 − 18800). Units kept: **9** with `'Refund'` kept (net per unit 51039/9 = **5671¢**, $56.71), or **8** without it (51039/8 = 6379.875 → **6380¢**, tests rounding). Return on COGS = 51039/18800 = **271.5%**. Headline per $100 of captured (80100), largest remainder: tax $1.68, fees $4.58, postage $6.55, parts $23.47, kept $63.72 (sums to exactly $100.00; floors sum to 99.98 and the two extra cents go to Net .9101 and Tax .5406).

### 9.3 Property, scope, CSV and non-functional tests

- **Permutation:** for every fixture and for 300 seeded random orders (mulberry32 PRNG, 1–4 rows from all transaction types), shuffle input and assert order-level outputs and per-row values by `id` are identical.
- **Journal identities** on the global dataset and on every scope (each date range, each flag, a search term, an empty scope): `Σ ledger rows = walk` for all cents keys; `gross = charges + refunds + taxPassthrough`; `net = gross + fees + postage + cogs + residual`; `Σ entries incl. RESIDUAL = engineNetCents` always; `RESIDUAL = 0` for every fixture except FX-11.
- **Snapshot isolation:** change the stubbed recipe cost after the run, re-run, net unchanged for snapshot rows (FX-1), changed for fallback rows (FX-2a).
- **Quantizer:** 0.285 → 29, −0.285 → −29, 1.005 → 101, 2.675 → 268, 0 → 0, −0 → 0, NaN → 0.
- **CSV cell guard vectors:** `=1+1` → `'=1+1`; `+SUM(A1)` → `'+SUM(A1)`; `-abc` → `'-abc`; `@cmd` → `'@cmd`; tab/CR prefixed → `'` prefix; `＝1+1` → `'＝1+1`; number −5.5 → `-5.50` unquoted; numeric string `-5` unchanged; `a"b` → `"a""b"`; `#1063` → `"#1063"`; null/NaN/Infinity → empty. Header has no `*_hash` column.
- **Hostile strings** (order id, SKU, recipe, `Source`, city, tags): `<img src=x onerror=alert(1)>`, `"><script>alert(1)</script>`, `javascript:alert(1)`, `=HYPERLINK("http://evil","x")`, a 5,000-character string, `__proto__`, `constructor`. Assert no element other than the expected ones exists after render, text equals the literal string, and no attribute value contains any hostile string.
- **Static source self-check** (§7.3 last row).
- **Paging:** 2,500-row mock with cap 1000 and with cap 500 returns every `id` exactly once; error on any page returns `{ data: null, error }`.
- **Performance** (assert at 3× budget, report the measurement): journal build ≤ 50 ms at 91 rows (budget) and ≤ 1.5 s at 20,000 synthetic rows; search filter ≤ 150 ms at 20,000 blobs; render of 1,000 rows reported.
- **Webhook:** no jest test (C14). Local `functions serve` verification checklist in G1.9 step 5.

### 9.4 Read-only pre-implementation checks (implementer runs, owner approves access)

1. Export `salesDB` from the running app to `scratch/` (strip `*_hash`), run the baseline harness (G1.0), and reproduce Gross $6,192.66, Net $3,726.08, COGS $1,408.53, units 86, rows 91 and orders 81 before changing anything (this validates the ADR replica).
2. SQL (owner or MCP-enabled session): the orders with `refunded_amount > 0` grouped by `order_id`; the rows where `actual_payout <> total - (total*0.029+0.30)` (Q-S); the maximum rows per page the production API returns (confirm `max_rows`).
3. Confirm production `disable_signup` (Q-E).

---

## 10. Expected effect on today's hub numbers, per Phase 0 item

Baseline (ADR replica, not re-queried): Gross **$6,192.66**, Net **$3,726.08**, COGS **$1,408.53**, Return **264.5%**, per-unit **$40.95** (÷ 91 rows). Items are cumulative estimates; confirm with the diff harness.

| Item | Gross | Net | COGS | Per-unit / other |
|---|---|---|---|---|
| P0.1 snapshot-first (+ Q-I quantizing) | 0 | **+$1.33** (live − snapshot per ADR D8; plus a few cents from rounding) | **−$1.33** → $1,407.20 | |
| P0.2 tax out of Gross | **−$189.28** → $6,003.38 | 0 (tax never in net) | 0 | |
| P0.2 / D-H refund tax split (default pro-rata) | up to about **+$1.5** | up to about **+$1.5** | 0 | upper bound: $49.44 concessions × 3.06% average tax share. Real value comes from the per-order diff |
| P0.3 units | 0 | 0 | 0 | Net per unit **$40.95 → ≈ $45.66** (net ÷ 82 kept units; $45.46 on the ADR's pre-P0.7 net). Return on COGS **264.5% → ≈ 266%** |
| P0.4 labels, IDs, hub COGS id | 0 | 0 | 0 | label text only; Pure Net Margin becomes Net Profit |
| P0.5 webhook net without tax, partial refunds recorded | 0 today | 0 today | 0 | affects **new/replayed** rows only (stored `net_profit` is read by `ceo-module.js:407` and `neogleamz-engine.js:1086`, not by STATZ). After replaying #1063, Net falls by its refund concession |
| P0.6 payout repair | 0 | 0 | 0 | the engine never reads `actual_payout`; cosmetic until the fee spike |
| P0.7 deterministic carrier | **$0 if today's display is already the favorable ordering; up to +$7.40** (#1014). Deterministic from then on | 0 | 0 | |
| P0.7 IGNORE-only guard | **+$13.87** (#1001 concession removed) | **+$17.02** (concession $13.87 + $3.15 phantom fees on 5 orders) | 0 | per ADR D14 and §3.1 IGNORE row |
| P0.8 snapshot guards | 0 | 0 | 0 | prevents future drift; type edits no longer zero snapshots |
| P0.9 paging | 0 | 0 | 0 | 91 rows < 1,000 today |
| P0.10 docs | 0 | 0 | 0 | |
| **Combined estimate** | **≈ $6,017** (6,003.38 + 13.87, ± up to 7.40, ± about 1.5) | **≈ $3,744** (3,727.41 + 17.02, ± about 1.5) | **$1,407.20** | Return on COGS ≈ 266%; per unit ≈ $45.66 |

Other screens move with the same engine: ORDERZ per-row Actual Net (concession/fee reassigned to the deterministic carrier), ACTUAL NET, SANDBOX NET, and the STATZ-pane KPI cards. ORDERZ **units and Warranty Burden stay unchanged** (C2/Q-B). Communicate to the owner that the hub numbers will visibly change on deploy.

---

## 11. Risk list

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Engine change shifts every dependent screen at once; stored `net_profit` (read by CEO/SIMULATORZ) stays stale vs the engine (D13) | High / Medium | Baseline-diff harness per step; regression guide; D13 listed as known; Phase 2 stored-net-drift flag |
| R2 | CSV import path rejects `engineParts` or already rejects `isCostOnlyItem` (C15) | Medium / High (breaks import) | Blocklist `engineParts`; sandbox-mode import test before merge; report if the path was already broken |
| R3 | First `<dialog>`: jsdom lacks `showModal`; top layer hides toasts and sits above the Sandbox | Certain / Low | Stubs in tests; in-dialog status region; close-and-resume flow (§6.7); Q-M |
| R4 | Escape double-press behavior (Chrome limits repeated `cancel` prevention) | Medium / Low | `keydown` handler plus `cancel` fallback; manual verification in Chrome 120+ |
| R5 | `task-engine.js` global shortcuts fire behind the modal (`t`, `c`, Escape) | Medium / Medium | Stop propagation of all plain keys at the dialog root |
| R6 | Webhook deploy changes stored net/refund fields; `orders/updated` already clobbers `actual_payout` | Medium / Medium | Deploy only after approval with `--no-verify-jwt`; local serve test; rollback by redeploying previous version |
| R7 | Data repair writes with the service role | Low / High | Preview by default, rollback CSV, owner approval, row count printed |
| R8 | Pagination ends early if production `max_rows` < page size | Low / High | Stop only on empty page; verify production cap; paging test with cap 500 |
| R9 | Rounding policy shifts totals by cents; "penny-exact" claims depend on it | High / Low | Q-I; tests assert exact cents |
| R10 | `neogleamz:processed-sales` fires on every sort/filter click of the ORDERZ table (engine reruns each time) | High / Low | Memoize by array identity; idle build; hub listener is two cheap functions; dialog re-render only when open |
| R11 | `index.html` growth (~450 lines) and merge conflicts with parallel branches; `sales-module.js` is also hot | Medium / Medium | `/bucketlist` batching: no other task sharing these files in the same batch; `git merge main` hydration |
| R12 | Reference has duplicated sections; partial edits leave contradictions | Medium / Low | Edit both copies (N8); checklist in §13 |
| R13 | Hub `.kpi-row` text wraps or truncates with longer labels | Medium / Low | Visual check at 1280 and 375 px |
| R14 | No automated webhook test | Certain / Medium | Local `serve` checklist; B10 test infra |
| R15 | Realtime update while the drawer is open changes `idx` | Medium / Low | Selection kept by order id string; re-resolved after rebuild; drawer closes with a status message if the order vanished |
| R16 | Search/ledger scale (20,000 orders) | Low today / Medium later | Precomputed blobs and sort keys, debounce 150 ms, 200-row pages above 1,000 rows |
| R17 | Date presets use local time; `sale_date` is the Shopify UTC date | Low / Low | Compare date keys as strings/ints; document boundary behavior |
| R18 | Open owner decisions delay execution | High / Schedule | Reversible assumptions in §3; Group 1 blocking subset is Q-B, Q-G, Q-H, Q-I, Q-J |
| R19 | Missing postage on 40 of 71 orders keeps Net overstated (about $364) | Certain / High (business) | Shown as a flag; B4 fixes the source |
| R20 | Print window blocked or loses `<head>` | Medium / Low | Static head + sanitized body; null check; in-dialog message |

---

## 12. Should Phase 0 ship as a separate branch/merge?

**Yes, recommended** (Q-R): Group 1 as its own merge (suggested branch `fix/statz-truth-fixes`, or keep `feat/statz-profit-forensicz` and merge after Group 1 with `/ship-it`), then Group 2. Reasons: (1) Phase 0 changes the numbers the owner sees and touches six write/read paths; Phase 1 is additive UI, so a defect in the modal must not force a revert of the truth fixes (the rollback unit is a merge commit); (2) Phase 1's acceptance ("hub values equal modal values on open") needs a stable base; (3) the owner can review Phase 0 numbers in the existing UI before the new surface exists; (4) the dialog work blocks on Q-E and Q-M, Phase 0 does not. Within Group 1, treat **Phase 0b ops** (webhook deploy, payout repair, refund replay) as separate approvals after the client merge. Webhook code can sit merged but undeployed, because the client does not depend on it.

---

## 13. Blueprint and documentation edits (same task)

### 13.1 Mermaid blueprint (`tools/SK8Lytz_App_Master_Reference.md`, H4 subgraph, insert after line 137, before the blank line 138)

Existing convention: pane-to-modal edges use `-->`, node labels `Name<br>Btn: X`. Labels containing `&` are quoted.

```
        RV_Analyticz --> ProfitForensiczModal[PROFIT FORENSICZ Modal<br>DOM: profitForensiczModal<br>Trigger: STATZ hub KPI rows + STATZ pane KPI cards]
        Revenuez --> ProfitForensiczModal
        ProfitForensiczModal --> PF_OrderXray[ORDER X-RAY Drawer<br>Trigger: Order Ledger row]
        ProfitForensiczModal --> PF_ExportCsv["Export CSV Action<br>Btn: Export CSV"]
        ProfitForensiczModal --> PF_PrintPnl["Print P&L Action<br>Btn: Print P&L"]
        PF_OrderXray --> MathSimulatorModal
```

Phase 2 (B3), not now: add `RV_Bridge --> ProfitForensiczModal` and remove `ActualNetModal` when ACTUAL NET is repointed.

### 13.2 Reference text corrections

- **§10.B (line 719), replace the paragraph:** "Gateway fees are **estimated** per order by `getEngineStripeFee`: 2.9% + $0.30 for web/Etsy/TikTok, a 23.88% blended rate for eBay, $0 for `manual`, and $0 when the base is ≤ $0. The base is line revenue + order shipping + order tax + unspent exchange credit, charged once per order on the deterministic carrier row. The payout-based branch (`exactPayoutTotal` from `dbActualPayout`) is dead code: no client code assigns `dbActualPayout`, and `sales_ledger.actual_payout` is itself a webhook estimate (`total − (2.9% + $0.30)`), so it must not be mapped. Every fee is badged Estimated until a real gateway source exists (ADR DR-4)." Delete the `group.reduce(...) − orderRefund` sentence; no such code exists.
- **§10.C (lines 722–723):** retitle "Snapshot-First COGS" and replace: "`lineCogs = cogs_at_sale > 0 ? cogs_at_sale : getEngineTrueCogs(recipe) × qty`. `cogs_at_sale` is a **line total** (the webhook writes `computeCogs × qty`; backfill and cell edits write line totals) and must **never** be multiplied by `qty` again; only the live fallback is. Transaction-type rules then zero the line. Snapshots are written only when null/0, or when `qty_sold`/recipe changes; type edits, sibling updates, backfill and the Sandbox commit never overwrite them. The engine emits `engineParts.cogsBasis` (`Snapshot` / `Live fallback`)."
- **§10.D:** append "Known deviation (D20/D21): cost-only rows with a non-zero list price or a carried order total still add revenue to net; the journal exposes it as `RESIDUAL`."
- **STATZ pane (line 614):** add that hub rows and pane KPI cards open `profitForensiczModal`, `statRevenuezRaw` keeps the on-hand report, and the pane charts read the journal.
- **§6A (after line 570):** add `profitForensiczModal` (native `<dialog>`, top layer; **exception** to the `.modal-overlay` rule; opens above the Sandbox, so Open in Sandbox closes it first and resumes on `neogleamz:sandbox-closed`).
- **§2.A z-index list (both copies):** note that `<dialog>.showModal()` elements ignore z-index.
- **Local State Caching Matrix (both copies, lines 220–224 and 343–346):** add `sk8lytz_forensicz_v1`.
- **Sitewide Real-Time Synchronization (both copies):** document `neogleamz:processed-sales` and `neogleamz:sandbox-closed`.
- **§7.C:** webhook `net_profit` excludes tax; partial refunds stored on the capture row.
- **§2.G and §2.J (both copies, only if Q-N approved):** replace `✕ CLOSE`/absolute positioning with the word **Close** on `.btn-red` and remove the inline-`onclick` exemption.
- **ADR:** status Proposed → Accepted after §3; correct §2.2 `EXCHANGE_CREDIT` (C12); add D20/D21; replace postage basis labels (C8).

---

## 14. Schema and RLS

**No schema, RLS or grant change in Phase 0 or Phase 1.** Every column used exists on `sales_ledger` (`cogs_at_sale`, `refunded_amount`, `actual_shipping_cost`, `taxes`, `shipping`, `transaction_type`, `line_item_id`, …). If implementation discovers otherwise, STOP, update the Master Reference "Database Schemas" in the same task, and re-plan. Access stays `authenticated_full_access USING(true)` (policy at `00000000000000_schema.sql` ~3468) with the same client reads. The journal and CSV never expose `*_hash` columns, but `select('*')` still loads them into client memory (pre-existing). Production sign-ups must be confirmed disabled (Q-E) before the export merges.

Future (not now): `postage_source` / `fee_source` columns (B4, B5), `refunded_tax` (B6), `sales_orders` and `v_profit_journal` (B9, `security_invoker`, revoke from `anon`, exclude `*_hash`). Each needs the Reference "Database Schemas" update in the same task.

---

## 15. Rollout, verification and rollback

1. Owner answers §3 and approves this plan. 2. Group 1 on the branch (micro-commits), validation swarm, `/ship-it`. 3. Owner reviews the new hub numbers. 4. Phase 0b ops after approval: `npx supabase functions deploy shopify-webhook --no-verify-jwt`; repair preview then apply; replay of refund-bearing orders via `shopify-force-sync`. 5. Group 2, validation swarm, `/ship-it`.

**Rollback:** revert the merge commit (no schema change). Redeploy the previous webhook version from git with the same flag. Restore repaired payouts from the saved CSV with a reviewed `UPDATE`.

**Manual testing guide** (CLAUDE.md format, produced at task end by `test-guide-generator`): REVENUEZ → STATZ hub card, each of the five rows by mouse and by keyboard; Close/Esc behavior; each Red Flag; X-Ray Prev/Next; Open in Sandbox and return; Export CSV opened in Excel (no formula execution, no `*_hash` column); Print P&L; regressions on ORDERZ → ACTUAL NET and SANDBOX NET, ORDERZ Unit Vol Deployed/Warranty Burden (unchanged), STATZ pane charts, other KPI drill-downs, CSV import in sandbox mode; DB spot checks in `sales_ledger` for #1014 (carrier), #1063 (refund), #1020 (payout after repair), and a type edit leaving `cogs_at_sale` unchanged.

---

## Commit grouping

**Group 1 — Phase 0 (one merge)**, semantic micro-commits in this order:
`test(engine)`+`fix(engine)` G1.1 → G1.2 → G1.3; `fix(stats)` G1.4 with index.html hub labels (G1.7); `fix(sales)` G1.5; `fix(analytics)` G1.6; `fix(data)` G1.8; `fix(webhook)` G1.9 (code only); `fix(scripts)` G1.10; `test` G1.11 completions; docs (Reference/ADR) per Q-P.

**Group 2 — Phase 1 (second merge)**: `feat(forensicz)` journal (G2.1) → dialog markup/CSS/renderer (G2.2) → delegator + routing + hub keyboard + print fix (G2.3) → export/print (G2.4) → STATZ pane (G2.5) → docs (Mermaid etc.).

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
- docs/architecture/statz-profit-forensicz.md
- tests/forensic-engine.test.js
- tests/profit-journal.test.js
- tests/ledger-paging.test.js
