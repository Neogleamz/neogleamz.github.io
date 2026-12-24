# Execution Plan: ORDERZ live-sync follow-ups (6 leftovers + 1 in-scope hardening)

**Branch:** `fix/orderz-live-sync-followups`
**Planner pass:** 1, revised 2026-12-23 with the coordinator's mapper facts and lead decisions (supersedes the "Items" and "Files Touched" of `docs/plans/fix-orderz-live-sync-followups.md`; that intake file stays as the history record)
**Status:** HALT for owner approval before any code is written (CLAUDE.md planning gate; this task came from the ledger).

> **No SQL. No Edge Function deploy. No webhook change. No RLS change. No Supabase schema change.**
> Everything below is browser code (JS, one inline script in `index.html`) plus tests. The batch therefore needs **no deploy approvals**. Rollback is a plain code revert. `## Database Schemas` in the Master Reference is not touched.

---

## 0. Plain-English summary (for the owner)

The earlier fix taught ORDERZ to recover after a dropped connection. Six loose ends remain, plus one small safety net:

1. A few "re-read the list" calls point at function names that do not exist, so they silently do nothing.
2. Live task comments and task activity are thrown away because they are filed under the wrong name.
3. If the big "reload everything" step fails, nothing on screen says so.
4. If the ORDERZ table fails to draw, you keep seeing the old table with no hint it is out of date.
5. After you log out, screen updates that were already queued can still fire for up to 10 seconds.
6. If a catch-up check was running when you logged out, it can bring back a red "offline" label on the login screen.
7. (Extra, agreed with the lead) one code path that redraws screens after a live update has no safety net; one broken screen could stop the others.

None of these change what works today. Each fix has its own test and its own commit.

---

## 1. Verification (live code vs intake; line numbers re-checked, matched by the mapper)

| # | Finding in live code | Verdict |
|---|---|---|
| 1 | `getGlobal` is `system-realtime-sync.js:179-260`. Dead names: `teFetchTaskEngineData` :210, `fetchWorkOrders` :212, `fetchInventoryData` :213. Queued at :454 (task tables DELETE miss) and :496 (`work_orders` DELETE miss). `fetchInventoryData` is never queued. Real functions: `teFetchAllData` (`task-engine.js:63`, top-level classic script, so `window.teFetchAllData`), `loadData` (mapped :214), `refreshPrintQueue` (already correct :211, :533). | Confirmed |
| 2 | `taskTables` branch :439-459 uses `taskEngineDB[table]`; cache keys are `comments` / `activity` (`task-engine.js:15`), so the whole block (including `queueRender('teRenderTaskGrid')`) is skipped. Consumers: `task-engine.js:103` (inbox badge filter), `:936` / `:939` (feed; **re-sorted by timestamp at :943, so array order does not matter**), `:1140` and `:1772` / `:1776` (local pushes). Fetch order is newest first (`:70-71`). | Confirmed; order-safe |
| 3 | `loadData` is `index.html:5142-5384`; the validation throws at :5159-5162 happen before any cache is touched; `salesDB` is assigned at :5292; catch at :5383-5384 returns `undefined`. No caller reads a return value (:5067, :6195, :6215-6216, :6385, :6407; `sales-module.js` :2032/:2123/:3067; `system-tools-module.js:2593`; realtime :214/:556/:1085). `#statusMaster` (:3149, in one pane, hidden after 3 s) is not a global signal. | Confirmed |
| 4 | `renderSalesTable` `sales-module.js:813-961`; the header-listener controller is aborted/recreated at :815-817, **before** anything can throw; the empty row is :906-907; `wrap.innerHTML = window.safeHTML(...)` :950 (compliant direct call); catch :960 is `sysLog` only. `#salesTableWrap` is `index.html:2315` (class `table-wrap`). | Confirmed + sub-finding (a failing render leaves the old table with dead sort headers) |
| 5 | SIGNED_OUT handler :1099-1110 does not clear `pendingRenders` :304, `debounceTimers` :305, `guardedEl` :306, `deferralWatchdog` :307, nor reset `catchUpFailed` :297 / `catchUpAttempt` :298. `_dispose` :1205-1214 is the clear sequence to mirror. `teardown` is async (up to 3 s in `removeChannel`), so events can still queue renders in that window. The blur `setTimeout` at :372 has no stored handle but exits when `pendingRenders` is empty. | Confirmed |
| 6 | `runCatchUp` :1049-1091 checks `signedIn` only at :1050; no re-check after `await window.refreshSalesLedger` :1061. Failure path :1066-1071: `setIndicator('error')` :1069 un-hides the label, `scheduleCatchUpRetry()` :1070 survives sign-out. Success path :1073-1090 also repaints (:1079) and queues `loadData` (:1085). `onChannelStatus` :1018 can choose `error` with no `signedIn` check (generation-guarded :996). After sign-out the engine fetch runs as anon, RLS returns zero rows, the engine refuses it (`neogleamz-engine.js:1737`): the normal outcome. `handleLogout` (`index.html:4958-4977`) does not reload the page. | Confirmed |
| 7 | `queueRender` :395-412: the debounced path :407-410 calls `renderFn()` with no try/catch, unlike `runQueuedRender` :316-325. | Confirmed |

