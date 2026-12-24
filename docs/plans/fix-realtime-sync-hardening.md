# Plan: Realtime Sync Hardening (sign-out cache clearing, TASKZ catch-up, targeted deletes)

**Task:** `fix/realtime-sync-hardening`
**Type:** bug, backend, security
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** Archived task `fix/orderz-live-sync-followups` (`tools/SK8Lytz_Bucket_List.md:61`, "Logged as debt, not fixed: a sales DELETE miss still triggers a full reload; `salesDB` stays in memory after sign-out; TASKZ has no long-absence catch-up") plus the 2026-12-23 ship-review minors for the same branch.

## Goal
Make the live-sync layer clean up after itself: no previous user's cached data survives a sign-out, TASKZ recovers after a long absence, and a missed DELETE or a cascade of deletes no longer causes avoidable full reloads or a stale red "load error" label.

## Items
1. **Clear cached datasets on sign-out.** The only reset today is the declaration `let salesDB = [];` (`index.html:4814`), run once at page load. `handleAuthEvent` -> `SIGNED_OUT` (`assets/js/system-realtime-sync.js:1143-1164`) resets sync state and queued renders but touches no data cache. Clear `salesDB` and the other module-level caches (`productsDB` `index.html:4782`, `inventoryDB` 4789, `workOrdersDB` 4791, `printQueueDB` 4817, `window.taskEngineDB` `assets/js/task-engine.js:15-16`, `processedSalesDB`), by emptying in place (not rebinding), then repaint once so no view shows the previous session's rows.
2. **TASKZ long-absence catch-up.** `runCatchUp` (`system-realtime-sync.js:1090`) is sales-ledger-first; Tier 2 (lines 1126-1129) only queues `loadData`, and `teFetchAllData` (`task-engine.js:63`) is not part of it. Add a Tier-2 call that refetches the task engine caches (via `getGlobal`/`queueRender`, through the existing focus guard) when the gap is `>= TIER2_GAP_MS`.
3. **Targeted sales DELETE.** On a cache miss the handler queues a full `loadData` (`system-realtime-sync.js:581-588`, miss branch at 586-587). A miss means the row is not in the cache, so there is nothing to remove: skip the reload (or fetch only the missing id if the cache is stale by design). Decide per the `sales_ledger` paging notes in `tests/ledger-paging.test.js`.
4. **Coalesce cascade deletes.** `queueRender('loadData')` is also the miss path for `work_orders` (`system-realtime-sync.js:521-528`). A parent delete that cascades produces many DELETE events; confirm how `queueRender` dedupes by name and add a trailing debounce / single-flight so a burst yields one reload.
5. **Stale red `loadError` label after a quick sign-out/in.** `neogleamz:ledger-load-failed` / `-loaded` listeners (`system-realtime-sync.js:1232-1242`) have no `authEpoch` guard, while `loadData` dispatches them from `index.html:5506` / `5511`. A failure that resolves after sign-out sets `state.loadFailed = true` for the next session. Stamp the epoch into the event `detail` (or compare on receipt) and ignore late events; SIGNED_OUT already resets `loadFailed` at line 1154.
6. **Tests.** Add to `tests/realtime-sync.test.js` (62 existing cases): sign-out clears caches; sign-out -> sign-in leaves a clean label and no stale `loadFailed`; late load-failed event after sign-out is ignored; TASKZ catch-up fires after a long gap; a DELETE miss does not call `loadData`; a delete burst yields one reload. Each needs a failing test first.

## Security Considerations
- Items 1 and 5 are data-isolation fixes: on a shared device the next login must not see the prior user's in-memory rows. RLS is unchanged; the server already gates reads.
- No new HTML sinks. Any label text stays fixed-text (no error strings from the network); if a view repaint is touched, use only `window.safeHTML(x)` direct calls, never the ternary form.
- Vanilla JS only, no `var`; clear arrays with `length = 0` / key deletion so existing references stay valid.

## Database Changes
None.

## Deploys & Owner Approvals
None. Front-end only; ships through `/ship-it` to GitHub Pages.

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test` (including the new cases above), `npx eslint .`, `node scripts/xss-audit.js` (0 violations).
- Manual: sign in, open ORDERZ and TASKZ, sign out, sign in as another account: no stale rows flash; label shows Connected. Hide the tab for over 2 minutes, return: TASKZ refreshes without a page reload.

## Files Touched
- assets/js/system-realtime-sync.js
- index.html
- assets/js/sales-module.js
- assets/js/task-engine.js
- tests/realtime-sync.test.js

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
