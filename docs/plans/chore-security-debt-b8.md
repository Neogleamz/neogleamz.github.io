# Plan: chore/security-debt-b8 - DB-value HTML escaping, print-window head loss, FORBIDDEN_TERNARY, window.open hardening

Priority: P1 (Technical Debt cluster, MEDIUM security). Branch: `chore/security-debt-b8`. Planner: implementation-planner. Date: 2026-12-23.
Status: PLAN ONLY. Halt for owner approval before any code is written (CLAUDE.md planning mandate).

Caveat on verification: the planner had Read/Grep only (no shell). Every file:line below was verified by reading live code at HEAD `097fea9`. `node scripts/xss-audit.js` was NOT executed by the planner. The implementer must run it as the batch-0 baseline (expected 0 violations in `index.html` and `assets/js`, but unconfirmed this session).

---------------------------------------------------------------------------------------------------

## 1. Objective

1. Stop database-/CSV-sourced strings from reaching HTML strings or HTML attributes unescaped. `window.safeHTML` (DOMPurify) sanitizes but does NOT escape. It does not stop attribute breakout. DOMPurify is configured in `assets/js/neogleamz-engine.js:56` with `data-click`, `data-change`, `data-blur`, `data-sku`, `data-order`, `data-oid`, `data-parent-oid` and others allowed. A value such as `x" data-click="<admin token>` therefore survives sanitization and is dispatched by `system-event-delegator.js`. This is the real escalation path, not `<script>`.
2. Fix print windows that run a whole `<html>` document through `DOMPurify.sanitize` (this silently drops `<head>`, so the print output loses its CSS and title). Fix with a static head plus a sanitized body, and add a null check on `window.open`.
3. Remove FORBIDDEN_TERNARY `window.safeHTML ? ... : x` sites that the scanner cannot see because they span multiple lines.
4. Harden the `window.open(url)` call sites (scheme allowlist, `noopener`).
5. Keep `node scripts/xss-audit.js` at 0 violations. Add a manual review checklist for the sink classes the scanner cannot see.

Escape helper: YES, a single helper is warranted (see Decision D1). Add `window.escHTML(v)` to `assets/js/neogleamz-engine.js` next to `window.safeHTML`. The engine loads first among the modules (`index.html:6612`, before sales, kpi, analytics and socialz at 6613-6627), so it is always defined for every consumer. There is currently no general-purpose escaper (only `escapeHtmlForRegex` in `system-tools-module.js:38`, which is regex-specific).

---------------------------------------------------------------------------------------------------

## 2. Evidence (verified at HEAD; corrected line numbers)

The task's line numbers in `sales-module.js` are stale. They shifted after the group-1 and group-2 PROFIT FORENSICZ commits (`2ad1d90`, `d0131a2`).

### (a) DB values in HTML strings and attributes

`assets/js/sales-module.js` (sole sink for most is `window.safeHTML(h)`, which does not escape):

| Task said | Live line(s) | Finding |
|---|---|---|
| ~895, 903 | 923-946 (`a.forEach` row template, sink at 950) | Raw `${x.sale_date}` 924, `${x.order_id}` 925, `${x["Source"]}` 926, `${x.storefront_sku}` 927, recipe cell 928, `${x.carrier_name}` 938. Attribute values: `data-order="${x.order_id}"` 928/929, `data-sku="${safeSku}"` 928/929, `data-id="${x.id}"` 928/929. |
| ~914 | 939 | Tracking number in `href="https://www.google.com/search?q=${x.tracking_number}"` and in the link text. Needs `encodeURIComponent` in the URL and escape in the text. |
| (not listed) | 920 | `safeSku = String(x.storefront_sku).replace(/'/g, "\\'")` is a bogus escape. It is used inside DOUBLE-quoted attributes, so it neither prevents `"` breakout nor round-trips an apostrophe. It also corrupts SKUs that contain `'` (the backslash is stored). Replace with `escHTML`. |
| (not listed, new) | 231-233 and 305-308 | Unmapped-SKU buttons: `data-sku="${u.replace(/'/g,"\\'")}"` and text `${u}`. `u` comes from the uploaded Shopify CSV (attacker-influenceable), so this is a double-quote breakout. Same bogus escape as above. |
| (not listed, new) | 1180 | Simulator `<option value="${id}">Order #${id}</option>` (raw order id in an attribute and in text). |
| (not listed, new) | 1260, 1262, 1265, 1336 | Simulator row card: `${row.internal_recipe_name}`, `${row.lineitem_fulfillment_status ...}`, `${src}` and `${row.order_id}` raw in text. 1266 `data-idx="${i}"` is a numeric loop index (safe). |
| (not listed, new) | 1458 `log()`, call sites 1495, 1498, 1585 (plus any `log(` containing `${` of a DB string up to 1646) | Console log lines interpolate `r.internal_recipe_name`, `row.transaction_type` and the fulfillment status raw. Sink at 1646 is `innerHTML += window.safeHTML(htmlLogs)`. |
| ~1711 | 1746 and 1751 | Global Reconciliation Audit: `Order #${f.oid}` text, and `data-oid="${f.oid}"` double-quoted attribute, which the delegator reads for `click_renderSimulatorOrder` (`system-event-delegator.js:41-42`). |
| ~1849, ~1851 | 1849, 1851 | CONFIRMED exact. `data-oid='${g.order_id}'` (single-quoted attribute) and `<td>${g.order_id}</td>`. 1852 `${g.date}` is also raw. |
| ~1809 | NOT a sink | 1809 is `g.subtot += parseFloat(r.subtotal || 0)` (numeric aggregation). The intended target is almost certainly 1889 (child row `data-parent-oid='${g.order_id}'`) and 1891 (`title='${l.storefront_sku}'` plus text `${l.storefront_sku}`). Both are single-quoted attributes with raw values. |
| ~1908 | 1947 | `container.querySelectorAll(`.net-child-row[data-parent-oid="${oid}"]`)` is built from the order id read back out of the DOM. An id containing `"` or `]` breaks or throws the selector. At 1908 there is only `html += childHtml;` (not a sink). |
| (not listed, new) | 1999, 2026, 2041 | Force-sync status: `statusDiv.innerHTML = window.safeHTML(`...#${orderIdStr}...`)` (user-typed input) and `❌ Error: ${err.message}` (err.message can carry the edge function / Shopify error text, which is externally influenced). The element only needs text, so use `textContent`. |