Baseline first: run `npm test` on the clean branch and record the exact passing count (the intake says 40; do not assume). Existing tests must stay green: `tests/realtime-sync.test.js` and `tests/orderz-ledger-visibility.test.js`.

---

## 2. Per-item plan

### Item 1: dead refetch names (lead decision: point at real functions)

**Root cause.** `getGlobal` returns `null` for the three names (`window.<name>` is not a function) and `queueRender` silently does nothing for a `null`.

**Exact fix (`assets/js/system-realtime-sync.js`).**
1. Rename the :210 entry to `teFetchAllData` returning `typeof window.teFetchAllData === 'function' ? window.teFetchAllData : null`; change the :454 call to `queueRender('teFetchAllData')`.
2. Change the :496 call to `queueRender('loadData')` (the `loadData` branch already maps to `() => window.loadData(true)` at :214).
3. Delete the `fetchWorkOrders` (:212) and `fetchInventoryData` (:213) entries. No new refetch functions are written.
4. Leave :556 and :533 alone.

**Risk the owner should know (planner finding).** A DELETE that misses the cache is most often the echo of **your own delete** (the app removes the row locally first). With this decision, each such echo now triggers a task-list reload (7 table reads) or a full reload (9 table reads), which used to be a silent no-op. Mitigations built in: `queueRender` merges repeated requests for the same name (50 ms debounce), the focus guard holds them while you type, and `loadData` is exempt from the 10 s cap. The sales ledger already behaves this way (:556). If the extra reloads turn out noisy, the fallback is to simply delete the two branches (Open Question 1). Item 3's label will also now report a failing reload.

**4-state UX.** No UI of its own; any visible failure goes through item 3.

**Tests (`tests/realtime-sync.test.js`, `boot()` + `latest().handlers[0].cb` pattern).**
- Source guard: `SRC` no longer contains `teFetchTaskEngineData`, `fetchWorkOrders`, `fetchInventoryData`.
- Source guard (catches this whole class): every literal in `queueRender('...')` in `SRC` and every name in `N.SALES_REPAINT_FNS` has a `name === '<x>'` branch in `getGlobal`.
- Behavior: `window.taskEngineDB = {...}`, `window.teFetchAllData = jest.fn()`, `window.workOrdersDB = []`, `window.loadData = jest.fn()`: a `taskz` DELETE of an unknown id (twice, quickly) then `settle(200)` calls `teFetchAllData` exactly once; a `work_orders` DELETE of an unknown id calls `loadData` with `true` once; a DELETE of a **known** id splices and calls neither.
- Implementer also runs a one-off script in `scratch/` (gitignored, not committed) listing every `getGlobal` branch whose `window.<fn>` target is defined nowhere in `assets/js/*.js` / `index.html`; paste the output in the PR.

---

### Item 2: ignored task events

