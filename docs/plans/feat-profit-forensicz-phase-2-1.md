# Execution Plan, Pass 1: PROFIT FORENSICZ Phase 2 (search filters, date ranges, group-by, four new Red Flagz)

- **Branch:** `feat/profit-forensicz-phase-2` (pass 1 of N) · **Priority:** P2 · **Target:** `main`
- **Parent plan:** [feat-profit-forensicz-phase-2.md](feat-profit-forensicz-phase-2.md) (the intake plan; unchanged by this file). Its section numbers are cited below as "intake §x". Its line numbers are STALE (the module has grown since: Export CSV is now ON, ORDER X-RAY has a Label cost box, the STATZ hub has a Label Costs row). **Every anchor in this file was re-read on 2026-12-23 against live files and cross-checked with the explore-mapper's report**; anything not confirmed is marked `(unverified)`.
- **Status:** PLANNED. **HALT for owner approval** before any code. Answers to section 11 are optional; every question has a default. Lead decisions L-1 to L-9 (section 2) are already folded in.
- **Client-side only.** This pass changes four files in the browser app. **No SQL, no migration, no RLS change, no edge-function deploy, no webhook change, no new Supabase query.** No deploy approval is needed. Nothing new writes to the database. The Master Reference needs text edits only (diagram, flag list, filter syntax), not a `## Database Schemas` edit.

---

## 1. Scope decision for this pass

**Recommended scope: intake Batch 2 only, B2.1 then B2.2, executed in sequence by ONE implementer.** Nothing from B3 joins this pass (lead decision L-9).

| Part | In this pass? | Why |
|---|---|---|
| B2.1 pure logic + tests (module, tests) | **Yes** | Everything else depends on it. It changes no screen except that the four new flags start appearing as chips and in the X-Ray, print rows and the CSV flags cell |
| B2.2 controls, pivot panel, delegator, flag list (index.html, module, delegator, tests) | **Yes, after B2.1** | Needs B2.1's functions. Same module and test file, so it cannot run in parallel with B2.1 |
| B3.1 repoint ACTUAL NET + retire legacy generators | **No, wait** | Touches the same `index.html`, delegator and test file as B2.2, so it cannot overlap. It also **removes a feature the owner uses** (the ACTUAL NET per-line columns), which needs the owner's answer to intake P2-10 (asked as Q-12 so it is ready) |
| B3.2 STATZ pane compact bridge + monthly chart | **No, wait** | A separate visible surface (STATZ pane charts) with its own verification path and a new event listener. One reviewer should not verify the dialog and the pane in one sitting |
| B3.3 dead-code removal, lint globals, ADR | **No, wait** | Only safe after B3.1. It also has two touch points the intake plan missed (section 12) |

**Why one pass = B2 only (what one reviewer can verify):** B2 is purely additive. Rolling it back is a `git revert` with nothing to migrate (no persisted data changes). Its diff is large in the module and the test file but touches only the dialog, so the reviewer needs one surface (the PROFIT FORENSICZ dialog) and one rule to check everywhere (the ledger total row equals the profit walk). Adding B3 would mix an additive feature with the retirement of a working feature and a second screen.

**After B2.2 passes the validation swarm, stop and let the owner test** (section 13). Whether B2 ships by itself or waits for B3 is owner question Q-8 (default: ship B2 alone).

**Optional trim if the reviewer wants a smaller pass:** the ship-to State pieces (the `state:` filter, the State group-by button, the state lookup table) are isolated: lookup + field in commit 1, one filter branch in commit 2, one grouping key in commit 4. They can be dropped without touching anything else. Default: keep them (the owner asked for `state:tx`).

---

## 2. Lead decisions applied, and deliberate deviations from the intake plan

### 2.1 Lead decisions (2026-12-23, binding)

| # | Decision | Where it lands |
|---|---|---|
| L-1 | Export under a filter/range/drill scope exports **exactly the current scope** (no new columns, no PII). The only marker is a fixed filename suffix `-filtered` when the scope is anything other than plain, unfiltered All time (no filter text, no flag, no drill) | Commit 8; section 10 |
| L-2 | The X-Ray stays open when its order leaves the scope (current behavior; Prev and Next are disabled). The Label cost box relies on this | Section 10 |
| L-3 | **Escape ladder, one step per press:** X-Ray, then the custom-range panel, then the pivot drill, then the search/filter text, then close the dialog | Commits 6 and 7; section 10 |
| L-4 | A blank or invalid custom date changes nothing and shows a fixed-text inline message | Commit 6 |
| L-5 | Pure functions take an injectable `now`; `computeView` reads the clock **once per render** and passes it through (today it calls `filterPre` without `now`, so it uses the wall clock); DOM tests use fake timers with `jest.setSystemTime` | Commits 3, 5 |
| L-6 | Mermaid gets nodes only for the new interactive panels (pivot panel, custom-range panel, search filters help), not one per preset | Section 9 |
| L-7 | The totals-vs-walk acceptance test compares **cents numbers, not formatted strings** (the walk uses `fmtSigned` with a `+`, the totals row uses `fmtCents`; DOM text is parsed to integer cents by one test helper) | Commits 4, 7, 8 |
| L-8 | No identifier containing "bridge" longer than the bare word in new code (nomenclature rule N4); use `pfWalk`-style names | All commits |
| L-9 | Scope = B2.1 + B2.2; B3 waits | Sections 1 and 12 |

### 2.2 Deviations from the intake plan (deliberate, each reversible)

| # | Intake said | This plan does | Why |
|---|---|---|---|
| D-1 | A token like `foo:1` is warned and not applied; yet `constructor:x` is plain text | Made precise: a token whose text before the first colon is 1 to 12 lowercase letters and is not a known filter is **warned and not applied**. Any other shape (underscores, digits, symbols, longer) is plain text | The intake contradicted itself (its manual check wants `foo:1` warned; its tests want `constructor:x` plain). Now `constructor` and `tostring` are warned, `__proto__:x` is plain; no object lookup on user text either way |
| D-2 | Red Flagz counts over the range + filter scope | Counts are over range + filters **inside the drilled group** but **ignoring the flag filter itself** | With a drill active, counts that ignore it would not match the rows on screen. Flag choices must stay visible while one is selected |
| D-3 | `cogsfallback` severity "warning", excluded from all-clear | Severity **info**, excluded from all-clear | A warning chip beside a green "No data problems" line contradicts itself |
| D-4 | Custom range errors in the dialog status banner | Errors in a message line **inside the custom range panel** | `renderAll` clears the `info` status on every render (`:1362`), and the banner can be scrolled out of sight. A dedicated element is stable and clears on the next Apply |
| D-5 | Export and Print act on any applied scope | They **pause while a search filter is invalid** and they **flush a pending 150 ms search first** | An invalid filter is not applied, so an accountant could export everything believing it was filtered. A click inside the debounce currently exports the previous scope (existing hazard, `input_pfSearch` `:1989-1997`). The pause message is `setStatus('info', ...)` (self-clearing on the next render) plus focus moved to the search box; the warning line itself also says "Export and Print are paused until this is fixed" |
| D-6 | Pivot groups computed in `computeView` | `computeView` never builds groups; `renderPivot` builds them inside its own `try/catch` | A grouping failure must not blank the bridge and ledger. Drill matching uses a cheap key function instead |

---

## 3. Evidence (live anchors, re-read 2026-12-23)

`assets/js/profit-forensicz-module.js` (IIFE, 4-space indent, 2153 lines):

