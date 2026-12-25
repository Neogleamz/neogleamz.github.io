-- fix/security-must-fix Batch 1 of 2: limit the Hub business tables to admin accounts.
-- Plan:     docs/plans/fix-security-must-fix-pass1.md
-- Rollback: docs/plans/fix-security-must-fix_ROLLBACK.sql
-- Date:     2026-12-24
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql
-- Audit:    scripts/db-rights-audit.sql (section 0 count and fingerprint unchanged)
--
-- Scope: row-security rules on the Hub's stock, costing, recipe, production, packing, label, sales,
-- import and task tables. Each rule that let any signed-in account use one of these tables is
-- replaced by a rule with the same command that only admin accounts pass. No table, column, table
-- right, row-security setting, view, routine, trigger, other rule or data change. One transaction.
--   1. Record the current rule count, the fingerprint of every rule outside the fixed tables, the
--      row-security settings, table rights and routine rights in transaction-local settings.
--   2. Tables with one rule for every command: one admin-only rule for every command each.
--   3. Tables with one rule per command: one admin-only rule per command, with the same commands
--      as before (no command is added or removed).
--   4. Self-check: the whole transaction is cancelled if
--      (a) an old rule, or any permissive literal-true rule for the logged-in role or every role,
--          remains on the fixed tables;
--      (b) a new rule is missing or has another command, role, kind or condition, a fixed table
--          carries any other number of rules, or the logged-in role lost a table right the new
--          rules rely on;
--      (c) a row-security setting changed, or row security is off on a fixed table;
--      (d) any rule outside the fixed tables changed;
--      (e) the admin check is no longer callable by the logged-in role, became callable by the
--          logged-out role or every role, or any routine's rights changed;
--      (g) a table right moved;
--      (h) the total rule count changed (the planned net change is zero).

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 4).
DO $s2_before$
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

  -- Every rule except the ones on the fixed tables.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename NOT IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    );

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

  PERFORM pg_catalog.set_config('neogleamz_s2.policy_count', v_policy_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.outside_count', v_outside_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.outside_md5', v_outside_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_s2.routine_acl_md5', v_routine_acl_md5, true);
END
$s2_before$;

-- 2. Tables with one rule for every command: admin accounts only, every command.
DROP POLICY IF EXISTS authenticated_full_access ON public.cyclez;
CREATE POLICY cyclez_admin_all ON public.cyclez AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.full_landed_costs;
CREATE POLICY full_landed_costs_admin_all ON public.full_landed_costs AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS "Allow authenticated read and insert" ON public.inventory_adjustments_log;
CREATE POLICY inventory_adjustments_log_admin_all ON public.inventory_adjustments_log AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.inventory_consumption;
CREATE POLICY inventory_consumption_admin_all ON public.inventory_consumption AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS labelz_authenticated_only ON public.label_designs;
CREATE POLICY label_designs_admin_all ON public.label_designs AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.pack_ship_sops;
CREATE POLICY pack_ship_sops_admin_all ON public.pack_ship_sops AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.print_queue;
CREATE POLICY print_queue_admin_all ON public.print_queue AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.product_recipes;
CREATE POLICY product_recipes_admin_all ON public.product_recipes AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.production_sops;
CREATE POLICY production_sops_admin_all ON public.production_sops AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.projectz;
CREATE POLICY projectz_admin_all ON public.projectz AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.raw_orders;
CREATE POLICY raw_orders_admin_all ON public.raw_orders AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.raw_parcel_items;
CREATE POLICY raw_parcel_items_admin_all ON public.raw_parcel_items AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.raw_parcel_summary;
CREATE POLICY raw_parcel_summary_admin_all ON public.raw_parcel_summary AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.sales_ledger;
CREATE POLICY sales_ledger_admin_all ON public.sales_ledger AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.storefront_aliases;
CREATE POLICY storefront_aliases_admin_all ON public.storefront_aliases AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.tagz;
CREATE POLICY tagz_admin_all ON public.tagz AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.task_activity;
CREATE POLICY task_activity_admin_all ON public.task_activity AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.task_comments;
CREATE POLICY task_comments_admin_all ON public.task_comments AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.taskz;
CREATE POLICY taskz_admin_all ON public.taskz AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.teams;
CREATE POLICY teams_admin_all ON public.teams AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
DROP POLICY IF EXISTS authenticated_full_access ON public.work_orders;
CREATE POLICY work_orders_admin_all ON public.work_orders AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- 3. Tables with one rule per command: admin accounts only, the same commands as before.
DROP POLICY IF EXISTS "Enable read access for all users" ON public.inventory_snapshots;
DROP POLICY IF EXISTS "Enable insert for all users" ON public.inventory_snapshots;
DROP POLICY IF EXISTS "Enable delete for all users" ON public.inventory_snapshots;
CREATE POLICY inventory_snapshots_admin_select ON public.inventory_snapshots AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.is_admin()));
CREATE POLICY inventory_snapshots_admin_insert ON public.inventory_snapshots AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_admin()));
CREATE POLICY inventory_snapshots_admin_delete ON public.inventory_snapshots AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.is_admin()));

