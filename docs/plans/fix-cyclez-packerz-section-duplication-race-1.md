# Implementation Plan (Planner-Verified): fix/cyclez-packerz-section-duplication-race

## 0. Provenance & How This Differs From the Intake Draft

This supersedes `docs/plans/fix-cyclez-packerz-section-duplication-race.md` (the `/idea_intake` draft). Per task instructions, the draft and the ADR (`docs/architecture/cyclez-packerz-section-duplication-race.md`) were treated as a **starting hypothesis**, not ground truth. Every claim below was re-verified directly against the live file contents on 2026-07-24. Section 1 documents exactly what was verified and what changed vs. the draft.

## 1. Live-Code Verification Findings (read before implementing)

### 1.1 `teGetOrCreateSectionId` — actual current structure (`assets/js/task-engine.js:2844-2900`)

```js
let teInFlightSections = {};
window.teGetOrCreateSectionId = async function(title) {
    if (typeof supabaseClient === 'undefined') return null;

    let cleanTitle = title.trim();
    let lowerTitle = cleanTitle.toLowerCase();

    // 1. Check local cache
    let section = taskEngineDB.cyclez.find(c => c.title.toLowerCase() === lowerTitle);
    if (section) { return section.id; }

    // 2. Check if there is already an in-flight creation request for this title
    if (teInFlightSections[lowerTitle]) { return teInFlightSections[lowerTitle]; }

    // 3. Create the section
    let colorMap = { 'batchez': '#ec4899', 'layerz': '#06b6d4', 'packerz': '#f59e0b' };
    let color = colorMap[lowerTitle] || '#10b981';

    let payload = {
        id: generateUUID(),
        title: cleanTitle,
        color_hex: color,
        assigned_to_id: null,
        assigned_team_id: null
    };

    teInFlightSections[lowerTitle] = (async () => {
        try {
            let doubleCheck = taskEngineDB.cyclez.find(c => c.title.toLowerCase() === lowerTitle);
            if (doubleCheck) return doubleCheck.id;

            const { data, error } = await supabaseClient.from('cyclez').insert([payload]).select();
            if (error) throw error;
            if (data && data.length > 0) {
                taskEngineDB.cyclez.push(data[0]);
                if (typeof teRenderTaskGrid === 'function') teRenderTaskGrid();
                return data[0].id;
            }
        } catch(e) {
            console.error(`[TaskEngine] Failed to auto-create section ${cleanTitle}:`, e);
        } finally {
            delete teInFlightSections[lowerTitle];
        }
        return null;
    })();

    return teInFlightSections[lowerTitle];
};
```

**Confirmed vs. draft's assumptions:**
- The insert call **already** destructures `{ data, error }`, **already** has `.select()` appended, and **already** has `if (error) throw error;`. The draft's proposed diff implied these needed to be added from scratch — they don't. Only a new `if (error.code === '23505') {...}` branch needs to be inserted *before* the existing `if (error) throw error;`.
- The function uses the bare module-level `supabaseClient` throughout (see the `typeof supabaseClient === 'undefined'` guard at the top) — **never** `window.supabaseClient`. The draft's proposed snippet used `window.supabaseClient`, which is inconsistent with this file's own convention and must not be copied as-is.
- `payload` never sets `project_id` (defaults to `NULL` at the DB), so the three ownership columns relevant to scoping are `assigned_to_id` (explicitly `null`), `assigned_team_id` (explicitly `null`), and `project_id` (implicitly `null`).

### 1.2 Sibling pattern — exact quote from the already-shipped `teEnsureFulfillmentTasks` (`assets/js/task-engine.js:3118-3134`)

```js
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
```

**This is the pattern to replicate — with one deliberate adaptation, not a verbatim copy** (see 1.4).

