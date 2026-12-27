# Plan: Hub Follow-ups 2 (`fix/hub-followups-2`, base `main`), Batch 1 of 1

Written 2026-12-26 by the implementation planner. No linked earlier plan exists for this task. It builds on, and does not edit, [fix-hub-followups.md](fix-hub-followups.md) and [fix-hub-followups-pass2.md](fix-hub-followups-pass2.md) (the work-order live-update merge fix that item 1 mirrors).

Only files were read. The planner ran **no database query**; the explorer's earlier read-only schema snapshot was used (no schema change is planned). No `.env` file was read.

## Goal (two items, one batch)
1. **Print job refresh.** After a live update of a print job from another signed-in session, the selected print job must stay the live row (merged in place), not an older copy. A job deleted or archived by another session must not stay selected.
2. **Cycle-count phone page hardening.** The phone page stops rendering markup sent by the Hub. The Hub sends plain values only; the phone page builds its stock tiles, history list and alert badge from those values with `createElement` and `textContent`. Its labels and colours are constants owned by the phone page. There is no markup fallback.

One batch is enough: the two items touch disjoint files, so two builders can run in parallel (see Files Touched).

## Type
`[Type: bug, hardening]`. Kits:
- **bug kit:** root cause first (below), regression tests written first and shown red, then the browser step re-run.
- **security kit:** security scout output is the input (0 scanner violations in the target files; the phone page sinks were found by the manual blind-spot checklist, not by the scanner, so the validator must prove them gone by reading, see Review Focus 3). The builder for item 2 runs on **opus**; the built-in `/security-review` runs after the build. The item-1 builder may run on sonnet (it touches the print status flow, which deducts inventory, so opus is also acceptable; owner's call in the dispatcher).

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only.** `print_queue` (website table, unchanged by this batch) and the stock-history table that feeds the cycle-count history (website table, read only). No SK8Lytz phone-app table, row rule, routine, edge function, scheduled job or limit is touched, and no task is logged for any.
- **The "phone page" in item 2 is the website's own cycle-count page** (`tools/remote-scanner.html`), not the SK8Lytz phone app.
- **Shared sign-up path: not touched** (plainly: this change does not affect SK8Lytz phone-app sign-ups).

## Root cause (item 1)
1. `handleChange` (the live-update handler in `assets/js/system-realtime-sync.js`, block 3b, lines 878-910) handles a print job UPDATE with `printQueueDB[idx] = newRecord` (line 898). That swaps the list entry for a new object.
2. The selected job is held separately in `currentPrintJob` (`assets/js/print-module.js:24`). It was set by `selectPrintJob` (`print-module.js:177-183`) to the same object as the list entry, so before the swap they were one object. After the swap `currentPrintJob` keeps pointing at the older copy.
3. The screen still looks right, because `renderActivePrintJob(id)` (`print-module.js:185`) looks the job up by id in the list. But every writer reads from the older copy: `togglePrintTimerPause` (1022), `startLayerzRun` (1046), `toggleLayerzRunPause` (1066), `submitLayerzRun` (1108) and `advancePrintStatus` (693). Each writes the **whole** step block (`wip_state`) back, so the next click silently undoes the other session's change.
4. Same family: when another session deletes the selected job, `currentPrintJob` keeps the deleted row. The queued render only hides the main area; later writers update a row that no longer exists. When another session archives the selected job it stays selected although the list hides it.
5. `refreshPrintQueue` (`print-module.js:26-75`) has the same shape: it replaces `printQueueDB` wholesale and re-points `currentPrintJob` at the fresh row object (line 59), dropping any local change that has not come back through the live feed yet.

The work-order fix (batch 1 of the earlier task) solved the identical problem with a merge: `NeoRealtimeSync.reconcileSelected` + `window.neoWoPending` / `window.neoWoTrack`. See `tools/SK8Lytz_App_Master_Reference.md` lines 229-233.

### Design decision: do print writers need the pending-notes protection? Yes (the same one, a second store)
Merging in place on its own is **not safe** here, which is why this is not "merge only":
- `advancePrintStatus` mutates `currentPrintJob.wip_state` (same object as the list row once merged in place), then awaits inventory math and task-sync calls, then writes the block. A live update arriving during those awaits would rewind the block that is about to be written (the old swap behaviour accidentally protected it).
- Echo ordering: the echo of an earlier save can arrive after a newer local click and, merged in place, would rewind the local copy until the newer echo comes.
- The pending-notes store already solves both, is already tested, and `mergeWorkOrder` / `applyInPlace` are generic (they work on any row with a `wip_state` block and plain fields). So the plan reuses them through thin wrappers keyed by the print job `id`, with its own store `window.neoPrintPending` (no collision with work-order ids). No new merge logic is invented.
- The simpler alternative (merge only, writers work on a private copy of the block) is offered as owner question 1.

## Global Constraints
- **Vanilla JS only**, `const` / `let`, no `var` in new code; no new package or CDN library (dependency gate not triggered); Web Bluetooth not touched.
- **Flexbox only**, no `position:absolute` hacks, no negative margins; **48px tap zones**. The phone page keeps its existing grid and tile classes; history rows use Flexbox. No control is added or moved.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns; never the ternary fallback. Item 2 **removes** three Hub-markup sinks from the phone page and adds none: every value from a message is shown with `textContent`; no `innerHTML`, `insertAdjacentHTML`, `outerHTML` or `safeHTML` call is added anywhere. The phone page's colours and labels are phone-side constants; no CSS string from a message is ever applied. Arrays and strings from a message are capped; numbers are coerced with `Number()` and checked with `Number.isFinite`. A forged markup key in a message is ignored.
- **4-state UX:** see the table below (the phone history gets Empty and Error states it lacked).
- **UI mutex:** no new database-mutation button. The print writers keep their existing `window.executeWithButtonAction` wrappers (delegator lines 584-602, 1184, 1336-1352); only their bodies change. The phone page's existing Save and Close buttons are unchanged.
- **Zero-refresh:** after a live print update the existing queued renders run: `renderPrintQueue`, then the `renderActivePrintJob` wrapper (which now also calls `reconcilePrintSelection`). After a writer finishes it calls `renderActivePrintJob(job.id)` as before. The phone page re-renders its stock tiles, history list and badge on each message without a reload.
- **Close buttons:** none added; existing ones keep the word **Close**.
- **RLS implications:** none. No access rule or column changes in this batch. Item 2 changes only what the Hub puts into a broadcast message and how the phone page draws it; no table access changes.
- **No database changes, no edge-function deploys, no data writes** (see Production Changes).
- **Wording:** neutral in every tracked file for anything not fixed by this batch.

## 4-state UX
| Surface | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Print job panel | existing "Fetching Queue..." status | existing sync-error status; on a failed write the pending note is removed so the next live update restores the server value (the fallback) | list shows "No 3D print jobs in queue." and the main area hides; a deleted or archived selected job re-points to the first active job, or hides the main area when none is left | merged live row shown, selection kept |
| Phone stock tiles | static dashes ("—") until the first update | a tile list that is not exactly 6 entries is ignored and the tiles keep their last good values or dashes; a non-number shows "—" | dashes | six tiles with constant labels and colours |
| Phone history | existing "Syncing history from PC..." placeholder until the first message for the selected item (also shown again when the item changes) | new: constant text "History could not be loaded on the PC. Try again from the PC." (the Hub sends only a status flag, never the error text) | new: constant text "No recent adjustments logged for this item." | one expandable row per entry |
| Phone alert badge | existing static "Stock Healthy" until the first update | an unknown alert state is ignored (badge unchanged) | n/a | "REORDER ALERT" (red) or "Stock Healthy" (green) from constants |

## Security (XSS and RLS)
- Scanner baseline (security scout): 0 violations in the target files; the two advisory hits are outside this task. The phone page sinks were guarded by `safeHTML` (so the scanner does not report them): **the validator cannot prove item 2 with the scanner count** and must read the changed ranges and grep the phone page for `gridHtml`, `alertBadgeHtml`, `payload.html` and any `innerHTML` assigned from a message value (all must be gone).
- Item 2 fix, in one line: the phone page now builds the stock, history and alert displays from plain values instead of markup (sanitised markup was still markup; the sender's text could carry look-alike overlays or colour strings).
- Only the Hub's history error line changes (built as text).
- RLS: unchanged (see Global Constraints).

## Review Focus (riskiest first)
1. **`advancePrintStatus` (print-module.js:693-850).** It deducts inventory, writes the status and re-points the selection. Switching it to a captured `job`, adding pending notes before its first await and settling them on every exit (success, thrown error) must not change the finalize flow: one deduction, one `Archived` write, selection re-pointed once.
2. **In-place merge must not rewind a local click.** Sequences to test: click, then an older echo, then its own echo; and a live update arriving between the local change and the save in `advancePrintStatus` / `submitLayerzRun`.
3. **Phone page: nothing from a message reaches markup.** Markup in every text field renders as text; forged `gridHtml` / `html` / `alertBadgeHtml` / colour keys do nothing; `__proto__` / `constructor` as an alert state does nothing; caps hold (rows, string lengths).
4. **Recipe stock tile mapping.** Recipe tiles are not the same numbers as raw-item tiles (Prod Consumed = sold + production consumed; Proto Consumed is a number the old payload did not carry). A wrong mapping shows wrong stock on the count screen.
5. **Selection clean-up.** A selected job deleted or archived by another session, and a refresh while a job is selected: no dangling selection, no jump of a still-valid selection, list highlight correct.

## Files Touched
All website files. Two builders with disjoint files may run in parallel.

| Builder | Files |
|---|---|
| **B1 (print refresh, test-first)** | `assets/js/system-realtime-sync.js`, `assets/js/print-module.js`, `tests/print-queue-merge.test.js` (new), `tests/realtime-sync.test.js` (add one describe block) |
| **B2 (phone page + Hub senders, test-first, opus)** | `tools/remote-scanner.html`, `assets/js/inventory-module.js`, `tests/remote-scanner-bridge.test.js` |

Dispatcher (not a builder), in a **separate `chore(ledger)` commit** after validation: `tools/SK8Lytz_App_Master_Reference.md` (realtime paragraph at lines 229-233: print selection now merged with pending notes; `print_queue` line 568: add the column list and the part-name foreign key, which were undocumented; cycle-count message line ~1017: the Hub sends plain values only). Not committed: `scratch/*`.

Must keep passing, no edit expected: `tests/work-order-merge.test.js`, `tests/work-order-step-tracking.test.js`, `tests/comment-sync.test.js` (pins `selectPrintJob` / `deletePrintJob`), `tests/pairing-cyclecount-wiring.test.js` (phone-page harness slices the page source by byte markers: do not add a `<script>` block inside the body), `tests/csp-policy.test.js` (script order and SRI pins: do not add, remove or reorder script tags in `tools/remote-scanner.html` or `index.html`), `tests/pairing-hub-wiring.test.js`.

Not touched except its version stamps (the pre-commit hook re-stamps them): `index.html`. Not touched: `tools/remote-capture.html`, `assets/js/pairing-engine.js`, `package.json`, `scripts/*`, `eslint.config.mjs` (new code uses `window.` access; no new global needed), any migration, any edge function.

## Implementation Steps
Step 0 (dispatcher): `git branch --show-current` is `fix/hub-followups-2`; `npm test` and `npx eslint .` baselines saved; `node scripts/xss-audit.js > scratch/xss-before-hf2.txt`. Implementers never commit; one batch commit after validation. **Line numbers are as at commit 3bab70d: re-read each range before editing, they will shift.**

### Builder B1 — print refresh

**1. Tests first (red), `tests/print-queue-merge.test.js` (new, `@jest-environment jsdom`).** Use the `loadPure()` pattern from `tests/work-order-merge.test.js` (delete `window.NeoRealtimeSync`, `window.neoWoPending`, `window.neoWoTrack`, `window.neoPrintPending`, `window.neoPrintTrack`, then `window.eval(SRC)` with `supabaseClient` undefined). Fixed clock values only. Cases:
- *Pure core*
  1. exposes `NeoRealtimeSync.reconcileSelectedJob` (function), `window.neoPrintPending` (store with `mark/settle/entries/consume/clear`) and `window.neoPrintTrack`; `neoPrintPending !== neoWoPending`.
  2. `reconcileSelectedJob(target, incoming, store, now)` updates `target` in place: same object, same `wip_state` block object, gains the other session's key, `status` / `qty` / `label` updated, and the row is keyed by `id` (two jobs sharing one `wo_id` but with different `id` do not share notes).
  3. a pending key survives an older echo; its own echo clears the note; a note settled more than 15 s ago (`SETTLED_GRACE_MS`) is dropped and the incoming value wins; an unsettled note older than 60 s is dropped.
  4. an unreadable incoming step block keeps the local block (`unreadable: true`).
  5. `neoPrintTrack(job, {wip, fields})`: marks, `done(true)` settles (entry gets `settledAt`), `done(false)` removes, a second `done` is ignored; a job with no `id` returns a harmless handle.
- *print-module.js* (load the real file the way `tests/comment-sync.test.js` does: mocked DOM elements, mocked `supabaseClient`, `window.printQueueDB`; also `window.eval` the real realtime-sync source so the real `neoPrintTrack` exists):
  6. `reconcilePrintSelection()`: selected job removed from `printQueueDB` -> selection moves to the first non-archived job, that job's panel renders and the list re-renders; none left -> `printMainArea` hidden and a later writer call returns without writing; selected job now `Archived` -> same re-point; selected job still valid -> no change and no list re-render.
  7. `refreshPrintQueue()` with a selected job that has a pending local key and a fetched row carrying the older value: `currentPrintJob` stays the same object, the new list holds that object, the pending key is kept; fetched rows no longer contain the selected id -> selection cleared and `printMainArea` hidden (existing behaviour kept).
  8. `togglePrintTimerPause`, `startLayerzRun`, `toggleLayerzRunPause`: the write goes to the job that was selected when the click started (select another job while the update promise is pending: the `.eq('id', ...)` argument is still the first id); a pending note exists for the written keys before the update resolves and is settled after success and removed after an `{error}` result.
  9. `advancePrintStatus('Printing')` (no inventory math): the update payload has `status`, `started_at` and `wip_state.stage_start_time`; notes for those exist before the update resolves and are settled after; a live merge of an older row during the pending update does not change the written `stage_start_time`; on an update error the notes are removed and no exception escapes.
  10. source pins (cheap guards): `advancePrintStatus` and `submitLayerzRun` contain `const job = currentPrintJob` and call `trackPrintWrite(` before their update; `deletePrintJob` still contains its confirm and the re-point.

**2. Tests first (red), `tests/realtime-sync.test.js`:** new `describe('print_queue UPDATE merges into the selected job')`, modelled on the work-order block at lines 670-811 (`boot()`, `latest().handlers[0].cb`, `window.printQueueDB`, `window.currentPrintJob`, `window.renderPrintQueue = jest.fn()`, `window.reconcilePrintSelection = jest.fn()`, `window.renderActivePrintJob = jest.fn()`, `window.uuidToNameMap`, `afterEach` deletes them and clears `neoPrintPending`). Cases:
  1. selected job stays one object with its list entry (`window.printQueueDB[i]` and `window.currentPrintJob` both `toBe(selected)`), step block identity kept, other session's key and `status` merged.
  2. a detached selected copy (same id, different object) is merged and put back in the list.
  3. UPDATE for a different job replaces that list entry only; the selected object is untouched.
  4. nothing selected: entry replaced as before, no throw (with and without `window.currentPrintJob` defined).
  5. UPDATE for a job not in the list changes nothing.
  6. INSERT appends once (second identical INSERT ignored) and leaves the selection alone; DELETE of a known id splices and clears that job's pending notes; DELETE of an unknown id still queues `refreshPrintQueue` (exists today, keep green).
  7. a pending local key survives an older echo; own echo clears the note (mirror of work-order test at line 755).
  8. `part_name` rehydration from `uuidToNameMap` (`RECIPE:::` prefix stripped; `'Unknown Part'` fallback) still lands on the merged job.
  9. queued renders: `renderPrintQueue` once, `reconcilePrintSelection` called, then `renderActivePrintJob` with the selected id (via the getGlobal wrapper; after `await settle(60)`).
  10. the existing source check "every queued name has a getGlobal branch" (line 619) stays green.

  Run `npx jest tests/print-queue-merge.test.js tests/realtime-sync.test.js --coverage=false` and **show the new cases red** (cases 1-3, 7, 9 of this file and almost all of the new file fail on current code) before building.

**3. `assets/js/system-realtime-sync.js`**
- After `reconcileSelected` (line 448-455): extract a private helper `reconcileWith(idKey, target, incoming, store, now)` (the current body of `reconcileSelected` with `idKey` in place of `'wo_id'`). `reconcileSelected` delegates with `'wo_id'` (**behaviour unchanged; all work-order tests stay green**). Add `NeoRealtimeSync.reconcileSelectedJob = (t, i, s, n) => reconcileWith('id', t, i, s, n)`.
- After `window.neoWoPending` (line 458): add `window.neoPrintPending = NeoRealtimeSync.createPendingStore();` and `window.neoPrintTrack(job, changes)`, a twin of `neoWoTrack` (lines 466-481) keyed by `job.id` and using `neoPrintPending`. Prefer one small shared factory so the two trackers cannot drift.
- `getGlobal('renderActivePrintJob')` wrapper (lines 517-519): first call `window.reconcilePrintSelection()` when it is a function, then the existing `renderActivePrintJob(currentPrintJob.id)` when a job is still selected.
- After `mergeIntoSelectedWO` (line 772): add `getSelectedPrintJob()` (read `currentPrintJob` through `typeof`, like `getSelectedWO`) and `mergeIntoSelectedJob(existing, incoming)` (copy of `mergeIntoSelectedWO`: selected when `sel === existing` or ids match as strings; `reconcileSelectedJob` with `window.neoPrintPending`; return `sel`; on error warn and return `incoming`; unreadable block writes one `sysLog` line).
- Block 3b (lines 878-910): UPDATE becomes `printQueueDB[idx] = mergeIntoSelectedJob(printQueueDB[idx], newRecord)`; DELETE also calls `window.neoPrintPending.clear(oldId)` when an id is present. INSERT, the `part_name` mapping (881-891) and the queued renders (908-909) stay as they are.
- Verify: `npx jest tests/print-queue-merge.test.js tests/realtime-sync.test.js tests/work-order-merge.test.js tests/work-order-step-tracking.test.js --coverage=false`; `npx eslint assets/js/system-realtime-sync.js`.

**4. `assets/js/print-module.js`** (test-first: items 1-2 above are already red)
- Near line 24: add `trackPrintWrite(job, wipBlock, fields)` returning `window.neoPrintTrack(job, { wip: wipBlock, fields })` when that is a function, else `{ done() {} }`.
- After `selectPrintJob` (line 183): add `reconcilePrintSelection()` as specified in test 6; it calls `renderPrintQueue()` only when it changed the selection. Export it in the `window` block (lines 1203-1212) as `window.reconcilePrintSelection`.
- `refreshPrintQueue` (lines 48-67): before `printQueueDB = data`, if a job is selected and the fetched list contains its id as a different object, merge with `window.NeoRealtimeSync.reconcileSelectedJob(currentPrintJob, fresh, window.neoPrintPending, Date.now())` and put `currentPrintJob` into `data` at that index (same shape as `loadData` in `assets/js/system-app-core.js:653-662`, wrapped in try/catch so a merge problem leaves the list as fetched). The later `currentPrintJob = updated` then assigns the same object.
- Writers (all: capture `const job = currentPrintJob;` first; use `job` after every await; make sure the block being written is attached: `if (!job.wip_state) job.wip_state = w;`):
  - `togglePrintTimerPause` (1022-1043), `startLayerzRun` (1046-1064), `toggleLayerzRunPause` (1066-1083): after the local change, `const track = trackPrintWrite(job, w, null);` then `let ok = false; try { await update(...).eq('id', job.id); ok = !error; ... } finally { track.done(ok); }`; the success render becomes `if (currentPrintJob && currentPrintJob.id === job.id) renderActivePrintJob(job.id)`.
  - `submitLayerzRun` (1108-1157): mark right before the update at line 1134 (after `w.runs.push(r)` / `w.active_run = null`), settle in a `finally`; the three later `currentPrintJob.*` reads (1139-1152) use `job`.
  - `advancePrintStatus` (693-850): the finalize-modal branch (699-747) is synchronous and may keep `currentPrintJob`. From line 749 on use `job`. Mark **right after** `updatePayload.wip_state = currentWip` (line 780) with `fields` = `status`, plus `started_at` / `completed_at` when present in the payload, **before** the first await (the inventory math at 791 / 810). Settle with `done(true)` right after the update succeeds (line 828) and `done(false)` in the existing `catch` (line 846) and on the `if (error) throw` path. Lines 830-834 become `job.status = updatePayload.status || newStatus; if (job.status === 'Archived' && currentPrintJob === job) currentPrintJob = printQueueDB.find(j => j.status !== 'Archived') || null;`.
  - `deletePrintJob` (852-886): after the delete succeeds add `if (window.neoPrintPending) window.neoPrintPending.clear(localJob.id)`; rest unchanged.
- Verify: `npx jest tests/print-queue-merge.test.js tests/comment-sync.test.js tests/realtime-sync.test.js --coverage=false`; `npx eslint assets/js/print-module.js`.

### Builder B2 — phone page and Hub senders (opus)

**1. Tests first (red), `tests/remote-scanner-bridge.test.js`.**
*Update existing cases:*
- line 450: `expect(p.planning.alertState).toBe('reorder'); expect(p.planning).not.toHaveProperty('alertBadgeHtml');`
- line 477 (`ECHO.planning`): replace `alertBadgeHtml: '...'` with `alertState: 'reorder'` (the expectations at 496-497 and 522 stay: text `🚨 REORDER ALERT`, background contains `rgb(239, 68, 68)`).
- line 643 (`PC_HISTORY_UPDATE` case): payload becomes `{ itemKey: '', status: 'ok', rows: [{ itemName: 'hist-ok', isRecipe: false, reasonCode: 'r', delta: 1, valuationImpact: 1, operatorEmail: 'o', dateText: 'd', previousStock: 0, countedStock: 1, avgUnitCost: 1, notes: '' }] }`; accepted check unchanged (`textContent` includes `hist-ok`).
- line 642 (`PC_STOCK_UPDATE` case) and the Hub history test at 733-774 stay valid unchanged.

*New cases (phone, using `loadScannerPage`, `giveDirectory`, `chooseItem`; a small `linkedPhone()` helper that sends `PAIRING_ACK`):*
1. raw item: `PC_STOCK_UPDATE { itemKey:'RAW-1', netStock: 3, tiles:[1,2,3,4,5,6] }` -> six `.stock-badge` children of `#mobileStockPanel`; labels exactly `PURCHASED`, `PROTO CONS.`, `PROD CONS.`, `TOTAL CONS.`, `SCRAPPED`, `EXPECTED STOCK`; values `1`..`6`; ids `ccMobilePurchasedVal`, `ccMobileProtoVal`, `ccMobileProdVal`, `ccMobileConsVal`, `ccMobileScrapVal`, `ccMobileNetStockVal` exist once each.
2. recipe: `itemKey:'RECIPE:::Kit'` -> labels `PROD PRODUCED`, `PROTO PRODUCED`, `PROD CONSUMED`, `PROTO CONSUMED`, `SCRAPPED`, `EXPECTED STOCK`.
3. markup and forged keys: `tiles:['<img src=x onerror=alert(1)>', 2, 3, 4, 5, 6]` plus `gridHtml:'<b id="injG">x</b>'`, `labels:['<u id="injL">x</u>']` -> no `img`, `#injG`, `#injL` in the panel; the first tile shows `—`; `gridHtml` is not used.
4. wrong shape (`tiles` missing, 5 entries, not an array, an object) -> panel unchanged, nothing thrown.
5. history ok: rows whose `itemName`, `reasonCode`, `operatorEmail`, `notes` contain `<img onerror>`, `"><b id=injB>`, `</div><u id=injU>` -> text shows literally; no injected elements; `details` count equals row count; a forged `color: 'url(http://x)'` / `style` field in a row is not applied (the delta badge colour is `rgb(16, 185, 129)` for a positive delta and `rgb(239, 68, 68)` otherwise; the valuation colour follows the same rule with `>= 0`).
6. history caps: 150 rows -> at most 100 rendered; a 10 000-character `notes` -> at most 500 characters; non-numeric `delta` shows `—`, not `NaN`.
7. history states: before any message the Loading text "Syncing history from PC..." is present; `status:'empty'` -> exactly "No recent adjustments logged for this item."; `status:'error'` -> exactly "History could not be loaded on the PC. Try again from the PC."; an unknown `status` is ignored.
8. forged markup key: `PC_HISTORY_UPDATE { html:'<p id="injH">x</p>' }` and the old shape do nothing (container still shows the Loading text, no `#injH`).
9. history for a different item than the selected one is ignored; choosing another item resets the history area to the Loading text.
10. alert badge: `alertState:'reorder'` -> text `🚨 REORDER ALERT`, red; `'healthy'` -> `✅ Stock Healthy`, green; `'bogus'`, `'__proto__'`, `'constructor'`, a number, and a forged `alertBadgeHtml` leave the badge unchanged.
11. source pins on `tools/remote-scanner.html`: no `gridHtml`, `alertBadgeHtml` or `payload.html` text; no `innerHTML` / `outerHTML` / `insertAdjacentHTML` assignment inside the `PC_STOCK_UPDATE`, `PC_HISTORY_UPDATE` handlers or `renderPlanningFromPc` (slice each by its start marker and assert).

*New cases (Hub senders, using the existing PC harness `linkPhoneOnPc`):*
12. `selectStockzAuditItem` for a raw item and for a recipe item (`window.inventoryDB` / catalog fixtures as the existing test near line 600 does): `PC_STOCK_UPDATE` payload has **no** `gridHtml` key, has `tiles` = array of 6 finite numbers; raw order `[purchased, protoConsumed, prodConsumed, totalConsumed, scrapped, expected]`; recipe order `[prodProduced(b), protoProduced(pb), prodConsumed(sold + c_prod), protoConsumed(c_proto), scrapped, expected]`. The existing `cost` before the recipe branch pin at lines 625-632 stays true.
13. `refreshStockzAuditHistory` with a claimed pairing and `window.currentAuditItemKey` set: the `PC_HISTORY_UPDATE` payload keys are exactly `deviceNonce`, `itemKey`, `status`, `rows`; **no** `html`; each row has exactly `itemName, isRecipe, reasonCode, delta, valuationImpact, operatorEmail, dateText, previousStock, countedStock, avgUnitCost, notes`; text fields are raw (not escaped) and capped (120 / 60 / 120 / 40 / 500); at most 100 rows; zero rows -> `status:'empty'`, `rows:[]`; a database error -> `status:'error'`, `rows:[]`, and no error text anywhere in the payload; nothing is sent when no item is selected (unchanged).
14. Hub's own history panel: an error message containing markup shows as text (covers the trivial `e.message` fix below).
15. `ccBuildPlanningPayload()` returns `alertState` in `{'reorder','healthy'}` (set from the badge state) and no `alertBadgeHtml`; the source pin "share one planning builder" (two uses of `planning: ccBuildPlanningPayload()`) stays true.

Run `npx jest tests/remote-scanner-bridge.test.js --coverage=false` and **show the changed and new cases red** before building.

**2. `assets/js/inventory-module.js`** (Hub senders; no Hub layout changes)
- `ccBuildPlanningPayload` (1439-1447): drop `alertBadgeHtml`; add `alertState` read from the badge (`badge.dataset.alertState`), included only when it is exactly `'reorder'` or `'healthy'`.
- `updateStockzAuditROPSimulator` (3145-3174): where it sets the badge text and colour (3166-3172) also set `badge.dataset.alertState = 'reorder'` / `'healthy'` (Hub display unchanged).
- `selectStockzAuditItem` payload (2340-2371): remove `gridHtml` (line 2348). Keep the existing keys and their order (`cost` stays before the recipe branch). After the recipe / raw branch add `payloadToSend.tiles = [...]` with six **numbers** in the orders given in test 12 (parse with `parseFloat(...) || 0`; recipe `c_proto` is read from `i.prototype_consumed_qty`, which the old payload did not send). The older keys `purchased`, `proto`, `prod`, `cons` are no longer read by the phone page; leave them (removing them is a separate tidy-up, see Out-of-scope).
- `refreshStockzAuditHistory` (2891-3021): build the plain rows from `data` in the same loop that builds the panel markup (reuse the `itemKey`, `displayName`, `isRecipe`, `dateStr`, `deltaVal`, `valImpact` already computed; slice strings to the caps; `dateText = dateStr`). Replace the broadcast at 3014-3016 with `ccSendToPhone('PC_HISTORY_UPDATE', { itemKey: window.currentAuditItemKey, status: rows.length ? 'ok' : 'empty', rows })` (only when `window.currentAuditItemKey` is set, as today). The empty branch (2914-2917) must also broadcast `status:'empty'` before it returns. The catch (3017-3020) must broadcast `{ itemKey, status:'error', rows: [] }` (no message text). The Hub panel's layout is unchanged.
- **Trivial fix in passing (line 3019):** build the error line with `document.createElement('div')`, `textContent = '✕ Error loading history: ' + message`, then `historyContainer.replaceChildren(node)` instead of interpolating `e.message` into markup. Keep the existing look (same inline style string via `style.cssText`).
- Verify: `npx jest tests/remote-scanner-bridge.test.js tests/pairing-cyclecount-wiring.test.js tests/pairing-hub-wiring.test.js --coverage=false`; `npx eslint assets/js/inventory-module.js`.

**3. `tools/remote-scanner.html`** (phone page; no new `<script>` block in the body, no script-tag changes)
- Add a small CSS block to the page's existing `<style>` (ends near line 605): `.stock-badge--expected` (the amber border, background and shadow now inline on the static EXPECTED tile at line 679; also `font-size:18px` for its value), and history classes (`.hist-row`, `.hist-summary` as Flexbox, `.hist-arrow` with the open rotation via `.hist-row[open] .hist-arrow { transform: rotate(90deg); }`, `.hist-detail`, `.hist-note`, `.hist-empty`, `.hist-error`) plus the hover highlight and marker hiding equivalent to the Hub's rules. Keep existing `.stock-grid`, `.stock-badge`, `.stock-label`, `.stock-val`. Rows stay at least 48px high (summary `min-height: 48px`).
- Add phone-side constants near the other page constants: `RAW_TILES` / `RECIPE_TILES` (label + colour per tile and the six `ccMobile*Val` ids, labels exactly as in test cases 1-2), `ALERT_STATES` (`reorder`: text `🚨 REORDER ALERT`, background `#ef4444`, text colour white; `healthy`: text `✅ Stock Healthy`, background `#10b981`, white), `HISTORY_MAX_ROWS = 100`, per-field string caps (120 / 60 / 120 / 40 / 500), and fixed texts for the history Empty and Error states. Lookups use `Object.prototype.hasOwnProperty.call` and `typeof === 'string'`.
- Small pure helpers: `fmtQty(v)` (`Number(v)`; non-finite -> `—`; otherwise round to 2 decimals and drop trailing zeros), `capText(v, n)` (string only, sliced), `isRecipeKey(k)`.
- `PC_STOCK_UPDATE` handler (1183-1211): replace the `gridHtml` block (1198-1203) with `renderStockTiles(payload.itemKey, payload.tiles)`: ignore unless `Array.isArray(tiles) && tiles.length === 6`; otherwise rebuild `#mobileStockPanel` with `replaceChildren(grid)` where `grid` is a `div.stock-grid` (columns style set through `grid.style.gridTemplateColumns`) of `div.stock-badge` tiles (`span.stock-label` and `span.stock-val` with `textContent`; label colour from the constant via `style.color`). Also, when `payload.itemKey` differs from the item the history area last showed, reset the history area to the Loading text. Existing netStock / cost / planning code unchanged.
- `PC_HISTORY_UPDATE` handler (1225-1237): replace the body with `renderHistoryFromPc(payload)`: require `payload.itemKey` equal to the selected item (same rule as `PC_PLANNING_UPDATE` at 1220); `status` of `'empty'` -> Empty text; `'error'` -> Error text; `'ok'` with an array -> at most 100 rows, each a `details.hist-row` > `summary.hist-summary` + `div.hist-detail` built with `createElement` and `textContent` (name with a `title` attribute set through `setAttribute`, `FG` / `Raw` tag from `isRecipe === true`, reason, delta badge, valuation `+$` / `-$` with `Math.abs(...).toFixed(2)`, operator, date text, previous / counted stock, average unit cost, notes block only when notes is non-empty). Colours come from two constants chosen by sign. Anything else (including the old `html` key) is ignored. Remove the long comment at 1229-1233.
- `renderPlanningFromPc` (1625-1654): replace the `alertBadgeHtml` block (1643-1653) with: if `typeof p.alertState === 'string'` and it is an own key of `ALERT_STATES`, set `alertBadge.textContent`, `style.background` and `style.color` from the constant; otherwise leave the badge alone.
- Leave the local `window.safeHTML` wrapper (909-923) and the DOMPurify script tag in place even if no call site remains (script and SRI pins in `tests/csp-policy.test.js`; removal is separate tidy-up, owner question 3).
- Verify: `npx jest tests/remote-scanner-bridge.test.js tests/pairing-cyclecount-wiring.test.js tests/csp-policy.test.js --coverage=false`; `node scripts/xss-audit.js` (no new hit; then read the changed ranges by hand).

### Dispatcher after both builders
1. `npm test` and `npx eslint .` (compare with Step 0); `node scripts/xss-audit.js > scratch/xss-after-hf2.txt`.
2. Validation swarm in parallel: `xss-validator` (prove the phone sinks are gone by reading and grep, see Security), `test-lint-runner`, `test-guide-generator`; then the built-in `/security-review`.
3. Claude's read-only browser step (Chrome 120+, `http://127.0.0.1:5500`, owner logs in): the print queue tab loads with no console error; in the console `typeof window.reconcilePrintSelection`, `typeof window.neoPrintTrack` and `typeof window.NeoRealtimeSync.reconcileSelectedJob` are `"function"`; select a print job and confirm the panel renders. The phone page check is covered by the page harness tests; the live phone check is the owner's step.
4. One code commit (code and tests), then one `chore(ledger)` commit for the Master Reference.

## Production Changes (owner approval)
Your "proceed" approves all of these:
- **No database changes, deploys or data writes.** No migration, no edge function, no production data write. The change ships as static website files with the normal push to `main` at `/ship-it` (the pre-commit hook bumps the version stamp).

## UI Topology
**None.** No button, modal or element is added, removed or moved. The phone page's stock panel, history area and alert badge keep their ids and place; their content is now built from values. No Mermaid blueprint change is needed.

## Database Changes
**None.** No table, column, row rule or routine changes. `print_queue` (website) and the stock-history table (website, read only) are used as they are. No rollback file is needed and the Master Reference `## Database Schemas` section needs no schema change; the dispatcher's documentation fix for the undocumented `print_queue` columns is listed under Files Touched.

## Version skew
There is no message version field. After the deploy the owner must **reload every open Hub tab and every open cycle-count phone page once**:
- An old phone page with the new Hub ignores the new keys: the stock tiles keep dashes, the history stays on "Syncing history from PC...", the badge does not change.
- A new phone page with an old Hub ignores the old keys (the Hub's old messages carry no `tiles`, no `rows`, no `alertState`): same dashes and Loading text.
- There is deliberately **no markup fallback** on the phone page (the fallback would keep the weakness). The print selection fix is page code only, so a Hub tab opened before the deploy keeps the old behaviour until reloaded.

## Owner questions (numbered, default first)
1. **How much protection for print writers?** Default: **the same pending-notes protection as work orders** (a second store for print jobs; five writers register a note before they save and settle it after), because merging in place alone could rewind a status change that is mid-save. Alternative: merge only, with writers working on a private copy of the step block (smaller change, but an older echo can briefly rewind a quick second click).
2. **When the phone's selected item changes, what does the history area show?** Default: **the "Syncing history from PC..." text until the Hub sends that item's history; history for any other item is ignored** (so it can never show another item's rows). Alternative: keep showing the previous item's rows until new ones arrive.
3. **Phone page leftovers.** Default: **leave the phone page's now-unused sanitiser wrapper and its library tag in place** (the script-order and integrity pins in `tests/csp-policy.test.js` cover them; removing them is a separate tidy-up). Alternative: remove both in this batch and update those pins.

## Out-of-scope findings
Single leftovers list (final tags set by the dispatcher in validation, 2026-12-26).
- 1 related item reviewed and held back from this batch -> 🚫 No task: below threshold
- 1 related print-job edge case, not covered by this fix -> 🚫 No task: below threshold
- 4 minor housekeeping items -> 🚫 No task: below threshold

## Follow-ups
- 1 item reviewed and held back (from planner and security scout) → 🚫 No task: below threshold
- 1 related print-job edge case, not covered by this fix (from planner) → 🚫 No task: below threshold
- the two yield modals could act on a different job after another window removed the selected one (from the test-guide writer) → ✅ Fixed (this batch: each modal now refuses when its job is no longer selected)
- the phone History tab waits for the PC to send history after an item change (from the test-guide writer) → 🚫 No task: below threshold
- plan's testing summary named the wrong tab (from the test-guide writer) → ✅ Fixed (this batch)
- 4 minor housekeeping items (from planner and builders) → 🚫 No task: below threshold
- 1 item reviewed outside this batch (from the security check) → 🚫 No task: below threshold
- 2 advisory notes outside this task (from the security check) → 🚫 No task: below threshold
- test-run console noise from the sanitiser fallback (from tests and lint) → 🚫 No task: below threshold
- a saved-time note can age out instead of clearing on its own echo, with no visible effect (from the print builder) → 🚫 No task: below threshold

## Test Plan (summary)
- Automated, red first then green: `npx jest tests/print-queue-merge.test.js tests/realtime-sync.test.js tests/work-order-merge.test.js tests/work-order-step-tracking.test.js tests/comment-sync.test.js tests/remote-scanner-bridge.test.js tests/pairing-cyclecount-wiring.test.js tests/pairing-hub-wiring.test.js tests/csp-policy.test.js --coverage=false`, then `npm test` and `npx eslint .` (compare with Step 0).
- Manual guide (the test-guide generator writes the final one; each step tagged READ-ONLY or WRITES DB):
  - **Print refresh [WRITES DB: print jobs]** — two browser windows signed in as the owner. In window A open **MAKERZ → LAYERZ** card (print queue) and select a print job. In window B change the same job (pause the timer, start a run). Expect window A to show the change within a second without reload, and a click in A afterwards (pause or resume) keeps B's change. Delete the selected job in B: A moves to the next job or shows the empty state. Archive it in B: same.
  - **Phone page [WRITES DB: count records only if Save is pressed]** — open **STOCKPILEZ → STOCKZ card → 📦 Cycle Counts**, scan the QR code with the phone, choose a raw item and then a recipe item: six tiles with the right labels and numbers; open the **History** tab on the PC then on the phone: rows expand; an item with no adjustments shows the empty text; change a planning slider: the badge flips between red and green.
  - Regression: Hub history panel, work-order step clicks, the green "Live" sync indicator.
