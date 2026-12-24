# Plan: Backend Security Hardening, Batch 4 of 5 (move the inline scripts out of index.html)

**Task:** `chore/backend-security-hardening`  **Type:** security + ui
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` (recovery stub), `-pass1.md` (Roadmap Batches 3-5), `-pass3.md` (style reference; Batch 3 shipped the first CSP step, so `'unsafe-inline'` is the last loose script permission).
**Written:** 2026-12-24 by the implementation planner. Wording is neutral (public repository): configuration category and fix only. No `.env` file was read.
**Live checks:** only read-only queries were run (`pg_policies` and `information_schema.columns` for two tables, to word one follow-up and one documentation gap accurately). No INSERT/UPDATE/DELETE/DDL. This batch has no database change.

## Batch split (plain English)
| Batch | What it does | Status |
|---|---|---|
| 1 of 5 | Telemetry views, edge-function CORS, replay audit row, anonymous table policies. | Shipped |
| 2 of 5 | Database function execute rights. | Shipped |
| 3 of 5 | First CSP step: three new directives, `'unsafe-eval'` removed, unused connect-src hosts removed. | Shipped (`a33e44a`) |
| **4 of 5 (this plan)** | Move the 6 inline `<script>` blocks out of `index.html` into external files, with the same load order. Move the Force Sync Enter-key handler to the event delegator. Move the CSP tag above the version script. **No behaviour change; `'unsafe-inline'` stays.** | Planned |
| 5 of 5 | Remove `'unsafe-inline'` from `script-src`. | Roadmap (tracked) |

Plain-English glossary: CSP (Content-Security-Policy) is the browser rule list for what a page may run or connect to; ours is a `<meta>` tag in `index.html`. An "inline script" is JavaScript typed straight into the HTML page; a CSP that bans it (Batch 5) can only allow external files. The "delegator" is `assets/js/system-event-delegator.js`: one place that listens for clicks and keys and calls the right function from a `data-...` label on the element, instead of an `onclick=` written on the element.

## Goal / Architecture
After this batch `index.html` contains **zero** inline `<script>` blocks, so Batch 5 can remove `'unsafe-inline'` from `script-src` without breaking the page. The code itself must not change: every moved byte stays the same, every moved script keeps its exact slot in the load order, and the page must look and behave exactly as before.

### What is in the six blocks (verified by reading `index.html` on this branch)
| Block | Lines now | What it is | New home | Slot in load order |
|---|---|---|---|---|
| F | 24-27 | Theme bootstrap (`const savedTheme`, sets `data-theme`). Must stay synchronous in `<head>` so there is no light/dark flash. | `assets/js/system-theme-boot.js` | same place: right after `system-event-delegator.js` (line 22), before the first `<style>` |
| A | 4751-6721 (about 128 KB, sits after `</body>`; the browser repairs that) | Core app: `supabaseClient`, data arrays, `sysLog`, `showToast`, `executeWithButtonAction`, `loadData`, `switchTab`, login/logout, alias manager, EDITZ tables. Registers `window.onerror`, `window.onload` and three `DOMContentLoaded` listeners. Many top-level `let`/`const` names are used as globals by the 16 modules. | `assets/js/system-app-core.js` | same place: where the block is now, before the 16 module tags |
| B | 6752-6767 | `openSnapshotManager`, `closeSnapshotManager`, `handleCreateSnapshot`. **All three are overwritten by `assets/js/inventory-module.js:824`, `:835`, `:876`, which loads later** (the page buttons call them by name at click time through `system-event-delegator.js:270-277`). Block B is dead code. | **Deleted** (see Question 2) | none |
| C | 7352-7562 | TIPZ board: `let currentTipzData`, `let currentNewTipPriority`, functions the delegator calls by bare name (`openTipzModal`, `closeTipzModal`, `submitTipzSuggestion`, `setNewTipPriority`, `fetchAndRenderTipz`, and `window.setTipzPriority`/`toggleTipzStatus`/`deleteTipz`). | `assets/js/tipz-module.js` | same place: after the 16 modules, before the JsBarcode/QR CDN tags |
| D | 8116-8215 | Nav-tab scroll arrows and drag-to-scroll; one `DOMContentLoaded` listener, which must still register after the modules' listeners. | `assets/js/system-nav-scroll.js` | same place: after `labelz-module.js` |
| E | 8322-8352 | Five `window.*` helpers for EDITZ column filters and cell edits (`keyup_window_updateColumnFilter`, `keyup_window_updateInvColumnFilter`, `focus_storeOldVal`, `blur_updateDBCell`, `change_window_onEditzBulkChange`). | `assets/js/editz-dispatch-module.js` | same place: last script on the page |

Naming follows the folder's existing habits (`system-*.js` for infrastructure, `*-module.js` for a feature). None of the names ends in `-engine.js`, so the "tests first for engine files" rule does not apply.

### Why this is safe in principle (and where it is not)
- A classic external `<script src>` with no `defer`/`async` blocks the parser and runs at the same point as an inline script. Same slot, same order, same DOM, same global names (`function`/`var` become window properties; top-level `let`/`const` become shared global bindings, exactly as with inline code).
- No block uses `document.write`, `document.currentScript`, `eval` or contains `</script>`. HTML comments (`<!--`) appear only inside block A's template strings (lines 5799-5850) and are harmless in an external file. A scan of `index.html` found `var` only at line 1500, outside every block, so there is no `var` to worry about; moved code stays byte-for-byte anyway.
- **What does change** (accepted, called out in Review Focus): (1) a failed download of one new file now breaks the app, which an inline block could never do; (2) first load fetches up to five more files (cached afterwards through the `?v=` stamp); (3) `window.onerror` messages (`Line: N`) now count lines inside the new file, not inside `index.html`; (4) the files are now visible to ESLint, the coverage run and the nomenclature audit, which previously did not look inside `index.html` script blocks.

### The Force Sync Enter key (item 2)
- Today: `index.html:8309`, `onkeypress="if(event.key==='Enter') triggerForceSync()"` on `#forceSyncInput`. The input is inside a modal `<div>`, not a `<form>` (the only form is at line 3595), so Enter has no form-submit default and `preventDefault` is not needed.
- **Decision: add one new `keydown` listener to the delegator** (token `keydown_enter_triggerForceSync`), not a `keyup` case. Reasons: `keypress` (what runs today) fires when the key goes down, and `keyup` fires on release, which is a different moment. The modal focuses this input when it opens (`sales-module.js:1989`), so a key released after a keyboard-opened modal would land in the input; Enter that confirms an IME (input-method) composition also fires `keyup` after composition ends. The login box already uses a `keydown` Enter handler (`index.html:4916`), so this matches the codebase.
- The new listener ignores everything except `Enter` and ignores `event.isComposing` before doing anything (so typing does not append a debug-log line per keystroke), then calls `window.triggerForceSync()`, the same function the inline handler reached. It must keep the delegator's structure: `document.body.addEventListener('keydown', ...)`, `closest('[data-keydown]')`, `try/catch` with the `sysLog` error line, and a `switch(action)` within 30 lines of the `addEventListener` line (the nomenclature audit finds cases that way).
- Correction to the mapper's note: the Enter path does **not** bypass the double-submit guard. `window.triggerForceSync` (`sales-module.js:2002`) returns early while `forceSyncInFlight` is true and wraps its own work in `executeWithButtonAction` when the button exists (`sales-module.js:2072`). The Enter key and the button reach the same function. No scope widening. (The older note at `docs/plans/fix-sales-ledger-order-duplication-race.md:154` may be stale; listed under Out-of-scope.)
- `scripts/nomenclature-audit.js:43-46` lists the event types the delegator handles; add `'keydown'` there (one word), otherwise the audit cannot see the new token.

