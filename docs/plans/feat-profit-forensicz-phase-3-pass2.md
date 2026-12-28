# PROFIT FORENSICZ Phase 3 - Batch 2 of 5: the profit engine reads the order header (`sales_orders`)

Branch: `feat/profit-forensicz-phase-3` · Pass 2 · Baseline (read-only): `docs/plans/feat-profit-forensicz-phase-3-pass1.md` (Batch 1, shipped in v1.7.4) · ADR: `docs/architecture/statz-profit-forensicz.md` (DR-13, DR-15) · Touch-point map used: `scratch/feat-profit-forensicz-phase-3-b2-map.md` (line numbers re-checked against the working copy on 2026-12-28 and current).
Only read-only database queries were run for this plan (SELECT on the table and catalog views); nothing was written, applied or deployed. No `.env` file was read.

## What this does (plain English)

- **Today** the profit engine works out an order's shipping charged, tax collected, refund and refunded tax by looking at every line of the order and taking "the largest value". Batch 1 created a one-row-per-order table (`sales_orders`, the "order header") and filled it with exactly those same numbers for all 84 orders. **Nothing has read it yet.**
- **Batch 2 makes the engine read it.** For each order the engine now uses the header's four numbers. If the header is missing, damaged, out of date, or the order has no money-carrying line, the engine quietly uses the ledger lines exactly as it does today.
- **Because the header was built from those same lines, no number on any screen may change.** That is the pass rule: a live replay runs the old engine and the new engine on all 84 real orders and must find **zero moved orders**, to the cent. Four made-up test worlds then prove the new path is really being read (one world has a header that deliberately disagrees, and it must win).
- **Out-of-date headers are handled in three ways:** (1) a realtime change to any ledger line marks that order's header "stale" for this session, so the lines are used until headers are re-read; (2) when the owner edits a money cell in the sales table (or the CSV import adds lines to an order that already has a header), the app also removes that order's old header row so a reload cannot bring back older numbers over the owner's edit; (3) a drift check compares every header with the lines and writes one log line with counts.
- **Voided orders stay at zero.** The five orders whose only lines are voided (#1001 to #1004 and #1007) carry shipping and tax numbers in the ledger, but the engine counts them as 0 today and must keep doing so.
- **No database change, no deploy, no new button, screen or library.** The owner sees nothing different; the proof is the replay.

## Type (kits)

`[Type: numbers]` (this batch only; the ledger task also carries backend and ui for Batches 1, 3 to 5).
- **numbers kit:** the builder for the engine file and the sales module (money files) uses **opus**. Test-first for `assets/js/neogleamz-engine.js` (has `tests/forensic-engine.test.js`), the realtime stale marking (`tests/realtime-sync.test.js`) and the loadData static pin (`tests/fee-source-contract.test.js`). Live replay of the real money columns (old engine from `git show HEAD:assets/js/neogleamz-engine.js` against the new engine, hashed tracking numbers, files only under `scratch/`), screen check, and a recompute with read-only SQL. Owner-locked money rules apply unchanged: tax is taken out of gross; COGS is frozen at sale; per unit; actual fees.

## Global Constraints

- **Vanilla JS only**, `const`/`let` only (no `var` in new code), no framework, **no new npm package or CDN library** (nothing needs `/dependency_diet`). Web Bluetooth: not relevant.
- **Scope = WEBSITE objects only.** Objects touched or read: `sales_orders` (read; one best-effort delete by the owner's own edit, see Security), `sales_ledger` (read, unchanged), the website's own realtime channel on `sales_ledger`. The SK8Lytz phone app is not involved: no phone-app table, routine, edge function or scheduled job is read, changed or logged. The **sign-up path is not touched**. The `supabase_realtime` publication is shared infrastructure and is **not** changed (Owner question 3).
- **No database change, no edge-function deploy, no production data write** by this batch (Production Changes).
- **No new top-level key on rows the engine returns.** The CSV import spreads each engine row into its insert and strips a fixed list (`sales-module.js:767`, spread at `:689-697`). Header information never goes onto a row: the engine reads the header through an input argument only, and drift / usage information goes to a side accessor (Owner question 6).
- **Static contract pins stay green:** `tests/fee-source-contract.test.js` forbids any client file writing a `refunded_tax:` key or `.refunded_tax =` outside its one allow-listed Batch 1 line (`:205-207`), forbids `var`, HTML sinks and payout tokens inside `runForensicAccounting.toString()` (`:260-273`), and pins the soft-fail loading of the fee-rate table (`:230-258`). New code may **read** `refunded_tax`; it must never write it, and must not put `.refunded_tax` right before a `:` in a ternary (the pin's regex would flag it). Normalize to `refundedTax` (camelCase) at the first line that touches a header row.
- **Naming-audit trap:** no new code name (function, global, id, token, file, test title) may contain an old pane name ("Bridge" or "Salez"). All new names below use `salesOrderHeader...`.
- **XSS:** this batch adds no HTML sink. No `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `document.write`, no `safeHTML ? x : y` ternary, no inline event handler. Header values are numbers and one id string; nothing from a header is rendered. Log lines are fixed text plus integer counts.
- **Layout / tap zones / Close buttons:** no markup added, so nothing to apply (no `position:absolute`, no negative margins, no new buttons).
- **4-state UX, UI mutex, zero-refresh, RLS:** see their sections below. No new button, so `window.executeWithButtonAction` is not needed; the two new database calls are background, best-effort, inside flows that already show their own progress.
- **Branching and commits:** implementers do not commit; the dispatcher commits the code batch after validation, then a separate `chore(ledger)` commit for the Master Reference, ADR and ledger.

## Design

### The rule, in one paragraph
`runForensicAccounting(rows, opts)` gains an optional second argument `opts`. When `opts.header` is a valid header object **and the order has a carrier line** (the engine's existing `hasCarrier` test: an order made only of IGNORE lines has none), the four harvest variables that today hold "largest across lines" are replaced, right after the harvest loop and before anything uses them:
`totalShipping` <- header shipping, `totalTaxes` <- header tax, `orderRefundTotal` <- header refunded amount, `storedRefundedTax` <- header refunded tax **only when known** (NULL = unknown keeps the lines' value, i.e. the existing "unknown" branch). Everything downstream (fee base `trueOrderCaptured`, the 15% / 30% fee cap, the exchange credit and concession arithmetic, `voidedRefundPool` subtraction, the refunded-tax estimate's denominator, `engineGrossCaptured`, `engineParts`) already reads those variables, so the header reaches all of them and the fee and the refund split can never use two sources. The line maxima are still computed, because the drift check and the net correction below need them.
**The per-line net** adds each line's own raw shipping copy (`:1011`, `:1122`). To make a disagreeing header's shipping reach net as well (otherwise net and gross would disagree), the carrier row's net gets one correction `(header shipping cents - line-maximum shipping cents) / 100`, applied only when the carrier charges are counted (`carrierChargesMemo`). When header and lines agree in whole cents the correction is exactly 0, so no per-line net moves (Owner question 9).

### Frozen API (so parallel builders agree; all `window.*`, all new code in the engine file)

| Name | Signature | Behaviour |
|---|---|---|
| `runForensicAccounting` | `(rows, opts?)` | `opts.header` = `{shipping, tax, refunded, refundedTax}` dollars (`refundedTax` null = unknown). Invalid or missing header = ignored whole. No other new parameter; **no new key on returned rows**. |
| `isUsableSalesOrderHeader` | `(h) -> boolean` | Finite numbers, each 0 to 10,000,000; `refundedTax` null or finite in range; anything else false. Used by the loader and again by the engine. |
| `fetchAllSalesOrderHeaders` | `(client) -> Promise<{data, error}>` | Keyset pages of 1000 on `order_id` through `fetchAllRowsByKeyset(..., {key: 'order_id'})` (stops only on an empty page, so a server row cap cannot truncate). Selects only `id, order_id, shipping_collected, tax_collected, refunded_amount, refunded_tax, written_by, updated_at`. Any page error returns `{data:null, error}`. Never throws. |
| `beginSalesOrderHeaderLoad` | `() -> number` | Returns a token (the current stale-mark counter). Called **before** the fetch starts. |
| `applySalesOrderHeadersResult` | `(result, token) -> {status, count, dropped, changed}` | Same soft-fail pattern as `applyChannelFeeRatesResult` (`:575-590`). Error or non-array: `window.salesOrderHeadersStatus = 'error'`, the header map is **cleared** (a stale map is worse than none), lines are used. Empty: `'empty'`. Otherwise rows failing `isUsableSalesOrderHeader` are dropped whole and counted; `'ok'`. Clears stale marks with sequence number <= `token` only, so a line event that arrived **during** the fetch keeps its mark. `changed` = the loaded rows differ from the previous map (uses `computeLedgerFingerprint` over the selected columns). |
| `getUsableSalesOrderHeader` | `(orderId) -> ?object` | The normalized header, or null when status is not `'ok'`, the order is missing, marked stale (or all-stale), or invalid. |
| `markSalesOrderHeaderStale` / `markAllSalesOrderHeadersStale` | `(orderId)` / `()` | In-memory only; each increments a sequence counter and records it. Never throws, ignores non-string ids. |
| `invalidateSalesOrderHeaders` | `(client, orderIds) -> Promise<{ok, deleted}>` | Marks the orders stale at once, then best-effort `from('sales_orders').delete().in('order_id', chunk)` in chunks of 200; on success drops them from the map. Touches only `sales_orders`. Never throws; an error returns `{ok:false}` and leaves the stale marks in place. |
| `diffLedgerOrderIds` | `(currentRows, fetchedRows) -> string[]` | Order ids of lines added, removed or changed between two ledger snapshots (compares by `id` and a per-row signature). Pure. |
| `computeSalesOrderHeaderDrift` / `getSalesOrderHeaderDrift` | `(orderGroups) -> report` / `() -> report` | Compares each loaded header with `deriveOrderHeaderFromRows(lines)` (the **line maxima**, the header's own definition, never the engine's output, so the five voided orders do not flag) in whole cents for shipping, tax, refunded amount and refunded tax. A NULL header refunded tax against known lines is counted as "falls back", not drift. Report: `{status, orders, withHeader, missing, stale, drift, driftOrderIds (first 20), signature}`. Stored for `getSalesOrderHeaderDrift()`; pure otherwise. |
| `refreshSalesLedger` | existing | Result gains `headersChanged: boolean` on its ok paths. |
| globals | | `window.salesOrderHeadersDB` (map, for inspection), `window.salesOrderHeadersStatus` (`'unloaded'`, `'ok'`, `'empty'`, `'error'`). |

### Options (A / B / C): how the engine receives the header

| Option | What it is | Pro | Con | Verdict |
|---|---|---|---|---|
| **A. Opt-in argument `runForensicAccounting(rows, opts)`; only the live pass passes headers** | The only caller that publishes numbers (`renderSalesTable`, `sales-module.js:874`) looks the header up and passes it. The other 8 callers (`sales-module.js:469, :682, :1079, :1166, :1456, :1522, :1722`; `analytics-module.js:490`) are untouched and stay on lines. | Pure function, testable with and without a header; zero risk to the CSV import, simulator, audit, backfill and cell-edit paths; the replay compares exactly one call shape | Values those other callers **store** (net, fee per line) are computed from lines; they differ from the screen only for an order whose header deliberately disagrees | **Chosen** (Owner question 1) |
| B. The engine looks headers up itself through a global | One pass for everyone | No caller edits | The 8 callers would silently change behaviour; a simulator run on made-up rows could pick up a real order's header; harder to test | Rejected |
| C. Header copied onto each ledger row before the call | No engine signature change | Adds keys to rows that the CSV import spreads into inserts (the phase's single most dangerous trap) | Rejected |

### Per-order rule (Owner question 2; options)

| Option | Rule | Today's numbers | Verdict |
|---|---|---|---|
| **(a) Header wins** when present, valid, not stale, and the order has a carrier; drift is logged | The header is the source of truth (DR-15); lines are the fallback | Identical (header equals lines) | **Chosen** |
| (b) Header used only when equal to the line maxima | The header can never change a number | Identical | Rejected: the header would be decoration; the planned Shopify order-level values could never take effect |
| (c) Header wins only when equal to the line maxima, otherwise lines plus a count | Same as (b) with a log | Identical | Rejected for the same reason; and the owner's test "a disagreeing header must win" would fail by design |
Why (a) is safe: a stale header is the real danger, so (a) is paired with the three protections in "What this does" (stale marking, remove-on-edit, drift log) and with the engine's own fallback to lines for any header that is absent, invalid or marked stale. The webhook may later write Shopify's own order-level numbers that legitimately differ from the line maxima; under (a) those win, and the drift log shows how many.

## Review Focus (riskiest first)

1. **Zero moved orders.** Every order's line `net`, `fee`, `cogs`, `actShipCost`, `engineGrossCaptured`, `applied_order_refund` and every `engineParts` number, plus the PF journal's per-order cents, must be identical in whole cents between the old engine and the new engine with headers on, in all four synthetic worlds' "same answer" cases; the five voided orders (#1001 to #1004, #1007) stay at 0 shipping, tax and refund. Proof: the live replay and the named tests below.
2. **A header can outlive an edit.** If the owner edits a shipping, tax or balance cell (or the CSV import adds a line to an order that already has a header), a plain in-memory stale mark is lost on reload and the older header would win over the owner's edit. The batch therefore removes that order's header row as part of the edit (`invalidateSalesOrderHeaders`, Owner question 8). Also: a header load that races a realtime line event must not erase the event's stale mark (token design); a DELETE event carries only the line id, so the order id is resolved from the cached ledger **before** the row is spliced out.
3. **Two sources of money in one order.** The header must feed all four harvest variables (fee base, concession, refunded-tax denominator, gross) and the net correction; any variable left on lines makes fee and refund split disagree. Review the diff for every use of `totalShipping`, `totalTaxes`, `orderRefundTotal`, `storedRefundedTax` after the substitution point.
4. **No new key on engine rows, no `refunded_tax` write, static scan of `runForensicAccounting`.** The CSV import would fail on an unknown column; the contract test would fail on a banned token. The header argument is read-only and never copied onto a row.
5. **Soft-fail load and repaint.** The header query must never be in `loadData`'s throw list, must page past 1000 rows, must fall back to lines on any failure with one fixed log line, and a header reload that finishes after the first `renderSalesTable` (the ledger refresh path) must repaint through the existing sales repaint list.

## 4-state UX (header load only; no new DOM)

- *Loading:* normal startup; the header query runs inside the same `Promise.all` as the ledger, so the first `renderSalesTable` already has it. `salesOrderHeadersStatus` is `'unloaded'` until the first result.
- *Error with fallback:* the load fails, throws, or returns unusable data -> map cleared, status `'error'`, one fixed `sysLog` line ("Order header table unavailable, ledger lines in use.") plus one `console.warn`, engine uses the lines (identical numbers); no blocking message, no banner.
- *Empty:* table empty -> status `'empty'`, lines used.
- *Success:* status `'ok'`; each order with a usable, non-stale header uses it; one log line when the drift signature changes.
- **Visible surface (Owner question 10): none.** The numbers are identical in all four states, so a banner would only create noise. The status is readable from the browser console (`window.salesOrderHeadersStatus`) and the log.

## Zero-refresh

- **Initial load and `loadData(true)`:** the header is loaded inside the same `Promise.all`, applied before `salesDB` is assigned, and the existing first `renderSalesTable(); renderAnalyticsDashboard();` (`system-app-core.js:752`) already sees it. No extra repaint.
- **Ledger refresh (`refreshSalesLedger`, reconnect catch-up):** the header query runs in parallel with the ledger query (soft-fail). After a successful ledger result the headers are applied; if the ledger or the headers changed the result says so (`changed` / `headersChanged`) and `runCatchUp` (`system-realtime-sync.js:1525`) calls `repaintSalesViews()`, i.e. the existing `SALES_REPAINT_FNS` list: `renderSalesTable` (the live engine pass, which publishes `window.processedSalesDB` and fires `neogleamz:processed-sales` for STATZ, ORDERZ and PROFIT FORENSICZ), `fetchUnfulfilledOrders`, `renderSimulatorOrder`, `renderCeoTerminal`, `renderUnifiedBuilderTable`, `renderLtvWhalesTable`, `renderVelocityzFGI`, `renderAnalyticsDashboard`, `updateHubStats`. The list is unchanged (test pin at `realtime-sync.test.js:618-633`).
- **Realtime line event:** the handler already ends with `SALES_REPAINT_FNS.forEach(queueRender)`; the stale mark is set before that line, so the repaint already uses lines for that order.
- **Owner edits a money cell:** `updateSaleCell` already calls `renderSalesTable(); renderInventoryTable(); renderAnalyticsDashboard();` (`:1212-1214`); the invalidate call goes **before** them.
- **CSV import:** the existing completion path re-invokes `renderSalesTable()`, `renderInventoryTable()`, `renderAnalyticsDashboard()` (`:794-796`); the invalidate call goes before the header write.

## Security (RLS and XSS)

- **RLS:** `sales_orders` already has row security on and the single rule `sales_orders_admin_all` (FOR ALL, authenticated, `is_admin()`); the logged-out role has no rights. All new reads and the best-effort delete go through the **logged-in admin client** (`supabaseClient`), so a logged-out or non-admin session gets zero rows and an error, which the soft-fail path turns into "lines used". **No rule, right or table is changed** (read-only verification only, Step 0).
- **The one new write:** a header **delete** by the owner's own edit (and by the CSV import for orders it touches). It removes a derived/convenience row only; the ledger lines are untouched; a removed header is rebuilt by re-running the Batch 1 backfill file (it only inserts missing rows and refreshes `backfill` rows). It cannot run for a logged-out user (RLS).
- **Input validation:** a header is used only if `order_id` is a string and each money value is finite and within 0 to 10,000,000 (the table's own CHECK); anything else is dropped whole.
- **XSS:** no HTML sink added; `node scripts/xss-audit.js` must stay at the 2 advisory findings outside these files (0 new); manual read of every changed sink in `git diff` (SAFE / GUARDED / UNGUARDED). Log text is fixed strings plus integer counts (never database text, never an error message inside markup).
- **No `refunded_tax` writes in client code** beyond the existing allow-listed Batch 1 line (contract test pin).
- **Public-repo wording:** this plan, the tests' titles and the Master Reference describe only the finished design.

## Test-first steps (named failing cases; Step 1 writes them red before any code)

**`tests/forensic-engine.test.js` (new `describe('Phase 3 Batch 2: engine reads the order header')`; fixtures reused: `B1_FX` `:126`, `HDR_FX` `:1222`, `FX` map `:275-296` incl. FX-6 IGNORE):**
1. *header-on equals header-off over every fixture:* for every fixture in `B1_FX`, `HDR_FX` and the `FX-*` map, derive each order's header with `deriveOrderHeaderFromRows`, normalize to `{shipping, tax, refunded, refundedTax}`, run `runForensicAccounting(rows)` and `runForensicAccounting(rows, {header})`, and assert every returned line's `net`, `fee`, `cogs`, `actShipCost`, `engineGrossCaptured`, `applied_order_refund` and every `engineParts` number are equal in whole cents, and that the returned rows' key sets are identical (no new key). Run in the given row order and in reversed input order.
2. *IGNORE-only order with a non-zero header stays 0:* FX-6 (all IGNORE) with header shipping 6.72, tax 7.15, refunded 90.37, refunded tax 7.15 -> net 0, `shipCollected`, `taxCollected`, `concession`, `taxRefunded` all 0, `applied_order_refund` absent, identical to header-off.
3. *an order that mixes a voided line and a revenue line* (the `voidedRefundPool` subtraction): header refunded amount equal to the voided line's value -> `concession` 0 with and without the header (the pool still subtracts).
4. *unusable headers fall back to lines:* header with a negative value, a `NaN`, a string, a value above 10,000,000, `refundedTax` of `-1`, a missing field, `null`, `undefined`, an array -> output equals header-off for each.
5. *NULL refunded tax falls back to lines:* header `refundedTax: null` with lines carrying a stored refunded tax -> `taxRefundBasis` 'Exact' and the line's value, same as header-off; header `refundedTax: 0` (known zero) with a refund and tax -> 'Exact' with 0.
6. *a disagreeing header wins (the deliberate world):* a single-line order with a stored real fee (so the fee does not move with the order total): header shipping +5.00, tax +1.00, refunded +10.00 against the lines -> `shipCollected`, `taxCollected` equal the header; `concession` and `applied_order_refund` follow the header refund; `engineGrossCaptured` shifts by exactly (+5.00 +1.00 -10.00); carrier `net` shifts by exactly the shipping difference minus the concession's non-tax share; non-carrier lines unchanged. Expected values are computed by hand in the test, not by the engine.
7. *header applies only with a carrier:* header on an order whose carrier tier is 0 (all IGNORE) changes nothing (case 2); header on a tier-4 voided carrier keeps `shipCollected` 0 and `taxCollected` 0 as today.
8. *shipping on a non-carrier line:* the `0 | 6.72` fixture (shipping on the second line) with a matching header -> every line's net identical to header-off (the net correction is 0 when equal in whole cents).
9. *stale marks:* `markSalesOrderHeaderStale('#1')` -> `getUsableSalesOrderHeader('#1')` is null, other orders unchanged; `markAllSalesOrderHeadersStale()` -> all null; non-string ids ignored without throwing.
10. *load race keeps the mark:* `token = beginSalesOrderHeaderLoad()`, then mark order X stale, then `applySalesOrderHeadersResult(good, token)` -> X is still stale; an order marked **before** `begin` is cleared by the apply.
11. *apply semantics:* error result -> status `'error'`, map cleared, `getUsableSalesOrderHeader` null for all; empty -> `'empty'`; mixed good and invalid rows -> invalid dropped whole and counted, status `'ok'`; second identical apply -> `changed: false`; changed row -> `changed: true`.
12. *paging past 1000 rows:* `fetchAllSalesOrderHeaders` with a fake client that serves 2,500 rows in pages capped at 1000 (honouring `gt('order_id', key)`, `order`, `limit`) returns all 2,500 once each, selects only the 8 columns, never queries another table; a page error returns `{data:null, error}` and does not throw; a client that throws is caught.
13. *invalidate:* `invalidateSalesOrderHeaders(fake, ['#1'])` marks stale first, calls `from('sales_orders').delete().in('order_id', ['#1'])` only, drops the entry on success; 450 ids -> 3 chunks; an error -> `{ok:false}`, entry stays marked stale; never touches another table; never throws.
14. *diff helper:* `diffLedgerOrderIds` returns the order of an added line, a removed line and a changed line, nothing for identical snapshots, and is independent of row order.
15. *drift check compares to line maxima:* an order whose header equals the line maxima is not drift even when the engine's output differs (all-IGNORE order); a header shipping 1 cent off is drift; NULL header refunded tax vs known lines is "falls back", not drift; `driftOrderIds` capped at 20.
16. *the four synthetic worlds as a unit test* (same helper the replay reuses): (a) no headers, (b) headers derived from lines, (c) headers for half the orders, each equal to the old behaviour; (d) one deliberately disagreeing header (case 6) is the **only** order that moves.
17. *static:* `runForensicAccounting.toString()` still has no `var`, HTML sink or payout token (existing pin); the new functions contain no `var`, no `innerHTML`, no `refunded_tax` followed by a colon.

**`tests/realtime-sync.test.js` (new cases in the sales_ledger handler group, `:532-560`):**
18. INSERT of a line for order X marks X stale (header for X loaded first, then `getUsableSalesOrderHeader('#X')` is null).
19. UPDATE marks the new order id **and**, when the cached row had a different order id, the old one too.
20. *DELETE resolves the order id from the cached `salesDB` before the splice:* the event carries only `{id}`; after the handler, the order of that id is stale and the row is gone; a DELETE for an id that is not cached marks **all** headers stale.
21. The repaint list pin (`:618-633`) is unchanged; the catch-up repaints when only `headersChanged` is true.

**`tests/fee-source-contract.test.js` (static pin, new `describe` next to `:230-258`):**
22. *loadData header query sits on a line with `catch` or `.then`, inside the same 20000-character window as the existing pin:* the line containing `fetchAllSalesOrderHeaders(` also matches `/\bcatch\b|\.then\(/`; `applySalesOrderHeadersResult(` appears before the first `salesDB =`; no line containing `throw` mentions the header result variable; the fixed text `Order header table unavailable, ledger lines in use.` is present; `beginSalesOrderHeaderLoad(` appears before the `Promise.all`.
23. The allow-list `HEADER_COPY` is **unchanged** (no new `refunded_tax` write anywhere).

**`tests/sales-order-header-read.test.js` (new; static plus small jsdom checks):**
24. Exactly **one** call to `runForensicAccounting(` in `assets/js/*.js` passes a second argument (the live pass in `renderSalesTable`); the other 8 pass one argument. (Pins Owner question 1.)
25. `renderSalesTable` passes `{ header: ... }` built from `getUsableSalesOrderHeader`, runs `computeSalesOrderHeaderDrift(orderGroups)` once per pass, and logs one fixed line only when the drift signature changes.
26. `updateSaleCell` calls `invalidateSalesOrderHeaders(` **after** the ledger update succeeds (after `.from('sales_ledger').update(payload)`) and **before** `renderSalesTable()`, and only for the money columns (`shipping`, `taxes`, `Outstanding Balance`, plus `order_id` for the old and new ids).
27. The CSV import path calls `invalidateSalesOrderHeaders(` for affected orders that already had a header, before `commitSalesOrderHeaders`.

**`tests/profit-journal.test.js`:** one parity case (read the Hub-parity case at `:310` first): journal totals from header-on engine output equal header-off for the Hub fixture. If the harness cannot take engine output with a header cheaply, skip it and rely on the replay's per-order journal cents (the PF module itself is **not** edited).

## Files Touched

Groups run **A first**, then **B, C, D in parallel** (disjoint files; B, C and D call the frozen API above, and their tests use the real engine, so they are red until A lands).

| Group | File | Change |
|---|---|---|
| A (builder: **opus**) | `assets/js/neogleamz-engine.js` | `runForensicAccounting(rows, opts)` header substitution (after harvest `:855`, before `:857`) plus net correction (`:1122` area); new header store, loader, stale marks, invalidate, drift and diff helpers (new block after the Batch 1 header helpers, `:2157-2326`); `refreshSalesLedger` parallel soft-fail header fetch and `headersChanged` (`:2423-2486`) |
| A | `tests/forensic-engine.test.js` | Cases 1-17 |
| B (builder: sonnet) | `assets/js/system-app-core.js` | `loadData` (`:513`): `beginSalesOrderHeaderLoad()` before the `Promise.all`; soft-fail header query as the 11th entry next to the rate query (`:527-528`); apply + fixed log line next to `:531-532`; never in the throw list (`:535-538`) |
| B | `tests/fee-source-contract.test.js` | Cases 22-23 |
| C (builder: sonnet) | `assets/js/system-realtime-sync.js` | Sales-ledger branch (`:976-995`): stale marking before the mutation; `runCatchUp` repaint condition (`:1525`) |
| C | `tests/realtime-sync.test.js` | Cases 18-21 |
| D (builder: **opus**) | `assets/js/sales-module.js` | `renderSalesTable` (`:856-876`): header lookup per order + `{header}` + drift pass + one log line; `updateSaleCell` (`:1116-1217`): invalidate after the line update; CSV import (`:789-808`): invalidate affected existing headers before the header write |
| D | `tests/sales-order-header-read.test.js` (new) | Cases 24-27 |
| D | `tests/profit-journal.test.js` | One parity case (optional, see above) |
| Dispatcher, ledger commit | `tools/SK8Lytz_App_Master_Reference.md`, `docs/architecture/statz-profit-forensicz.md`, `tools/SK8Lytz_Bucket_List.md` | Master Reference `## Database Schemas` `sales_orders` entry (line 566): "the profit engine reads it (live pass only), lines are the fallback; header rows are removed on a local money edit; and the webhook writes Shopify's order-level values, which agree with the line maxima today" (this also corrects the older wording that said the webhook uses the largest-across-lines rule). ADR: Phase 3 progress note "Batch 2 delivered". Ledger: Batch 2 token closed, `[Files:]` line gains `assets/js/system-app-core.js`, `assets/js/system-realtime-sync.js`. |
| Scratch only (never committed) | `scratch/pf3-replay/*`, `scratch/pf3-before.json`, `scratch/pf3-after.json` | Replay scripts, exports, snapshots |

**Not touched:** `index.html`, `profit-forensicz-module.js`, `analytics-module.js`, `system-event-delegator.js`, `system-tools-module.js`, `supabase/functions/*` (the webhook is not redeployed), `supabase/migrations/*`, `scripts/backfill-shopify-operational-data.js` (Owner question 4), `eslint.config.mjs` (new helpers hang off `window`), `tests/csp-policy.test.js` (no script added), every phone-app object.

## Implementation Steps

Implementers do not commit. Edit each file **bottom-up** so line numbers stay valid. Re-read each file before editing; line numbers above are the 2026-12-28 working copy.

### Step 0 - Pre-flight and snapshots (Claude, read-only, before any code)
1. `mcp__supabase__execute_sql` (SELECT only): header count equals distinct ledger orders (84 at plan time); every header `written_by` value; the pass-1 mismatch query (header vs per-order line maxima) returns **zero rows**; header sums at plan time were shipping 459.19, tax 202.83, refunded 311.91, refunded tax 9.03, 78 headers with unknown refunded tax; the five voided orders still have all-IGNORE lines. Also read-only: `sales_orders` row security on, one rule, no rights for the logged-out role. If anything differs, STOP and report; if only the mismatch query shows rows, re-run the Batch 1 backfill file (it only refreshes `backfill` rows) and re-check.
2. `Read` the files in Files Touched at the ranges above; `Grep` `runForensicAccounting(` in `assets/js` (expect the 9 call sites listed in Option A).
3. **Before snapshot (Playwright, owner logs in; never type credentials; screenshots only under `scratch/`; delete any capture showing autofilled text):** open the local app (port 5500 is the owner's Live Server: use it if running, never stop it); record PROFIT FORENSICZ "All time" headline numbers and the STATZ pane numbers as text into `scratch/pf3-before.json`.
4. Export the money columns with SELECT only into `scratch/pf3-replay/lines.json` and the header table into `scratch/pf3-replay/headers.json` (field list under Live replay steps).

### Step 1 - Tests first (expect red)
Write cases 1-27 (and the parity case) exactly as named above. `npx jest tests/forensic-engine.test.js tests/realtime-sync.test.js tests/fee-source-contract.test.js tests/sales-order-header-read.test.js` must fail for the new cases and pass for every existing case.

### Step 2 - Group A: `assets/js/neogleamz-engine.js` (opus), then `tests/forensic-engine.test.js` green
Bottom-up:
1. **`refreshSalesLedger` (`:2423`):** take the load token with `beginSalesOrderHeaderLoad()` before the fetch; fetch ledger and headers together (`Promise.all`, header side wrapped so a rejection becomes `{data:null, error}`); skip header work on `skipped: 'not-loaded'`, a refused empty fetch and `superseded` (loadData already has newer headers). On every ok path apply the headers (`applySalesOrderHeadersResult`); in the changed-ledger path compute `diffLedgerOrderIds(current-before-replace, rows)` **before** the in-place replace (`:2458`) and mark those orders stale after the apply; return `headersChanged`. The ledger-side behaviour and existing return shapes are otherwise unchanged (existing `refreshSalesLedger` tests must pass untouched).
2. **New block after `:2326`:** the header store, `isUsableSalesOrderHeader`, `fetchAllSalesOrderHeaders`, `beginSalesOrderHeaderLoad`, `applySalesOrderHeadersResult`, `getUsableSalesOrderHeader`, stale marks, `invalidateSalesOrderHeaders`, `diffLedgerOrderIds`, `computeSalesOrderHeaderDrift`, `getSalesOrderHeaderDrift`, per the frozen API. JSDoc (`@param`, `@returns`) on each. The drift report reuses `deriveOrderHeaderFromRows` (single JavaScript statement of the header rule).
3. **`runForensicAccounting` per-row net (`:1122` area):** after the existing if/else that computes `r.net`, add the carrier-only correction `orderShipHeaderDelta` (0 unless a header was applied and shipping differs in whole cents, and only when `carrierChargesMemo`). Define `orderShipHeaderDelta` next to `orderShipCollected` (`:1088`).
4. **Header substitution (`:855/:857`):** after the harvest loop and before the donor-pool pass, keep the line maxima in locals (`lineMaxShipping`, `lineMaxTaxes`), then `if (carrierIdx !== -1 && opts && window.isUsableSalesOrderHeader(opts.header)) { ...replace the four variables... }`. Signature `window.runForensicAccounting = function(rows, opts)`. No new key on any returned row; no `var`; no `refunded_tax` followed by a colon (read the header's `refundedTax` camelCase field).
Verify: `npx jest tests/forensic-engine.test.js tests/fee-source-contract.test.js tests/realtime-sync.test.js` (A's cases green; B/C cases may stay red until their steps); `npx eslint assets/js/neogleamz-engine.js`; `git diff --stat` shows only the two group A files.

### Step 3 - Groups B, C, D in parallel (disjoint files)
- **B: `assets/js/system-app-core.js` (`loadData`, bottom-up):** (i) apply + fixed log line directly after the fee-rate lines (`:531-532`): `window.applySalesOrderHeadersResult(hdrR, hdrToken)` and, when it reports `status === 'error'`, `console.warn` + `sysLog('Order header table unavailable, ledger lines in use.')`; (ii) the 11th `Promise.all` entry on the same style of line as the rate query: `(async () => { try { return await window.fetchAllSalesOrderHeaders(supabaseClient); } catch (hdrErr) { return { data: null, error: hdrErr }; } })()` (the line must contain `catch`); (iii) `const hdrToken = window.beginSalesOrderHeaderLoad();` just before the `Promise.all` (guard with `typeof ... === 'function'`). Do **not** add the header result to the throw list, and do not add any `salesDB =` earlier than `:680`. Verify: `npx jest tests/fee-source-contract.test.js tests/ledger-paging.test.js`; `npx eslint assets/js/system-app-core.js`.
- **C: `assets/js/system-realtime-sync.js` (bottom-up):** (i) `runCatchUp` `:1525`: `if (res.changed || res.headersChanged)`; keep the log text, mention headers when only they changed; (ii) sales_ledger branch `:976-995`: before the mutation, resolve the order id(s) from the cached row (`idx`) and the event record and call `window.markSalesOrderHeaderStale(id)` (guard `typeof`); DELETE: order id from the cached row **before** `splice`; id not cached -> `markAllSalesOrderHeadersStale()`; UPDATE: both old (cached) and new order ids. Verify: `npx jest tests/realtime-sync.test.js`; `npx eslint assets/js/system-realtime-sync.js`.
- **D: `assets/js/sales-module.js` (opus, bottom-up):** (i) CSV import `:789-808`: before the header write, for affected order ids that **already have a header** (`getUsableSalesOrderHeader` or present in `window.salesOrderHeadersDB`) await `window.invalidateSalesOrderHeaders(supabaseClient, ids)`; failure logs one fixed warning, import continues; (ii) `updateSaleCell` after `:1193` (line update done) and before `:1212`: when `col` is `shipping`, `taxes`, `Outstanding Balance` or `order_id`, `await window.invalidateSalesOrderHeaders(supabaseClient, ids)` (for `order_id` edits both the old and new id); failure -> one fixed `sysLog` warning, the save still succeeds; (iii) `renderSalesTable` `:870-876`: build `opts = { header: window.getUsableSalesOrderHeader(oid) }` per order (omit `opts` when null), call `window.runForensicAccounting(orderGroups[oid], opts)`, then once per pass `window.computeSalesOrderHeaderDrift(orderGroups)` and log one fixed line (counts only) when the report's `signature` changed since the last pass. No other caller is edited. Verify: `npx jest tests/sales-order-header-read.test.js tests/sales-engine.test.js tests/statz-pane.test.js tests/unified-parity.test.js tests/orderz-ledger-visibility.test.js tests/order-postage-entry.test.js`; `npx eslint assets/js/sales-module.js`.

### Step 4 - Gate (dispatcher, after Steps 2-3)
- `npm test` (all green; baseline 3476 plus the new cases) and `npx eslint .` (0 errors, 0 warnings).
- `node scripts/xss-audit.js`: still the 2 advisory findings outside this batch; manual read of every changed sink.
- `node scripts/nomenclature-audit.js --warn`: no new findings.
- `git diff` read: no change under `supabase/`, no change to `index.html`, no new key on engine rows, `HEADER_COPY` untouched.
- Then the **Live replay** below. Then the final validation swarm (xss-validator, test-lint-runner, test-guide-generator) per CLAUDE.md.

### Step 5 - Ledger commit (separate `chore(ledger)`; run the hydration gate first)
Master Reference, ADR progress note and the ledger update listed under Files Touched; resolve the Batch 2 token to `→ done`; attach the Out-of-scope tokens below.

## Live replay steps (the pass rule is "empty list of moved orders")

All files under `scratch/pf3-replay/` (gitignored). Read-only. No names, addresses, e-mail or phone hashes, cities or ZIP codes; tracking numbers hashed.
1. **Export (SELECT only):** from `sales_ledger`: `id, order_id, line_item_id, transaction_type, qty_sold, actual_sale_price, discount_amount, cogs_at_sale, subtotal, shipping, taxes, total, "Outstanding Balance", refunded_amount, refunded_tax, actual_shipping_cost, postage_source, transaction_fees, fee_source, fulfillment_status, lineitem_fulfillment_status, "Source", sale_date, shipping_province, shipping_country, recipe_item_uuid, internal_recipe_name, md5(tracking_number) as tracking_number`. From `sales_orders`: `order_id, shipping_collected, tax_collected, refunded_amount, refunded_tax, written_by, updated_at`.
2. **Two engines, two contexts:** load the **old** engine from `git show HEAD:assets/js/neogleamz-engine.js` and the **new** engine from the working copy into two separate `vm` contexts with identical stubs (`window.getEngineTrueCogs` returning the frozen snapshot path, the same fee-rate table and `quantizeEngineMoney`). Group lines by order as `renderSalesTable` does.
3. **Moved-order test:** for every order, old engine on lines vs new engine with the **normalized** header from the exported header table (through the real `applySalesOrderHeadersResult` and `getUsableSalesOrderHeader`, so the loader is replayed too). Compare, in **whole cents**, every returned line's `net`, `fee`, `cogs`, `actShipCost`, `engineGrossCaptured`, `applied_order_refund` (absent equals absent) and every numeric `engineParts` field, plus the returned rows' key sets, plus `buildProfitJournal` per-order `cents` and the journal's overall totals (load the PF module the way `tests/profit-journal.test.js` does). **Pass: the list of moved orders is empty.** Any moved order is printed with its before and after cents and **stops the batch** unless the owner approves it as a planned change.
4. **Voided orders:** print the five voided orders (#1001, #1002, #1003, #1004, #1007): shipping, tax, refund, net and every part must be 0 in both engines.
5. **Four synthetic worlds** from the same lines, all compared with the old engine: (a) no header at all; (b) headers derived from the lines with `deriveOrderHeaderFromRows`; (c) headers for every other order (half); each must equal the old engine (empty moved list). **World (d):** one chosen carrier order gets a header that disagrees (+5.00 shipping, +1.00 tax, +10.00 refund against its lines); the replay must show exactly that one order moved, and only in the fields the design says (`shipCollected`, `taxCollected`, `concession` / `applied_order_refund`, `engineGrossCaptured`, carrier `net`, fee base). This proves the new path is really read.
6. **Drift check on real data:** `computeSalesOrderHeaderDrift` over the real lines and headers: expect `drift` 0 and `missing` 0 (the five voided orders must **not** appear, because the check compares to the line maxima).
7. **Screen check (Playwright, owner logged in):** after Group A-D are in, reload; record PROFIT FORENSICZ "All time" headline numbers and the STATZ numbers into `scratch/pf3-after.json`; compare with `scratch/pf3-before.json`: **identical**. Also open the browser console and confirm `window.salesOrderHeadersStatus === 'ok'` and `window.getSalesOrderHeaderDrift().drift === 0`.
8. **SQL penny queries (read-only MCP):** header column sums equal the per-order line maxima sums (pass-1 queries); at plan time the journal's shipping collected is header shipping minus the five voided orders' shipping (459.19 - 46.69 = 412.50) and tax collected is header tax minus theirs (202.83 - 10.24 = 192.59). Re-run at replay time and compare with the screen and the replay's journal totals to the penny.
9. **Failure-path check (unit-level, no database):** the loader's error case (status `'error'`, map cleared) gives a journal equal to header-off (covered by cases 4 and 11 and re-run in the replay with an empty header map).

## Production Changes (owner approval)

**No database changes, deploys or data writes.** Your **proceed** approves, once:
1. **No SQL file** (no migration, no rule or right change, no `NOTIFY`). The `sales_orders` table from Batch 1 is only read.
2. **No edge-function deploy** (`shopify-webhook` stays at the live version; nothing here is redeployed at `/ship-it`).
3. **No production data write by this batch.** The replay, the pre-flight and the penny queries are SELECT-only (Supabase MCP, read-only).
4. **Behaviour you are approving in the code (runtime, owner-triggered only):** when you later edit a shipping, tax or balance cell in the sales table, or import a CSV that adds lines to an order that already has a header, the app removes that one order's header row (best effort; the ledger lines are untouched) so an old header can never override your edit; the header can be rebuilt any time by re-running the Batch 1 backfill file. Nothing runs automatically and nothing is written during this batch.
5. **Optional, owner-only, writes the database (Owner question 5):** one existing order may be re-sent with the existing FORCE SYNC action to prove the live webhook header write; not a gate; Claude then confirms with a read-only query.
6. **Rollback:** code only (`git revert` of the batch's code commit); no database state to undo. No rollback SQL file is needed.

Not changed and not approved here: any sign-up setting, any SK8Lytz phone app object, the realtime publication (Owner question 3), `shopify-force-sync`, the fee backfill script.

## UI Topology

**None.** No button, modal or element is added, removed or moved; no Mermaid blueprint change. (PROFIT FORENSICZ block of the Master Reference blueprint is unchanged.)

## Database Changes

**None.** No table, column, rule, right, function, trigger or publication change; no rollback SQL (`docs/plans/<slug>_ROLLBACK.sql` is not needed for this batch). Objects used, all **WEBSITE**: `sales_orders` (read; one best-effort delete by the owner's edit), `sales_ledger` (read, unchanged). Master Reference `## Database Schemas`: update the existing `sales_orders` entry as listed under Files Touched (no schema change, a "who reads it" change).

## Owner questions (defaults take effect on "proceed" / "defaults")

| # | Question | Recommended default and why |
|---|---|---|
| **1** | **Design shape:** only the live screen pass reads headers (opt-in argument), or every engine caller? | **Opt-in argument; only `renderSalesTable` passes headers; the other 8 callers stay on lines.** The live pass is the only one that publishes numbers; the others (CSV import, simulator, audit, backfill, type change, cell edit, commit) must stay exactly as today. A test pins "exactly one caller passes a header". |
| **2** | **Per-order rule:** (a) header wins when present, valid, not stale and the order has a carrier, with drift logged; (b) header used only when equal to the line maxima; (c) wins only when equal, else lines plus a count. | **(a).** On today's data all three give identical numbers; (b) and (c) make the header decoration (a disagreeing header could never win, so the new path could not be proven), and the webhook may later write Shopify order-level values that legitimately differ. Stale protection (stale marks, remove-on-edit, drift log, fallback to lines) covers the danger of (a). |
| **3** | **Realtime for headers:** add `sales_orders` to the shared realtime publication? | **No (not in this batch).** It is shared infrastructure and a database change needing its own approval. Cost: a header written by a new Shopify order or another browser is not pushed live; ledger line events mark the order's header stale so the lines are used until the next header read (app start or ledger refresh) -> numbers stay identical, so the only cost is that header-only changes (for example a future order-level value from Shopify) show up after the next refresh instead of instantly. |
| **4** | **Fee backfill script:** should it refresh headers? | **No change.** At plan time it has no open targets (the 6 refunded orders already carry stored refunded tax); it writes refunded tax on lines only, never shipping or tax; if a later run fills a line, a NULL header refunded tax falls back to the lines. Closes that token as "decided: no change". |
| **5** | **Live webhook header write is unproven** (headers on file today were all written by the backfill; none from a new order yet). Force-sync one order first? | **Optional, not a gate.** Batch 2 does not depend on it: the engine falls back to lines for any missing or stale header. The owner may click FORCE SYNC on one order at any time (writes the database, owner-only) and Claude checks the result with a read-only query. |
| **6** | **Where drift and usage numbers go:** a side accessor plus one log line (counts), or a field on engine rows? | **Side accessor `getSalesOrderHeaderDrift()` plus one `sysLog` line with counts (only when they change).** A new key on engine rows would be spread into CSV-import inserts and break them; the engine output stays byte-for-byte the same shape. |
| **7** | **Replay scope:** is "replay + four synthetic worlds + screen check + SQL penny queries, with an empty list of moved orders" the pass rule? | **Yes.** Any moved order stops the batch and is shown with before and after cents; only the owner can approve it as a planned change (the planned set is empty). |
| **8** | **Keep headers truthful after local edits:** when you edit a shipping, tax or balance cell, or a CSV import adds lines to an order that already has a header, also remove that order's header row (best effort)? | **Yes.** Without it, a reload would bring back the older header and silently undo your edit in the profit numbers. A missing header just means "use the lines" (identical to today); a removed header is rebuilt by the Batch 1 backfill file or the next order update. |
| **9** | **Does a disagreeing header's shipping also reach each line's net?** | **Yes, as one carrier-row correction that is exactly 0 whenever header and lines agree in whole cents.** Otherwise "gross" would follow the header while "net" followed the lines. Nothing moves today (replay proves it). |
| **10** | **Visible surface for the header load (banner, badge, status)?** | **None; log line and console status only.** All four states give identical numbers, so a banner adds noise and a new element (and a blueprint change). |

## Out-of-scope findings

All website scope. Tags are set by the dispatcher after the owner's answers.
- Per-line net adds each line's own copy of the order's shipping, so an order whose shipping were copied on several lines would count it more than once in net; no such order exists today; fix is to take the header's shipping once on the carrier line, which is a later batch [Files: assets/js/neogleamz-engine.js] → 📥 Logged to feat/profit-forensicz-phase-3 (new token)
- Data-consistency note: a cancelled line may keep order-level money (shipping, tax, refund); no such rows exist; the engine's carrier rule already ignores them, and the drift check would count any such order [Files: supabase/functions/shopify-webhook/index.ts] → 🚫 No task: below threshold (no such rows exist)
- The local stale mark disappears on reload and a header read after a CSV import that adds lines to an existing order would otherwise be older than the lines; fixed in this batch by Owner question 8 (remove-on-edit) → ✅ Fixed in the Batch 2 code commit
- Optional later change: add `sales_orders` to the realtime publication so header changes arrive live (a database change on shared infrastructure) [Files: supabase/migrations/] → 🚫 No task: owner declined 2026-12-28 (Owner question 3)
- Roadmap: Batch 3 of 5 (stored ship-to state, TAX BY STATE panel with Close, 9 orders shown as Unknown) [Files: supabase/migrations/, assets/js/profit-forensicz-module.js, assets/js/neogleamz-engine.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js] → 📌 Tracked in feat/profit-forensicz-phase-3 (Batch 3 token)
- Roadmap: Batch 4 of 5 (period-over-period comparison with an Empty state) [Files: assets/js/profit-forensicz-module.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js] → 📌 Tracked in feat/profit-forensicz-phase-3 (Batch 4 token)
- Roadmap: Batch 5 of 5 (saved views in browser storage, ADR close-out, Master Reference sync) [Files: assets/js/profit-forensicz-module.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js, docs/architecture/statz-profit-forensicz.md] → 📌 Tracked in feat/profit-forensicz-phase-3 (Batch 5 token)
- Fee backfill script refreshing headers (decided in Owner question 4: no change) [Files: scripts/backfill-shopify-operational-data.js] → 🚫 No task: by design (decided in this batch)
- Optional force-sync of one order to prove the live header write (Owner question 5) → 🚫 No task: one-off owner action
- Master Reference `sales_orders` wording (webhook uses Shopify order-level values) → ✅ Fixed in the Batch 2 ledger commit
- 6 minor items below threshold (dead reads in the engine, sales module and analytics module; a database default for the transaction type that differs from what the writers send; ledger column list wording; type-check notes) → 🚫 No task: below threshold

## Validation notes (Batch 2, 2026-12-28)

Live replay (old engine from HEAD vs new engine, real exports, whole cents, 6,585 fields per world): real headers 0 moved orders; no headers 0; half the headers 0; one deliberately disagreeing header moved exactly that one order in shipping, tax, refund, gross and net. The five voided orders stay at 0 in both engines. PROFIT FORENSICZ journal identical (84 orders, same summary). Drift check on real data: 84 of 84 with a header, 0 drift, 0 missing. Screen check on the local app: STATZ and PROFIT FORENSICZ numbers identical to the before snapshot; header status ok (84 loaded). Tests 3,537 of 3,537; ESLint 0 / 0; XSS 0 new.
Builder refinements accepted: when a header equals the line value to the cent the engine keeps the exact line value (no sub-cent movement); refresh results carry the headers-changed flag only when true; a CSV import removes the header of every affected order when the header load did not succeed (removing a missing header does nothing; the header write right after rebuilds them from the lines).

## Type

`[Type: numbers]` -> numbers kit (opus builder for the engine and the sales module; test-first for `neogleamz-engine.js`, `realtime-sync` and the `loadData` pin; live replay; read-only SQL recompute). No ui, backend, security or hardware kit work in this batch.
