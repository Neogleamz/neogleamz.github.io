# Plan: Backend Security Follow-ups, Batch 2 of 6 (system-level database settings: default table rights, default function rights, extension placement)

**Task:** `chore/backend-security-followups`  **Type:** security, backend
**Linked plan (baseline, read-only, not edited):** `docs/plans/chore-backend-security-followups.md` (the master plan: batch split, options table Q2 to Q4, owner question 6, Roadmap R2). Batch 1 of 6 is shipped. Models followed: `docs/plans/chore-backend-security-hardening-pass2.md` and its `_ROLLBACK.sql` (owner-rights function migration, rollback, source-reading test).
**Written:** 2026-12-24 by the implementation planner.
**Live database checks:** only read-only queries were run (`pg_class` flags and ACLs, `pg_default_acl`, `pg_policies`, `pg_roles`, `pg_auth_members`, `pg_extension`, `pg_depend`, `pg_proc` flags and ACLs, `cron.job` headers, `information_schema.columns`, and aggregate counts or newest timestamps with no row content). No INSERT/UPDATE/DELETE/DDL was run. No `.env` file was read. The Supabase advisor tool (`get_advisors`) is **not available to the planner** (only `list_tables` and `execute_sql` are); the advisor check is a main-session step, with catalog-query equivalents given below in case the tool is missing there too.

