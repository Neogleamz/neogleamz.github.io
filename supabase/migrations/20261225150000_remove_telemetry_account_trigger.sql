-- Remove the telemetry account trigger added in 20261225010000_review_read_access.sql.
-- Owner's choice 2026-12-25: the telemetry table belongs to the SK8Lytz phone app, a separate
-- project, so this website must not change its objects. Nothing else changes (rules, rights,
-- other routines, data).
-- Task: chore/backend-security-followups (2026-12-25 ledger triage).
-- Rollback: "Telemetry account trigger removal" section of
--   docs/plans/chore-backend-security-followups_ROLLBACK.sql (owner only).
-- Apply: npx supabase db query --linked -f supabase/migrations/20261225150000_remove_telemetry_account_trigger.sql

BEGIN;

DO $remove_before$
BEGIN
  PERFORM pg_catalog.set_config('remove_trigger.policy_count',
    (SELECT count(*)::text FROM pg_catalog.pg_policies WHERE schemaname = 'public'), true);
END
$remove_before$;

DROP TRIGGER IF EXISTS telemetry_snapshots_set_user ON public.telemetry_snapshots;
DROP FUNCTION IF EXISTS public.set_telemetry_snapshot_user();

DO $remove_check$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
             WHERE tgrelid = 'public.telemetry_snapshots'::regclass AND tgname = 'telemetry_snapshots_set_user') THEN
    RAISE EXCEPTION 'self-check: trigger still present';
  END IF;
  IF pg_catalog.to_regprocedure('public.set_telemetry_snapshot_user()') IS NOT NULL THEN
    RAISE EXCEPTION 'self-check: helper routine still present';
  END IF;
  IF (SELECT count(*)::text FROM pg_catalog.pg_policies WHERE schemaname = 'public')
     <> pg_catalog.current_setting('remove_trigger.policy_count') THEN
    RAISE EXCEPTION 'self-check: rule count changed';
  END IF;
END
$remove_check$;

COMMIT;