| What | Anchor |
|---|---|
| `PF_EXPORT_ENABLED = true`; `PREF_KEY` | `:25`, `:27` |
| `RANGE_KEYS`, `FLAG_KEYS`, `SCOPE_KEYS`, `SORT_KEYS`, sets | `:34-43` |
| `TYPE_ALLOWLIST` | `:47-51` |
| `FLAG_INFO` (4 flags); `RANGE_LABEL` | `:132-137`, `:153` |
| `typeKeyOf` (unknown type becomes `'other'`) | `:231-234` |
| `buildOrder` (carrier row `:275`, head/date `:309-316`, flag push `:342-346`, search blob `:371-372`) | `:250-374` |
| `summarizeOrders` (`flagCounts` literal `:380`; `s.flagCounts[o.flags[f]]++` `:393`) | `:376-397` |
| `buildProfitJournal` (`version: 1`) | `:404-423` |
| `rangeFromKey`, `normalizeQuery`, `matchesQuery`, `filterPre` (takes optional `now`), `filterFlag` | `:430-465` |
| `CSV_HEADER` (19 columns), `csvCell`, `buildCsv`, `csvFileName` | `:524-555` |
| prefs `{v, lens, sort}` load/save | `:699-714` |
| `view`, `state`, `freshState`, `parseIdx` | `:723-724`, `:761-768` |
| `setStatus` | `:774-787` |
| `computeView` (calls `filterPre` **without `now`**; `flagSub` over `pre` `:799-805`) | `:793-809` |
| `renderCrumbs` (`RANGE_LABEL[state.range]` at `:873` and `:878`; flag crumb `:875`) | `:857-882` |
| `renderWalk` (uses `fmtSigned`, a `+` sign on positives) vs `renderTotals` (`fmtCents`) | `:984-1032`, `:1131-1144` |
| `renderFlags` (sub text `:1036-1044`; "any problem" excludes `feesest` `:1050`) | `:1034-1057` |
| ledger chip labels (inline ternary on 4 flags) | `:1077-1082` |
| X-Ray flag list (**unguarded** `FLAG_INFO[f]` dereference: an unknown key would throw) | `:1294-1302` |
| `renderAll` (clears `info` status every render `:1362`; drawer re-resolve `:1371-1374`) | `:1360-1376` |
| `finishBuild`, `startBuild` | `:1399-1444` |
| `applyResume`, `finishResume` | `:1450-1470` |
| `stepBack` / `hasStepBack` / `onKeydown` (typing guard `:1520`) / `onCancel` | `:1480-1493`, `:1508-1547` |
| `openProfitForensicz` (guard `:1593`; state init `:1603-1608`) | `:1587-1630` |
| handlers `click_pfRange` `:1678`, `click_pfFlag` `:1685`, `click_pfRemoveScope` `:1692`, `click_pfClearAll` `:1702` | `:1661-1710` |
| drawer, Prev/Next disabled when the order is not in scope; `selectedOrder` is independent of scope | `:1215-1232`, `:1734-1746` |
| Label cost region markers: `// ---- X-Ray "Label cost" box` ... `function renderAll()` and `// ---- Label cost save (B4e)` ... `window.click_pfOpenSandbox` | `:1307-1360`, `:1751-1937` |
| `repaintAfterLabelSave` (lists `renderActualNetList`; B3.3 edits this) | `:1769-1774` |
| `click_pfOpenSandbox` builds `resumeState` | `:1937-1957` |
| `input_pfSearch` | `:1988-1997` |
| `downloadCsv` = `buildCsv(journal, view.ledger)` (export already follows the scope) | `:2003-2014` |
| `click_pfExportCsv` | `:2016-2026` |
| `buildPrintBody` (scope text `:2040-2042` = range, search, flag only), `click_pfPrintPnl` | `:2036-2097` |
| `neogleamz:processed-sales` listener | `:2103-2112` |
| `window.ProfitForensicz` exports (**not** exported today: `rangeFromKey`, `matchesQuery`, `computeView`, `FLAG_INFO`, `RANGE_KEYS`) | `:2128-2152` |

`index.html`: `PF:BEGIN` `:3729`, `PF:END` `:4164`, style block `:3731-3949`, scope section `:3969-3981` (`.pf-ranges` `:3970-3975` four buttons without ids; `#pfSearch` `:3977`, `maxlength=80`; `.pf-count` `:3978`; crumbs `:3979`; `#pfClearAllBtn` `:3980`), lenses `:3983-3989`, bridge + flags row `:3996-4044` (flag list `:4036-4041`, all-clear `:4042`), ledger `:4046-4137`, templates `:4141`, `:4158`, `:4161` (3, no `id` inside). 39 `data-pf-ref` names today. The `label.pf-sr` rule (`:3757`) uses `position:absolute` and `margin:-1px`: pre-existing, out of scope, noted only; new date-field labels are visible labels and do not use `.pf-sr`.

`assets/js/system-event-delegator.js`: PF block `:1593-1650` (19 `click_pf*` cases), input case `:2005-2006`. Total PF cases today = **20**.

`tests/profit-journal.test.js` (1448 lines) pins:
- **Change deliberately:** templates `toHaveLength(3)` `:484`; `tokens.size >= 19` `:497`; cases `toHaveLength(20)` and `Set size 20` `:505-506`; the CSV file-name pattern assertion at `:928` stays valid for the unfiltered case (a new assertion covers the `-filtered` name).
- **Must not change:** `closeButtons` count 2 `:490`; CSV 19 columns `:363-394`; `PF_EXPORT_ENABLED` tests `:353-361` **including the pin that the first statement of `click_pfExportCsv` is exactly `if (!PF_EXPORT_ENABLED || !ready()) return;`** (so the flush and pause guards go on the lines after it); static self-check `:450-463` (no `new RegExp`, `eval`, `var`, `innerText`, `showToast`, `window.safeHTML`); hostile-string suite `:977-1014` (no `<a>`, `<img>`, `<script>`; no attribute containing hostile text; the crumb must contain the typed text).
- Fixtures: `line()` `:52-63` has no `shipping_province` or `shipping_country`; tests add them through `line({...})` overrides. Scope-math tests pass `NOW` explicitly `:303-344`; dialog tests use fake timers `:539-546`; the performance suite uses real `Date` (`doNotFake`).

`tests/order-postage-entry.test.js` scans module source text (`:1142-1150`): the region from `// ---- X-Ray "Label cost" box` to `function renderAll()` must not contain `innerHTML|insertAdjacentHTML|showToast|var `; the region from `// ---- Label cost save (B4e)` to `window.click_pfOpenSandbox` must not contain those or `.value +`. **Place all new code outside those two regions** (new handlers go next to `click_pfRange` `:1678-1710`; new render functions go before `renderLedger`/after `renderFlags`; the only edits inside the boundaries are `renderAll` itself, which is the end marker and not inside the region, and `click_pfOpenSandbox`, which is the end marker).

Engine facts relied on (read, not edited): processed rows spread the database row (`...r`, `neogleamz-engine.js:585`), so `net_profit`, `shipping_province`, `shipping_country`, `transaction_type` are on every row; `isCostOnlyItem` is a row field (`:582`, `:593`); `engineParts` carries `isCarrier`, `taxCollected` (`:686-703`). `shipping_province` and `shipping_country` are columns (`supabase/migrations/00000000000000_schema.sql:1820-1822`). **No engine change.**

Confirm in the first 10 minutes `(unverified)`: (a) what the webhook writes into `shipping_country` (name or code; look near `supabase/functions/shopify-webhook/index.ts:568`); (b) that `loadData` uses `select('*')` so those columns reach the browser (my search pattern for `from('sales_ledger')` in `index.html` found nothing; the intake plan says `select('*')`).

Scanner notes (mapper): nomenclature N4 flags identifiers containing "bridge" longer than 6 characters; N6 cannot see classes built with `el()` (known false positives, report not fix); N1 requires a literal `getElementById('...')` to have a static producer in `index.html` (all new ids and the new template are static there); N2 requires every literal `data-click` in `index.html` to have a delegator `case`. ESLint gate is 0 warnings; no new globals are needed (reach browser APIs through `window.`).

---

## 4. Security (all MUST)

