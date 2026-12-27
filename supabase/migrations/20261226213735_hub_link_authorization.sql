-- fix/hub-followups Batch 2 of 2: server-checked access for the Hub's phone links.
-- Plan:     docs/plans/fix-hub-followups-pass2.md
-- Rollback: docs/plans/fix-hub-followups_ROLLBACK.sql
-- Date:     2026-12-26
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261226213735_hub_link_authorization.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--           Dry run first: the same file with the final COMMIT replaced by ROLLBACK (nothing persists).
--
-- Scope (website objects only; no SK8Lytz phone-app object, no sign-up path, no edge function):
--   public.phone_links           new small table, row security on, one admin-only rule. The Hub
--                                registers a link topic here before it shows the QR code and
--                                removes it on Close / renewal. Only the topic column can be
--                                written by the client; owner, creation time and expiry are set by
--                                the server (expiry 4 h 10 min after creation, no updates).
--   public.phone_link_is_live()  new check routine (security definer, empty search path, no
--                                argument). It reads the join's own topic.
--   realtime.messages            two new rules (receive = SELECT, send = INSERT) for the logged-out
--                                and logged-in roles. Both match only broadcast traffic on the two
--                                website link topic shapes and only while the link row is live.
--                                No catch-all rule.
--
-- Not touched: the project-wide Realtime configuration, public.is_admin() (body and rights),
-- any publication, any scheduled job, any existing table, rule, routine right or trigger.
--
-- Additive and safe for the old code: pages still on the legacy link form are unaffected until
-- reloaded.
--
-- Statements, in order (one transaction):
--   1. Before-record in transaction-local settings (realtime rule count and table state, the admin
--      check routine, publications, scheduled jobs, every other rule, routine and table rights).
--      Stops if the realtime table already carries a rule or a new name is already taken.
--   2. public.phone_links + row security + rights + the admin-only rule.
--   3. public.phone_link_is_live() + exact execute rights.
--   4. The two realtime.messages rules.
--   5. Reload the API schema cache (delivered at COMMIT).
--   6. Self-check: the whole transaction is cancelled on any difference from the plan.

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 6).
DO $hl_before$
DECLARE
  v_rm_rules bigint;
  v_rm_state text;
  v_admin_md5 text;
  v_pub_md5 text;
  v_cron text;
  v_rule_count bigint;
  v_rule_md5 text;
  v_routine_acl_md5 text;
  v_table_acl_md5 text;
