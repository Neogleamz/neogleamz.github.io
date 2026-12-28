# PROFIT FORENSICZ Phase 2 - Batch 4 of 5 (B3.2): STATZ pane compact bridge and monthly trends

Branch: `feat/profit-forensicz-phase-2` · Pass 3 (pass 1 = `docs/plans/feat-profit-forensicz-phase-2-1.md`, pass 2 = `docs/plans/feat-profit-forensicz-phase-2-pass2.md`) · Baseline (read-only): `docs/plans/feat-profit-forensicz-phase-2.md` §3.2 (P2-8), §5 B3.2, §6-§9.
Live line numbers below come from the 2026-12-28 touch-point map (after B3.1, commit 6c27e52) and win over the baseline's older numbers. Client-only batch: no Supabase query was needed, so none was run (any later check is read-only).

## What this batch does (plain English)

- On the STATZ pane the **Profit Waterfall** chart card is replaced by a **compact profit bridge**: eight rows (Customer charges, Refunds, Sales tax, Gross revenue, Fees, Postage, COGS, Net profit) plus a "Residual" line. Each row shows the same dollar text as the PROFIT FORENSICZ dialog and is a button: clicking it opens the dialog already sorted by that row.
- The daily "Revenue vs. Profit Trends" line becomes a **monthly bar chart** (Gross revenue ex-tax and Net profit per month, plus an "Undated" bar for orders with no usable date). Clicking a month bar opens the dialog filtered to that month. The old daily line stays only as a fallback if the profit journal cannot be built.
- The STATZ pane repaints by itself when new sales data arrives (no refresh), and now shows real Loading, Error, and Empty states.
- The pane card "Estimated Profit (Net)" is renamed **Net Profit** (this branch's one nearby-debt fix; matches the hub row).
- No profit math changes. Every number is read from the existing profit journal, so the bridge and the monthly bars add up to the dialog to the cent.

## Type

`[Type: ui]` (new pane card, chart swap, four states) and `[Type: numbers]` (kit: locked STATZ / PROFIT FORENSICZ rules - tax out of gross, frozen COGS, per-unit, actual fees). **No engine or journal math is edited**; the new code only reads `journal.summary.cents` and per-order cents and formats them with the existing `fmtCents` / `fmtSigned`. The numbers kit is applied as parity tests: compact bridge = dialog bridge = `#kpiTotalRev` / `#kpiTotalProfit` = hub (All time), and monthly sums = journal totals.

## Owner decisions (defaults take effect on "proceed" / "defaults")

| # | Question | Default |
|---|---|---|
| B3.2-Q1 | Pane layout (P2-8, already accepted in the baseline) | **As accepted:** compact bridge replaces the waterfall card; monthly chart replaces the daily line when journal-backed; daily line is the error fallback only. |
| B3.2-Q2 | What if a launcher asks to open the dialog while it is already open? | **Keep today's rule: return true and ignore the new options.** The dialog is modal, so pane clicks cannot reach it while open; changing it would risk wiping the owner's filters. |
| B3.2-Q3 | Monthly chart style | **Clustered bars** (Gross ex-tax and Net side by side), every month shown (no cap, so the bars always add up to the bridge), card title "Monthly Gross Revenue vs. Net Profit". The "Undated" bar appears only when undated orders have a non-zero amount. |
| B3.2-Q4 | Pane Error state (profit journal missing or throws) | **Show a plain error line plus the three engine totals** (Gross revenue ex-tax, COGS, Net profit) as text, so the owner is never left with a blank card; the trends chart falls back to the daily line; the error text goes to `sysLog`. |
| B3.2-Q5 | Month-bar click | **Opens the dialog on the Net Profit lens, All time, with the search box set to `month:YYYY-MM`.** The launcher accepts only that exact query shape; the Undated bar is not clickable. |
| B3.2-Q6 | Narrow screens (375 px) | **Stack the two chart columns into one column below 900 px** (today the inline 2-column grid would squeeze the bridge to about 140 px). |

## Global Constraints

- **Vanilla JS only**, `const`/`let` only (no `var`), no new package or CDN library (Chart.js 4.5.1 is already pinned with SRI; no dependency gate).
- **Web Bluetooth only:** not relevant.
- **Layout:** Flexbox for the new rows and card (`display:flex`, `min-height:48px`); no `position:absolute` structural hacks, no negative margins. The existing card pattern uses `position:relative` only around canvases (unchanged). The one new override is a `max-width:900px` media rule that sets the existing inline grid to one column with `!important` (same technique as `index.html:1064` / `:1078`). 48 px tap zones: every `.pf-cwrow` is at least 48 px tall.
- **XSS:** see Security. No `innerHTML` with data, no `${}` into HTML, no `safeHTML` ternary; compact rows are built with `createElement` / `textContent` / `setAttribute` only.
- **4-state UX:** see table below.
- **UI mutex (`executeWithButtonAction`): not applicable.** Rows and month bars only open a dialog or paint text; there is no database mutation, so no Save -> Saving... -> Saved! label.
- **Zero-refresh:** one `neogleamz:processed-sales` listener, registered once at module load, repaints the pane by re-invoking `renderAnalyticsDashboard()` (which re-invokes `renderCompactWalk`, `renderExpenseDoughnut`, `renderTrendsChart`, `renderProfitabilityMatrix`). It repaints only while `#paneSalezAnalyticz` is visible, debounced 50 ms, and skips when a direct caller already painted the same rows (see Step 4).
- **Close buttons:** the dialog keeps its explicit **Close**; nothing new is closable. No "X" glyphs.
- **RLS:** none. No query, table, view or policy is touched. Website objects only; no SK8Lytz phone app object; the shared sign-up path is not touched.
- **Charts:** `destroyChartOn` runs before every new `Chart` (trends and doughnut); the waterfall chart variable and function are deleted, no dangling references.

## Security (XSS and public-repo wording)

1. **Compact bridge (PF module):** DOM only; every text is a fixed label from the frozen `WALK_ROWS` table or a number formatted by `fmtCents` / `fmtSigned`. It reads no database string at all (no product, order id, customer), so hostile text cannot reach it. The container is cleared with `textContent = ''`.
2. **Attributes:** each row button carries only `type`, `class`, `data-click` (`click_openProfitForensicz`), `data-pf-lens` (`net`), `data-pf-focus` (key from `WALK_ROWS`), `data-pf-kind` (`total` / `step` / `pass`) and `aria-label` (fixed label plus formatted number). No order id, SKU or database text in any attribute.
3. **Launcher options validated twice:** `click_openProfitForensicz` (kpi-reports) checks `data-pf-focus` against a frozen set with `.has()`; `openProfitForensicz` (PF module) re-checks `focus` against `FOCUS_SET`, `range` against `RANGE_SET` (never `custom`), and `query` through `normalizeQuery` plus a fixed-shape test (`month:` and four digits, dash, two digits). Invalid values fall back to defaults silently. The query is written only as a plain value of the search box and into `state.q` (never into a selector, HTML or `RegExp`); it is applied after the search-box reset so the reset cannot erase it.
4. **Chart text:** labels are static strings, `YYYY-MM` keys produced by the journal's own date parser, the word "Undated", or formatted numbers. The daily fallback no longer uses the raw sale date as a label: it keeps only values that match `YYYY-MM-DD`, otherwise "Unknown". No HTML tooltips or legends. The month-bar click key is re-validated with a regex and skipped for "Undated".
5. **Event listener:** registered once; it ignores `event.detail` entirely and re-renders from `window.processedSalesDB` / the journal.
6. **Tests:** no `<img` / `onerror` in rendered output (hostile fixture strings), invalid focus/range/query fall back, row attributes are allowlisted; the existing PF static self-check (no `innerHTML` assignment, `var`, `showToast`, `safeHTML` in `profit-forensicz-module.js`) covers the new PF code unchanged, and the new pane test adds the same source checks for `analytics-module.js`.
7. **Gate:** `node scripts/xss-audit.js` (0 new) plus a manual read of `git diff` for the touched files (SAFE / GUARDED / UNGUARDED per sink; any UNGUARDED with data = Critical).

## 4-state UX (STATZ pane: compact bridge and monthly chart)

| State | Trigger | Compact bridge | Monthly chart |
|---|---|---|---|
| Loading | `window.processedSalesDB` is not an array yet | "Waiting for the sales ledger..." line, eight rows with `--` amounts, `aria-busy="true"` (rows still open the dialog, which has its own Loading state) | Empty monthly chart (static title), no error |
| Error (with fallback) | journal build throws, `getProfitJournal` or `ProfitForensicz` is missing, or the bridge render throws | Text line "Profit bridge unavailable. Showing engine totals." plus Gross revenue (ex-tax), COGS and Net profit as text from `salesEngineTotals`; `sysLog` carries the technical message | Daily line from engine rows (labels validated), title "Revenue vs. Profit Trends" |
| Empty | processed rows exist but zero orders | One "No orders yet" row, no buttons | Empty monthly chart, no "Undated" bar |
| Success | journal has orders | Eight rows plus Residual line (`✓ Residual $0.00` or `Residual ±$X across N orders`, same text as the dialog) | Gross and Net bars per month, sorted oldest to newest, plus "Undated" when non-zero |

## Review Focus (riskiest first)

1. **Numbers parity to the cent:** compact bridge texts = dialog `.pf-wamt` texts = `#kpiTotalRev` / `#kpiTotalProfit` = hub (All time); monthly Σ gross/net (including the Undated bar) = `journal.summary.cents`, with `__proto__` / `constructor` order ids and missing or garbage dates in the fixture.
2. **Launcher validation and ordering in `openProfitForensicz`:** focus/range/query validated; query set after the search reset; resume path unaffected; no `custom` range; already-open rule unchanged.
3. **Chart lifecycle:** destroy count equals paints minus one for each chart, no throw when `Chart` is undefined, no leftover waterfall references, month `onClick` cannot run on the Undated bar or an invalid key.
4. **Repaint listener:** registered once, visibility-gated, 50 ms debounce, no double paint next to the direct `renderAnalyticsDashboard()` callers (identity check on `processedSalesDB`).
5. **Layout and tap zones:** 1280 px and 375 px: row wrapping, 48 px height, card not clipped, doughnut still visible; light and dark themes (CSS uses the global `--text-*`, `--border-color` variables, not the dialog-scoped `--pf-*`).

## Files Touched

- assets/js/profit-forensicz-module.js
- assets/js/kpi-reports-module.js
- assets/js/analytics-module.js
- index.html
- tests/profit-journal.test.js
- tests/statz-pane.test.js (new; `analytics-module.js` is not loaded by `profit-journal.test.js`, and the Chart stub and pane fixture are cleaner in their own file)
- (separate `chore(ledger)` commit, not part of the code batch) tools/SK8Lytz_App_Master_Reference.md: Mermaid H4 (`:146` area) and STATZ prose `:741`, `:743`, `:745`

Not touched: `system-event-delegator.js` (the `click_openProfitForensicz` case from B3.1 is reused), `sales-module.js`, `system-realtime-sync.js`, `eslint.config.mjs` (no waterfall globals listed), `neogleamz-engine.js`, `tests/ceo-engine.test.js` (its fixture canvas id is inert). `tests/csp-policy.test.js` (script order and count 40) stays green because no script is added.

## Implementation Steps

Order: tests first (red), then code (green). Test-first is good practice here even though none of the touched JS files is a `*-engine.js` file. Implementers do not commit; the dispatcher makes one commit after validation. Edit each file **bottom-up** so the pre-edit line numbers below stay valid.

### Step 0 - Read-only re-checks
- `Grep` `waterfallChart|renderWaterfallChart` over `assets/`, `index.html`, `tests/`, `scripts/`, `eslint.config.mjs`: expected only `analytics-module.js` (`:12 :97 :130-211`), `index.html:2365-2366` and the inert fixture in `tests/ceo-engine.test.js:16`. Anything else: STOP and report.
- Read `sales-module.js` around `:915` and confirm `processedSalesDB` is a freshly built array on every run (the repaint skip in Step 4 relies on it). If it is reused in place, STOP and report; the plan then uses a paint counter instead.
- `Read` `tests/ledger-backfill.test.js:1-58` for the globals the analytics module needs (`catalogCache`, `inventoryDB`, `productsDB`, `salesDB`, `getEngineTrueCogs`, `currentAnalyticsSort`, `isResizing`, `saveSort`, `sysLog`).

### Step 1 - Tests first (expect red)

**1a. `tests/profit-journal.test.js`** - add `describe('B3.2 compact bridge, monthly series and launcher options', ...)` after the B3.1 block (`:1423-1600`); in the same file edit the B3.1 case at `:1503-1512`.
1. **Rows equal the dialog:** open the dialog on the existing fixtures (All time), wait for the build, render `PF.renderCompactWalk(div, PF.getJournal())`; the eight `.pf-cwrow` amounts (`.pf-cwamt`) equal `.pf-wrow[data-pf-focus=<key>] .pf-wamt` for the same keys in `WALK_ROWS` order; the residual line equals `[data-pf-ref="residual"]` (the fixtures include the order with the test-only engine fault so a non-zero residual is covered). The Net row also equals `fmtCents(journal.summary.cents.net)` and the hub Net value.
2. **Attributes allowlist:** each row's attribute names are a subset of `type class data-click data-pf-lens data-pf-focus data-pf-kind aria-label`; `data-click === 'click_openProfitForensicz'`, `data-pf-lens === 'net'`, focus keys equal `charges refunds tax gross fees postage cogs net`, kinds in `total step pass`; each row has a sign glyph (`aria-hidden`) and amount text containing `$`; no `style` attribute.
3. **Hostile strings:** a fixture with product name, order id and sale date set to `<img src=x onerror=window.__pwn=1>`: `div.querySelector('img')` is null, `div.innerHTML` has no `onerror`, `window.__pwn` is undefined.
4. **States:** `renderCompactWalk(div, null)` gives the Loading text, eight `--` rows and `aria-busy="true"`; an empty journal gives "No orders yet" and zero buttons; calling twice never accumulates rows.
5. **`monthlySeries`:** months sorted ascending by key; Σ months + undated gross/net equals `journal.summary.cents.gross/net` exactly (integer cents) for a fixture with missing and garbage dates and order ids `__proto__` / `constructor`; empty and `null` input return `{months:[], undated:{gross:0, net:0}}` without throwing.
6. **Launcher options:** (a) `focus:'gross'` -> that walk row is `aria-pressed="true"` and the ledger sort is the gross column in `defaultDir`; `focus` of `'bogus'`, `'__proto__'`, `'constructor'`, `'CHARGES'`, `5`, `{}` -> no focus. (b) `range:'d30'` -> that chip pressed; `'custom'`, `'bogus'` -> All time. (c) `query:'month:2026-02'` -> `#pfSearch` value and the ledger scope show only February orders; `'<img src=x onerror=1>'`, `'month:2026-02 extra'`, `'order:#FX-1'`, and a 200-character string -> search box stays empty. (d) A `resume` open ignores all three options. (e) With the dialog already open, a second call returns `true` and leaves the state unchanged.
7. **Edit the B3.1 case `:1503-1512`:** rename to "a valid data-pf-focus is passed, an invalid one is omitted, ACTUAL NET stays exact": `data-pf-focus="charges"` -> `openSpy` called with `{ lens: 'roc', trigger: btn, focus: 'charges' }`; `'bogus'`, `''`, `'__proto__'`, `'constructor'`, `'CHARGES'` -> no `focus` key; the ACTUAL NET button (no `data-pf-focus`) -> exactly `{ lens: 'net', trigger }`; stray `data-pf-range` / `data-pf-query` attributes are never passed.

**1b. `tests/statz-pane.test.js` (new, `@jest-environment jsdom`)**
- Harness: DOM fixture with `#paneSalezAnalyticz` (`style.display='flex'`), `#statzCompactWalk`, `#trendsChartTitle`, `canvas#trendsChart`, `canvas#expenseDoughnut`, `#kpiTotalRev`, `#kpiTotalProfit`, `#kpiRawInv`, `#kpiBuiltInv`, `#analyticsTableWrap`. Load the real engine, the real `sales-module.js` (same `window.eval` trick as `profit-journal.test.js:44`) so `window.salesEngineTotals` and `window.processedSalesDB` are real, `require` the real PF module, then `window.eval(read('assets/js/analytics-module.js') + '\n;window.__paintPane = renderAnalyticsDashboard;')` (pattern of `tests/ledger-backfill.test.js:93`). `window.Chart` is a stub class recording every config, counting `destroy()`, with `Chart.getChart(canvas)` returning the live instance. Jest fake timers drive the debounce. Rows come from small local fixtures: three months, one undated order, one `__proto__` order id, one hostile product name.
- Cases: (1) `#kpiTotalRev` / `#kpiTotalProfit` equal the compact gross and net rows (string-equal for positive fixtures, numeric-equal otherwise) and equal `fmtCents(summary.cents.*)`. (2) Σ of the monthly chart datasets (rounded to cents, including the Undated category) equals `summary.cents.gross` / `net`; the chart is `bar` with two datasets and labels matching `/^\d{4}-\d{2}$|^Undated$/` only. (3) Destroy count equals paints minus one for trends and for the doughnut after N paints; with `window.Chart` deleted the paint does not throw and the bridge still renders. (4) Loading, Empty and Error states (journal throws, `renderCompactWalk` throws, `window.ProfitForensicz` deleted): texts per the 4-state table, three engine totals as text, trends config `type: 'line'`, `sysLog` called, no `<img` or `onerror` anywhere in the pane. (5) Daily fallback labels all match `/^\d{4}-\d{2}-\d{2}$|^Unknown$/` even with a hostile sale date. (6) Listener: exactly one `neogleamz:processed-sales` registration per module load; hidden pane -> no repaint after 100 ms; visible pane -> five events inside 50 ms give one repaint; a direct `__paintPane()` followed by the event gives no second repaint. (7) Month click: the captured `options.onClick` with a month index calls the opener with exactly `{ lens: 'net', range: 'all', query: 'month:2026-02' }`; the Undated index, a stubbed bad key (`'x'`), and a missing opener (-> `window.pfUnavailableToast` called, no throw) never open or throw. (8) Static: `index.html` has `id="statzCompactWalk"` once with `role="region"` and `aria-label="Profit bridge"`, and none of `waterfallChart`, `Profit Waterfall`, `Estimated Profit (Net)`; `analytics-module.js` source has no `renderWaterfallChart`, `waterfallChart`, `.innerHTML =` of data, or `var `.

Verify (red first): `npx jest tests/profit-journal.test.js -t "B3.2"` and `npx jest tests/statz-pane.test.js` fail for every case above before Steps 2-5; green after.

### Step 2 - `assets/js/profit-forensicz-module.js` (bottom-up)
1. **Exports `:2989-3023`:** add `renderCompactWalk` and `monthlySeries` to `window.ProfitForensicz`. (`fmtCents` is already exported.)
2. **`openProfitForensicz` `:2330-2377`:** update the doc comment (`:2325-2329`) to list `focus`, `range`, `query`. After `resetRangePanel();` (`:2354`) add `if (!resuming) applyLaunchScope(o);`. Keep `:2334` (`if (dlg.open) return true;`) exactly as is (Q2).
3. **New `applyLaunchScope(o)`** (place just above `openProfitForensicz`, `:2325`): `if (FOCUS_SET.has(o.focus)) { state.focus = o.focus; state.sort = { key: FOCUS_COL[o.focus], dir: defaultDir(FOCUS_COL[o.focus]) }; }` (same sort rule as `click_pfFocus` `:2420`); `if (RANGE_SET.has(o.range) && o.range !== 'custom') state.range = o.range;` (`from` / `to` stay 0); `if (typeof o.query === 'string') { const q = normalizeQuery(o.query); if (LAUNCH_QUERY_RE.test(q)) { window.clearTimeout(searchTimer); state.q = q; refs.search.value = q; } }`. Add the fixed-shape regex literal `LAUNCH_QUERY_RE = /^month:\d{4}-\d{2}$/` next to `FOCUS_COL` (`:232`). Do not call `savePrefs`. No `new RegExp`, no `innerHTML`.
4. **`monthlySeries(journal)`** (insert after `renderWalk`, before `renderFlags` `:1602`): returns `{ months: [{ key, gross, net }], undated: { gross, net } }` in integer cents. Loop `journal.orders` (guard: non-object or missing `orders` gives the empty result); key = `order.month` (`''` means undated, already produced by `parseDateParts` `:303-309`); accumulate in a `Map`; sort keys with `cmpPlain`; build plain objects. Pure; no DOM.
5. **`renderCompactWalk(container, journal)`** (insert right after `monthlySeries`): no-op if `container` is missing. `container.textContent = ''` and set `aria-busy`. Loading when `journal` is null or not an object: a `p.pf-cstatus[role=status]` "Waiting for the sales ledger..." plus eight `--` rows. Empty when `journal.orders.length === 0`: one `p.pf-cempty` "No orders yet". Success: iterate `WALK_ROWS` (`:237-246`) with the values map used in `renderWalk` (`:1554`; `tax` reads `taxPassthrough`); each row is `el('button', 'pf-cwrow')` with the attributes listed in Security point 2, children `span.pf-cwsign` (`=` for totals, `−` for steps and pass, `aria-hidden`), `span.pf-cwlabel` (row `name`), `span.pf-cwamt` (`fmtCents` for `total`, `fmtSigned` otherwise, identical to `:1577`), and `aria-label` = `name + ': ' + text + '. Open PROFIT FORENSICZ sorted by this amount.'`. Then the residual line `p.pf-cresidual[role=status]` with the exact `:1598` wording from `journal.summary` (`orderCount - closesCount` orders) and `data-pf-tone` `ok` / `warn`. Use only the module's `el()` helper (`:1382`).

Verify: `npx jest tests/profit-journal.test.js -t "B3.2|Static security self-check"`; `npx eslint assets/js/profit-forensicz-module.js`.

### Step 3 - `assets/js/kpi-reports-module.js` (`:6-51`)
1. After `PF_LENS_SET` (`:19`) add `const PF_FOCUS_SET = Object.freeze(new Set(['charges', 'refunds', 'tax', 'gross', 'fees', 'postage', 'cogs', 'net', 'units']));` (comment: mirrors the PF module's focus keys).
2. In `window.click_openProfitForensicz` (`:41-51`): read `data-pf-focus`; build `const args = { lens, trigger: el }; if (PF_FOCUS_SET.has(rawFocus)) args.focus = rawFocus;` and call the opener with `args`. The ACTUAL NET button has no `data-pf-focus`, so its call stays exactly `{ lens: 'net', trigger }`. Do not read range or query here.
3. Add `window.pfUnavailableToast = pfUnavailableToast;` after its definition (`:21-23`) so the analytics month click can show the same plain message. Leave `openKPIReport` (`:53-72`) unchanged.

Verify: `npx jest tests/profit-journal.test.js -t "B3.1|B3.2"`; `npx eslint assets/js/kpi-reports-module.js`.

### Step 4 - `assets/js/analytics-module.js` (bottom-up)
1. **`renderTrendsChart` `:255-308`:** new signature `renderTrendsChart(trendData, series)`. When `series` is non-null: set `#trendsChartTitle` text to "Monthly Gross Revenue vs. Net Profit"; labels = month keys plus `'Undated'` only when `undated.gross` or `undated.net` is non-zero; two `bar` datasets (Gross revenue (ex-tax) `#6366f1`, Net profit `#10b981`) with values `cents / 100`; the tooltip label callback uses the static dataset name plus `PF.fmtCents(Math.round(v * 100))` (a local fallback formatter if the PF module is missing); the y axis keeps the existing `'$' + toLocaleString` ticks; `options.onClick(evt, els)` maps `els[0].index` through a local `monthKeys` array, skips indexes at or past `monthKeys.length` (Undated), re-validates `/^\d{4}-(0[1-9]|1[0-2])$/`, then calls `window.openProfitForensicz({ lens: 'net', range: 'all', query: 'month:' + key })` inside try/catch; if the opener is missing, returns `false` or throws, call `window.pfUnavailableToast` when it exists and `sysLog` the message. When `series` is null (Error): the existing line chart, title restored to "Revenue vs. Profit Trends". `destroyChartOn(ctx, trendsChart)` stays first, before every `new Chart`.
2. **Delete `renderWaterfallChart` `:123-211`** (with its doc comment) and `let waterfallChart` (`:12`). Keep the `TrueNetWaterfallToken` typedef (`:1-10`): `renderExpenseDoughnut` still cites it.
3. **`renderAnalyticsDashboard` `:23-109`:** replace `:46-78` with: `hasRows = Array.isArray(window.processedSalesDB)`; get the journal through `getProfitJournal` in try/catch (`journalError = true` on a throw or when that function or `window.ProfitForensicz` is missing; keep the `sysLog` at `:52`); derive the state (Loading / Error / Empty / Success) per the table; `series` is `null` in Error, `PF.monthlySeries(journal)` in Success, and `{ months: [], undated: { gross: 0, net: 0 } }` in Loading and Empty. The daily `trendData` builder keeps only the engine-row branch (`:65-78`), runs only when `series === null`, and coerces the label: `/^\d{4}-\d{2}-\d{2}$/.test(s.sale_date) ? s.sale_date : 'Unknown'`. Delete the journal daily branch (`:58-64`) and `journalBacked`. Replace `:96-97` with a try/catch call of `window.ProfitForensicz.renderCompactWalk(document.getElementById('statzCompactWalk'), journal)` (journal is `null` while Loading); on a throw or a missing module paint the Error state through a small DOM-only helper `paintWalkError(container, totals)` (`textContent` only: a static line plus the three engine totals) and `sysLog(e.message, true)`. Keep the doughnut call (`:100`, pass `journal` in Success) and the matrix call (`:106`). Set `statzPaintedRows = window.processedSalesDB` at the top of the `try`. KPI tile code (`:80-94`) is unchanged.
4. **Listener (near the top, after the `let` declarations `:12-14`):** `let statzPaintedRows = null; let statzRepaintTimer = 0;` a helper `statzPaneVisible()` (`#paneSalezAnalyticz` exists and `.style.display === 'flex'`), and a single `window.addEventListener('neogleamz:processed-sales', ...)` that returns when the pane is hidden, else calls `window.clearTimeout(statzRepaintTimer)` and sets `statzRepaintTimer = window.setTimeout(function () { statzRepaintTimer = 0; if (statzPaneVisible() && statzPaintedRows !== window.processedSalesDB) renderAnalyticsDashboard(); }, 50)`. It never reads `event.detail`.

Verify: `npx jest tests/statz-pane.test.js tests/ledger-backfill.test.js tests/fee-source-contract.test.js tests/ceo-engine.test.js`; `npx eslint assets/js/analytics-module.js`.

### Step 5 - `index.html` (bottom-up)
1. **PF style block, just before `</style>` at `:3988`** (after `:3987`): add global rules (outside the dialog scope; they use `--text-heading`, `--text-muted`, `--border-color`, `--bg-container`): `#statzCompactWalk { display:flex; flex-direction:column; gap:4px; }`; `.pf-cwrow { display:flex; align-items:center; gap:10px; min-height:48px; width:100%; padding:4px 10px; border:1px solid var(--border-color); border-radius:8px; background:none; color:var(--text-heading); text-align:left; cursor:pointer; font:inherit; }`; hover and `:focus-visible` (2 px outline); `.pf-cwsign { flex:0 0 20px; text-align:center; color:var(--text-muted); }`; `.pf-cwlabel { flex:1 1 auto; min-width:0; overflow-wrap:anywhere; font-size:12px; }`; `.pf-cwrow[data-pf-kind="total"] .pf-cwlabel { font-weight:700; }`; `.pf-cwamt { flex:0 0 auto; white-space:nowrap; font-weight:700; font-variant-numeric:tabular-nums; }`; `.pf-cstatus, .pf-cempty, .pf-cresidual` (padding, 12 px text, residual `data-pf-tone="warn"` tint); `@media (max-width: 900px) { .analytics-charts { grid-template-columns: 1fr !important; } }`.
2. **Waterfall card `:2364-2367`:** replace with the same card style (keep `flex:1; display:flex; flex-direction:column;` and add `justify-content:flex-start`) containing `<h4 ...>Profit Bridge</h4>` and `<div id="statzCompactWalk" role="region" aria-label="Profit bridge" style="display:flex; flex-direction:column; flex:1; min-width:0;"></div>`. Keep the doughnut card `:2368-2371` as is.
3. **Trends card `:2359-2362`:** add `id="trendsChartTitle"` to the `<h4>` and `role="img" aria-label="Monthly gross revenue and net profit. Click a month bar to open PROFIT FORENSICZ for that month."` to the `<canvas>` (static text).
4. **`:2345`:** "Estimated Profit (Net)" -> "Net Profit".
5. An `index.html` commit triggers the automatic version-stamp bump; do not edit stamps by hand. Do not touch the PF dialog markup.

Verify: `npx jest tests/csp-policy.test.js tests/profit-journal.test.js tests/statz-pane.test.js`; `Grep` `waterfallChart|Profit Waterfall|Estimated Profit` in `index.html` returns nothing.

### Step 6 - Gate (after steps 1-5)
- `npm test` (baseline plus the new cases, all green); `npx eslint .` (0 errors, 0 warnings in the touched files).
- `node scripts/xss-audit.js` -> no new findings, plus manual diff sink review (Security point 7); `node scripts/nomenclature-audit.js --warn` -> 0 new findings (the dynamic rows emit the already-cased `click_openProfitForensicz`).
- Repo re-grep: `renderWaterfallChart|waterfallChart` appears only in the inert `tests/ceo-engine.test.js` fixture.

### Step 7 - Master Reference (separate `chore(ledger)` commit by the dispatcher, after the code commit)
Run the ledger hydration gate first (`git fetch origin main` + `git merge origin/main`, re-read), then edit `tools/SK8Lytz_App_Master_Reference.md`: the Mermaid and prose below, in the same commit.

### Manual / browser checks (Claude runs the read-only ones in Playwright; the owner logs in)
- **[READ-ONLY]** REVENUEZ -> STATZ pane at 1280 px and 375 px, light and dark: compact bridge card (eight rows plus Residual line), monthly chart, doughnut, "Net Profit" card label; no clipped text, rows at least 48 px tall.
- **[READ-ONLY]** Click each bridge row: PROFIT FORENSICZ opens on Net Profit, All time, ledger sorted by that row (the walk row is pressed); **Close** returns focus to that row button. Click a month bar: the dialog opens with the search box showing `month:YYYY-MM` and only that month's orders.
- **[READ-ONLY]** Numbers: bridge Gross and Net texts equal `#kpiTotalRev` / `#kpiTotalProfit` and the dialog's All-time values; hover the monthly bars and compare the sum to the bridge.
- **[READ-ONLY, optional]** Error state: in the console set `window.getProfitJournal = () => { throw new Error('x') }`, switch away from STATZ and back (the pane error line, three engine totals and the daily line appear); reload to restore. Database verification: none (no writes).

## Deploys & Owner Approvals

No database changes, deploys or data writes. (Client-only: no SQL file, no edge function, no production data write. Ships with the normal `/ship-it` merge of this branch after B3.3.)

## UI Topology

Removed: the "Profit Waterfall Analysis" card and `canvas#waterfallChart`. Added: the "Profit Bridge" card with `#statzCompactWalk` and its eight `.pf-cwrow` buttons. Changed: the trends card (monthly bars, month-bar click). Blueprint edit (Master Reference Mermaid subgraph H4, after `:146`), applied in this batch's `chore(ledger)` commit:

```mermaid
RV_Analyticz --> StatzCompactBridge["Compact profit bridge + monthly chart (STATZ pane)<br>DOM: statzCompactWalk, trendsChart<br>Rows: 8 buttons class pf-cwrow (click_openProfitForensicz)<br>Month bar click opens the dialog on that month"]
StatzCompactBridge --> ProfitForensiczModal
```

Prose edits in the same commit: `:743` (pane card label "Net Profit", add the compact bridge card), `:745` (replace the waterfall sentence: the compact bridge, the monthly chart with its Undated bar and the daily fallback; the new launcher options `focus` / `range` / `query`), `:741` (the `.chart-container` claim: chart cards use `destroyChartOn` before every repaint). Verify the diagram still parses; `Grep` the Reference for `waterfall` must return only the SIMULATORZ `chart_cfo_waterfall` line.

## Database Changes

None. No tables, columns, RLS or grants; no Master Reference `## Database Schemas` change. Rollback SQL: not applicable. Rollback = `git revert` of the B3.2 code commit (the pane returns to the Phase 1 journal-backed waterfall and daily trend line) and of the separate ledger commit for the Mermaid and prose edits. B3.3 (function deletion) does not depend on B3.2.

## Out-of-scope findings

All website scope unless stated. Final tags (2026-12-28):
- The pane showed no visible error text when the journal or a chart failed (errors only went to the log) → ✅ Fixed in this batch (Error state)
- The STATZ pane two-column chart grid squeezed its cards on phones → ✅ Fixed in this batch (stack below 900 px)
- One database advisor note about an extension reference table that is not a website object; not touched → 🚫 No task: below threshold (outside the website scope)
- Month bars are mouse-only; the eight bridge rows are the keyboard route to the same dialog → 🚫 No task: below threshold
- Minor doc hygiene, test fixture naming, stale baseline line numbers, one older hardening note and the tile number style → 🚫 No task: below threshold

## Follow-ups

- Nomenclature audit flagged the new compact-bridge code names as a legacy term; owner chose to rename them to "walk" names (the screen still says Profit Bridge) → ✅ Fixed in this batch
- Walkthrough found the chart grid kept its width after the window crossed the 900 px stacking width (grid children had no minimum-width reset) → ✅ Fixed in this batch
- A chart drawn while its pane is hidden keeps the default canvas size until the pane is opened again (older behaviour shared by all pane charts; opening the pane repaints) → 🚫 No task: below threshold
- After a month-bar click, Close returns focus to the page rather than the bar (a canvas bar has no element to return to) → 🚫 No task: below threshold
- If the bridge repaints while the dialog is open, Close cannot return focus to the rebuilt row → 🚫 No task: below threshold
- The launcher's month pattern also accepts out-of-range month numbers; the chart's own check and the dialog parser reject them → 🚫 No task: below threshold
- Grouping of orders whose id is a reserved object name in the ORDERZ table builder (store order ids cannot take that form) → 🚫 No task: below threshold
- Nomenclature advisory "unused CSS" notes for the new bridge row classes (set through a helper the scanner cannot see) → 🚫 No task: false positive
- Owner testing: the monthly chart stretched to the height of the bridge plus doughnut column (about 900 px at 1440p); owner chose a three-card row (chart | Profit Bridge | doughnut) with a capped chart height, chart above the other two below 1280 px, one column below 700 px → ✅ Fixed in this batch (layout follow-up commit)
- The 6 temporary ghost-id warnings accepted in B3.1 remain until B3.3 → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3 follow-up token)

## Validation evidence

- Tests first: red 32 failed / 24 passed (56 cases) → green 56 passed. Full suite 66/66 suites, 3358/3358 tests. ESLint 0 errors, 0 warnings.
- XSS audit: 2 advisory findings before and after (outside this batch), 0 new; manual sink review: all new writes are text-only, chart labels are static strings, validated month keys or numbers.
- Nomenclature audit: 1 new finding in a changed file (the real STATZ pane element id, accepted), plus the 6 accepted temporary ones and 3 older ones elsewhere.
- Browser walkthrough (local, owner logged in): 8 bridge rows at 48 px equal the dialog Penny Bridge to the cent; residual $0.00; monthly bars sum to the bridge gross and net exactly; month 2026-12 click opened the dialog with the month filter and matching gross and net; row click opened the dialog on that focus and Close returned focus to the row; 390 px stacks to one column with no sideways scroll; resizing across 900 px and back restores the two-column layout.