1. **No database or user string ever goes into an HTML string.** All new UI is `createElement`, `<template>` clone and `textContent`. The module keeps zero `.innerHTML =` assignments (self-check enforced). The print path keeps its one statement: static head literal + `DOMPurify.sanitize(` of the serialized detached container. `window.safeHTML` is not used for dynamic data. The FORBIDDEN ternary (`window.safeHTML ? ... : x`) must not appear. New static markup in `index.html` has no `${`.
2. **Attributes carry only integers and allowlisted keys:** `data-pf-gidx` (integer), `data-pf-group`, `data-pf-range`, `data-pf-flag`, `data-pf-scope`. Never an order id, SKU, recipe, state text, query text or date text. Date input values are read, validated and converted to integers before they enter state.
3. **Hostile inputs:** recipe/SKU text (group labels); `shipping_province` / `shipping_country` (buyer-typed: read once in `buildOrder`, mapped to a two-letter code or `other`, raw text discarded, never stored on the order, never displayed, never exported); the search text (echoed only through `textContent`, 80 characters); filter tokens in the warning line.
4. **No `new RegExp`, `eval`, `Function`, `innerText`, or object-key lookup on user text.** Use frozen `Set`/`Map` with `has`/`get`. Every regular expression is a static literal.
5. **Money is parsed as strict cents:** static pattern, string splitting, integer arithmetic. No `parseFloat` or `Number()` on user text for money.
6. **No inline handlers.** Tokens only. Handlers validate every attribute and ignore unknown values without throwing.
7. **No `showToast` in the module** (self-check). Feedback goes to the status line, the filter warning line, or the range panel message.
8. **PII / RLS:** no `*_hash` column and no `engineParts` leave the journal. CSV stays on its 19-column allowlist. State and lead product are never exported. RLS is unchanged (existing `authenticated_full_access` read of `sales_ledger`).
9. **Review beyond the scanner:** run `node scripts/xss-audit.js` (ground truth), then read `git diff main -- <file>` for the module, the `index.html` PF block and the delegator and mark each sink SAFE / GUARDED / UNGUARDED. Never use grep with negative-lookahead.
10. **localStorage:** unchanged. `sk8lytz_forensicz_v1` stays exactly `{v, lens, sort}`.

---

## 5. Exact grammar of the search filters (B2.1, pure functions)

Typed into the existing search box. Plain words keep working exactly as today (every word must appear in the order, lowercase, AND). Filters are extra `word:value` pieces. Everything is ANDed. Repeating a filter narrows further (`ch:web ch:ebay` matches nothing; OR is not supported in this pass).

**Pipeline.** `state.q` is already `normalizeQuery`'d (lowercase, spaces collapsed, max 80 characters). `parseQuery(q)` returns `{ plain: string[], clauses: Clause[], invalid: {text, reasonKey}[] }`, memoizes the last result by query string (single-entry cache) and **never throws** (a failure becomes plain-only plus an invalid entry).

**Tokenizing.**
1. Split on single spaces.
2. A token with `:` at index > 0 is a candidate. `key` = text before the first colon, `value` = text after.
3. If `OPERATOR_MAP.has(key)` (frozen `Map`, name to canonical name) it is a clause.
4. Else if `key` matches the static pattern `^[a-z]{1,12}$` it is `invalid` (`unknown_filter`) and **not applied**.
5. Else if the token starts with `-` or `!` and the rest of `key` matches `^[a-z]{1,12}$` it is `invalid` (`negation`).
6. Every other token is plain text, as today.
7. The 9th and later clauses are not applied; one `invalid` entry with `too_many`.

**Allowlist** (aliases in parentheses):

| Filter | Kind | Value grammar | Matches |
|---|---|---|---|
| `net` `gross` `charges` `residual` | signed money | money (below) | `order.cents.net/gross/charges/residual` |
| `fees` `postage` `cogs` `refunds` `tax` | cost money, magnitude | money, **non-negative only** | absolute value of `cents.fees/postage/cogs/refunds/taxPassthrough`. `fees:>5` means "fees over $5" (intake P2-1) |
| `units` | whole number | comparators and ranges of `^\d{1,6}$`, max 100000 | `order.unitsKept` |
| `type` | type | slug or one word of a slug | any of the order's type tokens. Valid values are built at load from `TYPE_ALLOWLIST`: whole slugs (`gift`, `refunded-restocked`, `needs-attention`, `ignore`), each hyphen word (`exchange`, `refunded`, `partial`), and `other`. A value outside this set is invalid (`bad_type`), so a typo never silently means "nothing" |
| `ch` (`channel`) | channel | `web ebay etsy tiktok manual draft other`; `shopify` aliases `web` | `order.channel` |
| `state` | state | 2-letter US code or hyphenated full name via the frozen table; `other` accepted | `order.stateKey` |
| `flag` | flag | any of the 8 `FLAG_KEYS` | `order.flags` |
| `month` | date | `YYYY-MM` or `YYYY-MM..YYYY-MM` | `order.month`; undated never match |
| `quarter` (`q`) | date | `2026q2` or `2026-q2` (single quarter) | calendar quarter window on `order.dateKey` |
| `date` | date | `YYYY-MM-DD`, `a..b`, or `>= <= > < =` plus a date | `order.dateKey` |
| `sku` `recipe` `order` | text | 1 to 40 characters, any characters, substring | lowercase per-order blobs (`skuBlob`, `recipeBlob`, `orderLower`); `indexOf` only |

**Money grammar.** `value := range | [cmp] number`; `cmp := < | <= | > | >= | =` (none means `=`); `range := number '..' number`. A `number` is accepted only by the static literal `^-?\d{1,7}(\.\d{1,2})?$` and converted to integer cents by string splitting (`'10.5'` becomes 1050; `'-0'` becomes 0). The range split uses `indexOf('..')` once; both halves must pass the pattern and `lo <= hi`. Cost filters reject a leading minus. The result is bounded by +-1,000,000,000 cents (guaranteed by the 7-digit cap; asserted by a test).

**Date grammar.** `^\d{4}-\d{2}-\d{2}$` then a calendar check by integer arithmetic (year 2000 to 2100, real month, real day, leap years); `Date` is never given user text. `month`: `^\d{4}-\d{2}$`, month 1 to 12. `quarter`: `^\d{4}-?q[1-4]$`. Reversed ranges are `bad_range`.

**Failure behaviour (never silent).** Invalid and unknown pieces are **not applied**; valid pieces still apply. A warning line under the search box (`<p role="status" data-pf-ref="qhint">`, `textContent` only) reads `Not applied: <token> (<reason>); <token> (<reason>). Other filters still apply. Export and Print are paused until this is fixed.` It shows at most 3 entries then `and N more`. Tokens are the user's own typed text; reasons come from the constant table `QUERY_REASON`:

| reasonKey | Fixed reason text |
|---|---|
| `unknown_filter` | not a known filter |
| `need_value` | needs a value after the colon (no spaces, for example net:>5) |
| `bad_money` | use a dollar amount such as 5 or 12.50 (at most 2 decimals) |
| `bad_cost_sign` | cost filters take positive amounts |
| `bad_range` | the first value must not be above the second |
| `bad_units` | use a whole number |
| `bad_date` | use a real date such as 2026-03-31 |
| `bad_month` | use a month such as 2026-03 |
| `bad_quarter` | use a quarter such as 2026q2 |
| `bad_type` | not a known order type (see the cheat sheet) |
| `bad_channel` | use web, ebay, etsy, tiktok, manual, draft or other |
| `bad_state` | use a US state name or 2-letter code |
| `bad_flag` | not a known Red Flag key |
| `bad_text` | use 1 to 40 characters |
| `negation` | excluding with a minus is not supported yet |
| `too_many` | too many filters (8 is the limit) |

Known quirk (in the cheat sheet): `net:> 5` (space after the filter) is `net:>` (invalid, `need_value`) plus the plain word `5`.

**State lookup (frozen `Map`, built once).** 50 states + DC + PR, VI, GU, AS, MP. Keys: lowercase, `.` removed, whitespace to `-` (`texas`, `new-york`, `district-of-columbia`, `washington-dc`) plus the 2-letter code, each mapping to the canonical 2-letter code. Raw province is normalized the same way, then `Map.get`; a miss is `other`. **Country guard:** map only if the same row's `shipping_country` normalizes (lowercase, trim, dots removed) to blank, `us`, `usa`, `united states` or `united states of america`; any other non-blank country gives `other` (so `WA` never means Western Australia). Read from the carrier row first, else the first row with a non-blank province.

**Range math.** `rangeBounds(range, now, custom)` returns `{from, to}` as `YYYYMMDD` integers; `to = 0` is open. Existing keys keep their meaning (`ytd`, `d90`, `d30`: lower bound only). New: `qtd` (first day of the current calendar quarter, open end), `lq` (last full calendar quarter, both ends; in Q1 it is Q4 of the prior year), `custom` (`state.from`, `state.to`). Local-time boundaries like the existing presets (intake P2-5). Undated orders (`dateKey === 0`) are excluded from every bounded range, as today. `rangeFromKey` stays as a thin wrapper; `filterPre(orders, range, query, now, opts)` takes an optional 5th argument `opts = { custom, parsed }`, and the 4-argument form keeps working.

