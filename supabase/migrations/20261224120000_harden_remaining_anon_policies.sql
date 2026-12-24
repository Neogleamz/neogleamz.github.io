-- Migration: Harden the remaining anonymous-facing policies, telemetry views and logging-table sizes
-- Date: 2026-12-24
-- Task: chore/backend-security-hardening, Batch 1 of 5 (plan: docs/plans/chore-backend-security-hardening-pass1.md,
--       Database Changes, decisions V and 1-6). Rollback: docs/plans/chore-backend-security-hardening_ROLLBACK.sql
--
-- CONTEXT: follows 20260617120000_harden_anon_rls.sql, which left feature_flags, daemon_status,
-- discovered_devices_telemetry, remote_debug_logs and telemetry_errors for a later decision. The live
-- database also showed the same pattern on crash_telemetry and telemetry_snapshots, and two summary views
-- that run with their owner's rights. The writers/readers of these objects are external clients (the
-- background daemon and the SK8Lytz mobile app), so anonymous insert is KEPT on every logging table and
-- only bounded by size/range limits; nothing a current client does is restricted to logged-in only,
-- except the two views and the feature_flags admin policy (only an admin session can use either).
--
-- BEFORE-IMAGE (read-only snapshot of the live database, 2026-12-24):
--   view_crash_aggregates, view_telemetry_errors_aggregates
--     plain views owned by postgres, reloptions NULL (no security_invoker);
--     anon and authenticated each hold SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER.
--   daemon_status (NOT TOUCHED)
--     "Allow anon to insert daemon status"          INSERT  {anon}    WITH CHECK (id = fixed zero uuid)
--     "Allow anon to update daemon status"          UPDATE  {anon}    USING/WITH CHECK (id = fixed zero uuid)
--     "Allow public read access to daemon_status"   SELECT  {public}  USING (true)
--   feature_flags
--     "Admins can manage feature flags"             ALL     {public}  USING ((SELECT role FROM user_profiles
--                                                                     WHERE user_id = auth.uid()) = 'admin')
--     "Anyone can view feature flags"               SELECT  {public}  USING (true)            (NOT TOUCHED)
--   discovered_devices_telemetry
--     "Allow public inserts to telemetry"           INSERT  {public}  WITH CHECK (true)
--     "Only admins can select telemetry"            SELECT  {authenticated} admin/moderator   (NOT TOUCHED)
--   remote_debug_logs
--     "Anyone can insert logs"                      INSERT  {public}  WITH CHECK (true)
--   telemetry_errors
--     "Admins can view and manage telemetry errors" ALL     {authenticated} admin             (NOT TOUCHED)
--     "Enable anon insert for telemetry_errors"     INSERT  {anon}    WITH CHECK (true)
--     "allow_all_insert_telemetry_errors"           INSERT  {public}  WITH CHECK (true)
--   crash_telemetry
--     "Admins can view and manage crash reports"    ALL     {authenticated} admin             (NOT TOUCHED)
--     "Allow anonymous telemetry inserts"           INSERT  {anon}    WITH CHECK (true)
--     "Enable anon insert for crash_telemetry"      INSERT  {anon}    WITH CHECK (user_id IS NULL)       (NOT TOUCHED)
--     "Users can insert their own crash reports"    INSERT  {authenticated} WITH CHECK (auth.uid() = user_id
--                                                                     OR user_id IS NULL)               (NOT TOUCHED)
--     existing CHECKs: crash_telemetry_severity_check, crash_telemetry_status_check (NOT TOUCHED)
--   telemetry_snapshots
--     "Enable anon insert for telemetry_snapshots"  INSERT  {anon}    WITH CHECK (true)
--     "Enable insert for authenticated users"       INSERT  {authenticated} WITH CHECK (true)
--     "Enable insert for authenticated users and anon" INSERT {anon,authenticated} WITH CHECK (true) (NOT TOUCHED)
--   No size/range CHECK constraints on any of the five logging tables. Rows over the new limits: 0.
--
-- SAFETY: one transaction. Permissive policies are OR'd, so every looser duplicate for a table/command is
-- dropped in the same transaction. Constraints are added NOT VALID and then validated; if any existing row
-- exceeds a limit, VALIDATE fails and the whole transaction rolls back. No columns are added (no schema
-- cache reload needed). No data is inserted, updated or deleted.

