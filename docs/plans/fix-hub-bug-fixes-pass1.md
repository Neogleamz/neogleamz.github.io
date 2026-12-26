# Plan: Hub Bug Fixes, Batch 1 of 2 (`fix/hub-bug-fixes`, pass 1)

Written 2026-12-25 by the implementation planner. It builds on the baseline plan [fix-hub-bug-fixes.md](fix-hub-bug-fixes.md) (read-only; not edited), on the Security Must-Fix plans [pass 2](fix-security-must-fix-pass2.md) and [pass 3](fix-security-must-fix-pass3.md) (what changed in the files this task touches), and on the [ledger consolidation ADR](../architecture/ledger-consolidation-2026-12-25.md). While planning, only read-only work was done: files were read, and a few read-only database queries (SELECT on the column list, the policy list and the storage object list) were run. Nothing was written to the database, and no `.env` file was read.

## Goal
Fix five real, user-visible Hub bugs from the baseline (items 1 to 5) and one carried-over bug (FU-1), all in Batch 1. No new screen, no new button. No database change.

| # | Bug in plain English | Fix in one line |
|---|---|---|
| 1 | NEXUZ -> BRAINZ -> **EXPORT BACKUP (XLSX)** refuses to run: two newer database tables are on neither the "back these up" list nor the "skip these" list, and the guard stops the export. | Add both (`crash_telemetry`, `spot_sessions`) to the skip list; keep the guard strict. |
| 2 | A refused export shows only "Export Error" in a status bar in a different card; the real reason is lost behind a blocking `alert()`. | Add a reason line directly under the export button; drop the `alert()`. |
| 3 | PACKERZ / BATCHEZ / LAYERZ SOP editor: the toolbar **Upload** button has no item id, and its fallback reads a dropdown that no longer exists in two of the three editors, so files land in `sops/<type>/unknown/`. | Give the button the chosen item; remove the dead dropdown lookup; with no item chosen, show the button disabled with a hint and never upload to `unknown`. |
| 4 | Two template handlers never fire (the browser rule list blocks inline handlers): the Alias Manager barcode box does not save on Enter; TIPZ does not save on click-away and its blue focus outline never shows. | Replace them with delegator tokens (`data-keydown`, `data-blur`, `data-focus`) plus `data-id`. |
| 5 | Label print: product name / SKU / barcode insertion mangles `$&`-style text, and the quantity is used raw. | Insert with replacer functions; coerce the quantity to a whole number from 0 to 500 and say so when it was capped. |
| FU-1 | The PACKERZ QA sign-off for production work orders (Batchez / Layerz) reads and writes a table that no longer exists, so the sign-off fails. | Point the read and the write at the work order's existing `wip_state` JSON column on `work_orders` (no database change). |

## Type
`[Type: bug, ui]`. **bug kit:** root cause first, a red test before the fix where it is cheap, no unrelated edits, Boy Scout rule off. **ui kit:** 4-state UX, 48px tap zones, **Close** wording, Flexbox, Save -> Saving... -> Saved! labels, an owner testing guide that names the exact Hub tab and button. No `assets/js/*-engine.js` file is touched, so test-first is not mandatory; the tests are still written first because they prove each bug.

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only.** Tables read or written: `work_orders` (FU-1), `storefront_aliases` (alias save, unchanged), `tipz` (tip save, unchanged), the admin-only table-list function the export already calls, and the `sop-media` storage bucket (upload, unchanged rules).
- **SK8Lytz phone app:** `crash_telemetry` and `spot_sessions` are SK8Lytz phone-app tables. This batch only adds their two names to the Hub's "skip these" list in a JavaScript array, so the spreadsheet export ignores them. The Hub never reads, writes or changes them, and no row rule, right, routine or limit on them is touched. No task is logged for them.
- **Shared sign-up path:** not touched. Nothing here changes how any account is created or signs in.
- **Edge functions:** none touched, none deployed.

## What moved since the baseline (re-located at current lines, 2026-12-25)
Security Must-Fix added code to `system-tools-module.js` (backup list block) and rewrote the pairing code in `packerz-module.js`, `inventory-module.js` and the two phone pages. Items 1 to 5 were not changed by it; only the lines below shifted.

| Item | Baseline line | Current line (this plan) |
|---|---|---|
| Export skip list `IGNORED_TABLES` | `system-tools-module.js:1495-1497` | `:1495-1497` (unchanged) |
| Export guard and `alert()` | `:1638-1644` | `:1662-1668` (the new backup-list block sits above it) |
| Export catch / status | `:1676` area | `:1697-1699` |
| Backup card, `btnExportBackup` | `index.html:3101` | `:3101` (unchanged) |
| SOP editor toolbar Upload button | `system-tools-module.js:2730` | `:2754` |
| Per-row upload button / ADD STEP button | `production-module.js:103` / `:89` | `:103` / `:89` (unchanged) |
| Upload handler and dead dropdown lookup | `production-module.js:344-367` | `:344-367` (unchanged) |
| Empty-item layout (`prodId: 'unknown'`) | `production-module.js:241` | `:241` (unchanged) |
| Alias barcode `onkeypress` / SAVE button | `system-app-core.js:1064` | `:1064` / `:1065` (unchanged) |
| TIPZ `onblur` / `onfocus` | `tipz-module.js:96` | `:96` (unchanged) |
| Delegator keydown / focus / blur listeners | `:1725` / `:2112` / `:2131` | `:1725` / `:2112` / `:2131` (unchanged) |
| `click_saveAliasBarcode` case | `system-event-delegator.js:1480` | `:1480` |
| Label preview / print replace calls | `label-designer.js:392-394`, `:663-665`, `:654` | unchanged |
| CSP inline-handler pin | `tests/csp-policy.test.js:534` | `:534` (value 3, three known lines: `inventory-module.js:2803`, `system-app-core.js:1064`, `tipz-module.js:96`) |
| FU-1 read / write of the missing table | n/a | `packerz-module.js:625-631` (read), `:1148-1162` (write) |