---

## 6. Scope model, group-by and invariants

**One pure function owns the scope**, so the dialog and the tests run the same code: `resolveScope(orders, spec, now)` with `spec = { range, from, to, parsed, flag, dim, gsel }` returns `{ base, groupSource, scoped, scope }` (arrays of order indexes):

- `base` = range AND filters (what `pre` was).
- `groupSource` = `base` AND flag (what the pivot groups; the drill is not applied).
- `scoped` = `base` AND drill (Red Flagz counts and subtotals; D-2).
- `scope` = `base` AND flag AND drill (feeds the walk, tiles, headline, ledger, totals row, CSV, print). With no drill and no flag, `scope === base`.

Drill matching uses `keyOf(order, dim) === gsel.key`. `computeView` (`:793-809`) reads the clock **once** (`const now = new Date()`, so `jest.setSystemTime` controls it in tests; L-5), calls `resolveScope(..., now)`, and builds sums for `scope` and `scoped`. It does **not** build groups (D-6).

**Group dimensions (frozen allowlist `GROUP_KEYS = none, month, product, channel, type, state`).** New per-order fields computed once in `buildOrder` (additive; journal `version` stays 1): `stateKey`, `leadKey`, `leadLabel`, `carrierType`, `typeTokens`, `skuBlob`, `recipeBlob`, `orderLower`, `storedNetCents` (number or null), `driftCents`.

| Group by | Key | Label (always `textContent`) | Row order |
|---|---|---|---|
| Month | `order.month` (`''` = undated) | `YYYY-MM` or `Undated` | newest first, undated last |
| Product | lead line: largest `revenueCents`; ties: largest `cogsCents`, then lowest line index. Key = `r:` + recipe, else `s:` + SKU, else `''` | the recipe or SKU text, **capped at 60 characters plus an ellipsis**; empty key shows `Unmapped` | gross high to low |
| Channel | `order.channel` | `CHANNEL_LABEL[...]` | gross high to low |
| Type | `carrierType` = type of the carrier row (each order in exactly one group; intake P2-3) | the allowlisted type name or `Other type` | gross high to low |
| State | `stateKey` | static state name or `Other / unknown` | gross high to low |

Gross ties sort by key (plain compare) so output is permutation-stable. More than 200 groups: the first 200 stay and the rest fold into one `All other (n groups)` row that is **not clickable** and whose sums keep the table total tying out. For speed at 20,000 orders, `groupOrders` accumulates gross per key in one pass (Map), sorts keys, then runs `summarizeOrders` only for the 200 shown groups and once for the folded tail.

**Drill.** Clicking a pivot row stores `state.gsel = { dim, key, label }` in memory (DB text lives only in memory). The row button carries only `data-pf-gidx` (integer index into the rendered `view.groups`, bounds-checked; the fold row has none). Clicking the selected row again clears it. Choosing another group-by button clears the drill. A removable crumb `Group: <dimension> <label>` (scope key `group`) clears it. `Clear all` clears the drill, range, custom dates, filters, flag and focus, and keeps the group-by choice (a view mode, like the lens).

**Re-resolve after every rebuild** (data refresh, Sandbox return): if no order in `groupSource` has the drill key, drop the drill and show the info status `The group you had selected is no longer in this scope, so it was cleared.` (same pattern as the open X-Ray, `:1371-1374`).

**Invariants (tests enforce, for every scope):**
- **J1 (the main promise).** The ledger total row equals the profit walk (Penny Bridge: the step-by-step walk from what customers paid to what you kept) on every cent key, **compared as integer cents** (L-7). Also `gross = charges + refunds + tax passthrough`, `net = gross + fees + postage + cogs + residual`, and `net` equals the sum of the journal entries.
- **J2.** Pivot group rows plus the folded row sum to `summarizeOrders(groupSource)` on every cent key, `unitsKept` and `orderCount`; every order is in exactly one group.
- **J3.** With no drill, the pivot total row equals the walk. With a drill, walk and ledger equal the selected group row.
- **J4.** An invalid or unknown filter never changes the scope (scope with it equals scope without it).
- **J5.** Red Flagz counts equal the number of `scoped` orders carrying each flag; a flag's subtotal equals the per-order sum.

---

## 7. New Red Flagz (computed in `buildOrder`, exact rules)

`FLAG_KEYS` order (also push order, so the first three ledger chips are the most severe): `lost, noreconcile, unknowntype, nolabel, drift, taxcostonly, cogsfallback, feesest`. The relative order of the four existing keys is unchanged. `summarizeOrders` builds `flagCounts` **from `FLAG_KEYS`** (a loop), never a literal: `flagCounts[unknownKey]++` on a missing key silently becomes `NaN`. `FLAG_INFO` must have all 8 entries before any order can carry a new flag (the X-Ray dereference at `:1294-1302` is unguarded), which is why commit 1 adds them together.

| Key | Severity | Exact rule | Fixed subtitle |
|---|---|---|---|
| `unknowntype` | critical | any row has `typeKeyOf(r.transaction_type) === 'other'` (non-blank text not in `TYPE_ALLOWLIST`; whitespace-only counts, because the engine treats it as a real unknown type) | `N orders use a type the engine does not know` (singular `1 order uses ...`) |
| `drift` | warning | **every** row has a stored `net_profit` that is not `null`/`undefined`/`''` and is a finite number; `storedNetCents = sum(toCents(net_profit))`; flag when `abs(engineNetCents - storedNetCents) > 5` (constant `DRIFT_TOLERANCE_CENTS`). Orders with no or partial stored values never flag | `Stored net differs from the engine by $X in total. CEO and SIMULATORZ read the stored value` (X = sum of absolute drift) |
| `taxcostonly` | warning | the carrier row has `isCostOnlyItem === true` **and** `taxCollectedCents !== 0` | `$X of sales tax sits on a gift, warranty or other cost-only order` |
| `cogsfallback` | **info** (D-3) | `basis.cogs` is `Live fallback` or `Mixed` | `$X costed at today's recipe price, so past profit can move` |

Ledger chip text (new frozen `FLAG_CHIP` map replacing the inline ternary at `:1079`): `lost Loss`, `noreconcile Gap`, `unknowntype Odd type`, `nolabel No label`, `drift Net drift`, `taxcostonly Tax`, `cogsfallback Live cost`, `feesest Est. fee`. At most 3 chips then `+N`. New `FLAG_INFO` titles: `Order type the engine does not know`, `Stored net differs from the engine`, `Sales tax on a cost-only order`, `Costed at today's recipe price`. `renderFlags` "any problem" excludes `feesest` and `cogsfallback`.

**Expected side effect, tell the owner (not a bug):** `drift` will fire for old orders (ADR D13 counted about 22) **and for every order whose label cost was typed into the ORDER X-RAY Label cost box**, because that box writes only the cost and source and deliberately leaves the stored `net_profit` alone (Master Reference `:538`: "leaves stored `net_profit` to the next webhook update or BACKFILL"). The flag is the system noticing that the stored profit CEO and SIMULATORZ read is stale. Refreshing stored values is not part of this pass.

---

## 8. Ordered micro-commits

**Step gate** (every commit): write the step's tests first (locally), implement, then `npx jest tests/profit-journal.test.js tests/order-postage-entry.test.js`, `npx eslint .` (0 errors, 0 warnings), `node scripts/xss-audit.js`; commit with the semantic prefix. Both test files stay green at every commit. Record the `npm test` baseline count before commit 1. **Batch gate** (end of B2.1 and end of B2.2): `npm test`, `npx eslint .`, `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`, then the **validation swarm** (xss-validator, test-lint-runner, test-guide-generator in parallel). Nothing is pushed or merged before the swarm is clean. Master Reference edits are made in the working tree and are **not** committed per task (CLAUDE.md ledger exemption).

**Test helper (one, reused):** `centsOf(text)` strips `$` and commas and `+`, maps `−` (U+2212) to `-`, and returns an integer number of cents. All DOM equality checks compare `centsOf(cellText)` integers, never raw strings (L-7). Fake timers and `jest.setSystemTime(new Date(2026, 2, 25))` pin "now" in dialog tests.