### 1.3 `cyclez` schema, RLS, and FK behavior (`supabase/migrations/00000000000000_schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS "public"."cyclez" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "start_date" timestamp with time zone,
    "end_date" timestamp with time zone,
    "color_hex" "text",
    "assigned_to_id" "uuid",
    "assigned_team_id" "uuid",
    "is_archived" boolean DEFAULT false,
    "project_id" "uuid",
    "metadata" "jsonb" DEFAULT '{}'::"jsonb"
);
```
- `cyclez_assigned_to_id_fkey` → `auth.users(id)` ON DELETE SET NULL (line 2929)
- `cyclez_assigned_team_id_fkey` → `teams(id)` ON DELETE SET NULL (line 2924)
- `cyclez_project_id_fkey` → `projectz(id)` ON DELETE CASCADE (line 2934) — note: this FK is irrelevant to Packerz cleanup since Packerz's `project_id` is always `NULL`.
- `taskz_cycle_id_fkey` → `cyclez(id)` **ON DELETE SET NULL** (line 3109) — confirms the ADR's claim: a hard `DELETE` of a duplicate `cyclez` row would silently null out any `taskz.cycle_id` still pointing at it (not destroy the task), so **sequencing (reassign before delete/archive) still matters for correctness**, just not for data loss.
- `taskz_personal_cycle_id_fkey` → `cyclez(id)` ON DELETE SET NULL (line 3119) — confirmed irrelevant here: Packerz tasks are only ever created with `cycle_id` set (task-engine.js:3114), never `personal_cycle_id`.
- RLS: `CREATE POLICY "authenticated_full_access" ON "public"."cyclez" TO "authenticated" USING (true) WITH CHECK (true);` (line 3424) plus `GRANT ALL ... TO "anon"` (line 9598). This is a fully open, pre-existing policy — already tracked as a known posture issue, out of scope for this fix. **No RLS policy change is needed or proposed by this fix**; the new index does not interact with RLS at all.

### 1.4 Why `teGetOrCreateSectionId`'s collision branch cannot be a verbatim copy of the sibling's no-op

The sibling's `taskz` insert (1.2) is **fire-and-forget** — nothing reads its return value, so on a `23505` collision it can safely just log and return, trusting `system-realtime-sync.js`'s generic `postgres_changes` handler to deliver the winning row to every open tab later.

`teGetOrCreateSectionId`'s return value **is consumed synchronously by its callers** — `teSyncTask` (line 2914: `cycleId = await window.teGetOrCreateSectionId(sectionTitle);`) and `teEnsureFulfillmentTasks` (line 3096: `let packerzSectionId = await window.teGetOrCreateSectionId('Packerz');`) both need a real UUID *right now* to attach to a new task's `cycle_id`. A silent no-op return (`undefined`/`null`) would create a task with no section, defeating the entire point of the fix. **The collision branch must re-fetch the winning row and return its id.**

Verified via `assets/js/system-realtime-sync.js:141-177`: the generic `postgres_changes` handler already pushes new rows for `cyclez` (among other `taskTables`) into `taskEngineDB.cyclez` and calls `queueRender('teRenderTaskGrid')` on `INSERT`/`UPDATE`/`DELETE`. This means:
- For genuinely concurrent cross-tab collisions, the *other* tabs will get the row via realtime regardless of what this function does.
- But there is one scenario realtime cannot cover: the collision is against a row that was **already committed before this call** (e.g., this session's own `teFetchAllData()` bootstrap hadn't finished populating the cache yet, per the ADR's own trigger theory) — no new `INSERT` event fires for a pre-existing row, so a tab relying solely on realtime would have no other signal.
- Conclusion: the collision branch must both (a) re-fetch and **return** the id (required, not optional), and (b) push the fetched row into `taskEngineDB.cyclez` + call `teRenderTaskGrid()` itself, mirroring the exact two lines the success path already uses (`task-engine.js:2887-2888`), rather than relying solely on realtime. This is a deliberate, justified adaptation of the sibling's shape — not a deviation for its own sake.

### 1.5 `teRenderTaskGrid`'s cyclez filter — confirms "ghost rows are invisible" (`assets/js/task-engine.js:357-365`)

```js
let sortedCyclez = taskEngineDB.cyclez.filter(c => {
    if (c.is_archived) return false;
    if (!isPersonalView) {
        return c.project_id === window.teActiveProjectId;
    } else {
        if (!c.project_id) {
            if (c.assigned_to_id === currentUserId) return true;
            return displayTasks.some(t => !t.parent_task_id && (t.personal_cycle_id === c.id || t.cycle_id === c.id));
        }
        if (c.project_id) {
            return displayTasks.some(t => !t.parent_task_id && !t.personal_cycle_id && t.cycle_id === c.id);
        }
        return false;
    }
});
```
For a no-owner row like Packerz (`assigned_to_id: null`, `project_id: null`), it only renders a header if `displayTasks.some(...)` finds ≥1 non-archived task pointing at it. Confirms: after the merge, exactly one Packerz header will render (the canonical row, now holding all the tasks); the other 46 rows, once archived and/or emptied of tasks, render nothing — matching the ADR's description exactly.

### 1.6 Call sites of the race — confirmed, not just cited from the ADR

`teGetOrCreateSectionId('Packerz')` is reached only via `teEnsureFulfillmentTasks` (task-engine.js:3096), itself called from `fetchUnfulfilledOrders()` (neogleamz-engine.js:73). Confirmed 7 real call sites for `fetchUnfulfilledOrders`/`teEnsureFulfillmentTasks`:
1. `index.html:5022` — `setTimeout(fetchUnfulfilledOrders, 100)` on Packerz pane navigation
2. `assets/js/packerz-module.js:1360` — post single-order completion re-sync
3. `assets/js/packerz-module.js:1451` — post-action re-sync (400ms delay, "Supabase indexing propagation")
4. `assets/js/packerz-module.js:2302` — another post-action re-sync path
5. `assets/js/packerz-module.js:2404` — post bulk-completion re-sync
6. `assets/js/neogleamz-engine.js:1104` (`syncFulfillzStats`) — periodic poller
7. `assets/js/system-event-delegator.js:654-656` — automated/test navigation helper that explicitly waits out `showFulfillzPane`'s internal `setTimeout(fetchUnfulfilledOrders, 100)`

**None of these is a single user-facing "Save"/"Create" button whose own click handler performs this specific insert** — they are all pane-navigation triggers, post-completion re-syncs, and a poller. **UI mutex (`window.executeWithButtonAction`) does not apply to this fix** — there is no button click to wrap; the actual insert is buried several async hops downstream of these triggers. This matches the ADR's conclusion, now confirmed by direct citation of every call site.

### 1.7 Master Reference discrepancy found (requires explicit confirmation — see Clarifying Questions)

Current bullet, `tools/SK8Lytz_App_Master_Reference.md:529`:
> `- \`cyclez\` (Sections): Repurposed as Asana-style "Sections" to vertically group tasks within a project or list. (\`owner_id\`, \`start_date\`, \`end_date\`, \`assigned_team_id\`, \`metadata\`, \`is_archived\`).`

