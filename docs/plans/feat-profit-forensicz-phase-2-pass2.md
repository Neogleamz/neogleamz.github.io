# PROFIT FORENSICZ Phase 2 - Batch 3 of 5 (B3.1): Repoint ACTUAL NET and retire the legacy generators

Branch: `feat/profit-forensicz-phase-2` · Pass 2 (pass 1 = `docs/plans/feat-profit-forensicz-phase-2-1.md`) · Baseline (read-only): `docs/plans/feat-profit-forensicz-phase-2.md` §1.2-1.4, §3.2, §5 B3.1, §6-§9.
Live line numbers below come from the 2026-12-27 touch-point map and win over the baseline's older numbers. Client-only batch: no Supabase query was needed, so none was run (any later check is read-only).

## What this batch does (plain English)

- The ORDERZ **ACTUAL NET** button stops opening the old "Actual Net" popup and opens **PROFIT FORENSICZ** on the Net Profit lens instead (same label, same place).
- The old popup's markup and its open/close/search button wiring are deleted.
- The two old Gross and Net KPI report generators are deleted. If PROFIT FORENSICZ cannot open (very old browser), the five STATZ profit rows show one plain message instead of the old "under construction" text.
- The profit math (engine, journal, dialog) is not touched. The numbers the owner sees do not change.

## Type

`[Type: ui]` (button repoint, markup removal, fallback message) and `[Type: numbers]` (kit: STATZ / PROFIT FORENSICZ locked rules - tax out of gross, frozen COGS, per-unit, actual fees). **No engine math changes in this batch**; the numbers kit is applied as a regression guard: the existing hub-parity and bridge tests must stay green and are re-run in the gate.

## Owner decisions (defaults take effect on "proceed" / "defaults")

| # | Question | Default |
|---|---|---|
| B3.1-Q1 | The dialog opener has no `focus` option today (B3.2 adds focus/range/query). Should B3.1's button handler pass `focus`? | **No.** The handler validates `data-pf-lens` only (frozen set `gross net roc unit cogs`, unknown -> `net`) and passes `{ lens, trigger: el }`. The PROFIT FORENSICZ module is not edited in B3.1; B3.2 extends both together. |
| B3.1-Q2 | One shared "unavailable" message for the ORDERZ button and the five STATZ rows? | **Yes:** "PROFIT FORENSICZ is unavailable in this browser. Use Chrome 120 or newer." ORDERZ button shows it as an error toast (`window.showToast(msg, 'error')`); the five STATZ rows write it into the KPI report window with `textContent`, synchronously (not in the 50 ms timer, not via the `default` template). |
| B3.1-Q3 | Remove the nine `click_actualNetSort_*` delegator cases now? | **No.** The sales module still emits those nine tokens in JS strings until B3.3 deletes the old list builder; removing the cases now would make the nomenclature audit report a CRITICAL "emitter with no case" (rule N2_DEAD_EMITTER). B3.1 removes only `click_openActualNetModal`, `click_closeActualNetModal`, `input_actualNetSearch` (their only emitters are in the markup being deleted). The nine sort cases move to B3.3 together with their emitter (see Out-of-scope findings). Gate runs `node scripts/nomenclature-audit.js --warn` and requires 0 new findings. |
| B3.1-Q4 | ORDERZ button: label/position/style unchanged, add `aria-haspopup="dialog"`? | **Yes.** (Its existing 26 px header-bar height is kept; it is an existing header action, not a new control.) |
| B3.1-Q5 | Where does the new `click_openProfitForensicz` delegator case go? | **Next to `click_openKPIReport`** (`system-event-delegator.js:131-133`), passing `el`. |
| B3.1-Q6 | The Mermaid blueprint edge `RV_Bridge --> ActualNetModal` (Reference `:144`): change it now? The modal markup disappears in this batch, and CLAUDE.md requires the blueprint update in the same task. | **Yes, in this batch's separate `chore(ledger)` commit** (not mixed with code; the pre-commit hook enforces that). Only the Mermaid edge and the PROFIT FORENSICZ node label are edited. The Reference prose at `:676` and the rest of the Reference move with B3.3. |