**Placement rules:** new code stays outside the two Label cost regions guarded by `tests/order-postage-entry.test.js` (section 3). Every new `data-pf-ref` name is unique across the dialog (`collectRefs` `:750-758` keeps one element per name, a duplicate silently overwrites). No new identifier containing "bridge" (L-8).

Boy Scout (one piece of nearby debt): update the stale "Plan:" pointer in the module file header (`:1-16`) to list this plan.

### B2.1 Pure logic and tests (files: module, tests)

**Commit 1 `feat(forensicz): journal fields and four new Red Flagz`**
- Module: `FLAG_INFO` `:132-137`, `FLAG_KEYS`/`FLAG_SET` `:35`, `:41`, new `FLAG_CHIP`, `DRIFT_TOLERANCE_CENTS`; `buildOrder` `:250-374`: the section 6 fields, flags pushed in `FLAG_KEYS` order at `:342-346`; `summarizeOrders` `:380` initializer from `FLAG_KEYS`; chips `:1077-1082` use `FLAG_CHIP` (so the commit is coherent on screen before B2.2); state lookup and `stateKeyOf(row)`. `searchBlob` unchanged (state and province stay out of it).
- Tests (new `describe`): the four flags at their boundaries (stored equals engine, off by 5, off by 6, null, partial, non-numeric stored; `'Mystery'`, `'  '`, null, `''` types; snapshot, fallback, mixed COGS; Gift carrier with tax vs Standard carrier with tax); flag count equals flagged-order count; `flagCounts` has exactly the 8 keys; state table (code, name, case, `D.C.`, `washington-dc`, hostile text, non-US country with a US-looking code, blank country); `leadKey` tie rules; hostile `__proto__` product and a 5000-character recipe; journal still permutation-invariant (`:265-270` pattern); existing tests unchanged.

**Commit 2 `feat(forensicz): search filter parser and matcher`**
- Module: `OPERATOR_MAP`, `QUERY_REASON`, `parseQuery`, `matchOrder`; `filterPre` calls `matchOrder` (plain words keep AND-substring behavior; 4-argument form unchanged); remove the "operators deferred to B2" comment at `:442`.
- Tests: one valid and one invalid case for every filter and alias; comparator and range edges (`net:<0`, `net:>=10.5`, `net:-5..5`, `net:5..-5` invalid, `fees:>5` magnitude, `fees:-5` invalid, `net:1e3`, `net:0x10`, `net:1.234`, `net:99999999999`, `net:<` empty, `units:1.5`, `date:2026-02-30`, `date:2028-02-29` valid, `month:2026-13`, `quarter:2026q5`, `type:giftt`, `state:zz`, `flag:x`); alias parity; `foo:1`, `constructor:x`, `tostring:x` warned and not applied; `__proto__:x` plain; `-type:gift` negation; 9th clause `too_many`; repeated filter ANDs; seeded fuzz of 300 strings from an alphabet of `( ) [ ] \ * + ? { } | ^ $ . : < > = - #` and filter fragments (never throws, every token accounted for, at most 8 clauses); an 80-character worst case parses in under 5 ms; same string returns the memoized object; static self-check still passes.

**Commit 3 `feat(forensicz): quarter and custom date ranges`**
- Module: `rangeBounds`, `isValidDateParts`, `RANGE_KEYS` += `qtd lq custom`, `RANGE_LABEL` += `qtd 'This quarter'`, `lq 'Last quarter'`; `rangeText(state)` helper (custom shows `YYYY-MM-DD to YYYY-MM-DD` built from validated integers) used at `:873`, `:878` and print `:2040`, so a custom range can never print `undefined`. `now` is a parameter everywhere (L-5).
- Tests: injected `NOW` in each quarter, in a leap year, on the first and last day of a quarter, Q1 giving prior-year Q4; custom ranges inclusive of both ends; undated orders excluded; `ytd/d90/d30` results identical to before (existing `:303-344` suite unchanged and green).

**Commit 4 `feat(forensicz): group-by engine and scope resolver`**
- Module: `GROUP_KEYS`, `keyOf`, `groupOrders(orders, idxs, dim)` returning `[{key, label, idxs, sums, fold}]`, the 200-group fold, `resolveScope(orders, spec, now)`.
- Tests: J2 and J3 for all five dimensions including an undated order, a `__proto__` product, a hostile state string, an exchange-chain order (type group by carrier), 250 distinct products (fold row not drillable, totals still tie out). **Property-style identity test:** a test-local seeded generator (mulberry32) builds a 300-order journal (style of `:272-290`), then 200 seeded random specs (random range among all/ytd/d90/d30/qtd/lq/custom with injected `NOW`, random valid filters, random invalid filters, random flag, random dimension, random drill) call the **production** `resolveScope`, `summarizeOrders` and `groupOrders` and assert J1 to J5 for each. Plus 24 named scopes as a readable table (every range, every filter, each of the 8 flags, filter + flag + range together, a drill, an empty result). All cent comparisons are integer comparisons.
- Performance (asserted at 3x budget, value printed): 20,000 orders, filtered `resolveScope` budget 150 ms (assert 450), `groupOrders` budget 100 ms (assert 300).

**Commit 5 `refactor(forensicz): route the dialog through resolveScope`**
- Module: `freshState` `:761-763` gains `from, to, group, gsel, customOpen`; `computeView` `:793-809` reads `now` once and uses `resolveScope`; `flagSub` covers all 8 flags over `scoped`; defensive normalization (`range === 'custom'` with invalid dates becomes `all`); `applyResume` `:1450-1463` and the `resumeState` object in `click_pfOpenSandbox` `:1943-1946` carry `from/to/group/gsel`, each re-validated on resume (range in `RANGE_SET`; custom dates via `isValidDateParts`; `group` in `GROUP_SET`; `gsel.dim === group`, string key of at most 200 characters, label capped); `window.ProfitForensicz` (`:2128-2152`) gains test seams only: `parseQuery, matchOrder, rangeBounds, resolveScope, groupOrders, stateKeyOf, isValidDateParts, FLAG_KEYS, GROUP_KEYS`.
- Tests: the whole existing dialog suite green **unchanged** (proves the refactor); resume carries the new state; a hostile resume object (bad group, bad dates, oversized key) is ignored without throwing.
- **Batch gate for B2.1.** No screen differs from Phase 1 except the new chips, X-Ray flags, print rows and the CSV flags cell.

### B2.2 Controls, pivot panel, delegator, flag list (files: index.html, module, delegator, tests; Reference in working tree)

Markup rules: inside the `PF:BEGIN`/`PF:END` block; styles in the existing `#pfStyles` block `:3731-3949`, scoped `#profitForensiczModal`; no inline handlers; no `id` inside `<template>`; no `position:absolute` structure and no negative margins; every control `min-height: 48px` (8-point grid, `clamp()` where sizes scale); **no new Close buttons and no `x` / `×` / `&times;`** (dialog Close and Close X-Ray stay the only two); no `<a>` elements (the hostile suite forbids them).

