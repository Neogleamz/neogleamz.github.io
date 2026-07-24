# fix/taskz-packerz-duplication-race — Corrected Implementation Plan

## 0. Scope & methodology note

This supersedes `docs/plans/fix-taskz-packerz-duplication-race.md` (the `/idea_intake` draft) as the
implementation-ready plan for this branch. Every file:line citation in the ADR
(`docs/architecture/taskz-packerz-duplication-race.md`) and the draft plan was independently
re-`Read`/`Grep`'d against the current on-disk state of `assets/js/task-engine.js`,
`assets/js/packerz-module.js`, `assets/js/system-event-delegator.js`, `index.html`,
`assets/js/system-realtime-sync.js`, `assets/js/neogleamz-engine.js`, `supabase/migrations/*.sql`,
and `tools/SK8Lytz_App_Master_Reference.md` — not trusted blindly from the ADR/draft.

**Bottom line on drift: most line numbers hold exactly. Three real, load-bearing corrections were
found and are called out in §1.** These are not cosmetic — one of them (§1.3) means the ADR's
literal instruction, if followed as written, would ship a change that silently does nothing.

---

## 1. Drift corrections (read before implementing)

### 1.1 Line-number verification — all core citations confirmed exact

| Citation (ADR/draft) | Live file:line | Status |
|---|---|---|
| `task-engine.js:3054-3112` (`teEnsureFulfillmentTasks`) | **3054-3112**, closing `};` at 3112 | ✅ Exact |
| `task-engine.js:2845-2899` (`teGetOrCreateSectionId`) | Function body **2845-2899**, closing `};` at **2900** (off-by-one on the closing brace only) | ✅ Effectively exact |
| `task-engine.js:539` (`teRenderTaskGrid` → `window.safeHTML`) | **539** | ✅ Exact |
| `index.html:5022` (`setTimeout(fetchUnfulfilledOrders, 100)`) | **5022**, inside `showFulfillzPane` (starts line 5009) | ✅ Exact |
| `system-realtime-sync.js:278` (`queueRender('fetchUnfulfilledOrders')`) | **278** | ✅ Exact, 50ms debounce confirmed at line 137 |
| `packerz-module.js:73-88` (`fetchUnfulfilledOrders`) | **73-88** | ✅ Exact |
| `packerz-module.js:181-183` (call into `teEnsureFulfillmentTasks`) | **181-183** | ✅ Exact |
| `packerz-module.js:1356, 1445, 2296, 2398` (other `fetchUnfulfilledOrders()` call sites) | **1356, 1445, 2296, 2398** | ✅ Exact |
| `neogleamz-engine.js:1104` (`syncFulfillzStats`) | **1104** | ✅ Exact |
| `system-event-delegator.js:647-649` (`click_showFulfillzPane_packerz`) | **647-649** | ✅ Exact |
| `system-event-delegator.js:1354-1357` (`click_unarchivePackerzOrder`) | **1354-1356** (1357 is a blank line, not code) | ✅ Exact |

No numeric drift on any of these. The ADR's read-only investigations were accurate.

### 1.2 Correction — `click_showFulfillzPane_packerz`'s target is a `<div>`, not a `<button>` — `executeWithButtonAction`'s disable mechanism is a no-op there

The ADR/draft say to "wrap the `showFulfillzPane('packerz')` call" with `window.executeWithButtonAction`.
Checked the actual DOM node this fires on: `index.html:2449`

```html
<div class="hub-card" data-click="click_showFulfillzPane_packerz">
```

This is a `<div>`, not a form control. `executeWithButtonAction` (`index.html:4630-4690`) enforces its
double-submit lock via `btn.disabled = true` (line 4660). **`.disabled` is not a recognized IDL property
on `HTMLDivElement`** — setting it is a no-op expando assignment with zero browser-enforced effect; the
div remains fully clickable. The `opacity`/`innerHTML` changes are real but purely cosmetic (they don't
block a second click from firing). So wrapping this specific call site in `executeWithButtonAction`
exactly as literally described would give a "loading" flash but **no actual re-entrancy protection** —
the real protection for this call site continues to come entirely from Layers 1+2 (which fully close the
race regardless of how many times this div is clicked).

**Correction applied in §2.3 below:** keep `executeWithButtonAction(el, ...)` for visual-feedback/codebase
convention consistency (the `el` reference is already available in the delegator scope — no `id` needed;
this matches the established convention at e.g. `system-event-delegator.js:1100-1101` and `:1109-1110`,
which pass `el` directly, not a string id), but **additionally set `el.style.pointerEvents = 'none'`** for
the duration of the async callback. This is the one thing that actually blocks a second click on a
non-form-control element. Flagged here explicitly as a planner addition beyond the ADR's literal text —
small (3 lines), low-risk, and it's the difference between this layer being real vs. decorative.

Note in passing (not a blocker, not touched): the hub-card's parent (`#fulfillzLanding`) is hidden
synchronously as the very first statement inside `showFulfillzPane` (`index.html:5011`), so the ~150ms
"loading" flash on the card itself is never actually visible to the user — it happens after the card is
already hidden.

### 1.3 Correction (important) — `executeCompletion`/`executePackerzCompletion` is already *partially* guarded; a naive re-application of `executeWithButtonAction` would do nothing new, and the ADR's diagnosis of "never uses the mutex at all" is inaccurate

Checked `packerz-module.js:1262-1362` (`async function executePackerzCompletion(orderId)`, the handler
behind the `data-app-click="executeCompletion"` branch at `packerz-module.js:2243-2244`). It **already**
wraps its Supabase mutation in the mutex:

```js
// packerz-module.js:1290 (current, unmodified)
await window.executeWithButtonAction(`btnCompleteAssembly_${orderId}`, '📦 SYNCING...', '✅ QA PASSED ✓', async () => {
    // sales_ledger.update(...), inventory_consumption.upsert(...), teSyncTask('packerz', orderId, 'complete'), fetchUnfulfilledOrders()
});
```

**The actual gap is narrower than the ADR describes.** Before that mutex activates, the function runs an
*unguarded* async prefix (`packerz-module.js:1262-1289`): fetch `sales_ledger` line items, manually toggle
the button's text/cursor (not `.disabled`), then `await showPackerzCompletionModal(...)` for user
confirmation. A rapid double-click on the "ASSEMBLY COMPLETE" button during that window (before the
`await` chain reaches line 1290) invokes `executePackerzCompletion(orderId)` a second time concurrently —
duplicate line-item fetch, a second confirmation modal, and (if both are confirmed) two overlapping entries
into `executeWithButtonAction` for the same button id, which is exactly the kind of overlap Layer 2's
`teEnsureFulfillmentTasks` in-flight lock exists to survive downstream, but is still worth closing at the
source.

**Corrected fix (§2.4):** do not nest a second `executeWithButtonAction` call around the whole function —
that would be redundant with the one already at line 1290 and would fight over the same button's
`disabled`/text state. Instead, add a lightweight, order-id-keyed re-entrancy guard (a module-level `Set`,
matching this file's own existing convention of small module-level caches — see `scanConfirmations` at
`packerz-module.js:317`, `const scanConfirmations = new Map();`) around the **entire** function body,
including the previously-unguarded prefix. This is a more surgical, more correct fix than what the ADR
specified, and it's the one actually needed here.

### 1.4 Correction (load-bearing) — a bare `.catch()` on the INSERT would never fire; this codebase's Supabase client resolves `{data, error}`, it does not reject on Postgres errors

The ADR says: *"the app-side insert call in `teEnsureFulfillmentTasks` must catch the resulting
constraint-violation error and treat it as an expected, benign outcome."* Read literally, this implies
`.insert(...).catch(e => ...)`. **This would silently never fire.** `supabaseClient` is created at
`index.html:4202` with no `.throwOnError()` anywhere in the codebase (grepped: zero hits) — the default,
and this codebase's own universal convention (`task-engine.js:2884-2885`, `:3060-3065`, and every other
Supabase call in this file) is `const { data, error } = await ...; if (error) throw error;`. PostgREST/
supabase-js resolves the promise with an `error` object on constraint violations; it does not reject.

**This matters concretely:** the *current, unmodified* line 3098 —

```js
supabaseClient.from('taskz').insert([payload]).then(() => {
    taskEngineDB.taskz.push(payload);
})
```

— never destructures or checks `error` at all today. This is a pre-existing latent bug (silently pushes
a phantom task into the local `taskEngineDB.taskz` cache even if the remote insert failed for any reason),
but it becomes actively load-bearing the moment Layer 1's unique index goes live: without fixing this,
every legitimately-caught duplicate-insert attempt would push a **phantom row that doesn't exist in the
database** into the local cache, rendering a ghost task in the UI. Corrected diff is in §2.2 — check
`error.code === '23505'` (Postgres `unique_violation`) in the resolved `{data, error}` object and treat
only that specific code as benign; anything else still `throw`s, matching the file's own idiom exactly.

**Reassuring finding, not a gap:** even in the benign no-op case, zero-refresh is still guaranteed without
any extra work — `system-realtime-sync.js:158-177` already pushes any newly-INSERTed `taskz` row (id-deduped,
`if (!dbArray.some(r => r.id === newRecord.id))`) into `taskEngineDB.taskz` and calls
`queueRender('teRenderTaskGrid')` for **every** taskz INSERT event on the realtime channel, regardless of
which browser tab/session actually won the race. So the "losing" call's local cache doesn't need to inject
anything — the winning row arrives and renders automatically.

### 1.5 Correction — migration sequencing: the data cleanup must run *before* the unique index is created, not "after the constraint is live" as the draft plan states