## Global Constraints

- **Vanilla JS only**, `const`/`let` only (no `var`), no new package or CDN library (no dependency gate triggered).
- **Web Bluetooth only:** not relevant to this batch.
- **Layout:** Flexbox only; no `position:absolute` hacks and no negative margins are added (the retired overlay used absolute positioning, so its removal is a net improvement). The ORDERZ button keeps its existing inline style (Q4). 48 px tap zones: no new control is added; the PROFIT FORENSICZ dialog's own buttons are unchanged.
- **XSS:** see Security below. No `innerHTML` with data, no `${}` into HTML, no `safeHTML` ternary.
- **4-state UX:** see table below.
- **UI mutex (`window.executeWithButtonAction`): not applicable.** The ORDERZ button and fallback only open a dialog or show text; there is no database mutation, so there is nothing to double-submit and no Save -> Saving... -> Saved! label.
- **Zero-refresh: not applicable.** Nothing is written, so no render function needs re-invoking. (The PF dialog already re-renders itself on `neogleamz:processed-sales`; B3.1 does not change that.) The retired list's realtime hook becomes inert (it returns early when its container is absent) until B3.3 deletes it.
- **Close buttons:** the PF dialog keeps its existing explicit **Close** button; the legacy KPI report window keeps its existing **CLOSE** button (`click_closeKPIReport`). No "X" glyphs added.
- **RLS:** none. No query, table, view or policy is touched. Website objects only; no SK8Lytz phone app object is involved and the shared sign-up path is not touched.

## Security (XSS and public-repo wording)

1. New fallback and handler write the message with `textContent` only; the message is a static string constant. The row's own label text is **not** read or echoed (the title is the static word "PROFIT FORENSICZ"), so hostile text in the row cannot reach the window.
2. Follow the CLAUDE.md allowed patterns only; do not add any new HTML string, `insertAdjacentHTML`, `outerHTML` or `document.write`.
3. Attributes read by the new handler are enum keys only: `data-pf-lens` is checked with a frozen `Set` `.has()` (never `in`, never bracket lookup on user text); unknown -> `net`. No order id, SKU or DB text is placed in any attribute.
4. Removing the two Gross/Net generators simplifies the legacy report window; describe it as a retirement only, not as a security fix.
5. Removing the popup markup removes static markup only and no inline handlers; the existing CSP test (`on*` attributes, `javascript:` URLs) must still pass.
6. The PF module self-check test forbids `showToast` / `window.safeHTML` inside `profit-forensicz-module.js`; the toast therefore lives only in `kpi-reports-module.js`.
7. Gate: `node scripts/xss-audit.js` (0 new), plus a manual read of `git diff` for the 4 files (SAFE/GUARDED/UNGUARDED per sink; any UNGUARDED with data = Critical).

## 4-state UX

| Surface | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| ORDERZ ACTUAL NET | Dialog opens at once; its own Loading state applies | Module missing, dialog unsupported (returns `false`) or throws: error toast with the shared message, `sysLog` with the error text only; no dead click, no throw | Dialog's own Empty state | Dialog opens on Net Profit, All time |
| STATZ five profit rows | Same as today | Shared message in the KPI report window (title "PROFIT FORENSICZ", body message) via `textContent`; never "under construction" | n/a | Dialog opens on the row's lens (unchanged) |

## Review Focus (riskiest first)

1. **Delegator vs nomenclature audit:** removing exactly three cases (not the nine sort cases) and adding one; run the audit and confirm 0 new findings (a wrong removal is CRITICAL).
2. **Fallback correctness:** the five STATZ ids must show the message synchronously via `textContent`, must not reach the 50 ms timer/`default` template, and must not break `statRevenuezRaw`/`statRevenuezBuilt` or prototype-key ids (`constructor`, `__proto__`), which keep the legacy path.
3. **Markup removal balance:** deleting `index.html:3493-3542` must leave the next block (`<!-- Math Simulator Modal -->`, `:3544`) and the surrounding `div` nesting intact; the CSP/script-order tests and the PF dialog must still load.
4. **Exact-args compatibility:** `openProfitForensicz` must still be called with exactly `{ lens, trigger }` from the KPI rows (`tests/profit-journal.test.js:1377-1384`) and from the new button (no `focus` key yet).
5. **Focus return and numbers:** Close on the PF dialog returns focus to the ACTUAL NET button (PF module `:2301-2303`); the dialog's Net Profit All-time total is unchanged (numbers-kit regression).