**Root cause.** :440-441: the membership check and the array lookup both use the table name; the cache keys differ for two tables.

**Exact fix.**
1. Replace `taskTables` with a frozen map `{ taskz:'taskz', cyclez:'cyclez', projectz:'projectz', teams:'teams', task_comments:'comments', task_activity:'activity', tagz:'tagz' }`. Use `Object.prototype.hasOwnProperty.call(map, table)` for membership **and** `taskEngineDB[map[table]]` for the array (both places, per lead decision).
2. For `task_comments` and `task_activity` only, an INSERT **prepends** (`unshift`) to match the newest-first fetch order. Other task tables keep `push`. Order is safe either way: the only order-sensitive consumer, the feed, re-sorts by timestamp (:943).
3. **Duplicate-line guard (planner finding).** `task-engine.js:1133-1140` pushes a local activity row **without an `id`** before saving it (:1163-1164); the live echo carries the real id, and the existing `some(r => r.id === newRecord.id)` check would not match, so the acting tab would show "Status changed to X" twice. Comments are safe (`:1770-1772` stores the row returned by `.select()`, with its id). Fix in the handler: for a `task_activity` INSERT with no id match, look for a local row with **no id** and the same `task_id` and `action_text`; if found, replace it with the echoed row (it adopts the id), otherwise `unshift`. Alternative (touches `task-engine.js`): make :1164 `.insert(...).select()` and copy ids back (Open Question 2).
4. `task-engine.js` is not touched by default.

**Not verified (no DB access).** Whether `task_comments` / `task_activity` are in the `supabase_realtime` publication. If not, no events arrive and the fix is correct but invisible (Open Question 6).

**Risk.** Medium-low: new live repaints of the task grid and open task panel via `queueRender` (focus guard still protects typing).

**Tests.** `window.taskEngineDB = { taskz:[], cyclez:[], projectz:[], teams:[], comments:[], activity:[], tagz:[] }`, `window.teRenderTaskGrid = jest.fn()`:
- `task_comments` INSERT lands first in `comments` (prepended before an existing row), no `task_comments` key is created, a repeat with the same id does not double, UPDATE replaces, DELETE removes, `teRenderTaskGrid` is called after `settle(60)`.
- `task_activity` INSERT lands in `activity`; with an id-less local row of the same task and text, `activity.length` stays 1 and the row now has the id; different text is added as a new row.
- `taskz` INSERT still `push`es (regression); unknown table ignored.

---

### Item 3: silent `loadData` failure (lead decision)

**Root cause.** The catch at `index.html:5383-5384` only logs and writes `#statusMaster`; the realtime module owns the only global label, `#liveSyncStatus`, but cannot see `loadData`.

**Design.**
- `loadData` (inline script) dispatches in its catch, after the existing three statements: `window.dispatchEvent(new CustomEvent('neogleamz:ledger-load-failed', { detail: { reason: 'load-data' } }))`. Detail is a fixed code, never the error message.
- `loadData` also returns `{ ok: true }` at the end of the success path (after :5382) and `{ ok: false }` from the catch. Callers ignore it today, so this is harmless and future-friendly.
- **Planner addition (needs the owner's nod, Open Question 3):** a matching success event `neogleamz:ledger-loaded` (no detail) next to the `{ ok: true }` return, so a later successful reload clears the notice. Without it the notice would stay until the page is reloaded even after a good reload (the lead's text "Reload the page to try again" suggests that is acceptable; the default below keeps the notice honest instead).
- `system-realtime-sync.js` registers both listeners once with the other window listeners (removed in `_dispose`). Failure sets `state.loadFailed = true`; success clears it; both call `settleIndicator()`.
- New fixed state `loadError` in `INDICATOR_STATES` (class `mod-error`, existing): text **"Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again."** It deliberately does not say "still retrying" (no automatic retry exists).
- Precedence, one helper `connectedIndicator()` used by `settleIndicator` and by the `SUBSCRIBED` branch (:1018): offline, then catch-up failed (`error`), then `loadError`, then `connected`. A reconnecting channel shows the reconnecting text; `loadError` appears once it is `SUBSCRIBED` again.
- Stale rows stay on screen: caches are replaced only after their queries succeeded (:5159-5163, :5292).
- Existing `setMasterStatus` / `sysLog` behavior unchanged.
- Caveat for the PR: the catch also fires if a view repaint throws after the data was stored (:5364); the notice is then conservative, with details in the system log.
- Cleared also by sign-out (item 5 reset).

