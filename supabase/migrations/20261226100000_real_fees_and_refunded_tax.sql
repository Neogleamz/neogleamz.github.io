-- feat/profit-numbers-fix Batch 2 of 4: real fee source, exact refunded tax, per-channel fee rate table.
-- Plan:     docs/plans/feat-profit-numbers-fix-pass2.md
-- Rollback: docs/plans/feat-profit-numbers-fix_ROLLBACK.sql
-- Date:     2026-12-26
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--
-- Scope (website objects only; no SK8Lytz phone-app object, no function, no sign-up path):
--   public.sales_ledger      two new OPTIONAL columns (no default, no data written, no table rewrite)
--   public.channel_fee_rates new small table, row security on, one admin-only rule, five seed rows
--
-- Additive and safe for the old code: the previous client reads select('*') and ignores unknown
-- columns, and never writes the two new columns. No existing sales_ledger row changes. The seed
-- rows equal today's engine constants (web 2.9% + 0.30, eBay 23.88% + 0, Etsy and TikTok like web,
-- manual 0), so no profit number moves.
--
-- ORDERING: apply this BEFORE the client that lists channel_fee_rates in the backup list ships, and
-- take a FULL SQL BACKUP right before applying (the live site's backup export stops safely, exporting
-- nothing, from the moment the new table exists until that client ships). The webhook version that
-- writes fee_source / refunded_tax deploys only after this file is applied.
--
-- Statements, in order (one transaction):
--   1. Before-record in transaction-local settings (sales_ledger row count, every rule outside the
--      new table, row-security settings, table rights, routine rights).
--   2. sales_ledger.fee_source text (nullable) + CHECK sales_ledger_fee_source_check
--      (NULL, estimated, shopify_order_tx, shopify_balance_tx, channel_report). NULL = estimated.
--      The CHECK is dropped and re-added so the list can be widened by re-running an edited copy.
--   3. sales_ledger.refunded_tax numeric(10,2) (nullable). NULL = unknown (engine uses its pro-rata
--      estimate), 0 = captured, none.
--   4. channel_fee_rates: id, channel, pct_rate, flat_fee, effective_from, note, created_at,
--      created_by; UNIQUE (channel, effective_from); value checks.
--   5. Five seed rows dated 2000-01-01 (ON CONFLICT DO NOTHING).
--   6. Row security on, one admin-only rule for authenticated, rights: none for the logged-out role
--      or PUBLIC; SELECT/INSERT/UPDATE/DELETE for authenticated; everything for service_role.
--   7. Self-check: any surprise raises and cancels the whole transaction.
--   8. After COMMIT: NOTIFY pgrst, 'reload schema' (so the API knows the new columns and table).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS, ON CONFLICT DO NOTHING, rule
-- dropped then re-created.
--
-- VERIFY AFTER APPLYING (read-only; expect 2 column rows, 1 constraint row, 0 violators, 5 seed rows):
--   SELECT column_name, data_type, is_nullable, column_default
--     FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'sales_ledger' AND column_name IN ('fee_source', 'refunded_tax');
--   SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conrelid = 'public.sales_ledger'::regclass AND conname = 'sales_ledger_fee_source_check';
--   SELECT count(*) AS violators FROM public.sales_ledger
--    WHERE fee_source IS NOT NULL AND fee_source NOT IN ('estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report');
--   SELECT count(*) AS rows_with_new_values FROM public.sales_ledger WHERE fee_source IS NOT NULL OR refunded_tax IS NOT NULL;
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.channel_fee_rates'::regclass;
--   SELECT policyname, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'channel_fee_rates';
--   SELECT has_table_privilege('anon', 'public.channel_fee_rates', 'SELECT') AS anon_select;
--   SELECT channel, pct_rate, flat_fee, effective_from FROM public.channel_fee_rates ORDER BY channel;

BEGIN;

-- 1. Before-record (transaction-local settings, read by the self-check in step 7).
DO $cfr_before$
DECLARE
  v_ledger_rows bigint;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