## Global Constraints
- **Vanilla JS only**, `const` / `let`, no `var` in new code; no new npm package or CDN library (dependency gate not triggered); Web Bluetooth not touched.
- **Flexbox only** (`%`, `vh` / `vw`, `calc`, `clamp`); no `position:absolute` structural hacks, no negative margins. **48px minimum tap zones** on every new or changed control: the disabled upload button keeps the exact sizing of its toolbar siblings; the export reason line is text, not a control.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns, never the ternary fallback.
  - Database strings (table names in the export reason, item names in the upload path, work-order ids) are shown with `textContent` / `innerText` (`setModuleStatus` already uses `innerText`) or built with DOM calls, never put into `innerHTML`.
  - Templates that stay HTML go through direct `window.safeHTML(x)`.
  - The two re-wired templates drop their inline `on...=` attributes; every new attribute is a static token (`data-keydown`, `data-blur`, `data-focus`) or a data value that has first been attribute-escaped (quote, ampersand, less-than, greater-than) with a small file-local helper (three copies, one per file; no shared file is created).
  - The upload folder name is cleaned to letters, numbers, `.`, `_`, `-` before it builds a storage path (no path separator can survive).
  - Run `node scripts/xss-audit.js > scratch/xss-before.txt` first and again after; the output must not gain a hit.
- **4-state UX, UI mutex, zero-refresh:** see the three sections below.
- **Close buttons:** no Close button is added or changed. No "X" glyph anywhere.
- **RLS implications:** none changed. The Hub writes use the signed-in admin session exactly as today (`work_orders`, `storefront_aliases` and `tipz` have one admin-only rule each; `sop-media` upload is admin-only since Security Must-Fix). A non-admin login would see the same refusal messages as today (the export now says so in plain words).
- **Database (HYBRID):** no migration, no `NOTIFY pgrst`, no deploy.
- **Wording:** this is a bug task; it names only the files and objects it changes. Nothing open is described beyond that.

## Security (XSS, RLS)
- **No security fix is in this batch.** The batch must not weaken anything: the export guard stays strict (an unknown table must still stop the export and write no file); the alias, tip and QA writes keep using the signed-in client; no sanitizer setting is relaxed.
- **Sanitizer attributes:** `window.safeHTML` (DOMPurify) already allows `data-*` attributes by default. The new tokens are `data-keydown` and `data-id` (the TIPZ row already uses `data-id`). A test with the real DOMPurify proves they survive and that a hostile `onkeypress` / `onblur` is still stripped. **`neogleamz-engine.js` is therefore not edited** (the baseline planned to append two names to `ADD_ATTR`; that is dropped unless the test shows it is needed; if it is, stop and ask, because it is the sanitizer file).
- **Attribute values from the database** (SKU, recipe name) were previously put raw into `data-sku="..."` / `data-prodid="..."` and, for the SKU, with a backslash added in front of apostrophes. A value that contains a double quote cuts the attribute short, and a backslash is wrong now that no inline JavaScript reads it. The fix escapes the value for an HTML attribute and removes the backslash (see item 4).
- **RLS:** unchanged and re-checked read-only: `work_orders`, `storefront_aliases` and `tipz` each carry one admin-only rule (all commands). FU-1 adds no new access path.

## 4-state UX
- **Export reason line (`#exportBackupMsg`, under `btnExportBackup`):** Loading: the button shows `⏳ EXPORTING...` and the line is hidden. Error: red `mod-error` text with the reason ("Export stopped: the database has tables the backup does not know about (a, b). Nothing was exported.", "Export needs an admin account.", or "Export failed: <message>"), with the status bar still saying "Export Error". Empty: hidden when idle. Success: green "Backup downloaded." then cleared after 4 seconds.
- **SOP editor upload:** Loading `⏳ UPLOADING...` (existing). Error: existing "Upload failed: <message>" line. Empty (no item chosen): button disabled with the title and a one-line hint "Select an item first"; a press on it never opens the file picker. Success: the URL lands in the checklist box or the empty media row (existing).
- **TIPZ inline edit:** the focus outline shows on focus and clears on blur; an unchanged tip writes nothing; an empty tip is refused with the existing message; a failed save shows the existing error text.
- **Alias barcode:** the Enter key behaves exactly like the **SAVE** click (button label `SYNCING...` then `✅ SAVED`, status bar "Barcode Saved!").
- **Label print:** quantity shown as printed; if any quantity was capped at 500 the status bar says so and the print-verification pop-up carries one static sentence.
- **QA sign-off for a work order (FU-1):** Error: the existing "Critical Database Warning: Your QA Signoff was not committed! <reason>" alert, now also when the work order row cannot be found. Success: the row turns green and the viewer closes (existing).

