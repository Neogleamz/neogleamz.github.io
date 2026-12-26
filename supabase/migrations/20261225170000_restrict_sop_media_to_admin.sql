-- fix/security-must-fix Batch 3: limit the Hub's SOP media file-storage bucket to admin accounts.
-- Plan:     docs/plans/fix-security-must-fix-pass3.md
-- Rollback: docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql
-- Date:     2026-12-25
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql
--
-- Scope: the row-security rules on the storage objects table that belong to the one file-storage
-- bucket holding the Hub's SOP photos and documents. The two rules that let any signed-in account
-- add and remove files in it are replaced by four rules (read, add, change, remove) that only admin
-- accounts pass, each keeping the bucket condition. No bucket setting, table, column, table right,
-- row-security setting, routine, trigger, other storage rule, app-schema rule or data change. Public
-- file links keep working (the bucket setting is not touched). One transaction.
--   1. Record the storage rule count, the fingerprint of every other storage rule, the app-schema
--      rules, the row-security settings, table rights and routine rights in transaction-local
--      settings.
--   2. Remove the two old rules, then create the four admin-only rules.
--   3. Self-check: the whole transaction is cancelled if
--      (a) an old rule remains, or any rule other than the four new ones mentions the bucket;
--      (b) a new rule is missing or has another command, role, kind or condition, the bucket is
--          named by any other number of rules, or the logged-in role lost a table right the new
--          rules rely on;
--      (c) a storage row-security setting changed, or row security is off on the objects table;
--      (d) any other storage rule changed;
--      (e) the admin check is no longer callable by the logged-in role, became callable by the
--          logged-out role or every role, or any app-schema routine's rights changed;
--      (f) the app-schema rule count or fingerprint changed;
--      (g) a storage table right moved;
--      (h) the total storage rule count is not the count before plus two (the planned net change).

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 3).
DO $b3_before$
DECLARE
  v_policy_count bigint;
  v_other_count bigint;
  v_other_md5 text;
  v_public_count bigint;
  v_public_md5 text;
  v_rls_md5 text;
  v_objects_acl text;
  v_rights_md5 text;
  v_rights_counts text;
  v_admin_acl text;
  v_routine_acl_md5 text;
BEGIN
  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage';

  -- Every storage rule except the old and new rules of this bucket.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_other_count, v_other_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage'
    AND NOT (p.tablename = 'objects' AND p.policyname IN (
      'auth_upload_sop_media', 'auth_delete_sop_media',
      'sop_media_admin_select', 'sop_media_admin_insert', 'sop_media_admin_update', 'sop_media_admin_delete'
    ));

  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_public_count, v_public_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'storage' AND c.relkind IN ('r', 'p');

  SELECT coalesce(c.relacl::text, '') INTO v_objects_acl
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'storage.objects'::regclass;

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'storage';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || pg_catalog.has_table_privilege(x.role, 'storage.objects'::regclass, k.priv)::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS k(priv);

  SELECT coalesce(p.proacl::text, '') INTO v_admin_acl
  FROM pg_catalog.pg_proc p
  WHERE p.oid = pg_catalog.to_regprocedure('public.is_admin()');

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  PERFORM pg_catalog.set_config('neogleamz_b3.storage_policy_count', v_policy_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.other_count', v_other_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.other_md5', v_other_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.public_policy_count', v_public_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.public_policy_md5', v_public_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.objects_acl', v_objects_acl, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.storage_rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_b3.admin_acl', coalesce(v_admin_acl, ''), true);
  PERFORM pg_catalog.set_config('neogleamz_b3.routine_acl_md5', v_routine_acl_md5, true);
END
$b3_before$;

-- 2. The two old rules out, the four admin-only rules in (bucket condition kept on each).
DROP POLICY IF EXISTS auth_upload_sop_media ON storage.objects;
DROP POLICY IF EXISTS auth_delete_sop_media ON storage.objects;
CREATE POLICY sop_media_admin_select ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()));
CREATE POLICY sop_media_admin_insert ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()));
CREATE POLICY sop_media_admin_update ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated USING ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin())) WITH CHECK ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()));
CREATE POLICY sop_media_admin_delete ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated USING ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()));

-- 3. Self-check: any failure raises and cancels the whole transaction.
DO $b3_check$
DECLARE
  v_n bigint;
  v_policy_count bigint;
  v_other_count bigint;
  v_other_md5 text;
  v_public_count bigint;
  v_public_md5 text;
  v_rls_md5 text;
  v_objects_acl text;
  v_rights_md5 text;
  v_rights_counts text;
  v_admin_acl text;
  v_routine_acl_md5 text;
  v_admin_fn regprocedure := pg_catalog.to_regprocedure('public.is_admin()');
  -- The planned condition as the catalog prints it (admin call with or without the schema name).
  v_cond_a text := '((bucket_id = ''sop-media''::text) AND ( SELECT is_admin() AS is_admin))';
  v_cond_b text := '((bucket_id = ''sop-media''::text) AND ( SELECT public.is_admin() AS is_admin))';