BEGIN
  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;

  -- Every rule except the ones on the new table (includes the whole sales_ledger rule set).
  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename <> 'channel_fee_rates';

  -- Row-security setting of every public table except the new one.
  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND c.relname <> 'channel_fee_rates';

  -- Rights list of every public relation except the new table and its indexes.
  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT LIKE 'channel\_fee\_rates%';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND c.relname <> 'channel_fee_rates'
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';

  PERFORM pg_catalog.set_config('neogleamz_cfr.ledger_rows', v_ledger_rows::text, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.outside_count', v_outside_count::text, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.outside_md5', v_outside_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.rls_md5', v_rls_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.rights_md5', v_rights_md5, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.rights_counts', v_rights_counts, true);
  PERFORM pg_catalog.set_config('neogleamz_cfr.routine_acl_md5', v_routine_acl_md5, true);
END
$cfr_before$;

-- 2. sales_ledger.fee_source: where the stored processing fee came from (NULL = estimated).
ALTER TABLE public.sales_ledger
  ADD COLUMN IF NOT EXISTS fee_source text;

ALTER TABLE public.sales_ledger
  DROP CONSTRAINT IF EXISTS sales_ledger_fee_source_check;

ALTER TABLE public.sales_ledger
  ADD CONSTRAINT sales_ledger_fee_source_check
  CHECK (fee_source IS NULL OR fee_source IN ('estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report'));

COMMENT ON COLUMN public.sales_ledger.fee_source IS
  'Origin of transaction_fees. One of: shopify_order_tx, shopify_balance_tx, channel_report (real, from a payment record; protected from estimates) or estimated. NULL = estimated / unknown (every row written before this column existed).';

-- 3. sales_ledger.refunded_tax: the exact sales tax refunded on the order (NULL = unknown).
ALTER TABLE public.sales_ledger
  ADD COLUMN IF NOT EXISTS refunded_tax numeric(10,2);

COMMENT ON COLUMN public.sales_ledger.refunded_tax IS
  'Exact sales tax refunded on the order. NULL = unknown / not captured (the profit engine uses its pro-rata estimate); 0 = captured, no tax refunded.';

-- 4. channel_fee_rates: dated percent + flat fee per sales channel.
CREATE TABLE IF NOT EXISTS public.channel_fee_rates (
  id             uuid          NOT NULL DEFAULT gen_random_uuid(),
  channel        text          NOT NULL,
  pct_rate       numeric(7,5)  NOT NULL,
  flat_fee       numeric(10,2) NOT NULL DEFAULT 0,
  effective_from date          NOT NULL,
  note           text,
  created_at     timestamptz   NOT NULL DEFAULT now(),
  created_by     uuid          DEFAULT auth.uid(),
  CONSTRAINT channel_fee_rates_pkey PRIMARY KEY (id),
  CONSTRAINT channel_fee_rates_channel_effective_from_key UNIQUE (channel, effective_from),
  CONSTRAINT channel_fee_rates_channel_check CHECK (channel IN ('web', 'ebay', 'etsy', 'tiktok', 'manual')),
  CONSTRAINT channel_fee_rates_pct_rate_check CHECK (pct_rate >= 0 AND pct_rate <= 1),
  CONSTRAINT channel_fee_rates_flat_fee_check CHECK (flat_fee >= 0)
);

COMMENT ON TABLE public.channel_fee_rates IS
  'Dated processing-fee rate per sales channel for the profit engine: fee = amount x pct_rate + flat_fee. The latest row dated on or before the sale date wins. Admin accounts only.';

-- 5. Seed rows equal to today's engine constants, so no number moves.
INSERT INTO public.channel_fee_rates (channel, pct_rate, flat_fee, effective_from, note) VALUES
  ('web',    0.02900, 0.30, DATE '2000-01-01', 'seed = engine constant, placeholder'),
  ('ebay',   0.23880, 0.00, DATE '2000-01-01', 'seed = engine constant, placeholder'),
  ('etsy',   0.02900, 0.30, DATE '2000-01-01', 'seed = engine constant, placeholder'),
  ('tiktok', 0.02900, 0.30, DATE '2000-01-01', 'seed = engine constant, placeholder'),
  ('manual', 0.00000, 0.00, DATE '2000-01-01', 'seed = engine constant, placeholder')
ON CONFLICT (channel, effective_from) DO NOTHING;

-- 6. Row security, the one admin-only rule, and table rights.
ALTER TABLE public.channel_fee_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS channel_fee_rates_admin_all ON public.channel_fee_rates;
CREATE POLICY channel_fee_rates_admin_all ON public.channel_fee_rates AS PERMISSIVE FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));