## Files Touched

- assets/js/kpi-reports-module.js
- index.html
- assets/js/system-event-delegator.js
- tests/profit-journal.test.js
- (separate `chore(ledger)` commit, not part of the code batch) tools/SK8Lytz_App_Master_Reference.md - Mermaid lines `:144` and `:146` only

Not touched in B3.1: `assets/js/profit-forensicz-module.js`, `assets/js/sales-module.js`, `assets/js/system-realtime-sync.js`, `eslint.config.mjs` (B3.2 / B3.3).

## Implementation Steps

Order: tests first (red), then code (green). Test-first is applied as good practice even though none of the touched JS files is a `*-engine.js` file. Implementers do not commit; the dispatcher makes one commit after validation. Edit each file **bottom-up** so the pre-edit line numbers below stay valid.

### Step 0 - Caller re-check (read-only)
- `Grep` for `generateReport_statRevenuezGross|generateReport_statRevenuezNet` over `assets/`, `index.html`, `tests/`, `scripts/` (not docs). Expected before the edits: definitions (`kpi-reports-module.js:431`, `:452`), switch cases (`:67`, `:68`), and the probe at `tests/profit-journal.test.js:1399` (replaced in step 1). Anything else: STOP and report.

### Step 1 - `tests/profit-journal.test.js` (write first, expect red)
Replace the legacy probe test at `:1397-1406` and add a new `describe('B3.1 ACTUAL NET repoint and retired legacy popup', ...)` after the routing describe (`:1345-1406`). In its `beforeAll`, `require('../assets/js/kpi-reports-module.js')` explicitly (the earlier describe also requires it at `:1350`, but do not depend on ordering). Add a module-level const near `:15-19`: `ACTUAL_NET_BTN` from `INDEX_HTML.match(/<button[^>]*data-pf-lens="net"[^>]*>ACTUAL NET<\/button>/)` (assert non-null, so tests fail red until the button is repointed).

Cases (use a stub `window.showToast = jest.fn()` set and removed in `afterEach`; restore any deleted `window.openProfitForensicz`):
1. **ORDERZ token resolves:** the ACTUAL NET button carries `data-click="click_openProfitForensicz"`; `DELEGATOR_SRC` contains `case 'click_openProfitForensicz':`; `typeof window.click_openProfitForensicz === 'function'`.
2. **Click opens the dialog (through the real delegator):** insert the button markup taken from `index.html`, click it, expect the `openProfitForensicz` spy called with exactly `{ lens: 'net', trigger: <that button> }` and `#profitForensiczModal` has `open`; no `focus` key.
3. **Bad `data-pf-lens` ignored:** values `'bogus'`, `''`, `'__proto__'`, `'constructor'`, `'GROSS'` give `lens: 'net'` and no throw. A valid `data-pf-lens="roc"` passes `roc`. A stray `data-pf-focus="charges"` is ignored (not passed) in B3.1.
4. **Unavailable paths -> toast, no throw:** (a) `delete window.openProfitForensicz`, (b) spy `mockReturnValue(false)`, (c) spy `mockImplementation(() => { throw new Error('x'); })`; in each, clicking the button calls `window.showToast` once with `('PROFIT FORENSICZ is unavailable in this browser. Use Chrome 120 or newer.', 'error')` and does not throw; (c) also logs through `window.sysLog`. With `window.showToast` removed, the handler still does not throw.
5. **Five PF ids fallback text (replaces the legacy probe):** for each of the five ids, with the spy returning `false` and again with the function deleted: after `openKPIReport(el)` and **before advancing timers**, `#kpiReportContent.textContent` equals the shared message, `#kpiReportTitle.textContent` is `PROFIT FORENSICZ`, modal `display` is `flex`; after `jest.advanceTimersByTime(60)` the content is unchanged and contains neither "under construction" nor "Generating report".
6. **Hostile row text not parsed:** a row whose `<span>` text is `<img src=x onerror=window.__pwn=1>` -> after the fallback `#kpiReportContent.querySelector('img')` is null, `children.length` is 0, `window.__pwn` is undefined.
7. **Legacy path preserved:** the existing test `:1386-1395` (Raw + prototype-key ids) stays unchanged and green.
8. **Static markup:** `INDEX_HTML` contains none of `actual-net-modal`, `actualNetSearch`, `actualNetContainer`, `click_openActualNetModal`, `click_closeActualNetModal`, `input_actualNetSearch`, `click_actualNetSort_` (the nine sort headers go with the markup).
9. **Delegator cases removed:** `DELEGATOR_SRC` contains none of `case 'click_openActualNetModal':`, `case 'click_closeActualNetModal':`, `case 'input_actualNetSearch':`. (Do **not** assert on the nine sort cases; they move in B3.3.)
10. **Retired generators gone:** the `kpi-reports-module.js` source contains neither `generateReport_statRevenuezGross` nor `generateReport_statRevenuezNet`, while `generateReport_statRevenuezRaw` / `Built` still exist.
11. **Regression:** `:1377-1384` (`toHaveBeenCalledWith({ lens, trigger: el })`, modal stays `none`) is not edited and keeps passing; the Phase 1 case-count test `:615-617` still expects 23 (`click_openProfitForensicz` does not match `click_pf...`).