### Moving the CSP tag (item 3)
New order inside `<head>` (all other head lines unchanged):
1. `<meta charset="UTF-8">` (moves up from line 5)
2. the 4-line HTML comment about `report-uri` (lines 6-9) and the CSP `<meta>` (line 10), **text byte-for-byte unchanged**
3. `<script src="assets/js/system-version.js?v=v.2026.12.24.0829"></script>` (moves down from line 4)
4. `<meta name="viewport" ...>` and the rest as now.

Why `charset` stays first: browsers only look for the encoding declaration in the first 1024 bytes; the CSP line alone is about 1.6 KB, so putting the CSP tag first would push `charset` out of range and could garble the emoji in the page. The version script then runs under the policy. `scripts/bump-system-version.js` rewrites `?v=` on non-CDN lines and stamps `system-version.js`; it does not depend on line position (read in full), and `.githooks/pre-commit:97` re-stages both files. The policy text itself is not edited, so Batch 3's pins stay valid.

## Type
`[Type: security, ui]`
- **security kit:** security scout done (scanner 0 violations in the target files; blind-spot notes folded in below); the **builder runs on opus** (the dispatcher passes `model: opus` to the implementer because the work edits the CSP tag and the whole app's script wiring); `/security-review` on the final diff.
- **ui kit:** Playwright walkthrough at **1280 px and 390 px** (Test Plan, all steps marked READ-ONLY or WRITES DB); Mermaid blueprint planned in `## UI Topology` (result: none).
- No `[Type: backend]` work: no SQL, no edge function.

## Global Constraints
- **Vanilla JS only.** The moved code is moved **byte-for-byte**; it is not modernised, so existing code style stays as is (the scan found no `var` inside the six blocks; if one is ever found, leave it, per the owner-recommended default). Anything newly written (the keydown listener, the new tests, the scratch scripts) uses `const`/`let` and no `var`. No new npm package or CDN library (dependency gate; the scratch check may `require('espree')`, which is already installed because ESLint needs it; it is not added to `package.json` and not shipped).
- **Web Bluetooth only:** not touched.
- **Flexbox, no `position:absolute` hacks, no negative margins:** nothing new is written. Note for the record: block D builds its arrow overlays with `position: absolute` in a style string. It moves unchanged and is logged under Out-of-scope rather than altered in a no-behaviour-change batch.
- **48px tap zones / Close buttons / 4-state UX (Loading, Error with fallback, Empty, Success) / `window.executeWithButtonAction` (Save, Saving..., Saved!) / zero-refresh:** unchanged, because no button, modal or screen is created and no database write is added. Render functions to re-invoke: none new. Existing ones stay as they are (for example `fetchAndRenderTipz()` after a TIPZ change, `loadData(true)` after Force Sync). The regression to watch is any screen that quietly stops working because a moved function is no longer defined at the moment something calls it; the walkthrough covers each moved block.
- **XSS (CLAUDE.md DOM security):** no new HTML sink is written. The only new code is a key listener that reads `event.key` and calls a named function. All sinks inside the moved code (`window.safeHTML(...)` or static strings) move unchanged; `node scripts/xss-audit.js` must print the same result before and after (0 violations; the 2 advisory hits in `qa-dashboard.html` unchanged). Blind spots checked by hand: the scanner's inline-handler rules only look at `onclick`/`onchange`/`onsubmit`/`oninput`, so `onkeypress`, `onblur`, `onfocus`, `onmouseover`, `onmouseout`, `onmousedown` are invisible to it (logged). One static off-pattern line moves as is (`document.getElementById('tipzMainToolbar').innerHTML = getRTToolbar();`, a static toolbar string, safe); it is deliberately **not** "improved" so the move stays provably identical (this is a `chore/` branch, so the Boy Scout rule does not apply).
- **Supply chain:** the new files are same-origin first-party files, loaded under `script-src 'self'`, like the 16 existing modules. They carry no SRI hash (the integrity test exempts local scripts, and the repository already works this way).
- **RLS:** no policy or schema change. RLS stays the only data boundary. Reads and writes by the moved code are identical (including the unchanged browser-to-database calls for the suggestions board and the settings row).
- **Staging before merge:** all browser verification runs on the owner's Live Server (`http://127.0.0.1:5500`) on the feature branch, never the live site. Claude never types credentials, never uses `browser_run_code_unsafe`, saves screenshots only under `scratch/`, and presses nothing that writes data. Port 5500 is never stopped.
- **Ledger and Master Reference edits** go in a separate `chore(ledger)` commit after validation (the pre-commit hook enforces it).
- **Line endings:** `index.html` and the other assets are CRLF in the working tree. New files are written with CRLF to match their siblings; the byte-identity check compares after normalising `\r\n` to `\n` (JavaScript template literals treat both the same, so there is no semantic difference either way).

## Review Focus (riskiest first)
1. **Load-order and timing drift.** The app-core file must sit in exactly block A's slot (after the delegator, after the supabase and DOMPurify CDN tags, before the 16 modules) and the nav-scroll file after the modules, so the `DOMContentLoaded` listeners register in the same order (delegator, then app-core's three, then the modules', then nav-scroll's). A pinned order test and a browser check carry this. The one thing external loading changes is that a fetch failure now kills the app; check the network list for any non-200.
2. **Byte-identity of about 130 KB of moved code.** One wrong cut, a missing last line, or a CRLF mix-up would be a silent behaviour change that no unit test sees. Mitigation: a scratch script that extracts the original blocks and compares them with the new files, plus an independent re-creation of the whole new `index.html` from the old one (Step 3), plus `git diff --numstat` accounting.
3. **The head reorder.** `charset` must stay inside the first 1024 bytes; there must still be exactly one CSP tag; the policy text must be byte-identical; the version script must still run (it stamps the version shown in the UI). Pinned by new tests.
4. **Enter-key parity and the new `keydown` listener.** Enter must trigger exactly one `triggerForceSync()` call, other keys nothing, IME-confirm Enter nothing; the listener must not log per keystroke or catch events from other inputs. Pinned by a jsdom test; browser check with an empty field only (no network call, so no write).
5. **Tool and baseline drift.** (a) `tests/realtime-sync.test.js:918` slices `index.html` for `loadData` and would fail; repoint it. (b) The nomenclature audit keys findings by file name, so findings in moved code would look new; re-key the baseline. (c) ESLint, the coverage run and the pre-commit hooks start reading about 130 KB they never read before; measure first, decide per Question 4. (d) `window.onerror` line numbers change meaning.

