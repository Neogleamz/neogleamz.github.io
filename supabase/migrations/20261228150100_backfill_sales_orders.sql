-- feat/profit-forensicz-phase-3 Batch 1 of 5: fill the order header table from today's ledger lines.
-- Plan:     docs/plans/feat-profit-forensicz-phase-3-pass1.md (Database Changes "Backfill rule", Step 3)
-- Rollback: docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql (Section 0 removes only the rows this file
--           writes; Section A drops the whole table)
-- Date:     2026-12-28
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261228150100_backfill_sales_orders.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--
-- ORDERING: apply right after 20261228150000_create_sales_orders.sql (the pre-check below stops if the table
-- is missing or its row security is off).
--
-- Scope (website objects only; no SK8Lytz phone app object, no schema change, no sign-up path):
--   public.sales_ledger  READ ONLY
--   public.sales_orders  one row per distinct ledger order (84 at plan time), written_by = 'backfill'
--
-- Backfill rule = the profit engine's current order-level rule, so every header equals what the screens show
-- today and no number moves:
--   shipping_collected, tax_collected, order_total, outstanding_balance, refunded_amount:
--     the largest value across the order's lines, at least 0, rounded to cents
--     (ledger columns shipping, taxes, total, "Outstanding Balance", refunded_amount).
--   refunded_tax: the largest value >= 0 across the lines; NULL (unknown) when no line has one.
--   sale_date, source, ship_province, ship_country: the first non-empty value in line order
--     (line_item_id with blanks last, then id); text is trimmed and capped at 64 characters, like the
--     JavaScript header helper (deriveOrderHeaderFromRows) that the replay compares against.
--     Every line of an order carries the same value today; the self-check stops if that ever stops being true.
--
-- Idempotent: ON CONFLICT (order_id) refreshes a row only when it was written by the backfill, so a row the
-- webhook or the CSV import wrote is never overwritten. Re-running the file rebuilds backfill rows from the
-- current lines.
--
-- Statements, in order (one transaction; no schema change, so no NOTIFY pgrst):
--   1. Pre-check: the table exists with row security on; every ledger order id fits 1 to 64 characters;
--      record the ledger row count.
--   2. INSERT ... SELECT ... FROM public.sales_ledger GROUP BY order_id ON CONFLICT ... DO UPDATE ...
--      WHERE written_by = 'backfill'.
--   3. Self-check (raises and cancels everything unless): header rows equal distinct ledger orders, with no
--      order missing and no extra header; no order's lines disagree on sale date, source, province or
--      country; no header holds a negative value; every backfill row equals the per-order values recomputed
--      from the lines; the column sums equal the sums of the recomputed values; the ledger row count is
--      unchanged.
--
-- VERIFY AFTER APPLYING (read-only; expect 0 and zero rows):
--   select count(*) from (select distinct order_id from public.sales_ledger) l
--     full join public.sales_orders h using (order_id) where l.order_id is null or h.order_id is null;
--   select h.order_id from public.sales_orders h join (
--     select order_id,
--            round(greatest(0, max(shipping)), 2) s, round(greatest(0, max(taxes)), 2) t,
--            round(greatest(0, max(refunded_amount)), 2) r,
--            max(refunded_tax) filter (where refunded_tax >= 0) rt
--       from public.sales_ledger group by order_id) x using (order_id)
--    where h.shipping_collected is distinct from x.s or h.tax_collected is distinct from x.t
--       or h.refunded_amount is distinct from x.r or h.refunded_tax is distinct from x.rt;

BEGIN;

-- 1. Pre-check.
DO $pf3_bf_pre$
DECLARE
  v_n bigint;
  v_ledger_rows bigint;
BEGIN
  IF pg_catalog.to_regclass('public.sales_orders') IS NULL THEN
    RAISE EXCEPTION 'backfill_sales_orders pre-check: sales_orders does not exist; apply 20261228150000_create_sales_orders.sql first';
  END IF;

  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = pg_catalog.to_regclass('public.sales_orders')) THEN
    RAISE EXCEPTION 'backfill_sales_orders pre-check: row security is off on sales_orders; nothing is written';
  END IF;

  SELECT count(DISTINCT order_id) INTO v_n
  FROM public.sales_ledger
  WHERE char_length(order_id) NOT BETWEEN 1 AND 64;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'backfill_sales_orders pre-check: % ledger orders have an order id outside 1 to 64 characters', v_n;
  END IF;

  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;
  PERFORM pg_catalog.set_config('neogleamz_pf3bf.ledger_rows', v_ledger_rows::text, true);
END
$pf3_bf_pre$;