Verify: `npx jest tests/profit-journal.test.js -t "B3.1"` -> red for cases 1-6, 8-10 before the code steps; all green after step 4.

### Step 2 - `assets/js/kpi-reports-module.js`
Bottom-up:
1. Delete `generateReport_statRevenuezNet` (`:452-473`), then `generateReport_statRevenuezGross` (`:431-450`). `Read` each boundary first; do not touch neighbouring Raw/Built generators.
2. Delete switch cases `:67-68` (Gross/Net). Leave `:69-70` (Raw/Built) and the `default`/`catch` branches untouched (see Out-of-scope).
3. Add after `PF_KPI_LENS` (`:13`):
   - `const PF_UNAVAILABLE_MSG = 'PROFIT FORENSICZ is unavailable in this browser. Use Chrome 120 or newer.';`
   - `const PF_LENS_SET = new Set(Object.values(PF_KPI_LENS));` (one source of truth for the lens list).
   - `pfUnavailableToast()`: if `typeof window.showToast === 'function'`, call `window.showToast(PF_UNAVAILABLE_MSG, 'error')`.
   - `pfUnavailableInKpiWindow()`: get `#kpiReportModal`, `#kpiReportTitle`, `#kpiReportContent`; if any is missing call `pfUnavailableToast()` and return; otherwise `titleEl.textContent = 'PROFIT FORENSICZ'; contentEl.textContent = PF_UNAVAILABLE_MSG; modal.style.display = 'flex';` (synchronous, no timer).
   - `window.click_openProfitForensicz = function (el) {...}`: `const raw = el && el.getAttribute ? el.getAttribute('data-pf-lens') : null; const lens = PF_LENS_SET.has(raw) ? raw : 'net';` then `let opened = false; try { opened = typeof window.openProfitForensicz === 'function' && window.openProfitForensicz({ lens, trigger: el }) !== false; } catch (e) { sysLog('[KPI] PROFIT FORENSICZ failed to open: ' + e.message, true); }` (use the same guarded `window.sysLog` call as `:26`), then `if (!opened) pfUnavailableToast();`. No `focus` key (Q1).
4. In `openKPIReport` (`:15-29`): for the five PF ids the block always ends in a `return`: attempt open when `openProfitForensicz` is a function (existing try/catch and `sysLog`); `if (opened) return;` then `pfUnavailableInKpiWindow(); return;`. The `hasOwnProperty` check on `PF_KPI_LENS` stays first, so `constructor`/`__proto__` ids and Raw/Built still use the legacy path. Replace the now-false comment at `:18-20` ("falls through to the legacy generators") with the new behaviour.

