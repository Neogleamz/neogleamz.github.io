# Implementation Plan: `fix/sales-ledger-order-duplication-race`

*Derived from `/whiteboard_mode` ADR: [docs/architecture/sales-ledger-order-duplication-race.md](../architecture/sales-ledger-order-duplication-race.md)*

## Design Decisions & Rationale

When `line_item_id` was added to `public.sales_ledger` on 2026-06-30 (`supabase/migrations/20260630042151_add_line_item_id_to_sales_ledger.sql`), `sales_ledger_order_sku_unique` was dropped to support same-SKU Shopify exchanges without creating a replacement unique index. Because `supabase/functions/shopify-webhook/index.ts` performs a check-then-insert (`SELECT` → `INSERT`) and swallows `23505` on `shopify_webhook_logs`, concurrent Shopify webhooks (`orders/create`, `orders/paid`, `orders/updated`) insert duplicate rows sharing the same `(order_id, line_item_id)`.

We adopt **Approach A+ (Partial Unique Index + Bounded `23505` Retry & Monotonic Merge + Full Defense-in-Depth)** over a PL/pgSQL upsert RPC (Approach B):
- **Database uniqueness is load-bearing:** `idx_sales_ledger_order_line_item_unique` on `(order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''` physically eliminates duplicate webhook inserts while preserving legacy `line_item_id IS NULL` CSV rows and allowing multi-line same-SKU exchanges (distinct `line_item_id`s).
- **Financial & fulfillment logic stays in one place (TypeScript):** Catching `23505` in `shopify-webhook/index.ts` and retrying the `SELECT → split → INSERT/UPDATE` loop (max 2 retries) with monotonic non-regressing merge rules keeps COGS, return-cost, and `Label:`/Billing CSV preservation logic maintainable without duplicating it in PL/pgSQL.
- **Transactional coalesce-and-delete cleanup:** Verified against `00000000000000_schema.sql` that `sales_ledger` has `created_at`, has **no `is_archived` column**, and has **zero incoming foreign keys**. Coalescing operational/manual fields onto the canonical winner and hard-deleting duplicate clones in Step 0 of the migration is both safe and required so `CREATE UNIQUE INDEX` succeeds and ORDERZ/PACKERZ/REVENUEZ totals immediately reconcile.
- **Bundled defense-in-depth & security fixes:** Closing the unauthenticated `action: 'replay'` HMAC bypass (`Object.assign` payload injection) and missing admin role gate in `shopify-force-sync`, migrating Packerz/Orderz row mutations from `(order_id, storefront_sku)` to `sales_ledger.id`, fixing CSV import's `.insert().select()` realtime double-push, and adding a Packerz duplicate-line warning guardrail prevent both 2x inventory deductions and unauthorized `service_role` writes.

---

## Pre-Implementation Gate: Live Read-Only PRE-CHECK (Mandatory Before Applying Migration)

Before pushing the migration to production (`npx supabase db push`), run these read-only queries against live Supabase to inspect the exact shape of existing duplicates:

```sql
-- 1. Webhook duplicates sharing (order_id, line_item_id)
SELECT
  order_id,
  line_item_id,
  storefront_sku,
  COUNT(*) AS row_count,
  MIN(created_at) AS first_seen,
  MAX(created_at) AS last_seen,
  array_agg(id ORDER BY created_at) AS row_ids,
  array_agg(internal_fulfillment_status ORDER BY created_at) AS fulfillment_statuses,
  array_agg(tracking_number ORDER BY created_at) AS trackings,
  array_agg(actual_shipping_cost ORDER BY created_at) AS ship_costs,
  array_agg(transaction_type ORDER BY created_at) AS tx_types
FROM public.sales_ledger
WHERE line_item_id IS NOT NULL AND line_item_id <> ''
GROUP BY order_id, line_item_id, storefront_sku
HAVING COUNT(*) > 1
ORDER BY MAX(created_at) DESC;

-- 2. Check for any legacy NULL line_item_id overlaps (e.g., CSV + webhook for same order/SKU)
SELECT
  regexp_replace(order_id, '^#', '') AS norm_order_id,
  storefront_sku,
  COUNT(*) AS total_rows,
  COUNT(*) FILTER (WHERE line_item_id IS NULL OR line_item_id = '') AS null_line_item_rows,
  array_agg(id ORDER BY created_at) AS row_ids,
  array_agg(line_item_id ORDER BY created_at) AS line_item_ids
FROM public.sales_ledger
GROUP BY regexp_replace(order_id, '^#', ''), storefront_sku
HAVING COUNT(*) > 1 AND COUNT(*) FILTER (WHERE line_item_id IS NULL OR line_item_id = '') > 0
ORDER BY norm_order_id DESC;
```

