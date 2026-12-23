# Plan: Latest Orders Missing from REVENUEZ → ORDERZ (present in FULFILLZ → PACKERZ)

**Branch:** `fix/orderz-missing-latest-orders`
**Logged by:** `/idea_intake` — 2026-12-23
**Priority:** P0 (ORDERZ feeds `window.salesEngineTotals`, so STATZ, PROFIT FORENSICZ and the analytics charts also understate if rows are missing)

## Symptom (owner report)

The newest orders show on **FULFILLZ → PACKERZ** but not on **REVENUEZ → ORDERZ**. The owner believes the webhook ingested them.

## Facts verified 2026-12-23 (read-only)

- The rows ARE in `sales_ledger`. Newest by `created_at`: `#E-4291758953` (Etsy, 2026-12-23 18:23 UTC, Standard), `#1082` (shopify_draft_order, 2026-12-23 18:12 UTC, **NEEDS ATTENTION**, price 0), `#1081` (web, 12-20), `#1080` (tiktok, 12-16), `#1079`, `#E-4281833940`, `#1077`, ... All carry `internal_fulfillment_status = 'Awaiting Assembly'`, which is exactly the PACKERZ query filter (`packerz-module.js:84-88`).
- So the webhook did its job; the defect is in how ORDERZ loads, caches or renders.
- Table size: 93 rows / 83 orders. ORDERZ loads through `window.fetchAllSalesLedgerRows` (`neogleamz-engine.js:1652`, keyset pages of 1000 on `id`), so the whole ledger is one page. **Paging is ruled out.**
- PACKERZ re-queries Supabase every time it opens. ORDERZ renders from the in-memory `salesDB` loaded once by `loadData` (`index.html:~5130`), then kept current by Realtime: `system-realtime-sync.js:260-278` pushes INSERT/UPDATE into `salesDB` and queues `renderSalesTable`.

## Phase 0 result (owner, 2026-12-23): H1 CONFIRMED

A hard refresh of ORDERZ made the missing orders appear. Data, loader, render and filters are fine; the in-memory ledger went stale.

**Likely root cause (code read):** the global Realtime channel's subscribe callback (`system-realtime-sync.js:569-573`) only handles `SUBSCRIBED`. `CHANNEL_ERROR`, `TIMED_OUT` and `CLOSED` are ignored, and there is no `visibilitychange` / `online` handler and no catch-up refetch. Supabase Realtime does not replay changes missed while disconnected, so after a laptop sleep, network change or socket drop, every webhook INSERT during the gap is lost from `salesDB` (and from `taskEngineDB`, `inventoryDB`, `workOrdersDB`, `printQueueDB` too — same channel) until a manual refresh. PACKERZ is unaffected because it re-queries on open. Publication is fine: `sales_ledger` is in `supabase_realtime` (verified).

Secondary suspect (verify while fixing): the focus guard (`queueRender`, ~lines 44-80) defers renders until the focused element blurs; if focus sits in an input that never blurs, the repaint waits indefinitely.

**Fix direction (replaces the H1 bullet in Proposed Approach):**
1. Handle every subscribe status: on `CHANNEL_ERROR` / `TIMED_OUT` / `CLOSED`, log, show a small visible "Live sync paused — reconnecting" state, and resubscribe with backoff.
2. On every (re)`SUBSCRIBED` after the first, and on `visibilitychange` → visible and `online`, run a catch-up refetch: `loadData(true)` for the sales ledger (cheap: one keyset page today) plus the existing refetchers for the other cached tables, then repaint (ORDERZ, STATZ hub, open PROFIT FORENSICZ dialog via `neogleamz:processed-sales`).
3. Debounce the catch-up so a flapping connection cannot stampede Supabase.
4. Tests: unit-test the status → action mapping and the debounce as pure functions (jsdom), with a mock channel.

## Hypotheses (check in this order)

