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