- **Action on Query 1:** Note any duplicate pair where `internal_fulfillment_status = 'Completed'` — flag those order IDs to the user for optional `inventory_consumption` audit (since Packerz sums `qty_sold` across duplicate rows upon completion).
- **Action on Query 2:** If any legacy `NULL` `line_item_id` duplicates exist, confirm disposition with the user before applying the migration.

---

## Phase 1: Database Migration (Cleanup + Partial Unique Index)

### `[NEW]` `supabase/migrations/<timestamp>_add_sales_ledger_line_item_unique_index.sql`
*(Generate filename with `npx supabase migration new add_sales_ledger_line_item_unique_index`.)*

Inside a single `BEGIN; ... COMMIT;` transaction:
1. **Step 0a — Rank duplicate groups & coalesce operational/manual fields onto the canonical winner:**
   - Partition `public.sales_ledger` by `(order_id, line_item_id)` where `line_item_id IS NOT NULL AND line_item_id <> ''`.
   - Rank rows (`rn = 1` is canonical winner) by:
     1. `(internal_fulfillment_status = 'Completed') DESC`
     2. `(assembly_completed_at IS NOT NULL) DESC`
     3. `(qa_cleared_at IS NOT NULL) DESC`
     4. `(tracking_number IS NOT NULL AND tracking_number <> '') DESC`
     5. `(COALESCE(actual_shipping_cost, 0) > 0) DESC`
     6. `(transaction_type IS NOT NULL AND transaction_type NOT IN ('Standard', 'Sale', 'Refunded - Restocked')) DESC`
     7. `created_at ASC, id ASC`
   - Merge any non-null/non-zero fields from losers (`rn > 1`) onto the winner (`rn = 1`) where the winner is missing them (`tracking_number`, `carrier_name`, `qa_cleared_at`, `assembly_completed_at`, `actual_shipping_cost`, `cogs_at_sale`, `fulfillment_status`, `internal_fulfillment_status`, custom `transaction_type`), and recalculate `net_profit` if `actual_shipping_cost` or `cogs_at_sale` was adopted.
2. **Step 0b — Hard-delete duplicate losers (`rn > 1`):**
   - `DELETE FROM public.sales_ledger WHERE id IN (SELECT id FROM ranked WHERE rn > 1);`
3. **Step 1 — Create load-bearing partial unique index:**
   ```sql
   CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_ledger_order_line_item_unique
   ON public.sales_ledger (order_id, line_item_id)
   WHERE line_item_id IS NOT NULL AND line_item_id <> '';
   ```
4. **Deployment:** Push via `npx supabase db push` (never manual SQL paste in dashboard) only after user authorizes the PRE-CHECK output, then verify `pg_indexes` and zero remaining duplicate `(order_id, line_item_id)` rows.

---

## Phase 2: Edge Function Concurrency, Fulfillment Accuracy & Security Hardening

### `[MODIFY]` `supabase/config.toml`
- Keep `[functions.shopify-webhook]` with `verify_jwt = false` (required for native Shopify HMAC webhooks).
- Explicitly add `[functions.shopify-force-sync]` with `verify_jwt = true`.

### `[MODIFY]` `supabase/functions/shopify-webhook/index.ts`
1. **CORS & Auth Security on `action: 'replay'` (`L58-68`):**
   - Add explicit CORS headers + `OPTIONS` preflight handler for browser replay requests from `sales-module.js`.
   - When `payload.action === 'replay' && payload.shopify_event_id`:
     - Extract `Authorization: Bearer <jwt>` header; verify via `supabase.auth.getUser(token)`. Return `401` if invalid/missing.
     - Query `user_profiles` for `user.id` and verify `role === 'admin'`. Return `403` if not admin.
     - Replace `Object.assign(payload, logEntry.payload)` with `payload = structuredClone(logEntry.payload)` (or fresh object assignment) and set `topic = logEntry.topic` strictly from the DB record (never trusting caller headers or body fields).
2. **Constant-Time HMAC Verification (`L16-28`):**
   - Decode `hmacHeader` from base64 to `Uint8Array` and verify via `crypto.subtle.verify('HMAC', key, sigBytes, rawBuffer)`.
3. **Webhook Event-ID Deduplication (`L75-82`):**
   - When `INSERT INTO shopify_webhook_logs` returns `logErr?.code === '23505'`, fetch `{ status, created_at }` for `activeEventId`.
   - If `status === 'processed'`, or `status === 'pending'` and age `< 120_000 ms`, return `200 { success: true, deduplicated: true }` immediately.
   - If `status === 'failed'` or stale `pending`, update status back to `'pending'` and continue processing.