> **Public-repository wording rule.** The items behind this batch are not all fixed yet and this repository is public. This plan names no table, function, policy, trigger or extension that is exposed and not yet fixed, describes no attacker behaviour, and writes no "X still does Y" lines. Items are referred to by letter (D1 to D3) and category. All object names, live counts and findings go into `scratch/backend-followups-details.md` (gitignored; the main session appends a `## Batch 2` section from the planner's report). The migration, its test and the rollback section may name objects only **after** the migration has been applied and verified (hold rule below).

## Batch split (plain English)
Batch 1 of 6 shipped (the two Shopify edge functions). This is **Batch 2 of 6: system-level database settings.** Batches 3 to 6 are unchanged from the master plan and each still gets its own plan and approval.

| Item | What it is (plain English) | Needs SQL? | Decision |
|---|---|---|---|
| **D1a** | The logged-out and logged-in database roles hold a long list of blanket rights on every app table, beyond what row security uses. Four of those rights are never used by the data API; many write rights are held on tables where no row-security rule lets that role write. | **Yes** (rights only) | Remove the four never-used rights everywhere; remove logged-out write rights where no rule uses them; change the defaults for new tables. |
| **D1b** | Platform-owned relations: our migration role may not be able to change them. | **Maybe** (decided by a rolled-back probe) | If the probe shows our role cannot change them, record the limit (Q4). |
| **D2** | New database functions are executable by everyone (and by the logged-out and logged-in roles) until someone closes them. | **No** (docs and a read-only audit script) | Option A: leave the platform default, add a written rule plus a repeatable read-only listing. Option B is explained honestly below and is not recommended. |
| **D3** | Two platform extensions (not just the one named in the ledger) are installed in the `public` schema and cannot be moved with a simple command. | **No** (docs only) | Option A: leave in place, document, and add the read-only listing to the audit script. |

So: **one small SQL file (D1a, plus D1b only if the probe allows it), and documentation for D2 and D3.** Nothing here touches JavaScript, HTML, CSS or an edge function.

## Goal / Architecture
Remove rights nobody uses so that a future mistaken row-security rule cannot, by itself, open a table to a logged-out caller, while keeping every path that a current policy or function relies on working: logged-out telemetry intake, the daemon heartbeat row, the logged-out-callable functions, every logged-in Hub and mobile-app path, and every service-role (server) path.

Facts verified live (read-only, 2026-12-24; names in scratch):
- **Who can log in.** The logged-out and logged-in API roles cannot log in directly (no login flag); they are only reachable through the API gateway with the public key or a user token. Any client that connects with a database connection string uses the owner role or the service role, which this batch never touches. So **owner question 6 (direct connection or API?) only matters if some client logs in directly as the logged-out or logged-in role, which the role settings rule out.** The safe default (assume API with the public key) is therefore low risk, and a rehearsal proves it anyway.
- **Platform-owned relations** are owned by a role our migration role cannot assume, so only a rights change might work there; a rolled-back probe settles it.
- **Our 62 app tables** are owned by our migration role, all have row security on, and carried the platform's default blanket rights for the logged-out and logged-in roles (every table right, including the four never-used ones); one table was already read-only for them. The default-rights entries for tables our role creates in `public` held the same blanket list.
- **Nothing relies on the four rights.** The data API only issues SELECT, INSERT, UPDATE and DELETE. A search of the repository's JavaScript and the live function bodies found no TRUNCATE, table lock, vacuum, analyze, reindex, cluster or materialized-view refresh. There are no materialized views. Foreign-key checks and trigger firing do not need those rights for the calling role.
- **Row-security rules that name the logged-out role** (directly or through "all roles") cover a small set of tables, whose rights are kept by design. Every other table carries no rule for the logged-out role, so its INSERT/UPDATE/DELETE rights are dead weight there. At plan time: 148 (table, command) pairs were removable and 35 kept. At build time, after the insert-or-update safety rule, the live figures are 142 removable and 41 kept, across 52 tables with at least one removal.
- A read-only **completeness check** was written: for every policy row, expand "all commands" and "all roles" and test `has_table_privilege` for the logged-out and logged-in roles. At plan time it returns **0 missing rights**. Running it after the change and getting 0 again is the central proof that no policy-backed path lost a right.
- **Recent traffic on the telemetry and heartbeat paths is sparse** (the newest rows are weeks to months old). A plain "newest timestamp moved" comparison therefore proves nothing by itself; the rolled-back rehearsal is the real proof, and the owner's app/daemon observation is a supporting check.
- **Default function rights.** The default-rights entries for new functions in `public` (for both the migration role and the platform admin role) grant execute to the logged-out, logged-in and service roles, and PostgreSQL itself adds execute for everyone (`PUBLIC`). A per-schema default change cannot remove the built-in `PUBLIC` execute (documented PostgreSQL behaviour, to be re-proven by a rolled-back probe only if option B is chosen). This is why option B is not a clean change (see the options table).
- **Extensions.** Two platform extensions are registered in `public`. Both are non-relocatable and platform-owned, and moving either needs a drop and recreate that our role may not be allowed to do.
- **Master Reference drift found** (corrected in this batch's `chore(ledger)` commit): the Database Functions text overstated how uniformly the older owner-rights functions are configured. Their review is tracked in the ledger.

## Type
`[Type: security]` kit: threat-model each rights change, read-only probes, a rolled-back role-simulation rehearsal, neutral wording, `node scripts/xss-audit.js` (no change expected). `[Type: backend]` kit: live schema read first; **architecture options table** (below); **rollback SQL written in advance** (before apply); **advisor check** before and after (tool or catalog equivalents); additive, reversible SQL; Master Reference sync. The security scout runs alongside. Because this changes database rights (RLS is the only boundary), the dispatcher should run the **implementer on `opus`** (CLAUDE.md § Model & Effort Tiering: RLS/security file).

## Global Constraints
- **Vanilla only.** No JavaScript, HTML or CSS is changed in this batch. No new npm package or CDN library (dependency gate). No `var` in anything new (the one new tracked script is SQL, the test is Node `const`/`let`).
- **Web Bluetooth only:** not touched. **Flexbox, 48px tap zones, Close buttons, 4-state UX, `window.executeWithButtonAction` (Save → Saving... → Saved!), zero-refresh and `window.safeHTML`/`textContent` rules: not applicable**, because no button, modal or screen is added or changed and no mutation is added to the browser. Render functions to re-invoke: none. Regression to watch instead: every existing Hub screen that writes as a logged-in admin (they keep their ordinary table rights) and the Hub backup export/restore.
- **XSS:** no new sinks. `node scripts/xss-audit.js` output must be unchanged.
- **RLS is the only security boundary** (the anon key is public). This batch changes **no policy and no RLS flag**. It removes rights only. New tables keep RLS-on-by-default behaviour (the platform's auto-enable trigger stays); no new table is created here.
- **Additive and safe for the old code.** One transaction. Only `REVOKE` and `ALTER DEFAULT PRIVILEGES ... REVOKE` (no grants in the forward file). Never touches `service_role`, the owner role, `SELECT`, views, sequences, functions or any policy. Rollback written and tested before apply.
- **Database changes follow HYBRID:** `supabase/migrations/<timestamp>_tighten_default_rights.sql` applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`; never `supabase db push`, never `migration repair`, never the SQL Editor; no `NOTIFY pgrst` needed (no column or signature change); the MCP stays read-only.
- **Hold rule (public repository).** The migration, its test and the new rollback section necessarily name objects. They are written to the working tree but are **not `git add`-ed, committed or pushed until the migration has been applied and verified in production.** The rollback section is an edit to an already tracked file, so the dispatcher must stage **explicit paths** in the batch commit and never use `git add -A`/`-u` before apply. Header comments in all three describe categories and intent only (the test enforces this). This plan file is neutral and may be committed at any time.
- Ledger and Master Reference edits go in a separate `chore(ledger)` commit, never mixed with code; wording stays category-level.

## Review Focus (riskiest first)
1. **Removing a right that a legitimate path needs.** Logged-out telemetry intake inserts, the daemon heartbeat row, the logged-out-callable functions, upserts (which need more than INSERT), and the mobile app's own tables. Mitigations: the policy-driven (not hand-typed) removal, the in-migration self-check that aborts the whole transaction if any policy-backed right is missing, the completeness query before and after, and the rolled-back rehearsal.
2. **Policy shapes the removal rule might misread.** Rules written for "all roles" count for the logged-out role; "all commands" rules expand to four commands; upserts need SELECT and UPDATE too. A misread would remove a needed right (fails loudly as a permission error) or keep a dead one (harmless). The rule must lean towards **keeping**.
3. **Rollback exactness and blast radius.** The rollback must not re-open the views hardened in the first round (so it must loop over real tables only, never "all tables in schema"), and must restore the new-table defaults. One table that held no write rights before will get them back (row security still denies); this is accepted and written in the rollback header.
4. **Platform-owned relations.** A non-owner revoke can silently do nothing (a warning, not an error). The probe must read the result back with `has_table_privilege` instead of trusting the statement.
5. **Public wording and commit timing.** No unfixed object names in tracked text; tests name only what is fixed; the tracked rollback file stays unstaged until apply; Master Reference text says "category" for open items.

## Architecture options (backend kit)
Decision points; defaults are in the Owner Questions. Wording is neutral on purpose.

| # | Decision | Option A | Option B | Option C | Default |
|---|---|---|---|---|---|
| R1 | Scope of the table-rights cleanup (D1a) | Remove only the four rights the data API never uses (all app tables, plus new-table defaults) | A, **plus** remove logged-out INSERT/UPDATE/DELETE wherever no row-security rule lets the logged-out role do that (existing tables, computed from the policies at apply time) and in the new-table defaults | Leave as is (row security already blocks) | **B**. Cost: a client that sends a write which row security silently ignores today would now get a permission error instead; a new logged-out-writable table needs an explicit grant next to its policy (a loud, one-time failure). Benefit: a future too-broad rule cannot open a table to logged-out writes by itself. If you want less change, pick A. |
| R2 | How the logged-out removal is expressed (only if R1=B) | Computed from `pg_policies` at apply time inside one transaction, with a self-check that aborts if any policy-backed right is missing | A fixed per-table list written at build time | n/a | **A** (no table names in the tracked file for tables that stay writable; the self-check and the completeness query guard it). The fixed list is the fallback if the owner prefers to read every table. |
| R3 | Platform-owned relations (D1b) | Rolled-back probe first; change their rights **only if** the probe shows our role can | Add a guard (touches a platform object) | Accept and document the limit | **A, and C if the probe shows it cannot** |
| R4 | Default function rights (D2) | Leave the platform default; add a written rule ("close new functions in the same migration unless logged-out access is intended") and a repeatable read-only listing script | Change the defaults so new functions start closed. **This is not a per-schema change:** the built-in everyone-execute is global, so the only way to remove it is a **global** default revoke for the migration role, which would also apply to functions that role creates in other schemas (for example when an extension is installed), plus per-schema revokes for the logged-out and logged-in roles. Risk: a future extension install or an app function silently becomes uncallable for the roles that need it | Add an automatic guard that closes each new function after creation (event-trigger style); heavier, needs more platform rights, not tried | **A** (B has side effects outside `public` and could silently break a future mobile-app function; revisit after the mobile app's function list is confirmed) |
| R5 | Extension placement (D3) | Leave both in place and document; add a read-only listing of extension schemas to the audit script | Drop and recreate in the `extensions` schema in a maintenance window (high risk; our role may lack the right) | Leave and silence the advisor note | **A** (no functional gain; documented as accepted) |

## Files Touched (exact)
One implementer for all four code files (one SQL file, so no parallel split):
- `supabase/migrations/<timestamp>_tighten_default_rights.sql` (new; timestamp chosen at build time, later than `20261224180000`; **untracked until applied**)
- `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (edit: add a "Batch 2 of 6" section **above** the Batch 1 section, newest first, written **before** apply; **tracked file, keep unstaged until apply**)
- `tests/default-rights-migration.test.js` (new; source-reading test of the migration, the rollback section and the audit script; **untracked until applied**)
- `scripts/db-rights-audit.sql` (new; read-only SELECT queries only, no object names; the repeatable listing check for D2 and D3 and the rights completeness check for D1; safe to commit with the batch)

After apply and verification, in a separate `chore(ledger)` commit (not a parallel code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (`## Database Schemas`: new "Table Rights & Defaults" subsection; correct the "Database Functions: Execute Rights" drift lines; D2 rule and where the audit script lives; D3 decision in category wording)

Scratch only (gitignored): `scratch/backend-followups-details.md` (`## Batch 2` section, appended by the main session from the planner's report), `scratch/followups-b2-before/` (before-image: table ACL snapshot, default-rights snapshot, policy snapshot with a hash, completeness result, counts), `scratch/followups-b2-probe-systemtable.sql` and `scratch/followups-b2-probe-rls.sql` (rolled-back probes), `scratch/followups-b2-rehearsal.sql` (the migration body ending in `ROLLBACK` plus the role-simulation matrix), `scratch/followups-b2-keep-pairs.json` (the pairs that must stay, used locally by the test when present).

Not touched (listed so nobody edits them by mistake): `supabase/config.toml`, `supabase/functions/*`, every earlier migration, every baseline plan, `assets/js/*`, `index.html`, `docs/plans/chore-backend-security-followups.md`.

## Implementation Steps
Test-first is not mandatory (none of these are `assets/js/*-engine.js` files), but write the test and the rollback section before the migration and watch the test fail first. **Order of operations is fixed so the hold rule holds:**

**Gate G0: before-image (Claude, read-only, saved to `scratch/followups-b2-before/`).** Table ACLs (`relacl`) of every app table and view, the default-rights rows, the policy list with a hash, the per-role right counts, the completeness result (expect 0), the function default rows, the extension list, advisor output (or the catalog equivalents), and the newest timestamps of the telemetry and heartbeat tables. Verify: files exist and are non-empty. These feed the rollback and the after-comparison.

**Gate G1: probes (Claude, via the CLI; each is one transaction that ends in `ROLLBACK`; listed under Production Changes).**
- *Probe A (platform-owned relation rights):* `npx supabase db query --linked -f scratch/followups-b2-probe-systemtable.sql`. Inside the transaction: print `current_user` and the table's owner; try to remove the non-read rights from the two roles; **read the result back** with `has_table_privilege` for each right and role; `ROLLBACK`. Decision rule (fixed now so no second approval is needed): if every non-read right reads back as removed, the migration includes the matching `REVOKE` for that table; if any reads back as still held, the migration omits the platform-owned relation, the item is recorded as a limit, and owner question 4 decides what follows.
- *Probe B (row security on the platform-owned relation):* a separate one-statement transaction that tries to enable row security there and is expected to fail with an ownership error (separate because an error aborts a transaction). Purpose: prove, not assume, that D1b "enable row security" is impossible for our role. If it unexpectedly succeeds, stop and replan (it would also need a read-only policy and a test).
- *Probe C (only if the owner picks D2 option B):* re-prove that a per-schema revoke cannot remove the built-in everyone-execute on a throwaway function (rolled back).

**Step 1: test first.** `tests/default-rights-migration.test.js` (see Test Plan). Verify (expected to fail until Step 4): `npx jest tests/default-rights-migration.test.js`.

**Step 2: rollback section first.** Add the "Batch 2 of 6" section to `docs/plans/chore-backend-security-followups_ROLLBACK.sql` **before applying anything** (see Database Changes for its content). Verify: the test's rollback blocks.

**Step 3: audit script.** `scripts/db-rights-audit.sql`: SELECT-only queries, no object names, header explains how to run it (`npx supabase db query --linked -f scripts/db-rights-audit.sql` or pasted into the read-only MCP): (1) completeness check (policy-backed rights missing; expect 0); (2) app tables where the logged-out or logged-in role holds any of the four never-used rights (expect none); (3) tables where the logged-out role holds a write right with no rule for it (expect none after this batch); (4) functions in `public` executable by everyone or the logged-out role (compare with the documented list); (5) extensions and their schemas; (6) tables without row security; (7) default-rights rows. Verify: the test's read-only assertion.

**Step 4: migration** `supabase/migrations/<timestamp>_tighten_default_rights.sql`, inside one `BEGIN; ... COMMIT;`. Header comment: purpose by category, task slug, plan path, rollback path, date, apply command; no object names, no weakness language. Statement order:
1. Record the "before" counts into a temporary holder (how many app tables the logged-out and logged-in roles can SELECT; service-role right counts), for the self-check.
2. **Default rights for new tables** (migration role, schema `public`): `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES FROM anon, authenticated;` and (if R1=B) `... REVOKE INSERT, UPDATE, DELETE ON TABLES FROM anon;`. No change to the function and sequence defaults.
3. **Existing app tables** (one `DO` block looping over tables only, never views, owned by the migration role in `public`): revoke the four never-used rights from the two roles; (if R1=B) revoke INSERT, UPDATE or DELETE from the logged-out role on a table when no policy row for that command (or "all commands") names `anon` or `public`. **Insert-or-update safety:** on any table where the logged-out role keeps INSERT, its UPDATE right is kept too, because an insert-or-update request (upsert) needs the update right even when no row conflicts, and the external apps' request shapes are unknown. The rule leans to **keeping**: any doubt keeps the right.
4. **Platform-owned relations (only if Probe A passed):** one `REVOKE` of its non-read rights from the two roles. Read rights and the everyone-read right stay.
5. **Self-check `DO` block** (aborts and rolls back the whole transaction on any failure): (a) for every policy row in `public`, for each command it covers and each of the two roles it applies to, the right is still held; (b) no app table still holds any of the four rights for either role; (c) SELECT counts for both roles equal the step-1 counts; (d) service-role and owner right counts unchanged; (e) the number of policies is unchanged.
Verify: `npx jest tests/default-rights-migration.test.js` (all pass), `npx eslint .`, `node scripts/xss-audit.js` (unchanged), `git status` shows the new files **untracked**, the rollback file **modified and unstaged**, and nothing else changed.

**Step 5: rehearsal (Claude, via the CLI, rolled back).** `scratch/followups-b2-rehearsal.sql` = the migration body with its final `COMMIT` replaced by a verification block and `ROLLBACK`. It proves the migration runs clean as this role. After the revokes, still inside the transaction, it switches role and runs the matrix, recording each result in a temporary table and ending with one SELECT:
- as the **logged-out role**: each rule-backed insert **and the same insert sent as an insert-or-update**, and each rule-backed update, are **not refused for a missing right** (success, or a row-security / uniqueness / check error all count as pass; only a permission error fails); the logged-out-callable functions still run; a write to a table with no logged-out rule and a TRUNCATE on an app table **are refused for a missing right** (expected).
- as the **logged-in role with a synthetic user id** (not a real account): ordinary reads and writes to a table with a logged-in rule are not refused for a missing right; the group-save function works for a fresh id.
- as the **service role**: reads and writes to every app table still work.
- as the **owner role**: unchanged.
Nothing is stored (`ROLLBACK`). If any "expected pass" fails, fix the migration, never loosen the check.

**Step 6: validation swarm (dispatcher):** xss-validator, test-lint-runner, test-guide-generator per CLAUDE.md. Hold rule still applies: no commit yet.

**Step 7: apply and verify (dispatcher, after the swarm is clean).**
`npx supabase db query --linked -f supabase/migrations/<timestamp>_tighten_default_rights.sql`
then Claude runs the read-only checks in the Test Plan. Only then is the batch committed (migration, rollback edit, test, audit script, plan) by explicit paths, and the Master Reference is written in its own `chore(ledger)` commit.

**Step 8: owner observation (supporting check, see Test Plan).**

## Test Plan
**Automated (CI via `npm test`; source-reading style like `tests/anon-policy-migration.test.js` and `tests/function-access-migration.test.js`).** `tests/default-rights-migration.test.js` reads the migration, the Batch 2 rollback section and the audit script as text, tokenizes them (dollar-quoted `DO` bodies respected, comments removed from statements), and asserts. **The test names only what this batch fixes: role names, rights names, the `public` schema and, only if Probe A passed, the one platform-owned relation. It never lists tables that stay writable or anything that stays open; counts replace names.**
- *Files:* exactly one migration ends with `_tighten_default_rights.sql`; its stamp is later than `20261224180000` and unique; the rollback file contains a "Batch 2 of 6" section placed above the "Batch 1 of 6" section; the audit script exists.
- *One transaction:* exactly one `BEGIN` (first) and one `COMMIT` (last) in the migration and in the Batch 2 rollback section.
- *Forward file is revoke-only:* no `GRANT` statement; no `DROP`, `TRUNCATE`, `DELETE FROM`, `UPDATE` or `INSERT` at the top level; no `CREATE`/`ALTER`/`DROP POLICY`; no `ENABLE`/`DISABLE ROW LEVEL SECURITY`; no `ALTER TABLE`, `ALTER FUNCTION`, `CREATE FUNCTION`, `NOTIFY`; no statement or dynamic string names `FUNCTIONS`, `SEQUENCES`, `EXECUTE ON` (so D2 option A really means no SQL), `service_role`, `postgres` as a revoke target, `PUBLIC` as a revoke target, `SELECT` as a revoked right, `VIEW`.
- *Never-used rights:* the four rights (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) appear together, for both roles, in the default-rights statement and in the table loop.
- *Default-rights statements:* exactly the planned `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ... ON TABLES FROM ...` statements, no global (no `IN SCHEMA`) default change, nothing for the platform admin role.
- *Table loop:* iterates only real tables (`relkind` in `r`, `p`) owned by the migration role in `public`; the logged-out write removal reads `pg_policies`, treats `ALL` as all four commands and `public` as including the logged-out role, and removes only INSERT, UPDATE, DELETE from the logged-out role (never from the logged-in role). A small **rule-mirror** in the test evaluates the same selection logic in JavaScript on a fixture of policy rows (an `ALL` rule, a `public` rule, an `anon`-only insert rule, a logged-in-only rule, no rule) and asserts the expected keep/remove sets, so a change in the rule is caught without a database.
- *Self-check:* present, after all revokes and before `COMMIT`, contains `RAISE EXCEPTION`, covers the five checks (a) to (e) by keyword.
- *Platform-owned relations:* if Probe A passed, exactly one statement names it, revokes only non-read rights, from only the two roles; if it did not pass, **no statement names it** (the test branches on a constant set by the implementer from the probe result, recorded in the file header of the test).
- *Neutral wording:* the header comments of the migration, the rollback section and the audit script contain none of a forbidden-word list ("exploit", "vulnerab", "attack", "leak", "steal", "inject", "bypass", "abuse", "weakness", "malicious", "hijack", "spoof", "escalat", "harvest", "insecure") and no `public.<name>` identifier.
- *Rollback section:* restores the four rights for both roles with a loop over real tables only (no `ON ALL TABLES IN SCHEMA`, which would re-open the earlier-hardened views), restores the logged-out INSERT/UPDATE/DELETE rights (if R1=B), re-grants the new-table defaults with `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ...`, restores the system-table rights only if the forward file touched it, and never changes policies, row-security flags, functions or views.
- *Audit script:* every statement starts with `SELECT`, `WITH` or a comment; none contains `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `CREATE`, `GRANT`, `REVOKE`, `TRUNCATE`.
- *Local-only extra (runs only if `scratch/followups-b2-keep-pairs.json` exists):* no removal in the migration's decision rule contradicts the saved keep list (evaluated by the rule-mirror against the saved policy snapshot).
- Run: `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit unchanged.

**Live read-only checks by Claude (read-only Supabase MCP; before from G0 and after apply).**
1. *Rights counts per role* (tables where the role holds each right). Build-time expected after (app tables owned by the migration role): the four rights: 0 for both roles; logged-out INSERT/UPDATE/DELETE: 16/16/9 (rule-backed rights plus the insert-or-update safety rule); logged-in INSERT/UPDATE/DELETE and SELECT for both roles unchanged; service role and owner role unchanged for every right.
2. *Completeness check = 0* (policy-backed rights missing).
3. *Default rights:* the table rows for the migration role in `public` read, for the logged-out role `r` (or `arwd` if R1=A), for the logged-in role `arwd`, for service and owner `arwdDxtm`; the function and sequence default rows are **byte-identical** to G0 (D2 option A means they must not move).
4. *Unchanged things:* policy count and hash equal G0; every view's rights equal G0 (first-round view hardening intact); function execute rights equal G0; extension list equal G0; row-security flags equal G0 (62 on, 1 off).
5. *Advisor check:* run `get_advisors` (security) in the main session before and after if the tool is available there; expected: no new finding, the same platform-owned notices before and after. Catalog equivalents if the tool is missing: the audit script's sections 5, 6 and 8. Compare before and after.
6. *Audit script:* run `scripts/db-rights-audit.sql` once after apply; its function listing is compared with the documented list (the list lives in scratch).
7. *Traffic sentinel:* newest timestamps of the telemetry intake tables and the heartbeat row, before and after (see Manual). Because recent traffic is sparse, a delta only counts if the owner performs the action below.
- No customer rows are read; counts and timestamps only.

**Rolled-back rehearsal and probes via the CLI** (the MCP is read-only; listed under Production Changes). Matrix in Step 5. Results table pasted into the task note.

**Manual (owner; the final tagged guide is generated at task end):**
- **Mobile app, logged out** [WRITES DB, small]: open the SK8Lytz app logged out, use it for a minute (telemetry is sent on use), close it. Claude then reads the newest telemetry timestamps (read-only) and compares with G0.
- **Mobile app, logged in** [WRITES DB]: sign in, create or edit a device group, open the crew screens; everything works.
- **Daemon** [WRITES DB, only if you run it]: start the background daemon for a minute after apply; Claude confirms the heartbeat timestamp moved. If it is not in use, say so: the rehearsal already proves the heartbeat insert and update are still allowed.
- **Hub** [WRITES DB]: as an admin, open one screen in each of STOCKPILEZ, MAKERZ, FULFILLZ and NEXUZ and save one harmless edit (or open and close the NEXUZ backup export) to confirm ordinary logged-in writes are unchanged. Zero-refresh behaviour is unchanged (no client edit).

## Production Changes (owner approval)
Your "proceed" for Batch 2 approves all of the following, once:
- **SQL, applied during /bucketlist after validation** with `npx supabase db query --linked -f supabase/migrations/<timestamp>_tighten_default_rights.sql` (never `db push`, never pasted into the SQL Editor), project `qefmeivpjyaukbwadgaz`. In plain English, all inside one transaction that undoes itself if its own safety check fails:
  1. On every app table, remove four database rights that the data API never uses (table-wide wipe, rule changes, trigger creation, maintenance commands) from the logged-out and logged-in roles.
  2. (Default yes, owner question 3) On every app table, remove the logged-out role's insert, update and delete rights wherever no row-security rule lets a logged-out caller do that. Rights that a rule uses are kept. Reading is never touched.
  3. Change the defaults so tables created later start without those rights (and, with item 2, without logged-out write rights until a migration grants them next to its rule).
  4. Only if the rolled-back probe shows our role is able to: remove the non-read rights on the platform-owned relations. If it is not able, nothing is done there and you decide the follow-up (owner question 4).
  5. A built-in safety check inside the transaction: if any right a current row-security rule needs is missing afterwards, the whole change is cancelled.
  Additive in effect and safe for the old code; reversible with the Batch 2 section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (applied only on your say-so).
- **Read-only before/after snapshots** (queries only; before-image saved in `scratch/`).
- **Three rolled-back test transactions via the CLI** (`npx supabase db query --linked -f scratch/followups-b2-probe-systemtable.sql`, `... probe-rls.sql`, `... rehearsal.sql`): they try the changes and role-simulated writes against production and always end in `ROLLBACK`, so no row or right is stored. Listed because each is a write attempt on production that is always undone. (Probe C exists only if you choose option B for D2.)
- **Edge-function deploys:** None expected.
- **Production data writes:** None (rights and default-rights settings only; the probes are rolled back). During your manual test, the app and Hub write the usual small rows.
- **Docs only:** D2 (written rule plus the read-only audit script) and D3 (documented decision), plus the Master Reference corrections, in the `chore(ledger)` commit.
- **Not run:** any policy change, any row-security change, any function, sequence or view change, any default-rights change for functions or sequences, `NOTIFY pgrst, 'reload schema'` (no column or signature change), `supabase db push`.
- **Rollback for Batch 2:** `npx supabase db query --linked -f` on the Batch 2 section of the rollback file, copied to a temporary file (the file holds one section per batch; the header explains which part to run). No data to restore.

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit is required.

## Database Changes
**Live snapshot used for the decisions** (read-only, 2026-12-24; details in scratch): 62 app tables owned by the migration role, all with row security on; platform-owned relations outside our role's control; both API roles held the platform's full blanket rights on every app table; the default-rights rows in `public` granted the same blanket sets; completeness check = 0 missing.

**Changes (one transaction, rights only; no table, column, policy, row-security flag, function, sequence, view or data change):**
- `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE <four rights> ON TABLES FROM anon, authenticated` (and, if R1=B, `REVOKE INSERT, UPDATE, DELETE ON TABLES FROM anon`).
- A loop over the real app tables for the four rights (both roles) and, if R1=B, the policy-derived logged-out write removal.
- If Probe A passed: a `REVOKE` of the non-read rights on the platform-owned relation.
- A self-check block that raises an exception (cancelling the transaction) if any policy-backed right, SELECT right, service-role/owner right or the policy count differs from the before-state.
- **Unchanged on purpose:** SELECT everywhere; every right of the service and owner roles; the logged-in role's INSERT/UPDATE/DELETE (reviewed in a later batch, see Out-of-scope); views; sequences; function execute rights and their defaults; extension placement; every policy.

**Rollback (planned content of the "Batch 2 of 6" section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql`; written from the G0 before-image before apply; names appear only in the file itself and only after apply is verified):**
1. Header (comment lines, neutral): purpose; plan path; migration name; "apply only on the owner's say-so" with the exact command; "one transaction; no data change"; trigger (a logged-out or logged-in client reports a permission error on a table it used before); the one inexactness (a table that held no logged-out write rights before receives them back; row security still denies them).
2. `BEGIN;`
3. A loop over real app tables (not views): grant the four rights to both roles; (if R1=B) grant INSERT, UPDATE, DELETE to the logged-out role.
4. `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT <four rights> ON TABLES TO anon, authenticated;` and (if R1=B) `... GRANT INSERT, UPDATE, DELETE ON TABLES TO anon;`.
5. If the forward file touched the platform-owned relation: a `GRANT` of the removed rights back.
6. `COMMIT;`
The Batch 2 section is written, and its test blocks pass, **before** the migration is applied.

**Master Reference sync (required, in the `chore(ledger)` commit, after apply):** in `## Database Schemas`: (a) new subsection "Table rights and defaults": app tables hold SELECT, INSERT, UPDATE, DELETE as their rules need; the four never-used rights are removed for the logged-out and logged-in roles; logged-out write rights exist only where a row-security rule for the logged-out role uses them; the new-table defaults match; **rule: a migration that adds a logged-out write rule must grant the matching table right in the same file; a migration that adds a table must not rely on default write rights for the logged-out role**; the system-table decision in category wording; (b) correct the "Database Functions: Execute Rights" drift: the search-path sentence (rewritten functions use `''`; the others have a fixed path) and the "none is executable by `PUBLIC`" sentence (it holds on the logged-out-callable functions and one more reviewed later); (c) D2: new-function default behaviour, the rule, and "run `scripts/db-rights-audit.sql` after any migration that adds functions or tables"; (d) D3: "platform-owned extensions that cannot be relocated stay in their current schema; accepted by design 2026-12-24; list them with the audit script", no names. New tables: none (no RLS enablement needed). Overlaps the earlier logged item that asked to correct the function execute-rights summary (that part is done here).

## Out-of-scope findings
This is the plan's single leftovers list (every deferred item, Roadmap batch, accepted risk and nearby problem). Each line gets a ledger tag from the caller. Letters match `scratch/backend-followups-details.md`. Wording stays category-level.
- Roadmap Batches 3 to 6 of this task are unchanged from the master plan and stay tracked there; no new line is needed [Files: supabase/migrations/, supabase/functions/, tools/local-engine.js] → 📌 Tracked in chore/backend-security-followups
- Narrow the logged-in role's write rights the same way as the logged-out role's (where no row-security rule uses them), after confirming that no Hub screen sends a write that row security silently ignores [Files: supabase/migrations/, assets/js/] → 📥 Logged to chore/business-table-access-review
- Apply the same blanket-rights cleanup to database views and sequences (views already narrowed in the first round are excluded) [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Platform-owned relations that our role cannot change: record the limit (alternatives: a guard, or asking the platform vendor) [Files: supabase/migrations/] → 🚫 No task: owner declined 2026-12-24 (accept and record the limit)
- List tables created by the platform's admin role (not our migration role) in the audit script output and review their rights when they appear, because our role cannot change the defaults for that role [Files: scripts/db-rights-audit.sql] → ✅ Fixed in this batch's code commit (audit section 8 lists them; the recurring review is the next line)
- Plan an extension-placement maintenance window (drop and recreate in the `extensions` schema), only if the advisor notice must be cleared [Files: supabase/migrations/] → 🚫 No task: owner declined 2026-12-24 (option A, leave in place and document)
- Wire `scripts/db-rights-audit.sql` into a recurring check (`/health-check` and the `/bucketlist` backend kit) so new functions and tables are reviewed automatically [Files: .claude/commands/health-check.md, .claude/commands/bucketlist.md] → 📥 Logged to chore/workflow-polish
- Revisit default function rights (option R4-B) once the mobile app's own function list is confirmed [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Narrow the remaining logged-out table rights together with the Batch 4 policy consolidation [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups

## Follow-ups
The Out-of-scope findings list above is the single leftovers list (Roadmap items included); there is no separate follow-ups list. Build and validation findings for this batch (2026-12-24):
- Revisit the insert-or-update safety keeps on the log-style tables once the clients' request shapes are confirmed (the rehearsal showed row security already refuses that path) [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- The migration's step comments skipped a number for the no-op step [Files: supabase/migrations/] → ✅ Fixed in this batch's code commit
- The test's local-only fixture check must be refreshed after later policy changes [Files: tests/default-rights-migration.test.js] → 🚫 No task: by design
- The rolled-back rehearsal used two values of one id counter (counters are not transactional; no data stored) → 🚫 No task: by design
- The audit script identifies app tables by the migration role's name [Files: scripts/db-rights-audit.sql] → 🚫 No task: by design
- The baseline migration lacks two live-only platform objects (an automatic row-security setting and one extension) [Files: supabase/migrations/] → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- Review the default table rights in one platform-managed schema [Files: supabase/migrations/] → 📥 Logged to Inbox
- Rows added with the inventory editor's Add Row have no delete control in the UI [Files: assets/js/] → 📥 Logged to Inbox
- Master Reference drift beyond this batch (undocumented owner-rights routines and one view) [Files: tools/SK8Lytz_App_Master_Reference.md] → 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- Advisory scanner hits outside this batch → 📌 Tracked in chore/security-debt-b8
- Script-rendered cell-edit controls cannot be named by id in testing guides → 🚫 No task: by design

## Owner Questions (numbered; "defaults" accepts every recommended answer)
1. Approve the Batch 2 layout: SQL for the table rights (D1a, and D1b only if the probe allows), documentation only for D2 and D3? **Default: yes.**
2. Remove the four never-used table rights (table-wide wipe, rule changes, trigger creation, maintenance commands) from the logged-out and logged-in roles on every app table, and from the defaults for new tables? **Default: yes.**
3. Also remove the logged-out role's insert, update and delete rights wherever no row-security rule lets a logged-out caller do that (existing tables, computed from the rules at apply time; new tables start without them too)? Side effect: a logged-out write that row security quietly ignores today would become a permission error, and a future logged-out-writable table needs an explicit grant in its migration. **Default: yes** (option R1-B). Choose "only the four rights" (R1-A) for less change.
4. Platform-owned relations: if the rolled-back probe shows our role **can** change their rights, do it? **Default: yes.** If we **cannot**: accept and record the limit (**default**), or add a guard (touches a platform object), or ask the platform vendor?
5. Default execute rights for new functions (D2): keep the platform default and add the written rule plus the audit script (**default, option A**), or change the defaults so new functions start closed (option B; it needs a global setting for our role, not just `public`, and could silently break a future app function or extension install)?
6. Extension placement (D3): leave both extensions where they are and document it (**default, option A**), or plan a maintenance window to recreate them in the `extensions` schema (option B; high risk)?
7. Master-plan question 6 (does the mobile app or daemon connect with a connection string instead of the API and public key?): since the two roles cannot log in directly, any such client uses a role this batch does not touch. **Default: assume everything uses the API with the public key; the rehearsal proves it.** Please also tell me whether the background daemon is currently running (its newest heartbeat is old), so I know whether to ask you to start it for the after-check.
8. Approve the three rolled-back test transactions against production (probe of the platform-owned relation, probe of row security on it, and the rehearsal of the migration with role-simulated writes)? **Default: yes.**
9. After apply, are you willing to open the mobile app logged out for a minute, then sign in and edit a device group, as the supporting before/after check? **Default: yes.**
10. Dispatch the implementer on the stronger `opus` tier (database rights, RLS-gated paths)? **Default: yes.**
11. Approve this batch's out-of-scope list above (and Roadmap Batches 3 to 6 as later batches, each with its own plan and "proceed")? **Default: yes.**

## Confirm live before applying (checklist for the main session)
- The migration role: `current_user` and the owner of the platform-owned relations (Probe A output); our 62 app tables are still owned by that role and still all have row security on.
- Server version is still 17 or later (the maintenance right exists only from 17).
- The completeness check is still 0 and the policy list hash still equals G0 (no policy changed in between). The removal rule is computed at apply time, so a changed policy set is absorbed, but the keep list in scratch and the test fixture must be refreshed.
- Default-rights rows for the migration role in `public` are still table / function / sequence = the platform blanket sets.
- Probe A and Probe B results recorded, and the migration's system-table statements match the decision rule.
- The rehearsal matrix passed completely.
- Advisor output (or the catalog equivalents) captured before apply.
- Owner answers to questions 3, 4, 5, 6 and 7 in hand; the daemon-running answer decides whether the after-check includes starting it.

## Type
`[Type: security]` and `[Type: backend]`, as described under "Type" near the top: security kit (threat model, probes, neutral wording, xss-audit unchanged) and backend kit (live schema first, options table, rollback written before apply, advisor check, Master Reference sync).