## Files Touched (exact; for batch grouping)
Two groups, run **in order** (not in parallel, because the tests in group 1 pin the result of group 2 and should be seen failing first). Within each group the files are disjoint.

**Group 1: tests (written first, expected red)**
- `tests/csp-policy.test.js` (edit: add a `describe` block for script placement; existing Batch 3 tests untouched; `EXPECT_UNSAFE_INLINE = true` stays)
- `tests/realtime-sync.test.js` (edit: line 15 area to read the new core file; line 917-926 slice source repointed; assertions unchanged)
- `tests/force-sync-enter-key.test.js` (new: jsdom test for the new `keydown` token; style of `tests/url-scheme-guard.test.js:51-57`, which loads the real delegator)

**Group 2: implementation (one opus builder, serial)**
- `index.html` (edit: remove 6 inline blocks and insert 5 `<script src>` lines; reorder the head; replace the `onkeypress` attribute on `#forceSyncInput` with a `data-keydown` token)
- `assets/js/system-theme-boot.js` (new, from block F)
- `assets/js/system-app-core.js` (new, from block A)
- `assets/js/tipz-module.js` (new, from block C)
- `assets/js/system-nav-scroll.js` (new, from block D)
- `assets/js/editz-dispatch-module.js` (new, from block E)
- `assets/js/system-event-delegator.js` (edit: one new `keydown` listener; nothing else)
- `assets/js/system-realtime-sync.js` (edit: two **comments only**, lines 304 and 1231, that say "loadData (index.html)")
- `scripts/nomenclature-audit.js` (edit: add `'keydown'` to the event-type list and its comment)
- `scripts/nomenclature-baseline.json` (edit: re-key moved findings from `index.html` to the new file names; no growth)
- `eslint.config.mjs` (edit, **only if** Step 8 finds new problems in the moved files; see Question 4)
- Only if Question 1 is answered "fix now": same files as above plus `system-app-core.js` and `tipz-module.js` template lines (Step 10); no extra files.