The draft plan's "One-Time Data Cleanup" section says: *"After the database constraint is live (migration
deployed), either: Query the rows and manually identify which duplicate to archive/delete..."* **This
ordering is backwards and would make the migration fail on first attempt.** Orders #1048/#1049/#1050
already have duplicate `taskz` rows sharing the same `metadata->>'linked_order_id'` (that's the reported
bug). `CREATE UNIQUE INDEX` on an expression where existing rows already violate the to-be-created
constraint fails outright at apply time with a Postgres `could not create unique index ... key ... is
duplicated` error — it cannot be created "then" cleaned up after; the duplicates must not exist (or must
already be excluded by the index's own `WHERE` clause) at the moment the `CREATE UNIQUE INDEX` statement
runs.

**Corrected approach (§2.1):** fold the de-duplication into a single self-contained migration file, as a
`BEGIN`/`COMMIT`-wrapped transaction that (a) archives (not hard-deletes) the losing duplicate of every
existing Packerz-task pair generically (not hardcoded to orders 1048-1050 — this makes the migration
correct for any latent duplicate, not just the three currently known), immediately followed by (b) the
`CREATE UNIQUE INDEX`. This is both safer (one atomic, reviewable, reproducible artifact) and technically
required (the index cannot be created otherwise).

**Why archive (`is_archived = true`), not hard `DELETE`, for the losing duplicate:** `task_comments` and
`task_activity` both have `ON DELETE CASCADE` foreign keys to `taskz.id` (`00000000000000_schema.sql:3069,
3079`). A hard `DELETE` of the losing row would silently cascade-delete any comments/activity logged
against it — exactly the kind of lost audit trail the ADR's own operational-risk framing warns about
("one copy could get marked Complete while the other silently sits..."). Archiving is reversible, keeps
`task_comments`/`task_activity` intact, and reuses the app's own existing soft-delete convention (already
used by `teSyncTask`'s `'complete'`/`'restore'` actions at `task-engine.js:2980, 3010`) — the archived
loser still shows up in the existing Archived Tasks view (`task-engine.js:2242-2245`), it just falls
outside the new partial index's `WHERE is_archived IS NOT TRUE` scope.

**Disposition rule for which row of a pair to keep** (deferred by the ADR to implementation planning):
prefer the row that has progressed past `status = 'Todo'` or has an `assigned_to_id` set (i.e., has real
work logged against it); tie-break on earliest `created_at`. Expressed as SQL in §2.1.

**Honesty check (Discovery Mode disclosure):** I do not have a tool in this environment to query live
Supabase data, so I cannot personally confirm the exact current values of the #1048/#1049/#1050 duplicate
rows (their `status`/`assigned_to_id`/`created_at`, or even whether `linked_order_id` is stored as `"1048"`
or `"#1048"`). §2.1 includes a **mandatory, read-only pre-check `SELECT`** the implementer/user must run
and visually confirm before applying the migration — this is a live-data dependency this plan cannot
close on its own, not a guess dressed up as a fact.

---

## 2. The four changes — exact diffs

### 2.1 Migration — `supabase/migrations/<impl-date>_add_taskz_packerz_unique_index.sql` (new file)

The draft plan's proposed filename (`20260723000001_...`) back-dates to the whiteboard session, not the
actual implementation date. Supabase migration timestamps should reflect when the migration is actually
authored/applied (existing migrations: `00000000000000_schema.sql`, `20260617120000_harden_anon_rls.sql`,
`20260630042151_add_line_item_id_to_sales_ledger.sql` — all real dates, none back-dated to a planning
session). Recommend `20260724HHMMSS_add_taskz_packerz_unique_index.sql` stamped with the actual
implementation time; `20260724000001` used below as a placeholder for the diff.

```sql
-- Migration: Add partial unique index on taskz to close the Packerz duplicate-task race
-- Date: 2026-07-24
--
-- CONTEXT: window.teEnsureFulfillmentTasks (assets/js/task-engine.js:3054-3112) does a
-- check-then-act (SELECT existing, then INSERT missing) with no DB constraint backing it.
-- Concurrent calls (realtime-triggered on every sales_ledger mutation, pane-navigation,
-- and several button handlers) can each independently pass the existence check before
-- either INSERT commits, producing two taskz rows for the same order. Confirmed live for
-- orders #1048, #1049, #1050 (see docs/architecture/taskz-packerz-duplication-race.md).
--
-- PRE-CHECK (run first, read-only -- confirm the shape of the live duplicate rows before
-- the UPDATE below touches anything; this plan cannot see live data from this environment):
--   SELECT id, title, status, assigned_to_id, created_at, is_archived,
--          metadata->>'linked_order_id' AS order_id
--   FROM public.taskz
--   WHERE metadata->>'type' = 'packerz'
--     AND metadata->>'linked_order_id' IN ('1048','1049','1050','#1048','#1049','#1050')
--   ORDER BY metadata->>'linked_order_id', created_at;
--
-- STEP 0 (REQUIRED, runs first in this same transaction): de-duplicate existing Packerz
-- task rows generically (not hardcoded to 1048-1050) BEFORE the unique index is created --
-- CREATE UNIQUE INDEX fails immediately if any existing rows already violate it.
-- Disposition: keep whichever row of a duplicate pair has real progress (status past
-- 'Todo', or an assignee); tie-break on earliest created_at. The loser is ARCHIVED
-- (is_archived = true), not hard-deleted, to preserve task_comments/task_activity
-- (both ON DELETE CASCADE to taskz.id) and stay consistent with this app's existing
-- soft-delete convention.

BEGIN;

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY metadata->>'linked_order_id'
      ORDER BY
        (status <> 'Todo') DESC,
        (assigned_to_id IS NOT NULL) DESC,
        created_at ASC
    ) AS rn
  FROM public.taskz
  WHERE metadata->>'type' = 'packerz'
    AND is_archived IS NOT TRUE
    AND metadata->>'linked_order_id' IS NOT NULL
)
UPDATE public.taskz
SET is_archived = true
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- STEP 1: the load-bearing constraint. Scoped to active (non-archived) Packerz tasks only,
-- matching exactly what window.teEnsureFulfillmentTasks writes (metadata.type = 'packerz').
CREATE UNIQUE INDEX IF NOT EXISTS idx_taskz_packerz_linked_order_id
ON public.taskz ( (metadata->>'linked_order_id') )
WHERE metadata->>'type' = 'packerz'
  AND is_archived IS NOT TRUE;

COMMIT;
```

Note: `WHERE is_archived IS NOT TRUE` (not the draft's `WHERE NOT is_archived`) is used deliberately —
`is_archived` is a nullable `boolean` column (`00000000000000_schema.sql:2108`, `DEFAULT false`, no `NOT
NULL`). `NOT NULL` evaluates to `NULL` (not `TRUE`), so `NOT is_archived` would silently fail to cover any
row where `is_archived` is explicitly `NULL`; `IS NOT TRUE` is the defensively-correct form and is used
identically in both the cleanup query and the index predicate so they stay in sync.

**RLS impact: none.** `taskz` has exactly one policy, `authenticated_full_access ... TO authenticated
USING(true) WITH CHECK(true)` (`00000000000000_schema.sql:3500`) plus RLS enabled
(`00000000000000_schema.sql:3791`). Adding an index does not touch policies. `anon` has a blanket `GRANT
ALL` (`00000000000000_schema.sql:9868`) but no matching RLS policy, so anon access is already effectively
denied regardless of this change — confirmed, not altered.

### 2.2 `assets/js/task-engine.js` — in-flight lock + constraint-violation handling in `teEnsureFulfillmentTasks`

Replace lines 3054-3112 (current function, quoted in full in §1.1 above) with:

```js
let teInFlightFulfillmentTasks = {}; // keyed by order_id (string) -> shared Promise for whichever batched call claimed it
                                       // mirrors teInFlightSections (line 2844) generalized to a batch of keys sharing one execution
window.teEnsureFulfillmentTasks = async function(orders) {
    if (!orders || orders.length === 0 || typeof supabaseClient === 'undefined') return;

    try {
        let orderIds = orders.map(o => typeof o === 'object' ? String(o.order_id) : String(o));

        // Layer 2: split the incoming batch into orders another overlapping call already
        // claimed (just await its existing promise) vs orders this call is newly claiming.
        let waiters = [];
        let freshOrders = [];
        let freshOrderIds = [];
        for (let i = 0; i < orders.length; i++) {
            let orderId = orderIds[i];
            if (teInFlightFulfillmentTasks[orderId]) {
                waiters.push(teInFlightFulfillmentTasks[orderId]);
            } else {
                freshOrders.push(orders[i]);
                freshOrderIds.push(orderId);
            }
        }

        if (freshOrders.length > 0) {
            let claimPromise = (async () => {
                try {
                    const { data: dbTasks, error } = await supabaseClient
                        .from('taskz')
                        .select('metadata')
                        .in('metadata->>linked_order_id', freshOrderIds);

                    if (error) throw error;

                    let existingOrderIds = new Set();
                    if (dbTasks) {
                        dbTasks.forEach(t => {
                            if (t.metadata && t.metadata.linked_order_id) {
                                existingOrderIds.add(String(t.metadata.linked_order_id));
                            }
                        });
                    }

                    let packerzSectionId = await window.teGetOrCreateSectionId('Packerz');

                    let promises = [];
                    for (let order of freshOrders) {
                        let orderId = typeof order === 'object' ? String(order.order_id) : String(order);
                        if (!existingOrderIds.has(orderId)) {
                            let description = '';
                            if (typeof order === 'object' && Array.isArray(order.items)) {
                                description = order.items.map(i => `${i.recipe} (Qty: ${i.qty})`).join(', ');
                            }

                            let payload = {
                                id: generateUUID(),
                                title: `🚚 Packerz: Order ${orderId.startsWith('#') ? orderId : '#' + orderId} - Assemble and Pack`,
                                status: 'Todo',
                                linked_module: 'sales',
                                metadata: { linked_order_id: orderId, type: 'packerz' },
                                assigned_to_id: null,
                                cycle_id: packerzSectionId,
                                description: description || `Order #${orderId} Fulfillment`
                            };

                            promises.push(
                                supabaseClient.from('taskz').insert([payload]).then(({ error }) => {
                                    if (error) {
                                        if (error.code === '23505') {
                                            // Layer 1 companion: benign -- another concurrent caller
                                            // (this tab, another tab, or another user's session) already
                                            // won the race for this order via idx_taskz_packerz_linked_order_id.
                                            // The winning row already arrives via system-realtime-sync.js's
                                            // taskz INSERT handler, so no local push is needed here.
                                            console.warn(`[TaskEngine] Packerz task for order ${orderId} already exists (race caught by DB constraint) — skipping as benign no-op.`);
                                            return;
                                        }
                                        throw error;
                                    }
                                    taskEngineDB.taskz.push(payload);
                                })
                            );
                        }
                    }

                    if (promises.length > 0) {
                        await Promise.all(promises);
                        teRenderTaskGrid();
                    }
                } catch(e) {
                    console.error('[TaskEngine] Ensure packerz tasks failed:', e);
                } finally {
                    freshOrderIds.forEach(id => { delete teInFlightFulfillmentTasks[id]; });
                }
            })();

            freshOrderIds.forEach(id => { teInFlightFulfillmentTasks[id] = claimPromise; });
            waiters.push(claimPromise);
        }

        if (waiters.length > 0) await Promise.all(waiters);
    } catch(e) {
        console.error('[TaskEngine] Ensure packerz tasks failed:', e);
    }
};
```

Design notes:
- No `var` anywhere; matches the file's existing `let`/`const`/arrow-function style exactly.
- `teInFlightFulfillmentTasks` is a plain object (not a `Map`), deliberately mirroring `teInFlightSections`
  (`task-engine.js:2844`, also a plain object) rather than introducing a new idiom into the same file.
- Preserves the original's batching efficiency for the common (non-overlapping) case — one SELECT for all
  newly-claimed order ids, not one SELECT per order — while still closing the race per-order-id across
  overlapping calls, which is the actual mechanism the ADR wanted ("efficiency win" + correctness).
- `teGetOrCreateSectionId('Packerz')` is still called once per claimed batch, unchanged in frequency from
  today's code; it has its own independent in-flight lock already, so no double-section-creation risk from
  calling it inside `claimPromise`.
- `teRenderTaskGrid()` is still invoked after real inserts, preserving zero-refresh exactly as today.
- Never rethrows out of the outer `try`, matching the original function's swallow-and-log behavior — callers
  like `packerz-module.js:182` (`await window.teEnsureFulfillmentTasks(...)`) continue to see a function that
  always resolves.

**Minor, optional, NOT required for this fix (flagging only):** the existence-check SELECT (`.in('metadata
->>linked_order_id', freshOrderIds)`) does not filter on `metadata->>'type' = 'packerz'`, so in the
theoretical case where some other task type shares the same numeric `linked_order_id` value, the existence
check could produce a false "already exists." This is a pre-existing characteristic of the original code
(unchanged by this fix) and does not affect correctness of the race fix itself (the unique index is
correctly scoped to `type = 'packerz'`). Not fixed here to keep this a minimal, scoped change; worth a
Technical Debt note if it's ever observed in practice.

### 2.3 `assets/js/system-event-delegator.js` — two button-guard additions

**(a) `click_showFulfillzPane_packerz` (lines 647-649):**

```diff
                 case 'click_showFulfillzPane_packerz':
-                    showFulfillzPane('packerz');
+                    window.executeWithButtonAction(el, 'LOADING...', '📦 READY', async () => {
+                        el.style.pointerEvents = 'none'; // real guard: this element is a <div>, and
+                                                          // executeWithButtonAction's .disabled=true has
+                                                          // no native click-blocking effect on non-form-
+                                                          // control elements (see §1.2)
+                        try {
+                            showFulfillzPane('packerz');
+                            // cover showFulfillzPane's internal setTimeout(fetchUnfulfilledOrders, 100)
+                            await new Promise(resolve => setTimeout(resolve, 150));
+                        } finally {
+                            el.style.pointerEvents = '';
+                        }
+                    });
                     break;
```

**(b) `click_unarchivePackerzOrder` (lines 1354-1356):**

```diff
                 case 'click_unarchivePackerzOrder':
                     event.stopPropagation();
-                    if(window.unarchivePackerzOrder) window.unarchivePackerzOrder(el.getAttribute('data-id'));
+                    window.executeWithButtonAction(el, 'UNARCHIVING...', '✅ RESTORED', async () => {
+                        if (window.unarchivePackerzOrder) await window.unarchivePackerzOrder(el.getAttribute('data-id'));
+                    });
                     break;
```

`el` is already in scope in both cases (the delegator's outer `document.body.addEventListener('click',
function(event) { const el = event.target.closest('[data-click]'); ... }`, line 15-18) — this exactly
matches the established convention already used at, e.g., `system-event-delegator.js:274, 322, 561,
1100-1101, 1109-1110` for other `executeWithButtonAction`-wrapped cases in this same file, none of which
use a string element id either.

The target of (b), `packerz-module.js:2090`, is a real `<button class="packerz-unarchive-btn"
data-click="click_unarchivePackerzOrder" ...>` — a genuine form control, so `executeWithButtonAction`'s
`.disabled = true` works exactly as intended here, no `pointerEvents` addendum needed.

### 2.4 `assets/js/packerz-module.js` — re-entrancy guard on `executePackerzCompletion` (corrected scope, see §1.3)

Add a module-level guard near the file's existing small module-level caches (alongside `scanConfirmations`
at line 317):

```diff
 const scanConfirmations = new Map(); // rowId → true/false
+const packerzInFlightCompletions = new Set(); // orderId currently mid-flight in executePackerzCompletion
```

Wrap the existing function body (`packerz-module.js:1262-1362`) with an entry/exit guard, touching only
the function's opening and closing lines — the already-correct `executeWithButtonAction` wrap at line 1290
is left untouched:

```diff
 async function executePackerzCompletion(orderId) {
+    const guardKey = String(orderId);
+    if (packerzInFlightCompletions.has(guardKey)) return; // a completion for this order is already mid-flight
+    packerzInFlightCompletions.add(guardKey);
     try {
         const btn = document.getElementById(`btnCompleteAssembly_${orderId}`);
         const originalText = btn ? btn.innerText : 'ASSEMBLY COMPLETE';
         ... (unchanged: lines 1264-1357, including the existing executeWithButtonAction wrap at 1290) ...
     } catch(err) {
         console.error("Completion Error", err);
         alert("CRITICAL ERROR: Failed to close out structural order constraints. \n" + err.message);
+    } finally {
+        packerzInFlightCompletions.delete(guardKey);
     }
 }
```

This closes the actual gap identified in §1.3 (the unguarded fetch+modal prefix, lines 1262-1289) without
nesting a redundant second `executeWithButtonAction` around the whole function.

---

## 3. Security / XSS

**Confirmed: this fix touches zero rendering code and introduces zero new DOM sinks.**
- No `innerHTML`, `insertAdjacentHTML`, `outerHTML`, or `document.write` call is added, removed, or
  modified anywhere in §2. Grepped all four target files' diff regions — none touch a sink.
- `teRenderTaskGrid` (the only render function invoked by the changed code) is called exactly where it was
  called before (`task-engine.js`, after successful inserts) — its own `window.safeHTML` usage at line 539
  is unmodified.
- `executeWithButtonAction` itself already wraps its `loadingStr`/`successStr` arguments in
  `window.safeHTML(...)` internally (`index.html:4658, 4666, 4673, 4681`) — the two new call sites in §2.3
  pass only static string literals (`'LOADING...'`, `'📦 READY'`, `'UNARCHIVING...'`, `'✅ RESTORED'`), never
  DB-sourced data, into those arguments.
- No `window.safeHTML ? window.safeHTML(x) : x` ternary anywhere in this plan (the FORBIDDEN_TERNARY
  pattern, `scripts/xss-audit.js` rule id `FORBIDDEN_TERNARY`, line 93) — not applicable, no sink touched.
- No print-window / `document.write` / `DOMPurify` code path is anywhere near this fix.

`node scripts/xss-audit.js --warn` should report the exact same finding count on the four touched files
before and after this change (zero new hits, zero fixed hits — this was never an XSS task).

---

## 4. Vanilla JS / framework constraints

- No `var` introduced anywhere in §2 — every declaration is `let`/`const`, matching each file's existing
  style (confirmed by re-reading the exact surrounding lines of every diff above).
- No framework code, no new `<script>` tag, no build step. Pure native `Promise`/`async`/`await`/`Set`/
  plain-object usage, identical primitives to the existing `teGetOrCreateSectionId` pattern this fix reuses.
- No Web Bluetooth interaction anywhere in this fix (Task Engine / Packerz completion flow has none).
- Migration SQL is plain PostgreSQL DDL/DML via the Supabase migration pipeline — no ORM, no ad hoc schema
  tooling introduced.

---

## 5. 4-state UX

**Confirmed not applicable as new work — no data-rendering component is added or changed.**
- `fetchUnfulfilledOrders` (`packerz-module.js:73-88`) already implements all four states today (Loading:
  line 79-81 "Querying Supabase edge nodes..."; Empty: line 138-142 "ALL ACTIVE QUEUES CLEARED!"; Success:
  the order-card grid; Error: the outer `try/catch` + `console.error`) — **untouched by this fix.**
- `teRenderTaskGrid`'s own Loading/Error/Empty/Success handling is untouched — this fix never edits that
  function, only calls it at the same points it was already called.
- The new in-flight lock, button guards, and migration are all correctness/mutex work, not new
  data-fetching UI surfaces — no new 4-state component is introduced.

---

## 6. UI mutex

Both newly-guarded handlers now use `window.executeWithButtonAction` per the project convention:
- `click_showFulfillzPane_packerz` (§2.3a) — with the `pointerEvents` addendum, since the target is a
  `<div>` (§1.2).
- `click_unarchivePackerzOrder` (§2.3b) — target is a real `<button>`, straightforward.
- `executePackerzCompletion` (§2.4) — already partially guarded (§1.3); corrected with a Set-based
  re-entrancy guard around the whole function rather than a second, redundant `executeWithButtonAction`.

`click_bulkAdminFulfillPackerzOrders` and `click_unarchiveSelectedArchive` (bulk variants,
`system-event-delegator.js:1100-1101, 1109-1110`) were checked and are **already** correctly wrapped —
confirmed, not touched, not in scope (the ADR named only the three singular-order handlers above).

---

## 7. Zero-refresh

- **Layer 2 (task-engine.js):** `teRenderTaskGrid()` still fires after every batch that actually inserts
  new rows, exactly as before the refactor (§2.2).
- **Layer 1 (migration/constraint-violation catch):** no manual re-render needed in the benign-no-op path —
  `system-realtime-sync.js:158-177` already pushes any new `taskz` INSERT (id-deduped) into
  `taskEngineDB.taskz` and calls `queueRender('teRenderTaskGrid')` for every client, including the one whose
  own insert attempt was rejected by the constraint (§1.4). Confirmed, not something this fix needs to add.
- **Layer 3 (button guards):** none of the three wrapped handlers' existing render/re-fetch calls are
  touched — `showFulfillzPane`'s `setTimeout(fetchUnfulfilledOrders, 100)`, `unarchivePackerzOrder`'s
  `setTimeout(() => { fetchUnfulfilledOrders(); loadSOPAuditLog(); }, 400)`, and
  `executePackerzCompletion`'s `renderInventoryTable()` / `fetchUnfulfilledOrders()` calls are all preserved
  verbatim inside the guards.

---

## 8. Schema changes & Master Reference sync (required)

**Schema change:** one new partial unique index, `idx_taskz_packerz_linked_order_id`, on `taskz
((metadata->>'linked_order_id')) WHERE metadata->>'type' = 'packerz' AND is_archived IS NOT TRUE`
(§2.1). No table added, no column added, no RLS policy changed.

Per CLAUDE.md's "Corporate brain sync" rule, `tools/SK8Lytz_App_Master_Reference.md`'s `## Database
Schemas` → `### Task Engine (ERP Command Center)` section must be updated **as part of this same task**
(not deferred to `/wind-down`), specifically appending to the existing `taskz` bullet at **line 530**:

```diff
-- `taskz`: Core dependency matrix linking tasks to physical modules (`project_id`, `cycle_id`, `personal_cycle_id`, `linked_module`, `estimated_minutes`, `is_archived`).
+- `taskz`: Core dependency matrix linking tasks to physical modules (`project_id`, `cycle_id`, `personal_cycle_id`, `linked_module`, `estimated_minutes`, `is_archived`). **Constraint:** partial unique index `idx_taskz_packerz_linked_order_id` on `(metadata->>'linked_order_id')` WHERE `metadata->>'type' = 'packerz'` AND `is_archived IS NOT TRUE` — enforces at most one active Packerz fulfillment task per linked order, closing a check-then-act duplicate-row race in `window.teEnsureFulfillmentTasks` (fix/taskz-packerz-duplication-race, 2026-07-24).
```

Per CLAUDE.md's separate "Ledger exemption" rule, this Master Reference edit should **not** be bundled into
the same micro-commit as the migration/JS changes — it gets its own small, immediate follow-up commit
(e.g. `docs(reference): document taskz packerz unique index`), landing right after, not deferred all the
way to `/wind-down` (that deferral applies to the Bucket List status flip, not to a schema-change sync).

**Mermaid Architectural Blueprint:** not touched, correctly — this fix creates, deletes, and moves zero
buttons/modals/UI elements; it only adds guards to three already-mapped existing handlers and fixes
internal JS logic. Confirmed no topological-integrity update is required.

---

## 9. Scope assessment — is this too large for one `/bucketlist` batch?

**Independent assessment, not deferring to the ADR's framing:**

**The four layers are not equally separable, and that changes the right way to think about "batch size."**

- **Layers 1+2 are tightly coupled and should not be split.** The constraint-violation catch added in
  §2.2 exists *specifically* to handle errors that only start occurring once the migration in §2.1 is live.
  If the migration shipped in a separate batch from the JS refactor, there would be a real regression
  window: any concurrent duplicate-insert attempt after the migration lands (before the JS fix lands) would
  throw an *unhandled* `error` up through the original code's `Promise.all(promises)` — which the original
  function's outer `catch` would swallow and log, so it wouldn't crash, but it *would* silently drop that
  insert attempt with no benign-no-op messaging, and — per §1.4's finding — the *original* unfixed `.then()`
  callback doesn't check `error` at all, so it would still push a phantom row into the local cache on
  failure. Sequencing these two in separate batches is actively worse than doing nothing.
- **The data cleanup (§2.1's Step 0) is a prerequisite of the migration, not a follow-up to it** — the
  opposite of how the draft plan sequenced it (§1.5). It cannot be batched independently "whenever
  convenient"; it must land in the same migration file/transaction as the index.
- **Layer 3 (the three button/handler guards) is genuinely independent** — zero technical dependency on
  Layers 1/2 landing first or vice versa. It addresses a different vector (user double-click) than the
  realtime-triggered vector Layers 1/2 close.

**My own honest read:** total net-new/changed code across all four pieces is modest (~20-30 lines of SQL,
~70 lines of JS in `task-engine.js` — mostly restructuring the existing 58-line function, ~10 lines across
two `system-event-delegator.js` cases, ~6 lines in `packerz-module.js`) — smaller in raw diff size than
some single-purpose fixes already shipped in this repo's history. **I do not think this needs to be
mechanically split into multiple `/bucketlist` tasks purely on line-count grounds**, and splitting
Layers 1+2 apart specifically would introduce the regression risk described above.

**However, this is legitimately larger than a typical single-file bug fix in three ways that are about
risk profile, not line count**, and I'm flagging it rather than waving it through:
1. It spans four categorically different risk types in one changeset: a live-data-mutating SQL migration
   against real customer-order rows, a DB schema change (DDL), a non-trivial concurrency-control JS
   refactor (not a copy-paste of the existing pattern — genuinely new "batch-of-keys sharing one in-flight
   promise" design, per §2.2), and mechanical UI-wiring changes.
2. The data-cleanup step is genuinely gated on live data this plan cannot see (§1.5) — it requires a human
   to run the pre-check `SELECT` and eyeball the results before the destructive `UPDATE` executes, which is
   a different kind of review gate than "review a code diff."
3. Two of the three "small" corrections found during this re-verification (§1.3, §1.4) were not
   line-number drift — they were **the ADR's proposed fix not actually working as described** on the live
   code/live client behavior. That's a signal this task has more hidden complexity than its line count
   suggests, even though the total diff remains small.

**Recommendation:** proceed as **one `/bucketlist` batch**, but treat the migration's pre-check `SELECT` →
manual data review → `UPDATE`/`CREATE UNIQUE INDEX` sequence as an explicit **internal checkpoint requiring
human confirmation of the live query output** before that specific statement is applied — not a fully
unattended step the same way the JS/delegator edits are. If the swarm's `/bucketlist` tooling enforces a
hard mechanical size/file-count cap independent of coupling logic, the only safe split (if one is forced)
is: **Batch A** = migration + data cleanup + `task-engine.js` (the tightly-coupled trio, §2.1+§2.2),
**Batch B** = the three button/handler guards (§2.3+§2.4, zero dependency on Batch A's landing order).

---

## 10. Risks

1. **Medium — the migration's Step 0 mutates real production rows tied to real customer orders.** Mitigated
   by: archiving (reversible) rather than deleting, a mandatory read-only pre-check query, and a disposition
   rule that prefers preserving any row with real status/assignee progress.
2. **Low — the `task-engine.js` refactor changes control flow inside a function called from 7 different
   sites**, but preserves the function's external contract exactly (same signature, same resolve-never-
   reject behavior, same render call). Existing callers (`packerz-module.js:182`, `:1352`, `:2394`,
   `neogleamz-engine.js:1104` via `fetchUnfulfilledOrders`) need no changes.
3. **Low — the `pointerEvents` addendum on the hub-card (§2.3a) is new code with no existing precedent in
   this file**, so it should get explicit manual-test attention (rapid double-click on the PACKERZ hub card)
   rather than being assumed correct by analogy to the many already-guarded `<button>` cases.
4. **Low — the `executePackerzCompletion` guard (§2.4) must not deadlock**: confirmed the `finally` block
   always removes the guard key regardless of which `return`/`throw` path is taken (the modal-declined
   `return !isConfirmed` path at line 1288 is inside the guarded region and will correctly clear the guard
   via `finally`).
5. **None — no schema deletion, no RLS policy change, no removed UI element.**

---

## 11. Manual testing guide

### 🧪 Manual Testing Guide — Packerz Task Engine Duplicate-Row Race Fix

**Browser:** Chrome 120+ (Web Bluetooth/DOMPurify CSP baseline for this app; not otherwise exercised here).
**Environment:** `http://127.0.0.1:5500` (local) or `https://neogleamz.github.io` (live, post-deploy).
**Prerequisites:** Supabase migration (§2.1) applied; logged-in session with FULFILLZ access; at least one
order in `sales_ledger` with `internal_fulfillment_status = 'Awaiting Assembly'`.

#### ✅ Happy Path
1. Navigate to **FULFILLZ** → **PACKERZ**.
2. Confirm the awaiting-assembly queue renders once (no duplicate order cards) and `kpiUnfulfilledCount`
   matches the true distinct-order count.
3. Click an order's **ASSEMBLY COMPLETE** button (after clearing its QA rows). Expected: button shows
   `SYNCING...` → `✅ QA PASSED ✓`, order disappears from the active queue, and no duplicate `taskz` row is
   created for that order.
4. In Task Engine, confirm exactly one `🚚 Packerz: Order #N - Assemble and Pack` task exists per order
   under the Packerz section, with no duplicates.

#### ❌ Error & Edge Cases
1. Rapidly double-click a Packerz hub-card / nav-arrow (`click_showFulfillzPane_packerz`) several times in
   quick succession. Expected: only one `fetchUnfulfilledOrders()` cycle runs per navigation; no duplicate
   task rows appear afterward in Task Engine even if this is repeated several times.
2. Rapidly double-click **ASSEMBLY COMPLETE** on the same order before the confirmation modal appears.
   Expected: the second click is a no-op (guarded by `packerzInFlightCompletions`) — only one confirmation
   modal, one sync cycle, one `taskz` status update.
3. Rapidly click **UNARCHIVE** on the same archived order twice. Expected: button shows `UNARCHIVING...` →
   `✅ RESTORED`, second click during the window has no additional effect.
4. (If reproducible) Trigger two near-simultaneous `sales_ledger` INSERT events for the same order (e.g. via
   a multi-line-item Shopify test order) — Expected: exactly one `taskz` row is created for that order, with
   any would-be duplicate insert logged as `[TaskEngine] Packerz task for order N already exists (race
   caught by DB constraint) — skipping as benign no-op.` in the console, not surfaced as a user-facing error.

#### 🔁 Regression Checks
- BATCHEZ and LAYERZ task auto-creation (`teSyncTask`, unrelated code path) still work — create a work
  order / print job and confirm their Task Engine entries appear normally.
- Task Engine's own **Sections** auto-creation (`teGetOrCreateSectionId`) still works for a brand-new
  section title (unrelated but adjacent shared pattern).
- Bulk **UNARCHIVE SELECTED** and bulk **ADMIN FULFILL** Packerz actions (already-guarded, untouched by this
  fix) still function normally.

#### 🗄️ Database Verification
- Supabase dashboard → `taskz` table → confirm `idx_taskz_packerz_linked_order_id` exists (Database →
  Indexes) and is scoped to `metadata->>'type' = 'packerz' AND is_archived IS NOT TRUE`.
- Confirm orders #1048/#1049/#1050 each have exactly one **active** (`is_archived = false`) `taskz` row with
  `metadata->>'linked_order_id'` matching that order, and the other (formerly duplicate) row is present but
  `is_archived = true`.
- Attempt a manual duplicate insert via the Supabase SQL editor for an existing active Packerz order's
  `linked_order_id` — expect a `23505 unique_violation` error from Postgres directly.

---

## Files Touched

- **`supabase/migrations/<impl-date>_add_taskz_packerz_unique_index.sql`** (new file) — data cleanup +
  partial unique index (§2.1).
- **`assets/js/task-engine.js`** — `teEnsureFulfillmentTasks` (lines 3054-3112) replaced with the in-flight-
  lock + constraint-violation-aware version (§2.2); new module-level `teInFlightFulfillmentTasks = {}`.
- **`assets/js/system-event-delegator.js`** — `click_showFulfillzPane_packerz` (lines 647-649) and
  `click_unarchivePackerzOrder` (lines 1354-1356) both gain `executeWithButtonAction` guards (§2.3).
- **`assets/js/packerz-module.js`** — new module-level `packerzInFlightCompletions` Set (near line 317);
  `executePackerzCompletion` (lines 1262-1362) gains an entry/exit re-entrancy guard (§2.4).
- **`tools/SK8Lytz_App_Master_Reference.md`** — `## Database Schemas` → `taskz` bullet (line 530) updated
  per §8, in its own follow-up commit (not bundled with the code commits, per the ledger-exemption rule).

**Not a file-touch (data operation, not code) but part of this task per the user's explicit scoping:**
- One-time production data cleanup for orders #1048/#1049/#1050 — executed as **Step 0 inside the migration
  file above** (§1.5/§2.1), not as a separate ad hoc script. Requires the mandatory pre-check `SELECT`
  review described in §2.1/§9 before the migration is applied.

**Not touched (confirmed, checked, out of scope):**
- `assets/js/packerz-module.js`'s bulk completion (`packerz-module.js:2296-2398`) and bulk unarchive
  (`click_unarchiveSelectedArchive`) paths — already correctly guarded; not named in the ADR's approved
  layer-3 list; not touched.
- `index.html:5022` / `showFulfillzPane` itself — read for context only; the guard is added at the
  delegator call site (§2.3a), not inside `showFulfillzPane`.
- `assets/js/system-realtime-sync.js` — read for context (confirms zero-refresh already works, §1.4); not
  modified.
- `assets/js/neogleamz-engine.js` — `syncFulfillzStats` (line 1103-1105) is one of the 7 uncoordinated call
  sites feeding the race, but is itself unguarded-by-design (a periodic stats poller) and not named in the
  ADR's Layer 3 scope; Layers 1+2 close the race regardless of how many times it fires. Not touched.
- `tools/SK8Lytz_Bucket_List.md` — ledger-exemption rule; status flip to `[🚀]` happens at `/wind-down`, not
  in this task's commits.

## Suggested commit sequence

1. `fix(db): add partial unique index on taskz to close packerz duplicate-task race` — migration file only.
2. `fix(task-engine): add in-flight lock + constraint-violation handling to teEnsureFulfillmentTasks`
3. `fix(packerz): guard fulfillz nav, unarchive, and completion handlers against double-submit`
4. `docs(reference): document taskz packerz unique index` — Master Reference sync, separate commit.

(Each lands as its own micro-commit per CLAUDE.md's micro-commit cadence rule; the migration's data-cleanup
Step 0 is part of commit 1, not a separate commit, since it must land atomically with the index.)