## UI mutex
- `btnExportBackup` stays inside `window.executeWithButtonAction` (`⏳ EXPORTING...` -> `✅ EXPORTED!`).
- The Enter key passes the row's **SAVE** button to `window.saveAliasBarcode(sku, value, button)`, so the same lock as a click applies and a fast double Enter writes once.
- The TIPZ blur save is not a button; a per-tip "save in flight" guard stops a double write on a fast blur-focus-blur.
- The SOP **Upload** button already locks itself while uploading (`pointerEvents` off, label `⏳ UPLOADING...`); unchanged.
- QA sign-off button `btnSopSignoff` keeps its existing enable / disable behaviour; the sign-off function returns early on the first error so a second click is not queued.

## Zero-refresh
- Alias save already re-runs `renderAliasManager()`, `renderBarcodzGrid(true)` and `buildBarcodzCache()`. Enter takes the same path.
- TIPZ updates `currentTipzData` in place (no re-render needed).
- Export and label print write nothing to the database.
- QA sign-off (FU-1): after the write the function patches the in-memory work order (`workOrdersDB` entry and `currentWO.wip_state` when it is the same order), re-colours the row, closes the viewer and calls the existing `window.renderActiveWO(<id>)` (it is already called there). The in-memory patch is required: `production-module.js` writes the whole `wip_state` from memory in several places, so a copy that lacks the sign-off would erase it on the next production save.

## Approach per item
Step 0 (everyone): `git branch --show-current` must be `fix/hub-bug-fixes`; `git fetch origin main` and `git merge origin/main` if behind; `npm test` (record the pass count); `npx eslint .` (record warnings); `node scripts/xss-audit.js > scratch/xss-before.txt`.

### Item 1 + 2: export skip list and reason line (Agent A)
- **Current:** `IGNORED_TABLES` at `assets/js/system-tools-module.js:1495-1497`; guard and `alert()` at `:1662-1668`; `.catch` status at `:1697-1699`; card at `index.html:3101`. Live read-only check 2026-12-25: exactly two tables (the two named in the Goal) are on neither list, so the export is refused today.
- **Test first** (`tests/backup-schema.test.js`; it already loads the real module with `eval`): (a) the table list returns the two new tables plus two real app tables: the file is written, no `alert`, and neither new table is queried; (b) an unknown table: no file, no `alert` call, `sysLog(..., true)` and status "Export Error" still fire, and `#exportBackupMsg` shows the unknown names as text; (c) an RPC error with code `42501` shows "Export needs an admin account."; any other error shows "Export failed: <message>"; (d) success shows "Backup downloaded." and clears after 4 s (fake timers); the line is hidden at the start of each run; (e) a table name containing markup is shown as text (no element is created); (f) a source pin: no name is on both lists (read the two arrays from the file text); the existing "should succeed" case keeps passing. Update the first existing case, which currently expects `alert`.
- **Then implement:** add the two names to `IGNORED_TABLES`; do not touch the guard logic; replace the `alert(msg)` with `setModuleStatus('exportBackupMsg', ...)` and a small show / hide helper; keep the thrown error and `setMasterStatus("Export Error", "mod-error")`; add `<div id="exportBackupMsg" class="mod-status status-idle" style="display:none; ..."></div>` directly under the button in `index.html` (set `display` from the code, because `setModuleStatus` only sets text and class).
- **Verify:** `npx jest tests/backup-schema.test.js --coverage=false`; `npx eslint assets/js/system-tools-module.js`.