4. **Topic Handler Fixes (`L86-127`):**
   - `products/update` & `products/create`: mark `shopify_webhook_logs.status = 'processed'` before returning `200`.
   - `fulfillments/create`: extract `const tracking_number = payload.tracking_numbers?.[0] || payload.tracking_number || null;` and `carrier_name = payload.tracking_company || null`. Update matching `sales_ledger` rows (scoping by `line_item_id` when `payload.line_items` is present, falling back to `linked_order_id`), mark `shopify_webhook_logs.status = 'processed'`, and return `200`.
5. **Safe `line_item_id` Extraction (`L292`):**
   - Replace `String(item.id)` with `item.id != null && String(item.id).trim() !== '' ? String(item.id).trim() : null` so missing IDs never become literal `"undefined"`.
6. **Bounded `23505` Retry Loop & Monotonic Merge (`L448-545`):**
   - Wrap the `SELECT existingRecords → partition insertRows / updatePromises → INSERT / UPDATE` block in a retry loop (`for (let attempt = 0; attempt < 3; attempt++)`).
   - If `insertErr?.code === '23505'` and `attempt < 2`, re-run the loop so the losing concurrent webhook re-fetches the winner's rows and cleanly executes selective `UPDATE`s.
   - **Monotonic & Financial Preservation Rules on `UPDATE`:**
     - **Shipping Spent (`actual_shipping_cost`):** Fix `L467` to:
       ```ts
       const dbShippingCost = row.actual_shipping_cost > 0
         ? row.actual_shipping_cost
         : (parseFloat(existing.actual_shipping_cost) || 0);
       ```
       *(Adopts newly added Shopify `Label:` tags and recalculates `net_profit`, while preserving Billing CSV or manual ORDERZ costs when Shopify sends `0`.)*
     - **Tracking & Carrier:** Never overwrite non-null `existing.tracking_number` or `existing.carrier_name` with `null`.
     - **Fulfillment Status:** Never downgrade `existing.fulfillment_status === 'fulfilled'` back to `null`/`unfulfilled`, and never overwrite `existing.internal_fulfillment_status`, `qa_cleared_at`, or `assembly_completed_at`.
     - **Transaction Type:** Preserve existing manually-set `transaction_type` (non-`'Standard'` / non-`'Refunded - Restocked'`).

### `[MODIFY]` `supabase/functions/shopify-force-sync/index.ts`
1. **Admin Authorization Gate (`L25-33`):** Validate `Authorization: Bearer <jwt>` via `supabase.auth.getUser(token)` and confirm `user_profiles.role === 'admin'`; return `401`/`403` otherwise.
2. **Safe URL Encoding (`L171`):** Use `encodeURIComponent(cleanOrderId)` in the Shopify orders API query string.
3. **Deterministic Webhook Event ID (`L199-208`):** Include `'x-shopify-webhook-id': \`force-sync-${internalOrderId}-${orderData.order.updated_at || Date.now()}\`` and `'x-shopify-topic': 'orders/updated'` when proxying to `shopify-webhook`.

---

## Phase 3: Frontend Vanilla JS, Packerz UX & Data-Flow Hardening

### `[MODIFY]` `assets/js/packerz-module.js`
1. **Preserve Row Identity (`fetchUnfulfilledOrders`, `L93-117`):**
   - Store `id: row.id` and `line_item_id: row.line_item_id || null` on each object pushed into `groupedOrders[row.order_id].items`.
   - Detect duplicate-line anomalies per order (duplicate non-null `line_item_id`, or identical `(sku, qty, actual_sale_price)` lines where all are `'Standard'` and `line_item_id` is null) and set `groupedOrders[row.order_id].hasDuplicateWarning = true`.
   - Render a high-contrast flex warning badge (`⚠️ DUPLICATE LINE DETECTED — HOLD PACKING`) via `window.safeHTML()` on flagged Packerz cards, and gate `ASSEMBLY COMPLETE` in the SOP terminal with a clear warning banner so warehouse staff cannot accidentally double-deduct inventory.
2. **Switch SOP Terminal DOM IDs & DB Updates to `sales_ledger.id`:**
   - Update `openPackerzSopTerminal` (`L379, 391`), `updatePackerzItemType` (`L418-428`), `loadActiveSOP` (`L560-566`), and `signoffPackerzQA` (`L1074-1124`) to key DOM elements as `qa-row-${item.id}` / `qa-btn-${item.id}` and target Supabase `.update(...)` by `.eq('id', rowId)`.
3. **Bulk Fulfill Concurrency & Duplicate Call Fix (`L2315-2399`):**
   - Guard `click_bulkAdminFulfillPackerzOrders` with `window.executeWithButtonAction` + in-flight mutex (`packerzInFlightCompletions` / `Set`) and remove the duplicate `window.teSyncTask('packerz', orderId, 'complete')` call at `L2394-2398`.

