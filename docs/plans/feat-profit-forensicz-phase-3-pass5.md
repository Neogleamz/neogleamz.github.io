# PROFIT FORENSICZ Phase 3 - Batch 5 of 5 (the last): SAVED VIEWS panel, then close-out

Branch: `feat/profit-forensicz-phase-3` · Pass 5 (the fifth and final build batch for this task, written 2026-12-31) · Baselines (read-only, never edited): `docs/plans/feat-profit-forensicz-phase-3.md` (main plan), `-pass1.md` (design section D, scout rules, 4-state, UI mutex, Batch 5 replay rule, UI Topology, owner Q1 and Q3), `-pass4.md` (Batch 4, whose COMPARE PERIODS panel this batch copies) · ADR: `docs/architecture/statz-profit-forensicz.md` · Touch-point map: `scratch/feat-profit-forensicz-phase-3-map.md` · Security scout: `scratch/feat-profit-forensicz-phase-3-scout.md` (both are gitignored working notes; its 12 controls are binding and are carried below).
Line numbers come from the map, re-read in the working copy on 2026-12-31. **Only read-only database queries (SELECT on catalog views and three aggregate counts) were run for this plan; nothing was written, applied or deployed. No `.env` file was read.** Only aggregate facts about real data appear in this file.

## What this batch does (plain English)

- **Today** every time the owner wants the same view of PROFIT FORENSICZ again (for example "eBay orders that lost money in the last 90 days, sorted by net") the controls have to be set by hand, every time. The dialog always opens fresh, on purpose.
- **Batch 5 adds a SAVED VIEWS panel.** A new **Saved views** button sits in the Scope row next to **Compare periods**. It opens a panel where you type a name and press **Save view**; the current date range, search text, Red Flag, sort, group-by and lens are remembered under that name. Each saved view has **Apply** and **Delete** buttons. **Apply** sets the dialog exactly as if you had set those controls by hand.
- **Saved views stay in this browser only** (owner decision 2026-12-28). Nothing is sent to the database, no table is added, nothing about the sign-up path changes. A different browser or computer will not see them.
- **Nothing is restored automatically.** Opening PROFIT FORENSICZ (from a STATZ row, the month bars or ACTUAL NET) always starts fresh, as today. A view is only applied when you press **Apply**.
- **Nothing about any number moves.** Applying a view only sets the same controls the buttons already set. The proof is a test that applies a saved view and sets the same controls by hand and compares headline, tiles, order count and ledger rows, plus a live replay against the code at HEAD (0 moved orders, identical headline text).
- **Close-out (the second half of the batch):** the design document (ADR) records that Phase 3 is delivered batch by batch, records the owner's decision to keep the profit journal in the browser (DR-6: no `v_profit_journal` database view; revisit at about 5,000 orders or when a second consumer appears), refreshes the stale row counts and the stale description of what the browser stores, and the Master Reference gets the new panel in its blueprint plus corrected local-storage notes.

## Type (kits)

`[Type: ui]` plus the light part of the numbers kit (no money change at all). No backend, security or hardware kit work beyond the XSS and storage notes below.
- **ui kit:** frontend-design guidance stays inside CLAUDE.md UI standards and the Master Reference. Mermaid node planned (UI Topology). Playwright walkthrough at 1280 and 390 px, 48 px tap zones, no sideways page scroll, red **Close**, four states (Loading is not applicable, see below). A `/simulated-user` novice pass on the new panel.
- **numbers-lite:** no formula, helper or total is edited. The only proof needed is "apply equals hand-set" (a test) and the live replay (0 moved orders, identical headline text for the default scope). The PF module is a money file, so the module and test builder runs on **opus** (CLAUDE.md escalation rule), same as Batch 4.

## Global Constraints

