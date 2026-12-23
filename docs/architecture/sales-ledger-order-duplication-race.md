# ADR: `sales_ledger` Order Duplication Race, Fulfillment Merge Integrity & Defense-in-Depth

*Whiteboard session — 2026-12-23*

---

## 1. Context & Objectives

**Business Problem:**
Incoming Shopify orders are persisting as duplicate rows in `public.sales_ledger` sharing the exact same `order_id` and `line_item_id`. Across Neogleamz OS, this creates cascading operational and financial corruption:
- **ORDERZ (`sales-module.js`):** Renders one `<tr>` per `sales_ledger` row, displaying duplicate orders with matching Order IDs and double-counting Gross Revenue, Captured Revenue, COGS, Units Sold, and Net Profit across ORDERZ, REVENUEZ (`renderActualNetList`), CEO, and Analytics dashboards (`runForensicAccounting` in `assets/js/neogleamz-engine.js:336-456`).
- **PACKERZ (`packerz-module.js`):** Groups `sales_ledger` rows by `order_id` into a single fulfillment card (`fetchUnfulfilledOrders`, `assets/js/packerz-module.js:93-115`), collapsing duplicate rows into **one order awaiting assembly with double the items needed**. Clicking **Assembly Complete** sums `qty_sold` across every row matching `order_id`, causing a **2x inventory deduction** (`inventory_consumption`), while duplicate DOM IDs (`qa-row-${order_id}-${sku}`) lock out QA sign-off until reload.
- **Fulfillment & Shipping Accuracy:** When orders are subsequently fulfilled in Shopify (sending `fulfillments/create` and `orders/updated` webhooks, plus optional `Label: $X.XX` tags or Billing CSV uploads), existing logic either updates only the *first* duplicate row (`existingRecords.find`), leaves webhook logs permanently `'pending'`, ignores singular `payload.tracking_number`, or zeroes out a newly applied `Label:` tag cost (`dbShippingCost` bug at `supabase/functions/shopify-webhook/index.ts:467`).

**Root Structural Regression:**
`public.sales_ledger` originally enforced `UNIQUE ("order_id", "storefront_sku")` (`sales_ledger_order_sku_unique`, `supabase/migrations/00000000000000_schema.sql:2473-2474`). On 2026-06-30, migration `supabase/migrations/20260630042151_add_line_item_id_to_sales_ledger.sql` added `line_item_id` and dropped `sales_ledger_order_sku_unique` to support legitimate Shopify exchanges (two distinct line items sharing the same SKU), **without creating a replacement unique index** on `(order_id, line_item_id)`. (`tools/SK8Lytz_App_Master_Reference.md:839` still inaccurately documents the dropped constraint.)

**Objectives & Scope:**
1. **Clean up all existing duplicate `sales_ledger` rows safely** (coalescing any operational/manual fields onto the canonical winning row, then hard-deleting duplicate clones) after a read-only live pre-check.
2. **Eliminate future `sales_ledger` duplicates permanently** via a database-level partial unique index and idempotent, race-safe Edge Function handling (`shopify-webhook` and `shopify-force-sync`).
3. **Guarantee accurate instant arrival and fulfillment updates** (tracking number, carrier, fulfillment status, shipping collected, and shipping spent via `Label:` tag or Billing CSV) with non-regressing merge rules so out-of-order webhooks never clobber newer state.
4. **Harden frontend data-flow, Packerz UX guardrails, and Edge Function authentication** discovered during validation so neither manual syncs, CSV imports, same-SKU exchanges, nor unauthenticated replay calls can corrupt `sales_ledger` or `inventory_consumption`.

---

## 2. Architectural Overview (Context Level)

This fix spans the full order ingestion and fulfillment pipeline across Supabase Postgres, Supabase Edge Functions, and the Vanilla JS Command Center modules (**ORDERZ**, **PACKERZ**, **REVENUEZ**, **Realtime Sync**, and **System Tools**):

