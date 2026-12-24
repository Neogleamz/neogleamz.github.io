# Plan: App Shell Follow-ups (`fix/app-shell-followups`)

**Task:** `fix/app-shell-followups`  **Type:** `[Type: ui, bug]`
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening-pass4.md` (inline scripts moved out of `index.html`), `-pass5.md` (inline `on...=` handlers removed, `'unsafe-inline'` dropped from `script-src`).
**Written:** 2026-12-24 by the implementation planner (idea-intake master plan). Wording is plain: only item 1 touches the HTML cleaner, and it is a "feature silently stopped working" bug, not an open weakness.
**Live checks:** only read-only queries were run (`pg_policies` and `information_schema.columns` for `tipz` and `storefront_aliases`). No INSERT/UPDATE/DELETE/DDL. No `.env` file was read.

Plain-English glossary:
- **CSP** (Content-Security-Policy): the browser rule list for what a page may run; ours is a `<meta>` tag at `index.html:9`. Since 2026-12-24 `script-src` has no `'unsafe-inline'`, so the browser refuses every inline `on...=` attribute.
- **HTML cleaner** (`window.safeHTML`, DOMPurify): strips dangerous markup, including `on...=` attributes, from HTML we build at run time.
- **Delegator**: `assets/js/system-event-delegator.js`, the one file that listens for clicks, keys, focus and blur and calls the right function from a `data-...` label ("token") on the element.
- **Tap zone**: the minimum touch size of a control (48px).

## Goal / Architecture
Eight small leftovers from the backend-hardening CSP batches. One is a real feature bug, the rest are UI and code hygiene. No new screens, no database change, no new buttons.

1. **Feature bug (Medium).** Two run-time HTML templates still carry inline handlers. The cleaner strips them and the CSP would block them anyway, so two things silently do nothing:
   - Alias Manager: pressing Enter in a barcode box does not save (`system-app-core.js:1064`, `onkeypress`).
   - TIPZ: clicking away from a tip does not save the edit, and the blue focus highlight never shows (`tipz-module.js:96`, `onblur` and `onfocus`).
   Fix: replace them with delegator tokens (`data-keydown`, `data-blur`, `data-focus`) plus `data-*` ids, add the matching `case` lines to the delegator, and keep the existing write paths (`window.saveAliasBarcode`, `saveTipzInline` which writes the `tipz` table). The count pin in `tests/csp-policy.test.js` drops from 3 to 1 (the remaining line, `inventory-module.js:2673`, belongs to `chore/security-debt-b8`).
2. Cycle Counts audit stepper buttons (4 buttons, `width:40px`) get a 48px tap zone.
3. Three SOP capture buttons lose dead inline colour text (their `!important` button classes always win).
4. `index.html` has real page content after the first `</body>` (line 4755); move to a single `</body>` at the end without touching script order.
5. Two static `innerHTML` writes brought to allowed patterns.
6. Global `window.onerror` log line gains the file name.
7. Tab scroll-arrow overlays (`position:absolute` in a style string): decide rework vs documented exception.
8. Close-button labels normalised to the word "Close" (keep tokens).

### Facts verified while planning (read the files, do not re-assume)
- Delegator `keydown` listener (`system-event-delegator.js:1725`) is Enter-only, ignores IME Enter, and has one case today (`keydown_enter_triggerForceSync`). `focus` (`:2112`) and `blur` (`:2131`) listeners are registered with `capture = true` on `document.body` (needed because focus/blur do not bubble) and find the element with `event.target.closest('[data-focus]')` / `[data-blur]`. `focus` has one case (`focus_storeOldVal`); `blur` has four (`blur_updateSaleCell`, `blur_updateDBCell`, `blur_teSaveTitle`, `blur_teSaveDescription`). The blur `catch` block logs with `console.error` only (no `sysLog`); the keydown and focus catch blocks do both.
- `window.safeHTML` (`neogleamz-engine.js:52-58`) uses `DOMPurify.sanitize(html, { ADD_TAGS, ADD_ATTR })`. `ADD_ATTR` contains `data-keyup`, `data-blur`, `data-focus`, `contenteditable` but **not** `data-keydown` and **not** `data-id`. DOMPurify keeps `data-*` attributes by default (`ALLOW_DATA_ATTR`), and existing TIPZ buttons already rely on `data-id` surviving, so the new attributes most likely survive today. The plan adds `data-keydown` and `data-id` to the list explicitly (so the list matches reality and a future config change cannot drop them) and **proves** survival with a test and a live-browser check. The live page loads DOMPurify **3.0.5** from a CDN; `node_modules` has 3.4.x, so the jsdom test is not enough on its own.
- `saveTipzInline(id)` (`tipz-module.js:162`): reads `#tip_editor_<id>`, resets the container border, compares with the cached text, refuses an empty tip, then `supabaseClient.from('tipz').update({suggestion}).eq('id', id)`, updating the local cache on success and `alert` on error. `tipz.id` is `bigint`; the existing delegator cases convert with `Number(el.getAttribute('data-id'))`.
- `window.saveAliasBarcode(sku, barcode, btn)` (`system-app-core.js:1127`) updates `storefront_aliases.barcode_value`, then calls `buildBarcodzCache`, `renderBarcodzGrid(true)` and `renderAliasManager()` (zero-refresh already in place). With a button argument it runs inside `window.executeWithButtonAction` (locks the button against double-submit). The existing click case (`system-event-delegator.js:1480`) finds the input by id `aliasBarcodeVal_<sku with non-alphanumerics replaced by _>`.
- RLS (live): both `tipz` and `storefront_aliases` have a single policy `authenticated_full_access` (ALL, role `authenticated`, `true`/`true`). The blur and Enter saves use the same signed-in client as today; nothing about access changes.
- Page structure: first `</body>` at `index.html:4755`; content continues (script at 4756, stray `</div></div>` at 4757-4758, many modals, four more script tags, and a `<style>`) to the real `</body></html>` at 6057-6058. The browser's repair rules mean the DOM today equals "that first `</body>` was not there", so deleting that one tag should give an identical DOM. The `</div></div>` lines must be checked, not deleted (they may close real containers).
- The global `button { text-transform: uppercase }` rule (`index.html:501`) and `.modal-close-btn { text-transform: uppercase !important }` (`:1149`) mean almost every button is **drawn** in capitals whatever the markup says. So changing "CLOSE" to "Close" in the markup changes the source text only; what the owner sees stays capitals except where the label text itself changes (`✕ CLOSE`, `CLOSE Back`, and so on). Surface this to the owner (see Questions).
- `.btn-red-muted` (`index.html:560`) and `.btn-green` (`:567`) set `color`, `background-color` and `border` with `!important`. The three SOP buttons' inline `background`, `border` and `color` can never win. Their inline `backdrop-filter`, `box-shadow`, `transition` and `width:auto !important` are **not** overridden by those classes and stay.
- At 768px and below, `button { min-height:48px !important; min-width:48px !important }` (`index.html:168-175`) already protects the steppers on phones; the gap is desktop/tablet, where the inline `width:40px` wins.
- `tests/inline-handler-removal.test.js` pins the three SOP buttons' **class lists** (`SUPPRESSED`) and the stepper hover rule; this plan must not change classes on those buttons.