`assets/js/kpi-reports-module.js` (single sink `contentEl.innerHTML = window.safeHTML(html)` at 77; the sink is guarded but the strings are unescaped. Content is injected into table cells and `<strong>` only, with no attribute positions, so this is HTML-injection and content-spoofing risk, lower than sales):
- Task's ~413 maps to `generateReport_statRevenuezBuilt`, row template at 425 (`${r.name}`, a recipe name).
- Task's ~436 maps to `generateReport_statRevenuezGross`, row template at 446 (`${r.date}`, `${r.order}`, `${r.sku}`). The Net report is at 469 (adds `${r.recipe}`).
- All builders with raw `${}` of DB/CSV strings: 209 (`Order No`, `Order Date`, `Item Name`, `Quantity`), 242, 255, 268 (`p.pno`, `p.orderNo`, `p.date`), 282 (`c.neoName || c.itemName`), 328, 339, 348, 356 (recipe names; 339 also `label_emoji`), 366, 377 (`r.key`, `neoName`, `neoProd`, `itemName`, `spec`), 402 (`r.key`, `r.name`), 425, 446, 469, 494, 521, 572, 594 (`item.name`).
- 72 `${title}` (taken from `el.querySelector('span').innerText`, a static label, low risk) and 75 `${e.message}`.
- NOTE: the five STATZ profit KPIs (`statRevenuezGross/Net/ROI/Yield/Cogs`) are routed to PROFIT FORENSICZ (lines 7-29). Gross/Net builders are only the fallback path now. Dead code: `generateReport_statEditzLabels` (332) is not in the `switch`.

`assets/js/analytics-module.js`: the task's ~362 is actually line 366: `📦 ${x.n}` (recipe name, in a `<td>`). Single sink `wrap.innerHTML = window.safeHTML(h + ...)` at 369. Note that 344 is a static literal.

### (b) Print windows through `DOMPurify.sanitize` of a full `<html>` doc
- `inventory-module.js:1059`: CONFIRMED. The head is built at 889 (`<html><head><title>...<style>`), then `html += '</body></html>'; window.open(...); DOMPurify.sanitize(html)`. No null check. Raw `${d.n}` 1030, `${x.nn}` `${x.n}` `${displaySpec}` 1055, `${displayName}` 1012 and 1018 (inside `buildTree`; `displayName` is also an implicit global, which is out of scope: log it, do not fix).
- `production-module.js:2422`: CONFIRMED. `printPickList` builds the head at 2360 (`<title>Pick List - ${currentWO.wo_id}` plus `<style>`), the body at 2361-2421 (`${currentWO.wo_id}`, `${currentWO.product_name}`, `${name}`, `${sp}`, `${emojiPrefix}`, `${sub}`). No null check.
- Same-class additional sites found (not in the task list, same bug):
  - `production-module.js:1052-1062` `printBatchOrderReport`: head built at 1056, `DOMPurify.sanitize(html)` at 1057, no null check (1054), `printWindow.focus()` on a possibly-null window.
  - `production-module.js:2617-2625` SOP print: `win = window.open(...)` 2619, sanitized whole doc 2620, no null check. Its head is built earlier in the same function. Raw `${s.text}` at 2566 and 2599, `${parsedHTML}`.
  - `packerz-module.js:962-1028` SOP print: head at 962-978, `win = window.open` 1024, sanitized whole doc 1025, no null check. Raw `${pName}` at 980 (and in `<title>`).
- ALREADY FIXED (no work): `kpi-reports-module.js:153-197` (`printKPIReport` uses a static head, body-only sanitize, null check) and `profit-forensicz-module.js:1677-1691`. Use these as the reference pattern. The architecture doc `3.2` item 5 (`docs/architecture/statz-profit-forensicz.md:206`) still lists the kpi print as a live bug; that line is stale.