**Commit 6 `feat(forensicz): filter hint, cheat sheet, date-range controls and Escape steps`**
- `index.html`: add three buttons to `.pf-ranges` `:3970-3975` (`This quarter` `qtd`, `Last quarter` `lq`, `Custom` `custom`; `data-click="click_pfRange"`, `aria-pressed`; `Custom` also `aria-expanded`/`aria-controls`). After the ranges, a `div.pf-custom[hidden]` (`data-pf-ref="range-panel"`, 100% flex basis) with two visible-labelled `<input type="date">` (`id="pfRangeFrom"` `data-pf-ref="range-from"`, `id="pfRangeTo"` `data-pf-ref="range-to"`, `min="2000-01-01" max="2100-12-31"`), a button `Apply range` (`id="pfRangeApplyBtn"`, `data-click="click_pfRangeApply"`, `data-pf-ref="range-apply"`) and `<p role="status" data-pf-ref="range-msg" hidden>`. After `#pfSearch` `:3977`: `<p class="pf-qhint" role="status" data-pf-ref="qhint" hidden>` (100% basis) and a `<details class="pf-ophelp">` whose `<summary>` (48 px) reads `Search filters` and whose body is static text: the filter table of section 5 in plain words with examples (`<` written as `&lt;`), the notes that repeating a filter narrows, that the `type:` search finds any line type while the Type group uses the main line, that cost filters take positive amounts, and the `net:> 5` space quirk. Placeholder: `Search or filter, for example ebay or net:&lt;0 (press / to jump here)`.
- Module: `renderScopeControls()` called from `renderAll` before `renderCrumbs` (hint line, panel visibility, `aria-expanded`, input values); `click_pfRange` extended (presets set the range and hide the panel; `custom` only toggles the panel and never changes the scope); new `window.click_pfRangeApply` (L-4: read both inputs, static date pattern, calendar check, years 2000-2100, both required, `from <= to`; on any problem show a fixed message in `range-msg`, **change nothing**; on success set `range='custom'`, `from`, `to`, clear the message, `renderAll`); Enter in a date input presses Apply (same pattern as `:1522-1526`); `renderCrumbs` `:857-882` uses `rangeText` and the invalid-filter state; `click_pfRemoveScope`/`SCOPE_KEYS` `:36`, `:1692-1701` and `click_pfClearAll` `:1702-1710` reset range including `from/to` and hide the panel; `openProfitForensicz` `:1603-1608` resets panel, inputs and hint. **Escape ladder (L-3):** `stepBack` `:1480-1491` and `hasStepBack` `:1493` become X-Ray, then custom panel open (close it, focus the `Custom` button), then drill active (commit 7), then search text, then close the dialog; one step per press, `onCancel` `:1543-1547` follows `hasStepBack`. Add `flushSearch()` (applies pending text synchronously) and call it from export, print and Sandbox open. **Pause guard (D-5):** inside `click_pfExportCsv` it goes on the lines **after** the pinned first statement (`:2017`), and the same guard sits at the top of `click_pfPrintPnl`: flush, then if `parsed.invalid.length > 0` call `setStatus('info', 'Fix or remove the highlighted search filter first.', false)`, move focus to the search box and return.
- Delegator: one case `click_pfRangeApply` after `click_pfRetry` `:1648-1650` (guarded `typeof` call, unique label).
- Tests: pins `:505-506` 20 to 21; the hint text for each reason; hostile filter text rendered only as text and in no attribute; custom Apply valid, reversed, blank, 1999, 2101, `2026-02-30`, garbage (jsdom may blank bad strings, so also stub values), every invalid case leaves the scope unchanged and shows the inline message; `Custom` click alone never changes the scope; a preset hides the panel; Enter applies; Escape ladder order with X-Ray open + panel open + search text typed (existing Escape test `:741-775` stays green); export and print pause while a filter is invalid (and focus moves to the search box) and run once fixed; a click inside the 150 ms debounce exports the new scope.

**Commit 7 `feat(forensicz): group-by pivot panel and drill`**
- `index.html`: new `<section class="pf-panel pf-pivot" aria-label="Group by">` between the bridge/flags row (ends `:4044`) and the ledger (`:4046`): fixed heading `GROUP BY` and a one-line explanation; a segmented control (`role="group"`) of six buttons `No grouping / Month / Product / Channel / Type / State` (`data-click="click_pfGroup"`, `data-pf-group` from the allowlist, `aria-pressed`); a message line `data-pf-ref="pivot-msg"` (`role="status"`) for the idle, loading, empty and error texts; a scroll wrapper (`data-pf-ref="pivot-wrap"`) with `<table data-pf-ref="pivot-table">`, a fixed `thead` (Group, Orders, Units, Charges, Refunds, Tax, Gross, Fees, Postage, COGS, Net; plain headers, no sort buttons this pass), `<tbody data-pf-ref="pivot-rows">`, and a `tfoot` total row whose cells carry `data-pf-ptotal`. One new `<template id="pfTplPivotRow">`: `tr.pf-prow` with `th[scope=row] > button.pf-pbtn[data-click="click_pfGroupRow"][data-pf-gidx="0"]` (the keyboard-operable drill control, full width, 48 px) and number cells. Templates go from 3 to 4.
- Module: `collectRefs` adds `tplPivotRow`; **fail-soft** (a missing pivot template or panel never makes `openProfitForensicz` return `false`; keep the guard `:1593` as is); `renderPivot()` called from `renderAll` after `renderFlags` inside its own `try/catch` with a `log(..., true)` on failure; `window.click_pfGroup` (key from `GROUP_SET`; a new dimension clears the drill; `none` hides the table), `window.click_pfGroupRow` (`parseIdx`, bounds against `view.groups`, fold row ignored, toggle), `click_pfRemoveScope` handles `group`, `SCOPE_KEYS` += `group`; crumb `Group: ...` via `textContent`; selected row `aria-pressed="true"`; focus returns to the same row after the re-render; Escape ladder gains the drill step (clear the drill, focus the current group-by button). The pivot never touches `refs.rows`, `refs.table` or `data-pf-total` and uses class `pf-prow` (not `pf-row`), so the ledger's `j`/`k`/arrow keys `:1495-1534` and roving tabindex `:1197-1206` ignore it.
- Delegator: cases `click_pfGroup`, `click_pfGroupRow`.
- Tests: pins `:484` templates 3 to 4 and `:505-506` 21 to 23, `tokens.size >= 22`; static check that `btn-red` appears exactly twice in `PF_BLOCK`; pivot total row equals the walk (no drill) via `centsOf`; drill makes walk and ledger equal the row; the Remove chip restores; every pivot cell versus walk for all five dimensions; `data-pf-gidx` values integers only; hostile product name, hostile province (lands in `Other / unknown`) and a 5000-character recipe (label capped) render as text and appear in no attribute; states: idle, empty (nothing in scope), error (force `groupOrders` to throw: the panel says `Group-by is unavailable. The bridge and ledger are still correct.` and the ledger still renders), loading (no journal yet: `Waiting for the sales ledger...`); a `neogleamz:processed-sales` refresh keeps a still-valid drill and drops a vanished one with the info message; Sandbox round trip keeps range, custom dates, group and drill; Escape ladder includes the drill step.

**Commit 8 `feat(forensicz): eight Red Flagz in the dialog, scoped export name and print`**
- `index.html` flag list `:4036-4041`: four new `li > button.pf-rrow[data-click=click_pfFlag][data-pf-flag][data-pf-sev]` rows in `FLAG_KEYS` order (static markup like the existing four).
- Module: `renderFlags` `:1034-1057` sub text for all 8 (fixed templates, singular/plural) and the all-clear exclusion list; `click_pfFlag` already validates against `FLAG_SET` (now 8). **Export (L-1):** `csvFileName(now, filtered)` `:551-555` gets an optional second argument; `downloadCsv` `:2003-2014` passes `isFilteredScope()` (true when the range is not `all`, or the query text is non-empty, or a flag is selected, or a drill is active; a group-by choice or focus alone does not change which orders are listed, so it does not count). Filtered name: `profit-forensicz-YYYY-MM-DD-filtered.csv`, still passed through the existing `[^A-Za-z0-9._-]` strip. **`CSV_HEADER` and `buildCsv`'s columns are not touched.** `buildPrintBody` `:2036-2081`: the scope line includes the range text, the filter text (as today, via `el`), the flag title and `Group: <dimension> <label>`; when a group-by is active, append a `Group by <dimension>` heading and a pivot table built with `createElement`/`textContent` from `view.groups` (still one `document.write` statement containing `DOMPurify.sanitize(`, still `window.open('', ...)`, still static head + sanitized body).
- Tests: all 8 flags in the dialog (exact count and subtitle text; zero shows `None in this scope`; clicking each scopes the ledger and the totals row equals the walk in cents); all-clear with only `feesest`/`cogsfallback` present; print body includes the pivot table and new scope text with hostile data escaped (extend `:854-877`); **Export CSV:** header still the exact 19 columns, each data row parses to 19 cells, the `flags` cell contains only allowlisted keys, a filter + range + flag + drill scope exports exactly the ledger rows (count equals the count line), the file name is `...-filtered.csv` for any such scope and the plain `profit-forensicz-YYYY-MM-DD.csv` for unfiltered All time (the `:928` pattern still passes), and no state, province, lead-product or `_hash` text appears anywhere in the file.
- **Master Reference (working tree, section 9).** Then the **batch gate for B2.2** plus the manual `git diff` sink review (section 4 item 9).

