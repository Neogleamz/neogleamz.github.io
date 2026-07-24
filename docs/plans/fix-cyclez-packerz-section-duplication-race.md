# Implementation Plan: fix/cyclez-packerz-section-duplication-race

## Task Summary

Close a check-then-act (TOCTOU) race in `window.teGetOrCreateSectionId` that creates duplicate `cyclez` rows (section metadata) for "Packerz" when concurrent calls overlap in flight. The race is triggered by high-frequency calls from realtime subscriptions and pane navigation (the same 7 uncoordinated call sites identified in the just-shipped `fix/taskz-packerz-duplication-race`). The backend absence of a database unique constraint on `cyclez(title)` for system-managed sections permits the race to manifest. Fix in three layers: (1) database partial unique index (scoped to system sections only), (2) explicit constraint-violation handling in `teGetOrCreateSectionId`, (3) one-time data cleanup merging the two real task-bearing duplicate sections into one canonical row. Clean up the existing 47 duplicate cyclez rows (45 empty ghost rows, 2 real task-bearing rows to merge).

## Source

Derived from ADR: [docs/architecture/cyclez-packerz-section-duplication-race.md](../architecture/cyclez-packerz-section-duplication-race.md) (whiteboard session + live production DB investigation, 2026-07-24).

## Background Evidence (from the ADR & Investigations)

### Root Cause
`window.teGetOrCreateSectionId` ([assets/js/task-engine.js:2845-2899](../../assets/js/task-engine.js)) performs a classic check-then-act (TOCTOU) race:
1. Check local cache (`taskEngineDB.cyclez`)
2. Check in-flight lock (`teInFlightSections[lowerTitle]`)
3. If neither, `INSERT` a new cyclez row (no DB constraint prevents a duplicate title)

The in-flight lock is purely in-memory and session/tab-scoped — it resets on page load and provides zero protection across tabs/sessions. Unlike the `taskz` fix (which layers a client lock *plus* a database unique constraint), `teGetOrCreateSectionId` has *only* the client lock with no database-level backstop — `cyclez` has no unique constraint on `title`.