DROP POLICY IF EXISTS "Enable read access for all users" ON public.label_templates;
DROP POLICY IF EXISTS "Enable insert for all users" ON public.label_templates;
DROP POLICY IF EXISTS "Enable update for all users" ON public.label_templates;
DROP POLICY IF EXISTS "Enable delete for all users" ON public.label_templates;
CREATE POLICY label_templates_admin_select ON public.label_templates AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.is_admin()));
CREATE POLICY label_templates_admin_insert ON public.label_templates AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_admin()));
CREATE POLICY label_templates_admin_update ON public.label_templates AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
CREATE POLICY label_templates_admin_delete ON public.label_templates AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.is_admin()));

DROP POLICY IF EXISTS auth_select_sop_archives ON public.sop_archives;
DROP POLICY IF EXISTS auth_insert_sop_archives ON public.sop_archives;
CREATE POLICY sop_archives_admin_select ON public.sop_archives AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.is_admin()));
CREATE POLICY sop_archives_admin_insert ON public.sop_archives AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_admin()));

-- 4. Self-check: any failure raises and cancels the whole transaction.
DO $s2_check$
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
  -- The admin condition as the catalog prints it (with or without the schema name).
  v_admin_a text := '( SELECT is_admin() AS is_admin)';
  v_admin_b text := '( SELECT public.is_admin() AS is_admin)';
