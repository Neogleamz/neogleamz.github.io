---
model: sonnet
description: "Runs whenever a Supabase table, column, index or RLS policy changes: applies the owner-approved SQL safely, verifies it read-only, blocks if a new table lacks RLS, and syncs the Master Reference. (triggers: /supabase_sync, sync the database, update schema docs)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/main*), Bash(git add tools/*), Bash(git commit*), Bash(npx supabase db query --linked*), Read, Edit, Write, Grep, Glob, mcp__supabase__execute_sql, mcp__supabase__list_tables, mcp__supabase__get_advisors
---

# Supabase Schema Sync Protocol

Runs whenever a Supabase table, column, index or RLS policy is created or changed. The rules live in CLAUDE.md § Database changes & deploys (HYBRID) and § Core safety protocols; this file is the checklist.

0. **Approval check.** The SQL step must already have been listed in plain English at the `/bucketlist` plan stop and approved ("proceed"), or been approved by the owner at the `/schema_diff` Defibrillate gate. If it was not, **HALT** and ask with a clickable approval question. One approval covers everything the plan listed; never ask twice for the same step.
1. **Write the migration.** Save the DDL to `supabase/migrations/<UTC timestamp>_<name>.sql`. It must be additive and safe for the currently deployed code (new columns nullable or defaulted; no drops or renames of anything live code reads). If it is not additive, say so in plain English and stop for the owner.
2. **Apply it.** `npx supabase db query --linked -f supabase/migrations/<file>.sql`. **Never** `supabase db push` and **never** `migration repair` without the owner's explicit yes (the remote migration history does not match the local folder). The owner never pastes SQL into the SQL Editor. The Supabase MCP is read-only; it cannot apply DDL.
3. **Reload the API cache.** If columns were added, run `NOTIFY pgrst, 'reload schema'` through the same `db query --linked` path.
4. **Verify read-only** with `mcp__supabase__execute_sql` / `mcp__supabase__list_tables`: the new columns, types, defaults, indexes and policies exist as written, and PostgREST sees the new columns (a `select` on them succeeds).
5. **RLS gate (BLOCKING).** For every new table, confirm `relrowsecurity = true` and that its policies are scoped `TO authenticated` (anon and authenticated have default `GRANT ALL`, so RLS is the only boundary). Then run `mcp__supabase__get_advisors` with type `security`. If a new table lacks RLS or the advisor flags this change, the sync **fails**: report it in plain words, stop, and do not mark the task done until it is fixed. Advisor findings that predate this change are follow-ups, not blockers.
6. **Master Reference sync.** In [tools/SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md), edit only the `## 🗄️ 3. Database Schemas (Supabase)` section (columns, types, RLS logic). Never overwrite the file. Process in chunks if it is large.
7. **Commit separately.** Hydrate first (CLAUDE.md § Ledger hydration gate), then commit the Master Reference alone as `chore(ledger): sync Database Schemas for <table>`; the migration file goes with the code commit, never with the doc commit.
8. **Follow-ups.** Per CLAUDE.md § No orphaned findings: fix in-scope items now; log the rest and tag each one (`✅ Fixed` / `📌 Tracked in` / `📥 Logged to` / `🚫 No task`).

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

After the sync, render exactly this structure. Do not summarize as prose.

### 🗄️ Schema Sync Confirmation

#### Migration Applied
```
| Field | Value |
|---|---|
| 📁 Migration File | `supabase/migrations/xxx.sql` |
| 🗄️ Table(s) Modified | `table_name` |
| ➕ Additive and old-code-safe | ✅ Yes / ❌ No (stopped) |
| 🔒 RLS (new tables) | ✅ Enabled + authenticated-scoped / ❌ BLOCKED / ⏭️ No new tables |
| 🛡️ Security advisor | ✅ No new findings / ❌ Findings (listed) |
| 💾 Applied via | `npx supabase db query --linked` + verified by read-only query |
| 🔄 API cache reloaded | ✅ NOTIFY pgrst / ⏭️ No new columns |
| 📚 Master Reference | ✅ Synced to `## 🗄️ 3. Database Schemas (Supabase)` |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |
```

#### Schema Changes
```
| Column | Type | Nullable | Default | Change |
|---|---|---|---|---|
| `new_column` | `text` | ✅ | `null` | ➕ Added |
| `old_column` | `integer` | ❌ | — | ✏️ Modified |
```

Each follow-up listed under the table ends with one tag from CLAUDE.md § No orphaned findings.

#### 🎯 Next Steps
Render a `> [!TIP]` block, e.g. "Run `/schema_diff` to confirm the live schema matches the migrations and the Master Reference."
