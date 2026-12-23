# Execution Plan: ORDERZ goes stale (latest orders missing until hard refresh)

**Branch:** `fix/orderz-missing-latest-orders`
**Planner pass:** 1 (supersedes the "Fix direction" and "Files Touched" of `docs/plans/fix-orderz-missing-latest-orders.md`; that intake file stays as the history record)
**Date:** 2026-12-23
**Status:** HALT for owner approval before any code is written (CLAUDE.md planning-gate).
**DB / RLS / edge-function change:** none. No Supabase migration. Rollback is a pure code revert.
**Scope rule (coordinator):** the sales ORDERZ path plus the shared channel status / reconnect / catch-up. Other tables only piggyback on `loadData(true)`; the dead refetch names are not fixed here beyond what the catch-up needs (which is nothing).

---

## 0. Plain-English summary (for the owner)

ORDERZ shows a copy of the orders list that the page loads once. New orders are supposed to be pushed into that copy live through a "live updates" connection to Supabase. That connection can quietly stop working (laptop sleep, Wi-Fi change, an expired login token). Today the app does not notice, does not reconnect, and does not catch up on what it missed, so new orders never show until you refresh. PACKERZ is fine because it asks the database again every time you open it.

The fix, in one line: notice when live updates stop, say so in a small label, reconnect automatically, and re-read the orders list whenever the connection comes back, the laptop wakes up, the network returns, you log in, or you open ORDERZ.

---

## 1. Verification of the intake plan against live code (stale items corrected)

| # | Intake claim | Live code finding | Verdict |
|---|---|---|---|
| V1 | Subscribe callback at `system-realtime-sync.js:569-573` only handles `SUBSCRIBED` | Confirmed: one `if (status === 'SUBSCRIBED')` that only logs. | Correct |
| V2 | Focus guard `queueRender` at "~44-80" | **Lines 103-140** (`getGlobal` map is 9-90; `queueRender` is `:105-140`). | Stale line numbers |
| V3 | Sales handler at `260-278` | Mutation block **259-277**, repaint fan-out **278-287** (`renderSalesTable`, `fetchUnfulfilledOrders`, `renderActualNetList`, `renderSimulatorOrder`, `renderCeoTerminal`, `renderUnifiedBuilderTable`, `renderLtvWhalesTable`, `renderVelocityzFGI`, `renderAnalyticsDashboard`, `updateHubStats`). | Partly stale |
| V4 | "`loadData(true)` is cheap, one keyset page" | **Wrong.** `loadData` (`async function loadData(silentUpdate = false)`, `index.html:5120-5360`, an implicit global from the inline script; `getGlobal` reaches it via `window.loadData`, `:44`) fetches **9 tables**, resets `inventoryDB`/`productsDB`/`laborDB`/`pricingDB`/`sopsDB`/`aliasDB`, repaints 8 views (`:5340`) with **no focus guard**. Its `catch` (`:5359`) only logs and returns, so callers cannot detect failure, and `salesDB` is assigned only at `:5270` after **all** queries succeed (one failing table keeps the old ledger). Only the sales fetch (`:5130`) is cheap. | Corrected: add a sales-only refresher |
| V5 | "Reuse existing refetchers `teFetchTaskEngineData`, `fetchInventoryData`, `fetchWorkOrders`" | **Those names do not exist.** `getGlobal` returns `null` for them (`:40`, `:42`, `:43`), so the `queueRender` DELETE fallbacks at `:173` and `:215` silently do nothing. Real names: `teFetchAllData` (`task-engine.js:63`), `refreshPrintQueue` (`print-module.js:26`), `fetchWebhookLogs` (`sales-module.js:2794`), `fetchUnfulfilledOrders` (`packerz-module.js:73`). Inventory and work orders reload **only** inside `loadData`. Also latent: the `task_comments`/`task_activity` branches (`:160`) are no-ops because `taskEngineDB` keys are `comments`/`activity`. | Corrected; recorded as debt, not fixed here |
| V6 | H1 sub-theory: realtime mutates a different array than `renderSalesTable` reads | **Ruled out.** `let salesDB` is a global lexical binding (`index.html:4669`), reassigned at `:5270`; the realtime handler does a fresh `typeof salesDB` lookup per event (`system-realtime-sync.js:14, 156`) and `renderSalesTable` reads bare `salesDB` (`sales-module.js:831`). | Ruled out |
| V7 | "No `visibilitychange` / `online` handler anywhere" | Confirmed repo-wide: no `visibilitychange`, `online`, `offline`, `pageshow` listener, no `navigator.onLine`. | Correct |
| V8 | Files touched includes `assets/js/sales-module.js` | Not needed. ORDERZ entry is `showSalezPane('bridge')` (`index.html:5406-5419`), which only re-renders from memory and never refetches. Keep `sales-module.js` out unless the fixture test finds a real throw. | Corrected |
| V9 | H2 (render throws on the new rows) | Owner's hard refresh rendered them, so the render path does not throw on them. Note `renderSalesTable`'s catch (`sales-module.js:~960`) only calls `sysLog`, so a future throw would leave the old table silently; out of scope here, the fixture test is the regression guard. | Ruled out by Phase 0 |
| V10 | Publication / RLS | Per owner: `sales_ledger` in `supabase_realtime`, policy `authenticated_full_access`. Not re-queried by this planner (no DB tool). Production migration `20261223071428` is applied (lead-verified), unrelated to this bug. | Accepted as given |