## Type
`[Type: ui, bug]`
- **ui kit:** 4-state UX, 48px tap zones, Close-button standard, Flexbox only, Mermaid blueprint check, owner testing guide naming the exact Hub tab and button, Playwright read-only checks (computed styles, no login by Claude).
- **bug kit:** reproduce the failure first (red test or red browser check), fix the root cause, show the red-to-green receipt, add a regression test, name the nearby features to re-check.

## Global Constraints
Follow these sections of [CLAUDE.md](../../CLAUDE.md). The plan-specific consequences are listed after each.
- **§ Hard constraints:** vanilla JS only, `const`/`let`, no `var` in new code; no new package or CDN library (none needed). Flexbox only: no new `position:absolute` or negative margins. Item 7 may not add any.
- **§ DOM security (XSS):** only the allowed patterns. Item 5 uses `window.safeHTML(...)` called directly (never the ternary) or DOM building with `textContent`. The new delegator cases read ids with `getAttribute` and build nothing from database text. Run `node scripts/xss-audit.js` on the touched JS files; the touched templates (`system-app-core.js` alias row, `tipz-module.js` tip row) must show no new unguarded assignment, and `tipz-module.js` `${t.suggestion}` is stored rich text that keeps going through `window.safeHTML` as today.
- **§ Coding preferences:**
  - **4-state UX:** nothing new is rendered. TIPZ keeps its Loading / Error / Empty / Success states; Alias Manager keeps its own. The blur save keeps its alert on error.
  - **UI mutex:** the Enter-to-save path must pass the row's SAVE button into `window.saveAliasBarcode` so `window.executeWithButtonAction` locks it, exactly like the click path. (Existing labels there are `SYNCING...` / `✅ SAVED`, not `Saving...` / `Saved!`; left as is, listed in Out-of-scope.) The TIPZ blur save has no button; it fires once per blur and compares text first, so a second blur without edits writes nothing.
  - **Zero-refresh:** alias save already re-runs `renderAliasManager()`, `renderBarcodzGrid(true)` and `buildBarcodzCache()`. TIPZ updates `currentTipzData` in place (no re-render needed, so the cursor is not disturbed).
  - 8-point grid and 48px tap zones: item 2.