BEGIN
  -- self-check (a): no old rule and no permissive literal-true rule for the logged-in role or every
  -- role remains on the fixed tables.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    )
    AND p.policyname IN (
      'authenticated_full_access',
      'Allow authenticated read and insert',
      'Enable delete for all users',
      'Enable insert for all users',
      'Enable read access for all users',
      'labelz_authenticated_only',
      'Enable update for all users',
      'auth_insert_sop_archives',
      'auth_select_sop_archives'
    );
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (a): % replaced rules still present', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    )
    AND p.permissive = 'PERMISSIVE'
    AND p.roles && ARRAY['authenticated', 'public']::name[]
    AND (p.qual = 'true' OR p.with_check = 'true');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (a): % literal-true rules remain on the fixed tables', v_n;
  END IF;

  -- self-check (b): each of the 30 new rules exists with its planned command, kind, role and
  -- admin condition (row condition where the command has one, check where the command has one).
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  JOIN (VALUES
      ('cyclez', 'cyclez_admin_all', 'ALL'),
      ('full_landed_costs', 'full_landed_costs_admin_all', 'ALL'),
      ('inventory_adjustments_log', 'inventory_adjustments_log_admin_all', 'ALL'),
      ('inventory_consumption', 'inventory_consumption_admin_all', 'ALL'),
      ('label_designs', 'label_designs_admin_all', 'ALL'),
      ('pack_ship_sops', 'pack_ship_sops_admin_all', 'ALL'),
      ('print_queue', 'print_queue_admin_all', 'ALL'),
      ('product_recipes', 'product_recipes_admin_all', 'ALL'),
      ('production_sops', 'production_sops_admin_all', 'ALL'),
      ('projectz', 'projectz_admin_all', 'ALL'),
      ('raw_orders', 'raw_orders_admin_all', 'ALL'),
      ('raw_parcel_items', 'raw_parcel_items_admin_all', 'ALL'),
      ('raw_parcel_summary', 'raw_parcel_summary_admin_all', 'ALL'),
      ('sales_ledger', 'sales_ledger_admin_all', 'ALL'),
      ('storefront_aliases', 'storefront_aliases_admin_all', 'ALL'),
      ('tagz', 'tagz_admin_all', 'ALL'),
      ('task_activity', 'task_activity_admin_all', 'ALL'),
      ('task_comments', 'task_comments_admin_all', 'ALL'),
      ('taskz', 'taskz_admin_all', 'ALL'),
      ('teams', 'teams_admin_all', 'ALL'),
      ('work_orders', 'work_orders_admin_all', 'ALL'),
      ('inventory_snapshots', 'inventory_snapshots_admin_select', 'SELECT'),
      ('inventory_snapshots', 'inventory_snapshots_admin_insert', 'INSERT'),
      ('inventory_snapshots', 'inventory_snapshots_admin_delete', 'DELETE'),
      ('label_templates', 'label_templates_admin_select', 'SELECT'),
      ('label_templates', 'label_templates_admin_insert', 'INSERT'),
      ('label_templates', 'label_templates_admin_update', 'UPDATE'),
      ('label_templates', 'label_templates_admin_delete', 'DELETE'),
      ('sop_archives', 'sop_archives_admin_select', 'SELECT'),
      ('sop_archives', 'sop_archives_admin_insert', 'INSERT')
    ) AS e(t, nm, c)
    ON p.tablename = e.t AND p.policyname = e.nm AND p.cmd = e.c
  WHERE p.schemaname = 'public'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['authenticated']::name[]
    AND (CASE WHEN e.c = 'INSERT' THEN p.qual IS NULL ELSE p.qual IN (v_admin_a, v_admin_b) END)
    AND (CASE WHEN e.c IN ('SELECT', 'DELETE') THEN p.with_check IS NULL ELSE p.with_check IN (v_admin_a, v_admin_b) END);
  IF v_n <> 30 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (b): % of 30 new rules found with the planned shape', v_n;
  END IF;

  -- Each fixed table carries exactly its planned number of rules.
  SELECT count(*) INTO v_n
  FROM (VALUES
      ('cyclez', 1),
      ('full_landed_costs', 1),
      ('inventory_adjustments_log', 1),
      ('inventory_consumption', 1),
      ('inventory_snapshots', 3),
      ('label_designs', 1),
      ('label_templates', 4),
      ('pack_ship_sops', 1),
      ('print_queue', 1),
      ('product_recipes', 1),
      ('production_sops', 1),
      ('projectz', 1),
      ('raw_orders', 1),
      ('raw_parcel_items', 1),
      ('raw_parcel_summary', 1),
      ('sales_ledger', 1),
      ('sop_archives', 2),
      ('storefront_aliases', 1),
      ('tagz', 1),
      ('task_activity', 1),
      ('task_comments', 1),
      ('taskz', 1),
      ('teams', 1),
      ('work_orders', 1)
    ) AS e(t, n)
  WHERE e.n <> (SELECT count(*) FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = e.t);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (b): % fixed tables carry another number of rules than planned', v_n;
  END IF;

  -- The logged-in role still holds every table right the new rules rely on.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  JOIN pg_catalog.pg_namespace n ON n.nspname = p.schemaname
  JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = p.tablename
  CROSS JOIN LATERAL unnest(CASE WHEN p.cmd = 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] ELSE ARRAY[p.cmd] END) AS k(priv)
  WHERE p.schemaname = 'public'
    AND p.tablename IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    )
    AND NOT pg_catalog.has_table_privilege('authenticated', c.oid, k.priv);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (b): % table rights the admin rules rely on are missing', v_n;
  END IF;

  -- self-check (c): row-security settings unchanged and on for every fixed table.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');
  IF v_rls_md5 <> current_setting('neogleamz_s2.rls_md5') THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (c): row-security settings changed';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    )
    AND c.relrowsecurity;
  IF v_n <> 24 THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (c): row security is on for % of 24 fixed tables', v_n;
  END IF;

  -- self-check (d): every rule outside the fixed tables is unchanged.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename NOT IN (
      'cyclez', 'full_landed_costs', 'inventory_adjustments_log', 'inventory_consumption',
      'inventory_snapshots', 'label_designs', 'label_templates', 'pack_ship_sops',
      'print_queue', 'product_recipes', 'production_sops', 'projectz',
      'raw_orders', 'raw_parcel_items', 'raw_parcel_summary', 'sales_ledger',
      'sop_archives', 'storefront_aliases', 'tagz', 'task_activity',
      'task_comments', 'taskz', 'teams', 'work_orders'
    );
  IF v_outside_count <> current_setting('neogleamz_s2.outside_count')::bigint
     OR v_outside_md5 <> current_setting('neogleamz_s2.outside_md5') THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (d): rules outside this batch changed';
  END IF;

  -- self-check (e): the admin check keeps its rights; no routine's rights moved.
  IF v_admin_fn IS NULL
     OR NOT pg_catalog.has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_admin_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (e): admin check rights changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_routine_acl_md5 <> current_setting('neogleamz_s2.routine_acl_md5') THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (e): routine rights changed';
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

  IF v_rights_md5 <> current_setting('neogleamz_s2.rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_s2.rights_counts') THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (g): table rights changed';
  END IF;

  -- self-check (h): the total rule count is unchanged (planned net change: zero).
  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_policy_count <> current_setting('neogleamz_s2.policy_count')::bigint THEN
    RAISE EXCEPTION 'restrict_business_tables self-check (h): rule count is %, expected the same as before', v_policy_count;
  END IF;
END
$s2_check$;

COMMIT;
