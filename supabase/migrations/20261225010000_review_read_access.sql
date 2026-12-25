-- chore/backend-security-followups Batch 3 of 6: who may read and change a few business and logging
-- tables, and which account a telemetry row records as its sender.
-- Plan:     docs/plans/chore-backend-security-followups-pass3.md
-- Rollback: docs/plans/chore-backend-security-followups_ROLLBACK.sql (section Batch 3 of 6)
-- Date:     2026-12-24
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261225010000_review_read_access.sql
-- Audit:    scripts/db-rights-audit.sql (sections 10 and 11 list broad rules and logged-out reads)
--
-- Scope: row-security rules on four tables, one trigger helper routine and one trigger. No table,
-- column, table right, row-security setting, view, other rule or data change. One transaction.
--   1. Record the current rule count, rule fingerprints, row-security settings, table rights and
--      routine rights in transaction-local settings.
--   2. The inbound-order log: rows readable by admin accounts only (the Hub is its only reader).
--   3. The two Hub tables (suggestion board and shared Hub settings): every command limited to
--      admin accounts.
--   4. Telemetry rows: a caller-rights trigger helper stores the real caller's account (or none)
--      for rows sent by the logged-out and logged-in roles. It never refuses a row and leaves rows
--      written by the service and owner roles as they are. No role may call the helper directly.
--   5. A public directory table carried two identical read rules: one is dropped (same effect).
--   6. Self-check: the whole transaction is cancelled if
--      (a) an old broad rule, or any permissive literal-true rule for the logged-in role or every
--          role, remains on the fixed tables, or the directory table lost its read rule;
--      (b) a new rule is missing, has another shape, or a fixed table carries any other rule, or
--          the logged-in role lost a table right the new rules rely on;
--      (c) a row-security setting changed;
--      (d) any rule outside the planned changes changed;
--      (e) the admin check is no longer callable by the logged-in role, became callable by the
--          logged-out role, or any other routine's rights changed;
--      (f) the trigger is missing, disabled or of another kind, or its helper has owner rights,
--          no fixed search path, or is callable by any role other than the owner;
--      (g) a table right moved;
--      (h) the rule count did not change by exactly the planned net amount (one fewer).

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 6).
DO $b3_before$
DECLARE
  v_policy_count bigint;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