### Live Data Evidence
Via direct Supabase CLI queries (2026-07-24):
- **47 duplicate "Packerz" cyclez rows** exist in production (not 2, not a visual artifact)
- **2 rows hold real tasks:** one with 44 tasks (2026-06-02 bulk-seed, mostly archived except orders #1041/#1042), one with 12 tasks (currently active, 2026-06-06 through 2026-07-19)
- **45 rows are ghost rows** with zero tasks, created by losing race attempts, invisible in UI (renderer only displays sections with ≥1 task), permanently orphaned
- **`batchez` and `layerz`** (which call the identical function) sit at 1 row each — no duplication observed, confirming it's Packerz's higher call frequency (same 7 uncoordinated sites from the previous fix) that triggers the race, not a flaw in the function itself

### Why This Matters
Users see two visually-disconnected "PACKERZ" section headers in the Task Engine's Inbox/List view, splitting fulfillment work across two groups — a user scanning the section could easily miss the second, disconnected group. Additionally, 45 empty `cyclez` rows sit permanently in the database, corrupting the schema's integrity. Unlike duplicate *tasks* (which could harmlessly resolve via "pick the first one"), duplicate *sections* split the unified grouping that's core to the Task Engine's UX model.

### Pattern Validation
The codebase just shipped a proven, analogous fix in `fix/taskz-packerz-duplication-race` (merged 2026-07-24) that combined: (a) database partial unique index via migration, (b) client-side in-flight promise cache, (c) explicit `error.code === '23505'` constraint-violation handling. The same pattern applies directly here, adapted for `cyclez`'s ownership-scoping requirements.

## Files Touched

- **Database migration:** `supabase/migrations/` (new file — timestamp + `_add_cyclez_packerz_unique_index.sql`)
- **Client-side constraint handling:** `assets/js/task-engine.js` (add `error.code === '23505'` branch to `teGetOrCreateSectionId`)
- **Schema documentation sync:** `tools/SK8Lytz_App_Master_Reference.md` (append constraint to existing `cyclez` table bullet)
- **One-time data cleanup:** direct Supabase query/manual merge + deletion of duplicate rows (no code file touched; executed via Node CLI or Supabase dashboard, outside codebase)

## Implementation Strategy

### Layer 1: Database Partial Unique Index (Load-Bearing Fix)

**Migration file:** `supabase/migrations/20260724<timestamp>_add_cyclez_packerz_unique_index.sql`

Create a partial unique index on `cyclez` scoped *only* to the three known auto-created global system sections (Packerz, Batchez, Layerz) and the "no owner" condition:

```sql
-- Step 0: Archive duplicate cyclez rows before creating the constraint
WITH duplicate_cycles AS (
  SELECT id FROM public.cyclez
  WHERE lower(title) = 'packerz'
    AND assigned_to_id IS NULL
    AND assigned_team_id IS NULL
    AND project_id IS NULL
    AND is_archived IS NOT TRUE
  ORDER BY created_at DESC
  OFFSET 1  -- Keep only the most recent active one
)
UPDATE public.cyclez
SET is_archived = true
WHERE id IN (SELECT id FROM duplicate_cycles);

-- Step 1: Create the partial unique index to prevent future duplicates
CREATE UNIQUE INDEX idx_cyclez_system_sections 
ON public.cyclez ( lower(title) ) 
WHERE lower(title) IN ('packerz', 'batchez', 'layerz')
  AND assigned_to_id IS NULL 
  AND assigned_team_id IS NULL 
  AND project_id IS NULL
  AND is_archived IS NOT TRUE;
```

This constraint ensures that:
- Only the three known system sections are constrained (custom user/project sections unaffected)
- Multiple system sections can exist as long as they have different titles
- Archived copies are allowed to exist (e.g., historical record) but excluded from the uniqueness check
- Any new concurrent insert of a Packerz section (no owner, not archived) will be rejected with a constraint violation

**Rationale for scoping:** `cyclez` is a general-purpose section table used for personal tasks, project-specific sections (RAILZ, SK8LYTZ CONTROL BOX, GLOWZ), and ad-hoc user-created sections. A global unique constraint on `title` would incorrectly block legitimate cases (two different users independently naming a section "Backlog"). Only the three *system-managed* auto-created sections require singleton enforcement.

### Layer 2: Constraint-Violation Handling in `teGetOrCreateSectionId`

**In `assets/js/task-engine.js` (existing function at lines 2845-2899):**

After the Supabase `INSERT` call in the `teGetOrCreateSectionId` flow, add explicit `{data, error}` destructuring with a benign no-op handler for constraint violations:

```js
const {data, error} = await window.supabaseClient
  .from('cyclez')
  .insert([{title, color_hex, ...}]);

if (error && error.code === '23505') {
  // Benign constraint collision — another concurrent call already created this section
  // Re-fetch by title and return its id
  const {data: existing} = await window.supabaseClient
    .from('cyclez')
    .select('id')
    .eq('title', title)
    .single();
  if (existing) return existing.id;
  // If re-fetch fails, the error is genuinely unexpected — let it propagate
  throw error;
}

if (error) throw error;
return data[0].id;
```

**Rationale:** The Supabase JS client resolves (not rejects) on database errors, returning `{data: null, error: ErrorObject}`. A `unique_violation` (code `'23505'`) in this context is not a hard failure — it means another in-flight call won the race and created the section first. Rather than treating this as an error, the app simply re-queries for the now-existing row and returns its id, making the outcome benign to the caller.

### Layer 3: Schema Documentation Sync

**In `tools/SK8Lytz_App_Master_Reference.md` (Database Schemas section):**

Append to the existing `cyclez` table documentation bullet:
```
- `cyclez` (sections/cycles within projects and personal boards): Contains a partial unique index on `lower(title)` scoped to system-managed sections (Packerz, Batchez, Layerz) with no owner (`assigned_to_id IS NULL AND assigned_team_id IS NULL AND project_id IS NULL AND is_archived IS NOT TRUE`), enforcing singleton sections for auto-created global groupings while permitting arbitrary user/project-specific sections to reuse titles.
```

### One-Time Data Cleanup (Post-Migration)

**Executed manually, not via code:**

After the migration is live (step 0 will have already archived the 45 extra rows), manually:

1. **Query the current state:** Verify that `cyclez` now has exactly 2 non-archived "Packerz" rows (one with 44 tasks, one with 12)
   ```sql
   SELECT id, count(t.id) as task_count 
   FROM cyclez c
   LEFT JOIN taskz t ON t.cycle_id = c.id
   WHERE lower(c.title) = 'packerz' AND NOT is_archived
   GROUP BY c.id
   ORDER BY task_count DESC;
   ```

2. **Merge tasks onto the canonical active section:**
   - Keep the row with 12 tasks (currently active, `296d4a20-fcc0-48f7-85dc-62cec6dae98a`) as canonical
   - Reassign all 44 tasks from the older bulk-seed row (`c4b9c82c-bca9-4e0b-9beb-659d6bbef150`) to the canonical row
   ```sql
   UPDATE taskz 
   SET cycle_id = '296d4a20-fcc0-48f7-85dc-62cec6dae98a'
   WHERE cycle_id = 'c4b9c82c-bca9-4e0b-9beb-659d6bbef150';
   ```

3. **Archive the now-empty old section:**
   ```sql
   UPDATE cyclez 
   SET is_archived = true
   WHERE id = 'c4b9c82c-bca9-4e0b-9beb-659d6bbef150';
   ```

4. **Verify the merge:** After reassignment, the old section should hold zero tasks:
   ```sql
   SELECT id, title, count(t.id) as task_count 
   FROM cyclez c
   LEFT JOIN taskz t ON t.cycle_id = c.id
   WHERE lower(c.title) = 'packerz'
   GROUP BY c.id, c.title;
   ```

**Why not a coded cleanup:** Unlike the `taskz` fix (where duplicate rows could be archived directly), this cleanup involves a deliberate merge decision (which duplicate becomes canonical) informed by live data inspection (recency + active task count). Step 0 of the migration archives the 45 ghost rows automatically; the 2-row merge is a one-time human judgment call best done as a manual query.

## Design-Decision Fidelity Check (Against ADR)

- ✅ All three fix layers are bundled (database constraint + client handling + manual merge)
- ✅ Database constraint is the only layer that closes the race across tabs/sessions
- ✅ Client-side in-flight lock (`teInFlightSections`) is kept as-is for same-tab efficiency; no redesign needed
- ✅ Constraint scoping is narrowed to the three system sections only, avoiding false-positive blocks on user-created sections
- ✅ Data cleanup is a deliberate one-time merge, not a sweeping re-audit
- ✅ No security surface changes: no new rendering code, no new DOM sinks

## Security / Schema / UX Checklist

**XSS Guards:**
- No new innerHTML/insertAdjacentHTML calls — only adding error handling to existing query logic
- Output already protected by existing `window.safeHTML` in task rendering

**Database Integrity & RLS:**
- New partial unique index doesn't change RLS policy — same access rules apply
- Constraint violation handling is a benign no-op (app just re-queries the section that won the race)
- Reassignment of tasks via `UPDATE taskz SET cycle_id = ...` is safe — foreign key allows nulls on delete, not relevant here

**Vanilla JS Constraints:**
- Error handling uses only native Supabase client patterns (`{data, error}` destructuring)
- No new framework code, no new async patterns beyond what already exists

**4-State UX (Load/Error/Empty/Success):**
- Section creation success state is unchanged: rows appear in UI via realtime subscription, or benignly no-op if a concurrent call won the race
- Error state: constraint violation is caught and re-queried, user sees no error
- Empty sections render only if they hold ≥1 task (existing behavior) — after cleanup, no orphaned empty sections remain

**Topological Integrity:**
- No new buttons, modals, or DOM elements — only fixing internal data consistency
- No Mermaid blueprint changes needed

## Risk Assessment

**Low:**
- The database index constraint is additive (migration is safe to apply, safe to roll back)
- The client error handling is defensive, not structural — if the re-query fails, the error propagates (no silent failure)
- The data cleanup is a one-time manual step with no code to break
- All changes are scoped to system section creation; no impact on other modules

**Blockers:** None identified. Fix is a straightforward mirror of the just-shipped `taskz` fix, adapted for `cyclez`'s ownership scoping.

## Clarifying Questions

None. Requirements, layers, and file touches are all confirmed by the ADR investigation. Implementation can proceed directly once approved by `/bucketlist`.