```mermaid
flowchart TD
    subgraph Shopify["Shopify Event Sources"]
        WH["Webhooks: orders/create, orders/paid,<br/>orders/updated, fulfillments/create"]
        FS["Manual Force Sync / Catalog Sync"]
        CSV["ORDERZ CSV Upload & Billing CSV"]
    end

    subgraph Edge["Supabase Edge Functions (Auth + Idempotency)"]
        FSF["shopify-force-sync<br/>- Admin JWT role gate<br/>- Deterministic x-shopify-webhook-id<br/>- encodeURIComponent(order_id)"]
        WHF["shopify-webhook<br/>- Constant-time HMAC / Admin JWT on replay<br/>- Short-circuit 23505 on shopify_webhook_logs<br/>- Bounded 23505 retry loop on sales_ledger<br/>- Monotonic merge (tracking, fulfilled, Label: cost)"]
    end

    subgraph DB["Supabase Postgres (Load-Bearing Integrity)"]
        LOGS[("shopify_webhook_logs<br/>UNIQUE(shopify_event_id)")]
        SL[("sales_ledger<br/>PARTIAL UNIQUE(order_id, line_item_id)<br/>WHERE line_item_id IS NOT NULL AND <> ''")]
    end

    subgraph Client["Vanilla JS OS Modules"]
        RT["system-realtime-sync.js<br/>sales_ledger INSERT/UPDATE/DELETE<br/>loadData(true) fallback"]
        ORD["ORDERZ (sales-module.js)<br/>- .insert().select() on CSV<br/>- # order_id normalization<br/>- id-keyed writes + button mutexes"]
        PKZ["PACKERZ (packerz-module.js)<br/>- Key DOM & QA updates by sales_ledger.id<br/>- Duplicate-line Hold Packing guardrail<br/>- Bulk fulfill mutex & dedup teSyncTask"]
    end

    WH --> WHF
    FS --> FSF --> WHF
    WHF --> LOGS
    WHF --> SL
    CSV --> ORD --> SL
    SL -->|Supabase Realtime| RT
    RT --> ORD
    RT --> PKZ
    SL -->|Direct Query| PKZ
```

### Verified Schema & Dependency Ground Truth (`00000000000000_schema.sql`)
- **`public.sales_ledger` (52 columns):** Has `id (uuid PK)`, `created_at (timestamptz NOT NULL)`, `order_id (text NOT NULL)`, `linked_order_id (text)`, `line_item_id (varchar)`, `internal_fulfillment_status (text DEFAULT 'Awaiting Assembly')`, `qa_cleared_at (timestamptz)`, `assembly_completed_at (timestamptz)`, `tracking_number (varchar)`, `carrier_name (varchar)`, `actual_shipping_cost (numeric DEFAULT 0)`, `transaction_type (text DEFAULT 'Sale')`. **Does NOT have `is_archived`.**
- **Incoming Foreign Keys / Triggers / Views / RPCs:** **None.** Zero tables reference `sales_ledger.id` (`taskz.metadata->>'linked_order_id'` references `order_id` text). `system-realtime-sync.js:270-277` already handles Realtime `DELETE` events by splicing `oldRecord.id` from `salesDB`.
- **Cleanup Disposition:** Because `sales_ledger` has no `is_archived` column, zero incoming FKs, and every financial/Packerz query aggregates all rows, **coalescing manual fields onto the canonical winning row followed by hard `DELETE` of duplicate losers inside the migration transaction is both safe and required.**

---

## 3. Industry Standard Validation

Two specialized read-only validation subagents audited the database schema, Edge Functions, and Vanilla JS frontend modules prior to drafting this ADR.