BEGIN;

-- ============================================================
-- Decision V: telemetry summary views run with the caller's rights; anon loses all access,
-- authenticated keeps SELECT only (the underlying admin-only row rules now apply to the caller).
-- ============================================================
ALTER VIEW public.view_crash_aggregates SET (security_invoker = true);
ALTER VIEW public.view_telemetry_errors_aggregates SET (security_invoker = true);
REVOKE ALL ON public.view_crash_aggregates FROM anon;
REVOKE ALL ON public.view_telemetry_errors_aggregates FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.view_crash_aggregates FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.view_telemetry_errors_aggregates FROM authenticated;

-- ============================================================
-- Decision 2: feature_flags admin policy limited to logged-in users (same admin expression).
-- The anonymous read policy "Anyone can view feature flags" is left unchanged.
-- ============================================================
DROP POLICY IF EXISTS "Admins can manage feature flags" ON public.feature_flags;
DROP POLICY IF EXISTS "feature_flags_admin_manage" ON public.feature_flags;
CREATE POLICY "feature_flags_admin_manage" ON public.feature_flags FOR ALL TO authenticated
  USING ((( SELECT user_profiles.role FROM user_profiles WHERE (user_profiles.user_id = auth.uid())) = 'admin'::user_role));

-- ============================================================
-- Decision 3: discovered_devices_telemetry, remote_debug_logs keep anonymous insert (one policy each,
-- explicit roles instead of public); limits live in the constraints below.
-- ============================================================
DROP POLICY IF EXISTS "Allow public inserts to telemetry" ON public.discovered_devices_telemetry;
DROP POLICY IF EXISTS "discovered_devices_telemetry_insert_clients" ON public.discovered_devices_telemetry;
CREATE POLICY "discovered_devices_telemetry_insert_clients" ON public.discovered_devices_telemetry FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Anyone can insert logs" ON public.remote_debug_logs;
DROP POLICY IF EXISTS "remote_debug_logs_insert_clients" ON public.remote_debug_logs;
CREATE POLICY "remote_debug_logs_insert_clients" ON public.remote_debug_logs FOR INSERT TO anon, authenticated WITH CHECK (true);

-- ============================================================
-- Decision 4: telemetry_errors duplicate insert policies (anon + public) consolidated into one.
-- ============================================================
DROP POLICY IF EXISTS "Enable anon insert for telemetry_errors" ON public.telemetry_errors;
DROP POLICY IF EXISTS "allow_all_insert_telemetry_errors" ON public.telemetry_errors;
DROP POLICY IF EXISTS "telemetry_errors_insert_clients" ON public.telemetry_errors;
CREATE POLICY "telemetry_errors_insert_clients" ON public.telemetry_errors FOR INSERT TO anon, authenticated WITH CHECK (true);

-- ============================================================
-- Decision 5: crash_telemetry drops only the unconditional anon insert; the anon "user_id IS NULL" policy
-- and the authenticated own-or-null policy remain.
-- ============================================================
DROP POLICY IF EXISTS "Allow anonymous telemetry inserts" ON public.crash_telemetry;

-- ============================================================
-- Decision 6: telemetry_snapshots drops the two redundant insert policies; the anon+authenticated one remains.
-- ============================================================
DROP POLICY IF EXISTS "Enable anon insert for telemetry_snapshots" ON public.telemetry_snapshots;
DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.telemetry_snapshots;