This is **factually wrong against the live schema** (1.3 above): there is no `owner_id` column — the real column is `assigned_to_id`. The bullet also omits `project_id`, which is a real column directly relevant to this fix's constraint scoping. Per CLAUDE.md's anti-hallucination rule ("If the Reference contradicts live code, HALT and ask"), this is flagged as Clarifying Question 1 rather than silently corrected, even though the fix requires editing this exact line anyway for the new-constraint sync.

## 2. Corrections vs. the Intake Draft (summary)

| # | Draft claimed / proposed | Verified reality | Correction applied in this plan |
|---|---|---|---|
| 1 | Insert path needs `{data,error}` destructuring + `.select()` added | Both already exist in live code | Only add the `23505` branch; no restructuring of the existing insert call |
| 2 | Proposed snippet used `window.supabaseClient` | File convention is bare `supabaseClient` throughout this function | Use bare `supabaseClient` |
| 3 | Migration Step 0: `ORDER BY created_at DESC OFFSET 1` to pick the "keeper" | Race has run ~7 weeks; ghost rows can easily have *later* `created_at` than the true canonical row (`296d4a20-...`) — recency ≠ canonical. This is exactly the "fuzzy heuristic instead of explicit ID" anti-pattern CLAUDE.md's backend-engineering section forbids | Hardcode the canonical UUID `296d4a20-fcc0-48f7-85dc-62cec6dae98a` explicitly; identify losers generically as `lower(title)='packerz' AND id <> '296d4a20-...'` |
| 4 | 44-task-row merge proposed as a **manual, post-migration** step | The sibling migration (`20260724125318_add_taskz_packerz_unique_index.sql`) performs its analogous cleanup (de-dup archiving) **inside** the same `BEGIN...COMMIT` as the index creation. A manual post-step also reopens the exact orphaning-order risk the ADR itself calls out (archive-before-reassign would hide #1041/#1042 until a human runs the manual step) | Move the reassignment + archival of duplicates **inside** the migration's Step 0, atomically, matching the sibling's precedent |
| 5 | No mention of whether zero-refresh needs new render calls for the cleanup | `system-realtime-sync.js:141-177` already generically syncs `cyclez` and `taskz` UPDATE events into `taskEngineDB` + queues `teRenderTaskGrid` for every open tab | No extra application code needed for the migration's zero-refresh; it's already covered by existing realtime infra (documented explicitly so it isn't "missed" during implementation) |
| 6 | Collision branch: re-fetch and return id, no mention of local cache/render | Necessary, but for a different reason than the sibling (see 1.4) — the id is consumed by callers, and realtime cannot cover the "pre-existing row" collision case | Re-fetch **and** manually push to `taskEngineDB.cyclez` + call `teRenderTaskGrid()`, mirroring the success path's own two lines, not just relying on realtime |
| 7 | Master Reference bullet: append constraint only | Existing bullet already contains a factual error (`owner_id` vs. real `assigned_to_id`) and omits `project_id` | Flagged as Clarifying Question 1; correction proposed but not silently applied |
| 8 | Duplicate rows: hard `DELETE` (per ADR design decision 4) | Technically safe (`ON DELETE SET NULL`, confirmed), but `is_archived` already exists, `teRenderTaskGrid` already excludes archived cyclez from rendering (1.5), and the new partial index already excludes archived rows — meaning **archiving alone fully satisfies both the visual fix and the constraint**, and matches this app's dominant soft-delete convention (used by the sibling migration itself, plus `projectz`/`teams`/`taskz`) | Recommended switch to archive-not-delete; flagged as Clarifying Question 2 since it reverses an explicit, reasoned ADR decision rather than an oversight |

## 3. Implementation Strategy

### Layer 1 — Database migration (load-bearing fix + one-time cleanup, single transaction)

**New file:** `supabase/migrations/20260724HHMMSS_add_cyclez_packerz_unique_index.sql` (timestamp must be a real UTC wall-clock stamp **later than** the sibling's `20260724125318`, same naming convention: `YYYYMMDDHHMMSS_add_cyclez_packerz_unique_index.sql`).

Proposed contents (mirrors the sibling migration's comment/structure style exactly — header context block, `PRE-CHECK`, `STEP 0` cleanup, `STEP 1` constraint, single `BEGIN...COMMIT`):

```sql
-- Migration: Add partial unique index on cyclez to close the Packerz/Batchez/Layerz
-- system-section duplicate race, and merge the two real task-bearing Packerz duplicates.
-- Date: 2026-07-24
--
-- CONTEXT: window.teGetOrCreateSectionId (assets/js/task-engine.js:2845-2900) does a
-- check-then-act (check local cache + in-flight lock, then INSERT if neither hit) with
-- no DB constraint backing it. High-frequency calls to teGetOrCreateSectionId('Packerz')
-- (via teEnsureFulfillmentTasks, itself invoked from 7 uncoordinated call sites including
-- a realtime-adjacent poller and pane-navigation timers -- see
-- docs/architecture/cyclez-packerz-section-duplication-race.md) raced past a cold/
-- resetting in-memory lock (teInFlightSections, tab/session-scoped only), producing 47
-- duplicate "Packerz" cyclez rows in production. Batchez/Layerz share the identical
-- function but are called far less often and show no duplication (1 row each) --
-- confirming frequency-based exposure, not a function-level flaw.
--
-- SCOPING: cyclez is a general-purpose "sections" table also used for arbitrary
-- user/project/personal sections (nullable assigned_to_id/assigned_team_id/project_id --
-- e.g. "PERSONNAL TASKS", "test section" are real, legitimate rows). The index below is
-- scoped ONLY to the three known system-managed titles with no owner, so it cannot block
-- two different users/projects from independently naming a section, e.g., "Backlog."
--
-- PRE-CHECK (run first, read-only -- re-confirm live state immediately before Step 0 runs;
-- do not trust the hardcoded canonical id below without this check passing):
--   SELECT id, is_archived, created_at,
--          (SELECT count(*) FROM public.taskz t WHERE t.cycle_id = c.id) AS task_count
--   FROM public.cyclez c
--   WHERE lower(c.title) = 'packerz'
--   ORDER BY task_count DESC, created_at ASC;
--   -- Expect: id 296d4a20-fcc0-48f7-85dc-62cec6dae98a with task_count = 12 (or higher, if
--   -- new orders landed since the ADR's investigation), and id
--   -- c4b9c82c-bca9-4e0b-9beb-659d6bbef150 with task_count = 44. If the canonical id's
--   -- row is missing or its task_count is 0, STOP and re-investigate before proceeding --
--   -- do not blindly re-run with a different id.
--
-- STEP 0 (REQUIRED, runs first in this same transaction, mirroring the precedent set by
-- 20260724125318_add_taskz_packerz_unique_index.sql of doing cleanup INSIDE the migration
-- rather than as a separate manual step): merge every "Packerz" duplicate onto the single
-- canonical, actively-used row (296d4a20-fcc0-48f7-85dc-62cec6dae98a -- chosen for recency
-- of active use through 2026-07-19, NOT for row age or task count, since the other
-- duplicate's 44 tasks are a one-time 2026-06-02 bulk-seed artifact). Losers are identified
-- generically (lower(title)='packerz' AND id <> canonical) rather than hardcoding just the
-- one known 44-task id, so any additional ghost row that unexpectedly holds a task is also
-- covered. taskz.cycle_id is reassigned BEFORE any cyclez row is archived, so no task is
-- ever transiently ungrouped (taskz_cycle_id_fkey is ON DELETE SET NULL, not CASCADE, so no
-- row would be destroyed either way -- but sequencing still avoids a visible flicker).

BEGIN;

-- 0a. Reassign tasks off every non-canonical "Packerz" row onto the canonical row.
UPDATE public.taskz
SET cycle_id = '296d4a20-fcc0-48f7-85dc-62cec6dae98a'
WHERE cycle_id IN (
  SELECT id FROM public.cyclez
  WHERE lower(title) = 'packerz'
    AND id <> '296d4a20-fcc0-48f7-85dc-62cec6dae98a'
);

-- 0b. Archive every non-canonical "Packerz" duplicate now that its tasks (if any) have
-- been reassigned above. NOTE: archived, not hard-deleted -- see plan Clarifying
-- Question 2 for why this diverges from the ADR's stated "delete" decision.
UPDATE public.cyclez
SET is_archived = true
WHERE lower(title) = 'packerz'
  AND id <> '296d4a20-fcc0-48f7-85dc-62cec6dae98a'
  AND is_archived IS NOT TRUE;

-- STEP 1: the load-bearing constraint. Scoped to the three known system-managed section
-- titles with no owner (assigned_to_id/assigned_team_id/project_id all NULL) and not
-- archived -- exactly what window.teGetOrCreateSectionId creates. Arbitrary user/project
-- sections (which always have at least one owner column set, or a different title) are
-- entirely unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS idx_cyclez_system_sections
ON public.cyclez ( lower(title) )
WHERE lower(title) IN ('packerz', 'batchez', 'layerz')
  AND assigned_to_id IS NULL
  AND assigned_team_id IS NULL
  AND project_id IS NULL
  AND is_archived IS NOT TRUE;

COMMIT;
```

**Verification query to run after applying** (confirms exactly 1 non-archived Packerz row remains, holding 56 tasks — the original 12 + the reassigned 44, minus whatever's since completed/archived at the task level):
```sql
SELECT c.id, c.is_archived, count(t.id) AS task_count
FROM public.cyclez c
LEFT JOIN public.taskz t ON t.cycle_id = c.id
WHERE lower(c.title) = 'packerz'
GROUP BY c.id, c.is_archived
ORDER BY c.is_archived, task_count DESC;
```

### Layer 2 — `error.code === '23505'` handling in `teGetOrCreateSectionId`

Exact proposed diff (inside the existing `teInFlightSections[lowerTitle] = (async () => { try { ... } ... })();` IIFE, `assets/js/task-engine.js:2878-2897` — only the insert block changes; the surrounding `try`/`catch`/`finally` structure is untouched):

```js
            const { data, error } = await supabaseClient.from('cyclez').insert([payload]).select();
            if (error) {
                if (error.code === '23505') {
                    // Layer 1 companion: benign -- another tab, another user's session, or
                    // this same tab immediately after a reload already won the race for
                    // this system section via idx_cyclez_system_sections. Unlike
                    // teEnsureFulfillmentTasks's fire-and-forget taskz insert (which can
                    // just no-op, since nothing consumes its return value), THIS function's
                    // return value is the section id every caller attaches to a new task's
                    // cycle_id -- so we re-fetch the winning row here rather than rely
                    // solely on system-realtime-sync.js's INSERT handler, which may not
                    // have delivered the row yet, or -- if the row predates this session
                    // entirely -- never fires an INSERT event for it at all.
                    console.warn(`[TaskEngine] Section "${cleanTitle}" already exists (race caught by DB constraint) — re-fetching id.`);
                    const { data: existing, error: refetchError } = await supabaseClient
                        .from('cyclez')
                        .select('*')
                        .ilike('title', cleanTitle)
                        .is('assigned_to_id', null)
                        .is('assigned_team_id', null)
                        .is('project_id', null)
                        .eq('is_archived', false)
                        .maybeSingle();
                    if (refetchError) throw refetchError;
                    if (existing) {
                        if (!taskEngineDB.cyclez.find(c => c.id === existing.id)) taskEngineDB.cyclez.push(existing);
                        if (typeof teRenderTaskGrid === 'function') teRenderTaskGrid();
                        return existing.id;
                    }
                    throw error; // unexpected: constraint fired but no matching row found on re-fetch
                }
                throw error;
            }
            if (data && data.length > 0) {
                taskEngineDB.cyclez.push(data[0]);
                if (typeof teRenderTaskGrid === 'function') teRenderTaskGrid();
                return data[0].id;
            }
```

Notes:
- `.ilike('title', cleanTitle)` (case-insensitive, no wildcards) is used instead of `.eq('title', ...)` because the DB constraint is on `lower(title)` — an exact-case `.eq` could miss the winning row if another caller ever passed different casing. Confirmed `.is('col', null)` and `.maybeSingle()` are both established patterns already used elsewhere in this codebase (`assets/js/sales-module.js:397,400`), so this is stylistically consistent, not a new idiom.
- The re-fetch predicate mirrors the index's `WHERE` clause 1:1 (`assigned_to_id`/`assigned_team_id`/`project_id` all NULL, `is_archived = false`) so it can only ever match the exact row the constraint is protecting.
- No changes to the function signature, the outer `try/catch/finally`, or any caller.

### Layer 3 — Master Reference schema-doc sync

**File:** `tools/SK8Lytz_App_Master_Reference.md`, replacing the `cyclez` bullet at line 529.

Proposed replacement (pending Clarifying Question 1 sign-off on the `owner_id`→`assigned_to_id` correction):

```
- `cyclez` (Sections): Repurposed as Asana-style "Sections" to vertically group tasks within a project or list. (`assigned_to_id`, `start_date`, `end_date`, `assigned_team_id`, `project_id`, `metadata`, `is_archived`). **Constraint:** partial unique index `idx_cyclez_system_sections` on `lower(title)` WHERE `lower(title) IN ('packerz','batchez','layerz')` AND `assigned_to_id IS NULL` AND `assigned_team_id IS NULL` AND `project_id IS NULL` AND `is_archived IS NOT TRUE` — enforces at most one active system-managed section per title (Packerz/Batchez/Layerz), closing a check-then-act duplicate-row race in `window.teGetOrCreateSectionId` (fix/cyclez-packerz-section-duplication-race, 2026-07-24). Arbitrary user/project/personal sections (which always have at least one owner column set) are unaffected.
```

This mirrors the style of the sibling's already-shipped `taskz` bullet edit (line 530) exactly (same "**Constraint:**" phrasing, same fix-branch/date citation convention).

## 4. Security

- **XSS:** None. No `innerHTML`/`insertAdjacentHTML`/`document.write`/`outerHTML` assignments are added or touched — the entire diff is Supabase query/error-handling logic and SQL. `node scripts/xss-audit.js --warn` scoped to `assets/js/task-engine.js` is expected to show zero new findings; recommend running it anyway post-implementation as cheap insurance (per CLAUDE.md's post-task validation swarm requirement).
- **Print-window DOMPurify:** N/A — this fix touches no print/report window code path.
- **RLS:** No policy change. `cyclez`'s existing `authenticated_full_access` policy (`USING (true) WITH CHECK (true)`) and `anon` grants are unchanged by this fix; a partial unique index does not interact with RLS. (The permissive `anon`/`authenticated_full_access` grant itself is a pre-existing, separately-tracked security finding — out of scope here, exactly as the ADR scoped out the unrelated "Production and Manufacturing" duplicate.)
- **Schema change type:** one new partial unique **index** (`idx_cyclez_system_sections`) — no new columns, no dropped columns, no RLS policy edits. Two `UPDATE` statements (data cleanup) inside the same migration transaction.

## 5. Vanilla JS Constraints

- No framework code introduced. All changes use the existing native Supabase JS client call shape (`supabaseClient.from(...).insert(...).select()`, `.select().ilike().is().eq().maybeSingle()`), matching patterns already present elsewhere in this file and in `sales-module.js`.
- No `var` — the existing function already uses `let`/`const` exclusively; the new branch follows suit.
- Web Bluetooth: N/A, not touched.
- No Node shims; the migration is a plain `.sql` file executed via the Supabase CLI/dashboard, consistent with the sibling migration.

## 6. 4-State UX (Loading / Error / Empty / Success)

This fix does not introduce a new rendered data component — `teGetOrCreateSectionId` is an internal data-layer helper, not a UI component with its own loading/empty states. The relevant checkpoints:
- **Success:** unchanged — a genuinely new section still pushes to cache + renders via the existing two lines; a collision now *also* resolves to a successful, populated section id (previously this path either silently returned `null`/`undefined` on an unhandled DB error, or — pre-migration — happily created another duplicate).
- **Error (with fallback):** if the constraint fires and the re-fetch *also* fails to find a matching row (`existing` is falsy) or itself errors, the original `error` is re-thrown and caught by the existing outer `catch(e)` → `console.error` → function returns `null`. Callers (`teSyncTask`, `teEnsureFulfillmentTasks`) already tolerate a `null`/undefined `cycle_id` gracefully (the resulting task is simply created without a section grouping rather than blocking the user) — this existing graceful-degradation fallback is unchanged.
- **Empty:** N/A — no list/table being rendered by this function itself. (`teRenderTaskGrid`'s own empty-state handling for "no tasks in a section" is untouched by this fix.)
- **Loading:** N/A — no user-facing loading indicator is associated with this background helper; it runs invisibly inside async flows already in place.

## 7. UI Mutex

**N/A for this fix.** Confirmed via direct citation of all 7 call sites reaching this code path (Section 1.6) — none is a single user-facing button whose own click handler performs this insert directly; they are pane-navigation timers, post-completion re-syncs, and a poller several async hops upstream of the actual `INSERT`. The database partial unique index (cross-tab/cross-session) plus the existing `teInFlightSections` lock (same-tab, already airtight for genuinely synchronous double-calls since JS is single-threaded) are the correct and sufficient mitigations here — not `window.executeWithButtonAction`.

## 8. Zero-Refresh

No new render-re-invocation code is required for the migration's data cleanup itself: `assets/js/system-realtime-sync.js:141-177`'s generic `postgres_changes` handler already listens on `cyclez` and `taskz` (both in its `taskTables` list) and, on any `UPDATE` (which is exactly what the migration's `is_archived = true` and `cycle_id` reassignment produce), updates `taskEngineDB[table]` in place and calls `queueRender('teRenderTaskGrid')` — for every currently-open session, automatically, no reload needed.

For the Layer 2 code change: the success path already re-invokes `teRenderTaskGrid()` (existing behavior, unchanged); the new collision branch explicitly re-invokes `teRenderTaskGrid()` too (Section 3, Layer 2) after pushing the re-fetched row into `taskEngineDB.cyclez`, so both outcomes of `teGetOrCreateSectionId` leave the UI current without requiring a manual refresh.

## 9. Topological Integrity

No new buttons, modals, or DOM elements are created, moved, or deleted by this fix — it is purely a data-integrity/race-condition fix touching a data-layer helper and a migration. **No Mermaid Architectural Blueprint update is required** in `tools/SK8Lytz_App_Master_Reference.md`.

## 10. Risk Assessment

**Low, contingent on the two clarifying questions below being resolved before implementation:**
- The index itself is additive and safe (mirrors the already-shipped sibling migration's shape).
- The reassignment UPDATE is safe regardless of ordering relative to archival, since `taskz_cycle_id_fkey` is `ON DELETE SET NULL` not `CASCADE` (no data-loss risk either way — sequencing only affects a possible transient visual flicker, which the in-transaction ordering above eliminates).
- The one live risk worth calling out explicitly: the migration hardcodes canonical id `296d4a20-fcc0-48f7-85dc-62cec6dae98a`. The included `PRE-CHECK` query must be re-run and its result manually eyeballed immediately before running Step 0 in production, since time has passed since the ADR's original investigation and new orders may have landed on either duplicate in the interim. Do not run Step 0 blind.

## 11. Clarifying Questions

1. **Master Reference correction (Section 1.7):** the existing `cyclez` bullet at `tools/SK8Lytz_App_Master_Reference.md:529` states a non-existent column `owner_id`; the real column (confirmed in `supabase/migrations/00000000000000_schema.sql:1168`) is `assigned_to_id`, and the bullet also omits the real `project_id` column. Confirm it's correct to fix both errors as part of this task's required schema-doc-sync edit (Section 3, Layer 3) — since this task must touch this exact line anyway to document the new constraint, or would you prefer the correction be scoped out and filed separately (e.g. to `tools/SK8Lytz_Bucket_List.md` §🧹 Technical Debt) so this fix's diff stays narrowly scoped?
2. **Archive vs. hard-delete for the 46 duplicate `cyclez` rows (Section 2, row 8):** the ADR explicitly decided on hard `DELETE` ("these are section/grouping metadata rows, not task records with their own audit trail"). Live-code verification found that `is_archived` already exists on `cyclez`, `teRenderTaskGrid` already excludes archived cyclez rows from rendering (Section 1.5), and the new partial unique index already excludes archived rows from the uniqueness check — meaning archiving alone fully satisfies both the visual fix and the constraint, is reversible, and matches this app's dominant soft-delete convention (used by the sibling migration itself and by `projectz`/`teams`/`taskz`). This plan's proposed SQL (Section 3, Layer 1) uses **archive**, diverging from the ADR's stated decision. Please confirm archive is acceptable, or explicitly reaffirm hard-delete and this plan's SQL will be revised to `DELETE FROM public.cyclez WHERE ...` instead of the `UPDATE ... SET is_archived = true` shown above.
3. **Migration timestamp:** this plan uses the placeholder `20260724HHMMSS` for the new migration filename. Confirm the implementer should stamp the actual UTC creation time (must sort after `20260724125318`, the sibling migration, per this project's chronological-filename convention) rather than a value I'd have to guess here.

## Files Touched

- `supabase/migrations/20260724HHMMSS_add_cyclez_packerz_unique_index.sql` — **new file.** Partial unique index (`idx_cyclez_system_sections`) + in-transaction one-time cleanup (reassign `taskz.cycle_id` off every duplicate "Packerz" `cyclez` row onto the canonical `296d4a20-fcc0-48f7-85dc-62cec6dae98a`, then archive the duplicates — pending Clarifying Question 2 on archive-vs-delete).
- `assets/js/task-engine.js` — edit inside `window.teGetOrCreateSectionId` (currently lines 2844-2900; specifically the insert block at lines 2884-2890), adding an `error.code === '23505'` branch that re-fetches and returns the winning row's id, mirroring (with a necessary adaptation, see Section 1.4) the sibling pattern already shipped in `teEnsureFulfillmentTasks` (lines 3118-3134). No other function in this file is touched.
- `tools/SK8Lytz_App_Master_Reference.md` — edit the `cyclez` bullet at line 529 (Database Schemas / Task Engine section) to document the new constraint, pending Clarifying Question 1 on the `owner_id`/`assigned_to_id` correction.

**Not touched (verified, no changes needed):**
- `assets/js/system-realtime-sync.js` — already generically handles `cyclez`/`taskz` INSERT/UPDATE/DELETE sync + re-render; confirmed sufficient as-is (Section 1.4, Section 8).
- `assets/js/packerz-module.js`, `index.html`, `assets/js/neogleamz-engine.js`, `assets/js/system-event-delegator.js` — all 7 call sites reaching this race (Section 1.6) confirmed as pane-navigation/re-sync/poller triggers, none requiring a code change or a UI mutex wrap.
- `tools/SK8Lytz_Bucket_List.md` — per CLAUDE.md's ledger exemption, not part of this task's micro-commits; syncs at `/wind-down`.
