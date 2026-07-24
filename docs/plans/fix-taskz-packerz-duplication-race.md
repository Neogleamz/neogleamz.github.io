# Implementation Plan: fix/taskz-packerz-duplication-race

## Task Summary
Close a check-then-act race in `window.teEnsureFulfillmentTasks` that creates duplicate `taskz` rows for PACKERZ orders when concurrent calls overlap in flight. The race is triggered from 7 uncoordinated call sites (pane navigation, realtime events, unguarded Packerz buttons) and exposed by the absence of a database unique constraint on `taskz(metadata->>'linked_order_id')` for Packerz tasks. Fix in three layers: (1) database unique constraint via migration, (2) client-side in-flight promise lock (reusing the existing `teGetOrCreateSectionId` pattern), (3) UI mutex hardening on unguarded Packerz buttons. Also clean up the existing duplicate rows for orders #1048, #1049, #1050 once the race is sealed.

## Source
Derived from ADR: [docs/architecture/taskz-packerz-duplication-race.md](../architecture/taskz-packerz-duplication-race.md) (whiteboard session + dual investigation sweep, 2026-07-23).

## Background Evidence (from the ADR & Investigations)

### Root Cause
`window.teEnsureFulfillmentTasks` ([assets/js/task-engine.js:3054-3112](../../assets/js/task-engine.js)) does a classic check-then-act (TOCTOU) race:
1. `SELECT` which order IDs already have a task (`metadata->>'linked_order_id'` in scope)
2. For any order not found, `INSERT` a new task row

If two concurrent calls overlap, both see "no task exists" and both insert, producing two distinct `taskz` rows (different UUIDs) with identical metadata. The existing duplicate rows for orders #1048, #1049, #1050 (each appearing twice in the UI) are real database rows, not render-layer artifacts.

### Why Now
Triggered from 7 uncoordinated call sites:
- Pane navigation (`index.html:5022`) — no "already loading" guard, repeatable via nav arrows
- Global realtime sync (`system-realtime-sync.js:278`) on every `sales_ledger` mutation, 50ms debounced per call
- Packerz action handlers (`packerz-module.js:1356, 1445, 2296, 2398`) + `neogleamz-engine.js:1104` — some guarded with `executeWithButtonAction`, several not
- The race manifests when a multi-line-item order's `sales_ledger` rows arrive as separate realtime events >50ms apart, each triggering `fetchUnfulfilledOrders()` → `teEnsureFulfillmentTasks()` independently

### Operational Risk
Two independent task rows for the same order enable double-work (two fulfillment workers fulfilling the same physical order, or one row marked "Complete" while the other rots as "TODO" forever, masking actual completion status). Not cosmetic.

### Pattern Validation
The codebase already contains a proven, working fix for an equivalent race: `teGetOrCreateSectionId` ([task-engine.js:2845-2899](../../assets/js/task-engine.js)) uses an in-flight promise cache keyed by title (`teInFlightSections`) to make concurrent get-or-create calls safe. This same idiom is the template for this fix.

## Files Touched
- **Database migration:** `supabase/migrations/` (new file — timestamp + `_add_taskz_packerz_unique_index.sql`)
- **Client-side race fix:** `assets/js/task-engine.js` (in-flight promise lock on `teEnsureFulfillmentTasks`)
- **UI mutex hardening:** `assets/js/packerz-module.js`, `assets/js/system-event-delegator.js` (add `executeWithButtonAction` guards)
- **Ledger/ADR references:** `tools/SK8Lytz_Bucket_List.md`, `docs/architecture/taskz-packerz-duplication-race.md` (no edits; purely linked)
- **One-time data cleanup:** direct Supabase query/manual cleanup of duplicate rows for orders #1048-#1050 (no code file touched; scripted via Node CLI or Supabase dashboard, outside this codebase)

## Implementation Strategy

### Layer 1: Database Unique Constraint (Load-Bearing Fix)

**Migration file:** `supabase/migrations/20260723000001_add_taskz_packerz_unique_index.sql`

Create a partial unique expression index on `taskz`:
```sql
CREATE UNIQUE INDEX idx_taskz_packerz_linked_order_id 
ON taskz ( (metadata->>'linked_order_id') ) 
WHERE metadata->>'type' = 'packerz' 
  AND NOT is_archived;
```

This ensures that for any given `linked_order_id` scoped to Packerz-type, non-archived tasks, the database will reject a duplicate insert with a constraint violation (e.g., `unique_violation` error code).

**App-side handling in `task-engine.js:3098` (the INSERT line):**
Wrap the insert in a try-catch that treats the constraint violation as a benign no-op — "another concurrent call already created this task, so our work is done."

