-- Rollback for chore/backend-security-hardening Batch 1 of 5 (logging-table limits, summary views, anonymous-facing policies).
-- Plan:      docs/plans/chore-backend-security-hardening-pass1.md
-- Migration: supabase/migrations/20261224120000_harden_remaining_anon_policies.sql
-- Restores the size limits, view settings and view grants, and the policy set that were live on
-- 2026-12-24 (captured read-only before apply). Apply only on the owner's say-so:
--   npx supabase db query --linked -f docs/plans/chore-backend-security-hardening_ROLLBACK.sql
-- Runs as one transaction. No data change.

BEGIN;
-- constraints
ALTER TABLE public.telemetry_errors DROP CONSTRAINT IF EXISTS ck_telemetry_errors_size;
ALTER TABLE public.remote_debug_logs DROP CONSTRAINT IF EXISTS ck_remote_debug_logs_size;
ALTER TABLE public.discovered_devices_telemetry DROP CONSTRAINT IF EXISTS ck_discovered_devices_telemetry_size;
ALTER TABLE public.crash_telemetry DROP CONSTRAINT IF EXISTS ck_crash_telemetry_size;
ALTER TABLE public.telemetry_snapshots DROP CONSTRAINT IF EXISTS ck_telemetry_snapshots_size;
-- views: back to owner-rights behaviour and the original full grants
ALTER VIEW public.view_crash_aggregates RESET (security_invoker);
ALTER VIEW public.view_telemetry_errors_aggregates RESET (security_invoker);
GRANT ALL ON public.view_crash_aggregates TO anon, authenticated;
GRANT ALL ON public.view_telemetry_errors_aggregates TO anon, authenticated;
-- feature_flags admin policy back to role public (same expression)
DROP POLICY IF EXISTS "feature_flags_admin_manage" ON public.feature_flags;
DROP POLICY IF EXISTS "Admins can manage feature flags" ON public.feature_flags;
CREATE POLICY "Admins can manage feature flags" ON public.feature_flags FOR ALL TO public
  USING ((( SELECT user_profiles.role FROM user_profiles WHERE (user_profiles.user_id = auth.uid())) = 'admin'::user_role));
-- discovered_devices_telemetry
DROP POLICY IF EXISTS "discovered_devices_telemetry_insert_clients" ON public.discovered_devices_telemetry;
DROP POLICY IF EXISTS "Allow public inserts to telemetry" ON public.discovered_devices_telemetry;
CREATE POLICY "Allow public inserts to telemetry" ON public.discovered_devices_telemetry FOR INSERT TO public WITH CHECK (true);
-- remote_debug_logs
DROP POLICY IF EXISTS "remote_debug_logs_insert_clients" ON public.remote_debug_logs;
DROP POLICY IF EXISTS "Anyone can insert logs" ON public.remote_debug_logs;
CREATE POLICY "Anyone can insert logs" ON public.remote_debug_logs FOR INSERT TO public WITH CHECK (true);
-- telemetry_errors
DROP POLICY IF EXISTS "telemetry_errors_insert_clients" ON public.telemetry_errors;
DROP POLICY IF EXISTS "Enable anon insert for telemetry_errors" ON public.telemetry_errors;
DROP POLICY IF EXISTS "allow_all_insert_telemetry_errors" ON public.telemetry_errors;
CREATE POLICY "Enable anon insert for telemetry_errors" ON public.telemetry_errors FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "allow_all_insert_telemetry_errors" ON public.telemetry_errors FOR INSERT TO public WITH CHECK (true);
-- crash_telemetry
DROP POLICY IF EXISTS "Allow anonymous telemetry inserts" ON public.crash_telemetry;
CREATE POLICY "Allow anonymous telemetry inserts" ON public.crash_telemetry FOR INSERT TO anon WITH CHECK (true);
-- telemetry_snapshots
DROP POLICY IF EXISTS "Enable anon insert for telemetry_snapshots" ON public.telemetry_snapshots;
DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.telemetry_snapshots;
CREATE POLICY "Enable anon insert for telemetry_snapshots" ON public.telemetry_snapshots FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Enable insert for authenticated users" ON public.telemetry_snapshots FOR INSERT TO authenticated WITH CHECK (true);
COMMIT;
