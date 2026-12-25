# Plan: Hub Bug Fixes (`fix/hub-bug-fixes`)

**Task:** `fix/hub-bug-fixes`  **Written:** 2026-12-24 by the implementation planner (idea-intake master plan).
**Runs after:** `fix/security-must-fix` (Security Must-Fix, task 1 of 3). **Live checks:** none needed; no database query was required and no `.env` file was read.
**Merged from (read-only, not edited):** `fix-nexuz-backup-and-webhook-ui.md`, `fix-packerz-sop-upload-product-id.md`, `fix-app-shell-followups.md`, `fix-label-print-input-quirks.md`, `fix-remote-tools-followups.md`. Only the bug items below were kept; everything else in those plans is dropped (owner decision 2026-12-25).

## Goal / Architecture
Fix six real, user-visible bugs in the Hub and the phone scanner page. No new screens, no new buttons. ADR: [ledger-consolidation-2026-12-25.md](../architecture/ledger-consolidation-2026-12-25.md) (task 2 of 3).

| # | Bug (plain English) | Fix in one line |
|---|---|---|
| 1 | NEXUZ -> BRAINZ -> EXPORT BACKUP (XLSX) refuses to run: two newer database tables are on neither the "back these up" list nor the "skip these" list (`system-tools-module.js:1495-1497`, guard at `:1638-1644`). | Add both to the skip list (`crash_telemetry`, `spot_sessions`: phone-app data, not business data; the FULL SQL BACKUP path already covers them). Keep the guard strict. |
| 2 | A refused export shows only "Export Error" in a status bar in a different card; the real reason is lost (a blocking `alert()` at `:1642`). | Add a reason line directly under the export button (`index.html:3101`) and drop the `alert()`. |
| 3 | PACKERZ SOP uploads land in `sops/packerz/unknown/`. The editor's upload button (`system-tools-module.js:2730`) has no `data-prodid`; the fallback in `production-module.js:362-365` reads a dropdown (`packerzAdminRecipeSelect`) that no longer exists. | Add `data-prodid="${prodId}"` to the button; delete the dead dropdown lookup; when no item is chosen yet (`prodId === 'unknown'`, set at `production-module.js:241`), show the button disabled with a "Select an item first" hint instead of uploading to `unknown`. |
| 4 | Two template handlers never fire (the browser rule list blocks inline handlers): the Alias Manager barcode box does not save on Enter (`system-app-core.js:1064`, `onkeypress`); TIPZ does not save on click-away and the blue focus outline never shows (`tipz-module.js:96`, `onblur`/`onfocus`). | Replace with delegator tokens `data-keydown="keydown_enter_saveAliasBarcode"`, `data-blur="blur_saveTipzInline"`, `data-focus="focus_tipzEditorHighlight"` plus `data-id`; add the three `case` lines to `system-event-delegator.js` (keydown listener `:1725`, focus `:2112`, blur `:2131`). |
| 5 | Label print: `{{PRODUCT_NAME}}`, `{{SKU}}`, `{{BARCODE}}` insertion expands `$&`, `$'` and `` $` `` instead of inserting them literally (`label-designer.js:392-394` preview, `:663-665` print); the print loop (`:654`) uses `item.qty` uncoerced. | Use replacer functions (`() => value`) in both places; coerce quantity to a whole number, 0 to 500, and say in the print status when a value was capped. |
| 6 | Cycle counts: the phone's planning sliders never move the PC sliders. The phone sends on `window.syncChannel` (`remote-scanner.html:1590-1591`), which is never set (the page's own channel is the local `let syncChannel`, `:849`), so the send is skipped. Also the phone "Close Portal" button (`:833`, `case 'rt_closePortal': window.close()` at `:1723`) may do nothing on a tab opened from a QR code. | Send on the page's own `syncChannel`, guarded by `isDesktopActive` like the other sends (e.g. `:1378`); give Close Portal a visible fallback panel if `window.close()` leaves the page open. PC side: `inventory-module.js:1490-1507`. |

**Cross-task order:** this task runs after `fix/security-must-fix`, which changes the cycle-count / camera tool pairing. **Item 6 must start from a branch that already contains that change** (`git fetch origin main` then `git merge origin/main` per CLAUDE.md trunk hydration; the request said "rebase", but shared work is merged, not rebased). Re-read `remote-scanner.html` and `inventory-module.js:1331-1600` after the merge: line numbers above may move and the pairing code may have changed which channel each side uses. If it did, adapt the fix to the channel the pairing now provides rather than the one described here.

## Type
`[Type: bug, ui]`. **bug kit:** root cause, a red test first where one is cheap, no unrelated edits, Boy Scout rule off. **ui kit:** 4-state UX, 48px tap zones, Close wording, Flexbox, button progress labels, owner testing guide naming the exact Hub tab and button. No `*-engine.js` file is touched, so test-first is not mandatory; the tests are still written before the fix because they prove each bug.

## Global Constraints
- **Vanilla JS only**; `const`/`let`, no `var` in new code; no new package or CDN library; Web Bluetooth not touched.
- **Flexbox only** (`%`, `vh`/`vw`, `calc`, `clamp`); no `position:absolute` hacks, no negative margins. **48px minimum tap zones** on every new or changed control (disabled upload button, Close Portal fallback).
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns, never the ternary. Database strings (table names in the export reason, product ids) are set with `textContent` / `setModuleStatus` (uses `innerText`), never `innerHTML`. Templates that stay HTML go through direct `window.safeHTML(x)`. The two re-wired templates drop inline `on...=` attributes; new attributes are static tokens. The upload path id is checked against a UUID/slug pattern (no path separators) before it builds the storage path. Run `node scripts/xss-audit.js` before and after; output must not gain a hit.
- **4-state UX** for the new message lines: Loading (button label `⏳ EXPORTING...`), Error (red `mod-error` text with the reason), Empty (line hidden when idle), Success (green text, then cleared).
- **UI mutex:** `btnExportBackup` stays inside `window.executeWithButtonAction` (labels `⏳ EXPORTING...` -> `✅ EXPORTED!`). The Enter-to-save path passes the row's SAVE button to `window.saveAliasBarcode`, so the same lock applies as a click. No new database-mutation button.
- **Zero-refresh:** alias save already re-runs `renderAliasManager()`, `renderBarcodzGrid(true)` and `buildBarcodzCache()`. TIPZ updates `currentTipzData` in place. Export and print write nothing. The phone planning update re-runs `window.updateStockzAuditROPSimulator()`.
- **Close buttons:** the word "Close" only (red, `btn-red`), never "X"/"✕". The Close Portal fallback is plain instruction text, no glyph.
- **RLS:** no change. `tipz` and `storefront_aliases` writes use the same signed-in client as today; the export still uses the admin-only table-list function (a non-admin now sees a clear message instead of a bare "Export Error"). All objects named here are website objects; no SK8Lytz phone-app table is read or written beyond the existing export skip list. No shared sign-up-path change.

## Files Touched
Batch 1 (four agents, disjoint files):
- **A (export + upload button):** `index.html` (new `<div id="exportBackupMsg">` under `:3101`), `assets/js/system-tools-module.js` (`:1495-1497`, `:1628-1676`, `:2730`), `tests/backup-schema.test.js`
- **B (upload fallback):** `assets/js/production-module.js` (`:344-367`), `tests/sop-upload-product-id.test.js` (new)
- **C (label print):** `assets/js/label-designer.js`, `tests/print-document-escape.test.js`
- **D (two handlers):** `assets/js/system-event-delegator.js`, `assets/js/system-app-core.js`, `assets/js/tipz-module.js`, `assets/js/neogleamz-engine.js` (`ADD_ATTR`, `:56`), `tests/csp-policy.test.js` (`MAX_JS_INLINE_HANDLER_LINES` at `:534`: 3 to 1), `tests/alias-tipz-delegator.test.js` (new)

Batch 2 (after Security Must-Fix has shipped and `main` is merged in):
- **E (phone planning + Close Portal):** `tools/remote-scanner.html`, `assets/js/inventory-module.js`, `tests/remote-scanner-bridge.test.js` (new)

Separate `chore(ledger)` commit (not code): `tools/SK8Lytz_App_Master_Reference.md` (Mermaid node near `:189`; the Enter/focus/blur token paragraph; the CSP leftover-handlers sentence).
Not touched: `supabase/*`, `package.json`, `tools/local-engine.js`, `scripts/*`, `.agents/*`, the baseline plans.

## Approach
Branch `fix/hub-bug-fixes`. Step 0: `git branch --show-current`, `npm test` (note the pass count), `node scripts/xss-audit.js > scratch/xss-before.txt`.

### Batch 1
1. **Export (A).** Test first in `tests/backup-schema.test.js`: table list returns `crash_telemetry`, `spot_sessions` and two real app tables; expect the file is written, no `alert`, and neither new table is queried. Then add both names to `IGNORED_TABLES`; do not touch the guard logic. Add the reason line: hide it at the start; show "Export stopped: the database has tables the backup does not know about (a, b)...", "Export needs an admin account." or "Export failed: <message>" in `mod-error` via `setModuleStatus('exportBackupMsg', ...)`, and "Backup downloaded." on success (cleared after 4 s). Keep the thrown error and `setMasterStatus("Export Error")`. Update the existing case that expects `alert`. Pin test: no name is in both lists. Verify: `npx jest tests/backup-schema.test.js`.
2. **Upload id (A+B).** Test (jsdom, real modules): `buildUnifiedSopLayoutHTML({sopType:'packerz', prodId:'<uuid>'})` gives an upload button carrying that `data-prodid`; with `prodId:'unknown'` the button is disabled and shows the hint; `triggerSopDirectUpload` never builds a path containing `unknown` or a path separator when a product is selected, and refuses with a visible message when there is no id. Then implement: `:2730` gets `data-prodid`; delete `production-module.js:362-365`; keep the `batches` dropdown fallback only if a live editor still renders a button without the id (the per-row button at `production-module.js:103` already carries it); never fall through to `'unknown'`. Verify: `npx jest tests/sop-upload-product-id.test.js`.
3. **Handlers (D).** Test first (jsdom, model on `tests/force-sync-enter-key.test.js`): Enter in the alias input calls `saveAliasBarcode(sku, value, saveButton)` once with `preventDefault`; other keys and IME Enter do nothing; blur on the TIPZ editor calls `saveTipzInline(<number>)` once; focus sets the outline; the real `window.safeHTML` keeps `data-keydown`, `data-blur`, `data-focus`, `data-id`, `data-sku`, `contenteditable` and still strips a hostile `onkeypress`. Then edit the two templates and the three delegator cases, append `'data-keydown'` and `'data-id'` to `ADD_ATTR`, and lower the pin in `csp-policy.test.js` to 1 (one other known template line is owned by an unrelated cleanup and stays). Use the same `data-sku` encoding the SAVE button on that row uses so Enter and click resolve the same input id. Verify: `npx jest tests/alias-tipz-delegator.test.js tests/csp-policy.test.js tests/force-sync-enter-key.test.js`.
4. **Label print (C).** Extend `print-document-escape.test.js`: a name containing `$&` and `$'` prints literally; quantity `"3"` prints 3, `-1`/`"abc"` print 0, a huge value prints 500 and sets the capped notice; the golden master stays unchanged. Implement the replacer functions and the coercion; keep the existing escape helper applied after replacement. Verify: `npx jest tests/print-document-escape.test.js`.

### Batch 2
5. **Phone planning update + Close Portal (E).** Merge `origin/main` first (see Cross-task order). Test (text-based on `remote-scanner.html`, jsdom on the PC listener): the planning send uses the page-local channel guarded by `isDesktopActive` and never `window.syncChannel`; the PC listener converts incoming values with `Number()` and keeps them inside each slider's min/max (the phone sends strings), ignoring non-numbers. Implement. Close Portal: keep `window.close()`; if the page is still open shortly afterwards, replace the success overlay body with a "You can close this tab now" panel (text only, 48px tap zone). The testing guide records the observed behaviour on a real phone. Verify: `npx jest tests/remote-scanner-bridge.test.js`.

Final checks (each batch): `npm test`, `npx eslint .`, `node scripts/xss-audit.js > scratch/xss-after.txt` and compare with before. Implementers never commit; one batch commit after the validation swarm; Master Reference in its own `chore(ledger)` commit.

## Test Plan
- **Automated:** the five test files above plus `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.
- **Browser, read-only (Claude, `http://127.0.0.1:5500`, owner logs in):** NEXUZ -> BRAINZ -> Backup & Restore: click EXPORT BACKUP (XLSX), the file downloads and "Backup downloaded." appears under the button; MAKERZ -> PACKERZ SOP editor: upload button disabled before an item is chosen, enabled after; a page-load sweep shows no new browser-rule violations; the live DOMPurify keeps the new `data-*` attributes.
- **Owner [WRITES DB]:** Alias Manager: type a barcode, press Enter (saved, row refreshes, no reload), restore afterwards; header TIPZ: edit a tip, click away, reopen (kept); PACKERZ: upload one test file, object path is `sops/packerz/<recipe id>/`; STOCKPILEZ -> Cycle Counts: scan the QR on a real phone, moving the planning sliders moves the PC sliders, Close Portal closes the tab or shows the fallback; FULFILLZ -> LABELZ -> TEMPLATES -> PRINT BATCH (TEMPLATE) with a product name containing `$&` and quantity 3.

## Database Changes
None expected. No table, column, policy, function or grant changes; no rollback SQL; no Master Reference `## Database Schemas` change. Item 1 only changes which tables the spreadsheet export skips; no data is written or deleted.

## Deploys & Owner Approvals
Your "proceed" approves: no SQL, no edge-function deploy, no production data write. Front-end and tool-page files only, shipped by the normal `/ship-it` merge to `main`. Owner testing writes one barcode, one tip edit and one test upload (all restorable); nothing is run unless you say so. Defaults if you say "defaults": both new tables skipped by the export; the upload button disabled until an item is chosen; print quantity cap 500 (change at this stop if a real batch is larger).

## UI Topology
Master Reference Mermaid (separate `chore(ledger)` commit): add one child node under `BrainzExport` (line ~189), e.g. `BrainzExportMsg[Export reason line<br>DOM: exportBackupMsg]`. The Close Portal fallback panel lives on `tools/remote-scanner.html`; add a node only if that page already appears in the blueprint, otherwise note it in the same commit. The disabled upload button and the three handler tokens add or move no button.

## Review Focus (riskiest first)
1. **Export guard stays strict.** Only two names are added to the skip list; an unknown table must still stop the export and write no file.
2. **Enter-to-save and click-away-save write exactly once** with the right id/sku (SKU with an apostrophe), the button lock holds on a fast double Enter, an unchanged TIPZ blur writes nothing, and the new `data-*` attributes survive the real cleaner on the live CDN DOMPurify (not just the newer test copy).
3. **Upload never files under `unknown`**, the id is checked before the storage path is built, and the batches/LAYERZ editors still upload correctly.
4. **Phone planning channel after Security Must-Fix:** the fix must use whatever channel pairing that task left in place; the PC listener coerces and clamps the values.
5. **Label print output unchanged** for normal data (golden master), preview and print behave the same, and the quantity cap does not block real batch sizes.

## Out-of-scope findings
None. N minor items below threshold (hygiene notes carried in the five source plans were dropped by the owner's 2026-12-25 decision). Existing SOP files already under `sops/packerz/unknown/` stay where they are; moving them is a one-off owner action, not a task.
