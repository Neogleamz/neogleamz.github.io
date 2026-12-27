-- Rollback for feat/profit-numbers-fix Batch 2 of 4 (real fee source, exact refunded tax, channel fee rate table).
-- Reverses supabase/migrations/20261226100000_real_fees_and_refunded_tax.sql.
-- Plan: docs/plans/feat-profit-numbers-fix-pass2.md
--
-- BATCH 3 WEBHOOK ROLLBACK (no SQL; plan docs/plans/feat-profit-numbers-fix-pass3.md):
--   Trigger: after the Batch 3 shopify-webhook deploy, an unsigned test request returns a server
--   fault instead of 401, the function logs show start-up errors, or new orders stop appearing in
--   the sales ledger.
--   Rollback: redeploy the previous source from main before the Batch 3 merge (commit c43f0cf, live
--   v57): `git show c43f0cf:supabase/functions/shopify-webhook/index.ts` into the function folder,
--   then `npx supabase functions deploy shopify-webhook --no-verify-jwt --project-ref qefmeivpjyaukbwadgaz`.
--   Keep the columns and the rate table (old code ignores them). Rows the new code stamped
--   `estimated` or gave a refunded_tax stay valid for the old code and the engine.
--
-- NOTE: written BEFORE the migration is applied. It names objects (sales_ledger.fee_source,
-- sales_ledger.refunded_tax, sales_ledger_fee_source_check, channel_fee_rates and its rule) that
-- exist only after that migration has been applied.
--
-- Owner only: apply only on the owner's say-so. Copy this file into scratch/ and run:
--   npx supabase db query --linked -f scratch/<copy>.sql
-- Never `supabase db push`. It runs as one transaction and touches only the objects named above;
-- no other table, rule, right, routine or data changes.
--
-- Trigger: the new columns or the rate table cause a problem the owner wants removed. Reverting the
-- client commit alone is also safe at any time (without these columns the engine uses estimates;
-- without the table it uses the built-in constants).
--
-- ORDER OF OPERATIONS (do not run this file earlier than step 2):
--   1. Read-only precondition (the guard below does it for you): rows whose fee_source or
--      refunded_tax is not NULL, and rate rows other than the five 2000-01-01 seed rows, would be
--      LOST by this rollback. Batch 4 (backfill) writes some. If the guard stops the run, save those
--      values first (read-only SELECT into scratch/), then decide.
--   2. Only AFTER the webhook version that writes fee_source / refunded_tax (Batch 3) has been rolled
--      back and redeployed (an unknown column in its insert makes every order write fail), AND the
--      client that lists channel_fee_rates in the NEXUZ backup list has been reverted (see 4), run
--      this file.
--   3. Leaving the nullable columns and the table in place is also a safe rollback: both are
--      additive, nothing reads them once the client is reverted. Prefer that unless the owner wants
--      them gone.
--   4. If the table is dropped while a client that lists it in the backup list is live, the FULL SQL
--      BACKUP export will fail on that table. Revert the client first.
--
-- After running: NOTIFY below reloads the API schema. Read-only check that nothing remains:
--   SELECT column_name FROM information_schema.columns WHERE table_schema = 'public'
--      AND table_name = 'sales_ledger' AND column_name IN ('fee_source', 'refunded_tax');   -- 0 rows
--   SELECT to_regclass('public.channel_fee_rates');                                          -- NULL
--   SELECT count(*) FROM public.sales_ledger;                                                -- unchanged

BEGIN;

-- 1. Guard: stop (and cancel everything) if dropping would lose stored values.
DO $cfr_rb_guard$
DECLARE
  v_fee_rows bigint := 0;
  v_tax_rows bigint := 0;
  v_rate_rows bigint := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'sales_ledger' AND column_name = 'fee_source') THEN
    EXECUTE 'SELECT count(*) FROM public.sales_ledger WHERE fee_source IS NOT NULL' INTO v_fee_rows;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'sales_ledger' AND column_name = 'refunded_tax') THEN
    EXECUTE 'SELECT count(*) FROM public.sales_ledger WHERE refunded_tax IS NOT NULL' INTO v_tax_rows;
  END IF;
  IF pg_catalog.to_regclass('public.channel_fee_rates') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.channel_fee_rates WHERE effective_from <> DATE ''2000-01-01''' INTO v_rate_rows;
  END IF;
  IF v_fee_rows > 0 OR v_tax_rows > 0 OR v_rate_rows > 0 THEN
    RAISE EXCEPTION 'rollback guard: % rows hold fee_source, % rows hold refunded_tax, % added rate rows exist; save them first (read-only SELECT into scratch/), then remove this guard in your scratch copy only if the owner agrees to lose them',
      v_fee_rows, v_tax_rows, v_rate_rows;
  END IF;
END
$cfr_rb_guard$;

-- 2. The rate table (its rule, rights and rows go with it; DROP TABLE removes the rule).
DROP TABLE IF EXISTS public.channel_fee_rates;

-- 3. The two sales_ledger columns and the CHECK.
ALTER TABLE public.sales_ledger DROP CONSTRAINT IF EXISTS sales_ledger_fee_source_check;
ALTER TABLE public.sales_ledger DROP COLUMN IF EXISTS fee_source;
ALTER TABLE public.sales_ledger DROP COLUMN IF EXISTS refunded_tax;

COMMIT;

NOTIFY pgrst, 'reload schema';
