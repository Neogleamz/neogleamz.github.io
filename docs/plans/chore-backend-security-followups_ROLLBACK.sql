-- Rollback notes for chore/backend-security-followups.
-- Plan: docs/plans/chore-backend-security-followups.md
-- Apply only on the owner's say-so. One section per batch, newest first.
--
-- ===================================================================
-- Telemetry account trigger removal (2026-12-25 ledger triage)
-- ===================================================================
-- Reverses supabase/migrations/20261225150000_remove_telemetry_account_trigger.sql
-- by recreating the trigger and helper exactly as Batch 3 created them.
--
-- Apply only on the owner's say-so. Copy this section alone (from its
-- BEGIN to its COMMIT) into a file under scratch/ and run:
--   npx supabase db query --linked -f scratch/<copied-section>.sql
-- It runs as one transaction and changes no data, rule or right.

BEGIN;

CREATE FUNCTION public.set_telemetry_snapshot_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $rb_fn$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.user_id := (SELECT auth.uid());
  END IF;
  RETURN NEW;
END
$rb_fn$;

REVOKE EXECUTE ON FUNCTION public.set_telemetry_snapshot_user() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER telemetry_snapshots_set_user BEFORE INSERT ON public.telemetry_snapshots FOR EACH ROW EXECUTE FUNCTION public.set_telemetry_snapshot_user();

COMMIT;

-- ===================================================================
-- Batch 3 of 6: read access and telemetry sender
-- ===================================================================
-- Reverses supabase/migrations/20261225010000_review_read_access.sql.
-- Plan: docs/plans/chore-backend-security-followups-pass3.md
--
-- Apply only on the owner's say-so. Copy this section alone (from its
-- BEGIN to its COMMIT) into a file under scratch/ and run:
--   npx supabase db query --linked -f scratch/<copied-section>.sql
-- It runs as one transaction and changes no data, table right, row
-- security setting, view, other rule or other function.
--
-- Trigger: an admin Hub session shows empty lists on a screen that
-- showed rows before this batch, the live listener stops updating the
-- Hub, a mobile-app screen reports a refused read, or telemetry rows
-- stop arriving after this batch.
--
-- No known inexactness: the original rules are recreated with their
-- exact text (names, roles, commands and conditions copied from the
-- before-image), and the new trigger and its helper are removed.
--
-- After running: scripts/db-rights-audit.sql (read-only); the section 0
-- count and fingerprint must equal the values saved before this batch.

BEGIN;

-- 1. The telemetry trigger first, then its helper routine.
DROP TRIGGER IF EXISTS telemetry_snapshots_set_user ON public.telemetry_snapshots;
DROP FUNCTION IF EXISTS public.set_telemetry_snapshot_user();

-- 2. The admin-only rules added by this batch.
DROP POLICY IF EXISTS shopify_webhook_logs_admin_select ON public.shopify_webhook_logs;
DROP POLICY IF EXISTS tipz_admin_all ON public.tipz;
DROP POLICY IF EXISTS app_settings_admin_all ON public.app_settings;

-- 3. The original rules, exactly as they were, and the dropped duplicate.
CREATE POLICY "Allow authenticated users to read shopify webhook logs" ON public.shopify_webhook_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY authenticated_full_access ON public.tipz FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.app_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Skate spots are viewable by everyone." ON public.skate_spots FOR SELECT TO public USING (true);

COMMIT;

-- ===================================================================
-- Batch 2 of 6: table rights and new-table defaults
-- ===================================================================
-- Reverses supabase/migrations/20261224230000_tighten_default_rights.sql.
-- Plan: docs/plans/chore-backend-security-followups-pass2.md
--
-- Apply only on the owner's say-so. Copy this section alone (from its
-- BEGIN to its COMMIT) into a file under scratch/ and run:
--   npx supabase db query --linked -f scratch/<copied-section>.sql
-- It runs as one transaction and changes no data, policy, row security
-- setting, function, sequence or view.
--
-- Trigger: a logged-out or logged-in client (mobile app, daemon or Hub)
-- reports a permission error on a table it used before this batch.
--
-- Known inexactness: the loop re-grants the same rights on every table
-- owned by the migration role. One table that held only read rights for
-- the logged-out and logged-in roles before this batch receives the
-- write rights and the four never-used rights as well; row security
-- still denies those writes, because no rule on that table allows them.
-- Tables created after this batch receive them too. Views are left out
-- on purpose (the loop covers real tables only), so the view rights
-- narrowed in the first hardening round stay as they are.
--
-- After running: scripts/db-rights-audit.sql (read-only) lists the
-- rights per role; the completeness check there must still return 0.

BEGIN;

-- 1. Existing tables owned by the migration role: the four never-used
--    rights for both API roles, and the write rights for the logged-out role.
DO $rollback_b2$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relowner = (SELECT ro.oid FROM pg_catalog.pg_roles ro WHERE ro.rolname = current_user)
    ORDER BY c.relname
  LOOP
    EXECUTE format('GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE %I.%I TO anon, authenticated', 'public', r.relname);
    EXECUTE format('GRANT INSERT, UPDATE, DELETE ON TABLE %I.%I TO anon', 'public', r.relname);
  END LOOP;
END
$rollback_b2$;

-- 2. Defaults for tables the migration role creates later in the app schema.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT INSERT, UPDATE, DELETE ON TABLES TO anon;

COMMIT;

-- ===================================================================
-- Batch 1 of 6: edge-function request handling and error replies
-- ===================================================================
-- No database change, so there is no SQL to run for this batch.
--
-- Trigger: real Shopify deliveries stop landing as "processed" in the
-- Webhook Events Log, or Force Sync / Replay fail for valid input,
-- after the Batch 1 deploy.
--
-- Rollback: redeploy the previous main version of each function.
--   Pre-merge main sha: e3a742bc130ce44c64fa9f9b807068e7fadfe912
--   Deployed before this batch: shopify-webhook v56, shopify-force-sync v16
--
--   git checkout e3a742bc130ce44c64fa9f9b807068e7fadfe912 -- supabase/functions/shopify-webhook/index.ts supabase/functions/shopify-force-sync/index.ts
--   npx supabase functions deploy shopify-webhook --no-verify-jwt --project-ref qefmeivpjyaukbwadgaz
--   npx supabase functions deploy shopify-force-sync --project-ref qefmeivpjyaukbwadgaz
--
-- Then confirm with the function listing that shopify-webhook has
-- verify_jwt off and shopify-force-sync has it on, and commit the
-- restored sources on a fix/* branch.
