# ADR: Packerz Task Engine Section Duplication Race (`cyclez` table)

*Whiteboard session — 2026-07-24*

## 1. Context & Objectives

**Business problem:** The Task Engine's Inbox/List view shows two separate "PACKERZ" section headers, splitting Packerz tasks across two visually-disconnected groups instead of one unified section — e.g. orders #1046-#1051 render under one PACKERZ header, while orders #1041/#1042 render under a second, separate PACKERZ header further down the page (visible in the reporting screenshot, right after the "PERSONNAL TASKS" section). A user scanning the Packerz section for outstanding work could easily miss the second, disconnected group entirely.

**Live database investigation (not just a UI symptom) reveals this is far worse than a visual split:** the `cyclez` table (which backs Task Engine "sections") currently contains **47 separate rows all titled "Packerz"** in the live production database — not 2. Of those 47:
- **1 row** (`296d4a20-fcc0-48f7-85dc-62cec6dae98a`) holds 12 tasks spanning 2026-06-06 through 2026-07-19 — this is the actively-used section holding the current/recent orders (#1046-#1051 etc.), the one that renders as the top PACKERZ header.
- **1 row** (`c4b9c82c-bca9-4e0b-9beb-659d6bbef150`) holds 44 tasks, **all created within a 0.47-second window on 2026-06-02** (04:14:17.238303 to 04:14:17.711528) — almost certainly a historical bulk-import/seed event. Two of those 44 tasks (orders #1041/#1042) are still active/`Todo`; the remaining ~42 are presumably completed/archived, which is why this cycle doesn't render as a giant 44-item group in the current List view. This is the second, disconnected PACKERZ header the user is seeing.
- **The other 45 rows have zero tasks attached** — pure "ghost" section rows, created and immediately orphaned by a losing race, invisible in the UI (the renderer only shows a section header for cycles with at least one task), but permanently sitting in the database.

**Scope:** (1) confirm and document the root cause (a sibling race to the one just fixed in `fix/taskz-packerz-duplication-race`, but in the `cyclez` table instead of `taskz`); (2) fix the race so this cannot recur; (3) merge the two real task-holding duplicate cycles into one canonical section and clean up the 45 empty ghost rows.

## 2. Architectural Overview (Context Level)

**Root cause: `window.teGetOrCreateSectionId` (task-engine.js:2845-2899) has the identical class of check-then-act (TOCTOU) race just fixed in `teEnsureFulfillmentTasks`, but with a weaker defense and zero database backstop.**

```js
window.teGetOrCreateSectionId = async function(title) {
    // 1. Check local cache (taskEngineDB.cyclez, populated once by the initial teFetchAllData() bootstrap)
    let section = taskEngineDB.cyclez.find(c => c.title.toLowerCase() === lowerTitle);
    if (section) return section.id;

    // 2. Check in-flight lock (teInFlightSections — a plain JS object, module-level)
    if (teInFlightSections[lowerTitle]) return teInFlightSections[lowerTitle];

    // 3. Insert a new row (no DB constraint prevents a duplicate title)
    ...
};
```

The in-flight lock (`teInFlightSections`) is **purely in-memory and scoped to a single browser tab's JS execution context** — it resets to empty on every page load/reload, and provides zero protection across tabs or sessions. Unlike the `taskz` fix (which layered a client lock *plus* a database unique constraint), `teGetOrCreateSectionId` has **only** the client lock, with no database-level backstop at all — `cyclez` has no unique constraint or index on `title` (confirmed: only a primary key on `id`).

**Why Packerz specifically, and not Batchez/Layerz (which share the identical function and colorMap entry):**

```
SELECT lower(title), count(*) FROM cyclez GROUP BY lower(title) ORDER BY count(*) DESC;
  packerz  → 47 rows
  (production and manufacturing → 2 rows, unrelated: zero code references, a manually-duplicated user-created section, different bug class, out of scope here)
  batchez  → 1 row  (no duplication)
  layerz   → 1 row  (no duplication)
```

`teGetOrCreateSectionId('Packerz')` is called from `teEnsureFulfillmentTasks` (task-engine.js:3096), which is itself triggered via `fetchUnfulfilledOrders()` — the same function identified in `fix/taskz-packerz-duplication-race` as having **7 independent, uncoordinated call sites**, including a realtime listener firing on every `sales_ledger` mutation and a periodic stats poller (`syncFulfillzStats`). `teGetOrCreateSectionId('Batchez')`/`('Layerz')` are called far less frequently (only on deliberate user actions like creating a Work Order or Print Job), so they're exposed to the same theoretical race but have essentially never hit it in practice (1 row each, no observed duplication).

**Most likely concrete trigger mechanism (inferred, not directly observed — flagging appropriately):** `index.html:5022`'s `setTimeout(fetchUnfulfilledOrders, 100)` fires 100ms after any navigation to the Packerz pane. On a fresh page load/reload, if that 100ms timer fires *before* the same session's initial `teFetchAllData()` bootstrap has finished populating `taskEngineDB.cyclez`, that session's `teGetOrCreateSectionId('Packerz')` call sees an empty local cache, sees no in-flight lock (fresh JS context), and creates a new row — independent of any other tab or session. Given Packerz is a high-traffic operational pane (checked many times daily), 46 such races over ~7 weeks (since the 2026-06-02 bulk-seed event) is consistent with routine multi-times-daily usage, not requiring literal simultaneous multi-tab access to explain the volume.

**Schema check confirms a scoped, not global, constraint is required:** `cyclez` (`00000000000000_schema.sql:1162-1173`) has nullable `assigned_to_id` (FK to `auth.users`), `assigned_team_id` (FK to `teams`), and `project_id` (FK to `projectz`) columns — confirming `cyclez` is a general-purpose "section" table used for personal task sections, project-specific sections (e.g. under RAILZ, SK8LYTZ CONTROL BOX, GLOWZ), and ad hoc user-created sections (e.g. "PERSONNAL TASKS", "test section" — both present in the live title list) *in addition to* the three auto-created global system sections. A global unique constraint on `lower(title)` would incorrectly block legitimate cases (two different users or projects independently naming a section "Backlog," for instance). The correct constraint must be scoped specifically to the three known system-managed titles **and** the "no owner" condition that uniquely identifies them.

## 3. Industry Standard Validation

**Live data verification (not theoretical) — evidence gathered via direct read-only queries against the production database using the Supabase CLI connection established in the prior task:**
- Confirmed 47 rows via `SELECT count(*) FROM cyclez WHERE lower(title) = 'packerz'`.
- Confirmed task distribution via a `LEFT JOIN` against `taskz.cycle_id` grouped by cycle: 2 cycles hold real tasks (44 and 12), 45 hold zero.
- Confirmed the sibling functions (`Batchez`/`Layerz`) are *not* duplicated, ruling out "this function is just fundamentally broken" in favor of "this function is exposed to a race whose trigger frequency happens to matter a great deal," directly corroborating the frequency-based root-cause theory rather than assuming it.
- Confirmed the `cyclez` schema's nullable ownership columns (`assigned_to_id`, `assigned_team_id`, `project_id`) before proposing any constraint, avoiding the mistake of a too-broad global unique index that would break legitimate per-user/per-project section reuse.

**Security & Performance:** No XSS surface — this is a data-integrity/race-condition fix in the same family as `fix/taskz-packerz-duplication-race`, touching no rendering code. No new DOM sinks anticipated.

**Vanilla JS & Data Flow:** The exact same proven fix shape from the prior task applies directly: (a) a database-level partial unique index as the load-bearing cross-tab/cross-session guarantee, (b) the existing in-flight lock stays as a same-tab efficiency optimization, (c) explicit `{data, error}` destructuring with an `error.code === '23505'` check in `teGetOrCreateSectionId`'s insert path (this codebase's Supabase client resolves rather than rejects on constraint violations — the same non-obvious finding the implementation-planner surfaced last time, directly applicable here since it's the same client/pattern).

**Database Integrity:** Unlike the `taskz` fix (where the "loser" of each duplicate pair could simply be archived, since each row represented a single order's fulfillment work), **this cleanup requires a genuine merge, not an archive**, because two of the 47 duplicate rows hold real, meaningful task data (44 and 12 tasks respectively) that both need to end up grouped under one canonical section — archiving either row and leaving its tasks pointing at an archived/dead cycle would visually orphan those tasks instead of fixing the split. The correct sequence: reassign every `taskz.cycle_id` currently pointing at any losing duplicate onto the single canonical winner, *then* remove the now-empty duplicate `cyclez` rows. (Note: `taskz.cycle_id`'s foreign key is `ON DELETE SET NULL`, not `CASCADE` — confirmed at `00000000000000_schema.sql:3109` — so even an unordered cleanup wouldn't destroy task rows, but it would silently un-group tasks from Packerz entirely if cleanup ran before reassignment. Sequencing still matters for correctness, just not for data-loss risk the way the `taskz` fix's archive-vs-delete distinction did.)

## 4. Design Decisions & Trade-offs

**Decision: mirror the `fix/taskz-packerz-duplication-race` fix shape exactly, adapted for `cyclez`'s scoping requirements.**

1. **Database partial unique index (load-bearing fix):** scoped specifically to the three known auto-created system sections and the "no owner" condition that uniquely identifies them — e.g. `CREATE UNIQUE INDEX ON cyclez (lower(title)) WHERE lower(title) IN ('batchez','layerz','packerz') AND assigned_to_id IS NULL AND assigned_team_id IS NULL AND project_id IS NULL AND is_archived IS NOT TRUE`. This leaves arbitrary user/project/personal section titles completely unaffected — only the three global system sections are constrained to be singletons.
2. **Client-side in-flight lock:** already exists (`teInFlightSections`) — kept as-is for same-tab efficiency; no redesign needed, since the database constraint is what actually closes the cross-tab/cross-session gap this lock cannot cover.
3. **Constraint-violation handling in `teGetOrCreateSectionId`:** add the same `{data, error}` + `error.code === '23505'` handling proven necessary in the `taskz` fix — on a benign collision, re-query for the now-existing row (by title) and return its id, rather than treating the violation as a hard failure.
4. **One-time data cleanup (a genuine merge, decided here as in-scope for the same task, consistent with the precedent set by the prior fix):**
   - Reassign all `taskz.cycle_id` values currently pointing at any of the 46 duplicate "Packerz" rows onto the single canonical winner (`296d4a20-fcc0-48f7-85dc-62cec6dae98a` — the actively-used section with recent task activity through 2026-07-19, not the older 2026-06-02 bulk-seed cycle).
   - Delete (not archive — these are section/grouping metadata rows, not task records with their own audit trail) the now-empty duplicate `cyclez` rows once their tasks have been reassigned.
   - This will surface the 2 currently-hidden active tasks (orders #1041/#1042) into the same unified Packerz section as the current orders, which is the actual fix to what the user is seeing on screen.

**Trade-off accepted:** unlike the `taskz` fix's straightforward "archive the loser, no data merge needed," this cleanup requires an explicit reassignment step before deletion, and a considered choice of *which* duplicate becomes canonical (recency/active-use, not row age or task count, since the 44-task cycle is a one-time historical bulk-seed artifact, not an indication it's the "real" section). This is a deliberate, one-time judgment call informed by live data, not a mechanical rule — flagged here for implementation planning to apply rather than re-derive.

**Explicitly out of scope:** the "Production and Manufacturing" 2-row duplicate — zero code references found, appears to be a manually-created duplicate via the "+ Add section" UI, an unrelated bug class (if it's even a bug at all rather than intentional). Not touched by this fix.