**4-state UX (label).** Loading = existing `refreshing` / `reconnecting`; Error = `loadError` / `error`; Empty = not applicable (hidden when signed out); Success = `connected`. Fallback = old rows stay.

**Security.** Fixed strings only, `textContent`; no error text in the DOM; no `innerHTML`.

**Risk.** Medium: the only `index.html` edit (a few lines in `loadData`, a 650 KB file). Keep the edit to exactly those lines; check `git diff` for unrelated damage.

**Tests (`tests/realtime-sync.test.js`).**
- Boot, `SUBSCRIBED`, dispatch `neogleamz:ledger-load-failed`: `data-state === 'loadError'`, `textContent` equals `N.INDICATOR_STATES.loadError.text`, zero child elements, class `status-bar mod-error`; dispatch `neogleamz:ledger-loaded`: back to `connected`.
- `boot(null)`: the event does not un-hide the label.
- Precedence: `catchUpFailed` + `loadFailed` shows `error`; `CHANNEL_ERROR` + `loadFailed` shows `reconnecting`, then `SUBSCRIBED` shows `loadError`.
- Listener hygiene test (:398-417): add one `count(winAdd, ...)` assertion per new event after five resubscribe cycles.
- Static check on `INDEX_HTML` (pattern of `LABEL_MARKUP` :16): slice between `async function loadData(` and `function switchTab(`; assert both event names appear, a `return { ok: true }` and a `return { ok: false }` exist, and the failure dispatch detail has no `err` / `message`.
- `loadData` itself is inline and not run in Jest; the manual test covers it.

---

### Item 4: hidden ORDERZ render errors (lead decision on wording and style)

**Exact fix (`assets/js/sales-module.js`).**
1. Move the controller lines (:815-817: abort old, create new `AbortController`, `const signal`) to immediately before `wrap.innerHTML = window.safeHTML(...)` (:950). `signal` is only used afterwards (:952-957). A render that throws earlier then leaves the old table **and its working sort listeners**.
2. In the catch, keep the `sysLog(...)` line, then call new helper `showSalesTableRenderError()` that:
   - re-looks-up `document.getElementById('salesTableWrap')` (the `wrap` variable is scoped inside the try) and returns if absent;
   - removes any earlier `[data-render-error]` child (so notices never stack);
   - builds ONE element with `createElement('div')`: `className = 'empty-state'` (existing, `index.html:1162`), `setAttribute('data-render-error','orderz')`, `setAttribute('role','status')`, inline `color:#b91c1c; border-color:#ef4444; font-style:normal; text-align:left;`, `textContent = 'This table could not be refreshed. Showing the last good version. Reload the page to try again.'`;
   - `wrap.prepend(el)`;
   - is wrapped in its own try/catch so the error handler cannot throw.
3. The notice disappears on the next successful render because `wrap.innerHTML = ...` replaces all content. No id, no button, no listener, no `innerHTML`, no `safeHTML`, no `e.message` in the DOM.
4. Unique global name for the helper (classic script); touch ESLint globals only if `npx eslint .` asks.