### `[MODIFY]` `assets/js/sales-module.js`, `assets/js/system-realtime-sync.js`, `assets/js/system-tools-module.js`, `assets/js/neogleamz-engine.js`, `index.html`, `assets/js/system-event-delegator.js`
1. **CSV Import Realtime Fix & Normalization (`sales-module.js:103, 174, 705, 730-756`):**
   - Normalize `order_id` (`#` prefix + `.trim()`) before grouping and deduping; dedupe within `salesPayload` as well as against `salesDB`.
   - Chain `.select()` onto `.from('sales_ledger').insert(sanitizedInsertPayload)` and push/dedupe `salesDB` using the server-returned rows (with real `id`s) so `system-realtime-sync.js:264` never double-pushes into `salesDB`.
2. **Eliminate Stale `(order_id, storefront_sku)` Writes (`sales-module.js:469-490, 1340-1354`):**
   - Update `resolveOrphanSKUMapping` and `click_commitSimToLedger` to target `sales_ledger.id` when available.
3. **Sync/Replay Button Mutexes (`sales-module.js:1896-2183`, `index.html:3008, 7699`, `system-event-delegator.js`):**
   - Give the Catalog Sync button an explicit `id`; wrap `triggerForceSync`, `triggerShopifyCatalogSync`, and `click_manuallyRunWebhook` in `window.executeWithButtonAction` + module-level in-flight booleans; block `#forceSyncInput`'s `Enter` key handler while `triggerForceSync` is in-flight.
4. **Fix Dead Refresh Hooks & Stale Sandbox Conflict Keys:**
   - Replace undefined `fetchSalesData` (`sales-module.js:1944, 2023, 2165`, `system-realtime-sync.js:44, 274`) and `loadSalesLedger` (`system-tools-module.js:2568`) with `loadData(true)`.
   - Update `neogleamz-engine.js:475` and `system-tools-module.js:2525` so billing diffs match on `id` and sales diffs prefer `line_item_id` (falling back to `id`).

---

## Phase 4: Corporate Memory Documentation Sync

### `[MODIFY]` `tools/SK8Lytz_App_Master_Reference.md`
- Update the `sales_ledger` schema & webhook section (around line `839`) to replace the stale `UNIQUE(order_id, storefront_sku)` claim with `idx_sales_ledger_order_line_item_unique` (`(order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''`), document `shopify-webhook` event-ID deduplication + bounded `23505` retry + monotonic fulfillment/shipping merge rules, and note the admin-JWT gate on `replay` and `shopify-force-sync`.

---

## Verification & Testing Plan

### Automated Gates (Required Zero Errors / Zero Warnings)
- `npm test` — all existing unit tests pass, plus add unit tests covering monotonic merge / `dbShippingCost` preservation and CSV `order_id` normalization if pure helpers are extracted.
- `npx eslint .` — 0 errors, 0 warnings across all modified Vanilla JS modules.
- Security/XSS check — confirm all new/modified DOM HTML strings in `packerz-module.js` route through `window.safeHTML()`.

### Database & Edge Function Verification
1. Run PRE-CHECK SQL against live Supabase and confirm duplicate rows & any completed-order inventory flags.
2. Push migration via `npx supabase db push` and deploy updated Edge Functions (`shopify-webhook`, `shopify-force-sync`).
3. Post-apply live SQL verification:
   - Confirm `idx_sales_ledger_order_line_item_unique` exists in `pg_indexes`.
   - Confirm Query 1 returns **0 rows** (zero remaining `(order_id, line_item_id)` duplicates).
4. Replay/concurrency verification:
   - Trigger two simultaneous `shopify-force-sync` requests (or replay a webhook twice) for a test order → verify `sales_ledger` count stays `1` per `line_item_id`, `shopify_webhook_logs` marks `'processed'`, and unauthenticated `action: 'replay'` returns `401`.
   - Test a fulfillment payload with tracking # + `Label: $5.25` tag → verify `tracking_number`, `carrier_name`, `fulfillment_status = 'fulfilled'`, `actual_shipping_cost = 5.25`, and recalculated `net_profit` update in-place without duplicating, and a subsequent `orders/updated` without `Label:` preserves `5.25`.

### Manual Browser Verification (`127.0.0.1:5500`)
1. **ORDERZ:** Open STOCKPILEZ → ORDERZ; verify previously duplicated orders now appear once with accurate financial totals; test Force Sync (pressing `Enter` rapidly in `#forceSyncInput`) and confirm single in-flight request + UI refresh via `loadData(true)`.
2. **PACKERZ:** Open FULFILLZ → PACKERZ; verify previously duplicated awaiting-assembly orders now display exact single-quantity line items; open the SOP terminal and confirm QA sign-off works per line item ID without button lockouts.
3. **Webhook Replay:** Open Webhooks Manager, click Replay on a logged event, verify admin JWT succeeds and no duplicate row is created.