### (c) `socialz-module.js` FORBIDDEN_TERNARY
CONFIRMED, and larger than reported. `socialz-module.js:92` is a true `window.safeHTML ? window.safeHTML(...) : <raw>` ternary assigned to `t.innerHTML` (starts line 91), with `msg` interpolated raw (`showToast(msg)`, called with `err.message` strings across the app). The scanner's `FORBIDDEN_TERNARY` rule needs `.innerHTML` and the ternary on the SAME line (`xss-audit.js:98-100`), so every multi-line ternary here is invisible to it. Four more exist: 203, 209 (static SVG, harmless data but still a banned pattern), 280, 288 (`<option value="${reg}">${reg}</option>` raw region/type values; the else-branch is raw). A multi-line grep over the repo finds no other ternary in `assets/js` or `index.html`. Others exist in `qa-dashboard.html:120,125` and `tests/ui-button-states.test.js` (outside the scanner scope; see D4).
- `socialz-module.js:269-274` (style filter list): `data-style="${st}"` attribute breakout plus `${st}` text, with `st` taken from `socialz_audience.style` (user-imported data). Wrapped in a direct `window.safeHTML(...)` but unescaped.
- Not in scope here (D4): the grid/table card renderers at 411-470 and 542 interpolate dozens of raw `socialz_audience` fields, including attribute positions (`data-src`, `data-ig`, `data-tt`). These are logged as follow-up work.
- Note: a duplicate `window.showToast` exists in `index.html:4785` (uses `innerText`, safe). `socialz-module.js:87` overrides it as the last-loaded definition (`index.html:6627`) and is the unsafe one.

### (d) `window.open` call sites
| Site | Verdict |
|---|---|
| `kpi-reports-module.js:186` | Null-checked. OK. |
| `profit-forensicz-module.js:1682` | Null-checked. OK. |
| `inventory-module.js:1059`, `production-module.js:1054`, `2422`, `2619`, `packerz-module.js:1024` | NO null check. Fix (Batch 4). |
| `system-event-delegator.js:1275` (`click_openPdf`) | `window.open(el.getAttribute('data-url'), '_blank')`: no scheme validation, no `noopener`. `data-url` is produced by `parseProductionTelemetryLine` (`production-module.js:2638-2660`), where it is built as `data-url="${safe}"` with a bogus `'`-escape (double-quoted attribute: a `"` in the URL breaks out). The `[PDF:https?://...]` regex limits the scheme, but the DOM-resident value is trusted without re-check. |
| `packerz-module.js:2311` (`openWindowBlank`), `3132` (`img click`) | Same: no scheme check, no `noopener`. |
| `system-tools-module.js:2309` | Static `https://regex101.com/` literal. Leave. |
- IMPORTANT: when `window.open` is called with the `noopener` feature, it ALWAYS returns `null`. Do not null-check those calls. For URL opens, validate the scheme and pass `'noopener,noreferrer'`. For document-write print windows (which need the window handle) null-check and do NOT use `noopener`.

### Side findings (record, do not fix in this branch)
- `system-event-delegator.js:812-813` `click_openAliasModal` calls `openAliasModal('')` and ignores the `data-sku` the buttons carry, so the "Map SKU" button never pre-fills the SKU. This is a separate functional bug: log it as a `fix/*` ledger item. Do not alter it here.
- `inventory-module.js:1011,1017` assign an undeclared `displayName` (implicit global).
- `analytics-module.js` / `sales-module.js` render catch blocks only call `sysLog`, with no on-screen Error state (4-state UX debt, unchanged by this task).

---------------------------------------------------------------------------------------------------

## 3. Scope

IN
- New engine helpers: `window.escHTML`, `window.neoOpenPrintWindow`, `window.neoSafeOpenUrl` (D1).
- All sinks enumerated in section 2 (a), (b), (c), (d).
- `socialz-module.js` ternaries at 92, 203, 209, 280, 288 plus `showToast` DOM rebuild, and the filter dropdown sinks at 269-290.
- Jest tests for the helpers and the rewritten render paths (headless jsdom, following `tests/profit-journal.test.js`, which already `window.eval`s the real `sales-module.js`).

OUT (log as new ledger items, owner to prioritise)
- `socialz-module.js` card/table renderers (411-470, 542) and avatar attributes (D4).
- `qa-dashboard.html:120,125` ternaries (root dev page, outside scanner scope) (D4).
- Full SOP viewer / rich-text rendering (`parseProductionTelemetryLine` free text, `globalRichTextHTML`) (D3).
- Any other module not named above (`labelz`, `ceo`, `bom`, `task-engine`, ...). A repo-wide manual taint review is a separate task.
- `click_openAliasModal` SKU bug, `displayName` global, 4-state UX gaps in the sales/analytics catch blocks.
- Changing `scripts/xss-audit.js` (D5).
- Any Supabase schema, RLS or edge-function change. There is none.

---------------------------------------------------------------------------------------------------

## 4. Owner decisions (defaults will be used if no answer)

