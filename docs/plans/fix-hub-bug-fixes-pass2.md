# Plan: Hub Bug Fixes, Batch 2 of 2 (`fix/hub-bug-fixes`, pass 2)

Written 2026-12-25 by the implementation planner. It builds on the baseline [fix-hub-bug-fixes.md](fix-hub-bug-fixes.md) (item 6) and on [Batch 1's plan](fix-hub-bug-fixes-pass1.md) (its "Batch 2 preview" and its leftovers list). Both are read-only and were not edited. While planning, only files were read; no database query was needed and no `.env` file was read.

## Goal
Finish the Hub bug-fix task with four owner-approved items, plus the security-scout items that this batch makes reachable.

| # | Plain-English problem | Fix in one line |
|---|---|---|
| E | Cycle counts (STOCKPILEZ -> Cycle Counts): moving the planning sliders on the phone never moves the PC sliders (the phone sends on a channel name that is never set). The phone's **Close Portal** button may do nothing on a tab opened from a QR code, and is under 48px tall. | Send numbers on the page's own channel, only while the PC is linked; the PC converts to a number and keeps it inside each slider's range; Close Portal is at least 48px and falls back to a plain "You can close this tab now" panel. |
| F (was FU-2) | The phone's valuation preview (delta x cost) shows no cost because it reads a list that never exists on the phone. | Keep the cost the PC already sends with every item (raw items and recipes), tied to the item it belongs to. |
| G (was FU-3) | The SOP Media Library (upload, new folder, move, delete) has no button anywhere, so nobody can reach it except through one inline path. | One visible **Library** button in the SOP editor toolbar, a delegator token, and a "library mode" (browse and manage; nothing is inserted into a checklist). The picker's own close button says **Close** (red, 48px). The picker's dark-background click-to-close is repaired. |
| H (carried-in follow-up) | A work order selected on screen keeps an older copy after a live update from another signed-in session, so a later whole-state save could drop newer fields. | When a live update replaces a work order in the list, point the selected-order variable at the new copy. |
| S (security scout, same files) | Because the library becomes reachable, its templates and a few neighbours must follow the DOM-security rules. | Build the library cards and breadcrumb with DOM calls and `textContent`; guard the worker-photo URL; harden drag-and-drop paths; make folder delete really recursive; fix small unsafe spots in the SOP editor files and the cycle-count history list. See "Security". |

No new database object, no deploy, no data write. All objects are website objects (see "Scope").

## Type
`[Type: bug, ui]`, with a security component (scout items). **bug kit:** root cause first, red test first where cheap, no unrelated edits, Boy Scout rule off (the scout items are the exception: they sit in code this batch makes reachable, and the owner-approved list names them). **ui kit:** 4-state UX, 48px tap zones, **Close** wording (red `btn-red`, never X), Flexbox, button progress labels, UI mutex, owner testing guide naming the exact Hub tab and button. **security kit (item S):** run `node scripts/xss-audit.js` before and after; every changed template line read by hand. No `assets/js/*-engine.js` file is touched, so test-first is not mandatory; the tests are still written first because they prove each bug.

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only.** The `sop-media` storage bucket (library: list, upload, move, copy, remove) is a website object; its admin-only rule from Security Must-Fix is unchanged and not edited. The cycle-count link touches no table. `work_orders` is touched only through the existing in-memory list (no new query).
- **SK8Lytz phone app:** untouched. "The phone" in this plan is the Hub's own scanner page (`tools/remote-scanner.html`), not the SK8Lytz phone app. No SK8Lytz phone-app table, row rule, routine, right, edge function, scheduled job or limit is read or changed, and no task is logged for any.
- **Shared sign-up path:** not touched. **Edge functions:** none.

## What moved since Batch 1 (re-located at current lines, 2026-12-25)
| Item | Batch 1 plan line | Current line |
|---|---|---|
| Phone planning send on the never-set `window.syncChannel` | `remote-scanner.html:1629-1630` | `:1629-1638` (`window.updateMobileRopPreview`, `:1622-1639`) |
| Phone page's own channel / guard flag | `:852` | `let syncChannel` `:852` (wrapped by `attachDeviceNonce`, `:942-951`, applied `:991`); `let isDesktopActive` `:858`; sends guarded by `syncChannel && isDesktopActive` (for example `:1375`, `:1644`) |
| Close Portal button / handler | `:836` / `:1762` | `:836` (about 40px tall) / `:1762`; overlay `#scannerSuccessOverlay` `:832-837`, shown by the PC save, the PC discard and the phone's own close (`:1043`, `:1053`, `:1659`) |
| PC listener for the planning update | `inventory-module.js:1612-1630` | `:1612-1630`, behind `ccIsFromPairedPhone` (`:1375-1379`) |
| Phone `PC_STOCK_UPDATE` handler / cost reader / item select change | `:1138-1185` / `:1526` | `:1138-1185` / `getActiveItemCost` `:1526-1538` / `#ccMobileItemSelect` change handler `:1462-1478` |
| PC cost in the stock message | `inventory-module.js:2192` | `cost: avgCost || 0` at `:2192`, in the one payload built **before** the recipe / raw branch; `avgCost` set in both branches (`:2092`, `:2098`) |
| Picker open / close / grid / upload / insert | `packerz-module.js:1558`, `:1574-1963` | `openSOPMediaPicker` `:1603`, `closeSOPMediaPicker` `:1612`, `refreshSOPMediaGrid` `:1619-1713`, `uploadSOPMedia` `:1715-1750` (calls `insertSOPToken` at `:1743`), `insertSOPToken` `:1753-1866` (silent return with no target `:1845-1846`), breadcrumb `:1889-1909`, drag / drop `:1912-1959`, `deleteSOPMedia` `:1962-1991`, `createSOPMediaFolder` `:1993-2009` |
| Picker modal markup | `index.html:4610` | `:4611-4639` (Close button `:4625`, class `modal-close-btn`, shared CSS `:1129-1151` sets `height:32px !important`) |
| Delegator picker cases | n/a | backdrop close `click_if_event_target_this_closeSOPM` `system-event-delegator.js:1029-1031`, Close `:1035`; folder / delete / insert `:1377-1385`; upload `change_uploadSOPMedia_this_files_0` `:1912`; guide token `click_openSOPTokenGuide` `:943-944` |
| SOP editor toolbar | `system-tools-module.js:2754` | button bar `:2865-2871` (edit layout in `buildUnifiedSopLayoutHTML` `:2753`, shared by Batchez, Layerz and Packerz editors); bar CSS `index.html:506-526` (`flex-wrap: nowrap !important`) |
| Live-update handler for work orders | n/a | `system-realtime-sync.js:507-535` (UPDATE replaces the list entry at `:519-520`); selected order is the global `currentWO` (`system-app-core.js:41`) |
| Inline-handler pin | `tests/csp-policy.test.js:534` | value 1; the one known line is the cycle-count history list in `inventory-module.js:2803` |

## Global Constraints
- **Vanilla JS only**, `const` / `let`, no `var` in new code; no new package or CDN library (dependency gate not triggered); Web Bluetooth not touched.
- **Flexbox only** (`%`, `vh`/`vw`, `calc`, `clamp`); no `position:absolute` structural hacks, no negative margins (the existing picker overlay keeps its current styling). **48px minimum tap zones** on every new or changed control: the Library button, the picker's Close button and its header action buttons (Owner question 2), the phone's Close Portal button and its fallback panel.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns, never the ternary fallback, no inline `on...=` handlers. Database / storage strings (folder names, file names, breadcrumb parts, paths, error messages, the worker-photo label and URL, history text) are set with `textContent`, `dataset` or `setAttribute` on DOM nodes built with `createElement`, or escaped before they enter a template, never placed raw in `innerHTML`. Static markup that stays HTML goes through the direct call `window.safeHTML(x)`. New attributes are static tokens. Run `node scripts/xss-audit.js > scratch/xss-before.txt` first and `scratch/xss-after.txt` after; the count must not rise, and the changed lines must be read by hand (blind spots: `${}` inside attributes, `if (window.safeHTML) ... else` fallbacks, bare-variable assignments).
- **4-state UX, UI mutex, zero-refresh:** see the three sections below.
- **Close buttons:** the word **Close**, red `btn-red`, never "X" / "✕" / "&times;". The Close Portal fallback is plain text, no glyph.
- **RLS implications: none changed.** The library uses the signed-in admin session against the `sop-media` bucket exactly as today (admin-only since Security Must-Fix); a non-admin sees the picker's existing error text (4-state Error). The cycle-count link touches no table.
- **Database (HYBRID):** no migration, no `NOTIFY pgrst`, no deploy.
- **Wording:** items this batch fixes are described concretely in tests and steps. Anything left open is described only by category and fix (see Out-of-scope findings).

## Security (XSS, RLS, link checks)
Items this batch fixes (all in files this batch already edits; the library becomes reachable only through this batch):
1. **Library cards and breadcrumb** (G1) built with DOM calls: folder and file names, titles, paths (`dataset.path`, so `&` and quotes survive), file size, empty / error text. Image `src` goes through `window.parseSafeMediaUrl` (https-only guard already in the file's richText branch); a refused URL shows the document icon instead.
2. **Worker-photo branch of `insertSOPToken`** (G1): built with DOM calls from the guarded URL; refuse and call `window.refuseUnsafeUrl()` when the guard returns `null`, as the richText branch does.
3. **Drag-and-drop move** (G1): accept only the custom internal type set by the picker's own drag start; reject an empty path, a leading slash, any `..` or empty segment; a plain-text drop from outside is ignored.
4. **Folder delete really recursive** (G1; a real bug: the confirm promises all nested contents, but only one level is listed). A small helper walks folders (depth cap 10), collects every file path plus the placeholder, and removes them in batches of 100.
5. **SOP editor textarea body** (G2, `system-tools-module.js` ~`:2884`): stored checklist text is escaped (`& < >`) before it enters the `<textarea>` markup, so a line containing a closing textarea tag cannot break out.
6. **Paper-profile table fallback** (G2, `system-tools-module.js:2248-2257`): the `if (window.safeHTML) ... else tbody.innerHTML = h` fallback becomes the unconditional direct `window.safeHTML(...)` call.
7. **Required shipping box SKU** (G2, `:2790`): escaped with the function's existing attribute-escape helper.
8. **Attachment row URL** (G2, `production-module.js:76`): the current replace for the double quote does nothing; use the file's existing attribute-escape expression so the value cannot cut the attribute short.
9. **Cycle-count history list** (F, `inventory-module.js` ~`:2796-2845`): item name, reason code, operator and notes are escaped before they enter the template; the two dead inline hover handlers (`:2803`, stripped by the sanitizer anyway) are removed and replaced by a CSS hover rule (G2 adds it in `index.html`, so no file is shared); the inline-handler pin in `tests/csp-policy.test.js` goes from 1 to 0 (Owner question 5).
10. **Phone page** (F): `payload.cost` is read with `Number(...)` and falls back to 0 when not finite; every PC-to-phone handler checks the envelope first (the preview-mode handler already null-checks its payload). Owner question 1 decides the small device-code check on the phone side.

The batch must not weaken anything: no sanitizer setting is relaxed (`neogleamz-engine.js` is not edited), the library keeps the signed-in client, and `ccIsFromPairedPhone` stays first in every PC-side handler.

## 4-state UX
- **Phone planning sliders:** Loading n/a (local). Error: a failed send is swallowed as today; the phone keeps showing its own slider text. Empty: no PC linked (`isDesktopActive` false) -> nothing is sent. Success: PC sliders and the PC ROP preview move; values outside the range are clamped, non-numbers ignored.
- **Close Portal:** Success: the tab closes. Fallback (page still open about 600 ms later): the overlay shows a static text panel "You can close this tab now" and the button hides. The text suits all three ways the overlay appears (count saved, session closed from the PC, session closed from the phone).
- **Valuation preview:** Empty: no cost for the selected item yet -> `$0.00` (never `NaN`); Success: the cost arrives with the stock update and the preview refreshes at once; after the phone picks a different item the old cost is dropped until the PC answers.
- **Media library (`#sopMediaGrid`):** Loading "Loading..." (existing); Error "Could not load media library: <message>" (text node, with the bucket hint); Empty "No files yet. Upload your first image above." / "This folder is empty."; Success: folder and file cards. Upload, folder and delete actions use the status line (`#sopMediaUploadStatus`): `⬆ Uploading ...` -> `✅ Uploaded`, `📁 Creating folder ...` -> `✅ Folder created`, `🗑️ Deleting...` -> `✅ Deleted successfully.` (the Saving... / Saved! equivalents for this modal).
- **Library button:** never disabled; it needs no item chosen (unlike Upload).

## UI mutex
- The library's upload, new-folder, move and delete actions are not wired to `executeWithButtonAction` (their labels, a file chooser and `prompt` / `confirm` dialogs do not fit Save -> Saving... -> Saved!; a cancelled prompt would show a false "Saved"). They share one **busy lock** in `packerz-module.js`: taken after the prompt / confirm / file is chosen, released in a `finally`; a second action while busy shows "Another media action is still running" in the status line and does nothing; the New Folder button and file input are disabled while busy.
- The Library opener only opens a modal (no mutation).
- Slider sends are coalesced (step E) so a drag cannot flood the channel.

## Zero-refresh
- After upload, new folder, move or delete the grid re-renders through `refreshSOPMediaGrid()` (existing calls kept).
- After a phone slider update the PC re-runs `window.updateStockzAuditROPSimulator()` (existing call kept) and updates the two preview labels.
- After a cost arrives, the phone re-runs `syncMobileDeltaValuation()` and `syncMobileReconciliationValuation()`.
- After a live work-order update the existing queued renders (`renderWOList`, `renderActiveWO`) already run; the fix only repoints `currentWO`.

## Approach per item
Step 0 (dispatcher): `git branch --show-current` is `fix/hub-bug-fixes`; `git fetch origin main` and `git merge origin/main` if behind (Batch 1 is already on `main`); `npm test` (Batch 1 ended at 46 suites / 2027 tests); `npx eslint .`; `node scripts/xss-audit.js > scratch/xss-before.txt`.

### E. Phone planning sliders and Close Portal (agent F)
Current pairing design (re-read after Security Must-Fix): the phone joins `neogleamz-cc-sync-<pairing id>`; every message it sends carries its per-tab device code (nonce), added by `attachDeviceNonce` to the script-scope `syncChannel`; the PC accepts a phone message only when `ccIsFromPairedPhone` passes; the phone sends only while `isDesktopActive` is true (set by the PC's `PAIRING_ACK`). The fix uses exactly that channel and guard, copying the pattern at `:1375-1381`. (`window.syncChannel` would have bypassed the nonce wrapper even if it had been set.)

- **Test first** (`tests/remote-scanner-bridge.test.js`, new; jsdom; copy and adapt the `loadScannerPage` approach from `tests/pairing-cyclecount-wiring.test.js:423-500` into this file, so the old test is not edited and no shared helper is created; for the PC side load the real `pairing-engine.js`, `neogleamz-engine.js` and `inventory-module.js` as that file does):
  1. [READ-ONLY] Red first: load the page, send `PAIRING_ACK` for the page's nonce, set `#mobileMinSlider` to 40 and `#mobileLeadSlider` to 7 and dispatch `input`; advance fake timers 200 ms; the page channel's raw send is called once with event `MOBILE_PLANNING_UPDATE` and `{ minTarget: 40, leadTime: 7, deviceNonce }` where both values are **numbers**. Today nothing is sent.
  2. Before the ACK (`isDesktopActive` false) a slider move sends nothing; after `PAIRING_REFUSED` nothing is sent.
  3. Ten fast `input` events produce one send carrying the last value (coalesced, 150 ms trailing).
  4. Source pin: the string `window.syncChannel` no longer appears in `tools/remote-scanner.html`.
  5. PC listener (real module; slider `min` / `max` copied into the test DOM, 0-250 and 1-60): `'300'` -> 250, `'-5'` -> 0, `'40'` -> 40, number `40` -> 40, lead `'0'` -> 1, `'99'` -> 60, `'12'` -> 12; `'abc'`, `''`, `null`, `{}`, `undefined` leave the slider as it was (setting a range input to an empty string would snap it to the middle, so the code must skip, not assign); preview labels read the clamped value; `updateStockzAuditROPSimulator` is called once per message; a message from an unpaired nonce is still ignored.
  6. Close Portal: clicking the `rt_closePortal` button calls `window.close` once; the fallback panel is hidden at 0 ms and visible at 700 ms with the exact text "You can close this tab now", the Close Portal button hidden then; the button's CSS rule has `min-height: 48px` and the panel too; no `✕` / `×` in the new markup.
- **Then implement** (`tools/remote-scanner.html`):
  - `window.updateMobileRopPreview` (`:1622-1639`): keep the instant local preview text; replace the `window.syncChannel` block with a coalescing helper that, after 150 ms, sends `MOBILE_PLANNING_UPDATE` with `Number(slider.value)` values on the script-scope `syncChannel`, only when `syncChannel && isDesktopActive`.
  - Close Portal: add `min-height: 48px` to the button's CSS rule (`:582-587`); `case 'rt_closePortal'` calls a small `closePortal()` that runs `window.close()`, then after 600 ms (only if the page is still running) hides the button and shows a static `#closePortalFallback` block inside `#scannerSuccessOverlay` (text only, `min-height:48px`, centered with Flexbox; no database text).
- **Then implement** (`assets/js/inventory-module.js`, listener `:1612-1630`): a small file-local helper taking a slider and a raw value: accept only a finite number or a non-empty numeric string, convert with `Number()`, clamp to `Number(slider.min)` / `Number(slider.max)` read from the element (skip clamping on a missing bound), write `slider.value`; previews read back `slider.value`. Everything else in the handler stays.
- **Verify:** `npx jest tests/remote-scanner-bridge.test.js tests/pairing-cyclecount-wiring.test.js tests/pairing-hub-wiring.test.js --coverage=false`; `npx eslint assets/js/inventory-module.js`.

### F. Valuation preview shows no cost (agent F, same files)
- **Finding (verified):** the PC already sends a per-unit `cost` for every item. In the stock-update payload (`inventory-module.js:2188-2201`, `cost: avgCost || 0` at `:2192`) it is built before the recipe / raw branch, and `avgCost` is assigned in both branches (recipe: `calculateProductBreakdown(...).total`, raw: catalogue average). **No PC change is needed for the cost.**
- **Root cause on the phone:** `getActiveItemCost()` (`remote-scanner.html:1526-1538`) reads `window.catalogCache` (set only inside the Hub's own scripts, never on the phone page), and for recipes a PC-only global; it returns 0 every time. The `PC_STOCK_UPDATE` handler never reads `payload.cost`.
- **Test first** (same new test file) [READ-ONLY]:
  1. After ACK, emit `PC_STOCK_UPDATE` `{ itemKey: 'RAW-1', netStock: 10, cost: '2.5' }` (with the select set to that item) and type delta 4 in `#ccMobileDeltaInput`: `#calcMobileValuation` reads `+$10.00`. Same with `itemKey: 'RECIPE:::Haloz'`.
  2. Reconciliation: count 7, expected 10: `#calcMobileReconValuation` reads `-$7.50`.
  3. The preview refreshes when the stock update arrives (no typing needed after the delta is already entered).
  4. Stale cost: after the phone changes `#ccMobileItemSelect` to another item, the old cost is not used (`$0.00`) until a stock update for the new item arrives.
  5. Missing, `null` or `'abc'` cost: `$0.00`, never the text `NaN`.
  6. Source pins: `getActiveItemCost` no longer mentions `catalogCache`; the PC payload keeps `cost:` before the recipe branch (pins the "no PC change needed" finding).
- **Then implement:** the handler stores `{ itemKey: payload.itemKey, cost: Number.isFinite(Number(payload.cost)) ? Number(payload.cost) : 0 }`; `getActiveItemCost()` returns that cost only when the stored `itemKey` equals the selected item; the item-select change handler (`:1462-1478`) clears the stored cost; after the stock numbers update, call the two valuation refresh functions. The unused `populateItemsFromCache` (`:1094-1135`) is left in place (below threshold) unless removing it is trivial and no test references it.

### Phone-side sender check (agent F; Owner question 1, default include)
- **Why:** the PC checks the phone's device code on every message; the phone does not check which PC sent its messages.
- **Test first:** the phone ignores each PC-to-phone event (`ITEM_DIRECTORY`, `PC_STOCK_UPDATE`, `PC_HISTORY_UPDATE`, `PC_OUTDATED_MOBILE`, `PC_SAVE_AND_CLOSE`, `PC_DISCARD_AND_BACK`, `PC_PREVIEW_MODE_CHANGED`) before the ACK or with a different device code, accepts it with this device's code, and an envelope with no payload never throws. PC side: `ccSendToPhone` adds `deviceNonce: ccPairing.deviceNonce` to every message and `stopCcPairing` adds it to its close message (`:1741-1745`).
- **Then implement:** one small helper on the phone (`onPcMessage(event, handler)`) used for the seven registrations; one added field in `ccSendToPhone` (`:1382-1385`) and in the close payload. Update `tests/pairing-cyclecount-wiring.test.js` expectations only where an exact payload is asserted. This is a small consistency check.

### Cycle-count history list (agent F; Owner question 5, default include)
- **Test first** (new file `tests/remote-scanner-bridge.test.js` or the history cases of `tests/pairing-cyclecount-wiring.test.js`, whichever already loads the module): a history row whose item name, reason code, operator and notes contain markup and quotes renders as text (no new element, attribute values read back exactly); the source no longer contains `onmouseover` / `onmouseout`; `tests/csp-policy.test.js` pin lowered to 0 (red until the handlers are gone).
- **Then implement:** a file-local escape helper applied to those four fields in the template at `:2796-2845`; remove the two inline hover handlers; `MAX_JS_INLINE_HANDLER_LINES` 1 -> 0 and its title wording. G2 supplies the replacement CSS rule (`.stockz-audit-details:hover` border and background, with `!important` because the template's inline styles would otherwise win).

### G. SOP Media Library opener (agents G1 and G2)
**Mode (Owner question 4):** the toolbar button opens the library in **library mode** (browse and manage: upload, new folder, move, delete; clicking a file inserts nothing; no Take Photo button). This matches the owner-approved item ("no textarea to insert into"). The existing insert behaviour used by the inline editors is untouched. Alternative on the table: open in insert mode when the editor's checklist box exists.

Contract between the two agents (so they work in parallel): token `click_openSOPMediaLibrary`; global `window.openSOPMediaLibrary()` (G1); modal element ids `sopMediaSubtitle` (the grey sub-heading) and `sopMediaTakePhotoBtn` (the TAKE PHOTO button), added to `index.html` by G2 and used by G1; the module-level flag `sopMediaLibraryMode` lives in `packerz-module.js` only.

**G1: `assets/js/packerz-module.js` (library mode, hardening, busy lock)**
- **Test first** (`tests/sop-media-library.test.js`, new; jsdom; real `neogleamz-engine.js` and real DOMPurify as in `tests/sop-upload-product-id.test.js`; load `packerz-module.js` with `window.eval(...)` so its function declarations become `window` properties as in the browser; the fixture defines the modal ids above itself; mocked `supabaseClient.storage.from(...)` with `list`, `upload`, `getPublicUrl`, `move`, `copy`, `remove`):
  1. [READ-ONLY] `openSOPMediaLibrary()` shows the modal, sets library mode, changes `#sopMediaSubtitle` text, hides `#sopMediaTakePhotoBtn`, lists the root, and does **not** overwrite `window.activeSOPTextAreaId` or the worker-photo target.
  2. Library-mode file cards carry no `click_insertSOPToken` token; clicking one inserts nothing. After `closeSOPMediaPicker()` or a normal `openSOPMediaPicker('productionAdminQA')` the mode is off, the photo button is back and file cards carry the token again.
  3. [WRITES DB] (mock) library-mode upload calls storage `upload` with the current folder, does not call the insert path, and shows "✅ Uploaded ..." without "inserting token". In normal mode with **no** target box in the page, an upload also skips the insert (no silent half-insert), and with a target it inserts as before.
  4. Hardening: a folder named `<img src=x onerror=alert(1)>` and a file named `a"b&c<d>.png` render as text (no `img` created from the name; `title` and `dataset.path` read back the exact original); the breadcrumb for a path with `&` and `<` is text; an error message with markup is text.
  5. Worker-photo branch: a `javascript:` or `http:` URL is refused (`refuseUnsafeUrl` called, no node created); an https URL builds the image and hidden input with a label containing a quote read back exactly.
  6. Drag and drop: a drop with only plain text, or a path containing `..`, an empty segment or a leading slash, calls nothing on storage; a valid internal drag still moves (and falls back to copy + remove as today).
  7. Folder delete: nested mock tree `a/` -> `b/` -> files; `remove` receives every nested file path and the placeholders (red today: one level only).
  8. Busy lock: two uploads, or an upload plus a new folder, started together make one storage call; the lock releases after an error; a cancelled prompt or confirm leaves it released.
  9. Source pins: no `innerHTML` assignment in the grid, breadcrumb or worker-photo code receives a name, path, URL or error message.
- **Then implement:** `openSOPMediaPicker(taId = 'productionAdminQA', options = {})` (`options.libraryMode` sets the flag and skips assigning `activeSOPTextAreaId`); `window.openSOPMediaLibrary = function () { return openSOPMediaPicker(window.activeSOPTextAreaId, { libraryMode: true }); }`; `closeSOPMediaPicker` resets the flag and the mode UI; a small `applySopMediaMode()` sets the subtitle with `textContent` and the photo button's `display`; `insertSOPToken` returns at once in library mode; upload inserts only when a target exists and is not in library mode; rebuild `refreshSOPMediaGrid` cards, breadcrumb and the worker-photo branch with DOM calls (same classes and `cssText`); `sopHandleDrop` path checks; recursive folder-delete helper; busy lock.
- **Verify:** `npx jest tests/sop-media-library.test.js tests/url-scheme-guard.test.js tests/unified-parity.test.js tests/packerz-wo-qa-signoff.test.js --coverage=false`; `npx eslint assets/js/packerz-module.js`.

**G2: `system-tools-module.js`, `system-event-delegator.js`, `index.html`, `production-module.js` (button, token, modal markup, small escapes, backdrop close)**
- **Test first** (`tests/sop-editor-toolbar.test.js`, new; jsdom; real `system-tools-module.js`, `production-module.js`, `system-event-delegator.js` as in `tests/sop-upload-product-id.test.js`; reads `index.html` text for markup pins):
  1. [READ-ONLY] `buildUnifiedSopLayoutHTML({ isEdit: true, sopType })` for `packerz`, `batches` and `layerz`, with a real item and with `prodId: 'unknown'`, contains exactly one `.sop-editor-checklist-btn-bar [data-click="click_openSOPMediaLibrary"]` button, not disabled, text "Library"; the view-only layout contains none.
  2. Clicking it (real delegator, `window.openSOPMediaLibrary` spied) calls the function once; the delegator has the `case`, placed next to `click_openSOPTokenGuide`.
  3. Modal markup in `index.html`: the picker's close button has class `btn-red`, no `modal-close-btn` class (the shared class forces a 32px height), visible text exactly `Close`, `min-height:48px`, token `click_closeSOPMediaPicker`, and no `✕`, `×`, `&times;`; `sopMediaSubtitle` and `sopMediaTakePhotoBtn` exist; the three header action buttons carry `min-height:48px` (Owner question 2).
  4. Backdrop close: a click whose target is the overlay element itself closes the picker (calls `closeSOPMediaPicker`); a click inside the dialog does not (red today because the old comparison is against the page body).
  5. `.sop-editor-checklist-btn-bar` CSS allows wrapping (`flex-wrap: wrap`) so the sixth button cannot be clipped; a CSS rule for `.stockz-audit-details:hover` exists.
  6. Escapes: checklist text containing `</textarea><b>x</b>` renders inside the textarea as text (`.value` equals the original, no `b` element appears); `requiredBoxSku` with markup renders as text; the attachment row URL containing `"` and `'` reads back exactly from the input's `.value`; the paper-profile table render calls `window.safeHTML` unconditionally (source pin: no `if (window.safeHTML)` fallback, no `tbody.innerHTML = h`).
- **Then implement:**
  - `system-tools-module.js`: add the Library button next to the other toolbar buttons (`:2839-2842`, bar `:2865-2871`) as `<button data-click="click_openSOPMediaLibrary" title="Open the SOP Media Library" style="...">📎 Library</button>` styled like its siblings with `min-height:48px`; the escapes in Security items 5-7.
  - `system-event-delegator.js`: one `case 'click_openSOPMediaLibrary'` next to `click_openSOPTokenGuide` (`:943-944`) calling `window.openSOPMediaLibrary()` when it exists; repair the picker's backdrop case (`:1029-1031`) to compare the click target with the overlay element (`event.target.id === 'sopMediaPickerModal'`) instead of `this`. Apply the same repair to the other three cases in this file that use the same wrong comparison (each compares with its own overlay id), with one test case each (dispatcher decision: same file, same one-line bug, fixed now).
  - `index.html`: picker Close button (`:4625`) becomes class `btn-red`, text `Close`, `min-height:48px`, token kept; add the two ids; `min-height:48px` on NEW FOLDER, TAKE PHOTO and UPLOAD; bar CSS `flex-wrap: wrap`; add the `.stockz-audit-details:hover` rule. Script version stamps are bumped by the pre-commit hook; do not edit them by hand.
  - `production-module.js:76`: Security item 8, one line.
- **Verify:** `npx jest tests/sop-editor-toolbar.test.js tests/sop-upload-product-id.test.js tests/csp-policy.test.js tests/url-scheme-guard.test.js --coverage=false`; `npx eslint assets/js/system-tools-module.js assets/js/system-event-delegator.js assets/js/production-module.js`.

### H. Selected work order keeps an older copy (agent H; Owner question 3, default include) — UNDONE 2026-12-26, see Owner Questions
- **Fits safely:** `system-realtime-sync.js` is in no other agent's file set.
- **Root cause:** the live-update handler replaces the list entry (`workOrdersDB[idx] = newRecord`, `:519-520`) but `currentWO` still points at the old object, so later saves of the selected order's whole state use the old copy.
- **Test first** (add cases to `tests/realtime-sync.test.js`, which already feeds `work_orders` events through the handler with `window.workOrdersDB`, around `:652-666`; set `window.currentWO`) [READ-ONLY]: an UPDATE for the selected `wo_id` leaves `window.currentWO` as the same object as `window.workOrdersDB[idx]` carrying the new fields (red today); an UPDATE for a different id leaves `currentWO` untouched; no selected order (`null`) does not throw; INSERT and DELETE unchanged (existing cases keep passing).
- **Then implement:** after the replace, `if (typeof currentWO !== 'undefined' && currentWO && String(currentWO.wo_id) === String(newRecord.wo_id)) currentWO = workOrdersDB[idx];` and add `currentWO:writable` to the file's `/* global ... */` header comment so lint accepts the assignment. No other line changes.
- **Verify:** `npx jest tests/realtime-sync.test.js tests/orderz-ledger-visibility.test.js --coverage=false`; `npx eslint assets/js/system-realtime-sync.js`.
- **Residual risk accepted:** concurrent edits resolve as last writer wins; a merge needs its own design.

## Files Touched
Disjoint file sets per agent; all run in parallel after Step 0.

| Agent | Files | Items |
|---|---|---|
| **F** (phone + PC listener) | `tools/remote-scanner.html`, `assets/js/inventory-module.js` (planning listener `:1612-1630`; sender code `:1382-1385`, `:1741-1745`; history template `:2796-2845`), `tests/remote-scanner-bridge.test.js` (new), `tests/csp-policy.test.js` (pin 1 -> 0), `tests/pairing-cyclecount-wiring.test.js` (only if an exact payload is asserted) | E, F, phone check, S9-S10 |
| **G1** (library behaviour) | `assets/js/packerz-module.js`, `tests/sop-media-library.test.js` (new) | G, S1-S4 |
| **G2** (opener and markup) | `assets/js/system-tools-module.js`, `assets/js/system-event-delegator.js`, `index.html`, `assets/js/production-module.js` (line 76 only), `tests/sop-editor-toolbar.test.js` (new) | G, backdrop close, S5-S8, hover rule |
| **H** (selected work order; undone 2026-12-26, no change committed) | `assets/js/system-realtime-sync.js`, `tests/realtime-sync.test.js` | H |
| Separate `chore(ledger)` commit | `tools/SK8Lytz_App_Master_Reference.md` | Mermaid nodes, token paragraph |
| not committed | `scratch/xss-before.txt`, `scratch/xss-after.txt` | evidence |

- Not touched: `assets/js/neogleamz-engine.js`, `supabase/*`, `package.json`, `tools/local-engine.js`, `scripts/*`, `.agents/*`, the baseline and pass-1 plans.
- G1 and G2 meet only through the fixed contract. Their test files pass only after both agents finish; run both together afterwards. F's `csp-policy` change and G2's `index.html` hover rule meet only through the class name `stockz-audit-details`.
- If Owner question 1 is "no", `tests/pairing-cyclecount-wiring.test.js` is not touched. If question 5 is "no", `tests/csp-policy.test.js` is not touched and the history-list lines stay.

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **No database changes, no edge-function deploys, no production data writes.** No migration, no `NOTIFY pgrst`, no `supabase db push`, no SQL Editor use. No storage rule is changed.
- **Normal static deploy at `/ship-it`:** the changed Hub files and the phone scanner page go live with the push to `main` (GitHub Pages). The pre-commit hook bumps the version stamp.
- **Test-time writes (owner-run only, all restorable):** one test folder and one small test file in the SOP Media Library (both deletable from the library itself afterwards, which also lets you remove Batch 1's test upload), and one change of the planning sliders on the cycle-count screen (not saved unless you press a save button). Claude's own browser checks are read-only.

## UI Topology
Master Reference Mermaid edits (separate `chore(ledger)` commit; not done by this batch):
- Under each SOP editor node add the new opener button and the modal node: `BatchezSOPEditorModal` (~line 87), `LayerzSOPEditorModal` (~102) and `PackerzEditSOP` (~118, with `SOPMasterModal_Pack` ~115 sharing it), for example `... --> SopMediaLibBtn[Btn: 📎 Library<br>token: click_openSOPMediaLibrary] --> SopMediaPickerModal[🌍 SHARED: SOP Media Library Modal<br>DOM: sopMediaPickerModal<br>Btn: Close (red)]`. No blueprint node exists for the picker yet (its name is only in the modal list, `:658`); the opener button and the modal's Close wording are the new elements.
- The picker's close button changes from the shared `CLOSE` style to the word **Close** in red `btn-red`; update any node that names it.
- The phone scanner page's Close Portal fallback panel: add a node only if `tools/remote-scanner.html` already appears in the blueprint; otherwise record it in one sentence in the same commit.
- No other button, modal or element is added, removed or moved (the busy lock, the device-code check, the escapes and the hover rule add none).

## Database Changes
None. No table, column, view, row rule, routine, right, setting or storage rule is created, changed or removed; no rollback SQL file; no `## Database Schemas` change in the Master Reference. Only the existing cycle-count link and storage bucket are used. Only file reads were done while planning.

## Test Plan
**Automated (new files red first, then green)**
- `npx jest tests/remote-scanner-bridge.test.js tests/sop-media-library.test.js tests/sop-editor-toolbar.test.js tests/realtime-sync.test.js tests/pairing-cyclecount-wiring.test.js tests/pairing-hub-wiring.test.js tests/sop-upload-product-id.test.js tests/url-scheme-guard.test.js tests/csp-policy.test.js --coverage=false`
- `npm test` and `npx eslint .` clean (compare with Step 0).
- `node scripts/xss-audit.js > scratch/xss-after.txt`, compared with `scratch/xss-before.txt` (no new hit); manual read of every changed template and attribute line.

**Browser, Claude, read-only (Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials, never mutates)**
1. [READ-ONLY] FULFILLZ -> PACKERZ -> **📝 PACKERZ SOP EDITOR**: the toolbar shows **📎 Library** next to Upload / Photo / Guide / Preview, fully visible (not clipped) at the normal window width; with no item chosen it is still enabled; inspect: `data-click="click_openSOPMediaLibrary"`, no inline handlers.
2. [READ-ONLY] Click **📎 Library**: the modal opens above the editor, the sub-heading says nothing is inserted, there is no TAKE PHOTO button, the folder grid or an empty state shows, the red **Close** button measures at least 48px; it closes the modal, and so does a click on the dark area around it.
3. [READ-ONLY] MAKERZ SOP editor (Batchez, then Layerz mode): the same button is present and opens the same modal.
4. [READ-ONLY] Console: no CSP or script error on load; `window.safeHTML('<div data-click="click_openSOPMediaLibrary" onclick="x()"></div>')` keeps the token and drops the handler.
5. [READ-ONLY] STOCKPILEZ -> **📦 Cycle Counts**: the QR shows and the audit history list renders (hover highlights a row); Claude does not scan the QR (needs a real phone).

## Manual Testing Guide (skeleton; the test-guide generator fills the final version)
**Browser:** Chrome 120+. **Environment:** `http://127.0.0.1:5500` (local) or `https://neogleamz.github.io` (live). **Prerequisites:** signed in as an admin; for phone steps, a real phone (the QR must be scanned). **Already checked by Claude:** the read-only browser steps above.

**Phone planning sliders, valuation and Close Portal, STOCKPILEZ -> Cycle Counts**
1. [READ-ONLY] STOCKPILEZ -> **📦 Cycle Counts**; scan the QR with the phone; choose an item; open **SUPPLY CHAIN PLANNING** on the PC.
2. [READ-ONLY] On the phone open the **📈 Planning** tab and drag the minimum-stock and lead-time sliders. Expected: the PC sliders and labels move within about a quarter of a second; the PC reorder preview recalculates; nothing is saved to the database unless you press the PC's commit button (do not).
3. [READ-ONLY] Drag a slider to its far end: the PC slider stops at 250 (minimum stock) and 60 (lead days).
4. [READ-ONLY] Phone **Audit** tab: choose an item, type a delta: the valuation line shows a dollar amount (cost x delta), not `$0.00`; switch to count mode and type a count; try one raw item and one finished-goods item; change item on the phone: the amount resets until the PC answers.
5. [READ-ONLY] Make the end-of-session overlay appear (press **Close** on the PC, then repeat once with a save), then press **Close Portal** on the phone. Expected: the tab closes, or within a second a plain panel says "You can close this tab now". The button is easy to hit (48px). Record what the phone did (browser, version) in your reply.
6. Error / edge: scan the QR with a second phone after the first linked: refused as before; closing the PC tab leaves the phone sliders harmless (nothing is sent).

**SOP Media Library, FULFILLZ -> PACKERZ -> SOP EDITOR**
1. [READ-ONLY] FULFILLZ -> PACKERZ -> **📝 PACKERZ SOP EDITOR**, then **📎 Library**: browse folders and the breadcrumb.
2. [WRITES DB] **📁 NEW FOLDER**: name it `zz-test-batch2`; expected "✅ Folder created", the grid shows it without a page reload.
3. [WRITES DB] Open that folder, press **⬆ UPLOAD**, choose one small image: "⬆ Uploading ..." then "✅ Uploaded", the image card appears; nothing is inserted into the editor text box.
4. [WRITES DB] Drag the image card onto the **Parent Folder** card or another folder: it moves; the grid refreshes.
5. [WRITES DB] Delete the test image, then the test folder (**🗑️**, confirm): both disappear; optionally also delete Batch 1's test upload.
6. [READ-ONLY] Open an item's SOP in the live **PACKERZ** inline editor and use its media button: the picker still opens in insert mode, TAKE PHOTO is visible, clicking an image inserts its token.
7. Error / edge: double-click **UPLOAD** or press **NEW FOLDER** twice: only one action runs ("Another media action is still running"); cancel the folder-name prompt: nothing happens and the buttons stay usable; click the dark area outside the window: it closes.
8. [READ-ONLY] The red **Close** button closes the library from every folder depth.

**Selected work order** (only with two signed-in sessions): in MAKERZ select a work order in session A; in session B change its status; back in A the panel updates and a later save keeps B's change. [WRITES DB] (one work order; restore afterwards).

**Regression checks**
- Cycle counts: scanning a barcode on the phone still selects the item; **RECORD AUDIT** and Close on the phone still save / close as before; the audit history list still opens rows.
- PACKERZ SOP editor: Upload, Photo, Guide, Preview and Print buttons still work; ADD PROCEDURE STEP still adds a row.
- MAKERZ / FULFILLZ SOP rows with attachment URLs still keep the URL when saved ([READ-ONLY] open one and read the field).
- PACKERZ live QA: photo capture and the inline media picker still insert tokens.

**Database verification:** none needed (no database object changes). For the library steps Claude may confirm object names in the bucket with a read-only query.

## Review Focus (riskiest first)
1. **Phone page and PC listener after Security Must-Fix:** the planning send uses only the script-scope channel (the one carrying the device code) and only while the PC is linked; the PC listener keeps `ccIsFromPairedPhone` first, converts with `Number()`, clamps, ignores non-numbers; the 150 ms coalescing cannot drop the last value; the optional sender check never blocks the first messages after the link is made (ACK arrives first).
2. **Library mode never inserts into, or overwrites, an editor target** (`activeSOPTextAreaId`, worker-photo target), and the normal (insert) mode behaves as before after the library was opened and closed.
3. **The DOM rebuild of the library grid** keeps every action working (open folder, delete, move by drag, insert in normal mode, parent-folder card) and shows names as text, including names with `&`, quotes and angle brackets; the busy lock always releases.
4. **Folder delete is now recursive and permanent:** the confirm text matches what is removed; the depth cap and batch size are respected; a failure part-way reports the error and refreshes the grid.
5. **Toolbar and modal layout:** the sixth button is not clipped; 48px sizes do not break the compact bar (Owner question 2); the backdrop click closes only when the overlay itself is clicked.
6. **Valuation cost tied to the selected item** (no stale cost after the phone changes item); **selected work order repoint** (small, but shared live-update code: other event types unchanged).

## Owner Questions (defaults in bold)
**Owner answer 2026-12-25: all defaults accepted (questions 1 to 6), proceed.**
**Owner answer 2026-12-26 (after the review):** item H is undone. The review showed that taking the live copy also replaces the selected order on the echo of the user's own save, so a quick second step could be overwritten. A safe fix needs a merge of the step-state block, so it moves to the new task `fix/hub-followups` (owner click).

1. **Phone-side sender check.** The PC already checks which phone a message came from; the phone does not check which PC sent its messages. Add a small matching check (the PC adds the phone's device code to its messages), or leave it for a later design? **Default: add it.**
2. **Tap sizes.** Make the new Library button and the library window's action buttons (New Folder, Take Photo, Upload, Close) at least 48px tall as the UI rules say, even though the other editor toolbar buttons are compact? **Default: 48px for all of them.**
3. **Selected work order fix.** Include it in this batch (a 3-line change in the live-update file, plus tests), or leave it tracked in this task? **Default: include.**
4. **Library mode.** The toolbar **Library** button opens a browse-and-manage window (upload, folders, move, delete; clicking a file inserts nothing), as you described. Or should it insert the clicked file into the checklist box when that box exists? **Default: browse and manage only.**
5. **Cycle-count history list.** While the cycle-count file is open, also escape the stored text in the history list and remove its two dead inline hover handlers (this brings the inline-handler count pinned by the CSP test to zero)? **Default: include.**
6. **Phone reorder number after a slider move.** After a phone slider move, the phone's reorder number and alert badge stay at the old values until an item is re-selected. Have the PC send just the recalculated planning numbers back after it applies the sliders (small, reuses the phone's existing planning display)? **Default: include.**

(One cosmetic item on the phone page is listed below threshold and not changed.)

## Out-of-scope findings
Single leftovers list for this plan. Format: `<item> [Files: ...] -> <tag>`. The dispatcher finalises tags.
- Two Medium hardening items (details withheld until fixed) -> 📥 Logged to fix/hub-followups
- After a slider move on the phone, the phone's reorder number and alert badge stay at the last value the PC sent until an item is re-selected; the fix is for the PC to send the recalculated numbers back [Files: assets/js/inventory-module.js, tools/remote-scanner.html] -> ✅ Fixed (this batch's code commit)
- Six minor items below threshold (style, tooling, cosmetic). -> 🚫 No task: below threshold

## Batch 2 dispositions (items this batch closes; the dispatcher stamps the commit after the batch commit)
- Phone planning sliders did not move the PC sliders; Close Portal fallback and size (baseline item 6) -> ✅ Fixed (this batch's code commit)
- Phone valuation preview showed no cost (FU-2) -> ✅ Fixed (this batch's code commit; the PC side already sent the cost)
- SOP Media Library had no opener (FU-3) and its Close / background-click behaviour -> ✅ Fixed (this batch's code commit)
- Three other windows did not close on a background click (same delegator bug) -> ✅ Fixed (this batch's code commit)
- Library names, breadcrumb, worker-photo branch, drag-and-drop paths, folder-delete depth, editor textarea body, paper-profile fallback, shipping box SKU, attachment URL escape (scout items S1-S8) -> ✅ Fixed (this batch's code commit)
- Cycle-count history list escaping and dead hover handlers (S9) -> ✅ Fixed (this batch's code commit) if Owner question 5 stays at the default; otherwise 📌 Tracked in fix/hub-bug-fixes
- Phone-side sender check (S10) -> ✅ Fixed (this batch's code commit) if Owner question 1 stays at the default; otherwise 🚫 No task: owner declined 2026-12-25
- Selected work order keeps an older copy after a live update (carried from Batch 1) -> 📥 Logged to fix/hub-followups (built, then undone after the review; needs a merge design)
- Master Reference Mermaid nodes and notes -> 📥 Logged to this batch's `chore(ledger)` commit

## Follow-ups
Every leftover from the research, build and review of this batch, one tag each.
- The phone's reorder number and alert badge stayed stale after a slider move (owner question 6) -> ✅ Fixed (this batch's code commit)
- Three other windows did not close on a background click (same delegator bug as the library window) -> ✅ Fixed (this batch's code commit)
- The SOP viewer's step media links used a quote escape that did nothing (same fix as the attachment row) -> ✅ Fixed (this batch's code commit)
- A slider send still waiting could carry the previous item's numbers after the phone changed item -> ✅ Fixed (this batch's code commit)
- An older pending hide could hide a newer library status message -> ✅ Fixed (this batch's code commit)
- A move whose original could not be removed reported success -> ✅ Fixed (this batch's code commit)
- An upload blocked by another running library action left the file box filled -> ✅ Fixed (this batch's code commit)
- Changing item on the phone did not clear the count box (wrong element id) -> ✅ Fixed (this batch's code commit)
- Selected work order keeps an older copy after a live update; needs a merge of the step-state block -> 📥 Logged to fix/hub-followups
- Two Medium hardening items (details withheld until fixed) -> 📥 Logged to fix/hub-followups
- Fourteen minor items (style, tooling, cosmetic, dead code, test noise) -> 🚫 No task: below threshold

## Batch 2 evidence
- Tests: 49 suites before the review fixes (2164 tests), baseline 46 / 2027; ESLint 0; XSS scanner: 0 new hits; inline handler lines in assets/js 1 -> 0.
- New tests were red before each fix (bridge 42/51 red, library 40/47 red, toolbar 24/35 red); the item-change send test was also checked red by removing its fix.
- Browser walkthrough: skipped, the local server on port 5500 was not running.

## Implementation Steps (order)
Implementers never commit; one batch commit after validation; the Master Reference goes in its own `chore(ledger)` commit.
1. Step 0 (dispatcher): see "Approach per item".
2. Agents F, G1, G2 and H in parallel, each: write the red tests, implement, run the agent's verify command, report. Disjoint files as in the table.
3. Dispatcher: run G1's and G2's test files together, then the full verify list in the Test Plan.
4. Validation swarm: XSS validator on `packerz-module.js`, `system-tools-module.js`, `production-module.js`, `system-event-delegator.js`, `system-realtime-sync.js`, `inventory-module.js`, `remote-scanner.html`, `index.html`; test + lint runner (`npm test`, `npx eslint .`); `node scripts/xss-audit.js > scratch/xss-after.txt`; test-guide generator; Claude's read-only browser steps.
5. One code commit; then the `chore(ledger)` commit (Mermaid nodes, picker Close wording, token sentence).