-- 2. One header per order. Lines are ranked in the engine's order (line_item_id: blanks last, all-digit ids by
-- length then value; then id) so "first non-empty" is deterministic.
INSERT INTO public.sales_orders AS h (
  order_id, sale_date, source,
  shipping_collected, tax_collected, order_total, outstanding_balance, refunded_amount,
  refunded_tax, ship_province, ship_country, written_by, created_at, updated_at
)
SELECT o.order_id,
       (array_agg(o.sale_date ORDER BY o.line_rank) FILTER (WHERE o.sale_date IS NOT NULL))[1],
       left(btrim((array_agg(o.source ORDER BY o.line_rank) FILTER (WHERE btrim(o.source) <> ''))[1]), 64),
       round(GREATEST(0, max(o.shipping)), 2),
       round(GREATEST(0, max(o.taxes)), 2),
       round(GREATEST(0, max(o.total)), 2),
       round(GREATEST(0, max(o.outstanding_balance)), 2),
       round(GREATEST(0, max(o.refunded_amount)), 2),
       round(max(o.refunded_tax) FILTER (WHERE o.refunded_tax >= 0), 2),
       left(btrim((array_agg(o.shipping_province ORDER BY o.line_rank) FILTER (WHERE btrim(o.shipping_province) <> ''))[1]), 64),
       left(btrim((array_agg(o.shipping_country ORDER BY o.line_rank) FILTER (WHERE btrim(o.shipping_country) <> ''))[1]), 64),
       'backfill',
       now(),
       now()
  FROM (
    SELECT l.order_id,
           l.sale_date,
           l."Source" AS source,
           l.shipping,
           l.taxes,
           l.total,
           l."Outstanding Balance" AS outstanding_balance,
           l.refunded_amount,
           l.refunded_tax,
           l.shipping_province,
           l.shipping_country,
           row_number() OVER (
             PARTITION BY l.order_id
             ORDER BY (coalesce(btrim(l.line_item_id), '') = ''),
                      CASE WHEN btrim(l.line_item_id) ~ '^[0-9]+$' THEN char_length(btrim(l.line_item_id)) ELSE 0 END,
                      btrim(l.line_item_id) COLLATE "C",
                      l.id::text COLLATE "C"
           ) AS line_rank
      FROM public.sales_ledger l
  ) o
 GROUP BY o.order_id
ON CONFLICT (order_id) DO UPDATE SET
       sale_date = EXCLUDED.sale_date,
       source = EXCLUDED.source,
       shipping_collected = EXCLUDED.shipping_collected,
       tax_collected = EXCLUDED.tax_collected,
       order_total = EXCLUDED.order_total,
       outstanding_balance = EXCLUDED.outstanding_balance,
       refunded_amount = EXCLUDED.refunded_amount,
       refunded_tax = EXCLUDED.refunded_tax,
       ship_province = EXCLUDED.ship_province,
       ship_country = EXCLUDED.ship_country,
       written_by = EXCLUDED.written_by,
       updated_at = EXCLUDED.updated_at
 WHERE h.written_by = 'backfill';

-- 3. Self-check: any failure raises and cancels the whole transaction (nothing is written).
DO $pf3_bf_check$
DECLARE
  v_orders bigint;
  v_headers bigint;
  v_backfill bigint;
  v_n bigint;
  v_other_drift bigint;
  v_ledger_rows bigint;
  v_sum_h numeric[];
  v_sum_x numeric[];