### Item 3: SOP upload filed under "unknown" (Agent A button + Agent B handler)
- **Current:** toolbar button built in `buildUnifiedSopLayoutHTML` at `system-tools-module.js:2754` (no `data-prodid`; `prodId` is the recipe **name**, set at `:2679`, not a UUID: the live bucket folder `sops/batches/Haloz` confirms it). Handler `window.triggerSopDirectUpload` at `production-module.js:344-440`; the dead dropdown lookup is `:358-367` (`packerzAdminRecipeSelect` no longer exists; the `batches` branch reads `sopMasterProductSelect`, which works, but 3D / LAYERZ has no branch at all). Empty editor passes `prodId: 'unknown'` at `production-module.js:241`. Live bucket today holds two files under `sops/batches/unknown/`; none under `packerz`.
- **Contract between A and B (fixed here so they can work in parallel):** the toolbar Upload button carries `data-prodid="<attribute-escaped item name>"` and `data-soptype="<type>"` (it already has `data-target-textarea`); when the item is `'unknown'` it is rendered `disabled` with `title="Select an item first"`. B's handler reads `data-prodid` with `getAttribute` (the browser decodes the escaping).
- **Test first** (`tests/sop-upload-product-id.test.js`, new; jsdom; loads the real `production-module.js` as in `tests/comment-sync.test.js` / `tests/url-scheme-guard.test.js`, and the real `system-tools-module.js`): (a) `buildUnifiedSopLayoutHTML({ isEdit:true, sopType:'packerz', prodId:'Trail Lytz "12in"' })` gives an Upload button whose `data-prodid` reads back as exactly that name, and a name with a quote does not cut the attribute; (b) `prodId:'unknown'` gives a disabled button with the hint; (c) a new pure helper `window.buildSopUploadPath(sopType, prodId, fileName, nowMs)` returns `sops/<type>/<cleaned item>/<ms>_<cleaned file>` for `batches`, `layerz` and `packerz`, and returns `null` for an empty id, `unknown` (any case), an unknown type, or an id that cleans to nothing; no result ever contains `..`, a backslash, or a second slash in the item part; (d) `triggerSopDirectUpload` on a button without an id never opens the file picker, never calls `storage.from(...).upload`, and shows a visible message; with an id it uploads to the helper's path (mocked storage); (e) a source pin: the string `packerzAdminRecipeSelect` is gone and no `|| 'unknown'` fallback remains; (f) the per-row button and ADD STEP button also read back a name with a quote correctly.
- **Then implement:** A: add `data-prodid` and `data-soptype` to the toolbar button, disabled state for `unknown`, and attribute-escape `prodId` in the existing ADD PROCEDURE STEP button at `:2769` (same cause). B: add `window.buildSopUploadPath`; make `triggerSopDirectUpload` stop early with a message when the helper returns `null`; delete the dropdown block; attribute-escape `prodId` at `:89` and `:103`; keep the rest of the handler as is.
- **Verify:** `npx jest tests/sop-upload-product-id.test.js --coverage=false` (A's button cases stay red until A is done; run it after both agents); `npx eslint assets/js/production-module.js assets/js/system-tools-module.js`.

### Item 4: Enter-to-save and click-away-save (Agent D)
- **Current:** alias barcode input with `onkeypress` at `system-app-core.js:1064`; SAVE button at `:1065`; click case at `system-event-delegator.js:1480-1485` rebuilds the input id from `data-sku`. TIPZ editor with `onblur` / `onfocus` at `tipz-module.js:96`; `saveTipzInline(id)` at `:162` (module-level function, no `window.` binding). The delegator already has the Enter-only `keydown` listener (`:1725`, token `keydown_enter_triggerForceSync`), a capture-phase `focus` listener (`:2112`) and `blur` listener (`:2131`); each needs one new `case`.
- **Root cause beyond the inline handler:** the SAVE / LINK / UNMAP buttons and the recipe card header on the alias row write `data-sku="${sku.replace(/'/g, "\\'")}"`. A SKU with a double quote cuts the attribute short, and a SKU with an apostrophe arrives with a stray backslash, so the input id the click handler rebuilds no longer matches and **SAVE does nothing for those SKUs** (live data has SKUs of both kinds). Enter must resolve the same input, so the new input carries its own `data-sku` and all five `data-sku` writes on that row/card (`:1049`, `:1065`, `:1069`, `:1084`, and the new input) use one attribute-escaped raw value (Owner question 3).
- **Test first** (`tests/alias-tipz-delegator.test.js`, new; jsdom; model on `tests/force-sync-enter-key.test.js`; loads the real `system-event-delegator.js`):
  - Enter in the alias input calls `window.saveAliasBarcode(sku, value, saveButton)` exactly once with `preventDefault`; the SKU read back from a value containing `"` and `'` is exact; Tab / letters / IME-confirm Enter do nothing; a second fast Enter calls through again but the page lock is `executeWithButtonAction`'s job (assert the button element passed is the row's SAVE button).
  - Blur on the TIPZ editor calls `window.saveTipzInline(<number>)` once with the id taken from `data-id` (`Number`; a non-number id calls nothing); focus calls `window.focus_tipzEditorHighlight(el)`.
  - Real `window.safeHTML` (real `dompurify`, as in `tests/profit-journal.test.js`): the two new templates' attributes (`data-keydown`, `data-blur`, `data-focus`, `data-id`, `data-sku`, `contenteditable`) survive, and a hostile `onkeypress` / `onblur` is still stripped.
  - Source checks: `system-app-core.js` and `tipz-module.js` contain no `onkeypress`, `onblur` or `onfocus` attribute; the template lines use the escape helper for every `data-sku`.
