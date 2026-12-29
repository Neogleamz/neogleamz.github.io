-- Rollback for feat/profit-forensicz-phase-3 (PROFIT FORENSICZ Phase 3), written in advance.
-- Reverses: Batch 1 order header table (supabase/migrations/20261228150000_create_sales_orders.sql)
--           and its backfill (supabase/migrations/20261228150100_backfill_sales_orders.sql).
--           Batch 3 (ship-to state column) has its own commented section below.
-- Plan:     docs/plans/feat-profit-forensicz-phase-3-pass1.md
--
-- NOTE: written BEFORE the migrations are applied. It names objects (public.sales_orders and, for
-- Batch 3, one column and one function) that exist only after those migrations have been applied.
-- Website objects only. Nothing here touches sales_ledger, any SK8Lytz phone app object, any function
-- that exists today, the sign-up path, or any right outside the new table.
--
-- Owner only: apply only on the owner's say-so. Copy this file into scratch/ and run:
--   npx supabase db query --linked -f scratch/<copy>.sql
-- Never `supabase db push`. Each section is one transaction.
--
-- THREE LEVELS (pick the smallest that solves the problem):
--   Level 0 (data only): undo just the backfill rows. Section 0 below (commented). The table stays,
--     the webhook and the CSV import keep writing it, and nothing reads it in Batch 1.
--   Level 1 (Batch 1 fully): drop the table. Section A below (active). Do this ONLY after
--     (a) the shopify-webhook version that writes sales_orders has been rolled back (see below), and
--     (b) the client that lists sales_orders in the NEXUZ full SQL backup list has been reverted.
--     Reason: a revert order of client first, webhook second, table last keeps every writer and the
--     backup export working. The webhook treats a header-write failure as non-fatal, so a late order
--     of operations only costs log lines, never an order.
--   Level 2 (Batch 3 only): drop the generated state column and its lookup function. Section B
--     (commented). Run it BEFORE section A if both are wanted.
--
-- REVERT ORDER if Batch 2 (engine reads the header) has shipped: revert the Batch 2 client commit
-- first. Without it the engine already ignores the table (the row-maximum path is still in the code).
--
-- WEBHOOK ROLLBACK (no SQL): redeploy the previous source from main before the Batch 1 merge:
--   git show <sha-before-batch-1-merge>:supabase/functions/shopify-webhook/index.ts
-- into the function folder, then
--   npx supabase functions deploy shopify-webhook --no-verify-jwt --project-ref qefmeivpjyaukbwadgaz
-- Keep the table until that is done (the old code ignores it).
--
-- DATA LOSS: rows written by the webhook or the CSV import (written_by is not 'backfill') are lost
-- by section A. They are re-creatable at any time from sales_ledger by re-running the backfill file
-- (it only reads sales_ledger), so no separate export is required. The guard below prints the counts.
--
-- After running A: read-only checks that nothing remains:
--   SELECT to_regclass('public.sales_orders');                      -- NULL
--   SELECT count(*) FROM public.sales_ledger;                       -- unchanged (94 at plan time)
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_ledger'::regclass;   -- true

-- ---------------------------------------------------------------------------------------------
-- Section 0 (Level 0): remove only the backfilled rows. Uncomment to use.
-- ---------------------------------------------------------------------------------------------
-- BEGIN;
-- DELETE FROM public.sales_orders WHERE written_by = 'backfill';
-- COMMIT;

-- ---------------------------------------------------------------------------------------------
-- Section A (Level 1): drop the Batch 1 table (its rule, indexes and checks go with it).
-- ---------------------------------------------------------------------------------------------
BEGIN;

DO $pf3_rb_guard$
DECLARE
  v_total bigint;
  v_not_backfill bigint;
BEGIN
  IF to_regclass('public.sales_orders') IS NULL THEN
    RAISE NOTICE 'public.sales_orders does not exist; nothing to roll back.';
    RETURN;
  END IF;
  EXECUTE 'SELECT count(*), count(*) FILTER (WHERE written_by <> ''backfill'') FROM public.sales_orders'
    INTO v_total, v_not_backfill;
  RAISE NOTICE 'sales_orders rows: % total, % written by the webhook or CSV import (re-creatable from sales_ledger).', v_total, v_not_backfill;
END
$pf3_rb_guard$;

DROP TABLE IF EXISTS public.sales_orders;

DO $pf3_rb_check$
BEGIN
  IF to_regclass('public.sales_orders') IS NOT NULL THEN
    RAISE EXCEPTION 'Rollback check failed: public.sales_orders still exists.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.sales_ledger'::regclass) THEN
    RAISE EXCEPTION 'Rollback check failed: sales_ledger row security is no longer on.';
  END IF;
END
$pf3_rb_check$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------------------------------------------------------
-- Section B (Level 2): Batch 3 only. Uncomment to use; run BEFORE section A when both are wanted.
-- Reverses supabase/migrations/20261228180000_sales_orders_ship_state.sql (the stored ship-to state
-- column on sales_orders and the routine us_state_code). The column is dropped before the routine
-- (the column depends on it); dropping the column also drops its format check.
-- ORDER: revert the Batch 3 screen code (the PF client) first, then run this section. The money
-- numbers never read the column, so even the other order only makes the state views say "not loaded".
-- BACKUPS: an XLSX backup exported while ship_state existed has a ship_state column on its Sales_Orders
-- sheet. After this section runs, delete that column from the sheet (or untick Sales_Orders) before
-- restoring; otherwise the restore stops at Sales_Orders and later sheets are not written. Simpler:
-- keep the restore strip (generatedColumns on the sales_orders backup entry) when reverting the client;
-- dropping a missing key does nothing, so every backup still restores.
-- Plan: docs/plans/feat-profit-forensicz-phase-3-pass3.md (Database Changes).
-- ---------------------------------------------------------------------------------------------
-- BEGIN;
-- ALTER TABLE public.sales_orders DROP COLUMN IF EXISTS ship_state;
-- DROP FUNCTION IF EXISTS public.us_state_code(text, text);
-- COMMIT;
-- NOTIFY pgrst, 'reload schema';