-- ============================================================
-- Size/range limits (null-safe; JSON measured as octet_length(col::text)). Added NOT VALID, validated below.
-- ============================================================
ALTER TABLE public.telemetry_errors DROP CONSTRAINT IF EXISTS ck_telemetry_errors_size;
ALTER TABLE public.telemetry_errors ADD CONSTRAINT ck_telemetry_errors_size CHECK (
  (error_message IS NULL OR char_length(error_message) <= 8000)
  AND (stack_trace IS NULL OR char_length(stack_trace) <= 32000)
  AND (session_id IS NULL OR char_length(session_id) <= 200)
  AND (event_type IS NULL OR char_length(event_type) <= 100)
  AND (raw_context IS NULL OR octet_length(raw_context::text) <= 65536)
) NOT VALID;

ALTER TABLE public.remote_debug_logs DROP CONSTRAINT IF EXISTS ck_remote_debug_logs_size;
ALTER TABLE public.remote_debug_logs ADD CONSTRAINT ck_remote_debug_logs_size CHECK (
  (message IS NULL OR char_length(message) <= 8000)
  AND (session_id IS NULL OR char_length(session_id) <= 200)
  AND (event_type IS NULL OR char_length(event_type) <= 100)
  AND (data IS NULL OR octet_length(data::text) <= 65536)
  AND (device_info IS NULL OR octet_length(device_info::text) <= 16384)
) NOT VALID;

ALTER TABLE public.discovered_devices_telemetry DROP CONSTRAINT IF EXISTS ck_discovered_devices_telemetry_size;
ALTER TABLE public.discovered_devices_telemetry ADD CONSTRAINT ck_discovered_devices_telemetry_size CHECK (
  (device_mac IS NULL OR char_length(device_mac) <= 64)
  AND (product_type IS NULL OR char_length(product_type) <= 100)
  AND (manufacturer_data IS NULL OR char_length(manufacturer_data) <= 1024)
  AND (rssi IS NULL OR rssi BETWEEN -128 AND 127)
) NOT VALID;

ALTER TABLE public.crash_telemetry DROP CONSTRAINT IF EXISTS ck_crash_telemetry_size;
ALTER TABLE public.crash_telemetry ADD CONSTRAINT ck_crash_telemetry_size CHECK (
  (error_signature IS NULL OR char_length(error_signature) <= 1000)
  AND (stack_trace IS NULL OR char_length(stack_trace) <= 32000)
  AND (app_version IS NULL OR char_length(app_version) <= 64)
  AND (severity IS NULL OR char_length(severity) <= 32)
  AND (breadcrumbs IS NULL OR octet_length(breadcrumbs::text) <= 131072)
  AND (environment_state IS NULL OR octet_length(environment_state::text) <= 65536)
) NOT VALID;

ALTER TABLE public.telemetry_snapshots DROP CONSTRAINT IF EXISTS ck_telemetry_snapshots_size;
ALTER TABLE public.telemetry_snapshots ADD CONSTRAINT ck_telemetry_snapshots_size CHECK (
  (session_id IS NULL OR char_length(session_id) <= 200)
  AND (device_id IS NULL OR char_length(device_id) <= 200)
  AND (event_type IS NULL OR char_length(event_type) <= 100)
  AND (metadata IS NULL OR octet_length(metadata::text) <= 65536)
) NOT VALID;

ALTER TABLE public.telemetry_errors VALIDATE CONSTRAINT ck_telemetry_errors_size;
ALTER TABLE public.remote_debug_logs VALIDATE CONSTRAINT ck_remote_debug_logs_size;
ALTER TABLE public.discovered_devices_telemetry VALIDATE CONSTRAINT ck_discovered_devices_telemetry_size;
ALTER TABLE public.crash_telemetry VALIDATE CONSTRAINT ck_crash_telemetry_size;
ALTER TABLE public.telemetry_snapshots VALIDATE CONSTRAINT ck_telemetry_snapshots_size;

COMMIT;
