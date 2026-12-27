-- fix/refund-amount-sync Batch 1 of 1: one-row data repair of a stored refunded amount.
-- Plan:     docs/plans/fix-refund-amount-sync.md ("Production Changes", Option (A))
-- Rollback: docs/plans/fix-refund-amount-sync_ROLLBACK.sql
-- Date:     2026-12-27
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261227120000_repair_refunded_amount_one_row.sql
--           (never `supabase db push`; the remote migration history does not match this folder)
--
-- Purpose: one historical web order row was stored by a webhook version older than v54, whose rule
-- recorded the order's refunded amount on fully returned lines only. That order's refund was for
-- shipping only (no returned line), so its single row kept refunded_amount 0. The live webhook rule
-- already records such refunds, but no later delivery arrived to rewrite the row. This file sets
-- that row's refunded_amount to 11.97 (the order's refunded total) and refunded_tax to 0 (the refund
-- carried no tax).
--
-- Scope (website objects only; no SK8Lytz phone-app object, no schema change, no sign-up path):
--   public.sales_ledger      one existing row, two columns (refunded_amount, refunded_tax)
--
-- Safety: the UPDATE is guarded by the row id, the web source and the exact current values
-- (refunded_amount 0 and refunded_tax NULL), so it cannot touch any other row and does nothing if
-- the row has changed since review. Unless exactly one row changes, the self-check raises and the
-- whole transaction is cancelled (nothing is written). No column is added, so no NOTIFY pgrst.
-- Stored net_profit is not changed here; the in-app ↻ BACKFILL button recomputes it afterwards.
--
-- Rollback: run docs/plans/fix-refund-amount-sync_ROLLBACK.sql the same way (puts 0 and NULL back
-- on this one row, guarded), then re-run the in-app ↻ BACKFILL.

BEGIN;

DO $$
DECLARE
    changed integer;
BEGIN
    UPDATE public.sales_ledger
       SET refunded_amount = 11.97,
           refunded_tax    = 0
     WHERE id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468'
       AND "Source" = 'web'
       AND refunded_amount = 0
       AND refunded_tax IS NULL;

    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed <> 1 THEN
        RAISE EXCEPTION 'repair_refunded_amount_one_row: expected exactly 1 row, matched %; nothing written (row changed since review?)', changed;
    END IF;
END
$$;

-- Read-back inside the same transaction: exactly one id is returned when the repair landed.
SELECT id, refunded_amount, refunded_tax
  FROM public.sales_ledger
 WHERE id = 'aec10ba4-bbc8-43a1-882c-4a8cdc31c468';

COMMIT;