BEGIN
  -- self-check (a): neither old rule remains, and no rule other than the four new ones mentions
  -- the bucket.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage'
    AND p.tablename = 'objects'
    AND p.policyname IN ('auth_upload_sop_media', 'auth_delete_sop_media');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (a): % replaced rules still present', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage'
    AND strpos(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'sop-media') > 0
    AND NOT (p.tablename = 'objects' AND p.policyname IN (
      'sop_media_admin_select', 'sop_media_admin_insert', 'sop_media_admin_update', 'sop_media_admin_delete'
    ));
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (a): % other rules still mention the bucket', v_n;
  END IF;

  -- self-check (b): each of the four new rules exists with its planned command, kind, role and
  -- condition (bucket and admin check in every part the command has).
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  JOIN (VALUES
      ('sop_media_admin_select', 'SELECT'),
      ('sop_media_admin_insert', 'INSERT'),
      ('sop_media_admin_update', 'UPDATE'),
      ('sop_media_admin_delete', 'DELETE')
    ) AS e(nm, c)
    ON p.policyname = e.nm AND p.cmd = e.c
  WHERE p.schemaname = 'storage'
    AND p.tablename = 'objects'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['authenticated']::name[]
    AND (CASE WHEN e.c = 'INSERT' THEN p.qual IS NULL ELSE p.qual IN (v_cond_a, v_cond_b) END)
    AND (CASE WHEN e.c IN ('SELECT', 'DELETE') THEN p.with_check IS NULL ELSE p.with_check IN (v_cond_a, v_cond_b) END);
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (b): % of 4 new rules found with the planned shape', v_n;
  END IF;

  -- Exactly four rules name the bucket.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage'
    AND strpos(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'sop-media') > 0;
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (b): % rules name the bucket, expected 4', v_n;
  END IF;

  -- The logged-in role still holds every table right the new rules rely on.
  SELECT count(*) INTO v_n
  FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS k(priv)
  WHERE NOT pg_catalog.has_table_privilege('authenticated', 'storage.objects'::regclass, k.priv);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (b): % table rights the admin rules rely on are missing', v_n;
  END IF;

  -- self-check (c): storage row-security settings unchanged and on for the objects table.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'storage' AND c.relkind IN ('r', 'p');
  IF v_rls_md5 <> current_setting('neogleamz_b3.rls_md5') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (c): row-security settings changed';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'storage.objects'::regclass
    AND NOT c.relrowsecurity;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (c): row security is off on the objects table';
  END IF;

  -- self-check (d): every other storage rule is unchanged.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_other_count, v_other_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage'
    AND NOT (p.tablename = 'objects' AND p.policyname IN (
      'auth_upload_sop_media', 'auth_delete_sop_media',
      'sop_media_admin_select', 'sop_media_admin_insert', 'sop_media_admin_update', 'sop_media_admin_delete'
    ));
  IF v_other_count <> current_setting('neogleamz_b3.other_count')::bigint
     OR v_other_md5 <> current_setting('neogleamz_b3.other_md5') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (d): other storage rules changed';
  END IF;

  -- self-check (e): the admin check keeps its rights; no app-schema routine's rights moved.
  IF v_admin_fn IS NULL
     OR NOT pg_catalog.has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_admin_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (e): admin check rights changed';
  END IF;

  SELECT coalesce(p.proacl::text, '') INTO v_admin_acl
  FROM pg_catalog.pg_proc p
  WHERE p.oid = v_admin_fn;
  IF coalesce(v_admin_acl, '') <> current_setting('neogleamz_b3.admin_acl') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (e): admin check rights changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_routine_acl_md5 <> current_setting('neogleamz_b3.routine_acl_md5') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (e): routine rights changed';
  END IF;

  -- self-check (f): app-schema rules unchanged (count and fingerprint).
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_public_count, v_public_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_public_count <> current_setting('neogleamz_b3.public_policy_count')::bigint
     OR v_public_md5 <> current_setting('neogleamz_b3.public_policy_md5') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (f): app-schema rules changed';
  END IF;

  -- self-check (g): no storage table right moved.
  SELECT coalesce(c.relacl::text, '') INTO v_objects_acl
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'storage.objects'::regclass;

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'storage';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || pg_catalog.has_table_privilege(x.role, 'storage.objects'::regclass, k.priv)::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS k(priv);

  IF v_objects_acl <> current_setting('neogleamz_b3.objects_acl')
     OR v_rights_md5 <> current_setting('neogleamz_b3.storage_rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_b3.rights_counts') THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (g): table rights changed';
  END IF;

  -- self-check (h): the total storage rule count is the count before plus two.
  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'storage';
  IF v_policy_count <> current_setting('neogleamz_b3.storage_policy_count')::bigint + 2 THEN
    RAISE EXCEPTION 'restrict_sop_media self-check (h): storage rule count is %, expected the count before plus 2', v_policy_count;
  END IF;
END
$b3_check$;

COMMIT;
