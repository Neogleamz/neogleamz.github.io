-- WEBHOOK ROLLBACK (no SQL): the shopify-webhook change in this task is a behaviour-identical code move.
--   Trigger: after the /ship-it deploy, an unsigned test request returns a server fault instead of 401, the
--   function logs show start-up errors, or a real order update stops storing refunded_amount.
--   Rollback: redeploy the previous source (main before this merge, live v58): copy
--   `git show 59f7667:supabase/functions/shopify-webhook/index.ts` into the function folder, then
--   `npx supabase functions deploy shopify-webhook --no-verify-jwt --project-ref qefmeivpjyaukbwadgaz`.
--
-- ROLLBACK for supabase/migrations/20261227120000_repair_refunded_amount_one_row.sql
-- Plan:  docs/plans/fix-refund-amount-sync.md
-- Apply: npx supabase db query --linked -f docs/plans/fix-refund-amount-sync_ROLLBACK.sql
--        (only if the repair must be undone; never `supabase db push`)
--
-- Puts the one repaired sales_ledger row back to its pre-repair values (refunded_amount 0,
-- refunded_tax NULL). Guarded by the row id, the web source and the exact repaired values, so it
-- cannot touch any other row and does nothing if the row has changed since the repair (for example
-- a later webhook delivery rewrote it). Unless exactly one row changes, the self-check raises and the
-- whole transaction is cancelled. No schema change.
--
-- AFTER A ROLLBACK: reload the app and re-run the in-app ↻ BACKFILL button (NEXUZ, then SALEZ, then
-- SHOPIFY ORDERZ), so the stored net profit of that row is recomputed from the restored values.

BEGIN;

DO $$
DECLARE
    changed integer;
BEGIN
    UPDATE public.sales_ledger
       SET refunded_amount = 0,
           refunded_tax    = NULL
     WHERE id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468'
       AND "Source" = 'web'
       AND refunded_amount = 11.97
       AND refunded_tax = 0;

    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> 1 THEN
        RAISE EXCEPTION 'fix-refund-amount-sync rollback: expected exactly 1 row, matched %; nothing written', changed;
    END IF;
END
$$;

SELECT id, refunded_amount, refunded_tax
  FROM public.sales_ledger
 WHERE id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468';

COMMIT;