---

## 9. Master Reference, DOM dictionary and blueprint (same task, working tree)

`tools/SK8Lytz_App_Master_Reference.md` (the Mermaid appears once, `:132-150`; PF nodes `:139-146`; several prose sections are duplicated in the file, for example `:242`/`:376`, `:255`/`:394`, `:291`/`:430`, so edit **both copies** of any changed sentence):
- **Mermaid (L-6, topological integrity; nodes only for the new interactive panels):** under the PROFIT FORENSICZ block add three quoted nodes with no `<`, `>` or `&` in the text:
  - `ProfitForensiczModal --> PF_SearchFilters["Search filters help<br>DOM: pfSearch + Search filters cheat sheet (details)"]`
  - `ProfitForensiczModal --> PF_CustomRange["Custom date range panel<br>DOM: pfRangeFrom, pfRangeTo, pfRangeApplyBtn<br>Btn: Apply range"]`
  - `ProfitForensiczModal --> PF_Pivot["GROUP BY pivot panel<br>DOM: pfTplPivotRow<br>Btns: group-by choices and row drill-in"]`
  Parse or render the diagram once before finishing. Line `:137` (ACTUAL NET) is **not** touched in this pass.
- **Prose (`:594` dialog description and `:657` PROFIT FORENSICZ paragraph):** filter syntax table, date presets, group-by dimensions and drill behavior, the 8 Red Flagz with severities and rules, the Escape ladder, that Export CSV follows the current scope and adds a `-filtered` name suffix, and that Export and Print pause while a filter is invalid.
- **Persistence line (`:242` and `:376`):** add "group-by, custom dates and the drill are also never stored".
- Nomenclature registry: new button words are plain labels, no registry change expected; run `node scripts/nomenclature-audit.js --warn` and report.
- No `## Database Schemas` edit.

---

## 10. Four-state UX, mutex, zero-refresh, persistence, export and label-box interplay

**Four states:**

| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Search filters | Parse is synchronous; the 150 ms debounce keeps the previous scope on screen | Invalid or unknown piece: fixed-text warning line, other pieces still apply, Export and Print pause | `No orders match this scope` plus `Clear all` (existing row); count line `0 of N` | Crumb chip `Search ...`, count line; totals equal the walk |
| Date range / custom panel | n/a (synchronous) | Bad or blank dates: inline message in the panel; previous scope kept | No orders in the range: existing empty row | `Range <from> to <to>` crumb; panel stays open for editing |
| Group-by pivot | Before the journal exists: `Waiting for the sales ledger...`; during a rebuild the shell's existing `aria-busy` applies | A throw inside `renderPivot`: `Group-by is unavailable. The bridge and ledger are still correct.` plus a System Log line; ledger and walk unaffected | Grouping chosen, nothing in scope: `No groups in this scope`; no grouping chosen: `Pick a grouping to see where money is made or lost.` | Group rows plus a total row labelled `All groups` |
| New Red Flagz | `0` until the journal exists | Journal error: existing banner and fallback tiles | `None in this scope` | Count plus subtitle |

**Keyboard and focus:** every new control is a native `<button>`, `<input>` or `<summary>` (Tab, Enter, Space work), with the existing `:focus-visible` outline. **Escape ladder (L-3):** X-Ray, then custom-range panel, then pivot drill, then search/filter text, then close the dialog, one step per press. `j`/`k`/arrows stay ledger-only. No meaning is carried by color alone (`aria-pressed` plus border and text).

**UI mutex:** this pass adds **no database mutation**. Apply range, group, range, flag and drill controls only change in-memory view state and are idempotent, so `window.executeWithButtonAction` is not needed for them. Export CSV keeps its wrapper (`pfExportBtn`, `Export CSV` to `Exporting...` to `Exported!`); the Label cost box keeps its wrappers (`pfLabelSaveBtn`, `pfLabelNoneBtn`). Both unchanged.

**Zero-refresh:** after any ledger mutation the existing chain runs unchanged: `renderSalesTable()`, then `neogleamz:processed-sales` (`sales-module.js` near `:891-898`), then the module listener `:2103-2112`, then `startBuild`, `finishBuild`, `renderAll`. `renderAll` now also runs `renderScopeControls`, `renderPivot` and the drill re-resolve, so a sale edit, type change, Sandbox commit, label-cost save or realtime webhook refreshes the pivot, the hint and all eight flag counts with no page refresh. The date and search input nodes are never replaced (only `hidden`, values and messages change), so typing is never interrupted.

**Preference persistence:** unchanged. `savePrefs` still writes exactly `{ v: 1, lens, sort }`; `loadPrefs` still validates against allowlists. **Not stored:** search text, custom dates, range, group-by, drill, flag (intake P2-11; hub deep links must keep opening All time with no filters). A test asserts the exact stored shape after exercising every new control and that a stored hostile `group` or `from` key is ignored. (If the owner later wants "remember my grouping", the safe form is one optional enum field in the same `v: 1` object; that is a question, not part of this pass.)

**Interaction with Export CSV (now ON; L-1):** export already uses `buildCsv(journal, view.ledger)` (`:2004`), so it exports exactly the orders in the current scope (range, filters, flag, drill). This pass adds only: pause while a filter is invalid, flush of a pending search, and the `-filtered` suffix on the file name when the scope is not plain unfiltered All time. It adds **no column, no row and no PII**: `CSV_HEADER` is untouched (19 columns); state, lead product and group are not exported; no `_hash`, no `engineParts`. The existing `flags` cell can now contain the four new allowlisted flag keys (`|`-joined). Kill switch unchanged (`PF_EXPORT_ENABLED`).

**Interaction with the Label cost box and Prev/Next (L-2):**
- A label save captures its `orderId` and `labelBusy` up front (`saveLabel` `:1843-1924`). Changing range, filters, group, drill or flag while a save is in flight is allowed (those controls are view-only). `renderAll` re-renders the drawer for the same order, which does **not** clear the typed amount or message (`renderLabelSection` resets only when the order id changes, `:1349-1353`) and re-applies the busy disabling (`applyLabelBusy`). The completion message is still shown for that order.
- The open drawer is independent of the scope (`selectedOrder` `:1215-1219`). If a scope change removes the open order from the ledger, the drawer **stays open** and **Prev and Next are both disabled** (existing behavior `:1230-1232`). It closes only if the order leaves the journal (`:1371`). This pass keeps that exactly.
- A label save changes the order's flags (`nolabel` clears; per section 7 `drift` may appear). Group keys (month, product, channel, type, state) do not depend on postage, so a drilled group never loses the order because of a save; the drill is re-resolved by key after the refresh.
- Tests: (1) with a stubbed in-flight save (fake client style of `tests/order-postage-entry.test.js`), change range, apply a filter, pick a group and drill, then assert the typed amount, message, disabled state and open X-Ray survive and Prev/Next are disabled when the order is out of scope; (2) after the save resolves, the message is for the right order and the counts are re-derived. This test lives in `tests/profit-journal.test.js` (the other test file is not edited).

---

## 11. Owner questions (plain English; each default applies if you say nothing)