### Security & Performance (Security & Database Integrity Validator)
1. **[CRITICAL] Unauthenticated `action: 'replay'` Bypass & Payload Injection (`supabase/config.toml:399-401`, `supabase/functions/shopify-webhook/index.ts:58-68`):**
   - `shopify-webhook` runs with `verify_jwt = false` (required for Shopify webhooks), yet processes `payload.action === 'replay'` **before HMAC verification with zero JWT or role check**.
   - Line 63 uses `Object.assign(payload, logEntry.payload)` (merging the stored log *into* the attacker's body) and `topic = logEntry.topic || topic`, allowing an unauthenticated caller to inject arbitrary top-level fields (such as `tags` or `line_items`) into a `service_role` write.
   - **Required Fix:** Validate `Authorization: Bearer <jwt>` via `supabase.auth.getUser(token)` (already sent by `assets/js/sales-module.js:2148`) and confirm `user_profiles.role = 'admin'` (blocking public SK8Lytz mobile app signups enabled at `config.toml:145`); replace `Object.assign` with `payload = structuredClone(logEntry.payload)` and `topic = logEntry.topic`; add explicit CORS preflight handling.
2. **[HIGH] Missing Admin Role Gate & Raw URL Interpolation in `shopify-force-sync` (`supabase/functions/shopify-force-sync/index.ts:25-33, 171`):**
   - Lacks an explicit `[functions.shopify-force-sync]` `verify_jwt = true` config block and allows any authenticated mobile app user (`role = 'user'`) to trigger Shopify catalog crawls or arbitrary order syncs.
   - **Required Fix:** Enforce `getUser(token)` + `user_profiles.role = 'admin'`, add `[functions.shopify-force-sync]` in `supabase/config.toml`, and wrap `cleanOrderId` in `encodeURIComponent(cleanOrderId)`.
3. **[LOW] Non-Constant-Time HMAC Comparison (`shopify-webhook/index.ts:27`):**
   - Replace `base64Signature === hmacHeader` with constant-time `crypto.subtle.verify('HMAC', key, decodedHmacBytes, rawBuffer)`.
4. **Concurrency & Performance:**
   - **Event-ID Deduplication (`shopify-webhook/index.ts:75-82`):** Stop swallowing `23505` on `shopify_webhook_logs`. On `23505`, check `status` and `created_at`: if `'processed'` (or `'pending'` and `< 2 min` old), return `200 { success: true, deduplicated: true }` immediately — avoiding wasted recipe/COGS queries and duplicate processing on Shopify retries.
   - **Distinct-Topic Concurrency (`orders/create` + `orders/paid` + `orders/updated`):** Partial unique index `(order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''` physically blocks concurrent inserts at the DB layer and serves prefix queries on `order_id`. Note that PostgREST `.upsert(..., { onConflict })` cannot infer a *partial* unique index (`42P10`), so `shopify-webhook` must catch `23505` on multi-row `INSERT` and retry the full `SELECT → split → INSERT/UPDATE` cycle (bounded to max 2 retries).
   - **Fulfillment & Shipping Spent Correctness:**
     - Mark `products/*` and `fulfillments/create` webhook logs as `'processed'` (`L115`, `L126`).
     - Support both `payload.tracking_numbers?.[0]` and singular `payload.tracking_number` in `fulfillments/create` (`L119`).
     - Fix `dbShippingCost` (`L467`) from `parseFloat(existing.actual_shipping_cost) || 0` to adopt a newly non-zero Shopify `Label:` tag (`row.actual_shipping_cost > 0 ? row.actual_shipping_cost : (parseFloat(existing.actual_shipping_cost) || 0)`), preserving Billing CSV or manually entered ORDERZ shipping costs whenever Shopify sends `0`.
     - Enforce monotonic merge guards: never downgrade `fulfillment_status = 'fulfilled'` back to `null`/`unfulfilled`, never overwrite non-null `tracking_number`/`carrier_name` with `null`, and guard `lineItemId` against writing literal `"undefined"`.
   - **Deterministic Force-Sync Event ID (`shopify-force-sync/index.ts:199-208`):** Pass `'x-shopify-webhook-id': \`force-sync-${internalOrderId}-${orderData.order.updated_at || Date.now()}\`` (and topic `'orders/updated'`) instead of omitting the header.

### Vanilla JS & Data Flow (Vanilla JS & UI/UX Validator)
1. **CSV Import Realtime Double-Push (`assets/js/sales-module.js:730-756`, `assets/js/system-realtime-sync.js:264`):**
   - `PRODUCTION_SALEZ_SYNC` runs `.insert(sanitizedInsertPayload)` without `.select()`, then calls `cleanPayload.forEach(s => salesDB.unshift(s))` with `id: undefined`. Milliseconds later, Supabase Realtime broadcasts `INSERT`, `!salesDB.some(r => String(r.id) === String(newRecord.id))` evaluates to `true`, and a second copy is pushed into `salesDB` until refresh.
   - **Required Fix:** Chain `.select()` on `.insert()` and push/dedupe using the server-returned `id` (or let Realtime hydrate cleanly), normalize `order_id` (`#` prefix + `.trim()`), and dedupe within `salesPayload` itself as well as against `salesDB`.
2. **Stale `(order_id, storefront_sku)` Write Keys (`packerz-module.js`, `sales-module.js`, `neogleamz-engine.js`, `system-tools-module.js`):**
   - `updatePackerzItemType` (`packerz-module.js:418-428`), `loadActiveSOP` (`560-566`), `signoffPackerzQA` (`1074-1080`), `resolveOrphanSKUMapping` (`sales-module.js:487-490`), and `click_commitSimToLedger` (`sales-module.js:1340-1354`) still update by `(order_id, storefront_sku)` — corrupting both duplicate rows and legitimate same-SKU exchanges.
   - **Required Fix:** Carry `row.id` and `row.line_item_id` into `groupedOrders[order_id].items` and target all row-level updates strictly by `sales_ledger.id`. Update sandbox differential highlighting (`neogleamz-engine.js:475`, `system-tools-module.js:2525`) to use `id` for billing updates and `line_item_id` (falling back to `id`) for sales imports.
3. **Unguarded Sync/Replay/Bulk Triggers & Dead Refresh Hooks:**
   - Wrap `triggerForceSync` (blocking inline `Enter` on `#forceSyncInput` at `index.html:7699` while in-flight), `triggerShopifyCatalogSync` (give button an `id`), `click_manuallyRunWebhook`, and `click_bulkAdminFulfillPackerzOrders` (`packerz-module.js:2315-2399`) in `window.executeWithButtonAction` + module-level in-flight locks; remove the duplicate `teSyncTask` call at `packerz-module.js:2394-2398`.
   - Replace undefined dead calls `fetchSalesData` (`sales-module.js:1944, 2023, 2165`, `system-realtime-sync.js:44, 274`) and `loadSalesLedger` (`system-tools-module.js:2568`) with `loadData(true)`.

### UI/UX Strategy (Glanceable Warehouse Safety)
- **Eliminate SOP Terminal QA Lockout:** Key SOP terminal rows and buttons by `qa-row-${item.id}` and `qa-btn-${item.id}` instead of `qa-row-${order_id}-${sku}` (`packerz-module.js:379, 391, 1107-1124`) so multi-line same-SKU exchanges (and any anomalous duplicate rows) can never collide in the DOM.
- **Packerz Duplicate-Line Guardrail:** During `fetchUnfulfilledOrders()` grouping, detect any order containing duplicate non-null `line_item_id`s (or identical duplicate `Standard` lines with `line_item_id IS NULL`) and surface a high-contrast **"⚠️ DUPLICATE LINE DETECTED — HOLD PACKING"** badge on the Order Card plus a confirmation/lock guardrail on `ASSEMBLY COMPLETE` so warehouse staff cannot accidentally trigger 2x inventory deduction.
- **Fluid Vanilla Layout:** All warning badges and modal alerts strictly follow existing flexbox/theme CSS variables and route dynamic strings through `window.safeHTML()`.

---

## 4. Design Decisions & Trade-offs

### Decision 1: Partial Unique Index `(order_id, line_item_id)` + Bounded `23505` Retry & Monotonic Merge (**Approach A+**)
- **Chosen:** Enforce uniqueness at the database layer with:
  ```sql
  CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_ledger_order_line_item_unique
  ON public.sales_ledger (order_id, line_item_id)
  WHERE line_item_id IS NOT NULL AND line_item_id <> '';
  ```
  Combined with `shopify_webhook_logs` `23505` short-circuiting, a bounded (max 2) `23505` retry loop in `shopify-webhook/index.ts`, and monotonic merge rules (never regressing `fulfilled`, `tracking_number`, `carrier_name`, custom `transaction_type`, or Billing CSV `actual_shipping_cost`).
- **Alternative Considered — Approach B (Postgres `pg_advisory_xact_lock` + Atomic Upsert PL/pgSQL RPC):** Would strictly serialize concurrent `UPDATE`s for the same `order_id` inside Postgres (eliminating even out-of-order `UPDATE` races), but requires duplicating complex financial preservation math (COGS, returned-line net profit, manual shipping cost, transaction type preservation) in PL/pgSQL alongside TypeScript.
- **Alternative Considered — Unique Index on `(linked_order_id, line_item_id)` or `(line_item_id)` alone:** Rejected because `linked_order_id` is nullable on CSV/manual rows (whereas `order_id` is `NOT NULL` and the primary query key), and scoping by `order_id` prevents cross-platform ID collisions while supporting `order_id` prefix lookups.
- **Trade-off Accepted:** Approach A+ delivers 100% database-guaranteed duplicate prevention and safe fulfillment/shipping updates while keeping all Shopify business logic in a single TypeScript module (`shopify-webhook/index.ts`). Monotonic merge guards neutralize out-of-order webhook overwrites without introducing PL/pgSQL maintenance burden.

### Decision 2: Transactional Pre-Checked Coalesce-and-Delete Cleanup Inside the Migration
- **Chosen:** Mirror the proven pattern from `20260724125318_add_taskz_packerz_unique_index.sql` and `20260724141750_add_cyclez_packerz_unique_index.sql`:
  1. Run a **read-only PRE-CHECK query** against live `sales_ledger` before applying the migration to inspect all duplicate `(order_id, line_item_id)` groups, check for any `line_item_id IS NULL` duplicates (e.g., CSV + webhook overlap), and flag whether any already-`Completed` duplicate order caused a historical 2x `inventory_consumption` deduction that needs manual stock reconciliation.
  2. Inside the migration's single transaction (**Step 0**, immediately before `CREATE UNIQUE INDEX`), rank each duplicate `(order_id, line_item_id)` group by operational progress (`internal_fulfillment_status = 'Completed'`, `qa_cleared_at IS NOT NULL`, `assembly_completed_at IS NOT NULL`, `tracking_number IS NOT NULL`, `actual_shipping_cost > 0`, custom `transaction_type`, earliest `created_at`), coalesce non-empty/non-zero manual fields from losers onto the winner, and hard-`DELETE` the losing rows.
- **Alternative Considered — Soft-archive duplicates:** Impossible and undesirable; `sales_ledger` has no `is_archived` column, zero incoming FKs, and every financial/Packerz query aggregates all rows.

### Decision 3: Bundle Full Defense-in-Depth + Edge Function Security Fixes
- **Chosen:** Ship the DB migration, Edge Function concurrency/fulfillment/shipping fixes, Edge Function admin-JWT security fixes (`replay` & `shopify-force-sync`), frontend `sales_ledger.id` key migration, CSV `.insert().select()` realtime fix, Packerz duplicate-line guardrail, dead refresh hook cleanup, and `tools/SK8Lytz_App_Master_Reference.md` synchronization as one cohesive workstream.
- **Trade-off Accepted:** Larger surface area than a DB-only patch, but every piece directly closes either a proven duplication vector, a live 2x inventory deduction hazard, or a critical unauthenticated `service_role` write vector in the exact same Edge Functions we are already modifying and redeploying.
