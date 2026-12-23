# Plan: PROFIT FORENSICZ Go-Live (operator steps)

**Branch:** `chore/profit-forensicz-go-live`
**Logged by:** `/idea_intake` — 2026-12-23
**Parent:** [docs/architecture/statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md)

## Goal

Close the four operator items that were left as "waiting on owner yes" when PROFIT FORENSICZ shipped, so the feature is complete in production and not only in the repo.

## Scope

1. **Deploy the Shopify webhook.** The fixed code (net profit without sales tax; `refunded_amount` on the capture row) is in the repo but not deployed. Command: `npx supabase functions deploy shopify-webhook --no-verify-jwt`. Requires explicit owner approval. Never `supabase db push` from this task.
2. **Payout repair.** Run `node scripts/backfill-shopify-operational-data.js --preview` (read-only), show the owner the counts, then `--apply` only after an explicit yes. Writes `transaction_fees`, `actual_payout` and `fee_source` on historical rows.
3. **Re-check production sign-ups (Q-E).** Confirm in the Supabase dashboard that sign-ups are still disabled. Record the date and result in the ADR and in the memory note. Any authenticated account can read `sales_ledger` today, so this check is a precondition for step 4.
4. **Enable Export CSV.** Set `PF_EXPORT_ENABLED = true` only after step 3 passes. The CSV builder is already built and unit-tested.

## Security Considerations

- Steps 1 and 2 change production behavior or data. Each one needs a separate explicit yes from the owner in the conversation.
- The CSV export exposes financial rows to any authenticated account. Step 4 must not ship while step 3 is unverified.
- Do not read or edit `.env`. Use `.env.example` for any key names.

## Vanilla JS / UI Constraints

- Step 4 is a one-line constant change. No new buttons, so no Mermaid update is required unless `ensureExportButton` changes.
- The Export CSV button must keep the `executeWithButtonAction` lock and the `Export` → `Exporting...` → `Exported!` states.

## Verification

- Webhook: `npx supabase functions list` shows the new deploy time; a test order produces a row with no tax in `net_profit`.
- Payout repair: the preview counts match the apply counts; spot-check two rows in the Supabase dashboard.
- Export CSV: REVENUEZ → STATZ → PROFIT FORENSICZ → Export CSV downloads a file; the file has no `engineParts` columns.

## Files Touched

- assets/js/profit-forensicz-module.js (step 4: `PF_EXPORT_ENABLED`)
- docs/architecture/statz-profit-forensicz.md (record step 3 result and deploy date)