Verify: `npx jest tests/profit-journal.test.js -t "openKPIReport|B3.1"`; `npx eslint assets/js/kpi-reports-module.js` (0 errors, 0 warnings).

### Step 3 - `assets/js/system-event-delegator.js` (bottom-up)
1. Delete the `input_actualNetSearch` case (`:2042-2044`).
2. Delete the `click_closeActualNetModal` case (`:626-628`).
3. Delete the `click_openActualNetModal` case (`:614-616`).
4. Leave the nine `click_actualNetSort_*` cases (`:641-667`) in place (Q3).
5. Add after `click_openKPIReport` (`:131-133`), same style: `case 'click_openProfitForensicz':` -> `if (typeof window.click_openProfitForensicz === 'function') window.click_openProfitForensicz(el);` -> `break;`

Verify: `npx eslint assets/js/system-event-delegator.js`; `node scripts/nomenclature-audit.js --warn` (0 new).

### Step 4 - `index.html`
1. Edit `:2316` only: `data-click="click_openActualNetModal"` -> `data-click="click_openProfitForensicz" data-pf-lens="net" aria-haspopup="dialog"`. Label `ACTUAL NET`, class `btn-blue-neon` and inline style unchanged. `:2315` (SANDBOX NET) untouched.
2. Delete the modal block `:3493-3542` (the `<!-- Actual Net Modal -->` comment through the closing `</div>` of `#actual-net-modal`). First `Read` `:3490-3545`, confirm the block is `div`-balanced and that `<!-- Math Simulator Modal -->` (`:3544`) is the next block. Remove one adjoining blank line so no double gap remains.
3. Do not touch `#kpiReportModal` (`:3763-3772`) or the PF block (`:3778-4346`).
4. An `index.html` commit triggers the automatic version-stamp bump; do not edit stamps by hand.

Verify: `npx jest tests/csp-policy.test.js tests/profit-journal.test.js`; `Grep` for `actualNet|actual-net` in `index.html` returns nothing.

### Step 5 - Gate (after steps 1-4)
- `npm test` (baseline plus new cases, all green).
- `npx eslint .` -> 0 errors and 0 warnings in the 4 changed files (stale globals for retired functions stay in `eslint.config.mjs` until B3.3).
- `node scripts/xss-audit.js` -> no new findings; manual diff sink review per Security point 7.
- `node scripts/nomenclature-audit.js --warn` -> 0 new findings (no N2_DEAD_EMITTER, no orphan case for the new token).
- Repo re-grep: `generateReport_statRevenuezGross|Net` appears nowhere outside docs; `click_openActualNetModal|click_closeActualNetModal|input_actualNetSearch` appear nowhere in `index.html` and the delegator. (Other `actualNet*` names remain in the sales module, realtime sync, ESLint globals, a PF-module comment and test stubs until B3.3: expected.)

### Step 6 - Mermaid blueprint (separate `chore(ledger)` commit by the dispatcher, after the code commit)
Run the ledger hydration gate first (`git fetch origin main` + `git merge origin/main`, re-read), then edit `tools/SK8Lytz_App_Master_Reference.md`. See UI Topology.

### Manual / browser checks (Claude runs the read-only ones in Playwright; the owner logs in)
- **[READ-ONLY]** REVENUEZ -> ORDERZ: the ACTUAL NET button opens PROFIT FORENSICZ on **Net Profit**, All time; no old popup. Press **Close**: dialog closes and focus returns to ACTUAL NET. Escape does the same.
- **[READ-ONLY]** REVENUEZ -> STATZ hub: the five profit rows (Gross, Net, ROI, Yield, COGS) each open the dialog on their lens; Raw Parts On Hand and Built Product Assets still open the legacy report window.
- **[READ-ONLY]** Numbers parity: Net Profit lens All-time total equals the hub Net Profit value (unchanged).
- **[READ-ONLY, optional]** Fallback: in the browser console set `window.openProfitForensicz = undefined`, click ACTUAL NET (error toast with the shared message) and a STATZ profit row (report window shows the same message); reload to restore.
- Regression: SANDBOX NET still opens the Sandbox. Database verification: none (no writes).