1. **Cost filters (Q-1, intake P2-1).** Should `fees:>5` mean "fees over $5" (positive amounts) rather than the negative numbers the ledger shows? **Default: yes.** (`net:<0` still means "lost money".)
2. **A filter I typed wrongly (Q-2, intake P2-2).** Ignore the bad piece and show a note, keep the rest working? **Default: yes.** (The alternative, showing nothing until fixed, makes a typo look like an empty business.)
3. **Orders with several kinds of lines (Q-3, intake P2-3).** In the Group by Type table, put each order under the type of its main line so every order is counted once? **Default: yes.** The `type:` search still finds orders by any line type, so the two can differ; the help text says so.
4. **Ship-to state (Q-4, intake P2-4).** Group US states by name and put everything else (other countries, typos) in one "Other / unknown" row? **Default: yes.** Non-US provinces cannot be broken out in this pass.
5. **Quarters (Q-5, intake P2-5).** Calendar quarters (Q1 = Jan to Mar)? **Default: yes.**
6. **Stored profit mismatch (Q-6, intake P2-6).** Flag when the saved profit and the recalculated profit differ by more than 5 cents? **Default: yes.** Expect about 22 old orders (per the earlier audit) and any order whose label cost you typed by hand to show this flag until saved values are refreshed.
7. **Tax on cost-only orders (Q-7, intake P2-7).** Flag only orders whose main line is a gift, warranty or similar and where the customer was charged tax? **Default: yes** (the broader version needs an engine change).
8. **Ship this alone? (Q-8, intake P2-12).** After review and your testing, merge to `main`, then do the STATZ pane and ACTUAL NET work as a second pass? **Default: yes** (this pass only adds things and is easy to undo).
9. **Pause Export and Print while a filter is wrong? (Q-9, new).** **Default: yes**, with the message "Fix or remove the highlighted search filter first."
10. **Remember my grouping? (Q-10, intake P2-11).** **Default: no.** Nothing new is saved; every open starts clean.
11. **"Costed at today's recipe price" is information, not a problem (Q-11, new).** So it does not block the green "No data problems" message. **Default: yes.**
12. **Ask now so the next pass is ready (Q-12, intake P2-10).** When ACTUAL NET is later retired you lose its raw per-line columns (Price R, Subtot, Ship J, Tax K, Out.Bal AY, Total L). OK? **Default: yes.** Not needed for this pass.

---

## 12. ROADMAP (not in this pass)

| Pass | Contents | Files | Notes |
|---|---|---|---|
| **2** (B3.1) | Repoint ORDERZ ACTUAL NET to PROFIT FORENSICZ (new handler `click_openProfitForensicz`); retire legacy `generateReport_statRevenuezGross/Net`; remove `#actual-net-modal` and its 12 delegator case labels | `kpi-reports-module.js`, `index.html`, `system-event-delegator.js`, `tests/profit-journal.test.js` | Needs Q-12. Re-run the caller search before deleting (intake §1.4). Name any compact-walk helper `pfWalk`-style (N4) |
| **3** (B3.2) | STATZ pane compact profit walk (DOM, not Chart.js), monthly trends chart (destroy before repaint), pane repaint on `neogleamz:processed-sales` when visible | `analytics-module.js`, module, `index.html`, tests | Month bars can open the dialog with a `month:` filter now that the filter exists |
| **4** (B3.3) | Delete `renderActualNetList`, `openActualNetModal`, `closeActualNetModal`, `actualNetSort`, `_netSortKey`; remove realtime queue entries; ESLint globals; Mermaid line `:137`; ADR status | `sales-module.js`, `system-realtime-sync.js`, `eslint.config.mjs`, ADR, Reference | **Two touch points the intake plan missed:** `profit-forensicz-module.js:1770` (`repaintAfterLabelSave` lists `renderActualNetList`) and `tests/order-postage-entry.test.js:580` and `:733` (stubs it and asserts it ran after a label save). Both must change in the same pass |
| Later | Pivot column sorting, saved views, OR / negated filters, persisted group-by, real fee sources, Phase 3 items | | Out of scope |

---

## 13. Manual verification steps for the owner (plain English)

Chrome 120 or newer. **Environment:** `http://127.0.0.1:5500` (local) or `https://neogleamz.github.io`, logged in. Nothing below writes to the database.

1. **REVENUEZ, STATZ card:** click the **Net Profit** row. PROFIT FORENSICZ opens on All time with no grouping.
2. **Filters.** In the search box type each of these. After each one, compare the **Net** figure on the ledger's **Total** row with the **Net profit** line of the PENNY BRIDGE; they must match: `net:<0` (only orders that lost money), `type:gift ch:ebay`, `fees:>5`, `month:2026-06`, `state:tx`, and a plain word like `ebay`. Then type `foo:1` and `net:abc`: a note appears under the box saying what was not applied, and the list does not change for that piece. Click **Clear all**.
3. **Dates.** Click **This quarter**, then **Last quarter**. Click **Custom**, type two dates, click **Apply range**. Try the later date first, a blank box, and an impossible date: a short message appears in the Custom panel and the list stays as it was.
4. **Group by.** Click **Month**, **Product**, **Channel**, **Type**, **State**. The **All groups** row at the bottom must equal the PENNY BRIDGE. Click a group row: a **Group** chip appears and the walk, tiles and ledger show only that group; Remove on the chip brings everything back.
5. **Red Flagz.** Eight rows show counts. Click each: the ledger shows exactly those orders. Expect **Stored net differs** on older orders and on any order whose label cost you typed in by hand.
6. **X-Ray and Escape.** Open an order, change the date range or group while it stays open: the X-Ray stays and Prev/Next grey out if that order left the list. Open Custom, drill a group, type some search text, open an X-Ray, then press Escape repeatedly: it closes the X-Ray, then the Custom panel, then the group, then clears the search text, then closes the window. (Do not save a label cost for this test.)
7. **Export CSV** with a filter and a group chosen: the file is named `profit-forensicz-<date>-filtered.csv`, has one row per order in the list (the count line says how many) and the same 19 columns as before. Open it in Notepad: no names, addresses or states. With `net:abc` typed, Export CSV and Print P&L pause with a message.
8. **Print P&L** with a group chosen: the printout shows the scope line and the group table.
9. **Open in Sandbox** from an order, close the Sandbox: the same range, group and chosen row are still set.
10. **Regression:** STATZ hub numbers unchanged; ORDERZ **ACTUAL NET** still opens its old window (untouched in this pass); STATZ pane charts unchanged; Raw Parts On Hand report; the Label Costs row on the STATZ card.
11. **Database check:** none needed (read-only). Optionally confirm the `sales_ledger` row count in Supabase is unchanged.

(`test-guide-generator` produces the formal guide in the CLAUDE.md format at the end of each batch.)

---

## 14. Risks and rollback

- **Riskiest step: commit 5 (route the whole dialog through `resolveScope`)**, because every number on screen reads `view.scope` and the clock source, the drill re-resolve and the resume path change at once. Mitigation: commit 4 proves `resolveScope` in isolation with the property test first; commit 5 must keep the entire existing dialog suite green **unchanged** before any new test is added; then the batch gate and swarm. Runner-up for security risk: commit 2 (parser), covered by the fuzz and self-check tests.
- **Second-order trap:** two test files scan module source text (`tests/profit-journal.test.js:356-360` pins the first statement of `click_pfExportCsv`; `tests/order-postage-entry.test.js:1142-1150` bans patterns in two regions). Mitigations are in section 3 and the commit 6 notes.
- **Cache mix:** GitHub Pages has a short cache and no build hash, so for a few minutes a browser may hold a new `index.html` with the old module or the reverse. New module with old markup is fail-soft (missing panels are skipped). Old module with new markup shows harmless blanks and the new buttons do nothing (the delegator guards each call). A hard refresh fixes it.
- **Rollback:** `git revert` the B2.2 commits then the B2.1 commits in reverse order (8 to 1). No schema, RLS, deploy or stored-data change exists, so nothing else is needed; the preference key is unchanged so no one's saved lens or sort is affected. Working-tree Reference edits are reverted with them.

---

## Files Touched

- assets/js/profit-forensicz-module.js
- assets/js/system-event-delegator.js
- index.html
- tests/profit-journal.test.js
- tools/SK8Lytz_App_Master_Reference.md (working-tree edit; not part of per-task micro-commits)

Must stay green but is **not edited**: `tests/order-postage-entry.test.js` (loads the same dialog markup, module and delegator; its `renderActualNetList` stub belongs to B3.3).

**Batch map (for `/bucketlist` grouping; one implementer, sequential, same files):**
- B2.1: `assets/js/profit-forensicz-module.js`, `tests/profit-journal.test.js`
- B2.2: `index.html`, `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js`, `tests/profit-journal.test.js` (+ Reference working-tree edit)

**May this list grow?** Only if the owner answers Q-7 with the broader tax rule (needs `assets/js/neogleamz-engine.js` and `tests/forensic-engine.test.js`) or if the implementer finds `shipping_country` is not on the rows the browser loads (that is a stop-and-ask about the `loadData` select, not a silent edit). `tools/SK8Lytz_Bucket_List.md` and `CHANGELOG.md` change only at `/wind-down`.