BEGIN
  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';

  -- Every rule except the ones this migration replaces or drops.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename NOT IN ('shopify_webhook_logs', 'tipz', 'app_settings')
    AND NOT (p.tablename = 'skate_spots' AND p.policyname = 'Skate spots are viewable by everyone.');

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  PERFORM pg_catalog.set_config('neogleamz_b3.policy_count', v_policy_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.outside_count', v_outside_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.outside_md5', v_outside_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.routine_acl_md5', v_routine_acl_md5, true);
END
$b3_before$;

-- 2. The inbound-order log: read by admin accounts only.
DROP POLICY IF EXISTS "Allow authenticated users to read shopify webhook logs" ON public.shopify_webhook_logs;
CREATE POLICY shopify_webhook_logs_admin_select ON public.shopify_webhook_logs FOR SELECT TO authenticated USING ((SELECT public.is_admin()));

-- 3. The two Hub tables: every command by admin accounts only.
DROP POLICY IF EXISTS authenticated_full_access ON public.tipz;
CREATE POLICY tipz_admin_all ON public.tipz FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.app_settings;
CREATE POLICY app_settings_admin_all ON public.app_settings FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- 4. Telemetry rows record the real caller (or none) for the two API roles; nothing is refused.
CREATE FUNCTION public.set_telemetry_snapshot_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $b3_fn$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.user_id := (SELECT auth.uid());
  END IF;
  RETURN NEW;
END
$b3_fn$;

REVOKE EXECUTE ON FUNCTION public.set_telemetry_snapshot_user() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS telemetry_snapshots_set_user ON public.telemetry_snapshots;
CREATE TRIGGER telemetry_snapshots_set_user BEFORE INSERT ON public.telemetry_snapshots FOR EACH ROW EXECUTE FUNCTION public.set_telemetry_snapshot_user();

-- 5. The public directory table: drop one of its two identical read rules (same effect).
DROP POLICY IF EXISTS "Skate spots are viewable by everyone." ON public.skate_spots;

-- 6. Self-check: any failure raises and cancels the whole transaction.
DO $b3_check$
DECLARE
  v_n bigint;
  v_policy_count bigint;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
  v_admin_fn regprocedure := pg_catalog.to_regprocedure('public.is_admin()');
  v_helper regprocedure := pg_catalog.to_regprocedure('public.set_telemetry_snapshot_user()');
  v_telemetry regclass := pg_catalog.to_regclass('public.telemetry_snapshots');
BEGIN
  -- self-check (a): no old broad rule and no permissive literal-true rule for the logged-in role or
  -- every role on the fixed tables; the directory table keeps exactly one public read rule.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND ((p.tablename = 'shopify_webhook_logs' AND p.policyname = 'Allow authenticated users to read shopify webhook logs')
      OR (p.tablename IN ('tipz', 'app_settings') AND p.policyname = 'authenticated_full_access')
      OR (p.tablename = 'skate_spots' AND p.policyname = 'Skate spots are viewable by everyone.'));
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'review_read_access self-check (a): % replaced rules still present', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN ('shopify_webhook_logs', 'tipz', 'app_settings')
    AND p.permissive = 'PERMISSIVE'
    AND p.roles && ARRAY['authenticated', 'public']::name[]
    AND (p.qual = 'true' OR p.with_check = 'true');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'review_read_access self-check (a): % literal-true rules remain on the fixed tables', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename = 'skate_spots'
    AND p.cmd = 'SELECT'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['public']::name[]
    AND p.qual = 'true';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'review_read_access self-check (a): directory table has % public read rules, expected 1', v_n;
  END IF;

  -- self-check (b): each fixed table carries exactly its one new admin-only rule.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['authenticated']::name[]
    AND p.qual LIKE '%is_admin()%'
    AND ((p.tablename = 'shopify_webhook_logs' AND p.policyname = 'shopify_webhook_logs_admin_select' AND p.cmd = 'SELECT' AND p.with_check IS NULL)
      OR (p.tablename = 'tipz' AND p.policyname = 'tipz_admin_all' AND p.cmd = 'ALL' AND p.with_check LIKE '%is_admin()%')
      OR (p.tablename = 'app_settings' AND p.policyname = 'app_settings_admin_all' AND p.cmd = 'ALL' AND p.with_check LIKE '%is_admin()%'));
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'review_read_access self-check (b): % of 3 new rules found with the planned shape', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN ('shopify_webhook_logs', 'tipz', 'app_settings');
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'review_read_access self-check (b): the fixed tables carry % rules, expected 3', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS k(priv)
  WHERE n.nspname = 'public'
    AND (c.relname = 'shopify_webhook_logs' AND k.priv = 'SELECT'
      OR c.relname IN ('tipz', 'app_settings'))
    AND NOT pg_catalog.has_table_privilege('authenticated', c.oid, k.priv);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'review_read_access self-check (b): % table rights the admin rules rely on are missing', v_n;
  END IF;

  -- self-check (c): row-security settings unchanged and on for every table this migration touches.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');
  IF v_rls_md5 <> current_setting('neogleamz_b3.rls_md5') THEN
    RAISE EXCEPTION 'review_read_access self-check (c): row-security settings changed';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('shopify_webhook_logs', 'tipz', 'app_settings', 'telemetry_snapshots', 'skate_spots')
    AND c.relrowsecurity;
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'review_read_access self-check (c): row security is on for % of 5 touched tables', v_n;
  END IF;

  -- self-check (d): every rule outside the planned changes is unchanged.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename NOT IN ('shopify_webhook_logs', 'tipz', 'app_settings')
    AND NOT (p.tablename = 'skate_spots' AND p.policyname = 'Skate spots are viewable by everyone.');
  IF v_outside_count <> current_setting('neogleamz_b3.outside_count')::bigint
     OR v_outside_md5 <> current_setting('neogleamz_b3.outside_md5') THEN
    RAISE EXCEPTION 'review_read_access self-check (d): rules outside this batch changed';
  END IF;

  -- self-check (e): the admin check keeps its rights; no other routine's rights moved.
  IF v_admin_fn IS NULL
     OR NOT pg_catalog.has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_admin_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'review_read_access self-check (e): admin check rights changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.oid <> v_helper;
  IF v_routine_acl_md5 <> current_setting('neogleamz_b3.routine_acl_md5') THEN
    RAISE EXCEPTION 'review_read_access self-check (e): rights on other routines changed';
  END IF;

  -- self-check (f): the trigger exists, is enabled, fires BEFORE INSERT FOR EACH ROW only, and its
  -- helper has caller rights, an empty fixed search path and no execute right for any API role.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger t
  WHERE t.tgrelid = v_telemetry
    AND t.tgname = 'telemetry_snapshots_set_user'
    AND NOT t.tgisinternal
    AND t.tgenabled = 'O'
    AND t.tgfoid = v_helper
    AND (t.tgtype & 1) = 1
    AND (t.tgtype & 2) = 2
    AND (t.tgtype & 4) = 4
    AND (t.tgtype & 120) = 0;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'review_read_access self-check (f): trigger missing, disabled or of another kind';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_trigger t
  WHERE t.tgrelid = v_telemetry AND NOT t.tgisinternal;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'review_read_access self-check (f): telemetry table has % triggers, expected 1', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_proc p
  WHERE p.oid = v_helper
    AND NOT p.prosecdef
    AND p.proconfig = ARRAY['search_path=""'];
  IF v_helper IS NULL OR v_n <> 1
     OR pg_catalog.has_function_privilege('public', v_helper, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_helper, 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', v_helper, 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', v_helper, 'EXECUTE') THEN
    RAISE EXCEPTION 'review_read_access self-check (f): helper rights or settings differ from the plan';
  END IF;

  -- self-check (g): no table right moved.
  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  IF v_rights_md5 <> current_setting('neogleamz_b3.rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_b3.rights_counts') THEN
    RAISE EXCEPTION 'review_read_access self-check (g): table rights changed';
  END IF;

  -- self-check (h): the rule count changed by exactly the planned net amount (one fewer).
  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_policy_count <> current_setting('neogleamz_b3.policy_count')::bigint - 1 THEN
    RAISE EXCEPTION 'review_read_access self-check (h): rule count is %, expected one fewer than before', v_policy_count;
  END IF;
END
$b3_check$;

COMMIT;
