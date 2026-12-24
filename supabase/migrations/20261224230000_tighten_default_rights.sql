-- chore/backend-security-followups Batch 2 of 6: table rights for the logged-out and logged-in API roles,
-- and the defaults for tables created later in the app schema.
-- Plan:     docs/plans/chore-backend-security-followups-pass2.md
-- Rollback: docs/plans/chore-backend-security-followups_ROLLBACK.sql (section "Batch 2 of 6")
-- Date:     2026-12-24
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261224230000_tighten_default_rights.sql
-- Audit:    scripts/db-rights-audit.sql (read-only listing of the rights this migration changes)
--
-- Scope: table rights only. No table, column, policy, row-security setting, function, sequence, view
-- or data change. SELECT and every right of the service and owner roles stay as they are. Needs
-- server version 17 or later (the MAINTAIN right).
--   1. Record the current rights counts and catalog fingerprints in transaction-local settings.
--   2. Defaults for tables the migration role creates later in the app schema: no TRUNCATE,
--      REFERENCES, TRIGGER or MAINTAIN for the logged-out and logged-in roles, and no INSERT, UPDATE
--      or DELETE for the logged-out role. A migration that adds a logged-out write rule grants the
--      matching table right in the same file.
--   3. Existing real tables owned by the migration role: the same four rights are removed for both
--      roles. The logged-out role keeps INSERT, UPDATE or DELETE only where a row-security rule for
--      that command (or for all commands) names the logged-out role or every role. Where it keeps
--      INSERT it also keeps UPDATE, because an insert-or-update request needs both. The keep list is
--      computed from the rules at apply time; any doubt keeps the right.
--   4. Relations owned by any other role are not touched (the migration role cannot change them).
--   5. Self-check: the whole transaction is cancelled if
--      (a) a right that a row-security rule needs is missing, or the insert-or-update rule is broken;
--      (b) an app table or the new-table default still gives one of the four rights;
--      (c) the SELECT counts of the two roles changed;
--      (d) the service-role, owner or logged-in write counts changed;
--      (e) the rules, the rights on any other relation or routine, any other default, or a
--          row-security setting changed.

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 5).
DO $b2_before$
DECLARE
  v_me oid := (SELECT ro.oid FROM pg_catalog.pg_roles ro WHERE ro.rolname = current_user);
  v_anon_select bigint;
  v_auth_select bigint;
  v_auth_writes bigint;
  v_service bigint;
  v_owner bigint;
  v_policy_count bigint;
  v_policy_md5 text;
  v_other_acl_md5 text;
  v_routine_acl_md5 text;
  v_other_defaults_md5 text;
  v_default_kept bigint;
  v_rls_md5 text;