BEGIN
  IF pg_catalog.to_regclass('realtime.messages') IS NULL THEN
    RAISE EXCEPTION 'hub_link_authorization before-record: realtime.messages not found';
  END IF;
  IF pg_catalog.to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'hub_link_authorization before-record: admin check routine not found';
  END IF;
  IF pg_catalog.to_regclass('public.phone_links') IS NOT NULL THEN
    RAISE EXCEPTION 'hub_link_authorization before-record: public.phone_links already exists';
  END IF;
  IF pg_catalog.to_regprocedure('public.phone_link_is_live()') IS NOT NULL THEN
    RAISE EXCEPTION 'hub_link_authorization before-record: public.phone_link_is_live() already exists';
  END IF;

  SELECT count(*) INTO v_rm_rules
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'realtime' AND p.tablename = 'messages';
  IF v_rm_rules <> 0 THEN
    RAISE EXCEPTION 'hub_link_authorization before-record: realtime.messages already has % rule(s); stop and re-plan', v_rm_rules;
  END IF;

  SELECT c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '') || ':' || c.relowner::text
  INTO v_rm_state
  FROM pg_catalog.pg_class c
  WHERE c.oid = pg_catalog.to_regclass('realtime.messages');

  SELECT md5(coalesce(p.proacl::text, '') || '|' || p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(p.proconfig::text, '') || '|' || p.proowner::text || '|' || p.provolatile::text)
  INTO v_admin_md5
  FROM pg_catalog.pg_proc p
  WHERE p.oid = pg_catalog.to_regprocedure('public.is_admin()');

  SELECT md5(
           coalesce((SELECT string_agg(pb.pubname || ':' || pb.puballtables::text || pb.pubinsert::text || pb.pubupdate::text || pb.pubdelete::text || pb.pubtruncate::text, '#' ORDER BY pb.pubname)
                     FROM pg_catalog.pg_publication pb), '')
           || '/' ||
           coalesce((SELECT string_agg(pt.pubname || '|' || pt.schemaname || '.' || pt.tablename || '|' || coalesce(pt.attnames::text, '') || '|' || coalesce(pt.rowfilter, ''), '#' ORDER BY pt.pubname, pt.schemaname, pt.tablename)
                     FROM pg_catalog.pg_publication_tables pt), ''))
  INTO v_pub_md5;

  -- Scheduled jobs: compared when readable by the migration role; recorded as unreadable otherwise.
  BEGIN
    SELECT 'n=' || count(*)::text || ':' || md5(coalesce(string_agg(j.jobid::text || '|' || coalesce(j.jobname, '') || '|' || j.schedule || '|' || j.command || '|' || j.active::text, '#' ORDER BY j.jobid), ''))
    INTO v_cron
    FROM cron.job j;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR invalid_schema_name THEN
    v_cron := 'unreadable';
  END;

  -- Every rule in every schema except the two tables this file adds rules to.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.schemaname, p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, coalesce(p.qual, '<none>'), coalesce(p.with_check, '<none>')), '#' ORDER BY p.schemaname, p.tablename, p.policyname), ''))
  INTO v_rule_count, v_rule_md5
  FROM pg_catalog.pg_policies p
  WHERE NOT (p.schemaname = 'realtime' AND p.tablename = 'messages')
    AND NOT (p.schemaname = 'public' AND p.tablename = 'phone_links');

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'realtime')
    AND NOT (n.nspname = 'public' AND p.proname = 'phone_link_is_live');

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_table_acl_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT IN ('phone_links', 'phone_links_pkey');

  PERFORM pg_catalog.set_config('neogleamz_hl.rm_state', v_rm_state, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.admin_md5', v_admin_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.pub_md5', v_pub_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.cron', v_cron, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.rule_count', v_rule_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.rule_md5', v_rule_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.routine_acl_md5', v_routine_acl_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_hl.table_acl_md5', v_table_acl_md5, true);
END
$hl_before$;

-- 2. Link table (website object). The topic shape is fixed by a CHECK, so no other topic can be
--    registered. Client writes: topic only (column right); the rest comes from server defaults.
CREATE TABLE public.phone_links (
  topic      text        PRIMARY KEY,
  created_by uuid        NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '4 hours 10 minutes'),
  CONSTRAINT phone_links_topic_shape CHECK (topic ~ '^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$'),
  CONSTRAINT phone_links_expiry_window CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 hours')
);
ALTER TABLE public.phone_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.phone_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.phone_links TO authenticated;
GRANT INSERT (topic) ON TABLE public.phone_links TO authenticated;
CREATE POLICY phone_links_admin_all ON public.phone_links AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- 3. Check routine used by the realtime rules. No argument: it reads the join's topic itself and is
--    true only for a registered, unexpired link. Runs as its owner, so callers need no table right.
CREATE FUNCTION public.phone_link_is_live()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $hl_fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.phone_links l
    WHERE l.topic = realtime.topic()
      AND l.expires_at > pg_catalog.now()
  );
$hl_fn$;
REVOKE ALL ON FUNCTION public.phone_link_is_live() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.phone_link_is_live() TO anon, authenticated;

-- 4. Two rules on realtime.messages: receive (SELECT) and send (INSERT). Broadcast only. No catch-all.
CREATE POLICY phone_link_receive ON realtime.messages AS PERMISSIVE FOR SELECT TO anon, authenticated USING (realtime.messages.extension = 'broadcast' AND realtime.topic() ~ '^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$' AND (SELECT public.phone_link_is_live()));
CREATE POLICY phone_link_send ON realtime.messages AS PERMISSIVE FOR INSERT TO anon, authenticated WITH CHECK (realtime.messages.extension = 'broadcast' AND realtime.topic() ~ '^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$' AND (SELECT public.phone_link_is_live()));

-- 5. New table: let the REST layer see it (a NOTIFY inside a transaction is delivered at COMMIT).
NOTIFY pgrst, 'reload schema';

