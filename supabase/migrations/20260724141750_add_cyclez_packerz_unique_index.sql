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
-- do not trust the hardcoded canonical id below without this check passing. NOTE: cyclez
-- has no created_at column -- confirmed against 00000000000000_schema.sql:1162-1173 -- so
-- ordering is by task_count only):
--   SELECT id, is_archived,
--          (SELECT count(*) FROM public.taskz t WHERE t.cycle_id = c.id) AS task_count
--   FROM public.cyclez c
--   WHERE lower(c.title) = 'packerz'
--   ORDER BY task_count DESC;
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