-- Start from nothing for every app role, then grant only what the rule needs (no TRUNCATE,
-- REFERENCES, TRIGGER or MAINTAIN for the app roles).
REVOKE ALL ON TABLE public.channel_fee_rates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.channel_fee_rates TO authenticated;
GRANT ALL ON TABLE public.channel_fee_rates TO service_role;

-- 7. Self-check: any failure raises and cancels the whole transaction.
DO $cfr_check$
DECLARE
  v_n bigint;
  v_ledger_rows bigint;
  v_outside_count bigint;
  v_outside_md5 text;
  v_rls_md5 text;
  v_rights_md5 text;
  v_rights_counts text;
  v_routine_acl_md5 text;
  v_admin_fn regprocedure := pg_catalog.to_regprocedure('public.is_admin()');
  v_rel oid := pg_catalog.to_regclass('public.channel_fee_rates');
  -- The admin condition as the catalog prints it (with or without the schema name).
  v_admin_a text := '( SELECT is_admin() AS is_admin)';
  v_admin_b text := '( SELECT public.is_admin() AS is_admin)';
  v_priv text;
BEGIN
  -- (a) sales_ledger.fee_source: text, nullable, no default.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'public.sales_ledger'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    AND a.attname = 'fee_source'
    AND pg_catalog.format_type(a.atttypid, a.atttypmod) = 'text'
    AND NOT a.attnotnull AND NOT a.atthasdef;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'real_fees self-check (a): sales_ledger.fee_source is missing or not nullable text without a default';
  END IF;

  -- (a) sales_ledger.refunded_tax: numeric(10,2), nullable, no default.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = 'public.sales_ledger'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    AND a.attname = 'refunded_tax'
    AND pg_catalog.format_type(a.atttypid, a.atttypmod) = 'numeric(10,2)'
    AND NOT a.attnotnull AND NOT a.atthasdef;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'real_fees self-check (a): sales_ledger.refunded_tax is missing or not nullable numeric(10,2) without a default';
  END IF;

  -- (b) the fee_source CHECK exists, is validated, and no row violates it.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = 'public.sales_ledger'::regclass
    AND k.conname = 'sales_ledger_fee_source_check'
    AND k.contype = 'c'
    AND k.convalidated;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'real_fees self-check (b): sales_ledger_fee_source_check is missing or not validated';
  END IF;

  SELECT count(*) INTO v_n
  FROM public.sales_ledger
  WHERE fee_source IS NOT NULL
    AND fee_source NOT IN ('estimated', 'shopify_order_tx', 'shopify_balance_tx', 'channel_report');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'real_fees self-check (b): % sales_ledger rows violate the fee_source list', v_n;
  END IF;

  -- (c) channel_fee_rates: the eight planned columns with their types and null settings.
  IF v_rel IS NULL THEN
    RAISE EXCEPTION 'real_fees self-check (c): channel_fee_rates does not exist';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  JOIN (VALUES
      ('id', 'uuid', true),
      ('channel', 'text', true),
      ('pct_rate', 'numeric(7,5)', true),
      ('flat_fee', 'numeric(10,2)', true),
      ('effective_from', 'date', true),
      ('note', 'text', false),
      ('created_at', 'timestamp with time zone', true),
      ('created_by', 'uuid', false)
    ) AS e(col, typ, req)
    ON a.attname = e.col
  WHERE a.attrelid = v_rel AND a.attnum > 0 AND NOT a.attisdropped
    AND pg_catalog.format_type(a.atttypid, a.atttypmod) = e.typ
    AND a.attnotnull = e.req;
  IF v_n <> 8 THEN
    RAISE EXCEPTION 'real_fees self-check (c): % of 8 channel_fee_rates columns have the planned type and null setting', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_attribute a
  WHERE a.attrelid = v_rel AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_n <> 8 THEN
    RAISE EXCEPTION 'real_fees self-check (c): channel_fee_rates has % columns, expected 8', v_n;
  END IF;

  -- (c) primary key, unique (channel, effective_from) and the three value checks.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype IN ('p', 'u');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'real_fees self-check (c): channel_fee_rates has % key constraints, expected 2', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint k
  WHERE k.conrelid = v_rel AND k.contype = 'c' AND k.convalidated;
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'real_fees self-check (c): channel_fee_rates has % check constraints, expected 3', v_n;
  END IF;

  -- (d) row security on; exactly one rule with the planned shape.
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = v_rel) THEN
    RAISE EXCEPTION 'real_fees self-check (d): row security is off on channel_fee_rates';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = 'channel_fee_rates';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'real_fees self-check (d): channel_fee_rates carries % rules, expected exactly 1', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename = 'channel_fee_rates'
    AND p.policyname = 'channel_fee_rates_admin_all'
    AND p.permissive = 'PERMISSIVE'
    AND p.cmd = 'ALL'
    AND p.roles = ARRAY['authenticated']::name[]
    AND p.qual IN (v_admin_a, v_admin_b)
    AND p.with_check IN (v_admin_a, v_admin_b);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'real_fees self-check (d): the channel_fee_rates rule does not have the planned role, command or admin condition';
  END IF;

  -- (e) rights: nothing for the logged-out role or PUBLIC; the four plain rights for the logged-in
  -- role and nothing else; the service role can read and write.
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
    IF pg_catalog.has_table_privilege('anon', v_rel, v_priv) THEN
      RAISE EXCEPTION 'real_fees self-check (e): the logged-out role holds % on channel_fee_rates', v_priv;
    END IF;
    IF pg_catalog.has_table_privilege('public', v_rel, v_priv) THEN
      RAISE EXCEPTION 'real_fees self-check (e): PUBLIC holds % on channel_fee_rates', v_priv;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) AS x
  WHERE c.oid = v_rel AND x.grantee = 0;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'real_fees self-check (e): PUBLIC appears in the channel_fee_rates rights list';
  END IF;

  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT pg_catalog.has_table_privilege('authenticated', v_rel, v_priv) THEN
      RAISE EXCEPTION 'real_fees self-check (e): the logged-in role lacks % on channel_fee_rates', v_priv;
    END IF;
    IF NOT pg_catalog.has_table_privilege('service_role', v_rel, v_priv) THEN
      RAISE EXCEPTION 'real_fees self-check (e): the service role lacks % on channel_fee_rates', v_priv;
    END IF;
  END LOOP;
  FOREACH v_priv IN ARRAY ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] LOOP
    IF pg_catalog.has_table_privilege('authenticated', v_rel, v_priv) THEN
      RAISE EXCEPTION 'real_fees self-check (e): the logged-in role holds % on channel_fee_rates', v_priv;
    END IF;
  END LOOP;

  -- (f) the five seed rows exist with exactly the planned values.
  SELECT count(*) INTO v_n
  FROM public.channel_fee_rates r
  WHERE r.effective_from = DATE '2000-01-01';
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'real_fees self-check (f): % rows dated 2000-01-01 on channel_fee_rates, expected 5', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM public.channel_fee_rates r
  JOIN (VALUES
      ('web',    0.029::numeric,  0.30::numeric),
      ('ebay',   0.2388::numeric, 0.00::numeric),
      ('etsy',   0.029::numeric,  0.30::numeric),
      ('tiktok', 0.029::numeric,  0.30::numeric),
      ('manual', 0::numeric,      0::numeric)
    ) AS e(ch, pct, flat)
    ON r.channel = e.ch AND r.pct_rate = e.pct AND r.flat_fee = e.flat
  WHERE r.effective_from = DATE '2000-01-01';
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'real_fees self-check (f): % of 5 seed rows carry the planned values', v_n;
  END IF;

  -- (g) nothing else moved: sales_ledger row count, every other rule, the row-security settings,
  -- table rights and routine rights.
  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;
  IF v_ledger_rows <> current_setting('neogleamz_cfr.ledger_rows')::bigint THEN
    RAISE EXCEPTION 'real_fees self-check (g): sales_ledger row count is %, expected %', v_ledger_rows, current_setting('neogleamz_cfr.ledger_rows');
  END IF;

  SELECT count(*),
         md5(coalesce(string_agg(concat_ws('|', p.tablename, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check), '#' ORDER BY p.tablename, p.policyname), ''))
  INTO v_outside_count, v_outside_md5
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename <> 'channel_fee_rates';
  IF v_outside_count <> current_setting('neogleamz_cfr.outside_count')::bigint
     OR v_outside_md5 <> current_setting('neogleamz_cfr.outside_md5') THEN
    RAISE EXCEPTION 'real_fees self-check (g): rules on tables other than channel_fee_rates changed';
  END IF;

  -- Total rule count: before-count plus exactly the one new rule.
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'public';
  IF v_n <> current_setting('neogleamz_cfr.outside_count')::bigint + 1 THEN
    RAISE EXCEPTION 'real_fees self-check (g): total rule count is %, expected before-count plus 1', v_n;
  END IF;

  SELECT md5(coalesce(string_agg(c.oid::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '#' ORDER BY c.oid), ''))
  INTO v_rls_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND c.relname <> 'channel_fee_rates';
  IF v_rls_md5 <> current_setting('neogleamz_cfr.rls_md5') THEN
    RAISE EXCEPTION 'real_fees self-check (g): row-security settings of other tables changed';
  END IF;

  SELECT md5(coalesce(string_agg(c.oid::text || '=' || coalesce(c.relacl::text, ''), '#' ORDER BY c.oid), ''))
  INTO v_rights_md5
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname NOT LIKE 'channel\_fee\_rates%';

  SELECT string_agg(x.role || ' ' || k.priv || '=' || (
           SELECT count(*) FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
             AND c.relname <> 'channel_fee_rates'
             AND pg_catalog.has_table_privilege(x.role, c.oid, k.priv))::text, ',' ORDER BY x.role, k.priv)
  INTO v_rights_counts
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS x(role)
  CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv);

  IF v_rights_md5 <> current_setting('neogleamz_cfr.rights_md5')
     OR v_rights_counts <> current_setting('neogleamz_cfr.rights_counts') THEN
    RAISE EXCEPTION 'real_fees self-check (g): table rights on other relations changed';
  END IF;

  SELECT md5(coalesce(string_agg(p.oid::text || '=' || coalesce(p.proacl::text, ''), '#' ORDER BY p.oid), ''))
  INTO v_routine_acl_md5
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public';
  IF v_routine_acl_md5 <> current_setting('neogleamz_cfr.routine_acl_md5') THEN
    RAISE EXCEPTION 'real_fees self-check (g): routine rights changed';
  END IF;

  -- The admin check function still exists and its rights match the before-record.
  IF v_admin_fn IS NULL
     OR NOT pg_catalog.has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', v_admin_fn, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v_admin_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'real_fees self-check (g): admin check rights changed';
  END IF;
END
$cfr_check$;

COMMIT;

-- 8. Tell the API about the new columns and table.
NOTIFY pgrst, 'reload schema';