---

## 2. Which cause(s) the code supports

### Cause A: no recovery path (SUPPORTED, primary)
- `system-realtime-sync.js:97` creates the channel once; `:569-573` ignores `CHANNEL_ERROR`, `TIMED_OUT`, `CLOSED`.
- No code ever resubscribes, refetches after a gap, or reacts to wake/online. Realtime does not replay missed inserts, so every webhook INSERT during a gap is lost from `salesDB` until `loadData` runs again (only at boot and some mutations).
- Same hole affects `taskEngineDB`, `inventoryDB`, `workOrdersDB`, `printQueueDB`, `aliasDB`, `productsDB` (same channel).

### Cause B: the login token may never reach Realtime (PLAUSIBLE, cannot be confirmed from this repo)
- The channel is created while the script is parsed (`index.html:6615` loads `system-realtime-sync.js` synchronously; channel at `system-realtime-sync.js:97`), **before** the session exists on a fresh login (`signInWithPassword`, `index.html:4920`) and before `getSession()` resolves on a reload (`index.html:4957`).
- The repo never calls `realtime.setAuth(...)`, never passes an `accessToken` option, and never registers `onAuthStateChange` (no matches in any `.js`/`.html`). Client: `index.html:4630` (`autoRefreshToken: true`, `sessionStorage`), library `supabase-js@2.110.0` from CDN (`index.html:15`).
- supabase-js is understood to call `realtime.setAuth` on `SIGNED_IN` and `TOKEN_REFRESHED` and push the token to joined channels. But a tab that joined with the **anon** key before a fresh login (no prior session) may stay RLS-filtered, and a page reload with a stored session (`INITIAL_SESSION`) may join before the token is known. A channel joined as anon still reports `SUBSCRIBED`, yet `authenticated_full_access` silently drops every event: it looks healthy and is not.
- **Discovery Mode:** this library behavior is deduced, not from the Master Reference. Step S0 verifies it from the pinned CDN file. The design below is correct under either answer: **a successful login and every `TOKEN_REFRESHED` forces unsubscribe, token push, resubscribe, then a catch-up refetch.**

### Cause C: focus guard can defer a repaint for a long time or forever (SUPPORTED, secondary)
- ORDERZ renders a Type `<select>` on every row (`sales-module.js:929`, inside `#salesTableWrap`, a `.table-wrap`, `index.html:2312`). A `<select>` keeps focus after you change it.
- `queueRender` (`:105-111`) defers whenever focus is on INPUT/TEXTAREA/SELECT inside `.table-wrap, .task-list, .executive-pane, ...`, and flushes only on that element's `blur`.
- Defects (lines 103-140):
  1. Wrong-element listener removal (leak): `triggerRenders` calls `document.activeElement.removeEventListener('blur', ...)` (`:113`), but at blur time `activeElement` is `body`, so the original listener is never removed; a new closure is added per deferral.
  2. Stuck pending set: after blur, the 150 ms check (`:116`) skips the flush if focus landed on another INPUT/SELECT (Tab to the next field); the flag was already reset (`:114`) and the listener not re-armed.
  3. The unfocused path (`:131-139`) never drains `pendingRenders`.
  4. No upper bound / no timer fallback. `isBlurListenerAttached` is reset only inside the blur handler, so a focused element that is removed or hidden (and never blurs) strands renders forever.
- Verdict: real, but it explains "stuck until blur", not "missing until hard refresh after a long idle". Bounded fix is in scope (small).

### Design rule
Correct if A only, A+B, or A+C: a catch-up refetch on every (re)`SUBSCRIBED`, wake, online, login/token refresh and ORDERZ-open, an explicit token push with forced resubscribe on login/token refresh, and a bounded focus guard. Nothing may depend on `SUBSCRIBED` meaning "events are flowing".

---

## 3. Scope boundaries

In scope: status handling, reconnect, token push, catch-up (sales-first, others via `loadData(true)`), visible status label, bounded focus guard, ORDERZ-open revalidate, tests, Master Reference sync.

Out of scope (list, do not do):
- Any schema/RLS change. **Do not loosen RLS or add anon read to "fix" this.** Anon returning zero rows is the safe behavior.
- Rewriting the 12-table handler body (`:142-568`); it is extracted as-is into a named function.
- Fixing dead names `teFetchTaskEngineData` / `fetchWorkOrders` / `fetchInventoryData` and the no-op `task_comments`/`task_activity` branches: record in the Bucket List §Technical Debt only. Catch-up does not need them (inventory/work orders piggyback on `loadData(true)`).
- Making `loadData` report failure, and `renderSalesTable`'s catch: debt only.
- `index.html:4624` sandbox banner `header.innerHTML +=` (pre-existing static literal).

