-- Migration: Add partial unique index on public.sales_ledger (order_id, line_item_id)
-- to close the Shopify webhook order-duplication race and safely deduplicate existing rows.
-- Date: 2026-12-23
--
-- CONTEXT: Migration 20260630042151_add_line_item_id_to_sales_ledger.sql dropped
-- sales_ledger_order_sku_unique to support multi-line same-SKU Shopify exchanges without
-- adding a replacement unique index on (order_id, line_item_id). Concurrent Shopify
-- webhooks (orders/create, orders/paid, orders/updated) and unguarded retries raced
-- through shopify-webhook's check-then-insert path, producing duplicate sales_ledger rows
-- that doubled ORDERZ/REVENUEZ financials and PACKERZ assembly item counts (see
-- docs/architecture/sales-ledger-order-duplication-race.md).
--
-- PRE-CHECK (run read-only before applying to live DB):
--   1) Webhook duplicates sharing (order_id, line_item_id):
--      SELECT order_id, line_item_id, storefront_sku, COUNT(*) AS row_count,
--             MIN(created_at) AS first_seen, MAX(created_at) AS last_seen,
--             array_agg(id ORDER BY created_at) AS row_ids,
--             array_agg(internal_fulfillment_status ORDER BY created_at) AS fulfillment_statuses,
--             array_agg(tracking_number ORDER BY created_at) AS trackings,
--             array_agg(actual_shipping_cost ORDER BY created_at) AS ship_costs,
--             array_agg(transaction_type ORDER BY created_at) AS tx_types
--      FROM public.sales_ledger
--      WHERE line_item_id IS NOT NULL AND line_item_id <> ''
--      GROUP BY order_id, line_item_id, storefront_sku
--      HAVING COUNT(*) > 1
--      ORDER BY MAX(created_at) DESC;
--
--   2) Legacy NULL line_item_id overlaps (e.g., CSV + webhook overlap):
--      SELECT regexp_replace(order_id, '^#', '') AS norm_order_id, storefront_sku,
--             COUNT(*) AS total_rows,
--             COUNT(*) FILTER (WHERE line_item_id IS NULL OR line_item_id = '') AS null_rows,
--             array_agg(id ORDER BY created_at) AS row_ids,
--             array_agg(line_item_id ORDER BY created_at) AS line_item_ids
--      FROM public.sales_ledger
--      GROUP BY regexp_replace(order_id, '^#', ''), storefront_sku
--      HAVING COUNT(*) > 1
--         AND COUNT(*) FILTER (WHERE line_item_id IS NULL OR line_item_id = '') > 0
--      ORDER BY norm_order_id DESC;
--
-- SAFETY: public.sales_ledger has zero incoming foreign keys, has created_at (timestamptz
-- NOT NULL), and has no is_archived column. Every financial and Packerz query aggregates
-- all rows in sales_ledger, so coalescing operational/manual fields onto the canonical
-- winning row and hard-deleting duplicate clones inside this transaction is safe and
-- required before creating the unique index.

BEGIN;

