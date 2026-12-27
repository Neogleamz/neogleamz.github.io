-- chore/pending-db-item Batch 1 of 1: the sales link refuses deleting a recipe that has sales history.
-- Plan:     docs/plans/chore-pending-db-item.md
-- Rollback: docs/plans/chore-pending-db-item_ROLLBACK.sql
-- Date:     2026-12-27
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261227130000_sales_link_refuse_recipe_delete.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--
-- Purpose (owner decision, 2026-12-27): deleting a recipe (one row of public.full_landed_costs) while any
-- public.sales_ledger row still points at it is REFUSED (error code 23503) instead of deleting those sales
-- rows too. Only this one link changes. Every other link into full_landed_costs keeps cascading (recipe
-- lines, aliases, SOPs, work orders, labels, print queue, inventory logs).
--
-- Scope (website objects only; no SK8Lytz phone-app object, no function, no sign-up path):
--   public.sales_ledger       constraint fk_sl_recipe dropped and re-added with the same name and the
--                             same columns; delete rule CASCADE -> RESTRICT; update rule stays NO ACTION
--   public.full_landed_costs  referenced only (not altered)
--
-- Safe for the old code: no column, table, rule or right changes and no row changes. The only effect is
-- that a delete which used to remove sales history is now refused. The old screen code swallowed delete
-- errors, so until the matching screen fix ships, a refused delete on the live site would still show a
-- success label while nothing is deleted (the recipe reappears after a reload; no data is lost).
--
-- Statements, in order (one transaction):
--   1. SET LOCAL lock_timeout = '5s' (fail fast instead of queueing behind a long transaction).
--   2. Before-record in transaction-local settings: row counts of full_landed_costs and of every table
--      with a link into it; fingerprint of every public foreign key except fk_sl_recipe; every rule;
--      row-security settings; table rights; routine rights.
--   3. DROP CONSTRAINT IF EXISTS fk_sl_recipe, then ADD CONSTRAINT fk_sl_recipe ... ON DELETE RESTRICT
--      ON UPDATE NO ACTION (match simple, not deferrable, validated at creation). Idempotent.
--   4. COMMENT ON CONSTRAINT recording the owner decision.
--   5. Self-check: any surprise raises and cancels the whole transaction.
--   6. Built-in proof: try to delete one recipe that has sales rows inside a sub-block that swallows only
--      the foreign-key refusal. If the delete is NOT refused, an ordinary error is raised (not swallowed),
--      so the whole transaction, including any cascade, is rolled back. Row counts are re-checked after.
--   No schema-cache reload is needed (no column or table was added or changed).
--
-- VERIFY AFTER APPLYING (read-only; expect fk_sl_recipe r / a / false / true, ten rows c / a, 94 sales rows):
--   SELECT c.conname, c.conrelid::regclass, c.confdeltype, c.confupdtype, c.condeferrable, c.convalidated,
--          pg_get_constraintdef(c.oid)
--     FROM pg_constraint c
--    WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass
--    ORDER BY c.conname;
--   SELECT count(*) FROM public.sales_ledger;
--   SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('public.sales_ledger'::regclass, 'public.full_landed_costs'::regclass);
--   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_ledger', 'full_landed_costs');

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 2. Before-record (transaction-local settings, read by the self-check in step 5 and the proof in step 6).
DO $slr_before$
DECLARE
  r record;
  v_n bigint;
  v_counts text := '';
  v_fk_count bigint;
  v_fk_md5 text;
  v_pol_count bigint;
  v_pol_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
