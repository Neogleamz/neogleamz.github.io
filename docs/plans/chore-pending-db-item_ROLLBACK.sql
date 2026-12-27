-- ROLLBACK for supabase/migrations/20261227130000_sales_link_refuse_recipe_delete.sql
-- Plan:  docs/plans/chore-pending-db-item.md
-- Apply: npx supabase db query --linked -f docs/plans/chore-pending-db-item_ROLLBACK.sql
--        (never `supabase db push`)
--
-- Puts the sales link back exactly as it was before 2026-12-27: fk_sl_recipe on public.sales_ledger
-- (recipe_item_uuid) -> public.full_landed_costs (item_uuid), ON DELETE CASCADE, ON UPDATE NO ACTION,
-- match simple, not deferrable, validated. Website objects only. Moves no data; safe to run at any time
-- (idempotent: drop if exists, then re-add).
--
-- Note: the screen fix in assets/js/bom-module.js works with either rule. With CASCADE back in place a
-- recipe delete succeeds again and, as before, also removes that recipe's sales rows; with RESTRICT it is
-- refused and the confirm window shows the fixed "has sales history" message.

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $slr_rb_before$
BEGIN
  PERFORM pg_catalog.set_config('neogleamz_slr_rb.ledger_rows', (SELECT count(*) FROM public.sales_ledger)::text, true);
  PERFORM pg_catalog.set_config('neogleamz_slr_rb.flc_rows', (SELECT count(*) FROM public.full_landed_costs)::text, true);
END
$slr_rb_before$;

ALTER TABLE public.sales_ledger
  DROP CONSTRAINT IF EXISTS fk_sl_recipe;

ALTER TABLE public.sales_ledger
  ADD CONSTRAINT fk_sl_recipe
  FOREIGN KEY (recipe_item_uuid) REFERENCES public.full_landed_costs (item_uuid)
  ON DELETE CASCADE ON UPDATE NO ACTION;

DO $slr_rb_check$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.sales_ledger'::regclass
    AND c.conname = 'fk_sl_recipe'
    AND c.contype = 'f'
    AND c.confrelid = 'public.full_landed_costs'::regclass
    AND c.confdeltype = 'c'
    AND c.confupdtype = 'a'
    AND NOT c.condeferrable
    AND c.convalidated;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'sales_link rollback check: fk_sl_recipe is not back to cascade';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_constraint c
  WHERE c.contype = 'f' AND c.confrelid = 'public.full_landed_costs'::regclass AND c.confdeltype <> 'c';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'sales_link rollback check: % links into full_landed_costs do not cascade, expected 0', v_n;
  END IF;

  IF (SELECT count(*) FROM public.sales_ledger) <> current_setting('neogleamz_slr_rb.ledger_rows')::bigint
     OR (SELECT count(*) FROM public.full_landed_costs) <> current_setting('neogleamz_slr_rb.flc_rows')::bigint THEN
    RAISE EXCEPTION 'sales_link rollback check: row counts changed';
  END IF;
END
$slr_rb_check$;

COMMIT;