- D1. Shared helpers in the engine. Default: YES, add to `neogleamz-engine.js` right after `window.safeHTML` (line 64):
  - `window.escHTML(v)`: `v == null ? '' : String(v)`, escaping `& < > " '` and backtick. Safe for HTML text and for quoted (single or double) attribute values. NOT safe for unquoted attributes, URLs, inline JS or CSS. Document that in the JSDoc.
  - `window.neoOpenPrintWindow({ title, headCss, bodyHtml, features, printDelayMs })`: `headCss` MUST be a static literal supplied by the caller. It does the null check (toast plus `sysLog` fallback, returns `false`), fails closed if `DOMPurify` is undefined (never writes unsanitized markup), writes `'<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + headCss + '</style></head><body>' + DOMPurify.sanitize(bodyHtml) + '</body></html>'`, calls `document.close()`, sets `document.title` as a property, then `setTimeout(print, delay)`. The existing `kpi-reports` and `profit-forensicz` implementations stay as they are (already compliant; do not churn).
  - `window.neoSafeOpenUrl(url)`: parses with `new URL(url, location.href)`, allows `http:` / `https:` only, calls `window.open(href, '_blank', 'noopener,noreferrer')`, returns a boolean. No null check (see above).
  - Alternative if the owner prefers no new globals: inline a local `const esc = ...` in each module (duplicates ~6 lines across 5 files). Not recommended.
- D2. Print-fix scope. Default: fix the two named sites plus the three same-class sites (`production-module.js:1052`, `:2619`, `packerz-module.js:1024`), because they are the same defect and the files are already open.
- D3. `parseProductionTelemetryLine` (`production-module.js:2632-2688`). Default (minimal): escape only attribute-position values (`data-url`, `src`, `data-value`, `data-label`) and the token payloads rendered as text (`[SCAN:...]`, `[INPUT]` / `[CAMERA]` labels, barcode / QR values) via `escHTML`. Do NOT escape the free-text remainder of an SOP line, because it may legitimately contain author markup and DOMPurify remains its guard. If the owner confirms SOP step text is always plain text, escape it too.
- D4. Default: DEFER (a) the `socialz` grid/table renderer hardening (411-470, 542) and (b) `qa-dashboard.html` ternaries to new ledger items. Fix only the ternaries and the filter dropdown sinks in `socialz-module.js` now.
- D5. Default: do NOT modify `scripts/xss-audit.js` in this task (rule changes can fail the pre-commit hook for unrelated files). The manual checklist in section 7 covers its blind spots. A multi-line ternary rule is a good follow-up ledger item.
- D6. Tracking link: default is `href` = `https://www.google.com/search?q=` + `encodeURIComponent(tracking)`, text via `escHTML`, plus `rel="noopener noreferrer"`. No format regex (carrier formats vary). The `rel` attribute is allowed by DOMPurify by default.

No schema questions are open.

---------------------------------------------------------------------------------------------------

## 5. Ordered steps, in sub-batches (at most 4 files each)

