-- feat/profit-forensicz-phase-3 Batch 1 of 5: the order header table (one row per order).
-- Plan:     docs/plans/feat-profit-forensicz-phase-3-pass1.md (Database Changes, Step 2)
-- Rollback: docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql (Section A drops this table)
-- Date:     2026-12-28
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261228150000_create_sales_orders.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--
-- Scope (website objects only; no SK8Lytz phone app object, no routine, no sign-up path):
--   public.sales_orders  new table, row security on, one admin-only rule, no rights for the logged-out role
--   public.sales_ledger  READ ONLY (row count, rules and rights recorded before and compared after)
--   public.is_admin()    existing admin check routine, used by the new rule, not changed
--
-- Why: order-level money (shipping charged, tax collected, refund, refunded tax) is copied onto every line of
-- an order in sales_ledger, and the copies do not always agree. This table holds those values once per order.
-- In Batch 1 nothing reads it yet, so no number on any screen can change. The backfill that fills it is the
-- next file (20261228150100_backfill_sales_orders.sql).
--
-- Additive and safe for the old code: the current client and webhook never read or write this table, and no
-- existing table, rule, right or routine changes. No foreign key to sales_ledger: an order can exist in the
-- ledger before its header, and a header must never block a ledger write.
--
-- ORDERING: take a FULL SQL BACKUP (the NEXUZ full backup) right before applying. From the moment this table
-- exists until the Batch 1 client that adds sales_orders to the backup list ships, the live site's full backup
-- export stops safely on an unlisted table (exports nothing). Apply the backfill file right after this one. The
-- shopify-webhook version that writes this table deploys only after this file is applied (end of /ship-it).
--
-- Statements, in order (one transaction; the schema reload follows COMMIT):
--   1. Before-record in transaction-local settings: sales_ledger row count, rules and rights; every rule
--      outside the new table; row-security settings; table rights; routine rights.
--   2. public.sales_orders: id, order_id (unique, 1-64 chars), sale_date, source, five money columns
--      (numeric(12,2), NOT NULL, default 0, 0 to 10,000,000), refunded_tax (NULL = unknown, same range),
--      ship_province and ship_country (raw text, at most 64 chars), written_by (backfill / webhook /
--      csv_import), created_at, updated_at (set explicitly by the writers; no trigger).
--   3. Index on sale_date (range reads in Batch 4). The unique constraint provides the order_id index.
--   4. Comments on the table and the columns whose meaning is not obvious.
--   5. Row security on; one rule sales_orders_admin_all FOR ALL TO authenticated, admin check on both sides.
--   6. Rights: none for the logged-out role or PUBLIC; SELECT/INSERT/UPDATE/DELETE for authenticated;
--      everything for service_role (the webhook).
--   7. Self-check: any surprise raises and cancels the whole transaction.
--   8. After COMMIT: NOTIFY pgrst, 'reload schema' (so the API knows the new table).
--
-- Idempotent: CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, rule dropped then re-created, rights
-- reset then granted. The self-check re-proves the whole shape on every run.
--
-- VERIFY AFTER APPLYING (read-only; expect 15 column rows, true, 1 rule row, false, NULL):
--   SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable, column_default
--     FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'sales_orders' ORDER BY ordinal_position;
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_orders'::regclass;
--   SELECT policyname, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_orders';
--   SELECT has_table_privilege('anon', 'public.sales_orders', 'SELECT') AS anon_select;
--   SELECT to_regclass('public.v_profit_journal');
--   SELECT policyname, roles, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sales_ledger';

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 7).
DO $pf3_before$
DECLARE
  v_ledger_rows bigint;
  v_ledger_rules_md5 text;
  v_ledger_acl text;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
