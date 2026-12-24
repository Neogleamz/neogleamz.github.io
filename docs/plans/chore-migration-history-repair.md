# Plan: Migration History Repair (register already-applied migrations)

**Task:** `chore/migration-history-repair`
**Type:** backend, tooling
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `CLAUDE.md:41` ("never `migration repair` without the owner's explicit yes (the remote migration history does not match the local folder)"), `tools/SK8Lytz_App_Master_Reference.md:542`, and the header of `supabase/migrations/20261224010000_add_sales_ledger_postage_source.sql:1-3` (applied via `db query --linked`, not `db push`).

## Goal
Make the Supabase CLI's migration history match reality so `supabase migration list` and `supabase db diff` are trustworthy, without replaying any SQL and without ever running `db push`.

## Items
1. **Read-only comparison first.** List local files in `supabase/migrations/` (7 at HEAD: `00000000000000_schema.sql`, `20260617120000_harden_anon_rls.sql`, `20260630042151_add_line_item_id_to_sales_ledger.sql`, `20260724125318_add_taskz_packerz_unique_index.sql`, `20260724141750_add_cyclez_packerz_unique_index.sql`, `20261223071428_add_sales_ledger_line_item_unique_index.sql`, `20261224010000_add_sales_ledger_postage_source.sql`) against the remote history (`npx supabase migration list --linked`, read-only). Report which local ids are missing remotely (expected: at least `20261224010000`) and any remote ids with no local file.
2. **Verify each missing migration is actually applied** with read-only checks (Supabase MCP, read-only): column/index/policy presence. A migration that is not applied must NOT be registered as applied.
3. **Resolve the Reference contradiction.** `tools/SK8Lytz_App_Master_Reference.md:542` says "remote migration history is empty"; the task notes say the remote list ends at `20261223071428`. Reconcile with the real output of item 1 and correct the sentence.
4. **Register on the owner's explicit yes only.** Present the exact command and id list, wait for a clear "yes": `npx supabase migration repair --status applied <ids>`. The baseline `00000000000000_schema.sql` stays unregistered or is registered only if the owner decides; never replay it.
5. **Re-run `migration list`** and confirm local == remote; record the result.
6. **Guardrails.** Keep "never `db push`" in `CLAUDE.md` and the Reference; add the post-repair state and the safe-apply recipe (`db query --linked -f <file>`, then `migration repair` for that id) to the Reference Database section.

## Security Considerations
- `migration repair` writes to `supabase_migrations.schema_migrations` only; it executes no DDL, but a wrong status can cause a later `db push` to replay (or skip) SQL against production. This is why it is gated on an explicit owner yes.
- Do not read or print `.env`, access tokens, or the database password; the CLI uses the linked project login.
- No client code changes.

## Database Changes
No schema change. One metadata change in the remote migration history table (item 4), only after approval.

## Deploys & Owner Approvals
Owner approval required, in plain English: "Mark these N migrations as already applied in Supabase's migration log." Nothing is deployed and no table is altered. Never `db push`.

## Out-of-scope findings
- (none logged yet)

## Verification
- `npx supabase migration list --linked` before and after (paste both into the PR notes).
- Read-only MCP queries proving each registered migration's objects exist.
- `npm test` unaffected (docs-only change in-repo).

## Files Touched
- supabase/migrations/ (read-only; no edits)
- tools/SK8Lytz_App_Master_Reference.md (sync at /wind-down)

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