Branch once: `git checkout -b chore/security-debt-b8` from `main`. Micro-commit after each file (`fix:` or `refactor:` semantic prefix; `chore:` for the plan file). Do NOT include the Bucket List, Master Reference or CHANGELOG in micro-commits (they carry the user's intentional uncommitted edits and sync at `/wind-down`). Run the post-task validation swarm after each batch.

Batch 0 (no files): run `node scripts/xss-audit.js` and record the baseline (expected: 0 violations). Run `npm test` and `npx eslint .` and record the baselines.

### Batch 1 - Foundation, ternaries, analytics (4 files)
Files: `assets/js/neogleamz-engine.js`, `assets/js/socialz-module.js`, `assets/js/analytics-module.js`, `tests/xss-escape.test.js` (new).
1. `neogleamz-engine.js`: add `escHTML`, `neoOpenPrintWindow`, `neoSafeOpenUrl` per D1, immediately after `window.safeHTML`, with JSDoc stating the allowed contexts. Do not change `safeHTML` or its `ADD_ATTR` list. No `var`; arrow or function expressions only.
2. `socialz-module.js`:
   a. `showToast` (87-97): rebuild the toast with DOM APIs. Create the `<i class="fa-solid ...">` icon element, a `<span class="font-medium text-sm">` with `textContent = msg`, and `append` both. This removes the ternary at 92-94 and the `${msg}` interpolation. Keep the class list, the 3000 ms timeout and the removal logic unchanged. Keep Error semantics (red class for non-success).
   b. 202-211 (favorite heart): `btn.innerHTML = window.safeHTML('<static svg literal>')`, direct call, no ternary. Hoist the two static SVG strings into `const` literals if desired. Static literals need no wrapper per CLAUDE.md, but a direct `window.safeHTML(` call is also allowed.
   c. 269-274: `data-style="${window.escHTML(st)}"` and `<span ...>${window.escHTML(st)}</span>`; the `selectedStyles.includes(st)` logic stays on the raw value.
   d. 279-290: remove both ternaries. Result is `regionSelect.innerHTML = window.safeHTML('<option value="">All Regions</option>' + sortedRegions.map(reg => `<option value="${window.escHTML(reg)}">${window.escHTML(reg)}</option>`).join(''))` (same for types). Keep the existing restore-previous-selection logic.
3. `analytics-module.js:366`: `📦 ${window.escHTML(x.n)}`. Leave numeric `toFixed` fields. Confirm the 4 states are intact: Empty = line 344 literal, Success = the table, Error = existing catch at 370 (unchanged; see side findings).
4. `tests/xss-escape.test.js`: unit-test `escHTML` (null/undefined to `''`; `& < > " ' \``; numbers; a `" data-click="x` payload; idempotence is NOT expected, so double-escape is intentionally visible), `neoSafeOpenUrl` (blocks `javascript:`, `data:`, `vbscript:`, `//evil` is resolved relative so it must still pass only as `http(s)`; passes `https://`; asserts `noopener,noreferrer` features), and `neoOpenPrintWindow` (null-window path returns `false` and never writes; missing `DOMPurify` path never writes; happy path writes `static head + sanitized body`). Note that `tests/setup.js` mocks `DOMPurify.sanitize` as identity, so tests must assert escaping happens BEFORE the sanitizer, and may swap in a spy.

Security/UX: no DB mutation, so no `executeWithButtonAction` and no re-render calls. The toast replaces the same container child, so there is no re-render to trigger.

### Batch 2 - Sales ledger sinks (2 files; the largest file, isolated on purpose)
Files: `assets/js/sales-module.js`, `tests/sales-render-xss.test.js` (new).
Apply `escHTML` at the point of interpolation. Wrap RAW values only, never already-escaped or numeric ones (avoid double-escaping).
1. Main ledger row, 920-946: delete `safeSku` (920). Use `escHTML(x.sale_date)`, `x.order_id`, `x["Source"]`, `x.storefront_sku`, `x.internal_recipe_name || '-- UNMAPPED --'`, `x.carrier_name || '--'`, `x.id`; and in `data-order`, `data-sku`, `data-id` use `escHTML(...)` (the browser decodes entities on `getAttribute`, so `updateSaleCell` / `updateSaleType` receive the original value; no delegator change needed). Tracking cell: build `href` with `encodeURIComponent(String(x.tracking_number))` and add `rel="noopener noreferrer"`; link text via `escHTML`.
2. Unmapped SKU buttons, 231-233 and 305-308: `data-sku="${escHTML(u)}"` and `${escHTML(u)}`; drop the `.replace(/'/g,"\\'")`.
3. Simulator, 1180: `value="${escHTML(id)}"` and `Order #${escHTML(id)}`. 1260/1262/1265/1336: `escHTML` on the four values. `log()` call sites 1495, 1498, 1585 and every other `log(` line in 1456-1646 that interpolates a string field (`internal_recipe_name`, `transaction_type`, fulfillment status, `revenueDerivation`).
4. Reconciliation audit, 1746 and 1751: `Order #${escHTML(f.oid)}` and `data-oid="${escHTML(f.oid)}"`.
5. Actual-net list, 1849-1891: convert `data-oid` / `data-parent-oid` values to the integer group index `gi` (the attribute NAMES stay, since they are already in `ADD_ATTR`; `gi` is `grouped.forEach((g, gi) =>` and is numeric so it is safe by construction). Escape `g.order_id` (1851), `g.date` (1852), `l.storefront_sku` (1891, both the `title='...'` single-quoted attribute and the text). At 1946-1947 replace the order-id selector with the integer index (`[data-parent-oid="${Number(gi)}"]`), so the string-built selector never contains a DB value. (Alternative: no selector, walk `nextElementSibling` until the next `.net-modal-parent`.) Note the search filter at 1828 assumes string ids (`g.order_id.toLowerCase()`). Leave as is.
6. Force-sync status, 1999, 2026, 2041: replace the `innerHTML = window.safeHTML(...)` with `statusDiv.textContent = ...` (text-only element). Keep the colour styling lines unchanged.
7. Re-run `renderSalesTable()` flow mentally: Empty state (`No sales synced yet.`, 907) and Error (`sysLog` catch at 960) are untouched.
8. `tests/sales-render-xss.test.js`: follow the `tests/profit-journal.test.js` harness (real engine plus `window.eval` of the real `sales-module.js`, exposing `renderSalesTable` and the net-list renderer for test). Seed `processedSalesDB` rows with payloads in `order_id`, `storefront_sku`, `internal_recipe_name`, `tracking_number`, such as `a"><img src=x onerror=1>`, `x" data-click="click_deleteAll`, `'><b>`. Assert on the DOM produced after render: no element has an unexpected `data-click`, no `<img>`/`<b>` child was created from data, `data-sku` round-trips the original string, the tracking anchor `href` is a single well-formed URL, and the expander click on a hostile order id does not throw.

UI mutex: the only mutation-capable controls here (cell edit, type select) already exist and are untouched. No new buttons. Zero-refresh: no new async mutation path; existing `renderSalesTable()` / `filterSales()` calls in `closeMathSimulator` stay.

### Batch 3 - KPI report builders and URL-open guard (3 files)
Files: `assets/js/kpi-reports-module.js`, `assets/js/system-event-delegator.js`, `tests/kpi-report-xss.test.js` (new).
1. `kpi-reports-module.js`: wrap every raw string `${}` listed in section 2(a) KPI table with `window.escHTML(...)` inside the `generateReport_*` builders (209, 242, 255, 268, 282, 328, 339, 348, 356, 366, 377, 402, 425, 446, 469, 494, 521, 572, 594). Do not wrap `toFixed` numbers or the already-numeric `qty`. At 72 use `escHTML(title)`; at 75 `escHTML(e.message)`. Keep the single `window.safeHTML(html)` sink at 77. Keep the Loading literal at 40 and the Error fallback at 75. Empty states already exist per builder. Leave `printKPIReport` untouched (already compliant).
2. `system-event-delegator.js:1275` (`click_openPdf`): replace `window.open(el.getAttribute('data-url'), '_blank')` with `window.neoSafeOpenUrl(el.getAttribute('data-url'))`. This is a single-line change. Guard with `typeof window.neoSafeOpenUrl === 'function'` per the file's style. Do NOT edit the `click_openAliasModal` case (side finding).
3. `tests/kpi-report-xss.test.js`: stub `finalResults`, `catalogCache`, `productsDB`, `processedSalesDB` with hostile strings; call `generateReport_*` and assert the returned HTML string contains no raw `<img`/`<script` from data (escaped entities instead). Also assert `openKPIReport` writes via the single `safeHTML` sink (spy).

### Batch 4 - Print windows and window.open call sites (4 files)
Files: `assets/js/inventory-module.js`, `assets/js/production-module.js`, `assets/js/packerz-module.js`, `tests/print-window.test.js` (new).
Pattern for every print site: split into (i) a static CSS literal (the `<style>` body currently embedded at the head), (ii) a body-only fragment with `escHTML` on every DB string, (iii) `window.neoOpenPrintWindow({ title, headCss, bodyHtml, features, printDelayMs })`. Set the title as a property (never in markup). Delete the `<html><head>...` and `</body></html>` string concatenation and the direct `window.open` / `DOMPurify.sanitize(wholeDoc)` lines. Keep the original `width`/`height` features and the 250 ms vs 700 ms print delays (SOP prints use 700 ms for image load).
1. `inventory-module.js:887-1061` `printReorderReport`: head literal from 889; body strings at 890-1058 get `escHTML` on `d.n` (1030), `x.nn`, `x.n`, `displaySpec` (1055), `displayName` (1012, 1018); `icn`/emoji prefix are code constants. `buildTree` returns markup, so escape inside it, not at the call site (1031).
2. `production-module.js`:
   a. 2357-2424 `printPickList`: head literal from 2360; `escHTML` on `currentWO.wo_id`, `currentWO.product_name`, `name`, `sp`, `sub.name`, `sub` (2361, 2379, 2391, 2402, 2416); `emojiPrefix` / `tEmo` can contain `label_emoji` (DB), so escape them too.
   b. 1052-1062 `printBatchOrderReport`: it re-sanitizes an already-rendered DOM string, so the escaping already happened at 1035-1046 render time. Fix the structure only: the style literal as `headCss`, `printContent` (with the colour `.replace` chain) as the body, null check via the helper. Remove `printWindow.focus()` (helper owns window lifecycle). Also add `escHTML(name)` to the row template at 1036 (raw `${name}`, recipe name, feeds `safeHTML` at 1046). This is a sink the task did not list.
   c. 2540-2625 SOP print: head literal at its start; `escHTML` on header text `${s.text}` at 2566 and 2599, and on heading strings with the recipe name; `parsedHTML` / `content` come from `parseProductionTelemetryLine` (see 2d).
   d. `parseProductionTelemetryLine` 2632-2688 per D3 (minimal): `escHTML(url)` replaces the bogus `url.replace(/'/g,"\\'")` in `data-url` and `src` attributes (2638-2644, 2657-2660); `escHTML` on `val` / `label` in `data-value`, `data-label`, and the `[SCAN:]`/`[INPUT]`/`[CAMERA]` text (2649, 2651, 2653, 2664, 2668, 2671, 2675). No change to the `[PDF|VID|IMG:https?://...]` regexes. `escHTML` returns the original on `getAttribute`, so `click_openPdf` / `click_openImage` still get a valid URL.
3. `packerz-module.js`:
   a. 960-1033 SOP print: head literal from 962-978; `escHTML(pName)` at 980; `parseProductionTelemetryLine` outputs as in 2d; replace 1024-1028 with `neoOpenPrintWindow`.
   b. 2309-2311 `openWindowBlank`: `window.neoSafeOpenUrl(btn.dataset.url)`.
   c. 3124-3132 thumbnail: `img.addEventListener('click', () => window.neoSafeOpenUrl(imageUrl))`. `card.setAttribute('data-url', imageUrl)` is a DOM API (safe; leave).
4. `tests/print-window.test.js`: for each of the five print entry points, stub `window.open` to return `null` (assert toast/`sysLog`, no throw, no `.document` access) and to return a fake window (assert the written string starts with the static head containing the `<style>`, contains no raw `<` from hostile `wo_id` / `pName`, and `document.title` was assigned as a property). Assert `neoSafeOpenUrl` is used for the three URL opens.

Print output now regains its CSS (previously dropped by DOMPurify). This is the intended visual change; note it in the testing guide.

Master Reference: no schema, table, RLS, button, modal or UI element is created, moved or deleted. The Mermaid Blueprint and the `## Database Schemas` section do not need edits. The new helpers are engine internals; an optional one-line mention under security tools can be done at `/wind-down` (do not edit the Master Reference in task commits).

---------------------------------------------------------------------------------------------------

## 6. Security requirements (acceptance gates per batch)

- DOM sinks use ONLY the CLAUDE.md allowed patterns: direct `window.safeHTML(<escaped string>)`, DOM building with `textContent`, `DOMPurify.sanitize(body)` before `document.write`, static literals. NEVER `window.safeHTML ? ... : x`.
- `escHTML` is applied at the interpolation point, to RAW values only. It is not a substitute for `safeHTML`; both layers stay (`safeHTML(escaped)`).
- Attribute values: always double-quoted in new/edited templates, with `escHTML` inside. Convert the existing single-quoted `data-oid='...'` / `data-parent-oid='...'` / `title='...'` to integer indexes or escaped values.
- Selectors are never built from DB strings; use an integer index (or `CSS.escape`, which is acceptable only if an index is impossible).
- URLs: `encodeURIComponent` for query parts, `http(s)`-only allowlist for opens, `noopener,noreferrer` on `_blank`. No `javascript:` / `data:` ever reaches `window.open`.
- Print windows: the static head contains no dynamic data; the body goes through `DOMPurify.sanitize` unconditionally; if `DOMPurify` is missing the print aborts (fail closed).
- Vanilla constraints: no `var`, no framework, native DOM only, no Node shims, no new `position:absolute` layout. Match the file's existing style (`let`/`const`).
- No inline event handlers in new markup (`data-click` / `data-change` tokens only; none are added by this task).
- RLS / DB: no change. Note the RLS context for the owner: `sales_ledger` is `authenticated_full_access` and any authenticated account can read all rows, so stored XSS in a ledger string executes in every operator's session. This is why attribute breakout in the ledger table is the highest-risk item. No `supabaseClient` call is added or modified.
- Never write secrets; do not touch `.env`, `.git/hooks`.

---------------------------------------------------------------------------------------------------

## 7. Manual review checklist (the scanner is blind to these)

`scripts/xss-audit.js` only flags a line that contains `.innerHTML =` AND a `${` on the same line, with no direct `safeHTML(`. It does not see: multi-line assignments (the socialz ternaries), bare variable sinks (`innerHTML = window.safeHTML(h)` where `h` was built elsewhere), `+` concatenation, `insertAdjacentHTML` with variables, attribute-position values, or `querySelector` strings. Because `safeHTML(h)` already passes the scanner, "0 violations" says nothing about escaping. Per CLAUDE.md, do not use negative-lookahead greps. Use simple greps to list candidate lines, then read every hit.

For each touched file, the implementer fills the table below in the PR notes (SAFE = numeric/constant, ESC = `escHTML`/`encodeURIComponent`, DOM = textContent, UNSAFE = must fix):
1. `Grep` each touched file for `innerHTML|insertAdjacentHTML|outerHTML|safeHTML` and list every sink. For each sink, trace the variable back to every `+=`/`=` that builds it (sales `h`, `html`, `childHtml`, `htmlLogs`, `opts`, `uList` loops; kpi `html`; inventory/production/packerz print `html`).
2. `Grep` for `="\$\{|='\$\{|=\\"\$\{|data-[a-z-]+=` in each touched file. Every hit must be ESC, a numeric index, or a code constant.
3. `Grep` for `\+ *[a-zA-Z_.]+\.(name|text|sku|order_id|order|key|title|message)` near sinks (concatenation form).
4. `Grep -U` (multiline) for `safeHTML\s*\?` across `assets/js` and `index.html`. Expected 0 after Batch 1. (Today: five hits, all in `socialz-module.js`.)
5. `Grep` for `querySelector(All)?\(` with a `${` template in the touched files. Expected: none built from DB values.
6. `Grep` for `window\.open\(`, `document\.write\(`, `DOMPurify\.sanitize\(` across `assets/js`. Expected: every `window.open('', ...)` followed by a null check (or via `neoOpenPrintWindow`); every `window.open(url, ...)` via `neoSafeOpenUrl` (or the static regex101 literal); every `document.write` argument is `static + DOMPurify.sanitize(fragment) + static`.
7. Confirm no value is escaped twice (a value already passed through `escHTML` upstream, or an already-HTML field such as `globalRichTextHTML` / `trueCapHtml` / `typeHtml` / `getTransactionTypeOptions` output, must NOT be wrapped).
8. Final: `node scripts/xss-audit.js` exits 0 with 0 violations; then the `xss-validator` subagent confirms before/after counts.

---------------------------------------------------------------------------------------------------

## 8. Tests and acceptance

Automated
- `npm test`: all existing suites pass (record baseline in Batch 0) plus the four new test files (`xss-escape`, `sales-render-xss`, `kpi-report-xss`, `print-window`).
- `npx eslint .`: no new errors or warnings (no `var`, no unused imports).
- `node scripts/xss-audit.js`: 0 violations in `index.html` and `assets/js` (advisory `tools/*.html` backlog unchanged and non-blocking).
- Spot verification scripts (throwaway) in `scratch/` only.

Manual (use the CLAUDE.md "Manual Testing Guide" format; Chrome 120+, http://127.0.0.1:5500)
- REVENUEZ / sales ledger: seed (in a test branch of data, or via the Sandbox with a throwaway row; do NOT write to production) a row whose `storefront_sku` is `A"B'C<i>x</i>`. Verify it renders as literal text, the SKU edit / type-select still save against the right row, and the tracking link opens a Google search with the encoded number.
- REVENUEZ: open the Math Simulator, the Global Reconciliation Audit INVESTIGATE button, and the Actual Net list expander (click a parent row to expand and collapse); verify hostile order ids do not break expand/collapse or throw.
- Sales CSV import with an unmapped SKU containing `"`: the "Map SKU" button renders correctly (note the existing delegator bug: SKU is not pre-filled; that is expected and out of scope).
- Force Sync modal: entering `<b>x</b>` shows literal text; an error shows as plain text.
- STATZ hub: open each KPI drill-down (Datax, Editz, Stockz, Revenuez Raw/Built), search, sort; confirm tables render and special characters are literal.
- STOCKPILEZ: Reorder report print: print preview now shows the styles and a title; popup blocked shows an error toast (no console exception).
- MAKERZ / BATCHEZ: Pick List print, Batch Order Projection print, SOP print; PACKERZ SOP print. Same checks. Click an SOP `[PDF:...]` button and a packer "open in new tab" control: opens https only, in a new tab, no `window.opener`.
- SOCIALZ: toast appears for success and error (icon, text, 3 s fade); favorite-heart toggle; style/region/type filters populate and filter.
- Regression: PROFIT FORENSICZ Print P&L and KPI Print still work (untouched).

4-state UX confirmation (unchanged by this task, verify nothing regressed): sales table (Loading = existing sync progress; Empty = "No sales synced yet."; Error = `sysLog` catch; Success = table), Actual Net list (Empty = "No results found."), KPI modal (Loading = "Generating report..."; Error = red message at 75; Empty = per-builder rows), Profitability matrix (Empty = 344), Print (Error = popup-blocked toast, new). Known pre-existing gap: sales/analytics render catch blocks have no on-screen error state (logged, not fixed).

---------------------------------------------------------------------------------------------------

## 9. Rollback

- Every file edit is its own micro-commit on `chore/security-debt-b8`; each batch ends in a clean green state. Roll back a batch with `git revert <batch commits>` (newest first) or by dropping the branch before `/ship-it`. Nothing is deployed until `/ship-it` merges to `main` (GitHub Pages auto-deploys on push), so the main risk window is only after merge.
- No database, RLS, edge function or config change exists, so there is no data rollback.
- Highest-regression risk is Batch 2 (data attributes round-trip). Escape-then-decode through `getAttribute` is lossless, and the plan removes the bogus `\'` step, which previously corrupted SKUs containing an apostrophe. If an update path misbehaves, revert only the `sales-module.js` commit.
- The helper block in `neogleamz-engine.js` is additive; reverting Batch 1 alone is safe only if Batches 2-4 are reverted first (they depend on it). Always revert in reverse batch order.
- Version stamps: `index.html` `?v=` query strings on script tags are bumped by the existing release flow; do not hand-edit `index.html` in this task.

---------------------------------------------------------------------------------------------------

## 10. Corrections to the original finding list

1. `sales-module.js` line numbers 895/903/914/1711/1809/1908 are stale (see the table in 2(a)). 1849/1851 are exact. 1809 is not a sink.
2. `kpi-reports-module.js` print was already fixed (static head, sanitized body, null check). Only the report builders remain.
3. `analytics-module.js:362` is line 366.
4. `socialz-module.js:92` IS a FORBIDDEN_TERNARY, hidden from the scanner because it spans lines; four more exist (203, 209, 280, 288).
5. The print-window defect also affects three additional call sites (`production-module.js:1052` and `:2619`, `packerz-module.js:1024`).
6. The `'`-escape (`.replace(/'/g,"\\'")`) used for `data-sku` / `data-url` is incorrect for double-quoted attributes and corrupts values containing an apostrophe.

---------------------------------------------------------------------------------------------------

## Files Touched

- assets/js/neogleamz-engine.js
- assets/js/socialz-module.js
- assets/js/analytics-module.js
- assets/js/sales-module.js
- assets/js/kpi-reports-module.js
- assets/js/system-event-delegator.js
- assets/js/inventory-module.js
- assets/js/production-module.js
- assets/js/packerz-module.js
- tests/xss-escape.test.js
- tests/sales-render-xss.test.js
- tests/kpi-report-xss.test.js
- tests/print-window.test.js
- docs/plans/chore-security-debt-b8.md

Batch grouping for `/bucketlist`: Batch 1 = engine, socialz, analytics, xss-escape test. Batch 2 = sales-module, sales-render-xss test. Batch 3 = kpi-reports, system-event-delegator, kpi-report-xss test. Batch 4 = inventory, production, packerz, print-window test.

## Regroom update (2026-12-24)

- (a) `sales-module.js` line numbers are stale. Current sinks are 1871, 1873, 1911, 1969.
- (b) The `#actual-net-modal` sinks should be dropped from b8 once `feat/profit-forensicz-phase-2` deletes that code (PF2 runs first).
- (c) The two banned ternaries in `qa-dashboard.html` (lines about 120 and 125) are owned by b8, not b9.
- (d) `system-tools-module.js` `e.message` sink is now about line 2988, not 2963.