-- 6. Self-check: any failure raises and cancels the whole transaction.
DO $hl_check$
DECLARE
  v_n bigint;
  v_text text;
  v_cron text;
  v_rule_count bigint;
  v_rule_md5 text;
  v_fn regprocedure := pg_catalog.to_regprocedure('public.phone_link_is_live()');
  v_tbl regclass := pg_catalog.to_regclass('public.phone_links');
  v_shape text := '^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$';
  -- The admin condition as the catalog prints it (with or without the schema name).
  v_admin_a text := '( SELECT is_admin() AS is_admin)';
  v_admin_b text := '( SELECT public.is_admin() AS is_admin)';
BEGIN
  -- self-check (a): realtime.messages carries exactly the two new rules, with the planned shape.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'realtime' AND p.tablename = 'messages';
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (a): realtime.messages has % rules, expected 2', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  JOIN (VALUES ('phone_link_receive', 'SELECT'), ('phone_link_send', 'INSERT')) AS e(nm, c)
    ON p.policyname = e.nm AND p.cmd = e.c
  WHERE p.schemaname = 'realtime' AND p.tablename = 'messages'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['anon', 'authenticated']::name[]
    AND (CASE WHEN e.c = 'SELECT' THEN p.qual IS NOT NULL AND p.with_check IS NULL ELSE p.qual IS NULL AND p.with_check IS NOT NULL END)
    AND pg_catalog.strpos(coalesce(p.qual, p.with_check), '''broadcast''') > 0
    AND pg_catalog.strpos(coalesce(p.qual, p.with_check), v_shape) > 0
    AND pg_catalog.strpos(coalesce(p.qual, p.with_check), 'topic()') > 0
    AND pg_catalog.strpos(coalesce(p.qual, p.with_check), 'phone_link_is_live()') > 0;
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (a): % of 2 realtime rules found with the planned shape', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'realtime' AND p.tablename = 'messages'
    AND (coalesce(p.qual, '') IN ('true', '(true)') OR coalesce(p.with_check, '') IN ('true', '(true)'));
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (a): % literal-true realtime rules', v_n;
  END IF;

  SELECT c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '') || ':' || c.relowner::text
  INTO v_text
  FROM pg_catalog.pg_class c
  WHERE c.oid = pg_catalog.to_regclass('realtime.messages');
  IF v_text IS DISTINCT FROM current_setting('neogleamz_hl.rm_state') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (a): realtime.messages row security, rights or owner changed';
  END IF;

  -- self-check (b): the link table has row security on, one admin-only rule and the planned rights.
  IF v_tbl IS NULL THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): public.phone_links missing';
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = v_tbl) THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): row security is off on public.phone_links';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'phone_links';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): public.phone_links has % rules, expected 1', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'phone_links'
    AND p.policyname = 'phone_links_admin_all'
    AND p.cmd = 'ALL'
    AND p.permissive = 'PERMISSIVE'
    AND p.roles = ARRAY['authenticated']::name[]
    AND p.qual IN (v_admin_a, v_admin_b)
    AND p.with_check IN (v_admin_a, v_admin_b);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): the admin-only rule on public.phone_links has another shape';
  END IF;

  IF pg_catalog.has_table_privilege('anon', v_tbl, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     OR pg_catalog.has_any_column_privilege('anon', v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
     OR pg_catalog.has_table_privilege('public', v_tbl, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     OR pg_catalog.has_any_column_privilege('public', v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): the logged-out role or every role holds a right on public.phone_links';
  END IF;

  IF NOT pg_catalog.has_table_privilege('authenticated', v_tbl, 'SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated', v_tbl, 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', v_tbl, 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', v_tbl, 'UPDATE, TRUNCATE, REFERENCES, TRIGGER')
     OR pg_catalog.has_any_column_privilege('authenticated', v_tbl, 'UPDATE, REFERENCES')
     OR NOT pg_catalog.has_column_privilege('authenticated', v_tbl, 'topic', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', v_tbl, 'created_by', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', v_tbl, 'created_at', 'INSERT')
     OR pg_catalog.has_column_privilege('authenticated', v_tbl, 'expires_at', 'INSERT') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (b): logged-in role rights on public.phone_links differ from the plan';
  END IF;

  -- self-check (c): the check routine is a security definer with an empty search path, takes no
  -- argument and is callable by exactly the logged-out and logged-in roles (not every role).
  IF v_fn IS NULL THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (c): public.phone_link_is_live() missing';
  END IF;
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_proc p
  WHERE p.oid = v_fn
    AND p.pronargs = 0
    AND p.prosecdef
    AND p.provolatile = 's'
    AND p.proconfig = ARRAY['search_path=""']::text[];
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (c): check routine is not a no-argument definer with an empty search path';
  END IF;
  IF NOT pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (c): check routine rights differ from the plan';
  END IF;

  -- self-check (d): the admin check routine (body, settings, owner, rights) is unchanged.
  SELECT md5(coalesce(p.proacl::text, '') || '|' || p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(p.proconfig::text, '') || '|' || p.proowner::text || '|' || p.provolatile::text)
  INTO v_text
  FROM pg_catalog.pg_proc p
  WHERE p.oid = pg_catalog.to_regprocedure('public.is_admin()');
  IF v_text IS DISTINCT FROM current_setting('neogleamz_hl.admin_md5') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (d): admin check routine changed';
  END IF;

  -- self-check (e): publications unchanged.
  SELECT md5(
           coalesce((SELECT string_agg(pb.pubname || ':' || pb.puballtables::text || pb.pubinsert::text || pb.pubupdate::text || pb.pubdelete::text || pb.pubtruncate::text, '#' ORDER BY pb.pubname)
                     FROM pg_catalog.pg_publication pb), '')
           || '/' ||
           coalesce((SELECT string_agg(pt.pubname || '|' || pt.schemaname || '.' || pt.tablename || '|' || coalesce(pt.attnames::text, '') || '|' || coalesce(pt.rowfilter, ''), '#' ORDER BY pt.pubname, pt.schemaname, pt.tablename)
                     FROM pg_catalog.pg_publication_tables pt), ''))
  INTO v_text;
  IF v_text IS DISTINCT FROM current_setting('neogleamz_hl.pub_md5') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (e): publications changed';
  END IF;

  -- self-check (f): scheduled jobs unchanged.
  BEGIN
    SELECT 'n=' || count(*)::text || ':' || md5(coalesce(string_agg(j.jobid::text || '|' || coalesce(j.jobname, '') || '|' || j.schedule || '|' || j.command || '|' || j.active::text, '#' ORDER BY j.jobid), ''))
    INTO v_cron
    FROM cron.job j;
  EXCEPTION WHEN insufficient_privilege OR undefined_table OR invalid_schema_name THEN
    v_cron := 'unreadable';
  END;
  IF v_cron IS DISTINCT FROM current_setting('neogleamz_hl.cron') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (f): scheduled jobs changed';
  END IF;

  -- self-check (g): every other rule, in every schema, is unchanged.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.schemaname, p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, coalesce(p.qual, '<none>'), coalesce(p.with_check, '<none>')), '#' ORDER BY p.schemaname, p.tablename, p.policyname), ''))
  INTO v_rule_count, v_rule_md5
  FROM pg_catalog.pg_policies p
  WHERE NOT (p.schemaname = 'realtime' AND p.tablename = 'messages')
    AND NOT (p.schemaname = 'public' AND p.tablename = 'phone_links');
  IF v_rule_count <> current_setting('neogleamz_hl.rule_count')::bigint
     OR v_rule_md5 IS DISTINCT FROM current_setting('neogleamz_hl.rule_md5') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (g): a rule outside this migration changed';
  END IF;

  -- self-check (h): no other routine right moved (app and realtime schemas).
  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_text
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('public', 'realtime')
    AND NOT (n.nspname = 'public' AND p.proname = 'phone_link_is_live');
  IF v_text IS DISTINCT FROM current_setting('neogleamz_hl.routine_acl_md5') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (h): routine rights changed';
  END IF;

  -- self-check (i): no other table right moved in the app schema.
  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_text
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT IN ('phone_links', 'phone_links_pkey');
  IF v_text IS DISTINCT FROM current_setting('neogleamz_hl.table_acl_md5') THEN
    RAISE EXCEPTION 'hub_link_authorization self-check (i): table rights changed';
  END IF;
END
$hl_check$;

COMMIT;