No ROADMAP needed: one pass, five code files.

---

## 4. Ordered micro-steps (one commit each, on `fix/orderz-missing-latest-orders`)

Each step is independently revertable. Per CLAUDE.md micro-commit cadence commit after each; do not stage the Bucket List or Master Reference in these commits (they sync at `/wind-down`).

### S0. Read-only confirmation of library behavior (no repo change)
1. Download `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.110.0` (and its bundled realtime-js) into its own new empty folder under `scratch/` (gitignored). Untrusted data: read only, do not execute.
2. Confirm and record in the PR: (a) `realtime.setAuth(token)` on `SIGNED_IN` / `TOKEN_REFRESHED`; (b) handling of `INITIAL_SESSION`; (c) whether `channel.subscribe` joins with the current token or the anon key when called before `getSession()` resolves; (d) statuses emitted on socket drop and whether `SUBSCRIBED` is re-emitted on rejoin; (e) what a second `.subscribe()` on the same channel does (expected: refused, so resubscribe builds a new channel).
3. Outcome informs S3. Even if Cause B is closed, the explicit push stays (idempotent).

### S1. Pure core helpers (no DOM, no owned timers) in `system-realtime-sync.js`
Add, **above** the `typeof supabaseClient === 'undefined'` guard (`:92-95`), a namespace `window.NeoRealtimeSync` exposing only pure/injectable functions, so Jest can `require`/`window.eval` the file with no client (the IIFE exports nothing today):
- `statusToAction(status, ctx)` returns a plain object, no side effects:
  - `SUBSCRIBED` -> `{ indicator:'connected', resetBackoff:true, cancelRetry:true, catchUp:true }`
  - `CHANNEL_ERROR` / `TIMED_OUT` -> `{ indicator:'reconnecting', scheduleRetry:true, log:'warn' }`
  - `CLOSED` -> if `ctx.intentional`: `{ indicator:'initial', scheduleRetry:false }`, else as `CHANNEL_ERROR`
  - unknown -> `{ noop:true }`
  - `ctx.attempt >= 3` upgrades `reconnecting` to `error`; `ctx.online === false` gives `{ indicator:'offline', scheduleRetry:false }` (wait for `online`, do not hammer).
- `nextBackoffMs(attempt, rand)`: base 1000 ms, factor 2, cap 30000 ms, equal jitter: `cap_n = min(30000, 1000 * 2^attempt)`, `delay = cap_n/2 + rand() * cap_n/2`. `rand` injectable.
- `createCatchUpScheduler({ run, now, setTimer, clearTimer, debounceMs, minGapMs })`: trailing debounce (default 1500 ms), minimum gap between runs (10000 ms; 30000 ms for reason `orderz-open`), in-flight coalescing (at most one rerun), merged reason set, injected clock/timers. Returns `{ request(reason), cancel(), isBusy() }`.
- `decodeJwtRole(token)`: pure, returns `authenticated` / `anon` / `unknown` (never throws); used **only** for a diagnostic log. The token string is never logged or stored.
- Pass-through `window.NeoRealtimeSync.requestCatchUp(reason)` is attached later by S3.
- No `var`; `const`/`let`; no inline handlers.

### S2. Sales-only refresher and replace guard in `neogleamz-engine.js`
Placed after `window.fetchAllSalesLedgerRows` (`:1652-1676`), reusing it unchanged:
- `window.planLedgerReplace(currentRows, fetchedRows, lastFingerprint)` (pure) returns `{ ok, reason, changed, added, removed, fingerprint }`.
  - **Refuse** (`ok:false, reason:'empty-fetch'`) when `fetchedRows` is empty while `currentRows` is not. An anon or expired token makes RLS return **zero rows with no error**; replacing would blank ORDERZ to "No sales synced yet." (`sales-module.js:907`).
  - `changed` = id sets differ, or djb2 fingerprint (over id + serialized raw fields, sorted by id) differs from `lastFingerprint`.
- `window.refreshSalesLedger({ reason })` (async): if a refresh is in flight return the same promise; require `window.neoLedgerLoadedAt` (stamped by `loadData`, S5) else resolve `{ skipped:'not-loaded' }`; call `window.fetchAllSalesLedgerRows(supabaseClient)`; on error/no data resolve `{ ok:false, error }` leaving `salesDB` **untouched**; run `planLedgerReplace`; refused or unchanged resolves without touching state; otherwise rehydrate `internal_recipe_name` from `window.uuidToNameMap` with the same rule as `loadData` (`index.html:5248`, strip `RECIPE:::`), **replace in place** (`salesDB.length = 0; salesDB.push(...rows)`) so every holder of the array reference stays valid, stamp `neoLedgerLoadedAt` and the fingerprint, resolve `{ ok:true, changed:true, added, removed }`.
- Race with realtime events during the fetch: `window.neoLedgerRefresh = { inFlight, touched }`; the handler records sales_ledger events into `touched` (keyed by id; DELETE = tombstone) while a refresh is in flight; after the replace, re-apply entries so a mid-fetch webhook row is not lost.
- Never touches the DOM or repaints; the realtime module owns the one repaint list (S3).