- **§ UI design standards:** **Close buttons** use the explicit word "Close" (red, never "X", "✕" or "&times;"), item 8. Buttons keep a visible bounding box. Button progress labels unchanged. No new arbitrary utility classes.
- **RLS implications:** none new. Existing `authenticated_full_access` policies cover the same writes. No table, column or policy change.

## Files Touched
Grouped for `/bucketlist`: **Batch 1 and Batch 2 have disjoint files** and can run in parallel.

**Batch 1 (items 1, 5, 6 — the JS wiring and its tests)**
- `assets/js/system-event-delegator.js` — new cases: `keydown_enter_saveAliasBarcode`, `blur_saveTipzInline`, `focus_tipzEditorHighlight`.
- `assets/js/system-app-core.js` — alias barcode input template (line 1064); sandbox banner (line 18); `window.onerror` (line 129).
- `assets/js/tipz-module.js` — tip editor template (line 96); toolbar write (line 113).
- `assets/js/neogleamz-engine.js` — `ADD_ATTR` gains `data-keydown`, `data-id` (line 56).
- `tests/csp-policy.test.js` — `MAX_JS_INLINE_HANDLER_LINES` 3 to 1, comment and test title updated.
- `tests/alias-tipz-delegator.test.js` — **new** (jsdom).

**Batch 2 (items 2, 3, 4, 7, 8 — markup, labels, comment)**
- `index.html` — items 2, 3, 4 and the label text of item 8.
- `assets/js/scraper-module.js` — label of the Scraper Foundry close button (line 59).
- `assets/js/label-designer.js` — label of the Whiteboard Designer close button (line 132).
- `assets/js/task-engine.js` — label text only at lines 1388 and 1498.
- `assets/js/system-nav-scroll.js` — item 7 (default: explanatory comment only).
- `tests/app-shell-markup.test.js` — **new** (text-based checks on `index.html` and the label files).

**Separate `chore(ledger)` commit (not part of the code batches; never mixed with code)**
- `tools/SK8Lytz_App_Master_Reference.md` — update the Enter-key tokens paragraph (about line 220) with the new token and the focus/blur tokens, and the CSP paragraph (about line 756) that lists `tipz-module` among the leftover inline handlers.
- `tools/SK8Lytz_Bucket_List.md` — ledger line for this task and the `→ pending` out-of-scope items.

## Approach / Implementation Steps

### Questions for the owner (defaults apply if you just say "proceed")
1. **Item 7 (scroll arrows):** default = keep `position:absolute` and document why (see step B5), not rework. Reason: the arrows are a see-through fade drawn on top of the scrolling tab strip. A Flexbox version puts them beside the strip, which shrinks the strip by up to 80px and makes the scroll-width check flip the arrows on and off in a loop. Alternative: rework with reserved flex columns (permanent 80px loss). Which do you want?
2. **Item 8 (labels):** default mapping: `CLOSE` to `Close`; `CLOSE DASHBOARD` to `Close Dashboard`; `CLOSE Cancel` to `Close` (it closes the modal); `CLOSE Back` to `Back` and `CLOSE Discard & Back` to `Discard & Back` (they do not close a modal, they go back a step, so the word Close would be wrong); `CLOSE STOP WEBCAM` to `Stop Webcam`; `✕ CLOSE` to `Close`. Reminder: your buttons are drawn in capitals by the stylesheet, so only the `✕`, `Back`, `Discard` and `Stop Webcam` changes are visible. Accept?
3. **Item 1 (TIPZ focus look):** default = delegator token `data-focus="focus_tipzEditorHighlight"` as requested. Alternative: a pure stylesheet `:focus-within` rule (no JS, no per-focus log line). Default stays the token unless you say otherwise.