### Layer 2: Client-Side In-Flight Promise Lock

**In `task-engine.js`, add a module-level cache** (following the existing `teInFlightSections` pattern at line 2858):

```js
const teInFlightFulfillmentTasks = new Map(); // keyed by order_id
```

**Refactor `teEnsureFulfillmentTasks`:**
For each order in the input batch:
1. Check if an in-flight promise already exists for that `order_id` in the cache
2. If yes, await and return that promise (concurrent caller gets the same resolution)
3. If no, create a new promise for the SELECT + INSERT flow, cache it, execute it, then remove it from cache on completion
4. This prevents overlapping calls to both run a SELECT and INSERT for the same order — the second caller just waits for the first to finish

This is the proven pattern from `teGetOrCreateSectionId:2858-2860, 2878, 2893-2894`.

### Layer 3: UI Mutex Hardening

Add `window.executeWithButtonAction` guards (the project's double-submit mutex) to:

1. **`click_showFulfillzPane_packerz`** in `system-event-delegator.js:647-649` — wrap the `showFulfillzPane('packerz')` call
2. **`click_unarchivePackerzOrder`** in `system-event-delegator.js:1354-1357` — wrap the order unarchive logic
3. **`executePackerzCompletion`** inside Packerz's own local `data-app-click` delegator (`packerz-module.js:2208-2246`, the `'executeCompletion'` branch) — wrap the completion handler

This prevents user-driven double-clicks from triggering overlapping calls to `fetchUnfulfilledOrders()`, which would themselves cascade into the race condition.

### One-Time Data Cleanup

Orders #1048, #1049, #1050 each have two `taskz` rows with the same `metadata->>'linked_order_id'` and `metadata->>'type'='packerz'`. After the database constraint is live (migration deployed), either:
- Query the rows and manually identify which duplicate to archive/delete (heuristic: keep the one with earlier `created_at`, or the one with real status/owner activity, depending on live data inspection)
- Or, use a Supabase dashboard query/script to delete the redundant copies in batch

This is a one-off manual step, not a code change — flagged during brainstorm as "the investigation already has context loaded," so no value in deferring.

## Design-Decision Fidelity Check (Against ADR)

- ✅ All three fix layers are bundled per user approval (not DB-only, not DB+client without UI hardening)
- ✅ Database constraint is the only layer that closes the race across tabs/sessions
- ✅ Client-side lock reuses the existing `teGetOrCreateSectionId` in-flight pattern, keeping code consistent
- ✅ Data cleanup is scoped to the one known incident (orders #1048-#1050), not a sweeping re-audit
- ✅ No security surface changes: `teRenderTaskGrid` already routes output through `window.safeHTML`; no new DOM sink introduced

## Security / Schema / UX Checklist

**XSS Guards:**
- No new innerHTML/insertAdjacentHTML calls — only refactoring existing promise-resolution logic and wrapping button handlers
- Output already protected by existing `window.safeHTML` in `teRenderTaskGrid`

**Database Integrity & RLS:**
- New partial unique index on `taskz` doesn't change RLS policy — same access rules apply to both the old and new code path
- Constraint violation catch ensures app doesn't surface errors to the user for a benign outcome

**Vanilla JS Constraints:**
- In-flight lock uses only native Map/Promise/async/await — zero framework code
- Button guards use existing `executeWithButtonAction` pattern already deployed elsewhere

**4-State UX (Load/Error/Empty/Success):**
- Task creation success state is unchanged: rows appear in the UI via realtime subscription and render, or fail if DB constraint blocks (treated as no-op by app)
- Error state: constraint violation is caught and logged as debug, user sees no error because from their perspective "the task exists" (or appeared in another session)

**UI Mutex / Zero-Refresh:**
- Button handlers now guarded by the project's existing `executeWithButtonAction` mutex — buttons disable during async flight
- Realtime subscription continues to feed the UI without requiring a manual refresh

**Mermaid Blueprint (Topological Integrity):**
- No new buttons, modals, or UI elements created — only wrapping existing ones with guards
- No change to the Task Engine's card layout or DOM structure

## Risk Assessment

**Low to Medium:**
- The in-flight lock and UI hardening are refactorings of existing patterns — well-validated elsewhere
- The database constraint is additive (no schema deletion/restructuring) — migration is safe to apply and safe to roll back if needed
- The data cleanup is a one-time manual step with no code path to break
- All changes are scoped to PACKERZ task creation; no impact on other modules or task types

**Blockers:** None identified. The fix is three small, independent changes that collectively close all layers of the race.

## Clarifying Questions

None. Requirements, layer composition, and file touches are all confirmed. Implementation can proceed directly from this plan once approved by `/bucketlist`.
