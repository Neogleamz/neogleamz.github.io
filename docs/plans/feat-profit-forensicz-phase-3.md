# Plan: PROFIT FORENSICZ Phase 3 (orders header table, server view, comparison, tax by state, saved views)

**Task:** `feat/profit-forensicz-phase-3`
**Type:** numbers, backend, ui
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `docs/plans/feat-statz-profit-forensicz-1.md` section 2 roadmap batch B9 (line 120, depends on B4-B6); ADR `docs/architecture/statz-profit-forensicz.md` lines 229 (view requirements), 250 (root cause), 325 (DR-6), 334 (DR-15), 356 (Phase 3).

## Goal
Fix the root cause behind the "first active row" and "max across rows" heuristics by introducing an order-level header table, optionally expose the journal through a secure view, and add the Phase 3 analysis features to the PROFIT FORENSICZ modal.

## Items
1. **`sales_orders` header table keyed by `order_id`** (DR-15). Holds order-level money now repeated on `sales_ledger` rows (shipping, tax, total, payout, label cost, refund). Neither `sales_orders` nor `v_profit_journal` exists in `supabase/migrations/` at HEAD. Includes a backfill from `sales_ledger`, webhook writes (upsert per order), client reads, and a plan to retire the carrier-row heuristics in `assets/js/neogleamz-engine.js` (carrier row selection ~line 419). The journal builder isolates the UI, so only the builder changes.
2. **`v_profit_journal` view** `WITH (security_invoker = true)`, `REVOKE` from `anon`/`public`, exclude `*_hash` columns (ADR line 229). Revisit only if volume warrants (DR-6: about 5k orders or a second consumer); the plan must state the decision with current row counts.
3. **Period-over-period comparison** in the forensicz modal (this period vs prior period / same period last year), with a clear Empty state when the prior period has no data.
4. **Tax by state** report (uses the tax split and refunded-tax work from B6); state taken from a column on `sales_orders`, never inferred in the browser.
5. **Saved views** (named filter/group-by presets). Cache locally under the existing `sk8lytz_forensicz_v1` key or a new `sk8lytz_`-prefixed key; decide whether per-user server storage is warranted (then a new RLS-gated table).
6. **Reference sync:** `## Database Schemas` and the Mermaid blueprint (new modal controls) in `tools/SK8Lytz_App_Master_Reference.md`, per the topological-integrity and corporate-brain rules.

## Security Considerations
- `sales_orders` carries financial data: RLS enabled, `authenticated` only (same model as `sales_ledger`; note any authenticated account reads all rows, so confirm sign-ups are still disabled, open question Q-E). No `anon` grants. Webhook writes use the service role only.
- The view must be `security_invoker = true` so RLS of the caller applies; verify with an `anon` query returning zero rows.
- Saved views: names and filter text rendered with `textContent` or `window.escHTML` plus direct `window.safeHTML(x)` only; never the ternary form; no `data-click` tokens built from stored strings.
- Vanilla JS, no `var`, no frameworks; ChartJS instances `.destroy()` before repaint.

## 4-state UX and zero-refresh
- Every new panel: Loading (spinner text), Error (fixed text + fallback to the last journal), Empty, Success.
- Saved-view save/delete buttons use `window.executeWithButtonAction('btnId','Saving...','Saved!', async () => {...})`; after a mutation re-render the saved-view list and the journal (`renderProfitForensicz*` entry points in `assets/js/profit-forensicz-module.js`).

## Database Changes
- New table `public.sales_orders` (+ RLS policies, indexes, unique `order_id`), backfill from `sales_ledger`.
- New view `public.v_profit_journal` (`security_invoker = true`) if item 2 is approved.
- Possibly a saved-views table with per-user RLS (item 5 decision).
- New migration file(s) in `supabase/migrations/<timestamp>_*.sql`; additive and safe for the old code; `NOTIFY pgrst, 'reload schema'` after. Update `## Database Schemas` in the Reference in the same task.

## Deploys & Owner Approvals
Plain English, each needs an explicit yes: (1) create the new table and view in the live database (`npx supabase db query --linked -f <file>`, never `db push`); (2) run the backfill that copies order-level numbers into the new table; (3) deploy the updated `shopify-webhook` so new orders also write the header row; (4) optionally repair/replay old orders. Depends on B4-B6 being shipped and on the migration-history decision (`chore/migration-history-repair`).

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test` (journal builder reads from the header table; reconciliation to the cent unchanged), `npx eslint .`, `node scripts/xss-audit.js`.
- Read-only MCP checks: RLS enabled, no anon access, view is `security_invoker`, row counts match `sales_ledger` distinct orders.
- Manual: REVENUEZ -> STATZ -> PROFIT FORENSICZ: period comparison, tax-by-state, save/apply/delete a view.

## Files Touched
- supabase/migrations/<new>.sql
- supabase/functions/shopify-webhook/index.ts
- assets/js/neogleamz-engine.js
- assets/js/profit-forensicz-module.js
- assets/js/sales-module.js
- index.html
- tests/profit-journal.test.js
- tests/forensic-engine.test.js
- tools/SK8Lytz_App_Master_Reference.md (schema and blueprint sync)

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