## Production Changes (owner approval)

No database changes, deploys or data writes. (Client-only: no SQL file, no edge function, no production data write. Ships with the normal `/ship-it` merge of this branch after B3.3.)

## UI Topology

Removed: the Actual Net popup (`#actual-net-modal`, its search box, container and nine sort headers). Changed: the ORDERZ **ACTUAL NET** button (same place, now opens PROFIT FORENSICZ). Blueprint edit (Master Reference `:144` and `:146`, Mermaid subgraph H4), applied in this batch's `chore(ledger)` commit:

```mermaid
%% remove (:144):
%%   RV_Bridge --> ActualNetModal[Actual Net Breakdown Modal<br>Btn: ACTUAL NET]
%% add:
RV_Bridge -->|"Btn: ACTUAL NET"| ProfitForensiczModal
%% :146 label, append the new trigger:
RV_Analyticz --> ProfitForensiczModal[PROFIT FORENSICZ Modal<br>DOM: profitForensiczModal<br>Trigger: STATZ hub KPI rows + STATZ pane KPI cards + ORDERZ ACTUAL NET button]
```

Verify the diagram still parses (one node removed, one edge added); `Grep` the Reference for `ActualNetModal` must then return nothing. The Reference prose at `:676` (describes the old popup) is updated in B3.3 with the function deletion; it is stale for one batch.

## Database Changes

None. No tables, columns, RLS or grants. No Master Reference `## Database Schemas` change. Rollback SQL: not applicable. Rollback = `git revert` of the B3.1 code commit; because the popup's functions stay in the sales module until B3.3, a revert restores the popup, its markup and delegator cases completely (revert B3.3 first if it has landed, per baseline §9.2). Revert the separate ledger commit for the Mermaid edit.

## Out-of-scope findings

All website scope. Final tags (2026-12-28):
- Nine old sort-token cases stay in the delegator until the retired list's last emitter is deleted; remove them together in B3.3 so the nomenclature audit stays clean → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3 follow-up token)
- One older UI helper uses a pattern the project rules ban → 🚫 No task: owner declined 2026-12-25 (security-debt cluster closed)
- Leftover code of the retired list is deleted in B3.3 → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3)
- Older legacy report templates build HTML strings from labels and error text (Low, hardening) → 🚫 No task: below threshold
- Test stubs for the retired list function are updated in B3.3 → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3)
- Stale line numbers in the baseline plan (doc hygiene) → 🚫 No task: below threshold
- The ORDERZ header button is shorter than 48 px (existing style kept by Q4) → 🚫 No task: below threshold

## Follow-ups

- Build ran the nomenclature audit: 6 temporary ghost-id warnings from the retired list's lookups (inert, early return); owner accepted 2026-12-28 until B3.3 deletes that code → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3 follow-up token)
- Lens allowlist is a frozen Set, which does not stop additions to the Set itself → 🚫 No task: below threshold
- Three older naming-audit hits in another module, present before this batch → 🚫 No task: below threshold
- A shell in-place edit converted Windows line endings (restored before commit); prefer Edit or a node rewrite → 🚫 No task: below threshold
- Test-run console notice about the sanitizer fallback in the engine → 🚫 No task: below threshold
- Nomenclature baseline count wording differs from its header total → 🚫 No task: below threshold
- Pre-existing advisory scanner hits on the internal QA page → 🚫 No task: owner declined 2026-12-25 (security-debt cluster closed)
- Master Reference prose about the old popup is updated in B3.3 → 📌 Tracked in feat/profit-forensicz-phase-2 (B3.3)

## Validation evidence

- Tests first: B3.1 describe red 18 failed → green 18 passed. Full suite 65/65 suites, 3320/3320 tests. ESLint 0 errors, 0 warnings.
- XSS audit: 2 advisory findings before and after (outside this batch), 0 new; manual sink review: all new writes are text-only from static constants.
- Nomenclature audit: 0 new findings in changed files; 6 accepted temporary findings in the retired list's code (see Follow-ups).
- Browser walkthrough skipped: the local Live Server was not running.