### Batch 1 — JS wiring (items 1, 5, 6)

**Step A0 (test first for the bug, red then green): `tests/alias-tipz-delegator.test.js` (new, `@jest-environment jsdom`)**
Model on `tests/force-sync-enter-key.test.js` (loads the REAL delegator, stubs only the called window functions). Cases:
1. Alias row fixture: `<input id="aliasBarcodeVal_SKU_1" data-keydown="keydown_enter_saveAliasBarcode" data-sku="SKU-1">` next to `<button data-click="click_saveAliasBarcode" data-sku="SKU-1">`.
   - Enter calls `window.saveAliasBarcode('SKU-1', <typed value>, <that SAVE button>)` exactly once and calls `preventDefault`.
   - Other keys (`a`, `Tab`, `Escape`) and IME-confirm Enter do nothing and log nothing.
   - Enter in an input without the token does nothing.
   - Missing `window.saveAliasBarcode` is tolerated; a throwing stub is caught and logged, not escaped.
2. TIPZ editor fixture: `<div class="tipz-box"><div id="tip_editor_7" contenteditable="true" data-id="7" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight">x</div></div>`.
   - `blur` event on the editor calls `window.saveTipzInline(7)` with a **number** 7, once.
   - `focus` event sets the parent's border to `1px solid #0ea5e9` and background to `var(--bg-input)` (the old inline values).
   - Blur without the token does nothing; a missing function is tolerated.
3. Cleaner survival (loads the REAL `neogleamz-engine.js` with `global.DOMPurify = require('dompurify')(window)`, as `tests/profit-journal.test.js:1243` does): `window.safeHTML` of the two new templates keeps `data-keydown`, `data-blur`, `data-focus`, `data-id`, `data-sku`, `contenteditable`, and contains no `on...=` attribute. Also assert a hostile `onkeypress="x()"` in the same string is still stripped (the cleaner still works).
4. Source pins (text read of the two JS files): the alias input line and the tip editor line contain no `\son[a-z]+\s*=`.
Verify (expect red before wiring): `npx jest tests/alias-tipz-delegator.test.js`

**Step A1: `assets/js/system-event-delegator.js`**
Read the three listener blocks first, then add inside the existing `switch`es (do not add listeners):
- `keydown` listener: `case 'keydown_enter_saveAliasBarcode'`: `event.preventDefault()`; read `data-sku` from the input; find the row's SAVE button (`el.parentElement.querySelector('[data-click="click_saveAliasBarcode"]')`); call `window.saveAliasBarcode(sku, el.value, thatButton)` guarded with `typeof ... === 'function'`. Passing the button is what keeps the double-submit lock. Do not widen the Enter-only guard.
- `blur` listener: `case 'blur_saveTipzInline'`: `window.saveTipzInline(Number(el.getAttribute('data-id')))` guarded. (`saveTipzInline` is a top-level function in a classic script, so it is on `window`, like `window.setTipzPriority` used at `:1548`.) Also add `window.sysLog` to the blur `catch` so a failed save is logged like the other listeners (one line).
- `focus` listener: `case 'focus_tipzEditorHighlight'`: set `el.parentElement.style.border = '1px solid #0ea5e9'` and `.style.background = 'var(--bg-input)'`.
Verify: `npx jest tests/alias-tipz-delegator.test.js tests/force-sync-enter-key.test.js` (the old Force Sync tests must stay green).

