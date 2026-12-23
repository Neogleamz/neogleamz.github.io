-- APPLIED to production (qefmeivpjyaukbwadgaz) on 2026-12-23 with owner approval, via
-- `npx supabase db query --linked -f <this file>` (Management API; not `db push`). Verified: column
-- present (text, nullable), CHECK present, 0 violators, 93/93 rows NULL.
--
-- Migration: Add nullable public.sales_ledger.postage_source (label postage basis).
-- Date: 2026-12-24
-- Plan: docs/plans/feat-label-cost-source-1.md (section 2.2, gate G1).
--
-- CONTEXT: actual_shipping_cost (label postage) has four writers (webhook "Label:"/"Cost:" tag
-- parser, webhook update-merge, webhook ghost-row cancel, Shopify Billing CSV importer) and no
-- record of WHERE a value came from. Without a source, a later tag edit cannot tell a real
-- invoice amount from a typed tag, and an order whose label genuinely was not needed cannot be
-- told apart from a missing label cost. This column records the basis of the postage figure.
--
-- ALLOWED VALUES:
--   label_tag      - parsed from a Shopify order tag ("Label: 4.55" / "Cost: 4.55"), replaceable by a newer tag
--   billing_csv    - Shopify Billing CSV import (protected from the webhook)
--   manual         - entered by hand by the owner (protected from the webhook)
--   etsy_statement - Etsy (marketplace) label statement import (protected from the webhook)
--   not_required   - owner confirmed no label was bought (pickup, hand delivery, digital); cost stays 0
--   NULL           - unknown / legacy (every row written before this column existed)
--
-- ORDERING: sorts after 20261223071428 and after the real-fees batch's planned
-- 20261224000000_real_fees_and_refunded_tax.sql. Independent of it (separate column).
--
-- RLS: no change. sales_ledger keeps its single authenticated_full_access policy; the webhook
-- writes with the service role. The CHECK below is the only value guard.
--
-- K1 WARNING: no client or webhook code may WRITE postage_source until this migration is applied
-- and verified (an unknown column in the webhook {...row} spread makes every order write fail).
--
-- IDEMPOTENT: ADD COLUMN IF NOT EXISTS, and the CHECK is dropped then re-added, so widening the
-- allowed list later (e.g. 'ebay_statement') is a re-run of an edited copy of this file.
--
-- VERIFY AFTER APPLYING (read-only, owner runs; expect 1 column row, 1 constraint row, 0 violators):
--   SELECT column_name, data_type, is_nullable, column_default
--     FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'sales_ledger' AND column_name = 'postage_source';
--   SELECT conname, pg_get_constraintdef(oid)
--     FROM pg_constraint
--    WHERE conrelid = 'public.sales_ledger'::regclass AND conname = 'sales_ledger_postage_source_check';
--   SELECT COUNT(*) AS violators
--     FROM public.sales_ledger
--    WHERE postage_source IS NOT NULL
--      AND postage_source NOT IN ('label_tag', 'billing_csv', 'manual', 'etsy_statement', 'not_required');
--
-- ROLLBACK (only after every writer of postage_source has been reverted AND redeployed):
--   BEGIN;
--   ALTER TABLE public.sales_ledger DROP CONSTRAINT IF EXISTS sales_ledger_postage_source_check;
--   ALTER TABLE public.sales_ledger DROP COLUMN IF EXISTS postage_source;
--   COMMIT;
--
-- NOT IN THIS FILE: legacy source stamping (gate G3). That is a separate, preview-first artifact.

BEGIN;

ALTER TABLE public.sales_ledger
  ADD COLUMN IF NOT EXISTS postage_source text;

ALTER TABLE public.sales_ledger
  DROP CONSTRAINT IF EXISTS sales_ledger_postage_source_check;

ALTER TABLE public.sales_ledger
  ADD CONSTRAINT sales_ledger_postage_source_check
  CHECK (postage_source IS NULL OR postage_source IN ('label_tag', 'billing_csv', 'manual', 'etsy_statement', 'not_required'));

COMMENT ON COLUMN public.sales_ledger.postage_source IS
  'Basis of actual_shipping_cost (label postage). One of: label_tag (Shopify order tag, replaceable by a newer tag), billing_csv (Shopify Billing CSV, protected), manual (owner entry, protected), etsy_statement (Etsy label statement, protected), not_required (owner confirmed no label; cost 0). NULL = unknown/legacy (written before this column existed).';

COMMIT;
