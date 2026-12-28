# PROFIT FORENSICZ Phase 2 - Batch 5 of 5 (B3.3, LAST): remove the retired Actual Net code, lint names, docs, three small fixes

Branch: `feat/profit-forensicz-phase-2` · Pass 4 (earlier: `docs/plans/feat-profit-forensicz-phase-2-1.md`, `-pass2.md`, `-pass3.md`) · Baseline (read-only, stale line numbers): `docs/plans/feat-profit-forensicz-phase-2.md` §5 B3.3, §9.
Live line numbers come from the 2026-12-28 touch-point map (after B3.2, commit `152cfe7`) and win over the baseline. Client-only batch: no Supabase query was needed, so none was run (any later check is read-only).

## What this batch does (plain English)

- **Deletes the old Actual Net popup code** that B3.1 left behind unused: its open/close/sort/list functions in the sales module, the nine old sort-button cases in the click router, the repaint-list entry and its lookup line in the realtime-sync file, four names in the lint globals list, and two stale mentions in the PROFIT FORENSICZ label-save repaint. The Sandbox Close function stays untouched.
- **Three small PROFIT FORENSICZ fixes** (the owner's ship-review notes): (1) the pivot footer is labelled "All groups (before drill-in)" while a drill is active, on screen and in Print P&L, so it is no longer mistaken for the ledger total; (2) a drilled group that later slips into the "All other" row clears the drill (with an info message) instead of staying active with nothing highlighted; (3) the invalid-filter warning now says Copy summary still works.
- **Docs:** the ADR (`docs/architecture/statz-profit-forensicz.md`) is marked Accepted with Phase 1 and Phase 2 delivered; the Master Reference gets the matching prose edits in a separate `chore(ledger)` commit.
- **Test tidy-up:** the 20,000-order timing test stops using fixed millisecond limits (see Q4).
- No money math changes. Every number still comes from the existing profit journal.

## Type

`[Type: ui]` (footer label, drill handling, hint text), `[Type: numbers]` (parity tests only: the footer still equals the Penny Bridge with no drill; no engine or journal math is edited) and `[Type: tooling]` (lint globals, retired-name static test, timing test). Kits: locked PROFIT FORENSICZ rules (tax out of gross, frozen COGS, per-unit, actual fees) applied as unchanged parity checks.

## Owner decisions (defaults take effect on "proceed" / "defaults")

| # | Question | Default |
|---|---|---|
| B3.3-Q1 | Pivot footer wording while a drill is active | **"All groups (before drill-in)"** on screen and in print; plain "All groups" when no drill. The footer numbers do not change (they sum every group, as the rows above do). |
| B3.3-Q2 | A drilled group that falls into the "All other" row after data changes | **Clear the drill** and show an info message, same message path as a drill that vanished. Text: "The group you had selected is now part of "All other", so it was cleared." (the vanished-group text stays as is). |
| B3.3-Q3 | Invalid-filter hint tail | **"... Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works."** |
| B3.3-Q4 | The open follow-up about the 20,000-order timing test (fixed 450 / 300 ms limits, flaky on a slow machine) | **Fold it in here** (last batch, must be resolved at close). Timings stay printed; the two fixed limits become limits relative to the same run's journal-build time, and the other fixed millisecond limits in the same block become report-only. All count and total checks stay. |

## Global Constraints

- **Vanilla JS only**, `const`/`let` only (no `var`), no new package, CDN library or dependency (no gate).
- **Web Bluetooth:** not relevant. **Layout:** no CSS or layout change (one attribute on an existing `<th>`); no `position:absolute`, no negative margins; no new button, so the 48 px rule is unchanged.
- **XSS:** DOM text only (`textContent`); no new `innerHTML`, `${}` into HTML, `safeHTML` ternary or inline handlers. The PF static self-check (`tests/profit-journal.test.js:558-615`: no `.innerHTML =`, `insertAdjacentHTML`, `outerHTML`, `new RegExp`, `eval`, `Function(`, `var`, `innerText`, `showToast`, `safeHTML`, inline `on*`) must stay green.
- **4-state UX:** not applicable to the deletions or docs. The pivot keeps its existing Loading / Error / Empty / Success states unchanged; only the footer label text and two fixed info/hint strings are new.
- **UI mutex (`executeWithButtonAction`):** not applicable; nothing here writes to the database (the label-save button keeps its existing Save → Saving... → Saved!).
- **Zero-refresh:** `repaintAfterLabelSave` keeps re-invoking `renderSalesTable` and `updateHubStats` (the PF dialog repaints through the `neogleamz:processed-sales` event they trigger); the retired list repaint is dropped. The pivot footer and the drill message are painted by the same `renderAll()` pass as before.
- **Close buttons:** unchanged; no "X" glyphs.
- **RLS:** none. No query, table, view, policy or grant is touched. Website objects only; no SK8Lytz phone app object; the shared sign-up path is not touched.

## Security (public-repo wording)

1. **Retired list code goes away:** it built markup from database text and added per-row listeners. Deleting it shrinks the XSS surface; no replacement code is added. The older review note about this code is resolved by deletion.
2. **New strings are fixed text:** the footer label constants, the folded-group message and the hint tail contain no database text. The hint still echoes the user's own filter tokens through `textContent` (unchanged). No new attribute carries data (`data-pf-ref="pivot-foot-label"` is a fixed name).
3. **Gate:** `node scripts/xss-audit.js` must stay at the current 2 advisory findings outside this batch (0 in `sales-module.js` and `profit-forensicz-module.js`), plus a manual read of `git diff` for every touched JS file (SAFE / GUARDED / UNGUARDED per sink).
4. **Neutral wording:** the ADR and Master Reference describe the retired items by category ("retired", "removed"), never as open weaknesses.

## Review Focus (riskiest first)

1. **Deletion boundaries in `sales-module.js`:** `closeMathSimulator` (`:1217-1224`, ends with the `neogleamz:sandbox-closed` dispatch) and `initMathSimulator`, the reconciliation block ending `:1818` and the FORCE SYNC block from `:2016` must be byte-identical; spacing between the neighbours stays tidy.
2. **Drill-into-fold logic:** the small ranking helper extracted from `groupOrders` must leave `groupOrders` output unchanged (all existing pivot tests), and `reresolveDrill` must keep a drill whose group is still among the first 200 rows.
3. **Footer label and numbers:** screen and print agree; with no drill the footer still equals the walk to the cent for all five groupings; with a drill the footer equals the sum of the pivot rows.
4. **Realtime pairing:** the repaint-list entry and its lookup branch leave together (`tests/realtime-sync.test.js:619-629` requires every listed name to have a branch); `renderSimulatorOrder` and `renderCeoTerminal` stay.
5. **Pinned test strings and timing test:** hint text pinned in three places; the timing test must not lose its count/total assertions.

## Files Touched

- assets/js/sales-module.js
- assets/js/system-event-delegator.js
- assets/js/system-realtime-sync.js
- eslint.config.mjs
- assets/js/profit-forensicz-module.js
- index.html
- tests/profit-journal.test.js
- tests/order-postage-entry.test.js
- tests/retired-actual-net.test.js (new; static scan plus the `closeMathSimulator` behaviour check)
- docs/architecture/statz-profit-forensicz.md
- (separate `chore(ledger)` commit by the dispatcher) tools/SK8Lytz_App_Master_Reference.md

Suggested parallel groups (disjoint files): **A** = sales-module, delegator, realtime-sync, eslint, `tests/retired-actual-net.test.js`, `tests/order-postage-entry.test.js`; **B** = PF module, `index.html`, `tests/profit-journal.test.js`; **C** = the ADR. The `order-postage-entry` assertion turns green only once group B's PF edit lands, so run the combined gate after both. Not touched: `analytics-module.js`, `kpi-reports-module.js`, `neogleamz-engine.js`, `tests/csp-policy.test.js` (no script added).

## Implementation Steps

Implementers do not commit; the dispatcher makes the commits after validation (code batch with `refactor(sales):` / `chore(lint):` / `fix(forensicz):` / `docs(forensicz):` messages, then the ledger commit). Edit each file **bottom-up** so the line numbers below stay valid. Test-first applies here as good practice (no `*-engine.js` file is touched).

### Step 0 - Read-only re-checks
- `Grep` `actualNet|ActualNet|_netSortKey|net-modal|net-child` over `assets/`, `index.html`, `eslint.config.mjs`: expected hits only at the lines listed in Steps 3-7 (sales-module, delegator, realtime-sync, eslint, PF `:2687/:2689`). Anything else: STOP and report.
- `Read` `sales-module.js:1192-1230` and `:1814-1822` and `:2008-2020` and confirm the boundaries before deleting.
- `Read` `tests/profit-journal.test.js:1596-1604` (existing absence checks stay as they are).
- `Read` the helpers `p2Rows`, `groupBtn`, `pivotButtons`, `crumbText`, `rowsShown`, `ref`, the clipboard stub used by the Copy summary tests, and `groupLabel` (`profit-forensicz-module.js:922`) before writing new cases.

### Step 1 - Tests first (expect red, then green)

**1a. `tests/retired-actual-net.test.js` (new, `@jest-environment jsdom`)**
1. Static scan: read `index.html`, every file under `assets/` (text files), and `eslint.config.mjs`; assert none contains `actualNet`, `ActualNet`, `_netSortKey`, `net-modal` or `net-child`. Report the matching file names in the failure message. Allow nothing (tests, docs and the ledger are not scanned).
2. The delegator source has no `click_actualNetSort_` and still has `click_closeMathSimulator`, `click_commitSimToLedger`, `click_openLtvModal`; the realtime-sync repaint list still has `renderSimulatorOrder` and `renderCeoTerminal`.
3. `closeMathSimulator` still dispatches `neogleamz:sandbox-closed`: slice the function source from `function closeMathSimulator` up to `function initMathSimulator`, run it with stubs for `renderSalesTable` and `filterSales`, a listener on `window`, and assert the event fires once, after both stubs ran.

**1b. `tests/order-postage-entry.test.js`:** delete the stub line `:580`. At `:733` replace `expect(window.renderActualNetList).toHaveBeenCalled();` with a local spy: before the Save click (near `:718`) set `const retired = jest.fn(); window.renderActualNetList = retired;` and at `:733` assert `expect(retired).not.toHaveBeenCalled(); delete window.renderActualNetList;`. Keep `:732` (`renderSalesTable`) and `:734` (`updateHubStats`).

**1c. `tests/profit-journal.test.js` (edit bottom-up)**
1. Stub cleanup in the label-save block: remove `actual: window.renderActualNetList,` (`:3140`), `window.renderActualNetList = saved.actual;` (`:3148`) and `window.renderActualNetList = jest.fn();` (`:3178`).
2. Print test `:2978-3001`: line `:2996` becomes `toContain('All groups (before drill-in)')`; add a second print case with no drill: written text contains `All groups` and not `before drill-in`.
3. New cases next to `:2799`: (a) with a drill (channel > eBay) the footer `th[data-pf-ref="pivot-foot-label"]` text is `All groups (before drill-in)` and the footer cents equal the sum of the pivot rows; clearing the drill (click the row again) gives `All groups` and the footer equals the walk (use `ptotalCents` / `walkCents`); (b) the label never contains markup (hostile product name fixture from `:2982`).
4. New fold case next to `:2861`: 250 products (`'Recipe ' + padStart(3)`, gross `10 + i`), open the dialog, group by Product, drill into `Recipe 050` (rank 200, still shown); re-render with the same data: drill kept and highlighted. Then lower that recipe's price so it ranks below 200 and re-render via `window.__renderSalesTableForTest()`: no `Group:` chip, status is the info message from Q2 (`textContent` exact), all orders shown, totals equal the walk. A second case drills a group that stays in the first 200 after a data change: drill kept. The existing vanished-group test (`:2861-2877`) stays pinned to its old text.
5. Hint text: update the pinned strings `:2717` and `:2723` to end `... Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.`; `:2725` (regex `; and 2 more\. Other filters still apply`) and `:2730`, `:2734` stay valid. Add: with an invalid filter typed and an order open in the X-Ray, `click_pfCopySummary` still writes to the clipboard stub while Export and Print are paused.
6. Timing tests (`:1246-1308`): in the first test make `ms91` and `ms20k` report-only (keep `console.log`), and change `msSearch` to `<= Math.max(ms20k, 200)`. In the Phase 2 test measure `msBuild` around `buildProfitJournal`, keep the log line, and assert `msScope <= Math.max(msBuild, 200)` and `msGroup <= Math.max(msBuild, 200)`; rename both titles so they no longer quote millisecond limits. Keep every `toHaveLength` / `toBe` total check.

Verify (red first): `npx jest tests/retired-actual-net.test.js tests/order-postage-entry.test.js tests/profit-journal.test.js` fails for the new cases (static scan, retired-spy, footer label, fold, hint, print) before Steps 2-7; all green after. The timing test is checked by running it three times in a row.

### Step 2 - `docs/architecture/statz-profit-forensicz.md` (bottom-up; no code)
1. After the rollback paragraph (`:385`) add `### 4.5 Phase 2 delivered (2026-12-28)`: operators and filters; group-by pivots (Month / Product / Channel / Type / State, 200-group fold, drill-in); quarters and custom ranges; 8 Red Flagz; STATZ pane Profit Bridge card and monthly Gross vs Net bars; ACTUAL NET repointed to the dialog; the old popup and the legacy Gross/Net generators retired; the three ship-review refinements (footer label, drill into the fold, hint tail). Commits `283261a` (merged `48a0e5c`), `6c27e52`, `c1f77b7`, `152cfe7`, plus this batch. State that Q-E and the payout cleanup are already recorded closed in §4.2 item 5 and §4.4 rows 2-3 (`:363`, `:381-382`); no edit there.
2. `:383`: `profit-forensicz-module.js:25` -> `:27` (live `PF_EXPORT_ENABLED`).
3. Phasing `:351-355`: mark Phase 2 bullets "(delivered 2026-12-28)"; for the DR-4 bullet write "see the 2026-12-27 update in DR-4" (real Shopify fees delivered by `feat/profit-numbers-fix`; do not restate more).
4. `:328` (DR-9): "Phase 2 repoints ... and retires it" -> "Phase 2 repointed ACTUAL NET here and retired it (2026-12-28)".
5. After `:243` add one note: "Update 2026-12-28: the retired Actual Net list code cited above was removed in Phase 2; the items tied to it are resolved by that removal." Neutral; no new detail; leave the history lines as written.
6. `:173`: past tense ("Phase 2 added ... and removed `ActualNetModal`"). `:152`, `:153`: append "(delivered in Phase 2)" to the ACTUAL NET and waterfall clauses.
7. `:3`: status becomes `Accepted; Phase 1 and Phase 2 delivered (2026-12-28)`; keep the rest of the line.

Verify: `Grep` the ADR for `Proposed (awaiting` returns nothing; `npx jest tests/claude-config.test.js` (docs tests, if any, stay green).

### Step 3 - `assets/js/profit-forensicz-module.js` (bottom-up)
1. **Print footer `:3028-3029`:** `td(view.drill ? PIVOT_FOOT_DRILL_LABEL : PIVOT_FOOT_LABEL, false)`.
2. **`repaintAfterLabelSave` `:2687-2689`:** comment ends "... hub cards, PF dialog." (drop "Actual Net list"); list becomes `['renderSalesTable', 'updateHubStats']`. Leave the caller `:2758`.
3. **`renderAll` `:2152` / `:2162`:** `drillDropped` is now `false`, `'gone'` or `'folded'`; the info message is `DRILL_FOLDED_TEXT` for `'folded'`, else the existing text (unchanged).
4. **Footer label `:1822-1826`:** before computing totals, `if (refs['pivot-foot-label']) refs['pivot-foot-label'].textContent = view.drill ? PIVOT_FOOT_DRILL_LABEL : PIVOT_FOOT_LABEL;` (totals stay `summarizeOrders(journal.orders, view.groupSource)`).
5. **Hint tail `:1731`:** `'. Other filters still apply. Export and Print are paused until this is fixed; Copy summary still works.'`
6. **`reresolveDrill` `:1371-1378`:** replace the loop with `const ranked = rankGroups(orders, view.groupSource, dim); if (ranked.slice(0, PIVOT_MAX_GROUPS).some(g => g.key === key)) return false;` then `const folded = ranked.some(g => g.key === key);` clear `state.gsel`, `computeView()`, `return folded ? 'folded' : 'gone';`. Update the doc comment.
7. **`groupOrders` `:937-971`:** move the first half (map build plus sort, `:939-959`) into a new function `rankGroups(orders, idxs, dim)` placed just above (returns the sorted group list; `[]` for an invalid or `none` dimension); `groupOrders` calls it and keeps the shown/fold part unchanged. Output must be identical.
8. **Constants after `:47`:** `PIVOT_FOOT_LABEL = 'All groups'`, `PIVOT_FOOT_DRILL_LABEL = 'All groups (before drill-in)'`, `DRILL_FOLDED_TEXT = 'The group you had selected is now part of "All other", so it was cleared.'`.

Verify: `npx jest tests/profit-journal.test.js tests/order-postage-entry.test.js`; `npx eslint assets/js/profit-forensicz-module.js`.

### Step 4 - `index.html`
`:4176` -> `<th scope="row" data-pf-ref="pivot-foot-label">All groups</th>` (static default text stays). Nothing else; the automatic version-stamp bump on commit is not edited by hand.
Verify: `npx jest tests/csp-policy.test.js tests/profit-journal.test.js`; `Grep` `actualNet|net-modal|net-child` in `index.html` returns nothing.

### Step 5 - `eslint.config.mjs` (bottom-up)
Remove only `:230 "renderActualNetList"`, `:195 "openActualNetModal"`, `:111 "closeActualNetModal"`, `:68 "actualNetSort"`. Keep `:117 "closeMathSimulator"`. Verify: `npx eslint .` (0 errors, 0 warnings; no new `no-undef`).

### Step 6 - `assets/js/system-realtime-sync.js` (bottom-up)
Remove the resolver branch `:593` and the list entry `:40` (`'renderActualNetList',`) together. The comment `:35-36` does not name the retired function (confirmed live), so it needs no edit. Verify: `npx jest tests/realtime-sync.test.js`.

### Step 7 - `assets/js/system-event-delegator.js`
Delete the nine `click_actualNetSort_*` cases `:638-664` (`o d g a c s t f n`, three lines each, last `break;` at `:664`). Keep `:632-637` and `:665-667` (`click_openLtvModal`). Verify: `npx eslint assets/js/system-event-delegator.js`; `npx jest tests/retired-actual-net.test.js`.

### Step 8 - `assets/js/sales-module.js` (bottom-up)
1. Delete `:1819-2015`: the two blank lines, `actualNetSort` (`:1821-1829`), `renderActualNetList` (`:1831-2013`, including its AbortController and listeners) and the two blank lines after it, leaving exactly one blank line before `// --- FORCE SYNC MODAL LOGIC ---` (`:2016`). Line `:1818` (`}` of the reconciliation block) and `:2016` onward stay byte-identical.
2. Delete `:1196-1215`: the blank line, `// --- ACTUAL NET MODAL LOGIC ---`, `window._netSortKey`, `openActualNetModal` and `closeActualNetModal`, keeping one blank line between `:1195` and `closeMathSimulator` (`:1217-1224`, byte-identical, including its last-line dispatch and comment).
Verify: `npx eslint assets/js/sales-module.js` (no new unused-variable warnings from helpers only the deleted list used; if one appears in a touched file, report it); `npx jest tests/retired-actual-net.test.js tests/ledger-backfill.test.js tests/fee-source-contract.test.js`; re-run the Step 0 `Grep`: only the PF comment hit (already fixed in Step 3) and no other hit may remain.

### Step 9 - Master Reference (separate `chore(ledger)` commit by the dispatcher, after the code commit)
Run the ledger hydration gate first (`git fetch origin main` + `git merge origin/main`, re-read). Edit `tools/SK8Lytz_App_Master_Reference.md` (edit both copies of any section that appears twice): (a) `:678` PF prose: drop `renderActualNetList` from the after-save list; replace "the "All groups" total equals the Penny Bridge" with "the "All groups" total equals the Penny Bridge when no drill is active; with a drill it is labelled "All groups (before drill-in)" (screen and print) because it still sums every group"; say a drill whose group moves into "All other" is cleared with an info message; add that Copy summary stays available while a filter is invalid; (b) ORDERZ pane note near `:739-741`: "The ACTUAL NET header button opens PROFIT FORENSICZ on the Net Profit lens (the old popup was retired)". No Mermaid change (see UI Topology). Verify: `Grep` the Reference for `renderActualNetList` and `ActualNetModal` returns nothing.

### Step 10 - Gate (after steps 1-8)
- `npm test` (baseline 3358 plus the new cases, all green; timing test run three times); `npx eslint .` (0 errors, 0 warnings).
- `node scripts/xss-audit.js` -> still the 2 advisory findings outside this batch, 0 new; manual `git diff` sink read.
- `node scripts/nomenclature-audit.js --warn`: NEW findings drop by 6 (10 -> 4: the 3 older production-module ones and the 1 accepted analytics pane id plus the 0 retired-id ghosts). Any other change: report.
- Repo re-grep for the five retired tokens over `index.html`, `assets/`, `eslint.config.mjs`: empty.
- Final validation swarm per CLAUDE.md (xss-validator, test-lint-runner, test-guide-generator).

### Manual / browser checks (Claude runs the read-only ones in Playwright; the owner logs in)
- **[READ-ONLY]** REVENUEZ -> ORDERZ: click **ACTUAL NET**: PROFIT FORENSICZ opens on Net Profit; **Close** works; Sandbox open and Close still return correctly (Math Simulator Close fires the resume).
- **[READ-ONLY]** PROFIT FORENSICZ -> GROUP BY -> Channel: footer says "All groups"; click a channel row: footer says "All groups (before drill-in)" and the Group chip shows; click again: back to "All groups" and the footer equals the Penny Bridge. **Print P&L** with a drill shows the same label (stub or inspect the preview).
- **[READ-ONLY]** Type `foo:1` in the search box: the warning now ends with "Copy summary still works"; open an order's X-Ray and press **Copy summary** while the filter is invalid: it still copies.
- **[WRITES DB, optional, owner only]** None required; the folded-group case is covered by tests (250 groups is not available in live data).
- Database verification: none (no writes).

## Deploys & Owner Approvals

No database changes, deploys or data writes. (Client-only: no SQL file, no edge function, no production data write. Ships with the normal `/ship-it` merge of the whole branch after this batch.) Your proceed approves: the code and ADR changes above, the new test file, and the separate Master Reference `chore(ledger)` commit.

## UI Topology

None. This batch removes no live button or modal: the old Actual Net popup node was already removed from the Mermaid diagram in B3.1 (the dispatcher's Step 9 check: `Grep` for `ActualNetModal` in the Master Reference returns nothing; if a node remains, delete it and keep the `RV_Bridge -->|Btn: ACTUAL NET| ProfitForensiczModal` edge). The footer label is text on an existing element; no element is added, moved or removed. (`docs/diagram-1.svg` is a picture, not the blueprint; see Out-of-scope findings.)

## Database Changes

None. No tables, columns, RLS or grants; no Master Reference `## Database Schemas` change. Rollback SQL: not applicable. Rollback = `git revert` of the B3.3 code commit and of its separate ledger commit. B3.1 can only be reverted after this batch is reverted first (the deleted functions come back with it).

## Out-of-scope findings

All website scope. Final tags (2026-12-28):
- Open ledger note: timing test with fixed 450 / 300 ms limits can fail on a slow machine → ✅ Fixed in this batch (relative limits, report-only timings)
- Open ledger note: remove the nine old sort-button router cases with their last emitter, and confirm the 6 temporary naming-audit warnings are gone → ✅ Fixed in this batch (0 ghost-id findings)
- Ship-review minors: footer label under a drill, drill that folds into "All other", hint tail about Copy summary → ✅ Fixed in this batch
- ADR and Master Reference describe Phase 2 as pending or still list the retired popup → ✅ Fixed in this batch (ADR in the code commit, Master Reference in the ledger commit)
- Minor older doc and diagram drift, a typedef name, an older naming-audit hit, ADR touch-map line drift → 🚫 No task: below threshold

## Follow-ups

- Older naming-audit hits in another module and the real STATZ pane element id (present before this batch) → 🚫 No task: below threshold
- An extra grouping pass runs per render while a drill is active (about 15 ms at 20,000 orders, not measurable at real sizes) → 🚫 No task: below threshold
- The drill-folds-into-"All other" path needs more than 200 groups, so it is covered by tests only → 🚫 No task: by design
- The Sandbox window's close button reads CLOSE in capitals (older markup) → 🚫 No task: below threshold

## Validation evidence

- Tests first: group A 4 red → green; group B 11 red → green. Full suite 67/67 suites, 3368/3368 tests. ESLint 0 errors, 0 warnings.
- XSS audit: 2 advisory findings before and after (outside this batch), 0 new; the retired list's template code is removed; new PF writes are text-only constants.
- Nomenclature audit: NEW findings 10 → 4 (all older or accepted); 0 ghost-id findings.
- Repo grep: no retired names left in index.html, assets/ or the lint config.
- Browser walkthrough (local, owner logged in): ACTUAL NET opens PROFIT FORENSICZ; Group by Channel footer reads "All groups"; drilling eBay switches it to "All groups (before drill-in)" (footer $4,008.00, bridge $783.91); un-drilling restores "All groups" and footer equals the bridge; typing foo:1 shows the hint ending "; Copy summary still works."; Close returns focus to ACTUAL NET; SANDBOX NET open and CLOSE redraws the 94-row table and fires the sandbox-closed signal once; retired functions and element absent; only the expected local-server console notice.