BEGIN
  -- Row counts: full_landed_costs and every table that links into it.
  FOR r IN
    SELECT x.rel FROM (
      SELECT DISTINCT c.conrelid::regclass AS rel
      FROM pg_catalog.pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass
      UNION
      SELECT 'public.full_landed_costs'::regclass
    ) x
    ORDER BY x.rel::text
  LOOP
    EXECUTE format('SELECT count(*) FROM %s', r.rel) INTO v_n;
    v_counts := v_counts || r.rel::text || '=' || v_n::text || ';';
  END LOOP;

  -- Every public foreign key except the one being changed.
  SELECT count(*),
         md5(coalesce(string_agg(c.conrelid::regclass::text || '|' || c.conname || '|' || pg_catalog.pg_get_constraintdef(c.oid), '#' ORDER BY c.conrelid::regclass::text, c.conname), ''))
  INTO v_fk_count, v_fk_md5
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public' AND c.contype = 'f'
    AND NOT (c.conrelid = 'public.sales_ledger'::regclass AND c.conname = 'fk_sl_recipe');

  -- Every rule.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_pol_count, v_pol_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';

  -- Row-security setting of every public table.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

  -- Rights list of every public relation.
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

  -- Routine rights.
  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  PERFORM pg_catalog.set_config('neogleamz_slr.counts', v_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.fk_count', v_fk_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.fk_md5', v_fk_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.pol_count', v_pol_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.pol_md5', v_pol_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_slr.routine_acl_md5', v_routine_acl_md5, true);
END
$slr_before$;

-- 3. The sales link: same name, same columns; deleting a recipe that has sales rows is refused.
ALTER TABLE public.sales_ledger
  DROP CONSTRAINT IF EXISTS fk_sl_recipe;

ALTER TABLE public.sales_ledger
  ADD CONSTRAINT fk_sl_recipe
  FOREIGN KEY (recipe_item_uuid) REFERENCES public.full_landed_costs (item_uuid)
  ON DELETE RESTRICT ON UPDATE NO ACTION;

-- 4. Record the decision on the constraint itself.
COMMENT ON CONSTRAINT fk_sl_recipe ON public.sales_ledger IS
  'Refuses deleting a recipe (full_landed_costs row) while sales rows point at it (owner decision 2026-12-27). Every other link into full_landed_costs cascades.';

-- 5. Self-check: any surprise raises and cancels the whole transaction.
DO $slr_check$
DECLARE
  r record;
  v_n bigint;
  v_counts text := '';
  v_fk_count bigint;
  v_fk_md5 text;
  v_pol_count bigint;
  v_pol_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
  v_col int2;
  v_ref_col int2;
BEGIN
  SELECT a.attnum INTO v_col
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'public.sales_ledger'::regclass AND a.attname = 'recipe_item_uuid' AND NOT a.attisdropped;
  SELECT a.attnum INTO v_ref_col
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'public.full_landed_costs'::regclass AND a.attname = 'item_uuid' AND NOT a.attisdropped;
  IF v_col IS NULL OR v_ref_col IS NULL THEN
    RAISE EXCEPTION 'sales_link self-check (a): recipe_item_uuid or item_uuid column not found';
  END IF;

  -- (a) exactly one fk_sl_recipe with the planned definition.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.sales_ledger'::regclass AND c.conname = 'fk_sl_recipe';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'sales_link self-check (a): % constraints named fk_sl_recipe on sales_ledger, expected 1', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.sales_ledger'::regclass
    AND c.conname = 'fk_sl_recipe'
    AND c.contype = 'f'
    AND c.confrelid = 'public.full_landed_costs'::regclass
    AND c.conkey = ARRAY[v_col]::int2[]
    AND c.confkey = ARRAY[v_ref_col]::int2[]
    AND c.confdeltype = 'r'
    AND c.confupdtype = 'a'
    AND c.confmatchtype = 's'
    AND NOT c.condeferrable
    AND NOT c.condeferred
    AND c.convalidated;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'sales_link self-check (a): fk_sl_recipe does not have the planned columns, rules or flags';
  END IF;

  -- (b) the other ten links into full_landed_costs still cascade, unchanged; nothing else refuses.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.contype = 'f'
    AND c.confrelid = 'public.full_landed_costs'::regclass
    AND c.conname IN ('fk_sa_recipe', 'fk_pack_sop_recipe', 'fk_recipes_product', 'fk_recipes_filament', 'fk_wo_product',
                      'fk_label_product', 'fk_prod_sop_product', 'fk_pq_part', 'fk_inv_consumption_item', 'fk_inv_adj_item')
    AND c.confdeltype = 'c'
    AND c.confupdtype = 'a'
    AND NOT c.condeferrable
    AND c.convalidated;
  IF v_n <> 10 THEN
    RAISE EXCEPTION 'sales_link self-check (b): % of the ten other links into full_landed_costs still cascade, expected 10', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass;
  IF v_n <> 11 THEN
    RAISE EXCEPTION 'sales_link self-check (b): % links into full_landed_costs, expected 11', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass AND c.confdeltype <> 'c';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'sales_link self-check (b): % links into full_landed_costs do not cascade, expected only fk_sl_recipe', v_n;
  END IF;

  SELECT count(*),
         md5(coalesce(string_agg(c.conrelid::regclass::text || '|' || c.conname || '|' || pg_catalog.pg_get_constraintdef(c.oid), '#' ORDER BY c.conrelid::regclass::text, c.conname), ''))
  INTO v_fk_count, v_fk_md5
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public' AND c.contype = 'f'
    AND NOT (c.conrelid = 'public.sales_ledger'::regclass AND c.conname = 'fk_sl_recipe');
  IF v_fk_count <> current_setting('neogleamz_slr.fk_count')::bigint
     OR v_fk_md5 <> current_setting('neogleamz_slr.fk_md5') THEN
    RAISE EXCEPTION 'sales_link self-check (b): other foreign keys changed';
  END IF;

  -- (c) row counts unchanged.
  FOR r IN
    SELECT x.rel FROM (
      SELECT DISTINCT c.conrelid::regclass AS rel
      FROM pg_catalog.pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass
      UNION
      SELECT 'public.full_landed_costs'::regclass
    ) x
    ORDER BY x.rel::text
  LOOP
    EXECUTE format('SELECT count(*) FROM %s', r.rel) INTO v_n;
    v_counts := v_counts || r.rel::text || '=' || v_n::text || ';';
  END LOOP;
  IF v_counts <> current_setting('neogleamz_slr.counts') THEN
    RAISE EXCEPTION 'sales_link self-check (c): row counts changed (now %, before %)', v_counts, current_setting('neogleamz_slr.counts');
  END IF;

  -- (d) rules, row-security settings, table rights and routine rights unchanged.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_pol_count, v_pol_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_pol_count <> current_setting('neogleamz_slr.pol_count')::bigint
     OR v_pol_md5 <> current_setting('neogleamz_slr.pol_md5') THEN
    RAISE EXCEPTION 'sales_link self-check (d): rules changed';
  END IF;

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');
  IF v_rls_md5 <> current_setting('neogleamz_slr.rls_md5') THEN
    RAISE EXCEPTION 'sales_link self-check (d): row-security settings changed';
  END IF;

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

  IF v_rights_md5 <> current_setting('neogleamz_slr.rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_slr.rights_counts') THEN
    RAISE EXCEPTION 'sales_link self-check (d): table rights changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_routine_acl_md5 <> current_setting('neogleamz_slr.routine_acl_md5') THEN
    RAISE EXCEPTION 'sales_link self-check (d): routine rights changed';
  END IF;
END
$slr_check$;

-- 6. Built-in proof: a recipe that has sales rows cannot be deleted.
DO $slr_proof$
DECLARE
  r record;
  v_n bigint;
  v_counts text := '';
  v_uuid uuid;
BEGIN
  SELECT s.recipe_item_uuid INTO v_uuid
  FROM public.sales_ledger s
  JOIN public.full_landed_costs f ON f.item_uuid = s.recipe_item_uuid
  ORDER BY s.recipe_item_uuid
  LIMIT 1;

  IF v_uuid IS NULL THEN
    RAISE NOTICE 'sales_link proof skipped: no recipe has sales rows (the catalog self-check above still applies)';
  ELSE
    BEGIN
      DELETE FROM public.full_landed_costs WHERE item_uuid = v_uuid;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      -- Not refused: raise an ordinary error. It is not caught below, so the whole transaction
      -- (including any cascade the delete caused) is rolled back and nothing is applied.
      -- (0 rows means the row was not visible to this role; that also cancels, safely.)
      RAISE EXCEPTION 'sales_link proof failed: a recipe with sales rows was not refused (% rows affected); nothing applied', v_n;
    EXCEPTION
      WHEN foreign_key_violation THEN
        RAISE NOTICE 'sales_link proof passed: deleting a recipe with sales rows was refused (23503)';
    END;
  END IF;

  -- Row counts are still exactly the before-record.
  FOR r IN
    SELECT x.rel FROM (
      SELECT DISTINCT c.conrelid::regclass AS rel
      FROM pg_catalog.pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass
      UNION
      SELECT 'public.full_landed_costs'::regclass
    ) x
    ORDER BY x.rel::text
  LOOP
    EXECUTE format('SELECT count(*) FROM %s', r.rel) INTO v_n;
    v_counts := v_counts || r.rel::text || '=' || v_n::text || ';';
  END LOOP;
  IF v_counts <> current_setting('neogleamz_slr.counts') THEN
    RAISE EXCEPTION 'sales_link proof: row counts changed (now %, before %)', v_counts, current_setting('neogleamz_slr.counts');
  END IF;
END
$slr_proof$;

COMMIT;