BEGIN
  -- (a) one header per distinct ledger order: same count, none missing, none extra.
  SELECT count(DISTINCT order_id) INTO v_orders FROM public.sales_ledger;
  SELECT count(*), count(*) FILTER (WHERE written_by = 'backfill') INTO v_headers, v_backfill FROM public.sales_orders;
  IF v_headers <> v_orders THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (a): % header rows, % distinct ledger orders', v_headers, v_orders;
  END IF;

  SELECT count(*) INTO v_n
  FROM (SELECT DISTINCT l.order_id FROM public.sales_ledger l) lo
  FULL JOIN public.sales_orders h ON h.order_id = lo.order_id
  WHERE lo.order_id IS NULL OR h.order_id IS NULL;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (a): % orders have no header or headers have no ledger order', v_n;
  END IF;

  -- (b) the rule's assumption: an order's lines never disagree on sale date, source, province or country.
  SELECT count(*) INTO v_n
  FROM (
    SELECT l.order_id
      FROM public.sales_ledger l
     GROUP BY l.order_id
    HAVING count(DISTINCT l.sale_date) > 1
        OR count(DISTINCT l."Source") FILTER (WHERE btrim(l."Source") <> '') > 1
        OR count(DISTINCT l.shipping_province) FILTER (WHERE btrim(l.shipping_province) <> '') > 1
        OR count(DISTINCT l.shipping_country) FILTER (WHERE btrim(l.shipping_country) <> '') > 1
  ) d;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (b): % orders have lines that disagree on sale date, source, province or country; stop and ask the owner', v_n;
  END IF;

  -- (c) no header holds a negative value.
  SELECT count(*) INTO v_n
  FROM public.sales_orders h
  WHERE h.shipping_collected < 0 OR h.tax_collected < 0 OR h.order_total < 0
     OR h.outstanding_balance < 0 OR h.refunded_amount < 0 OR h.refunded_tax < 0;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (c): % header rows hold a negative value', v_n;
  END IF;

  -- (d) every backfill row equals the per-order values recomputed from the lines (cent resolution).
  SELECT count(*) INTO v_n
  FROM public.sales_orders h
  JOIN (
    SELECT l.order_id,
           round(GREATEST(0, max(l.shipping)), 2) AS s,
           round(GREATEST(0, max(l.taxes)), 2) AS t,
           round(GREATEST(0, max(l.total)), 2) AS tot,
           round(GREATEST(0, max(l."Outstanding Balance")), 2) AS ob,
           round(GREATEST(0, max(l.refunded_amount)), 2) AS r,
           round(max(l.refunded_tax) FILTER (WHERE l.refunded_tax >= 0), 2) AS rt,
           max(l.sale_date) AS d,
           left(btrim(max(l."Source") FILTER (WHERE btrim(l."Source") <> '')), 64) AS src,
           left(btrim(max(l.shipping_province) FILTER (WHERE btrim(l.shipping_province) <> '')), 64) AS prov,
           left(btrim(max(l.shipping_country) FILTER (WHERE btrim(l.shipping_country) <> '')), 64) AS ctry
      FROM public.sales_ledger l
     GROUP BY l.order_id
  ) x ON x.order_id = h.order_id
  WHERE h.written_by = 'backfill'
    AND (h.shipping_collected IS DISTINCT FROM x.s
      OR h.tax_collected IS DISTINCT FROM x.t
      OR h.order_total IS DISTINCT FROM x.tot
      OR h.outstanding_balance IS DISTINCT FROM x.ob
      OR h.refunded_amount IS DISTINCT FROM x.r
      OR h.refunded_tax IS DISTINCT FROM x.rt
      OR h.sale_date IS DISTINCT FROM x.d
      OR h.source IS DISTINCT FROM x.src
      OR h.ship_province IS DISTINCT FROM x.prov
      OR h.ship_country IS DISTINCT FROM x.ctry);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (d): % backfill rows differ from the per-order values of their lines', v_n;
  END IF;

  -- (e) column sums of the backfill rows equal the sums of the per-order maxima, in the same statement.
  SELECT ARRAY[sum(h.shipping_collected), sum(h.tax_collected), sum(h.order_total),
               sum(h.outstanding_balance), sum(h.refunded_amount), coalesce(sum(h.refunded_tax), 0)],
         ARRAY[sum(x.s), sum(x.t), sum(x.tot), sum(x.ob), sum(x.r), coalesce(sum(x.rt), 0)]
  INTO v_sum_h, v_sum_x
  FROM public.sales_orders h
  JOIN (
    SELECT l.order_id,
           round(GREATEST(0, max(l.shipping)), 2) AS s,
           round(GREATEST(0, max(l.taxes)), 2) AS t,
           round(GREATEST(0, max(l.total)), 2) AS tot,
           round(GREATEST(0, max(l."Outstanding Balance")), 2) AS ob,
           round(GREATEST(0, max(l.refunded_amount)), 2) AS r,
           round(max(l.refunded_tax) FILTER (WHERE l.refunded_tax >= 0), 2) AS rt
      FROM public.sales_ledger l
     GROUP BY l.order_id
  ) x ON x.order_id = h.order_id
  WHERE h.written_by = 'backfill';
  IF v_sum_h IS DISTINCT FROM v_sum_x THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (e): header sums % differ from line maxima sums %', v_sum_h, v_sum_x;
  END IF;

  -- (f) the ledger was only read.
  SELECT count(*) INTO v_ledger_rows FROM public.sales_ledger;
  IF v_ledger_rows <> current_setting('neogleamz_pf3bf.ledger_rows')::bigint THEN
    RAISE EXCEPTION 'backfill_sales_orders self-check (f): sales_ledger row count is %, expected %', v_ledger_rows, current_setting('neogleamz_pf3bf.ledger_rows');
  END IF;

  -- Information only: rows from the webhook or the CSV import that differ from the lines (Batch 2 pre-flight).
  SELECT count(*) INTO v_other_drift
  FROM public.sales_orders h
  JOIN (
    SELECT l.order_id,
           round(GREATEST(0, max(l.shipping)), 2) AS s,
           round(GREATEST(0, max(l.taxes)), 2) AS t,
           round(GREATEST(0, max(l.refunded_amount)), 2) AS r,
           round(max(l.refunded_tax) FILTER (WHERE l.refunded_tax >= 0), 2) AS rt
      FROM public.sales_ledger l
     GROUP BY l.order_id
  ) x ON x.order_id = h.order_id
  WHERE h.written_by <> 'backfill'
    AND (h.shipping_collected IS DISTINCT FROM x.s
      OR h.tax_collected IS DISTINCT FROM x.t
      OR h.refunded_amount IS DISTINCT FROM x.r
      OR h.refunded_tax IS DISTINCT FROM x.rt);

  RAISE NOTICE 'backfill_sales_orders: % header rows for % ledger orders (% written by the backfill); % webhook or CSV import rows differ from their lines', v_headers, v_orders, v_backfill, v_other_drift;
END
$pf3_bf_check$;

COMMIT;