**Step A2: `assets/js/system-app-core.js` alias input (line 1064)**
Remove `onkeypress="..."`; add `data-keydown="keydown_enter_saveAliasBarcode"` and `data-sku="${sku.replace(/'/g, "\\'")}"` — **the identical encoding the SAVE button on line 1065 already uses**, so the Enter path and the click path resolve the same sku and the same input id. Keep the id and everything else.
Verify: `node scripts/xss-audit.js --warn assets/js/system-app-core.js` (no new unguarded hit) and the Step A0 tests.

**Step A3: `assets/js/tipz-module.js` tip editor (line 96)**
Remove `onblur` and `onfocus`; add `data-id="${t.id}" data-blur="blur_saveTipzInline" data-focus="focus_tipzEditorHighlight"`. Keep `id="tip_editor_${t.id}"` (used by `saveTipzInline`).
Verify: the Step A0 tests.

**Step A4: `assets/js/neogleamz-engine.js` (line 56)**
Append `'data-keydown'` and `'data-id'` to `ADD_ATTR` (do not remove anything). Verify: Step A0 case 3.

**Step A5: item 5 — allowed patterns**
- `tipz-module.js:113`: `document.getElementById('tipzMainToolbar').innerHTML = window.safeHTML(getRTToolbar());` (`getRTToolbar()` returns a fixed template from `production-module.js:46`; the cleaner keeps its `data-mousedown`, `data-change`, `data-action`, `title`, `style`, `type`, and the toolbar is already cleaned the same way inside each tip row at `tipz-module.js:82`). Compare the toolbar's `innerHTML` before and after in the browser (must match).
- `system-app-core.js:18` (sandbox banner): replace `header.innerHTML += <static>` with DOM building: `document.createElement('div')`, `style.cssText` with the same declarations, `textContent` for the label, `header.appendChild(...)`. Reason: `+=` re-parses the whole header and throws away anything attached to it; DOM building is allowed and needs no cleaner (the code runs inside `DOMContentLoaded`, after the engine loads, so `insertAdjacentHTML('beforeend', window.safeHTML(...))` is the accepted fallback if DOM building is not wanted). Same visible banner text and look.
Verify: `node scripts/xss-audit.js --warn assets/js/tipz-module.js assets/js/system-app-core.js`; browser check with `localStorage.neogleamz_sandbox_mode='true'` is **not** run (it would point the app at a local database); instead a scratch jsdom snippet in `scratch/` runs the banner block and compares the banner element's text and style string to the old output.

**Step A6: item 6 — `window.onerror` (system-app-core.js line 129)**
Keep the signature and the `ResizeObserver` guard (make it safe for non-string `msg`: `String(msg)`). Build `const file = String(url || '').split('?')[0].split('/').pop() || 'unknown';` and log `Code Error: ${msg} (${file}:${lineNo})`. Keep `return false`.
Verify (browser, read-only): `window.onerror('boom','http://127.0.0.1:5500/assets/js/tipz-module.js?v=1',12,0,null)` then read the newest System Log line; it must contain `tipz-module.js:12`. Also call it with `('ResizeObserver loop','',0)` and confirm nothing is logged.

**Step A7: `tests/csp-policy.test.js`**
Set `MAX_JS_INLINE_HANDLER_LINES = 1`, rewrite the comment above it (one known line left: `inventory-module.js:2673`, owned by `chore/security-debt-b8`) and the test title ("...past the 1 known dead template handler"). Leave the self-tests unchanged. Verify: `npx jest tests/csp-policy.test.js`.

### Batch 2 — markup, labels, comment (items 2, 3, 4, 7, 8)

**Step B0 (tests first): `tests/app-shell-markup.test.js` (new, text-based like `csp-policy.test.js`)**
- Item 2: the four tags with `class="... stockz-audit-stepper-btn"` each have `width:48px` (or wider) and `min-height:48px` in their style, and none has `width:40px`.
- Item 3: the three tags with tokens `click_backToSOPCameraSelection`, `click_discardRemoteMobileStagedPhotos`, `click_saveRemoteMobileStagedPhotos` contain no inline `background`, `border` or `color` declaration, still contain `backdrop-filter`, `box-shadow`, `transition` and `width: auto !important`, and keep their class list (`btn-red-muted`, `btn-red-muted`, `btn-green`).
- Item 4: `index.html` has exactly one `</body>`, it comes after the last `<script` and the last `id="..."` modal, and only `</html>` follows it.
- Item 8: no button label or `modal-close-btn` text matches `>\s*(?:✕\s*)?CLOSE\b` in `index.html`, `scraper-module.js`, `label-designer.js`, `task-engine.js`; every `data-click` token on the changed buttons is still present (compare against a list captured before editing).
- Existing guard: `npx jest tests/csp-policy.test.js tests/inline-handler-removal.test.js` must stay green (script order, class lists).
Verify (expect red first): `npx jest tests/app-shell-markup.test.js`

