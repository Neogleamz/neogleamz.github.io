---
model: sonnet
description: "Read-only check of the live Supabase schema against the migration files and the Master Reference, reporting drift and logging it as follow-ups. (triggers: /schema_diff, check database, check schema, database drift)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/main*), Bash(git add tools/SK8Lytz_Bucket_List.md), Bash(git commit*), Bash(npx supabase migration list*), Read, Edit, Grep, Glob, mcp__supabase__execute_sql, mcp__supabase__list_tables, mcp__supabase__get_advisors
---

# Supabase Schema Drift Check

When the owner invokes `/schema_diff` (or asks whether the database has drifted), act as a strict **read-only** database administrator.

1. **Read-only lock.** Stop feature coding and merges. Run no state-changing database command: no `db push`, no `migration repair`, no `db query --linked` writes, no manual `INSERT/UPDATE/DDL`. Only the read-only Supabase MCP and read-only CLI listings. Writing follow-ups to the ledger (step 3) is a file edit, not a database write, so the lock still holds.
2. **Compare three sources of truth (schema level, not file level):**
   - **Live schema:** `mcp__supabase__list_tables` plus `mcp__supabase__execute_sql` on `information_schema.columns`, `pg_policies`, `pg_indexes` and `pg_class.relrowsecurity`.
   - **Migration files:** the DDL in `supabase/migrations/*.sql`.
   - **Master Reference:** the `## 🗄️ 3. Database Schemas (Supabase)` section of [tools/SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md).
   Classify every table, column, policy and index as present / missing / extra in each source. `npx supabase migration list` is a secondary column only: the remote migration history does not match the local folder (see `chore/migration-history-repair`), so "Local-only" rows there are not drift by themselves.
3. **Log follow-ups, then report.** Per CLAUDE.md § No orphaned findings, log every untracked drift row before the report ends (no extra approval needed). Hydrate first (CLAUDE.md § Ledger hydration gate: `git fetch origin main` + `git merge origin/main`, stop on conflict, re-read the ledger). Then append `{FU: <drift in words> (from schema_diff) → open}` to a matching open task, or add one bullet per row to `## 📥 Follow-up Inbox`. Commit only the ledger: `git add tools/SK8Lytz_Bucket_List.md`, then `chore(ledger): log schema drift`. Tag each row `📌 Tracked in <slug>`, `📥 Logged to Inbox` or `🚫 No task: <reason>`. Then render the mandatory output format below.
4. **Repair wait-gate (HALT).** Say: *"Read-only diagnostics complete. To repair drift, choose **Defibrillate**."* Ask it as a clickable question with "Stay read-only (Recommended)" first and "Defibrillate: start the repair" second (typing **Defibrillate** still works). Do nothing else until then. On "Defibrillate", offer exactly these options and let the owner pick:
   - **(a) New migration (default):** create `fix/schema-drift-<slug>` from fresh `main` (never commit code to `main`). Write `supabase/migrations/<timestamp>_<name>.sql` there and list the SQL in plain English; the owner's yes here is the one approval (CLAUDE.md § Database changes & deploys). Apply with `npx supabase db query --linked -f <file>`, run `/supabase_sync`, then `/ship-it`.
   - **(b) Migration history repair:** tracked in `chore/migration-history-repair`. Tag the row `📌 Tracked in chore/migration-history-repair` and do not run `migration repair` here.
   - **Never `db push`.** Never use the SQL Editor.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Render exactly this structure. Do not summarize as prose.

### 🗄️ Schema Drift Report

#### Schema Comparison Table
```
| Object (table.column / policy / index) | Live DB | Migrations | Master Reference | Status | Follow-up |
|---|---|---|---|---|---|
| `orders.note` | ✅ | ✅ | ✅ | 🟢 In sync | — |
| `orders.label_cost` | ✅ | ❌ | ✅ | 🟡 Live-only (no migration file) | 📥 Logged to Inbox |
| `orders.tax` | ❌ | ✅ | ✅ | 🔴 Missing in live DB | 📌 Tracked in <slug> |
```

#### Migration History (secondary)
```
| Migration File | In folder | In remote history | Note |
|---|---|---|---|
| `20240101_create_users.sql` | ✅ | ❌ | Remote history does not match the folder (see `chore/migration-history-repair`) |
```

#### Drift Summary
```
| Metric | Count |
|---|---|
| 🟢 In sync | N |
| 🔴 Missing in live DB | N |
| 🟡 Live-only / undocumented | N |
| 🔒 Tables without RLS | N |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |
```

#### 🔴 Critical Drift Details
For each real drift row, a `> [!WARNING]` block in plain English: what differs, what could break, and its follow-up tag.

#### 🔒 Read-Only Lock
`> [!IMPORTANT]` block: "Read-only diagnostics complete. Choose **Defibrillate** to authorize repair (new migration, or an owner-approved history repair)." Then ask the step 4 clickable question ("Stay read-only (Recommended)" first).