**4-state UX.** Loading: not applicable (synchronous paint; background refresh is the label's `refreshing`). Error: notice on top, old table below as the fallback (first-render failure shows the notice alone). Empty: unchanged "No sales synced yet." (:907). Success: unchanged.

**Known limit.** A user scrolled far down may not see the top notice; the system-log line still exists. No sticky/absolute positioning (project rules).

**Risk.** Medium-low: moving three lines affects the success path; sort headers must still work (manual step 7, and the signal test).

**Tests (`tests/orderz-ledger-visibility.test.js`, real engine and real `renderSalesTable`).**
- Good render, then `jest.spyOn(window, 'runForensicAccounting').mockImplementation(() => { throw new Error('forced-fixture-failure'); })` and render again: wrap still contains the earlier order ids; exactly one `[data-render-error]`; its `textContent` equals the fixed sentence; it has zero child elements; `forced-fixture-failure` appears nowhere in `wrap.textContent`; `sysLog` got a `Sales table render error` call.
- A second failing render still leaves exactly one notice.
- Restore the spy and render: no `[data-render-error]` remains.
- First-render failure (empty wrap): notice only, no throw.
- After a failing render `window.salesRenderEventController.signal.aborted === false`.
- Existing assertions (:71-105) stay green unchanged.

---

### Item 5: queued repaints after logout (lead decision)

**Exact fix (`system-realtime-sync.js`).**
1. New function `discardQueuedRenders()`: `pendingRenders.clear()`; clear every timer in `debounceTimers` then `debounceTimers = {}`; `clearWatchdog()`; `detachBlur()` (removes the blur listener and nulls `guardedEl`). Refactor `_dispose` (:1205-1214) to call it so the sequence exists once.
2. SIGNED_OUT branch (:1100-1109), right after `state.signedIn = false;`: `discardQueuedRenders()`, `clearRetry()` (synchronously, not only inside the async teardown), `clearCatchUpRetry()` (already there), and reset `catchUpFailed = false`, `catchUpAttempt = 0`, `loadFailed = false` (item 3), `attempt = 0`, `lostAt = 0`, `lastSyncAt = 0`; bump `authEpoch` (item 6).
3. Planner addition (closes the event-in-the-gap hole): first line of `queueRender`: `if (!state.signedIn) return;`. Safe: events only arrive on a joined channel, and `connect()` sets `signedIn = true` before joining.

**Risk.** Low-medium (the `queueRender` guard only acts while signed out; all existing tests boot with a session; `_dispose` already ends with `signedIn = false`). 4-state: not applicable.

**Tests (`fireAuth('SIGNED_OUT', null)` pattern, :450-459).**
- Focus a guarded `<select>`, queue `renderSalesTable` and `loadData`, sign out: `N._debug().pendingRenders === 0`; after `settle(30000)` neither mock was called; `removeEventListener('blur', ...)` was called on the select.
- Queue an unfocused render (50 ms pending), sign out within 1 ms (`advanceTimersByTimeAsync(1)`), `settle(200)`: not called.
- After sign-out `N._queueRender('renderSalesTable')` does nothing.
- `CHANNEL_ERROR` then sign-out: `settle(60000)` builds no new channel.
- Catch-up failure, sign out, sign in, `SUBSCRIBED`: label `connected` (resets worked).

---

### Item 6: stale red label after logout (lead decision)

**Exact fix.**
1. In `runCatchUp`, after `await window.refreshSalesLedger(...)` (:1061) and before touching state: `if (!state.signedIn || epoch !== state.authEpoch) return;` where `epoch` is captured after the :1050 check. This skips the error label, retry scheduling, repaint (:1079), tier-2 `loadData` (:1085) and `lastSyncAt`. The epoch (planner addition) also covers "log out and straight back in while the old run is in flight"; the lead's plain `signedIn` check alone would let that stale failure through.
2. `scheduleCatchUpRetry` returns immediately when `!state.signedIn`.
3. `onChannelStatus` (:1018): never choose `error` / `reconnecting` / `loadError` while signed out; and `setIndicator` (private, :855) refuses any non-hidden state when `!state.signedIn` (defense in depth). Order check: `connect()` sets `signedIn = true` (:949) before `setIndicator('initial')` (:963).

**Risk.** Low (covered by existing 'boot without session', 'fresh login', 'SIGNED_OUT' tests).

**Tests.**
- `window.refreshSalesLedger` returns a hand-resolved promise. Boot, `SUBSCRIBED`, `settle(2000)` (run in flight), sign out, resolve `{ ok:false, error }`, `settle(60000)`: label `hidden === true`, `data-state === 'hidden'`, `refreshSalesLedger` called once (no retry).
- Same with `{ ok:true, changed:true }`: `renderSalesTable` and `loadData` not called.
- Sign out and straight back in while the old run is pending; resolve it as failure; after the new channel is `SUBSCRIBED` the label is `connected`.
- A late `CHANNEL_ERROR` status after sign-out does not un-hide the label.

---

### Item 7: debounced `queueRender` path has no safety net (lead decision, in scope)

`queueRender` :407-410 calls `renderFn()` bare. Wrap that call in try/catch with `console.error('[Realtime Sync] Queued render <name> failed:', e)`, the same handling as `runQueuedRender` (:316-325), without the per-render "Executing" log (noise). **Test:** `window.renderSalesTable = jest.fn(() => { throw new Error('x'); })`, queue it and `updateHubStats`, `settle(100)`: nothing thrown out of the timer, `console.error` called, `updateHubStats` still ran. **Risk:** very low. (A failing render now logs once to the console instead of becoming an uncaught timer error; item 4's banner covers ORDERZ specifically.)

---

## 3. Cross-cutting requirements

### Security checklist
| Item | Plan |
|---|---|
| XSS | No new `innerHTML` / `insertAdjacentHTML` / `outerHTML` / `document.write`. Label and ORDERZ notice use `textContent` / `className` / `setAttribute` with fixed strings. If HTML ever becomes unavoidable: direct `element.innerHTML = window.safeHTML(html)` only; **never** `window.safeHTML ? window.safeHTML(x) : x`. No print window, so no DOMPurify step. |
| Inline handlers | None; no new `data-click` / `data-change` tokens. |
| Error text | Raw errors go to `console` / `sysLog` (escapes) only. Events carry a fixed reason code or nothing. |
| RLS | Unchanged. The engine's "refuse an empty fetch" guard stays; item 6 stops its refusal from showing a red label after logout. |
| Scanner | `node scripts/xss-audit.js` before the first edit and after the last: no new hits in the touched source files. (The existing row template that feeds `window.safeHTML` with DB strings is the known "safeHTML does not escape" finding from the security memory; not touched here, belongs to a separate security task.) |

### Vanilla JS, mutex, zero-refresh
`const` / `let` only (no `var`), native DOM, no framework, no Node shims, no absolute/negative-margin layout, Web Bluetooth untouched. **UI mutex: not applicable** (no button, no DB write; nothing needs `executeWithButtonAction`). **Zero-refresh:** no mutation resolves here. Existing catch-up repaints (`SALES_REPAINT_FNS` via `queueRender`) are unchanged; item 2 adds `teRenderTaskGrid` / `teOpenTaskContext` repaints after live comment/activity rows, still through `queueRender`; item 1 adds `teFetchAllData` / `loadData` reloads after a cache-miss DELETE (they repaint their own views); the ORDERZ notice clears on the next `renderSalesTable()`.

### DOM / Mermaid / nomenclature
- **No new DOM id**, button or modal. `#liveSyncStatus` (once, `index.html:1785`) gains one more fixed text state. The ORDERZ notice is a transient child of the existing `#salesTableWrap` marked with `data-render-error` (an attribute, not an id).
- Because the notice is still a UI element, at `/wind-down` update `tools/SK8Lytz_App_Master_Reference.md`: the `LiveSyncStatus` Mermaid node (line 47) text gets the `loadError` state; add one non-interactive note to the ORDERZ node (search the Mermaid block for `SalezBridge` / `ORDERZ`; if absent, add one non-interactive node, no edges).
- Run `npm run audit:nomenclature` once at the end; nothing new is expected. If it flags the event names or the data attribute, stop and report; do not update the baseline.
- Both copies of the realtime section (about :219-228 and :348-357): add the task cache-key map and the corrected DELETE-miss refetches, the two new events and the `loadError` state, sign-out cleanup, `queueRender` no-op while signed out, `authEpoch`, the debounced-render try/catch. DOM Binding Dictionary (section 6): check for a `liveSyncStatus` entry; add if missing. These doc syncs are exempt from micro-commits (done at `/wind-down`).
- `?v=` strings (`index.html:6641-6651`) and `system-version.js` come from the pre-commit bump; do not hand-edit.

---

## 4. Ordered micro-commits (on `fix/orderz-live-sync-followups`)

Do not stage the Bucket List or Master Reference. Step 0 is read-only.

0. Baseline: `npm test` (record count), `npx eslint .`, `node scripts/xss-audit.js`, `npm run audit:nomenclature`; run the `scratch/` dead-name script.
1. `fix(realtime): point DELETE-miss refetches at real functions, drop dead names` (item 1) + tests.
2. `fix(realtime): route task_comments/task_activity to the right cache keys` (item 2) + tests.
3. `fix(realtime): guard the debounced render path against throwing renders` (item 7) + test.
4. `fix(realtime): clear queued renders and timers on sign-out` (item 5) + tests.
5. `fix(realtime): ignore stale catch-up results after sign-out` (item 6) + tests.
6. `fix(orderz): show a visible notice when the table cannot be redrawn` (item 4, `sales-module.js`) + tests.
7. `fix(realtime): surface loadData failure on the live sync label` (item 3: `index.html` + realtime) + tests. Last on purpose: the only `index.html` edit, and it builds on the state resets of step 4.

Then the post-task validation swarm (xss-validator, test-lint-runner, test-guide-generator) before the final commit and `/ship-it`.

`/bucketlist` batch grouping: Batch A = `assets/js/system-realtime-sync.js` + `tests/realtime-sync.test.js` (steps 1-5 and the realtime half of 7); Batch B = `assets/js/sales-module.js` + `tests/orderz-ledger-visibility.test.js` (step 6); Batch C = `index.html` (step 7 dispatches and return values). The event contract is harmless with only one half present, so B and C can land in any order.

---

## 5. Manual verification (owner, plain English)

Chrome, `http://127.0.0.1:5500` or the live site, logged in. F12 opens DevTools; "Console" and "Network" are tabs in it.

1. **Log out cleanly (items 5, 6).** Go to **REVENUEZ -> ORDERZ**. In Network set the throttling dropdown to "Slow 3G". Switch to another browser tab for a few seconds and come back (this starts a check for missed orders). Within about 3 seconds click **Log out** and confirm. Expected: the login screen shows **no** red or amber live-updates label. Set throttling back to "No throttling", wait 30 seconds, log in: the label shows "Live updates: connecting..." then "Live", never red.
2. **No late repaint after logout (item 5).** In ORDERZ click a row's **Type** dropdown and press Esc without changing it (focus stays there). Log out. Watch the Console for 15 seconds: no line starting `[Realtime Sync] Executing queued render` appears after "Logged out gracefully."
3. **Offline still works (regression).** Network -> "Offline": the label shows the offline text. Back to "No throttling": it returns to "Live" and a new order appears without a refresh.
4. **Reload failure shows up (item 3).** In DevTools open the Network request blocking panel (three-dot menu, "Network request blocking"), add `*inventory_consumption*` and tick it. In the Console type `loadData(true)` and press Enter. Expected: the top label turns red with "Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again." and ORDERZ still shows its rows. Remove the pattern, run `loadData(true)` again: the label returns to "Live" (if the owner accepts the planner addition in Question 3).
5. **ORDERZ notice (item 4).** Open ORDERZ. In the Console type `salesDB.push(null)` and Enter (this changes only this tab's memory, not the database), then click a column heading in ORDERZ. Expected: a dashed red-text notice "This table could not be refreshed. Showing the last good version. Reload the page to try again." sits above the old rows, which are still visible. Then type `salesDB.pop()` and click a column heading: the notice goes away and the table redraws. Be quick, and reload the page if anything looks odd.
6. **Task comments and activity (item 2).** Open **TASKZ** (top bar) in two browser windows on the same throwaway task. Post a comment in window A: it appears in window B within seconds, once. Change that task's status in window A: A's activity list shows the status line **once**. If B never shows the comment, the table may not be in Supabase's live-updates list; report it rather than treating it as a code bug. Delete the throwaway task afterwards.
7. **Deleting still behaves (item 1).** Delete the throwaway task in window A: it disappears in both windows; the task list may reload once in the background and should not flicker or lose your place. Same check for deleting a throwaway work order in **MAKERZ**: the list reloads once, no repeated flicker.
8. **Sorting still works (item 4 regression).** In ORDERZ click three different column headings; the table re-sorts each time.

Database verification: no change writes to the database; step 6 creates one real comment and one status change on a throwaway task, and step 7 deletes a throwaway task/work order (Supabase dashboard -> `taskz`, `work_orders` to confirm they are gone).

---

## 6. Rollback

Pure code; no data, RLS or migration. Each micro-commit reverts on its own; revert in reverse order (7 to 1). `main` auto-deploys, so a revert commit restores the earlier behavior. Reverting step 7 in `index.html` alone leaves the realtime listeners unused and harmless (and vice versa). Behavior changed in already-working code: the controller lines in `renderSalesTable` (step 6), the `queueRender` signed-in guard and try/catch (steps 3-4), and the DELETE-miss reloads (step 1); each has a test.

---

## 7. Files Touched

- `assets/js/system-realtime-sync.js` (items 1, 2, 3, 5, 6, 7)
- `assets/js/sales-module.js` (item 4)
- `index.html` (item 3: in `loadData`, the failure and success events and the `{ ok }` returns; nothing else)
- `tests/realtime-sync.test.js` (items 1, 2, 3, 5, 6, 7)
- `tests/orderz-ledger-visibility.test.js` (item 4)
- `tools/SK8Lytz_App_Master_Reference.md` (both realtime sections, Mermaid `LiveSyncStatus` + ORDERZ note, DOM Binding Dictionary check; synced at `/wind-down`, excluded from micro-commits)
- `tools/SK8Lytz_Bucket_List.md` (`/wind-down` only: close the follow-up task; log Question 5 observations under Technical Debt)
- Not touched: `assets/js/task-engine.js` (unless the Question 2 alternative is chosen), `assets/js/print-module.js`, `assets/js/neogleamz-engine.js`, `tests/setup.js`, `jest.config.js`, any Supabase table / RLS / migration / Edge Function / webhook.

---

## 8. Open questions for the owner (each with a proposed default)

1. **Cache-miss deletes (item 1).** With the lead's decision, deleting a task or work order reloads the task list or all data once in the background, because the live echo of your own delete does not find the row. Acceptable? *Default: yes (per lead). Fallback if it feels noisy: simply remove those two branches.*
2. **Task activity duplicates (item 2).** The handler adopts the local line when its live copy arrives. The cleaner alternative is a small change in `task-engine.js` so the local line gets its real id when saved (one more file). *Default: handler-side only.*
3. **Clearing the "couldn't load" note (item 3).** Add a second event so a later successful reload clears it? *Default: yes.* Otherwise it stays red until you reload the page.
4. **Task list after a long absence.** Inventory, work orders and recipes catch up after 2+ minutes away; TASKZ data does not, and this task does not add it. *Default: log as a separate follow-up.*
5. **For the record, not changed here:** (a) a sales-ledger DELETE that misses the cache already triggers a full reload (:556); (b) signing out does not clear `salesDB` and the other in-memory data, so it stays in that tab until the next login or reload. *Default: log both under Technical Debt at `/wind-down`.*
6. **Live comments need the table to be published.** Confirm in Supabase (Database -> Publications -> `supabase_realtime`) that `task_comments` and `task_activity` are included. *Default: not checked by this task; if missing, item 2 is correct but invisible until a separate, owner-approved SQL task.*
7. **Wording.** Label: "Couldn't load the latest data. Showing what was loaded earlier. Reload the page to try again." ORDERZ notice: "This table could not be refreshed. Showing the last good version. Reload the page to try again." *Default: as written.*