- **Then implement:** replace the two templates (tokens `keydown_enter_saveAliasBarcode`, `blur_saveTipzInline`, `focus_tipzEditorHighlight`); add the three `case` lines to `system-event-delegator.js` that call small `window.*` functions (the Enter case finds the row's SAVE button with `el.parentElement.querySelector('[data-click="click_saveAliasBarcode"]')`); in `tipz-module.js` bind `window.saveTipzInline`, add `window.blur_saveTipzInline(el)` (id from `data-id`, in-flight guard) and `window.focus_tipzEditorHighlight(el)` (same border and background the inline handler set; the blur path clears them, as `saveTipzInline` already does); lower `MAX_JS_INLINE_HANDLER_LINES` in `tests/csp-policy.test.js:534` from 3 to 1 and update the test title wording (one known line stays at `inventory-module.js:2803`, owned by an unrelated cleanup).
- **Verify:** `npx jest tests/alias-tipz-delegator.test.js tests/csp-policy.test.js tests/force-sync-enter-key.test.js --coverage=false`; `npx eslint assets/js/system-event-delegator.js assets/js/system-app-core.js assets/js/tipz-module.js`.

### Item 5: label print placeholders and quantity (Agent C)
- **Current:** preview `parseVal` at `label-designer.js:390-395`; print `parseVal` at `:661-666`; loop `for (let q = 0; q < item.qty; q++)` at `:654`; the spool quantity comes from `barcodz-module.js:196-263` (`qty++`, `parseInt` on typed input, no upper bound). `label-designer.js` has no status line of its own; the Hub status bar function `window.setMasterStatus` exists.
- **Test first** (`tests/print-document-escape.test.js`, which loads the real module and keeps a byte-exact golden master): (a) a name containing `$&`, `$'` and a back-tick-dollar pair prints literally in the print document; (b) the same for SKU and barcode (`getItemSKUValue` stub), and in the designer preview (`window.click_ldAddBarcode()` re-renders into a `#ldCanvas` fixture); (c) quantity `"3"` prints 3 pages, `-1`, `"abc"`, `""` and `null` print 0, `2.7` prints 2, a huge value prints 500 and calls `setMasterStatus` with the capped notice; (d) the golden master stays byte-identical.
- **Then implement:** replacer functions (`() => value`) in both places; a small private coercion helper next to the existing `ldPrint*` helpers (whole number, 0 to 500) used by the loop and the total; when any item was capped, a guarded `setMasterStatus` call and one static sentence in the print-verification pop-up (no database text in it); the existing escape helper still runs after replacement.
- **Verify:** `npx jest tests/print-document-escape.test.js --coverage=false`; `npx eslint assets/js/label-designer.js`.

### FU-1: PACKERZ QA sign-off for work orders (Agent E)
- **Current:** `packerz-module.js` reads `qa_cleared_at` from a table that no longer exists at `:625-631` (the read error is swallowed, so the viewer just never shows "already cleared"), and `signoffPackerzQA` writes `qa_cleared_at` + `qa_user` to it at `:1148-1162` (the error is not swallowed: the alert "Critical Database Warning: Your QA Signoff was not committed!" appears and the sign-off stops). `qa_user` also reads `window.currentActiveUser`, which is never set anywhere.
- **Live finding (read-only, 2026-12-25):** `work_orders` has columns `wo_id`, `qty`, `status`, `created_at`, `wip_state` (jsonb), `routing` (jsonb), `started_at`, `completed_at`, `label`, `product_item_uuid`. There is **no QA column** and **no QA key** inside any existing `wip_state`. The Master Reference documents `wip_state` as the place for per-order state (`materials_pulled` lives there). The smallest change with no database work: store the sign-off inside `wip_state` as `qa_cleared_at` (ISO time) and `qa_user` (email).
- **Reachability finding:** every place that opens the SOP viewer today passes the type `'packerz'` (`packerz-module.js:939` and `:2323`); the other two callers only re-open whatever type is already open (`production-module.js:548`, `system-event-delegator.js:939`). So no button reaches the Batchez / Layerz sign-off branch right now. The fix makes the dormant branch correct; the proof is automated plus a console-free code check, not a click path (Owner question 1).
- **Test first** (`tests/packerz-wo-qa-signoff.test.js`, new; jsdom; load the real `packerz-module.js` with `window.eval(...)` as `tests/pairing-hub-wiring.test.js` does, with a mocked Supabase client that records every table name used): (a) with the viewer type `batches` and a work order in the mock, sign-off reads `work_orders.wip_state`, writes `work_orders` with `wip_state` = the old keys **plus** `qa_cleared_at` and `qa_user`, selects the row back, and never uses any other table for the QA mark; (b) existing `wip_state` keys survive unchanged; (c) zero rows updated, or a read / update error, shows the "not committed" alert and returns without touching the row colours; (d) the in-memory `workOrdersDB` entry and `currentWO.wip_state` carry the keys afterwards; (e) the viewer load reads the mark from `wip_state.qa_cleared_at` for non-packerz types (inputs disabled when cleared); (f) the `packerz` type still reads and writes `sales_ledger` exactly as before (pin the old query shape); (g) a source pin: no string for the old table name remains in `packerz-module.js`.
- **Then implement:** read: `select('wip_state')` on `work_orders` by `wo_id`, mark cleared when the JSON carries `qa_cleared_at`. Write: read the fresh `wip_state` from the database, merge the two keys, update the whole column for that `wo_id` with `.select('wo_id')` so zero affected rows counts as a failure, then patch the in-memory copies. Operator email from `window.currentUser.email` (same source as the telemetry at `:1125`), falling back to `'System'`.
- **Verify:** `npx jest tests/packerz-wo-qa-signoff.test.js tests/pairing-hub-wiring.test.js tests/unified-parity.test.js tests/url-scheme-guard.test.js --coverage=false`; `npx eslint assets/js/packerz-module.js`.

## Files Touched
Disjoint file sets per agent in Batch 1 (agents run in parallel after Step 0). Cross-agent dependency is only through the fixed contract in item 3.

| Agent | Files | Items |
|---|---|---|
| **A** (export + upload button) | `assets/js/system-tools-module.js`, `index.html`, `tests/backup-schema.test.js` | 1, 2, 3 (button) |
| **B** (upload handler) | `assets/js/production-module.js`, `tests/sop-upload-product-id.test.js` (new) | 3 |
| **C** (label print) | `assets/js/label-designer.js`, `tests/print-document-escape.test.js` | 5 |
| **D** (two handlers) | `assets/js/system-event-delegator.js`, `assets/js/system-app-core.js`, `assets/js/tipz-module.js`, `tests/csp-policy.test.js`, `tests/alias-tipz-delegator.test.js` (new) | 4 |
| **E** (QA sign-off) | `assets/js/packerz-module.js`, `tests/packerz-wo-qa-signoff.test.js` (new) | FU-1 |
| Separate `chore(ledger)` commit | `tools/SK8Lytz_App_Master_Reference.md` | Mermaid node, token paragraph, `work_orders` description |
| not committed | `scratch/xss-before.txt`, `scratch/xss-after.txt` | evidence |

- `assets/js/neogleamz-engine.js` is **not** touched (see Security).
- Untouched on purpose: `supabase/*`, `package.json`, `tools/local-engine.js`, `tools/remote-scanner.html`, `tools/remote-capture.html`, `assets/js/inventory-module.js` (all Batch 2), `scripts/*`, `.agents/*`, the baseline and earlier plans.
- Files shared with Batch 2: `packerz-module.js`, `system-tools-module.js`, `system-event-delegator.js`, `index.html` (see the Batch 2 preview). That is why Batch 2 starts only after Batch 1 is committed.

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **No database changes, deploys or data writes.** No migration, no `NOTIFY pgrst`, no edge-function deploy, no `supabase db push`, no SQL Editor use.
- **FU-1 needed a database look, not a database change.** The sign-off now uses the existing `wip_state` JSON column on `work_orders` (a new key inside it, written only when a sign-off is done); no column is added. (The smallest additive alternative, a real `qa_cleared_at` column, is not needed and not proposed.)
- **Normal static deploy at `/ship-it`:** the changed Hub files go live with the push to `main` (GitHub Pages).
- **Test-time writes (owner-run only, all restorable):** one alias barcode, one tip edit and one test file upload (see the Test Plan). Claude's own browser checks are read-only.

## UI Topology
- **Mermaid edit (separate `chore(ledger)` commit, `tools/SK8Lytz_App_Master_Reference.md`):** add one child under the existing export node (line ~189), for example `BrainzExport --> BrainzExportMsg[Export reason line<br>DOM: exportBackupMsg]`.
- The disabled Upload state, the three handler tokens, the label print notice and the QA sign-off change add, remove or move **no** button, modal or other element. No other Mermaid change.

## Database Changes
None. No table, column, view, row rule, routine, right or setting is created, changed or removed; no rollback SQL file; no `## Database Schemas` structure change. The ledger commit adds one documentation sentence to the existing `work_orders` description (`wip_state` also holds `qa_cleared_at` and `qa_user` for the Batchez / Layerz QA sign-off). Only read-only database queries were run while planning.

## Test Plan
**Automated**
- `npx jest tests/backup-schema.test.js tests/sop-upload-product-id.test.js tests/print-document-escape.test.js tests/alias-tipz-delegator.test.js tests/packerz-wo-qa-signoff.test.js tests/csp-policy.test.js tests/force-sync-enter-key.test.js --coverage=false` (new files red first, then green).
- `npm test` and `npx eslint .` clean (compare counts with Step 0).
- `node scripts/xss-audit.js > scratch/xss-after.txt` compared with `scratch/xss-before.txt` (no new hit); manual read of every changed template line (blind spots: `${}` inside attributes, bare-variable assignments).

**Browser, Claude, read-only ([READ-ONLY]; Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials)**
1. [READ-ONLY] NEXUZ -> BRAINZ -> Backup & Restore: click **⬇️ EXPORT BACKUP (XLSX)**. The file downloads; "Backup downloaded." appears under the button, then clears. (The export only reads data.)
2. [READ-ONLY] MAKERZ -> the SOP editor (Batchez, then Layerz mode) and FULFILLZ -> PACKERZ -> **📝 PACKERZ SOP EDITOR**: with no item chosen the **☁️ Upload** button is disabled and shows the hint; after choosing an item it is enabled and its `data-prodid` is the item name (inspect the element; do not upload).
3. [READ-ONLY] Page console: no CSP or script error on load; the live sanitizer keeps `data-keydown`, `data-blur`, `data-focus`, `data-id` on a sample string (`window.safeHTML('<div data-blur="x" data-id="1" onblur="y()"></div>')` keeps the first two and drops the third).
4. [READ-ONLY] NEXUZ -> SALEZ -> **🔗 SKU Alias Manager**: expand a card; the barcode input has no `onkeypress` attribute (inspect) and carries `data-keydown`.
5. [READ-ONLY] Header **💡 TIPZ**: the editor `div` has `data-blur` and `data-focus` and no `onblur`; focusing it shows the blue outline, clicking away clears it (no edit made).
6. [READ-ONLY] Read-only database checks: `work_orders` columns unchanged and no QA key in any `wip_state` before the batch; after the owner steps, the same query shows only the keys the owner wrote.

**Owner steps ([WRITES DB] = writes one test row or file; all restorable)**
1. [WRITES DB] NEXUZ -> SALEZ -> **🔗 SKU Alias Manager**: expand a card, type a new barcode in the **BC:** box, press **Enter**: the box locks, "Barcode Saved!" shows, the row refreshes without a page reload. Repeat on a SKU that contains a double quote (**SAVE** click must also work there). Restore the old barcode afterwards.
2. [WRITES DB] Header **💡 TIPZ**: edit the wording of one tip, click anywhere else, close and reopen TIPZ: the edit is kept. Edit it back.
3. [WRITES DB] FULFILLZ -> PACKERZ -> **📝 PACKERZ SOP EDITOR**: choose an item, click **☁️ Upload**, pick one small test file: the URL appears in the checklist box; the object path is `sops/packerz/<item>/...` (Claude confirms with a read-only query of the bucket's object names, never `unknown`). The test file can be removed in Batch 2 once the library button exists, or left (harmless).
4. FULFILLZ -> **LABELZ** (or BARCODZ) -> add an item to the print spool, open **✏️ TEMPLATES**, then **PRINT BATCH**: the labels preview and print as before; set the spool quantity of one item to 600: the status bar says the quantity was capped at 500 (cancel the print dialog; nothing prints). The `$&` text proof is automated (a real product name cannot be given that text safely).
5. FU-1: there is no on-screen path to the Batchez / Layerz QA sign-off today, so there is nothing for the owner to click; the automated test is the proof.

**Regression checks (nearby features)**
- NEXUZ -> BRAINZ: the SQL backup list and **FULL SQL BACKUP** still behave as after Security Must-Fix; IMPORT BACKUP FILE and the other panes load.
- PACKERZ: the QA sign-off for a normal customer order (`sales_ledger`) still marks the row "QA PASSED"; the SOP media picker still opens and uploads; the phone-camera pairing still works.
- Alias Manager **LINK** / **UNMAP** and card expand still work; TIPZ priority, status toggle and delete still work.
- Label print for a normal batch is byte-identical (golden master) and the standard template still prints.

## Review Focus (riskiest first)
1. **Export guard stays strict:** only two names are added to the skip list; an unknown table must still stop the export and write no file; the reason line shows names as text.
2. **FU-1 write safety:** the sign-off merges into `wip_state` (never replaces it), counts zero updated rows as a failure, and patches the in-memory copies, because production saves write the whole `wip_state` from memory and would erase a missing key. A work order that another signed-in session changed live may still be stale in `currentWO` (see Out-of-scope findings).
3. **Enter-to-save and click-away-save write exactly once** with the right SKU / id (SKU with a double quote or apostrophe), the button lock holds on a fast double Enter, an unchanged tip writes nothing, and the tokens survive the real sanitizer on the live CDN DOMPurify (not only the test copy).
4. **Upload never files under `unknown`**, the folder name is cleaned before the path is built, and the per-row (batches / layerz / packerz) uploads still work; existing folder `Haloz` keeps its name.
5. **Label print unchanged** for normal data (golden master), preview and print agree, the cap of 500 does not block real batch sizes.

## Owner Questions (defaults in bold)
**Owner answer 2026-12-25: all defaults accepted (questions 1 to 4), proceed.**

**Added during the batch (owner yes 2026-12-25, option A):** the browser walkthrough showed the export then failing with "Text length must not exceed 32767 characters" (a few rich-text tips exceed the spreadsheet cell limit). The export splits any over-long text cell across extra columns (`<col>__part2`, `__part3`, ...) and the restore joins them back before writing. Code only; no database change.

1. **FU-1: nothing on screen opens the Batchez / Layerz QA sign-off today.** Fix the dormant code anyway (store the sign-off inside the work order's existing status data; no database change), remove the dormant branch instead, or add a button that opens it (a new feature, not planned)? **Default: fix the dormant code, no button.**
2. **Upload folder names:** clean the item name the same way file names are already cleaned (letters, numbers, dot, dash; everything else becomes `_`), so "Trail Lytz" files go to `Trail_Lytz`. Existing folders with plain names (like `Haloz`) are unchanged; a folder with a space in its name from earlier per-row uploads would not be reused. **Default: yes, clean the names.**
3. **Alias row SKU attribute fix:** also repair the LINK, UNMAP and card-header buttons (same line, same cause: SKUs with a double quote or apostrophe), not only SAVE / Enter? **Default: yes, all five places on that row/card.**
4. **Print quantity cap:** 500 labels per item per print (change it here if a real batch is larger). **Default: 500.**

## Out-of-scope findings
This section is the plan's single leftovers list. Format: `<item> [Files: ...] -> <tag>`. Below-threshold notes are counted only.
- A work order selected on screen may keep pointing at an older copy after a live update from another signed-in session (the live-update handler replaces the list entry, not the selected order), so a later whole-state save could drop newer fields, including the FU-1 sign-off; real but needs two sessions at once [Files: assets/js/production-module.js, assets/js/system-realtime-sync.js] -> 📌 Tracked in fix/hub-bug-fixes
- Seven minor items below threshold (the archive snapshot taken at a work-order sign-off looks in the packing SOP table instead of the production one, unreachable until a button opens that sign-off; a stale name left in the export skip list; three file-local copies of a small attribute-escape helper; the designer preview writes item text without escaping; existing `sops/batches/unknown/` files stay where they are, moving them is a one-off owner action). -> 🚫 No task: below threshold

### Dispositions after Batch 1 (owner "proceed", all defaults, 2026-12-25)
- Export refused to run (two tables on neither list) -> ✅ Fixed (this batch's code commit)
- Export reason line under the button -> ✅ Fixed (this batch's code commit)
- Export then failed on text cells longer than a spreadsheet allows (found in the browser walkthrough; owner chose split and rejoin) -> ✅ Fixed (this batch's code commit)
- SOP uploads filed under a placeholder folder (all three editors) -> ✅ Fixed (this batch's code commit)
- Alias Enter-to-save and TIPZ click-away save never fired; SKU attribute encoding on the alias row, card and the orphan MAP button -> ✅ Fixed (this batch's code commit)
- Label print token expansion and quantity handling -> ✅ Fixed (this batch's code commit)
- FU-1 work-order QA sign-off wrote to a missing table -> ✅ Fixed (this batch's code commit; no on-screen opener, covered by automated tests)
- The disabled Upload button shows its hint as a tooltip only -> 🚫 No task: by design
- Spool totals and the non-template print path are not capped at 500 -> 🚫 No task: below threshold
- Master Reference Mermaid node and notes -> ✅ Fixed (this batch's ledger commit)
- Ship-review minors (a text-typed status value on older work orders, the label designer script kept a fixed cache stamp, a split-loop guard for tiny limits) -> ✅ Fixed (ship-it review commit)

## Batch 1 evidence
- Tests: 46 suites, 2027 tests passing (baseline 42 / 1874); ESLint 0; XSS scanner unchanged (0 new); inline handler lines in assets/js 3 -> 1.
- Browser (owner logged in, local): NEXUZ -> BRAINZ -> EXPORT BACKUP (XLSX) downloaded the file and showed "Backup downloaded." (the first run showed the new reason line with the cell-length error, which led to the split and rejoin fix); PACKERZ SOP EDITOR Upload disabled with "Select an item first" before an item is chosen and enabled with data-prodid after; the live sanitizer keeps the new data-keydown / data-blur / data-focus / data-id / data-sku attributes and strips inline handlers. The downloaded test backup was deleted.

## Batch 2 preview (not planned in detail here; it gets its own `fix-hub-bug-fixes-pass2.md`)
Batch 2 starts after Batch 1 is committed and `main` is merged in, because three of its files are also touched here. Items: baseline item 6, FU-2 and FU-3. Current touch points, re-located after Security Must-Fix:
- **Item 6 (phone planning sliders and Close Portal).** `tools/remote-scanner.html:1629-1630` still sends the planning update on `window.syncChannel`, which is never set (the page's own channel is the local `let syncChannel`, `:852`, guarded elsewhere by `isDesktopActive`); the Close Portal button is `:836` and its handler `case 'rt_closePortal': window.close()` is `:1762`. The PC listener is `inventory-module.js:1612-1630` (already behind the pairing guard `ccIsFromPairedPhone`; it still assigns slider values unconverted, so it needs `Number()` and min / max clamping). The fix uses the page-local channel and adds a visible "you can close this tab now" fallback.
- **FU-2 (valuation preview shows no cost).** The PC already sends `cost` in `PC_STOCK_UPDATE` (`inventory-module.js:2192`); the phone never reads it (`PC_STOCK_UPDATE` handler `remote-scanner.html:1138-1185`), and `getActiveItemCost` (`:1526`) looks in a `window.catalogCache` that is never filled. Smallest fix: keep the preview and read the sent `cost` for every item (probably no `inventory-module.js` change).
- **FU-3 (SOP Media Library has no opener).** The picker modal exists (`index.html:4610`, `sopMediaPickerModal`; functions `openSOPMediaPicker` `packerz-module.js:1558`, folder / upload / move / delete at `:1574-1963`) but only the inline-editor token `openSOPMediaInline` (`packerz-module.js:2326`) reaches it, and nothing renders a button with that token. The plan will add one visible button to the SOP editor toolbar (`system-tools-module.js` near `:2754`), a delegator token (`system-event-delegator.js`) and a library mode in `packerz-module.js` (no textarea to insert into); a new Mermaid node is required (`sopMediaPickerModal` is already named in the modal list, the opener button is new).
- **Proposed Batch 2 agents (disjoint):** F = `tools/remote-scanner.html`, `assets/js/inventory-module.js`, `tests/remote-scanner-bridge.test.js` (new); G = `assets/js/packerz-module.js`, `assets/js/system-tools-module.js`, `assets/js/system-event-delegator.js`, `index.html` (only if the modal needs a Close / header tweak), a new test. The Master Reference gets the Mermaid node in its own `chore(ledger)` commit.
- **Why this split:** Batch 1 touches `packerz-module.js`, `system-tools-module.js`, `system-event-delegator.js` and `index.html`; Batch 2's FU-3 touches the same four, so they cannot be in one parallel batch with Batch 1. The phone-page work (item 6, FU-2) shares no file with Batch 1, but keeping all three in Batch 2 keeps the phone / pairing re-test in one pass. If you prefer a faster path, item 6 + FU-2 (phone files only) could join Batch 1 as Agent F with no file overlap; the default keeps them together in Batch 2 as you proposed.

## Implementation Steps (order)
Implementers never commit; the batch gets one commit after validation; the Master Reference goes in its own `chore(ledger)` commit.
1. Step 0 (above), by the dispatcher.
2. Agents A to E in parallel, each: write the red test(s), implement, run the agent's verify command, report. Agent B's and A's button cases meet at `tests/sop-upload-product-id.test.js`.
3. Validation swarm (dispatcher): XSS validator on the five changed JS files and `index.html`; `npm test` and `npx eslint .`; `node scripts/xss-audit.js > scratch/xss-after.txt`; test-guide generator; Claude's read-only browser steps above.
4. One code commit; then the `chore(ledger)` commit for the Master Reference (Mermaid node, the Enter / blur / focus token sentence next to the existing Enter-key paragraph, the `work_orders` description).