| # | Hypothesis | How to confirm |
|---|---|---|
| H1 | **Stale in-memory ledger.** ORDERZ was loaded before the orders arrived and the Realtime path did not repaint (channel not subscribed for `sales_ledger`, focus-guard buffer never flushed, or `getGlobal('salesDB')` returning a different array than the one `renderSalesTable` reads). | Hard refresh (Ctrl+Shift+R) → do the orders appear? If yes, H1. Then check the console for `neogleamz-global-sync` subscribe status and whether `salesDB` (script-scope) and the array the realtime module mutates are the same object. |
| H2 | **`renderSalesTable` throws on a new row** and leaves the previous table on screen. Candidates: the Etsy `#E-…` order id, the `NEEDS ATTENTION` row with `actual_sale_price = 0`, an unmapped Etsy SKU/recipe, or Group 1 code (`2ad1d90`: `engineParts`, carrier row, `cogs_at_sale` guards, `neogleamz:processed-sales` dispatch). | Open DevTools console on ORDERZ after a hard refresh; look for an uncaught error from `sales-module.js` / `neogleamz-engine.js`. Reproduce with a jest fixture of those exact rows through `runForensicAccounting` + the totals pass. |
| H3 | **A view filter hides them**: a leftover search term (`sales-module.js:1828`), a sort, or a date/type scope persisted in `localStorage`. | Clear the ORDERZ search box and sort by Sale Date desc; check `sk8lytz_`/`neogleamz_` keys in localStorage. |
| H4 | **Grouping/dedupe drops them**: grouping by `order_id` / carrier-row selection excludes an order whose rows are all `NEEDS ATTENTION` or whose id has a non-numeric shape. | Compare `window.processedSalesDB.filter(r => r.order_id === '#1082')` and `'#E-4291758953'` against the DB. |

## Proposed Approach

1. **Phase 0 (read-only, no code):** run the four checks above with the owner (hard refresh first; it is the cheapest discriminator between H1 and H2-H4). Record which hypothesis holds.
2. **Fix at the root** (CLAUDE.md backend-first rule; no frontend "bandage"):
   - H1: make the Realtime `sales_ledger` path mutate the same `salesDB` that `renderSalesTable` reads (or re-run `loadData(true)` on INSERT), and surface a visible "live sync disconnected" state instead of silently going stale.
   - H2: fix the throwing code path and wrap the per-row engine work so one bad row is flagged (NEEDS ATTENTION badge / Red Flag) instead of aborting the whole render; 4-state UX Error state if the render fails.
   - H3/H4: correct the filter or grouping rule; never hide a row without a visible indicator.
3. **Regression test** with the exact shapes found (Etsy `#E-` id, `NEEDS ATTENTION` price 0, draft order) through `runForensicAccounting` and the `renderSalesTable` totals pass; assert row count and order count equal the DB.
4. **Cross-check totals:** after the fix, ORDERZ order count = `select count(distinct order_id) from sales_ledger` (83 today), and the PROFIT FORENSICZ journal still closes with Residual $0.00.

## Security Considerations

- Read-only diagnosis. No DB writes, no migration, no webhook deploy.
- Any new error/indicator text uses `textContent` or `window.safeHTML(...)` direct call; order ids are DB text, never interpolated raw into HTML.

## Vanilla JS / UI Constraints

- No `var`; no inline handlers; ChartJS instances destroyed before repaint if charts are touched; zero-refresh preserved (Realtime INSERT must repaint ORDERZ, STATZ hub card and an open PROFIT FORENSICZ dialog via `neogleamz:processed-sales`).

## Verification

- REVENUEZ → ORDERZ shows `#E-4291758953`, `#1082`, `#1081`, `#1080` after a fresh load **and** within seconds of a new webhook order without a refresh.
- STATZ hub card and PROFIT FORENSICZ include them; Residual $0.00.
- `npm test` and `npx eslint .` clean; `node scripts/xss-audit.js` 0 violations.

## Files Touched

- assets/js/sales-module.js
- assets/js/system-realtime-sync.js
- assets/js/neogleamz-engine.js
- index.html
- tests/orderz-ledger-visibility.test.js