After validation, in a separate `chore(ledger)` commit (dispatcher, not a code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (CSP bullets near lines 752-758: tag position, "no inline scripts remain", the new pins; script load-order note; new file list; `## Database Schemas` additions for the two tables noted in Out-of-scope if the owner wants them in this commit)
- `tools/SK8Lytz_Bucket_List.md` (tags, notes and leftover tokens)

Scratch only (gitignored): `scratch/batch4/` (copy of the old `index.html`, extracted blocks, verify output), `scratch/batch4-split.js`, `scratch/batch4-verify.js`, `scratch/xss-before.txt`, `scratch/xss-after.txt`, `scratch/nomen-before.txt`, `scratch/nomen-after.txt`, `scratch/eslint-before.txt`, `scratch/eslint-after.txt`, `scratch/batch4-walkthrough.md`.

Not touched: `supabase/*`, `package.json`, `scripts/bump-system-version.js`, `.githooks/*`, `assets/js/neogleamz-engine.js`, the baseline plans.

## Implementation Steps
Only read-only database queries were run for this plan; nothing below touches the database.

### Step 0. Branch and baselines
- `git branch --show-current` must print `chore/backend-security-hardening`; `git status` clean.
- Record counts: `npm test` (note passed/total; Batch 3 ended at 1279), `npx eslint . > scratch/eslint-before.txt`, `node scripts/xss-audit.js > scratch/xss-before.txt`, `node scripts/nomenclature-audit.js --warn > scratch/nomen-before.txt 2>&1`.
- Snapshot the old page: copy `index.html` to `scratch/batch4/index.before.html`.
- Verify: `scratch/xss-before.txt` says 0 violations in `index.html` and `assets/js`; the two `qa-dashboard.html` hits are advisory.

### Step 1. Tests first (Group 1; all expected red)
`tests/csp-policy.test.js`, new `describe('script placement (Batch 4)')`, reading `index.html` as text with HTML comments stripped (reuse the file's `stripHtmlComments`):
1. **No inline script blocks:** zero `<script>` tags without a `src`; total script tags = 39 (13 CDN + 26 local).
2. **CSP tag first:** the CSP `<meta>` appears before the first `<script` in the file; exactly one CSP tag (the existing test keeps that).
3. **Charset safe:** `<meta charset` appears before the CSP tag and within the first 1024 bytes of the file.
4. **Local load order pinned** (file names without `?v=`), exactly this list: `system-version`, `system-event-delegator`, `system-theme-boot`, `system-app-core`, `neogleamz-engine`, `kpi-reports-module`, `profit-forensicz-module`, `system-realtime-sync`, `system-tools-module`, `bom-module`, `inventory-module`, `packerz-module`, `production-module`, `sales-module`, `analytics-module`, `ceo-module`, `task-engine`, `print-module`, `scraper-module`, `socialz-module`, `tipz-module`, `barcodz-module`, `label-designer`, `labelz-module`, `system-nav-scroll`, `editz-dispatch-module`. Plus: `system-app-core` comes after the supabase-js and DOMPurify CDN tags; `system-theme-boot` is inside `<head>` and before the first `<style`.
5. **Classic and ordered:** no local script tag has `type="module"`, `async` or `defer`; every local `src` file exists on disk; every local `?v=` matches `v.YYYY.MM.DD.HHMM` except the known `label-designer.js?v=1` (listed in Out-of-scope).
6. **Dead block B stays safely deletable:** `assets/js/inventory-module.js` defines `window.openSnapshotManager`, `window.closeSnapshotManager` and `window.handleCreateSnapshot` exactly once each, and no other file in `index.html` or `assets/js` defines them.
7. **Inline-handler ratchet (Batch 5 prep):** the number of lines in `index.html` holding an `on<event>=` attribute is at most the value measured after Step 3 (expected 13: 12 hover lines plus the `onmousedown` at line 8244). Add a comment "Batch 5 takes this to 0". The implementer measures once and sets the constant.
8. **Force Sync input:** `#forceSyncInput` has no `onkeypress` and has `data-keydown="keydown_enter_triggerForceSync"`.
9. Self-tests that each new rule bites on a bad fixture (inline block present; CSP tag after a script; module type; moved order).

`tests/realtime-sync.test.js`: read `assets/js/system-app-core.js` next to the existing `INDEX_HTML` constant (line 15); at line 918 slice that text from `async function loadData(` to `function switchTab(`; keep all five assertions byte-for-byte; rename the test title to say `system-app-core.js`.

`tests/force-sync-enter-key.test.js` (new, jsdom): build the delegator's DOM contract (`document.body`, an input with the token, a stubbed `window.triggerForceSync`), load the real delegator, fire `DOMContentLoaded`, then dispatch `keydown`: Enter calls the stub once; `a`, `Tab`, `Escape` do not; Enter with `isComposing: true` does not; Enter on an element without the token does not; a thrown error inside the stub does not escape the listener (goes to `sysLog`).

- Verify (red): `npx jest tests/csp-policy.test.js tests/realtime-sync.test.js tests/force-sync-enter-key.test.js` fails on exactly the new or repointed assertions (the realtime test fails with "file not found"; the rest on the missing token and the inline blocks). If anything in the old Batch 3 describe blocks fails, stop.

### Step 2. Split script and head reorder (scratch tool, then run)
Do **not** hand-edit with the Edit tool: the blocks total about 2,330 lines, and multi-line matching is fragile on a CRLF file. Write `scratch/batch4-split.js` (throwaway, gitignored) that works on `scratch/batch4/index.before.html` content and writes the real files:
- Find the six bare `<script>` blocks by their opening `<script>` line and first content line (anchors in the table above). Abort without writing anything if the count is not exactly 6 or any anchor is missing.
- For blocks F, A, C, D, E: write the inner text to the new file (drop only the single newline right after `<script>` and the trailing whitespace before `</script>`; keep every other character and the 4-space indentation; CRLF endings). Block B is dropped.
- In `index.html` replace each block (from the `<script>` line to the `</script>` line) with one line, indented like the original:
  - F: `<script src="assets/js/system-theme-boot.js?v=v.2026.12.24.0829"></script>`
  - A: `<script src="assets/js/system-app-core.js?v=v.2026.12.24.0829"></script>`
  - B: removed (no line)
  - C: `<script src="assets/js/tipz-module.js?v=v.2026.12.24.0829"></script>`
  - D: `<script src="assets/js/system-nav-scroll.js?v=v.2026.12.24.0829"></script>`
  - E: `<script src="assets/js/editz-dispatch-module.js?v=v.2026.12.24.0829"></script>`
  (`v.2026.12.24.0829` is the stamp in the file today. The pre-commit hook re-stamps every local `?v=` at commit time, as it does for the existing tags.)
- Reorder the head as described above (charset, comment, CSP tag, version script, then viewport).
- Verify: `node scratch/batch4-split.js` prints "6 blocks found, 5 files written, 1 dropped" and exits 0; `node --check assets/js/system-app-core.js` (and the other four) exits 0 (syntax only).

### Step 3. Prove the move is byte-identical (before anything else)
Write `scratch/batch4-verify.js` (independent of the split script) and run `node scratch/batch4-verify.js`:
1. Extract the six inline blocks from `scratch/batch4/index.before.html` again. For F, A, C, D, E compare the normalised block text (CRLF to LF, one leading newline removed, trailing whitespace trimmed) with the normalised content of the new file; print sha256 of both sides. All five must match. Print byte and line counts per block.
2. Rebuild the expected new `index.html` from the **old** one with three separate string operations (replace each block by its tag, delete block B, reorder the head, swap the one attribute) and compare with the real new `index.html` (CRLF-normalised). Any difference means an unplanned edit.
3. In the real new `index.html`: zero inline scripts; the sequence of `<script src>` values equals the pinned order (13 CDN tags unchanged and in the same positions relative to each other).
4. Top-level name check with `espree` parsing each new file as a classic script: collect the top-level declared names; they must equal the names found by parsing the corresponding original block; and no name may also be a top-level `let`/`const`/`class` in any other file under `assets/js` (a clash is a SyntaxError that would kill the later file).
5. `git diff --numstat index.html`: roughly 2,330 lines removed and about 15-20 added (5 tags, the head lines, one changed attribute line). Report the real numbers; any large addition means something other than the plan was written.
- Verify: the script prints PASS for every check; keep its output in `scratch/batch4/verify.txt`. Also read the first and last 10 lines of each new file by eye.

### Step 4. The Force Sync input (`index.html`)
Single-line edit (the attribute text is unique): replace `onkeypress="if(event.key==='Enter') triggerForceSync()"` on `#forceSyncInput` with `data-keydown="keydown_enter_triggerForceSync"`. Leave every other attribute.
- Verify: `Grep` for `onkeypress` in `index.html` finds nothing; `git diff -U0 index.html` shows that line changed once.

### Step 5. Delegator (`assets/js/system-event-delegator.js`)
Add the new `keydown` listener immediately before the `mousedown` listener (anchor on that unique single line, `document.body.addEventListener('mousedown', function(event) {`). Contents as described under "The Force Sync Enter key". Nothing else in the file changes. Check line endings afterwards (no lone LF if the file is CRLF).
- Verify: `npx jest tests/force-sync-enter-key.test.js` is green; `npx jest tests/url-scheme-guard.test.js` still green (it loads the delegator); `git diff --stat` for the file shows additions only.

### Step 6. Stale comments (`assets/js/system-realtime-sync.js`)
Update the two comments at lines 304 and 1231 so they say `loadData` now lives in `assets/js/system-app-core.js`. Comments only.
- Verify: `git diff -U0 assets/js/system-realtime-sync.js` shows two comment lines changed and nothing else.

### Step 7. Nomenclature audit and its baseline
- Add `'keydown'` to `DELEGATED_EVENT_TYPES` in `scripts/nomenclature-audit.js` (and the comment above it).
- `node scripts/nomenclature-audit.js --warn > scratch/nomen-after.txt 2>&1`. Findings whose code moved will now show under the new file names as "NEW".
- Re-key the baseline: for every baseline fingerprint whose identifier now appears in one of the five new files and no longer in `index.html`, change the file part of the fingerprint (and its `file` field). Use `node scripts/nomenclature-audit.js --update-baseline` and, only if it refuses because of "growth" that is purely renamed fingerprints, `--force`; then compare old and new baselines: the set of identifiers and rules must be identical (only file names differ) and `total_findings` must not increase. If a genuinely new identifier appears, stop and report it.
- Verify: `node scripts/nomenclature-audit.js --warn` reports 0 NEW findings; `git diff --stat scripts/nomenclature-baseline.json` is a renaming-sized change; `total_findings` is unchanged or lower.

### Step 8. Lint and coverage on the moved files
- `npx eslint assets/js/system-theme-boot.js assets/js/system-app-core.js assets/js/tipz-module.js assets/js/system-nav-scroll.js assets/js/editz-dispatch-module.js`. Pass criterion: **no parse errors**. If a file fails to parse only because the config reads it as a module (strict mode), the fix is a `sourceType: "script"` override for those files in `eslint.config.mjs`, never a change to the moved bytes.
- If warnings appear (expected for the 128 KB core: undefined library globals and unused names), apply Question 4's default: list the new files under `ignores` in `eslint.config.mjs` with a comment "moved verbatim from index.html inline scripts, previously unlinted; cleanup tracked", so the repository-wide result stays at today's number and lint coverage is not reduced (it was zero for these lines before).
- Jest collects coverage from `assets/js/**/*.js` (no threshold is configured); the five new files will show as 0% covered. Expected, not a failure.
- Verify: `npx eslint .` equals the Step 0 count (0 problems); `npm test` green.

### Step 9. Whole-suite checks and validation swarm
- `npm test` (all pass; new count is the Step 0 count plus the new tests), `npx eslint .`, `node scripts/xss-audit.js > scratch/xss-after.txt` and diff against `scratch/xss-before.txt` (identical output; both say 0 violations).
- `git status` shows only the Files Touched list. Implementers never commit; the dispatcher runs the xss-validator, test-lint-runner and test-guide-generator in parallel, then makes one batch commit, then runs `/security-review` on the diff, then a separate `chore(ledger)` commit.

### Step 10. Only if Question 1 is answered "fix now" (default: log, so skip)
The two dead handlers live inside blocks A and C, so they are fixed **after** Step 3 proves the pure move, as a separate small diff in the new files:
- Alias barcode input (old `index.html:5815`, now in `system-app-core.js`): replace `onkeypress="if(event.key==='Enter') { ... }"` with `data-keydown="keydown_enter_saveAliasBarcode"` plus a `data-sku` attribute written the same way the SAVE button next to it writes its own; new delegator case `keydown_enter_saveAliasBarcode` mirrors `click_saveAliasBarcode` (`system-event-delegator.js:1480-1485`: find the input by its id, call `window.saveAliasBarcode(sku, input.value)` with no button argument, as the old inline code did) and calls `preventDefault`.
- Tip editor (old `index.html:7448`, now in `tipz-module.js`): `onblur="saveTipzInline(id)"` becomes `data-blur="blur_saveTipzInline" data-id="${t.id}"`; `onfocus="...style..."` becomes `data-focus="focus_tipzEditorHighlight"`; two new delegator cases (blur calls `window.saveTipzInline(Number(id))`; focus applies the same border and background the old inline text set). DOMPurify keeps `data-*` attributes by default, so `neogleamz-engine.js` does not need to change (confirm in the browser).
- These **change behaviour** (the tip would start saving to the database when you click out of it; the barcode box would save on Enter), so they need their own jsdom tests and an owner [WRITES DB] check. That is why the default is to log them.

### Rollback plan (one line)
- **Before merge:** `git restore index.html assets/js/system-event-delegator.js assets/js/system-realtime-sync.js scripts/ eslint.config.mjs tests/` and delete the five new files.
- **After merge/ship:** one batch commit, so `git revert <batch commit>` on a `fix/inline-script-revert` branch then `/ship-it`. Browsers that cached the new `index.html` may take about 10 minutes to see the revert (hard reload skips it). Because the revert restores a self-contained `index.html`, the page recovers fully even if a new `.js` file is still cached.

## Test Plan

### Automated
- New and changed Jest files: see Step 1. Run `npx jest tests/csp-policy.test.js tests/realtime-sync.test.js tests/force-sync-enter-key.test.js`, then `npm test`, `npx eslint .`, `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`.
- Mutation proof (in scratch, not committed): put an inline `<script>` back into a copy of `index.html`; move the CSP tag below the version script; swap two local script tags; re-add `onkeypress` to the input. Each must fail the matching new test.
- Fail-first (Step 1 red, Step 5 green for the delegator test; Steps 2-4 turn the page tests green).

### Browser walkthrough (Claude drives Playwright; owner logs in; READ-ONLY unless marked)
Environment: the owner's Live Server on the task branch, `http://127.0.0.1:5500`. Claude does not start or stop it; if it is not running, Claude asks. Do each stop at **1280x800** and again at **390x844** (use `browser_resize`). Hard reload first. Record console messages containing "Refused" or "Error" and any failed requests.
1. **Load, logged out [READ-ONLY]:** Network list shows `system-version`, `system-event-delegator`, `system-theme-boot`, `system-app-core` and the 16 modules, `tipz-module`, `barcodz`, `label-designer`, `labelz`, `system-nav-scroll`, `editz-dispatch-module` all HTTP 200 in that order; no 404. Read-only evaluate: count of scripts with no `src` (expect only the one the IDE Live Server injects itself, recognisable by its WebSocket reload code; record it as pre-existing noise for Batch 5). `window.NEOGLEAMZ_VERSION` is set (proves the version script ran under the new head order) and the page encoding is UTF-8 (emoji in the tab labels render, not garbled).
2. **Login by the owner [READ-ONLY for Claude]:** the owner logs in in the Playwright window and says "ready". Claude never types a password. After login: no `Refused` messages; the app UI shows; the live-updates label appears.
3. **Theme without flash [READ-ONLY]:** do not press the toggle (it saves your preference to the database). Instead set `localStorage.theme = 'dark'` through a read-only evaluate, reload, and confirm `data-theme` is `dark` on the very first paint (screenshot right at DOMContentLoaded is dark, not light), then set it back to its original value. *Owner optional [WRITES DB, one row]:* press 🌙 Dark / ☀️ Light in the top bar; it updates your own saved UI preferences; reload and confirm it persisted.
4. **Every Hub tab [READ-ONLY]:** click STOCKPILEZ, MAKERZ, FULFILLZ, REVENUEZ, SOCIALZ, NEXUZ in turn (tabs only, no sub-pane buttons that save); each shows content without a new console error. At 390 px the tab strip scrolls.
5. **TIPZ [READ-ONLY]:** press 💡 TIPZ in the top bar; the modal opens, shows "Loading Tipz..." then the list or the empty message; press **Close**. Do **not** press Submit, a priority button, the status chip or the trash can. Do not click inside a tip's text box (with Question 1 = fix now, leaving it after an edit would save).
6. **Nav-tab scroll arrows [READ-ONLY]:** the evaluate `document.querySelectorAll('.nav-tabs-wrapper').length` equals `document.querySelectorAll('.tabs').length`; at 390 px scroll the tab strip right, confirm the left arrow fades in and a click on the right arrow scrolls; drag the strip with the mouse at 1280 px.
7. **EDITZ and inventory column filters [READ-ONLY]:** STOCKPILEZ → EDITZ: type a few letters in a column-filter box and see the rows narrow, clear it; STOCKPILEZ → STOCKZ (inventory table): same with a column filter. Focus an editable cell and tab away **without typing** (this runs `focus_storeOldVal` and `blur_updateDBCell`; `updateDBCell` returns early when the value is unchanged, so nothing is written; Claude confirmed that by reading `updateDBCell`). Do not type in any cell and do not use the bulk-edit change boxes.
8. **Force Sync Enter key [READ-ONLY with an empty field]:** NEXUZ → the "Webhooks Manager" card → ⚡ FORCE SYNC. In a read-only evaluate wrap `window.triggerForceSync` with a counter (the delegator looks the function up when it fires, so the wrapper is called, then the original returns at once because the box is empty and sends nothing). Press Enter in the empty box: counter 1, no request to `shopify-force-sync` in the Network list. Press `a`: counter stays. Press **CANCEL**. *Owner only [WRITES DB / calls Shopify]:* type a real order number and press Enter once; it syncs that order exactly as the SYNC NOW button does; Enter twice quickly must still send one request.
9. **Snapshots [READ-ONLY]:** STOCKPILEZ → STOCKZ → 📋 Snapshots opens the dashboard (proves `inventory-module.js` owns the three functions after block B is gone); **CLOSE DASHBOARD** closes it. Do not press COMMIT SNAPSHOT or EXECUTE RESTORE.
10. **Alias manager and another modal [READ-ONLY]:** open the alias manager from the unmapped-SKU button or its home (view only, Close); open one MAKERZ or FULFILLZ modal and Close it.
11. **CSP and console summary:** register a `securitypolicyviolation` listener by evaluate after login (do not reload afterwards) and read it after steps 4-10: 0 violations. Console free of new errors compared with a baseline load taken from `main` (the local engine connection-refused line is known noise from Batch 3).
- **Never press:** Save, Delete, Import, Backfill, Restore, Reset, Finalize, Commit, Replay, Migrate Avatars, TIPZ Submit/priority/status/trash, SYNC NOW, any status-advance button.
- Output: `scratch/batch4-walkthrough.md`, one row per step per width: result, console and violation counts, verdict. The dispatcher summarises it for the owner; the test-guide-generator turns the owner-only steps (the two marked) into the final guide.

### Manual (owner; final tagged guide generated at task end)
- After merge and live: **[READ-ONLY]** open `https://neogleamz.github.io`, log in, switch the six tabs, open TIPZ and Close it. If the screen is blank, hard-reload once, then tell Claude (rollback above).
- **[WRITES DB]** (owner only, optional) the theme toggle and the real Force Sync Enter test described above.

## Production Changes (owner approval)
Your "proceed" approves all of the following, once:
- **No database changes, deploys or data writes.** No SQL file, no edge function, no migration, no production data write. The change is front-end only: one edited `index.html`, five new script files, a small delegator edit, test files and two audit-tool files. It reaches the public site through the normal `/ship-it` merge to `main`, which republishes the static GitHub Pages site (the usual code merge, not a separate deploy step).
- The browser walkthrough reads the owner's local copy and logs in as the owner; it writes nothing.
- Rollback: revert the single batch commit (see Rollback plan).

## UI Topology
None. No button, modal or element is created, moved or removed: the `#forceSyncInput` box stays where it is (only the way it triggers Enter changes, from an attribute to a delegator token); the TIPZ, snapshot and Force Sync modals, the nav-tab strip and its scroll arrows are untouched (the arrows are still built at run time by the same code). The Mermaid blueprint in the Master Reference needs no edit. (If the owner chooses "fix now" for Question 1, still none: the alias barcode box and tip editor stay in place.)

## Database Changes
None. No table, column, policy, grant or view is added or changed; no rollback SQL (`docs/plans/chore-backend-security-hardening-pass4_ROLLBACK.sql` is not needed); no `## Database Schemas` update is required by this batch (a documentation gap for two existing tables is listed under Out-of-scope).

## Questions (defaults apply if you just say "defaults")
1. **Two dead inline handlers inside the moved code** (they have never worked, because the page's HTML cleaner strips them): pressing Enter in the alias barcode box does not save, and clicking out of a tip's text box does not save. Fix them now with delegator tokens (Step 10), or log them? **Default: log them.** Reason: Batch 4 is meant to change nothing, which is what makes the move provable; "fix now" would make the tip box start writing to the database on blur, which needs its own tests and your hands-on check.
2. **Block B (the three snapshot functions in the old second inline script)** is dead code, because `inventory-module.js` redefines all three later. Delete it (default), or move it to its own file unchanged?
3. **Enter key mechanism:** new `keydown` listener in the delegator (default), or reuse the existing `keyup` token? (`keyup` fires on release and after IME confirmation; recommendation above.)
4. **ESLint on the moved files:** the 130 KB moves from "never linted" to "linted". If it produces warnings, add the new files to the ESLint ignore list with a tracking note (default; keeps today's "0 problems" and loses no coverage), or accept the warnings, or clean the code up in a separate task?
5. **Theme bootstrap becomes an extra blocking file request** in `<head>` (cached after the first visit). Accept for now (default), noting that Batch 5 could instead keep it inline with a fixed content hash in the policy.

## Out-of-scope findings
This is the plan's single leftovers list (Roadmap and follow-ups included). The dispatcher gives each line a ledger tag; suggested tags follow the arrow. Line numbers are as of before Batch 4.
- Roadmap Batch 5 (CSP): remove `'unsafe-inline'` from `script-src` after Batch 4; keep `style-src 'unsafe-inline'` as a separate decision because inline style attributes are everywhere; the IDE Live Server injects its own inline script, so test Batch 5 with a different server or a preview build [Files: index.html] → pending (suggested: 📌 Tracked in chore/backend-security-hardening)
- Batch 5 prep: 12 lines with `onmouseover`/`onmouseout` attributes (24 attributes) at `index.html:4645, 4651, 4677, 4714, 4715, 7026, 7027, 7042, 7043, 7114, 7156, 7157` and `onmousedown` at `:8244` block removing `'unsafe-inline'`; convert them to delegator tokens (the delegator already has mouseover/mouseout/mousedown listeners) [Files: index.html, assets/js/system-event-delegator.js] → pending (suggested: 📌 Tracked in chore/backend-security-hardening)
- Two inline handlers that the page's HTML cleaner already strips at run time (alias barcode Enter-to-save, tip editor save-on-blur and focus styling), so those features do not work today; fixed in this batch only if Question 1 is "fix now" [Files: assets/js/system-app-core.js, assets/js/tipz-module.js, assets/js/system-event-delegator.js] → pending (suggested: 📥 Logged to chore/backend-security-hardening, or ✅ Fixed if Question 1 says fix now)
- The XSS scanner's inline-handler rules only match `onclick`, `onchange`, `onsubmit`, `oninput`; extend them to every `on<event>` attribute so `onkeypress`/`onblur`/`onfocus`/`onmouse*` are caught [Files: scripts/xss-audit.js] → pending (suggested: 📥 Logged to Inbox)
- Content sits after the closing `</body>` tag (the app-core script slot and the modals that follow it); the browser repairs it but the markup is malformed [Files: index.html:4750-8389] → pending (suggested: 📥 Logged to Inbox)
- Moved-but-not-improved code kept verbatim: one off-pattern static `innerHTML = getRTToolbar()` (static, safe), and an `innerHTML +=` on the header in sandbox mode [Files: assets/js/tipz-module.js, assets/js/system-app-core.js] → pending (suggested: 📥 Logged to Inbox)
- `window.onerror` logs only a line number, which now refers to the new file; add the file name to the log line [Files: assets/js/system-app-core.js] → pending (suggested: 📥 Logged to Inbox)
- Moved files are excluded from or noisy under ESLint (see Question 4); clean the code and bring them under lint [Files: eslint.config.mjs, assets/js/system-app-core.js] → pending (suggested: 📌 Tracked in chore/lint-and-test-hygiene)
- Block D builds arrow overlays with `position: absolute` in a style string, against the layout rule; revisit [Files: assets/js/system-nav-scroll.js] → pending (suggested: 📥 Logged to Inbox)
- Some moved templates place database text into HTML that is sanitised but not escaped (category: unescaped database strings inside sanitised templates); build those parts with DOM and `textContent` [Files: assets/js/system-app-core.js, assets/js/tipz-module.js] → pending (suggested: 📥 Logged to Inbox, neutral wording)
- `error.message` text is interpolated into sanitised HTML in several error states of the moved code [Files: assets/js/system-app-core.js, assets/js/tipz-module.js] → pending (suggested: 📥 Logged to Inbox)
- Review row access on two further tables, after confirming which screens need them (owner to confirm the intended access) [Files: supabase/migrations/] → pending (suggested: 📥 Logged to chore/backend-security-hardening)
- Master Reference `## Database Schemas` lacks the suggestions-board table (columns: id, created_at, user_email, suggestion, priority, status) and the settings table (columns: setting_key, setting_value, created_at); verified read-only 2026-12-24 [Files: tools/SK8Lytz_App_Master_Reference.md] → pending (suggested: 📌 Tracked in chore/docs-and-audit-baseline-hygiene)
- html5-qrcode 2.3.8 is loaded twice (`index.html:20` from unpkg and `:7568` from jsdelivr); keep one [Files: index.html] → pending (suggested: 📥 Logged to Inbox; already in the Inbox from Batch 3, so mark duplicate if it is still open)
- Stale `data-app-click` attributes in the bom, inventory, packerz and system-tools modules have no delegator case [Files: assets/js/bom-module.js, assets/js/inventory-module.js, assets/js/packerz-module.js, assets/js/system-tools-module.js] → pending (suggested: 📥 Logged to Inbox)
- `label-designer.js?v=1` is not bumped by the version script (its stamp format differs), so it can be served stale after a release [Files: index.html, scripts/bump-system-version.js] → pending (suggested: 📥 Logged to Inbox)
- Inert hover handlers in `inventory-module.js:2673` that the HTML cleaner strips [Files: assets/js/inventory-module.js] → pending (suggested: 📥 Logged to Inbox)
- The note at `docs/plans/fix-sales-ledger-order-duplication-race.md:154` (Enter path bypasses the button lock) looks stale: `triggerForceSync` has its own in-flight guard and uses the button lock; confirm and correct [Files: docs/plans/fix-sales-ledger-order-duplication-race.md] → pending (suggested: 📌 Tracked in chore/docs-and-audit-baseline-hygiene)
- After Batch 4, `CLAUDE.md` (Architecture: "very large, inline `<script>`/`<style>`") and the Master Reference say inline scripts exist; refresh in `/wind-down` [Files: CLAUDE.md, tools/SK8Lytz_App_Master_Reference.md] → pending (suggested: 📥 Logged to Inbox)
- If Question 2 is "move, not delete": block B's three dead functions would live on in a file of their own [Files: assets/js/] → pending (only created if the owner picks move; suggested: 📥 Logged to Inbox)

## Follow-ups
Build and validation findings are appended here by the dispatcher after the batch runs (this planning stage has none). Leftovers and Roadmap items are in the Out-of-scope list above, which is the single leftovers list.

### Dispositions after Batch 4 (owner "proceed", all defaults, 2026-12-24)
Out-of-scope list above, in order:
- Roadmap Batch 5 → 📌 Tracked in chore/backend-security-hardening (existing Batch 5 token)
- Batch 5 prep, 13 handler lines (24 hover attributes plus the drag handle) → 📥 Logged to chore/backend-security-hardening (new token; the earlier "four attributes" token undercounted)
- Two dead inline handlers (owner chose "log") → 📥 Logged to Inbox
- XSS scanner inline-handler coverage → 📥 Logged to Inbox
- Content after the closing body tag → 📥 Logged to Inbox
- Verbatim off-pattern static sinks in moved code → 📥 Logged to Inbox
- Error handler line numbers lack the file name → 📥 Logged to Inbox
- Moved files excluded from ESLint (three files; two stayed linted) → 📥 Logged to chore/lint-and-test-hygiene
- Overlay positioning style in the nav-scroll file → 📥 Logged to Inbox
- Unescaped database strings inside sanitised templates in moved code → 📥 Logged to chore/security-debt-b8
- Error text interpolated into sanitised HTML in moved code → 📥 Logged to chore/security-debt-b8
- Row access on two further tables → 📥 Logged to chore/backend-security-hardening
- Master Reference lacks two tables → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- Camera scanner library loaded twice → 📌 Tracked in chore/cdn-library-tidy
- Stale `data-app-click` attributes → 📥 Logged to Inbox
- Label designer cache-buster not bumped → 📥 Logged to Inbox
- Inert hover handlers in a sanitised inventory template → 📥 Logged to Inbox
- Stale Enter-path note in the order-duplication plan → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- CLAUDE.md "inline script" wording → ✅ Fixed (this batch's code commit); Master Reference wording → ✅ Fixed (this batch's ledger commit)
- Block B kept in its own file → 🚫 No task: by design (owner chose delete; block removed)

Build and validation findings:
- Naming-scanner baseline metadata (total and per-rule counts, about 100 stale fingerprints) is out of date; 3 moved fingerprints were added by hand → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- `tests/csp-policy.test.js` header described only Batch 3 → ✅ Fixed (this batch's code commit)
- Unused-ID warning in the production module → 🚫 No task: by design (documented permanent exception in the naming-scanner task)
- Test output prints a sanitizer-fallback warning many times → 📌 Tracked in chore/lint-and-test-hygiene (existing sanitizer-fallback warning token)
- Banned ternary fallback in the QA dashboard → 📌 Tracked in chore/security-debt-b8
- Close-button labels in some modals are upper-case "CLOSE" or "CLOSE DASHBOARD" → 📥 Logged to Inbox
- The NEXUZ tab's internal name "nexl" should be listed as an alias in the Master Reference → ✅ Fixed (this batch's ledger commit)
- IME-confirm Enter cannot be tested by hand → 🚫 No task: by design (covered by tests/force-sync-enter-key.test.js)
- Live Server injects its own inline script → 📌 Tracked in chore/backend-security-hardening (Batch 5 token)
- Comment above the nav-scroll script tag → 🚫 No task: by design (still an accurate label)
- Playwright wrote its snapshot logs to the root `.playwright-mcp/` folder (gitignored) → 📌 Tracked in chore/workflow-polish