**Step B1: item 2 — steppers (index.html lines 5045, 5046, 5061, 5062)**
Change `width:40px` to `width:48px; min-height:48px` on each. The `flex-shrink:0` wrapper keeps the row laid out; the buttons already stretch to the input's height (`align-items:stretch`), so there is no height change on desktop. Browser check at 1280px and 390px: `getBoundingClientRect()` of each button is at least 48 by 48, and the input box is not squeezed below a usable width.
Where: **STOCKPILEZ → STOCKZ → Cycle Counts modal** (`#stockzAuditModal`).

**Step B2: item 3 — dead inline colour text (index.html lines 4682, 4719, 4720)**
Remove only the inline `background`, `border` and `color` declarations. Keep `padding`, `border-radius`, `font-weight`, `font-size`, `backdrop-filter`, `-webkit-backdrop-filter`, `transition`, `box-shadow`, `width: auto !important`. Prove "no visual change": in Playwright (read-only) capture `getComputedStyle` of all properties for the three buttons before the edit, and compare after the edit; the sets must be identical (this also guards against the removed `background` shorthand resetting `background-image`).

**Step B3: item 4 — one `</body>` (index.html line 4755)**
Delete the early `</body>` line only. Do not move, reorder or delete any `<script>`, `<div>` or `<style>` (the pass-4/5 tests pin the local script order). Before editing, run a scratch script (`scratch/`) that parses `git show HEAD:index.html` with jsdom (scripts disabled, no external loading) and saves `document.documentElement.outerHTML`; after the edit run it on the new file and require a byte-identical result. If it differs, stop and report (that means the `</div></div>` at 4757-4758 are doing real work and the markup needs a closer look, not a delete). Also report the page's `<div>` open/close balance from the same script (feeds an Out-of-scope item if unbalanced).
Verify: `npx jest tests/csp-policy.test.js tests/inline-handler-removal.test.js tests/app-shell-markup.test.js`

**Step B4: item 8 — labels (index.html + three JS files)**
Re-grep for every label first (`>\s*(✕\s*)?CLOSE`), because line numbers move. Current hits to cover: index.html `CLOSE` (lines 2722, 3394, 3465, 3525, 3725, 4466, 4496, 4624, 4743, 5189, 5206, 5663, 5775, 5909, 5980, 6012), `CLOSE DASHBOARD` (5932), `CLOSE Cancel` (4662, 4957), `CLOSE Back` (4682), `CLOSE Discard & Back` (4719), `CLOSE STOP WEBCAM` (5235), `✕ CLOSE` (5396); `scraper-module.js:59` (`✕ CLOSE`); `label-designer.js:132` (`CLOSE` on a `btn-red`); `task-engine.js:1388` and `:1498` (text only). Do **not** touch the `CLOSED`/`SAVE_AND_CLOSE` status and event strings in `system-realtime-sync.js` and `packerz-module.js` (they are not button labels). Edit label text only; never change `data-click` tokens, classes or ids. Apply the mapping from Question 2.
Check: in the browser, for every changed button compare `innerText` before and after: identical for plain `CLOSE` to `Close` (capitals come from CSS), different only where the label itself changed.
Verify: `npx jest tests/app-shell-markup.test.js tests/profit-journal.test.js` (the latter matches `Close( X-Ray)?`).

**Step B5: item 7 — `system-nav-scroll.js`**
Default (document, no layout change): add a comment above lines 16 and 20 explaining that these two fade overlays are decorative, sit on top of the scrolling strip, ignore the mouse (`pointer-events:none`) and are the single deliberate use of `position:absolute` (flex siblings would shrink the strip and flip the arrows on and off). No code change; the owner's decision in Question 1 replaces this if they want the rework. Verify: `.nav-tabs-wrapper` count equals `.tabs` count and the arrows still show and scroll at 390px (browser, read-only).

