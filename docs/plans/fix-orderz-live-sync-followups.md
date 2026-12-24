# Plan: ORDERZ Live-Sync Follow-ups

**Branch:** `fix/orderz-live-sync-followups`
**Logged by:** `/idea-intake` — 2026-12-23
**Context:** leftovers from `fix/orderz-missing-latest-orders` (shipped v1.6.2). That fix made ORDERZ recover after a dropped connection; these are the gaps found while building and reviewing it.

## Goal

Close the silent failures and dead code left in the live-update path, without changing the ORDERZ behaviour that now works.

## Items

1. **Dead refetch names.** `getGlobal` in `assets/js/system-realtime-sync.js` (~lines 9-90) maps names that do not exist: `teFetchTaskEngineData` (real function is `teFetchAllData` in `task-engine.js`), `fetchWorkOrders` and `fetchInventoryData`. A DELETE that misses the cache therefore does nothing for those tables. Fix: point each at a real refetch, or remove the branch and rely on `loadData`.
2. **Ignored task events.** The `task_comments` and `task_activity` branches (~158-178) write to `taskEngineDB.task_comments` / `taskEngineDB.task_activity`, but the cache keys are `comments` and `activity`. Those events are dropped. Fix: correct the keys and add a test.
3. **Silent `loadData` failure.** The catch in `loadData` (`index.html` ~5359) logs and returns, and the cache stays stale with no visible state. Fix: surface an error state on the sync label (the existing `#liveSyncStatus` pattern) and keep the stale rows visible.
4. **Hidden ORDERZ render errors.** The catch in `renderSalesTable` (`assets/js/sales-module.js` ~960) only writes a sysLog line and leaves the previous table on screen. Fix: show a visible error state in the table area (4-state UX), using fixed text.
5. **Queued repaints after logout.** On `SIGNED_OUT`, `pendingRenders`, `debounceTimers` and the focus-guard watchdog are not cleared (~1104-1108), so deferred renders (including `loadData`) can fire for up to 10 s after sign-out. Fix: clear them in the sign-out path.
6. **Stale red label after logout.** An in-flight `runCatchUp` that returns empty after `SIGNED_OUT` sets the error state (~1049-1072). Fix: guard `setIndicator('error')` with `state.signedIn`.

## Security Considerations

- No new data sinks. All status text stays fixed strings via `textContent`.
- No new listeners; the fixes remove or clear timers only.

## Vanilla JS / UI Constraints

- No `var`, no inline handlers. Items 3 and 4 add UI state only: no new buttons, so no new delegator tokens. If a new element is added, update the Master Reference Mermaid node and the nomenclature baseline in the same change.

## Verification

- Unit tests: refetch name resolution (item 1), task event keys (item 2), error state on `loadData` failure (item 3), sign-out clears timers (item 5), stale error guard (item 6).
- Manual: DevTools → Network → Offline, go online, then sign out while a catch-up is running; the label must not show red after sign-out.
- `npm test`, `npx eslint .`, `node scripts/xss-audit.js --warn` clean.

## Files Touched

- assets/js/system-realtime-sync.js
- assets/js/sales-module.js
- index.html
- tests/realtime-sync.test.js
- tests/orderz-ledger-visibility.test.js
- tools/SK8Lytz_App_Master_Reference.md (only if a new element is added; synced at `/wind-down`)