BEGIN
  SELECT
    count(*) FILTER (WHERE k.priv = 'SELECT' AND pg_catalog.has_table_privilege('anon', c.oid, k.priv)),
    count(*) FILTER (WHERE k.priv = 'SELECT' AND pg_catalog.has_table_privilege('authenticated', c.oid, k.priv)),
    count(*) FILTER (WHERE k.priv IN ('INSERT', 'UPDATE', 'DELETE') AND pg_catalog.has_table_privilege('authenticated', c.oid, k.priv)),
    count(*) FILTER (WHERE pg_catalog.has_table_privilege('service_role', c.oid, k.priv)),
    count(*) FILTER (WHERE pg_catalog.has_table_privilege('postgres', c.oid, k.priv))
  INTO v_anon_select, v_auth_select, v_auth_writes, v_service, v_owner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv)
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_policy_count, v_policy_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_other_acl_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT (c.relkind IN ('r', 'p') AND c.relowner = v_me);

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  SELECT md5(coalesce(string_agg(d.oid::text || '=' || d.defaclacl::text, '#' ORDER BY d.oid), ''))
  INTO v_other_defaults_md5
  FROM pg_catalog.pg_default_acl d
  WHERE NOT (d.defaclrole = v_me
             AND d.defaclnamespace = (SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public')
             AND d.defaclobjtype = 'r');

  SELECT count(*)
  INTO v_default_kept
  FROM pg_catalog.pg_default_acl d
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
  LEFT JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
  WHERE d.defaclrole = v_me
    AND d.defaclnamespace = (SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public')
    AND d.defaclobjtype = 'r'
    AND NOT (coalesce(g.rolname::text, '') IN ('anon', 'authenticated') AND a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'))
    AND NOT (coalesce(g.rolname::text, '') = 'anon' AND a.privilege_type IN ('INSERT', 'UPDATE', 'DELETE'));

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  PERFORM pg_catalog.set_config('neogleamz_b2.anon_select', v_anon_select::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.auth_select', v_auth_select::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.auth_writes', v_auth_writes::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.service_rights', v_service::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.owner_rights', v_owner::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.policy_count', v_policy_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.policy_md5', v_policy_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.other_acl_md5', v_other_acl_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.routine_acl_md5', v_routine_acl_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.other_defaults_md5', v_other_defaults_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.default_kept', v_default_kept::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b2.rls_md5', v_rls_md5, true);
END
$b2_before$;

-- 2. Defaults for tables the migration role creates later in the app schema.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE INSERT, UPDATE, DELETE ON TABLES FROM anon;

-- 3. Existing real tables owned by the migration role in the app schema.
DO $b2_tables$
DECLARE
  r record;
  v_keep_insert boolean;
  v_keep_update boolean;
  v_keep_delete boolean;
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
    -- The four rights the data API never uses, for both API roles.
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE %I.%I FROM anon, authenticated', 'public', r.relname);

    -- Logged-out write rights stay only where a row-security rule uses them.
    v_keep_insert := EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.relname
        AND p.cmd IN ('INSERT', 'ALL')
        AND p.roles && ARRAY['anon', 'public']::name[]
    );
    -- An insert-or-update request needs UPDATE as well as INSERT, so INSERT keeps UPDATE.
    v_keep_update := v_keep_insert OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.relname
        AND p.cmd IN ('UPDATE', 'ALL')
        AND p.roles && ARRAY['anon', 'public']::name[]
    );
    v_keep_delete := EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = r.relname
        AND p.cmd IN ('DELETE', 'ALL')
        AND p.roles && ARRAY['anon', 'public']::name[]
    );

    IF NOT v_keep_insert THEN
      EXECUTE format('REVOKE INSERT ON TABLE %I.%I FROM anon', 'public', r.relname);
    END IF;
    IF NOT v_keep_update THEN
      EXECUTE format('REVOKE UPDATE ON TABLE %I.%I FROM anon', 'public', r.relname);
    END IF;
    IF NOT v_keep_delete THEN
      EXECUTE format('REVOKE DELETE ON TABLE %I.%I FROM anon', 'public', r.relname);
    END IF;
  END LOOP;
END
$b2_tables$;

-- 4. No statement: relations owned by any other role are left as they are.

-- 5. Self-check: any failure raises and cancels the whole transaction.
DO $b2_check$
DECLARE
  v_me oid := (SELECT ro.oid FROM pg_catalog.pg_roles ro WHERE ro.rolname = current_user);
  v_n bigint;
  v_anon_select bigint;
  v_auth_select bigint;
  v_auth_writes bigint;
  v_service bigint;
  v_owner bigint;
  v_policy_count bigint;
  v_policy_md5 text;
  v_other_acl_md5 text;
  v_routine_acl_md5 text;
  v_other_defaults_md5 text;
  v_default_kept bigint;
  v_rls_md5 text;
BEGIN
  -- self-check (a): every right a row-security rule needs is still held. A rule for all commands
  -- counts for each command; a rule for every role counts for both API roles.
  SELECT count(*) INTO v_n
  FROM (
    SELECT c.oid, k.cmd, x.role
    FROM pg_catalog.pg_policies p
    JOIN pg_catalog.pg_namespace n ON n.nspname = p.schemaname
    JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = p.tablename
    CROSS JOIN LATERAL unnest(CASE p.cmd WHEN 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] ELSE ARRAY[p.cmd] END) AS k(cmd)
    CROSS JOIN LATERAL unnest(p.roles) AS pr(prole)
    CROSS JOIN LATERAL unnest(CASE pr.prole::text
      WHEN 'public' THEN ARRAY['anon', 'authenticated']
      WHEN 'anon' THEN ARRAY['anon']
      WHEN 'authenticated' THEN ARRAY['authenticated']
      ELSE ARRAY[]::text[] END) AS x(role)
    WHERE p.schemaname = 'public'
  ) need
  WHERE NOT pg_catalog.has_table_privilege(need.role, need.oid, need.cmd);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (a): % rule-backed rights missing', v_n;
  END IF;

  -- self-check (a), insert-or-update rule: wherever the logged-out role can insert, it can update.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relowner = v_me
    AND pg_catalog.has_table_privilege('anon', c.oid, 'INSERT') AND NOT pg_catalog.has_table_privilege('anon', c.oid, 'UPDATE');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (a): % tables with insert but no update for the logged-out role', v_n;
  END IF;

  -- self-check (b): no app table and no new-table default still gives the four rights.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN unnest(ARRAY['anon', 'authenticated']) AS x(role)
  CROSS JOIN unnest(ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv)
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relowner = v_me
    AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (b): % table rights still held', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_default_acl d
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
  LEFT JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
  WHERE d.defaclrole = v_me
    AND d.defaclnamespace = (SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public')
    AND d.defaclobjtype = 'r'
    AND ((coalesce(g.rolname::text, '') IN ('anon', 'authenticated') AND a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'))
      OR (coalesce(g.rolname::text, '') = 'anon' AND a.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')));
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (b): % default entries still present', v_n;
  END IF;

  -- Recompute the before-record values (same queries as step 1).
  SELECT
    count(*) FILTER (WHERE k.priv = 'SELECT' AND pg_catalog.has_table_privilege('anon', c.oid, k.priv)),
    count(*) FILTER (WHERE k.priv = 'SELECT' AND pg_catalog.has_table_privilege('authenticated', c.oid, k.priv)),
    count(*) FILTER (WHERE k.priv IN ('INSERT', 'UPDATE', 'DELETE') AND pg_catalog.has_table_privilege('authenticated', c.oid, k.priv)),
    count(*) FILTER (WHERE pg_catalog.has_table_privilege('service_role', c.oid, k.priv)),
    count(*) FILTER (WHERE pg_catalog.has_table_privilege('postgres', c.oid, k.priv))
  INTO v_anon_select, v_auth_select, v_auth_writes, v_service, v_owner
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv)
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_policy_count, v_policy_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_other_acl_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND NOT (c.relkind IN ('r', 'p') AND c.relowner = v_me);

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  SELECT md5(coalesce(string_agg(d.oid::text || '=' || d.defaclacl::text, '#' ORDER BY d.oid), ''))
  INTO v_other_defaults_md5
  FROM pg_catalog.pg_default_acl d
  WHERE NOT (d.defaclrole = v_me
             AND d.defaclnamespace = (SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public')
             AND d.defaclobjtype = 'r');

  SELECT count(*)
  INTO v_default_kept
  FROM pg_catalog.pg_default_acl d
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) AS a
  LEFT JOIN pg_catalog.pg_roles g ON g.oid = a.grantee
  WHERE d.defaclrole = v_me
    AND d.defaclnamespace = (SELECT n.oid FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public')
    AND d.defaclobjtype = 'r'
    AND NOT (coalesce(g.rolname::text, '') IN ('anon', 'authenticated') AND a.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'))
    AND NOT (coalesce(g.rolname::text, '') = 'anon' AND a.privilege_type IN ('INSERT', 'UPDATE', 'DELETE'));

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  -- self-check (c): SELECT counts for both API roles are unchanged.
  IF v_anon_select <> current_setting('neogleamz_b2.anon_select')::bigint
     OR v_auth_select <> current_setting('neogleamz_b2.auth_select')::bigint THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (c): read counts changed (% / %)', v_anon_select, v_auth_select;
  END IF;

  -- self-check (d): service-role, owner and logged-in write counts are unchanged.
  IF v_service <> current_setting('neogleamz_b2.service_rights')::bigint
     OR v_owner <> current_setting('neogleamz_b2.owner_rights')::bigint
     OR v_auth_writes <> current_setting('neogleamz_b2.auth_writes')::bigint THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (d): service, owner or logged-in write counts changed (% / % / %)', v_service, v_owner, v_auth_writes;
  END IF;

  -- self-check (e): rules, other relation and routine rights, other defaults, the kept default
  -- entries and row-security settings are unchanged.
  IF v_policy_count <> current_setting('neogleamz_b2.policy_count')::bigint
     OR v_policy_md5 <> current_setting('neogleamz_b2.policy_md5') THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (e): row-security rules changed';
  END IF;
  IF v_other_acl_md5 <> current_setting('neogleamz_b2.other_acl_md5')
     OR v_routine_acl_md5 <> current_setting('neogleamz_b2.routine_acl_md5') THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (e): rights on other relations or routines changed';
  END IF;
  IF v_other_defaults_md5 <> current_setting('neogleamz_b2.other_defaults_md5')
     OR v_default_kept <> current_setting('neogleamz_b2.default_kept')::bigint THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (e): other default entries changed';
  END IF;
  IF v_rls_md5 <> current_setting('neogleamz_b2.rls_md5') THEN
    RAISE EXCEPTION 'tighten_default_rights self-check (e): row-security settings changed';
  END IF;
END
$b2_check$;

COMMIT;