## Test Plan
**Automated (run by `/bucketlist` before commit):**
- `npx jest tests/alias-tipz-delegator.test.js tests/app-shell-markup.test.js tests/csp-policy.test.js tests/inline-handler-removal.test.js tests/force-sync-enter-key.test.js`
- `npm test` (full suite) and `npx eslint .` (no new warnings in touched files).
- `node scripts/xss-audit.js --warn` on the touched JS files; an `xss-validator` pass confirms no new unguarded assignment.
- Regression receipt for item 1: the Step A0 tests fail before the wiring and pass after.

**Browser, read-only (Claude runs, Playwright at `http://127.0.0.1:5500`, owner logs in; nothing is saved):**
1. Computed-style golden compare for the three SOP buttons (Step B2) and bounding boxes of the four steppers (Step B1) at 1280px and 390px.
2. DOM-identity check for `index.html` (Step B3) and a page-load sweep with a `securitypolicyviolation` listener: zero new violations, no console errors.
3. Cleaner survival on the live CDN DOMPurify 3.0.5: `window.safeHTML('<input data-keydown="keydown_enter_saveAliasBarcode" data-sku="A" onkeypress="x()">')` keeps `data-keydown` and `data-sku` and drops `onkeypress`; same for `data-blur`, `data-focus`, `data-id` on a `contenteditable` div.
4. Source of `window.onerror` log line (Step A6).
5. `innerText` before/after for every changed Close label (Step B4).

**Owner manual guide (the `test-guide-generator` writes the final version; tagged by effect):**
- **[WRITES DB]** NEXUZ/SALEZ area where the Alias Manager lives, open the Alias Manager, type a test barcode in a row's BC box and press **Enter**: button shows the lock label, status shows "Barcode Saved!", the row re-renders with the new value, no page refresh. Repeat by clicking **SAVE** (must behave the same). Restore the old barcode afterwards.
- **[WRITES DB]** Header **TIPZ** button, edit text inside a tip, click elsewhere: the tip keeps the new text after closing and reopening TIPZ; the blue outline shows while editing; blanking a tip shows the "Tip cannot be empty" alert and restores the text.
- **[READ-ONLY]** STOCKPILEZ, STOCKZ, Cycle Counts modal: the four `-` / `+` buttons are at least 48px wide and tall and still step the numbers.
- **[READ-ONLY]** SOP photo capture: open the snapshot camera from a SOP, check the three bottom buttons look identical to before; Close buttons across a few modals read "Close" (drawn in capitals).
- **[READ-ONLY]** Whole app loads, tabs scroll with arrows, no console CSP errors.
- Regression: Force Sync Enter key (SALEZ, Webhooks Manager) still works; STOCKZ cell blur edits (`blur_updateDBCell`) still save.

## Database Changes
None. No new table, column, policy or function. Both written tables already exist with `authenticated_full_access` RLS (`tipz`: id, created_at, user_email, suggestion, priority, status; `storefront_aliases`: includes `barcode_value`, `shopify_sku`). No rollback SQL file is needed and the Master Reference `## Database Schemas` section does not change.

## Deploys & Owner Approvals
None. No SQL file, no edge-function deploy, no production data write by Claude. (Testing the Enter and blur saves is an owner/Claude browser action that writes one barcode value and one tip text; both are restored afterwards and nothing is run unless you say so.) Your single "proceed" approves the code changes above only.

## UI Topology
None. No button, modal or element is added, removed or moved: item 4 moves a closing tag, not an element; items 2, 3 and 8 change size, inline style and label text of existing buttons; item 1 only changes how existing elements are wired. A read of the Master Reference found no Mermaid node that carries the old label text or the `width:40px` size (the Mermaid mentions Tipz at line 45 by name only). The implementer re-checks the diagram once at the end (`rg "CLOSE|Back|Discard" tools/SK8Lytz_App_Master_Reference.md` inside the Mermaid block) and edits it only if a node uses a changed label. The prose paragraphs at about lines 220 and 756 are updated in the separate `chore(ledger)` commit.