-- STEP 0a: Coalesce operational/manual fields from duplicate clones onto the canonical winner.
WITH ranked AS (
  SELECT
    id,
    order_id,
    line_item_id,
    ROW_NUMBER() OVER (
      PARTITION BY order_id, line_item_id
      ORDER BY
        (internal_fulfillment_status = 'Completed') DESC,
        (assembly_completed_at IS NOT NULL) DESC,
        (qa_cleared_at IS NOT NULL) DESC,
        (tracking_number IS NOT NULL AND tracking_number <> '') DESC,
        (COALESCE(actual_shipping_cost, 0) > 0) DESC,
        (transaction_type IS NOT NULL AND transaction_type NOT IN ('Standard', 'Sale', 'Refunded - Restocked')) DESC,
        created_at ASC,
        id ASC
    ) AS rn,
    COUNT(*) OVER (PARTITION BY order_id, line_item_id) AS grp_count
  FROM public.sales_ledger
  WHERE line_item_id IS NOT NULL
    AND line_item_id <> ''
),
winners AS (
  SELECT id, order_id, line_item_id
  FROM ranked
  WHERE rn = 1 AND grp_count > 1
),
merged AS (
  SELECT
    w.id AS winner_id,
    BOOL_OR(s.internal_fulfillment_status = 'Completed') AS any_completed,
    MAX(s.assembly_completed_at) AS merged_assembly_completed_at,
    MAX(s.qa_cleared_at) AS merged_qa_cleared_at,
    (ARRAY_AGG(s.tracking_number ORDER BY (s.tracking_number IS NOT NULL AND s.tracking_number <> '') DESC, s.created_at DESC)
      FILTER (WHERE s.tracking_number IS NOT NULL AND s.tracking_number <> ''))[1] AS merged_tracking_number,
    (ARRAY_AGG(s.carrier_name ORDER BY (s.carrier_name IS NOT NULL AND s.carrier_name <> '') DESC, s.created_at DESC)
      FILTER (WHERE s.carrier_name IS NOT NULL AND s.carrier_name <> ''))[1] AS merged_carrier_name,
    BOOL_OR(lower(COALESCE(s.fulfillment_status, '')) = 'fulfilled') AS any_fulfilled,
    BOOL_OR(lower(COALESCE(s.lineitem_fulfillment_status, '')) = 'fulfilled') AS any_li_fulfilled,
    MAX(COALESCE(s.actual_shipping_cost, 0)) AS merged_actual_shipping_cost,
    MAX(COALESCE(s.cogs_at_sale, 0)) AS merged_cogs_at_sale,
    (ARRAY_AGG(s.transaction_type ORDER BY s.created_at DESC)
      FILTER (WHERE s.transaction_type IS NOT NULL AND s.transaction_type NOT IN ('Standard', 'Sale', 'Refunded - Restocked')))[1] AS merged_custom_tx_type
  FROM winners w
  JOIN public.sales_ledger s
    ON s.order_id = w.order_id
   AND s.line_item_id = w.line_item_id
  GROUP BY w.id
)
UPDATE public.sales_ledger t
SET
  internal_fulfillment_status = CASE
    WHEN m.any_completed THEN 'Completed'
    ELSE t.internal_fulfillment_status
  END,
  assembly_completed_at = COALESCE(t.assembly_completed_at, m.merged_assembly_completed_at),
  qa_cleared_at = COALESCE(t.qa_cleared_at, m.merged_qa_cleared_at),
  tracking_number = COALESCE(NULLIF(t.tracking_number, ''), m.merged_tracking_number),
  carrier_name = COALESCE(NULLIF(t.carrier_name, ''), m.merged_carrier_name),
  fulfillment_status = CASE
    WHEN m.any_fulfilled THEN 'fulfilled'
    ELSE t.fulfillment_status
  END,
  lineitem_fulfillment_status = CASE
    WHEN m.any_li_fulfilled THEN 'fulfilled'
    ELSE t.lineitem_fulfillment_status
  END,
  actual_shipping_cost = CASE
    WHEN COALESCE(t.actual_shipping_cost, 0) = 0 AND m.merged_actual_shipping_cost > 0 THEN m.merged_actual_shipping_cost
    ELSE t.actual_shipping_cost
  END,
  cogs_at_sale = CASE
    WHEN COALESCE(t.cogs_at_sale, 0) = 0 AND m.merged_cogs_at_sale > 0 THEN m.merged_cogs_at_sale
    ELSE t.cogs_at_sale
  END,
  transaction_type = CASE
    WHEN (t.transaction_type IS NULL OR t.transaction_type IN ('Standard', 'Sale', 'Refunded - Restocked'))
         AND m.merged_custom_tx_type IS NOT NULL
      THEN m.merged_custom_tx_type
    ELSE t.transaction_type
  END,
  net_profit = CASE
    WHEN (COALESCE(t.actual_shipping_cost, 0) = 0 AND m.merged_actual_shipping_cost > 0)
      OR (COALESCE(t.cogs_at_sale, 0) = 0 AND m.merged_cogs_at_sale > 0)
    THEN ROUND(
      CASE
        WHEN COALESCE(t.transaction_type, '') LIKE 'Refunded -%' THEN
          -(CASE WHEN COALESCE(t.cogs_at_sale, 0) = 0 AND m.merged_cogs_at_sale > 0 THEN m.merged_cogs_at_sale ELSE COALESCE(t.cogs_at_sale, 0) END)
          -(CASE WHEN COALESCE(t.actual_shipping_cost, 0) = 0 AND m.merged_actual_shipping_cost > 0 THEN m.merged_actual_shipping_cost ELSE COALESCE(t.actual_shipping_cost, 0) END)
        ELSE
          COALESCE(t.subtotal, 0)
          + COALESCE(t.shipping, 0)
          + COALESCE(t.taxes, 0)
          - COALESCE(t.discount_amount, 0)::numeric
          - COALESCE(t.transaction_fees, 0)
          - (CASE WHEN COALESCE(t.actual_shipping_cost, 0) = 0 AND m.merged_actual_shipping_cost > 0 THEN m.merged_actual_shipping_cost ELSE COALESCE(t.actual_shipping_cost, 0) END)
          - (CASE WHEN COALESCE(t.cogs_at_sale, 0) = 0 AND m.merged_cogs_at_sale > 0 THEN m.merged_cogs_at_sale ELSE COALESCE(t.cogs_at_sale, 0) END)
      END, 2)
    ELSE t.net_profit
  END
FROM merged m
WHERE t.id = m.winner_id;

-- STEP 0b: Hard-delete losing duplicate clones now that operational data is preserved on winners.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY order_id, line_item_id
      ORDER BY
        (internal_fulfillment_status = 'Completed') DESC,
        (assembly_completed_at IS NOT NULL) DESC,
        (qa_cleared_at IS NOT NULL) DESC,
        (tracking_number IS NOT NULL AND tracking_number <> '') DESC,
        (COALESCE(actual_shipping_cost, 0) > 0) DESC,
        (transaction_type IS NOT NULL AND transaction_type NOT IN ('Standard', 'Sale', 'Refunded - Restocked')) DESC,
        created_at ASC,
        id ASC
    ) AS rn
  FROM public.sales_ledger
  WHERE line_item_id IS NOT NULL
    AND line_item_id <> ''
)
DELETE FROM public.sales_ledger
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- STEP 1: Load-bearing partial unique index on (order_id, line_item_id).
-- Preserves legacy CSV rows (line_item_id IS NULL) and allows multi-line same-SKU Shopify exchanges
-- (distinct Shopify line_item_id values), while physically preventing duplicate webhook inserts.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_ledger_order_line_item_unique
ON public.sales_ledger (order_id, line_item_id)
WHERE line_item_id IS NOT NULL
  AND line_item_id <> '';

COMMIT;