### S3. Channel lifecycle, status handling, token push, catch-up (`system-realtime-sync.js`)
Refactor, do not rewrite:
1. **Extract** the `channel.on('postgres_changes', ..., payload => {...})` body (`:142-568`) into `function handleChange(payload)`, logic unchanged. At its top, if `table === 'sales_ledger'` and a refresh is in flight, record into `touched`.
2. Hoist the sales repaint list (`:278-287`) into `const SALES_REPAINT_FNS = [...]` used by **both** the handler and the catch-up so they cannot drift. Catch-up repaints through `queueRender(fn)` (focus-guarded), only when `changed`.
3. State (module-private): `{ channel, generation, lastStatus, attempt, retryTimer, intentional, lastSubscribedAt, hiddenAt, offlineAt }`.
4. `connect()`:
   - `generation += 1`; capture `gen` in closures.
   - `await supabaseClient.auth.getSession()`; no session -> indicator `initial` (hidden on the login screen) and return (auth listener calls `connect()` later).
   - `await Promise.resolve(supabaseClient.realtime.setAuth(session.access_token))`, then log `[Realtime Sync] join token role: <decodeJwtRole>` (role only).
   - Build a **new** `supabaseClient.channel('neogleamz-global-sync')`, `.on('postgres_changes', { event:'*', schema:'public' }, handleChange).subscribe(cb)`. `cb(status)` first ignores stale callbacks (`gen !== generation`; removing the old channel itself emits `CLOSED`, which must not start a retry loop), then applies `statusToAction`.
5. `teardown(intentional)`: set flag, clear `retryTimer`, `supabaseClient.removeChannel(state.channel)` in try/catch, null the channel. Resubscribe is always `teardown(false)` then `connect()`; never `.subscribe()` twice on one channel (S0 item e).
6. `scheduleRetry()`: one timer at a time (`clearTimeout` first), delay `nextBackoffMs(attempt)`; on fire, do nothing if `lastStatus === 'SUBSCRIBED'` (library may have rejoined by itself), else `teardown(false); connect()`. `attempt` resets on `SUBSCRIBED`. Unlimited attempts, delay capped at 30 s. If `navigator.onLine === false`, do not schedule; wait for `online`.
7. **Auth listener (registered once):** `supabaseClient.auth.onAuthStateChange((event, session) => { setTimeout(handle, 0); })` (defer; supabase-js can deadlock on async client calls inside the callback).
   - `SIGNED_IN` and `INITIAL_SESSION` with a session: **force** `teardown(false); connect()` (fresh join with the pushed token) then catch-up (`reason:'login'`; the `not-loaded` skip covers boot, and `loadData` stamps the ledger after).
   - `TOKEN_REFRESHED`: push the new token, **force** `teardown(false); connect()`, catch-up (`reason:'token'`). Cost: a sub-second rejoin about hourly; the catch-up closes any gap.
   - `SIGNED_OUT`: `teardown(true)`, indicator hidden. (Today the old channel keeps running under a dead identity.)
8. **Window/document listeners (registered once, guarded by `window.__neoRealtimeSyncBooted`; never inside `connect()`):**
   - `visibilitychange` to visible: `await supabaseClient.auth.getSession()` (lets supabase-js refresh an expired token after sleep), push token, rebuild if `lastStatus !== 'SUBSCRIBED'`, and **always** request a catch-up (a half-dead socket after sleep can still read `SUBSCRIBED` for about 30 s). Record `hiddenAt` on hidden. `pageshow` (persisted) treated like visible.
   - `online`: `teardown(false); connect()`, request catch-up. `offline`: indicator `offline`, cancel retry.