## Review Focus
Top 5 riskiest things to test or review, ranked:
1. **Alias Enter-to-save and TIPZ blur-save end to end.** Right sku/id reaches the function (the `data-sku` encoding must match the SAVE button's, including a SKU with an apostrophe), exactly one write per Enter, the button lock holds on a fast double Enter, and the blur save writes `tipz` once and not at all when text is unchanged. Blur also fires when the window loses focus; confirm that does not double-save.
2. **The `</body>` move.** The jsdom-parsed DOM before and after must be identical, script order unchanged, and the stray `</div></div>` must be left alone unless proven unneeded. A silent nesting change here would affect every modal after line 4755.
3. **Cleaner survival in the real browser.** The unit test uses DOMPurify 3.4.x; the site runs 3.0.5 from a CDN. Prove `data-keydown`, `data-blur`, `data-focus`, `data-id` survive on the live library, and that a hostile `on...=` is still removed.
4. **Dead-style removal (item 3) and tap-zone change (item 2) really are invisible or correct.** Full computed-style compare for the three SOP buttons (watch the removed `background` shorthand); the steppers must reach 48x48 without squeezing the number input in the narrow Cycle Counts card.
5. **Close-label normalisation.** No `data-click` token, class or id changed; labels that are not closes (`Back`, `Discard & Back`, `Stop Webcam`) are named correctly; the `✕` is gone; status strings like `CLOSED` and `SAVE_AND_CLOSE` are untouched; the `task-engine.js` `div` close controls keep working.

## Out-of-scope findings
- inventory-module.js:2673 hover handler inside a run-time template is still an inline attribute (the cleaner strips it, so nothing works) · Low · already folded into `chore/security-debt-b8` [Files: assets/js/inventory-module.js] → pending → 📌 Tracked in chore/security-debt-b8
- Two Project/Tag close "buttons" in task-engine.js are `div` elements with `position:absolute`, a duplicated `class` attribute (the second is ignored) and, at line 1498, no `data-click` token [Files: assets/js/task-engine.js] → pending → 📥 Logged to fix/app-shell-followups
- Alias row template builds attribute values and visible text from stored strings without HTML-escaping and relies on the cleaner; also the apostrophe escape in `data-sku` leaves a stray backslash. Prefer DOM building with `textContent` [Files: assets/js/system-app-core.js] → pending → 📌 Tracked in chore/security-debt-b8
- Alias SAVE button uses `SYNCING...` / `✅ SAVED` instead of the standard `Saving...` / `Saved!` [Files: assets/js/system-app-core.js] → pending → 📥 Logged to fix/app-shell-followups
- Two global error loggers exist (`window.onerror` in `system-app-core.js` and an `error` listener in `neogleamz-engine.js:36`); one error writes two log lines and the second still has no file name [Files: assets/js/neogleamz-engine.js, assets/js/system-app-core.js] → pending → 📥 Logged to fix/app-shell-followups
- Global `button { text-transform: uppercase }` and `.modal-close-btn { text-transform: uppercase !important }` draw every label in capitals, so the "Close" standard is not visible; decide whether the look should change [Files: index.html] → pending → 📥 Logged to fix/app-shell-followups
- TIPZ autosave on blur has no saved or failed indicator beyond an `alert` on error; and the tip row controls (20px delete button, tiny priority buttons) are below 48px on desktop [Files: assets/js/tipz-module.js] → pending → 📥 Logged to fix/app-shell-followups
- `<style>` blocks sit inside `<body>` (about lines 4807 and 6035) and the page `<div>` open/close balance is unchecked; report the balance from the Step B3 parse [Files: index.html] → pending → 📥 Logged to fix/app-shell-followups
- Cleaner config is tested with a newer DOMPurify (3.4.x dev dependency) than the page loads (3.0.5 CDN); consider aligning the test or the pin [Files: assets/js/neogleamz-engine.js, index.html] → pending → 📌 Tracked in chore/cdn-library-tidy

## Notes on timing
Two batches, disjoint files, run in parallel. Expected size: small (about 14 edits, 2 new test files). Master Reference and ledger updates go in one separate `chore(ledger)` commit after both batches pass validation.