BEGIN
  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;

  -- The sales_ledger rule set and rights list on their own (named in the self-check messages).
  SELECT md5(coalesce(string_agg(concat_ws('|', p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.policyname), ''))
  INTO v_ledger_rules_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'sales_ledger';

  SELECT coalesce(c.relacl::text, '') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
  INTO v_ledger_acl
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'public.sales_ledger'::regclass;

  -- Every rule except the ones on the new table (includes the whole sales_ledger rule set).
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename <> 'sales_orders';

  -- Row-security setting of every public table except the new one.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND c.relname <> 'sales_orders';

  -- Rights list of every public relation except the new table and its indexes.
  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT LIKE 'sales\_orders%';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND c.relname <> 'sales_orders'
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  PERFORM pg_catalog.set_config('neogleamz_pf3.ledger_rows', v_ledger_rows::text, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.ledger_rules_md5', v_ledger_rules_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.ledger_acl', v_ledger_acl, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.outside_count', v_outside_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.outside_md5', v_outside_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_pf3.routine_acl_md5', v_routine_acl_md5, true);
END
$pf3_before$;

-- 2. The order header table.
CREATE TABLE IF NOT EXISTS public.sales_orders (
  id                  uuid          NOT NULL DEFAULT gen_random_uuid(),
  order_id            text          NOT NULL,
  sale_date           date,
  source              text,
  shipping_collected  numeric(12,2) NOT NULL DEFAULT 0,
  tax_collected       numeric(12,2) NOT NULL DEFAULT 0,
  order_total         numeric(12,2) NOT NULL DEFAULT 0,
  outstanding_balance numeric(12,2) NOT NULL DEFAULT 0,
  refunded_amount     numeric(12,2) NOT NULL DEFAULT 0,
  refunded_tax        numeric(12,2),
  ship_province       text,
  ship_country        text,
  written_by          text          NOT NULL,
  created_at          timestamptz   NOT NULL DEFAULT now(),
  updated_at          timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT sales_orders_pkey PRIMARY KEY (id),
  CONSTRAINT sales_orders_order_id_key UNIQUE (order_id),
  CONSTRAINT sales_orders_order_id_length_check CHECK (char_length(order_id) BETWEEN 1 AND 64),
  CONSTRAINT sales_orders_shipping_collected_check CHECK (shipping_collected BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_tax_collected_check CHECK (tax_collected BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_order_total_check CHECK (order_total BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_outstanding_balance_check CHECK (outstanding_balance BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_refunded_amount_check CHECK (refunded_amount BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_refunded_tax_check CHECK (refunded_tax IS NULL OR refunded_tax BETWEEN 0 AND 10000000),
  CONSTRAINT sales_orders_ship_province_length_check CHECK (ship_province IS NULL OR char_length(ship_province) <= 64),
  CONSTRAINT sales_orders_ship_country_length_check CHECK (ship_country IS NULL OR char_length(ship_country) <= 64),
  CONSTRAINT sales_orders_written_by_check CHECK (written_by IN ('backfill', 'webhook', 'csv_import'))
);

-- 3. Range reads by sale date (Batch 4). order_id is indexed by its unique constraint.
CREATE INDEX IF NOT EXISTS sales_orders_sale_date_idx ON public.sales_orders (sale_date);

-- 4. Meaning of the table and of the columns that are not self-explanatory.
COMMENT ON TABLE public.sales_orders IS
  'One row per order: order-level money (shipping charged, tax collected, order total, outstanding balance, refund, refunded tax) stored once instead of copied onto every sales_ledger line. order_id is the same text as sales_ledger.order_id. Admin accounts only. Nothing reads it in PROFIT FORENSICZ Phase 3 Batch 1; the profit engine reads it from Batch 2, with the lines as fallback.';

COMMENT ON COLUMN public.sales_orders.refunded_tax IS
  'Exact sales tax refunded on the order. NULL = unknown (the profit engine keeps its pro-rata estimate); 0 = captured, no tax refunded.';

COMMENT ON COLUMN public.sales_orders.ship_province IS
  'Ship-to province or state as stored on the ledger lines (raw text, at most 64 characters). NULL = not recorded.';

COMMENT ON COLUMN public.sales_orders.ship_country IS
  'Ship-to country as stored on the ledger lines (raw text, at most 64 characters). NULL = not recorded.';

COMMENT ON COLUMN public.sales_orders.written_by IS
  'Last writer of the row: backfill (copied from sales_ledger by migration 20261228150100), webhook (shopify-webhook) or csv_import (the Hub CSV import). A backfill re-run refreshes only backfill rows.';

COMMENT ON COLUMN public.sales_orders.updated_at IS
  'Set explicitly by every writer (no trigger).';

-- 5. Row security and the one admin-only rule (same shape as sales_ledger_admin_all).
ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_orders_admin_all ON public.sales_orders;
CREATE POLICY sales_orders_admin_all ON public.sales_orders AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- 6. Start from nothing for every app role, then grant only what the rule needs (no TRUNCATE,
-- REFERENCES, TRIGGER or MAINTAIN for the logged-in role). The webhook uses the service role.
REVOKE ALL ON TABLE public.sales_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_orders TO authenticated;
GRANT ALL ON TABLE public.sales_orders TO service_role;

-- 7. Self-check: any failure raises and cancels the whole transaction.
DO $pf3_check$
DECLARE
  v_n bigint;
  v_ledger_rows bigint;
  v_ledger_rules_md5 text;
  v_ledger_acl text;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
  v_admin_fn regprocedure := pg_catalog.to_regprocedure('public.is_admin()');
  v_rel oid := pg_catalog.to_regclass('public.sales_orders');
  -- The admin condition as the catalog prints it (with or without the schema name).
  v_admin_a text := '( SELECT is_admin() AS is_admin)';
  v_admin_b text := '( SELECT public.is_admin() AS is_admin)';
  v_priv text;
BEGIN
  -- (a) the table exists with exactly the fifteen planned columns, types, null settings and defaults.
  IF v_rel IS NULL THEN
    RAISE EXCEPTION 'create_sales_orders self-check (a): sales_orders does not exist';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  JOIN (VALUES
      ('id', 'uuid', true, true),
      ('order_id', 'text', true, false),
      ('sale_date', 'date', false, false),
      ('source', 'text', false, false),
      ('shipping_collected', 'numeric(12,2)', true, true),
      ('tax_collected', 'numeric(12,2)', true, true),
      ('order_total', 'numeric(12,2)', true, true),
      ('outstanding_balance', 'numeric(12,2)', true, true),
      ('refunded_amount', 'numeric(12,2)', true, true),
      ('refunded_tax', 'numeric(12,2)', false, false),
      ('ship_province', 'text', false, false),
      ('ship_country', 'text', false, false),
      ('written_by', 'text', true, false),
      ('created_at', 'timestamp with time zone', true, true),
      ('updated_at', 'timestamp with time zone', true, true)
    ) AS e(col, typ, req, def)
    ON a.attname = e.col
  WHERE a.attrelid = v_rel AND a.attnum > 0 AND NOT a.attisdropped
    AND pg_catalog.format_type(a.atttypid, a.atttypmod) = e.typ
    AND a.attnotnull = e.req
    AND a.atthasdef = e.def;
  IF v_n <> 15 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (a): % of 15 sales_orders columns have the planned type, null setting and default', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = v_rel AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_n <> 15 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (a): sales_orders has % columns, expected 15', v_n;
  END IF;

  -- (b) keys, checks and indexes: primary key + unique order_id, ten validated checks, no foreign key,
  -- the written_by list, and the sale_date index.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype IN ('p', 'u');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): sales_orders has % key constraints, expected 2', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype = 'u' AND k.conname = 'sales_orders_order_id_key'
    AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_catalog.pg_attribute a WHERE a.attrelid = v_rel AND a.attname = 'order_id')]::int2[];
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): the unique constraint on order_id is missing';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype = 'c' AND k.convalidated;
  IF v_n <> 10 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): sales_orders has % validated check constraints, expected 10', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype = 'f';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): sales_orders has % foreign keys, expected none', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.conname = 'sales_orders_written_by_check'
    AND pg_catalog.pg_get_constraintdef(k.oid) LIKE '%''backfill''%'
    AND pg_catalog.pg_get_constraintdef(k.oid) LIKE '%''webhook''%'
    AND pg_catalog.pg_get_constraintdef(k.oid) LIKE '%''csv_import''%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): the written_by check does not carry the planned list';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_indexes i
  WHERE i.schemaname = 'public' AND i.tablename = 'sales_orders'
    AND i.indexname IN ('sales_orders_pkey', 'sales_orders_order_id_key', 'sales_orders_sale_date_idx');
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (b): % of 3 planned indexes exist on sales_orders', v_n;
  END IF;

  -- (c) row security on; exactly one rule with the planned shape.
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = v_rel) THEN
    RAISE EXCEPTION 'create_sales_orders self-check (c): row security is off on sales_orders';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'sales_orders';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (c): sales_orders carries % rules, expected exactly 1', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename = 'sales_orders'
    AND p.policyname = 'sales_orders_admin_all'
    AND p.permissive = 'PERMISSIVE'
    AND p.cmd = 'ALL'
    AND p.roles = ARRAY['authenticated']::name[]
    AND p.qual IN (v_admin_a, v_admin_b)
    AND p.with_check IN (v_admin_a, v_admin_b);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (c): the sales_orders rule does not have the planned role, command or admin condition';
  END IF;

  -- (d) rights: nothing for the logged-out role or PUBLIC; the four plain rights for the logged-in role
  -- and nothing else; the service role can read and write.
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
    IF pg_catalog.has_table_privilege('anon', v_rel, v_priv) THEN
      RAISE EXCEPTION 'create_sales_orders self-check (d): the logged-out role holds % on sales_orders', v_priv;
    END IF;
    IF pg_catalog.has_table_privilege('public', v_rel, v_priv) THEN
      RAISE EXCEPTION 'create_sales_orders self-check (d): PUBLIC holds % on sales_orders', v_priv;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) AS x
  WHERE c.oid = v_rel AND x.grantee = 0;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (d): PUBLIC appears in the sales_orders rights list';
  END IF;

  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT pg_catalog.has_table_privilege('authenticated', v_rel, v_priv) THEN
      RAISE EXCEPTION 'create_sales_orders self-check (d): the logged-in role lacks % on sales_orders', v_priv;
    END IF;
    IF NOT pg_catalog.has_table_privilege('service_role', v_rel, v_priv) THEN
      RAISE EXCEPTION 'create_sales_orders self-check (d): the service role lacks % on sales_orders', v_priv;
    END IF;
  END LOOP;
  FOREACH v_priv IN ARRAY ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
    IF pg_catalog.has_table_privilege('authenticated', v_rel, v_priv) THEN
      RAISE EXCEPTION 'create_sales_orders self-check (d): the logged-in role holds % on sales_orders', v_priv;
    END IF;
  END LOOP;

  -- (e) sales_ledger untouched: row count, its rules, its rights and row-security setting.
  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;
  IF v_ledger_rows <> current_setting('neogleamz_pf3.ledger_rows')::bigint THEN
    RAISE EXCEPTION 'create_sales_orders self-check (e): sales_ledger row count is %, expected %', v_ledger_rows, current_setting('neogleamz_pf3.ledger_rows');
  END IF;

  SELECT md5(coalesce(string_agg(concat_ws('|', p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.policyname), ''))
  INTO v_ledger_rules_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'sales_ledger';
  IF v_ledger_rules_md5 <> current_setting('neogleamz_pf3.ledger_rules_md5') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (e): sales_ledger rules changed';
  END IF;

  SELECT coalesce(c.relacl::text, '') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
  INTO v_ledger_acl
  FROM pg_catalog.pg_class c
  WHERE c.oid = 'public.sales_ledger'::regclass;
  IF v_ledger_acl <> current_setting('neogleamz_pf3.ledger_acl') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (e): sales_ledger rights changed';
  END IF;

  -- (f) nothing else moved: every other rule, the row-security settings, table rights and routine rights.
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename <> 'sales_orders';
  IF v_outside_count <> current_setting('neogleamz_pf3.outside_count')::bigint
     OR v_outside_md5 <> current_setting('neogleamz_pf3.outside_md5') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): rules on tables other than sales_orders changed';
  END IF;

  -- Total rule count: before-count plus exactly the one new rule.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_n <> current_setting('neogleamz_pf3.outside_count')::bigint + 1 THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): total rule count is %, expected before-count plus 1', v_n;
  END IF;

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND c.relname <> 'sales_orders';
  IF v_rls_md5 <> current_setting('neogleamz_pf3.rls_md5') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): row-security settings of other tables changed';
  END IF;

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT LIKE 'sales\_orders%';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND c.relname <> 'sales_orders'
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  IF v_rights_md5 <> current_setting('neogleamz_pf3.rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_pf3.rights_counts') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): table rights on other relations changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_routine_acl_md5 <> current_setting('neogleamz_pf3.routine_acl_md5') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): routine rights changed';
  END IF;

  -- The admin check routine still exists with the expected rights.
  IF v_admin_fn IS NULL
     OR NOT pg_catalog.has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_admin_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'create_sales_orders self-check (f): admin check rights changed';
  END IF;
END
$pf3_check$;

COMMIT;

-- 8. Tell the API about the new table.
NOTIFY pgrst, 'reload schema';