9. **Catch-up executor** `runCatchUp({ reasons, gapMs })` (the scheduler's `run`):
   - **Tier 1 (always, first):** `await window.refreshSalesLedger(...)`; on `changed`, `SALES_REPAINT_FNS.forEach(queueRender)`. `renderSalesTable` dispatches `neogleamz:processed-sales`, repainting the STATZ/ORDERZ hub cards (`neogleamz-engine.js:1596`) and rebuilding/re-rendering PROFIT FORENSICZ (`profit-forensicz-module.js:1727`). On `ok:false`: indicator `error` ("Orders could not be refreshed"), schedule another catch-up with the same backoff; keep stale rows on screen.
   - **Tier 2 (only when the gap was at least 120 s and reason is `visible`/`online`/`resubscribed`/`token`... excluding `orderz-open`):** `queueRender('loadData')` (maps to `loadData(true)`, `:44`) so inventory, work orders, aliases, recipes, landed costs also catch up. Goes through the focus guard, so it waits while you type; runs strictly after tier 1. Because `loadData`'s catch swallows errors, no success signal is available; the executor logs only. **Owner decision Q2.** The task engine and print queue are not covered in this pass (debt).
   - On success update the indicator title with "Last synced hh:mm:ss".
10. **Triggers into one scheduler instance:** `SUBSCRIBED` (every one), `visible`/`pageshow`, `online`, `login`, `token`, `orderz-open` (S6). Debounce 1500 ms, min gap 10 s (30 s for `orderz-open`), coalesced. Expose `window.NeoRealtimeSync.requestCatchUp`.
11. **Cleanup:** one `retryTimer`, one scheduler timer; window/document listeners and the auth listener registered exactly once; `connect()`/`teardown()` never add DOM listeners. `window.NeoRealtimeSync._debug()` returns `{ generation, lastStatus, attempt }` (no secrets) for tests.

### S4. Bounded focus guard (`system-realtime-sync.js:103-140`)
Minimal, same function (this is the Boy Scout item):
- Capture `const el = document.activeElement`; attach `blur` with `{ once:true }` on **that** element (fixes defects 1, 2); on blur, flush when focus is not in another guarded field, else keep pending and re-arm on the new element.
- **Hard cap:** the first deferral starts a `deferralWatchdog` timer (default 10000 ms); when it fires, flush `pendingRenders` regardless of focus (this also covers a focused element that was removed or hidden and never blurs, defect 4). Blur flush clears it.
- Any unfocused `queueRender` call (`:131-139`) drains `pendingRenders` too (defect 3), then runs its own render.
- Keep the 50 ms per-render debounce, `getGlobal` lookups and console log.
- Risk to state in the PR: a forced flush while a `<select>`/`<input>` is focused re-renders the table and drops that focus. Acceptable; the cap is owner-tunable (Q4).

### S5. Indicator element and `loadData` stamp (`index.html`)
1. **One new non-interactive element** as the first child of `.top-controls` (`index.html:1784`), before `#btnUnmappedSkuAlert` (`:1785`, the nearest header-badge precedent): `<span id="liveSyncStatus" class="status-bar status-idle" role="status" aria-live="polite" hidden>`. Existing classes only (`status-bar`, `status-idle`, `mod-working`, `mod-success`, `mod-error`; CSS `index.html:592-596`). No new class, button, inline handler or `data-click` token. Inline `margin-top:0; white-space:nowrap` to neutralize `margin-top:auto`. The existing `#statusMaster` (`:3146`, via `setMasterStatus` `:4763`) is **not** reused: it lives inside one pane and is hidden after 3 s. `#termStatusIcon` is not reused: `sysLog` overwrites it on every log line. Verify wrapping at narrow widths (`index.html:945-985, 1089`).
2. All text via `textContent`; state via `className` swap among existing classes plus `data-state`; last sync via `setAttribute('title', ...)`. **No `innerHTML`, no `safeHTML`, no DB values in the element** (fixed strings only; raw errors go to `console.warn`).
3. `loadData`: immediately after `salesDB = saleR.data || [];` (`index.html:5270`) add `window.neoLedgerLoadedAt = Date.now();` and store the fingerprint. One-line additions; nothing else in `loadData` changes.
4. States and exact fixed text:

| State | When | Text | Class |
|---|---|---|---|
| initial | logged out (hidden), or before the first connection after login | "Live updates: connecting..." | `status-idle` |
| connected | `SUBSCRIBED` | "Live" (title: "Last synced hh:mm:ss") | `mod-success` |
| reconnecting | `CHANNEL_ERROR`/`TIMED_OUT`/`CLOSED` (first 2 attempts); also "Refreshing orders..." during a catch-up after a gap | "Live updates paused, reconnecting..." | `mod-working` |
| error | attempt >= 3, or catch-up failed | "Live updates offline, still retrying. Orders may be out of date." | `mod-error` |
| offline | `navigator.onLine === false` | "Offline. Will reconnect when the network returns." | `mod-error` |

   `role="status"` announces politely on text change only.
5. Adding an element triggers the Mermaid update (section 7).

### S6. ORDERZ-open revalidate (`index.html:5414`)
In `showSalezPane`, after `if (paneId === 'bridge') renderSalesTable();` add a non-blocking `window.NeoRealtimeSync.requestCatchUp('orderz-open')` (guarded by an existence check). Behavior: paint from memory instantly (stale-while-revalidate, no spinner), then a debounced revalidate (30 s min gap) repaints only if the data changed. Decision: **yes**, entering ORDERZ revalidates (one keyset page, 93 rows today); it backstops any residual cause including Cause B. Not added to other panes this pass.

### S7. Tests (section 8) and docs (section 7)

---

## 5. Security checklist

| Item | Plan |
|---|---|
| XSS | No new `innerHTML`/`insertAdjacentHTML`/`outerHTML`/`document.write`. Indicator uses `textContent`/`className`/`setAttribute` with fixed strings. If an HTML string ever becomes unavoidable: direct `element.innerHTML = window.safeHTML(html)` only; **never** the forbidden ternary `window.safeHTML ? window.safeHTML(x) : x`. No print window, so no print-path DOMPurify. |
| Inline handlers | None. No new `data-click` token. |
| Token handling | JWT never logged, stored or put in the DOM; only the decoded `role` string is logged. No hardcoded keys. |
| RLS | Unchanged. `authenticated_full_access` stays. Realtime applies RLS with the subscriber JWT, which is why the forced token push and resubscribe matter. No anon policies. The `empty-fetch` refusal (S2) stops an RLS-empty response from wiping the in-memory ledger. |
| Console | Status transitions logged without row data. |
| Scanner | Run `node scripts/xss-audit.js` before and after; no new hits in touched files. |
| Load on Supabase | Backoff + jitter + debounce + min gap + in-flight coalescing: worst case about 1 sales query (one page) per 10 s; `loadData` tier 2 only after 2+ minute gaps. |

## 6. Vanilla JS and UX compliance

- No `var`, no framework, native DOM, no Node shims, no `position:absolute` or negative-margin layout hacks. Web Bluetooth untouched.
- **4-state UX:** indicator table in S5. ORDERZ itself: Loading = silent revalidate (stale-while-revalidate, no blanking; "Refreshing orders..." label); Error = stale rows stay plus red label, never an empty table; Empty = existing "No sales synced yet." (`sales-module.js:907`), reachable only for a genuinely empty ledger (S2 guard blocks the failed/RLS-empty case); Success = repaint only when data changed.
- **UI mutex:** not applicable. No mutation button, no DB write (reads only). If the owner later wants "Refresh now" (Q5): `window.executeWithButtonAction('btnLiveSyncRefresh','Refreshing...','Updated!', async () => {...})`, a bounded button, a `data-click` token, plus a Mermaid node.
- **Zero-refresh propagation after a catch-up that changed data:** `SALES_REPAINT_FNS` = `renderSalesTable` (ORDERZ; plus via `neogleamz:processed-sales`: STATZ/ORDERZ hub cards `neogleamz-engine.js:1596`, PROFIT FORENSICZ journal rebuild and open-dialog re-render `profit-forensicz-module.js:1727`), `fetchUnfulfilledOrders` (PACKERZ queue; skip if its container is not visible, since it flashes "Querying Supabase edge nodes..." `packerz-module.js:79`), `renderActualNetList`, `renderSimulatorOrder`, `renderCeoTerminal`, `renderUnifiedBuilderTable`, `renderLtvWhalesTable`, `renderVelocityzFGI`, `renderAnalyticsDashboard` (confirm `analytics-module.js` calls `.destroy()` on existing ChartJS instances before repaint; fix if not), `updateHubStats`. All via `queueRender`, so the focus guard still protects typing.
- No new localStorage keys.

## 7. Docs, schema, Mermaid (Master Reference)

- **Schema:** none; `## Database Schemas` untouched. State "no schema change" in the PR.
- **Mermaid Architectural Blueprint** (`tools/SK8Lytz_App_Master_Reference.md`, subgraph `Global [Global Header Triggers]`, line 44; no realtime node exists today): add one non-interactive node, e.g. `LiveSyncStatus[Live Sync Status Label<br>DOM: liveSyncStatus<br>Non-interactive: Live / reconnecting / offline]`; no edges to modals.
- **DOM Binding Dictionary** (section 6, line 574): add `#liveSyncStatus` (owner file, states, fixed texts).
- **Realtime section, BOTH copies** (bullets at `:217` and `:341`; the Reference duplicates sections): document status handling, backoff, token push with forced resubscribe on login/token refresh, catch-up triggers (`SUBSCRIBED`, visible, online, login, token, ORDERZ open), the 10 s focus cap, `window.refreshSalesLedger`, `window.NeoRealtimeSync`.
- Reference/ledger syncs are exempt from per-task micro-commits; do at `/wind-down`.
- Cache-bust `?v=` strings (`index.html:6612-6627`) and `assets/js/system-version.js` are bumped by `scripts/bump-system-version.js` via the pre-commit flow; do not hand-edit.

## 8. Tests

Two new files, existing patterns (`@jest-environment jsdom`, `window.eval` of classic scripts as `tests/profit-journal.test.js:29`). `tests/setup.js` needs **no change** (it sets `window.salesDB` at `:59` and a `sysLog` stub but no `supabaseClient`); tests set `window.supabaseClient = mock` (same trick as `tests/comment-sync.test.js:55`). `jest.config.js` `testMatch` already covers `tests/**/*.test.js`.

### `tests/realtime-sync.test.js` (new)
Pure (load the file with no client; the namespace is defined above the early-return guard):
1. `statusToAction`: table test for `SUBSCRIBED`, `CHANNEL_ERROR`, `TIMED_OUT`, `CLOSED` (intentional vs not), unknown, `attempt >= 3` upgrade, `online:false` gives no retry.
2. `nextBackoffMs`: with `rand` 0 and 1 assert the envelope for attempts 0..8, never above 30000, never below half the capped step, lower bound non-decreasing.
3. `createCatchUpScheduler` with a fake clock: 10 rapid requests give one run; min gap enforced; `orderz-open` uses 30 s; a request during a run gives exactly one rerun; `cancel()` clears timers; reasons merged.
4. `decodeJwtRole`: authenticated / anon / garbage / empty / non-base64 never throw.
5. `planLedgerReplace` (engine): refuses empty fetch vs non-empty current; `changed` false when identical, true for add/remove/edit; fingerprint stable under row order.

Mock-channel jsdom (fake timers, `jest.isolateModules`/fresh `window.eval` per test; mock `window.supabaseClient = { channel, removeChannel, auth:{ getSession, onAuthStateChange }, realtime:{ setAuth }, from }`; `channel()` returns chainable `{ on(){return this}, subscribe(cb){ store cb; return this } }`):
6. Boot with a session: `setAuth` called with the token **before** `subscribe`; indicator `connected` after `SUBSCRIBED`; exactly one catch-up requested.
7. `CHANNEL_ERROR`: indicator text is the fixed string via `textContent` (assert no child elements); after the backoff the old channel is removed and a **new** one created; the old channel's late `CLOSED` is ignored; one retry timer pending.
8. Three failures give `error`; then `SUBSCRIBED` resets attempt and state.
9. `online`: with `navigator.onLine` false no retry; dispatch `online` reconnects and requests catch-up. `visibilitychange` to visible requests a catch-up even when `SUBSCRIBED`; five in a row yield one run.
10. Listener hygiene: five full resubscribe cycles, then spy counts: `visibilitychange`/`online`/`offline`/`pageshow` each registered exactly once; auth listener once.
11. Auth: `SIGNED_IN` and `TOKEN_REFRESHED` push the token, force a new channel and request catch-up; `SIGNED_OUT` tears down and hides the indicator.
12. Focus guard: focus a `<select>` inside `.table-wrap`, queue a render: deferred; advance 10 s: flushed (cap); Tab to a second input: pending still flushes eventually; a focused element removed from the DOM does not strand renders; no listener accumulation.
13. Handler regression: dispatch a fake `sales_ledger` INSERT through the registered `postgres_changes` callback: `salesDB` gets the row and `renderSalesTable` is queued (proves the S3.1 extraction preserved behavior).
14. Catch-up failure: `refreshSalesLedger` resolves `{ ok:false }`: indicator `error`, `salesDB` unchanged, follow-up scheduled. Tier 2: gap under 120 s does not queue `loadData`; 120 s+ does, after tier 1.

### `tests/orderz-ledger-visibility.test.js` (new, regression fixture; rules out H2)
Pattern from `tests/profit-journal.test.js:22-34`: minimal DOM (`#salesTableWrap`, hub stat spans), real engine, `window.eval` of the real `sales-module.js` with the `__renderSalesTableForTest` export, `window.getEngineTrueCogs` stub.
- Rows: exact shapes from 2026-12-23: Etsy `#E-4291758953`; `#1082` (`shopify_draft_order`, `NEEDS ATTENTION`, `actual_sale_price: 0`); `#1081` (web); `#1080` (tiktok); a few older rows. **Implementer first runs one read-only `select` in the Supabase dashboard for these order ids and copies the real column values (Source, transaction_type, fulfillment fields); do not invent values.** Synthetic UUID ids.
- Assertions: `runForensicAccounting` per group and `renderSalesTable()` do not throw; `salesEngineTotals.count` equals the ledger row count; distinct `order_id` in `processedSalesDB` equals the distinct order count; `#E-4291758953` and `#1082` appear in `#salesTableWrap` text; `neogleamz:processed-sales` dispatched with matching `rowCount`/`orderCount`.
- Refresh path: seed `salesDB` with older rows, mock `fetchAllSalesLedgerRows` to return older + newest, call `refreshSalesLedger`: new rows present, same array reference, `neoLedgerLoadedAt` stamped; an empty successful fetch does **not** wipe `salesDB`; an event recorded in `touched` during the refresh survives the replace.

### Gates
`npm test`, `npx eslint .` (extend the `/* global */` header at `system-realtime-sync.js:1` as needed), `node scripts/xss-audit.js` all clean before the post-task validation swarm.

## 9. Manual verification (owner)

Environment: Chrome, `http://127.0.0.1:5500` or live, logged in. FULFILLZ -> PACKERZ is the control (it always re-queries).

1. **Baseline label:** log in, open **REVENUEZ -> ORDERZ**. A small "Live" label appears at the left of the top-bar buttons.
2. **Offline catch-up:** DevTools -> Network -> "Offline". Within seconds the label reads "Offline. Will reconnect when the network returns." While offline, get one new order ingested (a test Shopify draft order, or someone with dashboard access inserts a row). Wait 30 s, set Network back to "No throttling". Expected: label goes to reconnecting, then "Live"; within about 5 s the order appears in ORDERZ **without a refresh**; STATZ hub card, ORDERZ hub card and (if open) PROFIT FORENSICZ include it.
3. **Sleep/wake:** leave ORDERZ open, sleep the laptop a few minutes, ingest an order meanwhile, wake. Expected: it appears within seconds.
4. **Tab switch:** background the tab 5 minutes, ingest an order, return. Expected: it appears after switching back.
5. **Open-pane revalidate:** from the REVENUEZ hub, ingest an order, click ORDERZ. Expected: table paints at once, new order appears within a couple of seconds.
6. **Focus guard:** in ORDERZ change a row's **Type** dropdown and leave it focused; ingest an order. Expected: ORDERZ updates within 10 s anyway. Check the dropdown still works.
7. **Error state:** DevTools -> Network -> request blocking for `*.supabase.co/*`. After about three failed retries the label turns red "still retrying. Orders may be out of date."; the table does not blank. Unblock: back to "Live", table refreshes.
8. **Logout/login:** log out, log in. Label hidden on the login screen, "Live" after login; an ingested order appears live. (This exercises the fresh-login anon-join case.)
9. **Console diagnostic (answers Cause B):** after login the Console shows `[Realtime Sync] join token role: authenticated`. If any run shows `anon`, Cause B was real and the forced resubscribe corrects it.
10. **Totals cross-check:** ORDERZ distinct orders equal `select count(distinct order_id) from sales_ledger` (83 on 2026-12-23); PROFIT FORENSICZ journal still closes with Residual $0.00.

Database verification: no DB writes by this change. Supabase dashboard -> table `sales_ledger` is read-only evidence for steps 2-3.

## 10. Rollback

- Pure code; no data, RLS or migration. Each micro-step is one commit; revert in reverse order (S6, S5, S4, S3, S2, S1). `main` auto-deploys, so a revert commit restores prior behavior (ORDERZ returns to "stale until refresh").
- Partial: reverting S3 (and S5/S6, which depend on it) leaves the pure helpers and engine refresher unused and harmless.
- Existing behavior touched: the handler extraction (S3.1) and focus-guard rewrite (S4); tests 13 and 12 guard them.

## 11. Files Touched

- `assets/js/system-realtime-sync.js` (pure helpers, channel lifecycle, status handling, token push, forced resubscribe on login/token refresh, catch-up, bounded focus guard)
- `assets/js/neogleamz-engine.js` (`planLedgerReplace`, `refreshSalesLedger`, fingerprint)
- `index.html` (`#liveSyncStatus` in `.top-controls`; `neoLedgerLoadedAt` stamp in `loadData` near `:5270`; ORDERZ-open call in `showSalezPane` near `:5414`)
- `tests/realtime-sync.test.js` (new)
- `tests/orderz-ledger-visibility.test.js` (new)
- `tools/SK8Lytz_App_Master_Reference.md` (Mermaid Global node, DOM Binding Dictionary entry, both copies of the Sitewide Real-Time Synchronization section; synced at `/wind-down`, excluded from micro-commits)
- `tools/SK8Lytz_Bucket_List.md` (Technical Debt: dead `teFetchTaskEngineData`/`fetchWorkOrders`/`fetchInventoryData`, no-op `task_comments`/`task_activity` branches, `loadData` swallows errors, `renderSalesTable` catch only logs; `/wind-down` only)
- Not touched: `assets/js/sales-module.js` (unless the fixture test finds a real throw), `tests/setup.js`, `jest.config.js`, any Supabase table/RLS/edge function.

For `/bucketlist` batch grouping: Batch 1 = `assets/js/neogleamz-engine.js` + `tests/orderz-ledger-visibility.test.js` (S2). Batch 2 = `assets/js/system-realtime-sync.js` + `tests/realtime-sync.test.js` (S1, S3, S4). Batch 3 = `index.html` (S5, S6) after 1-2 land.

## 12. Open questions for the owner (each with a proposed default)

1. **Small status label in the top bar.** OK to add a small label that says "Live" normally and "Live updates paused, reconnecting..." when the connection drops? It is only text, not a button. *Default: yes, always shown (quiet green "Live" when healthy).* Alternative: show only when there is a problem.
2. **After a long absence (laptop asleep or tab hidden 2+ minutes), should the app also quietly reload inventory, work orders and the other cached lists, not just orders?** They have the same weakness. Reloading can briefly repaint the screen you are on. *Default: yes, but only when you are not typing in a field, otherwise it waits until you finish.* (Task list and print queue are not included in this fix.)
3. **Should the app also re-check orders on a timer (say every 5 minutes) while the page is open, as an extra safety net?** *Default: no. It re-checks when the connection comes back, when you wake the laptop or return to the tab, when you log in, and when you open ORDERZ.* Say yes if you still ever see a missing order after this fix.
4. **If you are in the middle of a dropdown or text field, how long may a new order wait before the screen updates anyway?** *Default: 10 seconds.* Trade-off: after a forced update that dropdown loses focus and you may need to click it again.
5. **Do you want a "Refresh now" button?** *Default: no.* Automatic refresh should make it unnecessary, and a button adds a new control to the screen map.
6. **For the record (not a blocker):** when the orders went missing, had the tab been open a long time (overnight, through laptop sleep, or across a network change), or had you just logged in? That tells us which cause hit you; the fix covers both.