- **Vanilla JS only**, `const` / `let` (no `var` in new code), no framework, **no new npm package or CDN library**, no new script tag, no inline handler. Web Bluetooth not relevant. No edge-function change.
- **Layout:** Flexbox only. The new panel is a `.pf-panel` (column flex card). Every button sits in a `.pf-actions` wrapper (48 px rule, never stretched across the card). The saved list is a flex column of rows that wrap, so at 390 px the buttons drop under the name and the page never scrolls sideways. No `position:absolute` hacks, no negative margins (the one existing `.pf-sr` screen-reader-only label class is reused for the name input's label). `#profitForensiczModal [hidden] { display: none !important; }` (`index.html:3747`) makes `hidden` safe on flex cards.
- **XSS (CLAUDE.md § DOM security; scout rules 1-3, 6, 9-12):** the panel is painted with `el()` (`profit-forensicz-module.js:1522`) and `textContent` only: no `innerHTML`, `insertAdjacentHTML`, `outerHTML`, `document.write`, no `safeHTML ? x : y`, no inline handlers, no `safeHTML` on stored text (it sanitizes but does not escape). A view name and the saved search text are browser-storage text and are treated as untrusted: they reach the page only through `textContent` and the value of `aria-label` set by `setAttribute` on nodes the module built. They never reach an attribute name, `id`, `class`, `style`, `data-click` token, selector, `for` or `name`. A view is addressed by an **integer index** (`data-pf-vidx`, `Number.isInteger` plus bounds check, like `data-pf-gidx`), never by name. Tokens are static literals: `click_pfViewsOpen`, `click_pfViewsClose`, `click_pfViewSave`, `click_pfViewApply`, `click_pfViewDelete`. No new `window.open`, `href` or `src`.
- **Stored data is untrusted (scout rules 4-6, 8):** load inside `try/catch`; require a plain object with `v === 1` and an array `views`; cap at 20 entries on load; build a **fresh** object per entry from allow-listed keys only (no `Object.assign`, no spread, `__proto__` / `constructor` / `prototype` never copied); every enum checked against the live frozen sets; custom dates by `isValidCustom`; search text through `normalizeQuery`; names cleaned and capped. A storage failure (blocked, full) never throws.
- **Separate storage key (scout rule 10):** `sk8lytz_forensicz_views_v1`, never `PREF_KEY` (`sk8lytz_forensicz_v1`), so a damaged views blob cannot reset the lens and sort preferences (a test pins it both ways).
- **4-state UX, UI mutex, zero-refresh, RLS, Close button:** see their sections. The panel's button text is exactly **Close**, red (`btn-red`), never an X glyph.
- **Naming-audit trap (`scripts/nomenclature-audit.js`):** no new code name, id, class, token, file or test title contains "Bridge", "Salez", "Salz" or "Nexl". New names: ids `pfViewsOpenBtn`, `pfViewsPanel`, `pfViewsTitle`, `pfViewsCloseBtn`, `pfViewName`, `pfViewSaveBtn`, `pfViewsList`; refs `views-*`; classes `pf-vlist`, `pf-vrow`, `pf-vtext` (component classes scoped under `#profitForensiczModal` in the existing PF style block, the same way `.pf-crumb` is; not generic utility classes). The markup, its lookups, its emitters (handlers) and the delegator cases are added together, and the trigger is reachable (the **Saved views** button is the only way in; reaching it is a walkthrough step).
- **Scope (CLAUDE.md § Scope):** browser storage only. Website tables read through the in-memory journal (`sales_ledger`, `sales_orders`) are unchanged. No SK8Lytz phone app object is read or changed and **the sign-up path is not touched**.
- **Static pins that must change with the new DOM and tokens** are listed with exact new numbers under Test-first (group D).
- **Branching and commits:** implementers do not commit. The dispatcher commits the code batch after validation (this plan file staged in that commit), then one separate `chore(ledger)` commit holds the Master Reference, ADR and Bucket List edits (the pre-commit hook forbids mixing ledger and code).
- **Boy Scout (feat branch, one item):** the Escape-ladder sentence in the Master Reference (PF prose at line 681) is stale since Batch 3; it is rewritten with the new ladder in the close-out.

## Design decisions (each has a default; the owner can override in the questions table)

### D-1 What a view captures

| Captured | Source | Stored as | Notes |
|---|---|---|---|
| Date range | `state.range` | one of `all, ytd, d90, d30, qtd, lq, custom` | Presets stay **relative**: "30 days" always means the 30 days before the day you apply it. Said in the panel's sub-line. |
| Custom dates | `state.from`, `state.to` | `YYYYMMDD` integers, only when range is `custom` and `isValidCustom` passes (otherwise range falls back to `all`, dates 0) | |
| Search text | `state.q` | `normalizeQuery()` text (max 80) | A search with a misspelled filter is saved as typed (D-3). |
| Red Flag | `state.flag` | `FLAG_SET` key or `null` | |
| Focus (sorted-by row) | `state.focus` | `FOCUS_SET` key or `null` | Kept only when the saved sort column equals that focus's column (same rule `click_pfSort` enforces); otherwise `null`. |
| Sort | `state.sort` | `{ key in SORT_SET, dir asc|desc }` | Invalid key or direction falls back to the lens's own default sort. |
| Group-by | `state.group` | `GROUP_SET` key | |
| Lens | `state.lens` | `LENS_SET` key | |

**Not captured:** the group drill (`gsel`: its key and label are database text, scout rule 6), the Compare periods mode and open state, the Tax by state open state, the X-Ray drawer, the Custom panel's open state. Saving while a drill is active still works; the confirmation line says "A drill-in row is not part of a saved view."

### D-2 Applying a view

`applySavedView(idx)` uses the same setters and checks as `applyResume` (`:2885-2908`), in this order, then repaints once:
1. Requires `ready()` (journal built). If not, fixed message "Wait for the profit journal to finish loading, then try again." and nothing changes.
2. `window.clearTimeout(searchTimer)` first (a pending 150 ms search must never overwrite the view), then `state.q = normalizeQuery(v.q)` and `refs.search.value = state.q` together (the input is the authority for `flushSearch`).
3. `state.range / from / to` from the view (already validated), `resetRangePanel()` (Custom panel closed, inputs cleared; the Custom button reopens it prefilled from state, as today).
4. `state.flag`, `state.focus`, `state.group`, `state.sort`, `state.lens`; `state.gsel = null` (drill reset like `click_pfGroup`). If the view's group is State and ship-to states are not loaded, call `refreshMissingShipStates(false)` exactly as `click_pfGroup` does.
5. Leave the Tax and Compare panels as they are (their renderers run inside `renderAll`); leave the X-Ray drawer alone (existing code closes it if its order left scope).
6. Close the SAVED VIEWS panel, `renderAll()`, then `setStatus('info', 'Applied saved view "<name>".', false)` (after `renderAll`, because `renderAll` clears an info status), focus back on the **Saved views** button.
7. **Applying does not write the global lens/sort preferences** (no `savePrefs`): applying is not a preference change, and the next fresh open must stay the same as today. A test pins that the preference key value is byte-identical before and after an apply.

### D-3 Saving
- **Invalid search clause at save time: save anyway.** The view is what is on screen; the existing hint line shows the problem again after Apply and Export CSV / Print P&L pause exactly as today. Refusing would add a second rule for the same situation.
- A pending typed search is applied first (`flushSearch()`, the same call Export and Print make), so the saved text is what the screen shows.
- **Name:** cleaned by `cleanViewName`: control characters, line and paragraph separators, zero-width and text-direction override marks removed; whitespace collapsed; trimmed; cut to **40** characters (by code point, never splitting an emoji); empty after cleaning is refused with "Type a name for the view first." Input has `maxlength="40"`.
- **Same name (case-insensitive) overwrites that view in place** (keeps its position) with no `confirm()`; the confirmation says so: `Saved "<name>" (replaced the view with that name).` Names are never keys: lists are addressed by index, duplicates that arrive through tampered storage stay as separate entries.
- **Limit 20 views.** Saving a new name at 20 is refused before the button runs: "You can keep up to 20 saved views. Delete one first, or save under an existing name to replace it." Overwriting at 20 is allowed.
- A failed browser write (blocked or full) shows "This browser could not store the view (storage is full or blocked). Nothing was saved." and leaves the list unchanged.

### D-4 The panel (copy of the COMPARE PERIODS pattern)
- **Placement:** button `pfViewsOpenBtn` ("Saved views", `btn-blue`, `aria-expanded`, `aria-controls="pfViewsPanel"`, `data-pf-ref="views-open"`) goes **inside the existing `.pf-actions` wrapper** of the Scope row (`index.html:4039-4041`), right after **Compare periods**. The panel `<section id="pfViewsPanel" class="pf-panel pf-views" hidden>` sits directly after the COMPARE PERIODS panel (`:4110`), above the lenses. The button toggles (second press closes, focus stays on the button); opening scrolls the panel into view (`block: 'nearest'`), focuses `#pfViewsTitle` (`tabindex="-1"`) and re-reads storage so the list is fresh.
- **Contents (top to bottom):** head with title `SAVED VIEWS`, sub-line, red **Close**; a `.pf-actions` form row with a screen-reader label "View name", `<input id="pfViewName" type="text" maxlength="40" autocomplete="off" spellcheck="false">` and the green **Save view** button (`pfViewSaveBtn`); a status line (`role="status"`, ref `views-msg`) for the last action; a state line (ref `views-state`) for the Empty and Error texts; the list `<ul id="pfViewsList" class="pf-vlist" data-pf-ref="views-list">`.
- **Sub-line (fixed text):** "Save the current date range, search, flag, sort, group and lens under a name, and bring them back with Apply. Views stay in this browser only. A drill-in row is not saved. Presets such as 30 days stay relative to the day you apply the view."
- **Each row** (`li.pf-vrow`): `div.pf-vtext` with the name in `<b>` and a one-line summary in `<small>` (built by the pure `savedViewSummary(v)` from frozen label maps plus the saved search text, for example `Last 30 days · Search: ch:ebay · Flag: Lost money · Group: Channel · Lens: Net Profit`, capped at 160 characters), then a `.pf-actions` with **Apply** (`btn-blue`, `data-click="click_pfViewApply"`) and **Delete** (`btn-red`, `data-click="click_pfViewDelete"`), each with `data-pf-vidx="<integer>"` and an `aria-label` ("Apply saved view <name>", "Delete saved view <name>", text only).
- **Escape ladder:** one new step in `stepBack` after the COMPARE PERIODS step and before TAX BY STATE (top to bottom on the page): close the panel, focus `pfViewsOpenBtn`. `hasStepBack` gains `|| !!state.viewsOpen` (the `cancel` fallback needs it; the Batch 3 trap). Full order: X-Ray, Custom range, COMPARE PERIODS, SAVED VIEWS, TAX BY STATE, drill, search text, dialog.
- **Enter** in the name box presses **Save view** (same path as a click), next to the existing Enter handlers in `onKeydown` (`:2989-2999`). Typing in the name box never triggers the dialog's `/`, `j`, `k` shortcuts (the existing `typing` guard covers INPUT).
- **State:** `freshState` gains `viewsOpen: false`. Module-level `viewsCache` (the list last read or written) and `viewsBusy` (a save or delete is running; clicks on Save, Apply and Delete are ignored meanwhile, which also stops a stale index). `resetViewsPanel()` on every dialog open: panel hidden, button collapsed, name box and messages cleared, `viewsBusy = false`. Nothing about the open state is stored.

### D-5 Pure pieces (module-level, exported as test seams on `window.ProfitForensicz`)
`VIEWS_KEY`, `VIEWS_MAX` (20), `VIEW_NAME_MAX` (40), `cleanViewName(raw)`, `sanitizeView(raw)` (fresh object with exactly the keys `name, range, from, to, q, flag, focus, group, lens, sort`, or `null`), `parseViewsBlob(text)` (array), `captureView(stateLike, name)` (routes through `sanitizeView`, drops `gsel`), `upsertView(list, view)` (pure: `{ list, replaced, full }`, never mutates its input), `savedViewSummary(v)`, `viewsPanelView(load)` (`{ kind: 'error' | 'empty' | 'success', text }`), `loadViews()` (`{ ok, views }`; `ok:false` only when storage access throws; a corrupt blob is `ok:true` with an empty list and the next save overwrites only the views key), `saveViews(list)` (boolean, never throws). Frozen `VIEW_TEXT` holds every fixed sentence.

## Review Focus (riskiest first)

1. **Apply must equal setting the controls by hand, and a pending search must never overwrite it.** Search text lives twice (state and the input) with a 150 ms timer. Proof: the apply-equals-hand-set tests (hand-picked plus 30 seeded random combinations) and the pending-search test; live replay at the end.
2. **Stored data is untrusted.** Tampered JSON, wrong types, prototype keys, over-cap lists, bad enums and bad dates must never throw, never create markup and never touch the lens/sort preferences. Proof: the tampering cases, the no-HTML-sink pins, the key-separation test.
3. **Static pins and delegator counts move together** (btn-red 4 to 5, close buttons 4 to 5, tokens 27 to 32, cases 28 to 33) and the Escape ladder now has four panels. Proof: updated self-check, Escape-order test, `cancel`-event test.
4. **Mutex and stale-index safety.** Save and Delete use `executeWithButtonAction`; checks happen before the mutex; a busy flag blocks a second click; delete and apply address a view by integer index with bounds checks. Proof: label-sequence, busy-guard, bad-index and storage-failure tests.
5. **Layout and honesty of the screen.** 48 px targets, no sideways scroll at 390 px, the panel never claims a view is saved when the browser refused, relative presets are explained. Proof: Playwright at 1280 and 390 px, storage-failure test, `/simulated-user` pass.

## 4-state UX

| State | When | What the user sees |
|---|---|---|
| Loading | **Not applicable.** `localStorage` is read synchronously, so the list is never "pending". The only waiting case is the profit journal rebuilding: **Apply** then shows the fixed note "Wait for the profit journal to finish loading, then try again." while **Save view** and **Delete** still work (they touch only browser storage). | |
| Error with fallback | Browser storage cannot be read (blocked or disabled) | "Saved views are not available in this browser (storage is blocked). Every other control still works." The name box, **Save view** and the list are hidden; **Close** works; nothing else in the dialog is affected. A failed write (full or blocked) is not this state: it shows the fixed "could not store" line and the list stays as it was. |
| Empty | storage readable, no (valid) views | "No saved views yet." plus the name box and **Save view**. A corrupt blob also lands here; the next save replaces only the views key. |
| Success | at least one view | The list with **Apply** and **Delete** per row. |

## UI mutex (`window.executeWithButtonAction`)

Saving and deleting write only to browser storage, but both use the mutex for double-click protection and consistent feedback (pass-1 rule):
- **Save view:** `executeWithButtonAction('pfViewSaveBtn', 'Saving...', 'Saved!', run)` giving **Save view** then **Saving...** then **Saved!**. Name check and the 20-view check happen **before** the mutex (so a refusal never shows "Saved!"); a failed storage write **throws** inside `run` so the button shows the error state and the fixed message appears.
- **Delete:** `executeWithButtonAction(buttonElement, 'Deleting...', 'Deleted!', run)` (the helper accepts an element, and Delete buttons have no id; the label is `Delete` then **Deleting...** then **Deleted!**). The row is re-rendered right after, so the confirmation the user actually keeps is the status line `Deleted "<name>".` and the row disappearing. Focus moves to the panel title because the pressed button no longer exists.
- **Apply** is a plain read of memory; it only changes what is shown, so it uses no mutex. Both mutex calls are `typeof`-guarded (fall back to running directly), as `click_pfExportCsv` does.

## Zero-refresh

After a save or delete the list is repainted at once by `renderViewsPanel()` (and the name box is cleared after a save). After an apply, `renderAll()` (`profit-forensicz-module.js:2782-2804`) repaints headline, scope row, crumbs, lenses, walk, flags, pivot, Tax panel, Compare panel and ledger; the SAVED VIEWS panel itself does not depend on the data, so `renderAll` does not call it. Render functions to re-invoke: `renderViewsPanel()` after save, delete and open; `renderAll()` after apply.

## Security (XSS + RLS)

- **Row security:** not applicable. No table, policy, column or right changes and **no database request is made** by this batch (saved views never leave the browser). Admin-only access to `sales_ledger` and `sales_orders` is untouched.
- **XSS gate:** `node scripts/xss-audit.js` baseline today is 2 advisory findings in `qa-dashboard.html` (outside these files) and 0 in the target files; it must stay exactly that. Manual read of every changed sink in `git diff` (SAFE / GUARDED / UNGUARDED), including the blind spots (multi-line ternaries, `${}` inside attributes, unguarded `href` / `src` / `window.open`). Print P&L and Copy summary are not changed and do not include view names; the saved search text reaches Print only after becoming `state.q`, which `buildPrintBody` already escapes through `el()`.
- **Public-repo wording:** this batch fixes no weakness; the plan, tests and docs describe only the finished design.

## Database Changes

None. No table, column, policy, routine or right is added or changed; no migration file; no `docs/plans/<slug>_ROLLBACK.sql` (code rollback is a `git revert` of the batch commit). Master Reference `## Database Schemas` needs no edit. Objects read at run time, all **WEBSITE**: `sales_ledger`, `sales_orders` (through the in-memory journal only). Nothing belonging to the SK8Lytz phone app is read or changed. Read-only counts taken for the ADR text on 2026-12-31: 94 ledger lines, 84 distinct orders, 84 `sales_orders` header rows.

## Test-first steps (named failing cases; written red before any code)

Anchors are the 2026-12-31 working copy of `tests/profit-journal.test.js` (5,433 lines: static self-check `:597-697`, `moduleFnSrc` `:4365`, Batch 4 dialog describe `:5088-5143` with helpers `typeSearch`, `keydown`, `open`, `range`, `q`, `qa`, `ref`). New pure cases go in a new `describe` after the Batch 4 pure blocks; dialog cases go in a new `describe` placed after the Batch 4 dialog block, with the same `beforeEach` (fake timers, `jest.setSystemTime(new Date(2026, 2, 25, 12))`, `localStorage.clear()`, `seedShipStates(P2_STATES)`, `cmpRows4()` seeded store). Storage failures use `jest.spyOn(window.Storage.prototype, 'getItem' | 'setItem')` restored in `afterEach` (pattern of the malformed-storage tests at `:891-896`). All cases are written to fail first (the helpers do not exist yet).

**A. `describe('Phase 3 Batch 5: saved view cleaning, validation and capture (pure)')`** (uses `PF.cleanViewName`, `sanitizeView`, `parseViewsBlob`, `captureView`, `upsertView`, `savedViewSummary`, `VIEWS_KEY`, `VIEWS_MAX`, `VIEW_NAME_MAX`)
1. *name cleaning:* trims; collapses runs of whitespace; strips C0/C1 control characters, U+2028/2029, zero-width and text-direction marks; cuts to 40 by code point without leaving a lone surrogate (an emoji at the cut); non-strings, empty and control-only names give `''`.
2. *good view round trip:* a valid view comes back deep-equal to the expected fresh object with exactly the ten own keys; the result is a new object (not the input); mutating the input afterwards does not change it.
3. *bad enums fall back, never throw:* unknown lens gives `net`; range `all`; group `none`; flag and focus `null`; sort key or direction invalid gives that lens's own default sort (`net asc`, `gross desc`, `cogs asc`); a non-object `sort` too.
4. *focus/sort consistency:* focus kept only when `sort.key === FOCUS_COL[focus]` (focus `fees` with sort key `fees` kept; focus `fees` with sort key `date` becomes `null`).
5. *custom dates:* valid `from`/`to` kept with range `custom`; an impossible date (20260230), reversed pair, strings, floats, `NaN`, `Infinity`, missing values or years outside 2000-2100 give range `all` with dates 0; a non-custom range always has `from: 0, to: 0` even if numbers were supplied.
6. *search text:* non-string gives `''`; a long mixed-case padded string comes back through `normalizeQuery` (lowercase, collapsed, 80 cap); `<img src=x onerror=1>` stays inert text.
7. *tampered blobs return `[]`:* not JSON, `null`, `[]`, `"x"`, `{}`, `{v:2,views:[]}`, `{v:1,views:{}}`, `{v:1,views:"x"}`; entries that are `null`, arrays, numbers, strings or have no usable name are dropped while good neighbours survive; a blob containing `__proto__`, `constructor` and `prototype` keys (at blob and entry level) leaves `Object.prototype` clean (`({}).polluted` undefined) and every result has exactly the ten allowed keys; a view literally named `__proto__` is an ordinary string.
8. *cap and upsert:* a blob with 25 valid views loads 20; `upsertView` of a new name at 20 returns `{ full: true }` with the list unchanged; a same-name save at 20 is allowed; same name in a different case replaces in place (position kept, `replaced: true`); a new name appends; the input list (frozen in the test) is never mutated; two stored entries with the same name both survive load.
9. *capture:* `captureView(st, 'x')` drops `gsel`, stores custom dates only when valid, normalizes `q`, and `sanitizeView(captureView(st, 'x'))` deep-equals `captureView(st, 'x')` for 100 seeded random states (`mulberry32`, `:375`).
10. *summary text:* constant labels plus the saved search text; custom shows both dates as `YYYY-MM-DD`; always at most 160 characters; never contains `undefined` or `NaN`.

**B. `describe('Phase 3 Batch 5: saved view storage (jsdom localStorage)')`** (uses `PF.loadViews`, `PF.saveViews`)
11. empty storage gives `{ ok: true, views: [] }`; a corrupt blob gives `{ ok: true, views: [] }`; `saveViews` writes exactly `{"v":1,"views":[...]}` under `sk8lytz_forensicz_views_v1`; `VIEWS_KEY` differs from the preference key and appears once in the module source.
12. `getItem` throwing gives `{ ok: false, views: [] }` without an exception; `setItem` throwing makes `saveViews` return `false` without an exception.
13. *key separation:* with a corrupt or oversized views blob stored, opening the dialog still applies the stored lens and sort from `sk8lytz_forensicz_v1` (the stored lens tile is selected); writing views never changes the preference key's text; changing the lens (a preference write) never changes the views key's text.

**C. `describe('Phase 3 Batch 5: SAVED VIEWS panel (dialog, four states, zero-refresh, Escape ladder)')`**
14. *closed by default and toggling:* hidden, `aria-expanded="false"`, button text exactly `Saved views`, sitting in the same `.pf-actions` as **Compare periods**; opens through the real delegator, title focused; second press collapses and keeps focus on the button; reopening the dialog starts closed with an empty name box. **No auto-restore:** with a saved view in storage, a fresh open (also from the STATZ launch shape `range: 'all'` plus `month:` query) shows the default scope; the stored view is not applied.
15. *states:* storage empty shows exactly "No saved views yet." with the form visible; with views shows the list; `getItem` throwing shows the fixed Error text, hides form and list, and **Close** still works; a corrupt blob shows Empty.
16. *save:* through the real delegator: label sequence **Save view** then **Saving...** then **Saved!** then back (fake timers advance 60 ms then 1,000 ms; the test installs a recording stand-in for `window.executeWithButtonAction` if the harness has not mounted the real one, and asserts the call arguments `'pfViewSaveBtn'`, `'Saving...'`, `'Saved!'`); the stored view equals the controls set by hand (range, custom dates, search, flag, sort, group, lens); the list repaints immediately and the name box clears; status `Saved "<name>".`; the dialog's state and the preference key are unchanged.
17. *save rules:* empty, whitespace-only and control-only names show "Type a name for the view first." and store nothing and never call the mutex; a 41-character name is cut to 40; the same name in another case replaces in place and says so; the 21st new name is refused with the fixed full message before the mutex; overwrite at 20 works; a search typed inside the 150 ms window is included (flush); a search with a misspelled filter is saved as typed and, after Apply, the hint shows and Export CSV pauses as before; a drill-in present at save time is not saved and the message adds the fixed drill note; `setItem` throwing shows the fixed "could not store" line, the button shows its error state, and the list is unchanged.
18. ***apply equals hand-set (the numbers proof):*** for 12 hand-picked and 30 seeded random combinations (range including a Custom window, search, flag, focus, group, lens, sort): set the controls by hand through the real handlers (`click_pfRange`, `click_pfRangeApply`, typing, `click_pfFlag`, `click_pfFocus`, `click_pfGroup`, `click_pfLens`, `click_pfSort`), take a snapshot (headline text, the five tile values and notes, count line, crumbs text, pivot rows text, the first 30 ledger rows' text in order, aria-pressed of every range and group button, selected lens, hint visibility); save the view; reset (Clear all, group none, other lens); **Apply** the view through its real button; the second snapshot must be identical. Also run it with a view written **directly into storage** as plain JSON (the load path) against the same hand-set controls.
19. *apply details:* a search typed but not yet applied (timer pending) is replaced by the view's text and stays replaced after the timers run; the search box value equals the view text and a following Export or Print does not change the scope; a drill is cleared; the Custom panel closes and its inputs clear; with COMPARE PERIODS open, applying a YTD view repaints it for YTD; TAX BY STATE stays open and repaints; the preference key's stored text is byte-identical before and after; the panel closes, focus returns to **Saved views**, and the status bar says `Applied saved view "<name>".`; a view with group State triggers the ship-to state read like the group button does; with the journal not ready the fixed wait note shows and the scope is unchanged.
20. *delete:* **Delete** through the real delegator: label **Deleting...** then **Deleted!**; the list repaints without the row and the others keep their order; focus lands on the panel title; two views with the same (tampered) name delete independently by index; `data-pf-vidx` values that are missing, negative, fractional, `NaN`, text or out of range are ignored (nothing changes, nothing throws); a second click while one is running is ignored; `setItem` throwing leaves the list as it was and shows the fixed message.
21. *stored text stays text:* with names and search text such as `<img src=x onerror=alert(1)>`, `"><script>x</script>` and `' onmouseover='x`: each name appears via `textContent` exactly as stored; the list contains no `img`, `script`, `form` or `a` element; no attribute value other than `aria-label` contains the text; every `data-pf-vidx` is digits only; every Apply/Delete `data-click` is exactly one of the two fixed tokens; `aria-label` equals the constant prefix plus the name.
22. *Close and Escape ladder:* **Close** is red with text exactly `Close`, hides the panel and returns focus to **Saved views**; Escape with only the panel open closes only the panel (dialog stays open) and a second Escape closes the dialog; the same through the `cancel` event (`hasStepBack` is true with only this panel open); with the Custom panel, COMPARE PERIODS, SAVED VIEWS and TAX BY STATE all open the order is Custom, Compare, Saved views, Tax, drill, search text, dialog.
23. *keyboard:* Enter in the name box presses **Save view** (one save, not two); Enter elsewhere is unaffected; typing `j`, `k` and `/` in the name box does not move ledger rows or jump to search.
24. *persistence and isolation:* views survive closing and reopening the dialog (list present on next open); Print P&L output and Copy summary text do not contain any view name; `buildPrintBody` and `click_pfCopySummary` sources do not mention views (static check).

**D. Static pins to update in the existing self-check (`tests/profit-journal.test.js:629-697`), exact new numbers**
25. `:636` red buttons in the PF block: **5** (was 4: dialog Close, Close X-Ray, Tax Close, Compare Close, now Saved views Close). `:633` templates stay **4** (the list is built with `el()`; no new template).
26. `:641-642` close-button regex becomes `/<button[^>]*click_pf(?:Tax|Compare|Views)?Close(?:Xray)?"[^>]*>[^<]*<\/button>/g` with **5** matches, each `Close` or `Close X-Ray` and `btn-red`.
27. New markup pins: ids `pfViewsPanel`, `pfViewsTitle`, `pfViewsOpenBtn`, `pfViewsCloseBtn`, `pfViewName`, `pfViewSaveBtn`, `pfViewsList` each appear exactly once; `pfViewsOpenBtn`, `pfViewsCloseBtn`, `pfViewSaveBtn` have a `.pf-actions` parent; `pfViewsTitle` has `tabindex="-1"`; `pfViewsOpenBtn` has `aria-controls="pfViewsPanel"` and `data-pf-ref="views-open"`; `pfViewName` is `type="text"`, `maxlength="40"`, has a `<label for>`; `pfViewsList` is a `<ul>`; the module sets `data-pf-vidx` only as `setAttribute('data-pf-vidx', String(i))` (pin by regex on the `setAttribute('data-pf-vidx'` occurrences) and every `setAttribute('data-click', ...)` in the module has a quoted literal argument (none takes a variable); the new CSS rules are ID-prefixed (`#profitForensiczModal .pf-vrow {...}`).
28. `:682` token lower bound **>= 32** (was 27); require `click_pfViewsOpen`, `click_pfViewsClose`, `click_pfViewSave`, `click_pfViewApply`, `click_pfViewDelete` in the token set (the last two come from the module's quoted literals, which the existing pin already harvests); every token still has a delegator case and a `window` function.
29. `:693-694` delegator cases: **33** total (**32** click + 1 input; was 28), `new Set(cases).size` 33; add the argument pins: `click_pfViewApply` and `click_pfViewDelete` pass the clicked element (`...window.click_pfViewApply(el);`, same shape as `:696`); the other three pass nothing.
30. `:698-715` HTML-sink pins: add `renderViewsPanel`, `cleanViewName`, `sanitizeView`, `parseViewsBlob`, `captureView`, `upsertView`, `savedViewSummary`, `viewsPanelView`, `loadViews`, `saveViews`, `saveCurrentView`, `applySavedView`, `deleteSavedView`, `resetViewsPanel`, `closeViewsPanel` to the no-`innerHTML` / `insertAdjacentHTML` / `outerHTML` / `document.write` / `safeHTML` list; `renderViewsPanel` must contain `textContent`; `sanitizeView` and `parseViewsBlob` contain no `Object.assign` and no spread; none of the new functions passes a stored name to `querySelector`, `querySelectorAll` or `getElementById`.
31. The `data-pf-ref` uniqueness test (`:2650-2660` area) and `tests/order-postage-entry.test.js` id-once checks stay green with the new refs and ids.

**Verify (red first):** `npx jest tests/profit-journal.test.js` fails for cases 1-31 before Step 2 and is all green after Steps 2 to 4; every untouched case stays green throughout. Then the full `npm test` (baseline recorded in Step 0; the ledger note after Batch 4 says 3,626 tests).

## Files Touched

Parallel safety for `/bucketlist` batch grouping: Groups A, B and C are disjoint (different files); D is documentation done by the dispatcher after the code commit.

| Group | File | Change |
|---|---|---|
| A (ui + numbers-lite, builder **opus**, money file) | `assets/js/profit-forensicz-module.js` | Constants and `VIEW_TEXT`; pure helpers (`cleanViewName`, `sanitizeView`, `parseViewsBlob`, `captureView`, `upsertView`, `savedViewSummary`, `viewsPanelView`); `loadViews`, `saveViews`; `renderViewsPanel`, `resetViewsPanel`, `closeViewsPanel`, `setViewsMsg`; `saveCurrentView`, `applySavedView`, `deleteSavedView`; five handlers; `freshState` (`viewsOpen`); `openProfitForensicz` (reset call); `stepBack` / `hasStepBack`; `onKeydown` (Enter in the name box); test seams in `window.ProfitForensicz`. No existing formula or helper is edited. |
| A | `tests/profit-journal.test.js` | Cases 1-31 (new describes plus the updated static self-check) |
| B (ui, builder sonnet) | `index.html` | PF block only (`PF:BEGIN` to `PF:END`): button added inside the existing Scope-row `.pf-actions` (`:4039-4041`), new `pfViewsPanel` section after the COMPARE PERIODS panel (`:4110`), four CSS rules beside `:3810` |
| C (ui, builder sonnet) | `assets/js/system-event-delegator.js` | Five guarded cases after `click_pfCompareMode` (`:1652-1654`); extend the header comment: a view name never rides a token |
| Code commit (docs) | `docs/plans/feat-profit-forensicz-phase-3-pass5.md` | This plan (staged in the code commit) |
| D (dispatcher, separate `chore(ledger)` commit) | `tools/SK8Lytz_App_Master_Reference.md`, `docs/architecture/statz-profit-forensicz.md`, `tools/SK8Lytz_Bucket_List.md` | Mermaid node, local-storage rows, PF prose; ADR close-out; close this batch's token |
| Scratch only (never committed) | `scratch/pf5-replay/*`, `scratch/pf5-before.json`, `scratch/pf5-after.json`, `scratch/walkthrough/feat-profit-forensicz-phase-3-b5-<n>.png` | Replay, snapshots, screenshots |

**Frozen contract between groups (so A, B and C agree):**

| Kind | Names |
|---|---|
| Ids | `pfViewsOpenBtn`, `pfViewsPanel`, `pfViewsTitle`, `pfViewsCloseBtn`, `pfViewName`, `pfViewSaveBtn`, `pfViewsList` |
| `data-pf-ref` | `views-open`, `views-panel`, `views-form`, `views-name`, `views-save`, `views-msg`, `views-state`, `views-list` |
| Tokens | `click_pfViewsOpen`, `click_pfViewsClose`, `click_pfViewSave` (no argument); `click_pfViewApply`, `click_pfViewDelete` (the clicked element is passed; attribute `data-pf-vidx` = non-negative integer) |
| Classes (new, scoped) | `pf-views` (on the panel, no rule needed), `pf-vlist`, `pf-vrow`, `pf-vtext` |
| Seams on `window.ProfitForensicz` | `VIEWS_KEY`, `VIEWS_MAX`, `VIEW_NAME_MAX`, `cleanViewName`, `sanitizeView`, `parseViewsBlob`, `captureView`, `upsertView`, `savedViewSummary`, `viewsPanelView`, `loadViews`, `saveViews` |

**Not touched:** `assets/js/neogleamz-engine.js`, `assets/js/system-app-core.js` (the mutex helper is only called), `supabase/*` (no migration, no edge function), `assets/js/analytics-module.js`, `assets/js/kpi-reports-module.js` (launchers stay fresh), `tests/csp-policy.test.js` (no script added), every SK8Lytz phone app object.

## Implementation Steps

Implementers do not commit. Never use `sed -i` (CRLF files); use the Edit tool or a node script. Re-read each file before editing; edit bottom-up so line numbers stay valid.

### Step 0 - Pre-flight (Claude, read-only, before any code)
1. `git status` clean on `feat/profit-forensicz-phase-3`; `git fetch origin main` and `git merge origin/main` if main moved; `npx jest` baseline count recorded (expect green).
2. `mcp__supabase__execute_sql` (SELECT only): `sales_ledger` row count, distinct `order_id` count and `sales_orders` row count. These numbers go into the ADR text (2026-12-31 reading: 94 / 84 / 84; use whatever the fresh query returns).
3. **Before snapshot (Playwright; the owner logs in; never type credentials; screenshots only under `scratch/`; delete any capture showing autofilled text):** use the owner's Live Server if running (`curl.exe -sI http://127.0.0.1:5500/`); never stop it. For All time, YTD, 30 days and Last quarter record the headline sentence, the five lens tile values and the walk's Net row into `scratch/pf5-before.json`.
4. Export the replay inputs with SELECT only into `scratch/pf5-replay/` (reuse the field list from `scratch/pf4-replay/`; no names, addresses, e-mails or phone data).

### Step 1 - Tests first (expect red)
Write cases 1-31 exactly as named above in `tests/profit-journal.test.js`. Run `npx jest tests/profit-journal.test.js`; show the new cases red and every untouched case green. (Group D goes red the moment its expectations change, which is the intended red.)

### Step 2 - Group A: `assets/js/profit-forensicz-module.js` (opus; after the tests are red)
Bottom-up, with the map's anchors:
1. **Exports (`window.ProfitForensicz`, `:3814-3865`):** add the seams from the contract table under a "Phase 3 Batch 5 test seams" comment (pure functions, frozen constants, and the two storage helpers).
2. **Keyboard (`onKeydown`, `:2975`):** next to the other Enter handlers (`:2989-2999`) add Enter in `refs['views-name']` pressing `refs['views-save']` (`e.preventDefault()`, `.click()`).
3. **Escape ladder (`stepBack` `:2930`, `hasStepBack` `:2960`):** after `if (state.cmpOpen) {...}` (`:2940`) add `if (state.viewsOpen) { closeViewsPanel(); return; }`; `hasStepBack` gains `|| !!state.viewsOpen`; update the ladder comment above `stepBack`.
4. **Open (`openProfitForensicz`, `:3113`):** call `resetViewsPanel()` right after `resetComparePanel()`.
5. **Handlers (after `click_pfCompareMode`, `:3304-3311`):** `click_pfViewsOpen` (toggle: second press closes via `closeViewsPanel`; opening needs `ready()`, sets `state.viewsOpen = true`, re-reads storage into `viewsCache`, `renderViewsPanel()`, scrolls into view, focuses `#pfViewsTitle`); `click_pfViewsClose` (works with or without a journal); `click_pfViewSave` (ignored while `viewsBusy`; validate name and the 20-view limit first, then the guarded mutex around the write); `click_pfViewApply(el_)` and `click_pfViewDelete(el_)` (index through `parseIdx` and a bounds check against `viewsCache`; ignored while `viewsBusy`). Keep the logic in the named functions `saveCurrentView`, `applySavedView`, `deleteSavedView` so the sink pins can read their source.
6. **Render and reset (new, next to `renderComparePanel`, `:2324-2392`):** `renderViewsPanel()` (closed: set `hidden`, `aria-expanded="false"`, return; open: apply `viewsPanelView(...)`: Error hides form and list and shows the fixed text; Empty shows the text and the form; Success builds `li.pf-vrow` rows with `el()`, `replaceChildren` of a `DocumentFragment`, `textContent` for name and summary, `setAttribute('data-pf-vidx', String(i))`, literal `data-click` tokens, `aria-label` text), `setViewsMsg(text)`, `resetViewsPanel()` (hidden, collapsed, name box and messages cleared, `viewsBusy = false`), `closeViewsPanel()` (sets `state.viewsOpen = false`, repaints, focuses `refs['views-open']`).
7. **Storage and pure functions (next to `loadPrefs` / `savePrefs`, `:1349-1364`):** constants after `PREF_KEY` (`:32`); `VIEW_TEXT`; `cleanViewName`, `sanitizeView`, `parseViewsBlob`, `captureView`, `upsertView`, `savedViewSummary`, `viewsPanelView`, `loadViews`, `saveViews`. JSDoc `@param` / `@returns` on each. `sanitizeView` reads only named properties and builds the result literal field by field.
8. **State (`freshState`, `:1412-1417`):** add `viewsOpen: false`; module-level `let viewsCache = []`, `let viewsBusy = false` beside the other dialog variables (`:1370-1391`).
9. Do not change any other existing function. No prefs change.
Verify: `npx jest tests/profit-journal.test.js` (the dialog cases go green only after Steps 3 and 4 land; run Steps 2-4 together first); `npx eslint assets/js/profit-forensicz-module.js`; `git diff -U0 assets/js/profit-forensicz-module.js` shows added lines plus only the small edits in `freshState`, `openProfitForensicz`, `stepBack`, `hasStepBack`, `onKeydown` and the export list.

### Step 3 - Group C: `assets/js/system-event-delegator.js` (sonnet)
After `click_pfCompareMode` (`:1652-1654`) add, in the existing guarded one-line pattern: `click_pfViewsOpen`, `click_pfViewsClose`, `click_pfViewSave` (no argument), `click_pfViewApply` and `click_pfViewDelete` (pass `el`). Extend the PF header comment (`:1573`) with "no view name".
Verify: `npx jest tests/profit-journal.test.js tests/csp-policy.test.js`; `npx eslint assets/js/system-event-delegator.js`.

### Step 4 - Group B: `index.html` PF block only (sonnet)
- **Scope row:** inside the existing `<div class="pf-actions">` (`:4039-4041`), after the Compare periods button, add `<button id="pfViewsOpenBtn" type="button" class="btn-blue" data-pf-ref="views-open" data-click="click_pfViewsOpen" aria-expanded="false" aria-controls="pfViewsPanel">Saved views</button>`.
- **Panel:** after the COMPARE PERIODS section (`:4110`), before the lenses (`:4112`):
  `<section id="pfViewsPanel" class="pf-panel pf-views" data-pf-ref="views-panel" aria-labelledby="pfViewsTitle" hidden>` containing: `.pf-panel-head` (title `<h3 id="pfViewsTitle" class="pf-panel-title" tabindex="-1">SAVED VIEWS</h3>`, `.pf-panel-sub` with the D-4 sentence, `<div class="pf-actions"><button id="pfViewsCloseBtn" type="button" class="btn-red" data-click="click_pfViewsClose">Close</button></div>`); `<div class="pf-actions" data-pf-ref="views-form"><label class="pf-sr" for="pfViewName">View name</label><input id="pfViewName" type="text" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Name this view, for example eBay losses last 90 days" data-pf-ref="views-name"><button id="pfViewSaveBtn" type="button" class="btn-green" data-pf-ref="views-save" data-click="click_pfViewSave">Save view</button></div>`; `<p class="pf-pmsg" role="status" data-pf-ref="views-msg" hidden></p>`; `<p class="pf-pmsg" data-pf-ref="views-state" hidden></p>`; `<ul id="pfViewsList" class="pf-vlist" data-pf-ref="views-list" aria-label="Saved views"></ul>`.
- **CSS (four ID-prefixed rules beside `:3810`, no inline `style=`):** `#pfViewName` (copy of the `#pfSearch` rule at `:3776`: `flex: 1 1 260px; min-width: 0; min-height: 48px`, border, background, colour, 13px text); `.pf-vlist` (flex column, gap 8px, no bullets, no margin or padding); `.pf-vrow` (flex, wrap, `align-items: center`, `justify-content: space-between`, gap, padding, 1px border, radius 10px, container background); `.pf-vtext` (flex column, `flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere`) with a `small` colour rule using `--text-muted`.
- The "Search filters" help text is not changed.
Verify: `npx jest tests/profit-journal.test.js tests/order-postage-entry.test.js tests/statz-pane.test.js tests/csp-policy.test.js`; `node scripts/xss-audit.js`.

### Step 5 - Gate (dispatcher, after Steps 2-4)
- `npm test` (all green; baseline plus the new cases; report the new total) and `npx eslint .` (0 errors, 0 warnings).
- `node scripts/xss-audit.js`: still exactly the 2 advisory findings outside these files; manual read of every changed sink. `node scripts/nomenclature-audit.js --warn`: no NEW finding.
- `git diff` read: no change under `supabase/`, none in the engine, `buildPrintBody` and `click_pfCopySummary` untouched, no `innerHTML` in the new PF code.
- Validation swarm in one message (xss-validator, test-lint-runner, test-guide-generator, and the public-wording `diff-reviewer` over every file the batch commits); fix every finding and re-run.

### Step 6 - Live replay and numbers check (numbers-lite; read-only; all under `scratch/pf5-replay/`)
Copy `scratch/pf4-replay/replay-b4.js` to `replay-b5.js`. Old code from `git show HEAD:assets/js/profit-forensicz-module.js`, new code from the working copy, two `vm` contexts, same stubs, same fresh export from Step 0.
1. **Nothing moved (pass rule: 0 moved orders):** for every order `cents`, `taxCollectedCents`, flags and `unitsKept` are identical old versus new; for each range key (all, ytd, d90, d30, qtd, lq, one custom window) times 6 queries (none, `ch:ebay`, `net:<0`, `state:tx`, a flag, a Channel drill) at injected `now` dates 2026-12-31, 2026-03-25, 2026-06-30 and 2028-02-29, `summarizeOrders` totals, all five `lensValues` strings and the `headlineParts` sentence are identical. Print counts only: orders compared, scopes compared, moved orders (must be 0), differing strings (must be 0).
2. **A saved view cannot change the scope:** for 60 seeded random controls (range, custom window, query from a list of legal forms, flag, focus, group, lens, sort), `resolveScope` plus `summarizeOrders` on the live journal from the raw controls equals the same on the controls rebuilt from `sanitizeView(captureView(...))`. Differences: none.
3. **Screen check (Playwright, owner logged in, local only):** after Step 4 reload, record the same numbers as Step 0 into `scratch/pf5-after.json`: identical to `pf5-before.json` (default scope, nothing applied). Then for three real saved views, compare hand-set against **Apply** on headline, tiles, count line and the first five ledger rows: identical.

### Step 7 - Walkthrough (Claude, Playwright; owner logs in themselves)
Local app only (the owner's Live Server); never mutate on the live site. Screenshots at 1280 and 390 px under `scratch/walkthrough/feat-profit-forensicz-phase-3-b5-<n>.png`. Expect exactly one console violation (the Live Server's injected script) and **no `supabase.co` request caused by this panel**. Tag legend: **[READ-ONLY]** touches nothing; **[BROWSER-STORAGE WRITE]** writes only this browser's `localStorage` (not the database) and is undone by the Delete step; there is **no [WRITES DB] step**.
1. **[READ-ONLY]** REVENUEZ hub, STATZ pane, click a KPI row to open PROFIT FORENSICZ. The Scope row shows **Compare periods** and **Saved views** side by side, each at least 48 px tall with a visible border; at 1280 and 390 px they wrap without overlap; `document.scrollingElement.scrollWidth` does not exceed the viewport at 390 px.
2. **[READ-ONLY]** Press **Saved views**: panel opens under COMPARE PERIODS, button reads expanded, title focused, "No saved views yet." shows with the name box and **Save view**. Press the button again: it collapses.
3. **[BROWSER-STORAGE WRITE]** Set **90 days**, type `ch:ebay`, group by **Channel**, pick the **Gross** lens; open the panel, name it "eBay 90d", press **Save view**: label shows Saving... then Saved!, the row appears at once with its summary line, the box clears.
4. **[BROWSER-STORAGE WRITE]** Press **Clear all**, switch to another lens and range; open the panel and press **Apply** on "eBay 90d": the panel closes, focus returns to **Saved views**, the status bar says `Applied saved view "eBay 90d".`, and headline, tiles, crumbs, group buttons and ledger match the hand-set screen from step 3.
5. **[BROWSER-STORAGE WRITE]** Save a second view named "EBAY 90D": it replaces the first (message says so) instead of adding a row. Save a Custom range view and apply it; type some search text and, before the half second passes, press **Apply**: the view's text wins and stays.
6. **[READ-ONLY]** Close the dialog and reopen it from a STATZ row: it opens fresh (All time, no search), proving no auto-restore; the saved views are still listed in the panel.
7. **[READ-ONLY]** Escape order with Custom, Compare periods, Saved views and Tax by state all open: each Escape closes one panel (Custom, Compare, Saved views, Tax), then drill, search text, dialog. Press the red **Close**: focus returns to **Saved views**.
8. **[BROWSER-STORAGE WRITE]** Press **Delete** on each test view: the row disappears, the status line says `Deleted "<name>".`, focus lands on the panel title, the list reaches "No saved views yet." (leaves the browser clean).
9. **[READ-ONLY]** At 390 px repeat steps 2-3 visually: rows wrap (name above, **Apply** and **Delete** below), no sideways page scroll, every control at least 48 px.
10. **[READ-ONLY]** `/simulated-user` novice pass on the panel (can a first-time user find the button, understand that views stay in this browser and that "30 days" stays relative); findings are reported, not fixed here unless they are bugs.
11. **[READ-ONLY DB]** Database check (Claude, read-only MCP): the three counts from Step 0 are unchanged and no write happened (the panel makes no request).
Owner-only [WRITES DB] steps: none. Owner's turn after this: open the dialog on their own browser, save one real view, apply it, and confirm it is the screen they expect.

### Step 8 - Close-out documents (separate `chore(ledger)` commit; run the ledger hydration gate first: `git fetch origin main`, `git merge origin/main`, re-read the ledger)
Done by the dispatcher **after** the code commit so the Batch 5 sha can be quoted; edit text with `String.replace(a, () => b)` in a node script and detect CRLF (see the node-patch memory).

**ADR `docs/architecture/statz-profit-forensicz.md`** (anchors as of 2026-12-31):
1. **Status line `:3`:** "Phase 0, Phase 1, Phase 2 and Phase 3 delivered (Phase 3 on 2026-12-28 to 2026-12-31, branch `feat/profit-forensicz-phase-3`, see §4.6); no phase is open". Keep the owner-question note about §4.2 items not marked resolved.
2. **Row counts:** `:27` and `:194` describe a dated snapshot with a byte-exact receipt (md5 of those 91 rows), so keep the numbers and add "(snapshot of 2026-12-23; on 2026-12-31 the live ledger holds <fresh> lines across <fresh> orders)". Diagram label `:85` is refreshed to the live counts. DR-6 text uses the live counts too.
3. **Persistence paragraph `:251`:** replace with what the code stores: `sk8lytz_forensicz_v1` holds `{ v: 1, lens, sort }` only (lens and sort preferences); the earlier idea of storing group-by and a "Restore last view" offer was never built and is dropped; saved views live under the separate key `sk8lytz_forensicz_views_v1` (Batch 5, at most 20, each `{ name, range, from, to, q, flag, focus, group, lens, sort }`, allowlist-validated on read, applied only by the **Apply** button, never automatically); column widths stay in `cloudTablePrefs`; the `sk8lytz_` prefix convention is now used by those two keys. Remove "no key uses it yet".
4. **DR-6 row `:327`:** "**Client-side journal** (decided by the owner 2026-12-28 and kept at the Phase 3 close-out 2026-12-31): no `v_profit_journal` view was built. Live size: <fresh> ledger lines, <fresh> orders, <fresh> header rows. Revisit when volume reaches about 5,000 orders or a second consumer needs the same numbers (then a `security_invoker` view). Phase 3 also adds the `sales_orders` header table (DR-15) so the builder reads one row per order."
5. **Phase 3 bullet `:358`:** mark each item delivered with its batch; **§4.6 "Phase 3 delivered (2026-12-28 to 2026-12-31)"** new section after §4.5, one progress row per batch with the shas from the ledger task line: Batch 1 header table, backfill and writers `2825807`, shipped `d12189e`, v1.7.4; Batch 2 engine reads the header `25e50d7`, shipped `c55f23e`, v1.7.5; Batch 3 stored ship-to state and TAX BY STATE `5c01128`, shipped `dacb1bc`, v1.7.6; Batch 4 COMPARE PERIODS `625e327`, shipped `b53c179`, v1.7.7; Batch 5 SAVED VIEWS `<batch 5 commit sha>` (ship sha and version filled by the later `/ship-it` and `/release`; at close-out write "ships next" instead of a made-up sha). Add the three owner decisions (no `v_profit_journal`, saved views in this browser, no Batch 6) and the revisit trigger.
6. **Stale reference `:385`:** the Export CSV row cites `profit-forensicz-module.js:27`; replace the line number with "the `PF_EXPORT_ENABLED` constant near the top of the module" (line numbers drift).
7. **"Still open" `:402`:** replace with "Phase 3 is delivered (§4.6). The §4.2 owner questions not marked resolved stay as listed; the ledger keeps the one open numbers item noted below."

**Master Reference `tools/SK8Lytz_App_Master_Reference.md`** (edit **both** duplicated copies where a section is duplicated):
1. **Mermaid (`:157`, after `PF_ComparePeriods`):** see UI Topology.
2. **Local State Caching Matrix, both copies (`:260-264` and `:395-399`):** correct the `sk8lytz_forensicz_v1` row (it also says "group-by ... never stored", which stays true; add that it holds only lens and sort) and add a row: `sk8lytz_forensicz_views_v1`: PROFIT FORENSICZ saved views `{ "v": 1, "views": [ { "name", "range", "from", "to", "q", "flag", "focus", "group", "lens", "sort": { "key", "dir" } } ] }`, at most 20, name at most 40 characters; allowlist-validated on read inside try/catch; never read or written by the preference key's code; the drill (`gsel`) and panel open states are never stored; applied only by **Apply**, never on open; this browser only.
3. **Do not fold the two matrices.** They are two of several sections the file duplicates wholesale (the architecture, DOM-security and UI-standards blocks appear twice), so folding one table would leave the file half-deduplicated for no gain; editing both copies identically (the standing rule) loses nothing. Deduplicating the whole file is a doc-hygiene chore, listed below as below threshold.
4. **PF prose `:681`:** rewrite the Escape sentence to "Escape steps back one level per press: X-Ray, Custom panel, COMPARE PERIODS, SAVED VIEWS, TAX BY STATE, drill, search text, then closes." (Boy Scout fix). **PF prose `:751`:** append the SAVED VIEWS description (button in the Scope row beside **Compare periods**, panel under COMPARE PERIODS, red **Close**, name box max 40, **Save view** Saving... then Saved!, list with **Apply** / **Delete**, 20 views, same name replaces, stored in this browser only under `sk8lytz_forensicz_views_v1`, captures range, search, flag, sort, group and lens but not the drill, presets stay relative, applying does not change the saved lens/sort preference, never applied automatically, not in Print P&L or Copy summary). Canonical labels: **Saved views**, **SAVED VIEWS**, **Save view**, **Apply**, **Delete**.
5. `## Database Schemas`: no change (state this in the commit message).

**Bucket List `tools/SK8Lytz_Bucket_List.md`:** append the Batch 5 result note to the task line; resolve the Batch 5 token to `→ done`; the other open token on the same task (per-line shipping copied across lines) is **not** fixed by this batch and is decided at the close gate (see Out-of-scope). Then `node scripts/followup-audit.js --closing feat/profit-forensicz-phase-3` must pass.

## Production Changes (owner approval)

None. Your single "proceed" on this plan approves exactly this and nothing else:
- **No SQL file.** No migration, no `supabase db query`, no `NOTIFY pgrst`.
- **No edge-function deploy.** `shopify-webhook` and `shopify-force-sync` are untouched; nothing extra runs at `/ship-it`.
- **No production data write.** Saved views are written only to the browser's own storage during the walkthrough and are deleted again at the end; nothing is sent to the database.
- Not changed and not approved here: the sign-up path, any SK8Lytz phone app table or function, any right or row rule.

## UI Topology

Master Reference blueprint edit (`tools/SK8Lytz_App_Master_Reference.md`, PROFIT FORENSICZ block at lines 144-159), done in the later `chore(ledger)` commit. A button, a panel, an input and per-row buttons are added; none removed or moved (the new button shares the existing Scope-row action group with **Compare periods**). After the `PF_ComparePeriods` line (`:157`) add one node and one edge:

```diff
         ProfitForensiczModal --> PF_ComparePeriods["COMPARE PERIODS panel<br>DOM: ...unchanged..."]
+        ProfitForensiczModal --> PF_SavedViews["SAVED VIEWS panel<br>DOM: pfViewsPanel, pfViewsOpenBtn, pfViewsCloseBtn, pfViewName, pfViewSaveBtn, pfViewsList (Apply and Delete per view)<br>Btns: Saved views (opens and closes), Save view, Apply, Delete, Close<br>Remembers the date range, search, flag, sort, group-by and lens under a name; stored only in this browser (sk8lytz_forensicz_views_v1); a drill-in row is not saved; applied only by Apply, never on open; no database write<br>States: Error, Empty, Success (Loading does not apply: the browser read is instant)"]
         ProfitForensiczModal --> PF_Pivot["GROUP BY pivot panel<br>..."]
```

Canonical labels added to the PF prose: **Saved views**, **SAVED VIEWS**, **Save view**, **Apply**, **Delete** (see Step 8, Master Reference item 4).

## Owner questions (defaults take effect on "proceed" / "defaults")

| # | Question | Default and why |
|---|---|---|
| **1** | **What does a saved view remember?** Date range (a custom window by its two dates; presets like "30 days" stay relative to the day you apply), search text, Red Flag, sort, group-by and lens. It does **not** remember a drill-in row, the Compare periods or Tax panel choices, or the X-Ray drawer. | **Yes, exactly this.** It covers what you set up when you want "the same screen again". The drill row is database text and a stale one would point at nothing; panels are display choices. |
| **2** | **What happens when you press Apply?** The panel closes, the screen is set exactly as if you had clicked the controls (search box included), and a one-line confirmation appears. Applying does **not** change the lens and sort that PROFIT FORENSICZ opens with next time, and nothing is ever applied automatically on open. | **Yes.** Applying is "show me this", not a preference change; the next fresh open stays exactly as it is today. |
| **3** | **Saving rules:** names up to 40 characters; up to 20 views; saving under an existing name (any capital letters) **replaces** that view and says so (no pop-up question); a search with a misspelled filter is saved anyway (the red hint shows again on Apply and Export / Print stay paused, as today). | **Yes, these rules.** They are the simplest safe set; a replace is visible in the message and nothing is lost that you cannot re-save in one click. |

Decided without a question (obvious answers): views stay in this browser only (owner, 2026-12-28); the views live under their own storage key so they can never disturb the lens/sort preference; the two Master Reference storage tables are edited together rather than folded (reason in Step 8); the six unknowns from the map are all answered in the Design section.

## Out-of-scope findings

All website scope. Only items that pass the threshold (website scope and a real bug a user can hit, or a Medium-or-higher security issue) are expected to become tasks; every leftover is listed once here with the disposition the dispatcher should set. This is the plan's single leftovers section.
- Per-line net adds each line's own copy of the order's shipping, so an order whose shipping is copied onto several lines can count it more than once in net; the fix is to take the order's shipping once on the carrier line. This is the **other open token on this task**; this batch does not touch it (no money change). [Files: assets/js/neogleamz-engine.js, tests/forensic-engine.test.js] → 📥 Logged to fix/per-line-shipping-once (moved there at the close gate on the owner's click, 2026-12-31)
- Master Reference repeats several whole sections twice (the local-storage tables, DOM security and UI standards among them), so every edit has to be made twice and one copy can drift; deduplicating the whole file is a documentation chore [Files: tools/SK8Lytz_App_Master_Reference.md] → 🚫 No task: below threshold (both copies are edited together in this batch)
- Not-yet-verified database-rights check from the map (who may run the state-code routine and which roles hold rights on the two sales tables): checked read-only on 2026-12-31 for this plan; no Medium-or-higher exposure found (row security still blocks logged-out reads); minor hardening notes only [Files: none] → 🚫 No task: below threshold (specifics kept in `scratch/`, not in this file)
- ADR statements about stored preferences and a "Restore last view" offer, the "no key uses it yet" line and a stale module line reference were wrong or out of date [Files: docs/architecture/statz-profit-forensicz.md] → ✅ Fixed (Step 8 close-out `chore(ledger)` commit on this branch)
- Older plan files name some Batch 4 ids and line numbers that differ from what shipped; they are historical baselines and are never edited [Files: docs/plans/feat-profit-forensicz-phase-3-pass1.md, docs/plans/feat-profit-forensicz-phase-3-pass4.md] → 🚫 No task: below threshold
- 1 minor item below threshold (the two advisory scanner hits on the developer QA page, unchanged from earlier batches) → 🚫 No task: below threshold

## Follow-ups

Final tags after build, validation and walkthrough (2026-12-31). Items above in `## Out-of-scope findings` keep their tags there; new items found during the build:
- Per-line net can count an order's shipping more than once when it is copied across lines (other open token on this task) → 📥 Logged to fix/per-line-shipping-once (owner's click, 2026-12-31)
- An older index reader in the module treats a missing button index as the first row; real buttons always carry the index and the new panel checks digits first → 🚫 No task: below threshold
- One pivot message path hides the table but leaves old rows inside it (never visible) → 🚫 No task: below threshold
- Deleting a view writes the list on screen without re-reading storage, so a view saved meanwhile in a second tab of the same browser could be dropped → 🚫 No task: below threshold
- Pressing Saved views while the profit journal is still loading does nothing and shows no message (the dialog's own loading line is the feedback) → 🚫 No task: below threshold
- The name box placeholder is cut off at 390 px → 🚫 No task: below threshold
- The apply-equals-hand-set test adds about 16 seconds to the suite → 🚫 No task: below threshold
- The naming audit already reported 4 new findings on main before this batch (count unchanged by it) → 🚫 No task: below threshold

## Validation evidence (not follow-ups)

- Tests 3,652 / 3,652 (26 new), ESLint 0 errors and 0 warnings, XSS scanner unchanged (2 advisory hits outside the batch, 0 in target files), naming audit NEW count unchanged (4).
- Live replay vs HEAD on a fresh read-only export (94 lines, 84 orders, 84 headers): 0 moved orders; 168 scopes with 0 differing scopes, lens strings, headlines or compare first-column values; 60 random saved views over 240 checks resolved exactly the same scope as the raw controls; default-scope headline identical (Net $4,008.00, Gross $6,343.24, matching the STATZ tiles).
- Walkthrough (local, owner logged in): placement and 48 px targets, open and Empty state, save labels Save view → Saving... → Saved!, apply equals the hand-set screen (also with a pending typed search), same-name replace, Custom range view, no auto-restore on reopen, Escape order Custom → Compare → Saved views → Tax, Enter in the name box, markup name shown as text, 390 px wrap with no sideways scroll, delete back to Empty, panel Close returns focus; one expected console violation (Live Server script), no database write, counts unchanged.

## Type

`[Type: ui]` with the light part of the numbers kit. UI kit: Mermaid node (UI Topology), canonical labels, Playwright walkthrough at 1280 and 390 px, 48 px tap zones, four states (Loading not applicable), red **Close**, `/simulated-user` pass. Numbers-lite: no money change; proof is the apply-equals-hand-set test plus the live replay (0 moved orders, identical headline text). Test-first applies to the pure logic and the dialog in `tests/profit-journal.test.js`. No backend, security or hardware kit work beyond the storage and XSS notes above.
