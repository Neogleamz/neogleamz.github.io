# Plan: Backend Security Follow-ups, Batch 3 of 6 (who may read what: read-access reviews, publicly readable tables, how telemetry rows record the user)

**Task:** `chore/backend-security-followups`  **Type:** security, backend
**Linked plan (baseline, read-only, not edited):** `docs/plans/chore-backend-security-followups.md` (the master plan: batch split, options table Q5, owner question 7, Roadmap R3). Batches 1 and 2 of 6 are shipped. Model followed: `docs/plans/chore-backend-security-followups-pass2.md` (rights and policy migration, rolled-back rehearsal, rollback section written first, source-reading test, hold rule).
**Written:** 2026-12-24 by the implementation planner.
**Live database checks:** only read-only queries were run: system catalogs (`pg_policies`, `pg_proc`, `pg_trigger`, `pg_class`, `pg_publication_tables`, `pg_constraint`, `pg_depend`), `information_schema.columns`, aggregate counts, and the database's normalized query-statistics view (statement shapes and call counts, no parameter values). No row content and no email addresses were read. No INSERT/UPDATE/DELETE/DDL was run. No `.env` file was read. The read-only MCP cannot switch database role, so every role-simulated read is done through the rolled-back CLI transactions listed under Production Changes.

> **Public-repository wording rule.** The items behind this batch are not fixed yet and this repository is public. This plan names no table, policy, trigger, column, function (other than the documented `is_admin()` helper) or flow that is exposed and not yet fixed, gives no counts or settings of unfixed objects and describes no attacker behaviour. Items are referred to by letter and category (T1a, T1b, T2a, T2b, T3, T4). All object names, live counts and reader evidence are in `scratch/backend-followups-details.md` (gitignored; the main session appends a `## Batch 3` section from the planner's report). The migration, its test and the rollback section necessarily name objects, so they stay in the working tree and are **not `git add`-ed, committed or pushed until the migration has been applied and verified** (hold rule, same as Batch 2). Their header comments describe categories only.

## Batch split (plain English)
Batch 3 of 6 is "who may read what". The master plan said to investigate read-only first and to change nothing whose reader is unknown. The investigation is done (repository readers, live rules, which accounts exist, which tables the realtime channel carries, and the database's own usage statistics for request shapes). Result per item:

| Item | What it is (plain English) | Reader evidence | Decision | Needs SQL? |
|---|---|---|---|---|
| **T1a** | Log-type table with full inbound order payloads, readable by every logged-in account | The Hub only (three Hub reads plus the realtime listener); the edge functions use the service key | **Change now:** pattern A, readable by admin accounts only | **Yes** |
| **T1b** | Read-access review of the user-data table | The Hub does not read it; the mobile app is the open question (Q6) | **Investigate further / owner confirms.** No SQL now; logged as a follow-up | **No** |
| **T2a** | A client-supplied account id on telemetry rows is stored as sent | Written by the app; nothing reads it with a login | **Change now:** record the caller's real account (or none) instead of the supplied value, without rejecting any row | **Yes** (small helper routine and trigger) |
| **T2b** | Which app tables are meant to be publicly readable | Mobile app and daemon only; the Hub never reads them (they are on the backup export's ignore list) | **Docs now:** an owner-confirmed "intended public" register in the Master Reference; drop one duplicate public-read rule (same effect). Anything stricter needs app facts, so it is logged | **Tiny** (one duplicate rule) |
| **T3** | Two Hub tables (group H) carry a rule "any logged-in account, all commands" | The Hub only; recent Hub sign-ins are admin accounts (Q3 confirms) | **Change now (if Q3 = yes):** pattern A, admin accounts only, all commands | **Yes** |
| **T4** | Read-access review of one crew table | The Hub does not read it; the mobile app is the open question (Q7) | **Investigate further / owner confirms (Q7).** Default: no SQL now | **No** |

So: **one small SQL file (T1a, T2a, the T2b duplicate, T3, and T4 only if you confirm), documentation for T2b and T1b, and one extension of the read-only audit script.** Nothing here changes JavaScript, HTML, CSS or an edge function. Batches 4 to 6 are unchanged from the master plan.

## Goal / Architecture
Make the rows of a few business and logging tables readable and writable only by the accounts that actually use them, and make telemetry rows record who really sent them, **without rejecting or hiding anything any current client needs**.

Verified shape (read-only, 2026-12-24; names in scratch):
- **Who uses the Hub.** The Hub signs in with email and password. The accounts that signed in recently are admin accounts; the only non-admin accounts signed in once, on the day they were created. Whether any non-admin account is meant to use the Hub is owner question Q3.
- **Admin check used by the new rules:** the documented `is_admin()` helper (owner-rights function, fixed empty search path, executable by the logged-in role, not by the logged-out role; it runs with its owner's rights, so rules that use it cannot loop). Policies wrap it as `(SELECT public.is_admin())` so it is evaluated once per statement.
- **Realtime.** The Hub opens one listener on the whole app schema (`system-realtime-sync.js`, event `*`). Two of the tables fixed in this batch are in the realtime publication. Realtime applies row security per subscriber, so admin sessions keep receiving events after an admin-only rule and non-admin sessions stop receiving them. A role-simulated read cannot prove delivery, so a live check is required (Test Plan, "Live Hub check").
- **Mobile app and daemon (external, cannot be read from the repository).** Their request shapes were read from the database's usage statistics, which cover the period since the statistics were last reset (2026-03-13) and do not say which role sent a statement. That is evidence, not proof. Every item that depends on them has a safe default and a before/after check, and the owner confirms the specific facts listed in the Owner Questions.
- **Items T1b and T4 depend on app behaviour that cannot be confirmed from the repository**, so by the master-plan default (change nothing whose reader is unknown) they are not in the default migration. Evidence is in scratch.
- **Other policies stay untouched, and a self-check in the migration proves it:** the migration records a fingerprint of every policy on tables outside this batch and aborts the whole transaction if it differs at the end.

## Type
`[Type: security]` kit: threat-model each read rule, read-only reader investigation, rolled-back role-simulation rehearsal, neutral wording, `node scripts/xss-audit.js` (no change expected). `[Type: backend]` kit: live schema read first; **architecture options table** (below); **rollback SQL written before apply**; additive, reversible SQL; Master Reference sync. The security scout runs alongside. Because this changes row-security rules (RLS is the only boundary), the dispatcher should run the **implementer on `opus`** (CLAUDE.md § Model & Effort Tiering: RLS/security file).

## Global Constraints
- **Vanilla only.** No JavaScript, HTML or CSS is changed. No new npm package or CDN library (dependency gate). No `var` in anything new (the new tracked test is Node `const`/`let`; the migration is SQL).
- **Web Bluetooth only:** not touched. **Flexbox, 48px tap zones, Close buttons, `window.executeWithButtonAction` (Save → Saving... → Saved!), zero-refresh and the `window.safeHTML`/`textContent` rules: not applicable**, because no button, modal or screen is added or changed and no browser mutation is added. Render functions to re-invoke: none.
- **4-state UX (Hub screens that read the changed tables).** No Hub query changes, because the Hub sessions that matter are admin sessions and keep seeing the same rows. For a hypothetical non-admin Hub login the states after this batch are: the Webhooks Manager card (NEXUZ → SALEZ → Webhooks Manager, the events log) shows its existing **Loading** text, then **Empty** (zero counts, empty list; row security raises no error); the 💡 TIPZ modal shows its existing **Empty** line and, on submit, its existing **Error** alert with the database's refusal text; the paper-profile and display-preference loads fall back to their built-in defaults. No edit is made; clearer messages for non-admin accounts are logged as a follow-up (Out-of-scope findings).
- **XSS:** no new sinks. `node scripts/xss-audit.js` output must be unchanged. (Existing Hub render paths are not touched here.)
- **RLS is the only security boundary** (the anon key is public). This batch changes policies only on the tables it fixes, creates no table, keeps every row-security flag on, and changes no table right (Batch 2's rights stand; the audit's rule-backed-rights check must stay at 0). Every tightening drops **every** looser permissive policy for the same table and command in the same transaction (permissive policies are OR'd).
- **Additive and safe for the old code.** One transaction. The only new objects are one small trigger helper routine for T2a , closed to everyone but the table owner (new functions in `public` state their execute rights in the same migration, per the Master Reference rule). Rollback written and tested before apply.
- **Database changes follow HYBRID:** `supabase/migrations/<timestamp>_review_read_access.sql` applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`; never `supabase db push`, never `migration repair`, never the SQL Editor; the MCP stays read-only. No column or signature is added, so no `NOTIFY pgrst, 'reload schema'` is needed.
- **Hold rule (public repository).** The migration, its test and the new rollback section are written to the working tree but **not staged, committed or pushed until the migration has been applied and verified in production.** The rollback section is an edit to an already tracked file, so the dispatcher stages **explicit paths** in the batch commit and never uses `git add -A`/`-u` before apply. This plan file is neutral and may be committed at any time.
- Ledger and Master Reference edits go in a separate `chore(ledger)` commit, never mixed with code; wording stays category-level for anything still open.

## Review Focus (riskiest first)
1. **Hub realtime and counts after the admin-only rules.** A role-simulated read proves the rows are visible to an admin session, not that the live listener still delivers log changes and settings changes to the Hub. Mitigation: a mandatory live check by an admin session (press Force Sync or Manually Run Selected and watch the events log update without a refresh), plus the rehearsal replaying the Hub's exact query shapes as an admin.
2. **A reader outside this repository depends on a broad read.** The default migration deliberately leaves the two items with unconfirmed app readers (T1b, T4) alone. For the tables it does change, the owner confirms that no non-repository function reads them with a user login (the two deployed functions without source are reviewed in Batch 5; their downloaded source can be searched read-only now, Gate G1c).
3. **The telemetry fix must never reject a row and must not touch server-side writers.** The default design overwrites the supplied account id with the real caller (or none) for the logged-out and logged-in roles only, so a stale app build keeps working; the service role and owner role are untouched. Check: multi-row inserts (the app sends several rows per request), the foreign key on the account id, and that closing the helper's execute right does not stop the trigger from firing (the rehearsal proves it).
4. **Locking out a legitimate non-admin Hub login.** Admin-only is correct only if every Hub login is an admin account (Q3). Mitigation: owner answer first; empty states documented above; rollback ready.
5. **Rollback exactness, "nothing else moved", and public wording.** The rollback must restore the original rules byte-for-byte from the before-image; the in-migration self-check compares a fingerprint of all other policies; headers and test names stay category-level; the hold rule keeps names out of the public repository until apply.

## Architecture options (backend kit)
Decision points; defaults are in the Owner Questions. Wording is neutral on purpose (master plan Q5: pattern A = "owner or admin" in the policy; pattern B = narrow view or routine).

| # | Decision | Option A | Option B | Option C | Default |
|---|---|---|---|---|---|
| R1 | Read access to the log-type table (T1a) | Pattern A: only admin accounts can read | Pattern B: keep readable, expose a narrow view without the payload | Leave | **A** (only the Hub reads it, and the Hub shows full payload detail to admins) |
| R2 | Read access to the user-data table (T1b) | Decided in a later batch, after the app facts are confirmed | n/a | Leave for now | **Leave now** (details in scratch) |
| R3 | How telemetry rows record the user (T2a) | Row rule: reject a row whose supplied id differs from the caller (own or none) | Trigger: always store the caller's real id (or none), never reject | Leave | **B** (an unknown app build keeps working; the stored id becomes trustworthy). A is the choice if you prefer stale builds to be rejected loudly |
| R4 | Publicly readable tables (T2b) | Write an owner-confirmed register of intended-public tables, drop the duplicate rule | A, plus narrow chosen tables (needs app facts) | Do nothing | **A** |
| R5 | Rules on the two Hub tables (T3) | Pattern A: admin accounts only, all commands | Any logged-in account may read and add, only admins change or delete | Leave | **A, provided Q3 = yes** (the suggestion board stores submitter contact details, so a broad read is not recommended) |
| R6 | Read access to the crew table (T4) | Decided in a later batch, after the app facts are confirmed | n/a | Leave | **Leave until Q7 is answered** (details in scratch) |

## Files Touched (exact)
One implementer for all code files (one SQL file, so no parallel split):
- `supabase/migrations/<timestamp>_review_read_access.sql` (new; timestamp chosen at build time, later than `20261224230000`; **untracked until applied**)
- `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (edit: add a "Batch 3 of 6" section **above** the Batch 2 section, newest first, written **before** apply; **tracked file, keep unstaged until apply**. No comment line inside the new section may start with the text of the Batch 2 or Batch 1 banner, because the earlier tests slice the file by those banners)
- `tests/read-access-migration.test.js` (new; source-reading test of the migration, the Batch 3 rollback section and the audit additions; **untracked until applied**)
- `scripts/db-rights-audit.sql` (edit: two new name-free sections added to the existing single query; safe to commit with the batch because it names no object)

After apply and verification, in a separate `chore(ledger)` commit (not a parallel code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (`## Database Schemas`: new "Read Access" subsection, the owner-confirmed intended-public register, corrected rule lines for the tables fixed here; category wording for anything still open)

Scratch only (gitignored): `scratch/backend-followups-details.md` (`## Batch 3` section appended by the main session), `scratch/followups-b3-before/` (before-image: full text of every policy on the batch tables, fingerprint of all other policies, right counts per role, trigger and function lists, publication list, usage-statistics extract, role-simulated read counts), `scratch/followups-b3-rehearsal.sql` (the migration body ending in `ROLLBACK` plus the role matrix), `scratch/followups-b3-before.sql` (rolled-back, read-only role-simulated capture), `scratch/followups-b3-policies.json` (policy snapshot used locally by the test when present).

Not touched (listed so nobody edits them by mistake): `assets/js/*` (including `sales-module.js`, `tipz-module.js`, `system-realtime-sync.js`; no Hub query changes), `index.html`, `supabase/functions/*`, `supabase/config.toml`, every earlier migration, every baseline plan, `docs/plans/chore-backend-security-followups.md`, `docs/plans/chore-backend-security-followups-pass2.md`, `tests/default-rights-migration.test.js` (must keep passing unchanged).

## Implementation Steps
Test-first is not mandatory (no `assets/js/*-engine.js` file), but the test and the rollback section are written **before** the migration and the test is watched failing first. **Order is fixed so the hold rule holds.**

**Gate G0: before-image (Claude, read-only, saved to `scratch/followups-b3-before/`).** Full policy text for every policy on the tables this batch fixes (feeds the rollback byte-for-byte); fingerprint of all other policies; per-role right counts (Batch 2 values: must not move); row-security flags; function, trigger and realtime-publication lists; extract of usage statistics per table; result of `scripts/db-rights-audit.sql`. Verify: files exist and are non-empty.

**Gate G0b: role-simulated "before" capture (Claude, CLI, rolled back).** `npx supabase db query --linked -f scratch/followups-b3-before.sql`: one transaction that switches role and reads, as the logged-out role, a logged-in non-admin account, an admin account and the service role, the row counts of each table in this batch (and the T1b and T4 tables, for the unchanged-proof). Claims are set locally with `set_config('request.jwt.claims', ...)` using **existing account ids read from the database (nothing is created, nothing is signed in, nothing is stored)** plus one random id for "logged in but unknown"; it ends in `ROLLBACK`. Verify: a result table is saved.

**Gate G1: reader confirmation (Claude, read-only; repeat at build time).** (a) Search the repository for every reader of the tables in this batch (expected: Hub files only, listed in Not touched). (b) Re-read the usage statistics per table; **stop and replan if a statement shape that does not belong to a Hub screen or a service-key function appears against a table this batch narrows.** (c) Optional and read-only: download the two deployed functions that have no source in the repository into `scratch/` (`npx supabase functions download <name> --use-api`, no Docker) and search them for the batch tables and for any user-login client; Batch 5 owns the full review. (d) Collect the owner's answers to Q3, Q4, Q6 and Q7.

**Step 1: test first.** `tests/read-access-migration.test.js` (see Test Plan). Verify (expected to fail until Step 4): `npx jest tests/read-access-migration.test.js`.

**Step 2: rollback section first.** Add the "Batch 3 of 6" section to `docs/plans/chore-backend-security-followups_ROLLBACK.sql` **before applying anything** (content under Database Changes). Verify: the test's rollback blocks pass; `npx jest tests/default-rights-migration.test.js` still passes (it slices the file by the Batch 2 and Batch 1 banners).

**Step 3: audit script.** Add two sections to the single existing query in `scripts/db-rights-audit.sql` (still one `SELECT ... UNION ALL ...` statement, no object names, no write keywords, neutral wording): `10 blanket rules` (every policy whose row condition or check is the literal `true` for the logged-in or every-role group, per table and command, with its role list; expected list = the documented set) and `11 tables readable by logged-out callers` (every policy that lets the logged-out or every-role group read, with the row condition text; compare with the intended-public register). Update the header comment's section list. Verify: `npx jest tests/default-rights-migration.test.js tests/read-access-migration.test.js` (the Batch 2 audit assertions still hold) and `npx supabase db query --linked -f scripts/db-rights-audit.sql` returns the new sections (read-only).

**Step 4: migration** `supabase/migrations/<timestamp>_review_read_access.sql`, inside one `BEGIN; ... COMMIT;`. Header comment: purpose by category, task slug, plan path, rollback path, date, apply command; no weakness language. Statement order:
1. Record, in transaction-local settings, a fingerprint of all policies on every table **outside** this batch's list, the policy count, and the row-security flags.
2. **T1a:** drop the old broad read rule on the log-type table; create one read rule `TO authenticated USING ((SELECT public.is_admin()))`.
3. **T3 (only if Q3 = yes):** on each of the two Hub tables, drop the old all-commands rule and create one all-commands rule `TO authenticated` with `USING` and `WITH CHECK` both `(SELECT public.is_admin())`.
4. **T2a (default option R3-B):** create the small trigger helper routine (invoker rights, empty fixed search path; for the logged-out and logged-in roles it sets the row's account id to `(SELECT auth.uid())`, otherwise leaves the row alone); `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated, service_role`; `DROP TRIGGER IF EXISTS` then create a `BEFORE INSERT ... FOR EACH ROW` trigger on the telemetry table. (If you choose R3-A instead, replace this block by a single replacement insert rule with the own-or-none check, dropping the old insert rule in the same step.)
5. **T2b tidy:** drop one of the two identical public-read rules on the public directory table (same effect).
6. **T4:** not included in this batch (Q7 not confirmed); its statements are designed with the later batch.
7. **Self-check `DO` block** (aborts and rolls back everything on any failure): (a) none of the old broad rule names remain and no permissive rule with a literal `true` remains for the logged-in role on the tables fixed here; (b) each new rule exists with the admin check; (c) every row-security flag still on; (d) the fingerprint of all policies outside the list equals step 1; (e) `is_admin()` is still executable by the logged-in role and not by the logged-out role; (f) the trigger exists, is enabled, and its helper is closed to everyone but the owner; (g) table-right counts (select counts for both API roles, service-role counts) equal their Batch 2 values; (h) the policy count changed by exactly the planned net amount.
Verify: `npx jest tests/read-access-migration.test.js tests/default-rights-migration.test.js` (all pass), `npx eslint .`, `node scripts/xss-audit.js` (unchanged), `git status` shows the migration and test **untracked**, the rollback file **modified and unstaged**, the audit script modified, and nothing else.

**Step 5: rehearsal (Claude, CLI, rolled back).** `scratch/followups-b3-rehearsal.sql` = the migration body with its final `COMMIT` replaced by a verification block and `ROLLBACK`. It proves the migration runs clean as this role, then switches role and runs the matrix, recording each result in a temporary table ending in one SELECT (details in Test Plan). Nothing is stored. If an "expected pass" fails, fix the migration, never loosen the check. Verify: the result table is saved to `scratch/followups-b3-before/`.

**Step 6: validation swarm (dispatcher):** xss-validator, test-lint-runner, test-guide-generator per CLAUDE.md. Hold rule still applies: no commit yet.

**Step 7: apply and verify (dispatcher, after the swarm is clean).** `npx supabase db query --linked -f supabase/migrations/<timestamp>_review_read_access.sql`, then Claude runs the read-only checks in the Test Plan. Only then is the batch committed (migration, rollback edit, test, audit script) by explicit paths, and the Master Reference is written in its own `chore(ledger)` commit.

**Step 8: owner live checks** (Test Plan, Manual).

## Test Plan
**Automated (CI via `npm test`; source-reading style like `tests/default-rights-migration.test.js` and `tests/anon-policy-migration.test.js`).** `tests/read-access-migration.test.js` reads the migration, the Batch 3 rollback section (from its banner to the Batch 2 banner) and the audit script as text, tokenizes them (dollar-quoted bodies respected, comments removed) and asserts. **It names only what this batch FIXES (the tables, rules and helper routine it changes, after apply). It never names any object that stays open; counts and categories replace names.**
- *Files:* exactly one migration ends with `_review_read_access.sql`, stamp later than `20261224230000` and unique; the rollback file has a "Batch 3 of 6" section placed above "Batch 2 of 6"; the audit script contains the two new sections.
- *One transaction:* exactly one `BEGIN` (first) and one `COMMIT` (last), in the migration and in the rollback section.
- *Statement allowlist (forward):* only `DROP POLICY IF EXISTS`, `CREATE POLICY`, one `CREATE FUNCTION` (plus the optional T4 helper), `REVOKE EXECUTE` on those functions, `DROP TRIGGER IF EXISTS`, `CREATE TRIGGER`, and `DO` blocks that read catalogs. No `GRANT` of any kind, no table-right statement, no `ALTER TABLE`, no `ENABLE/DISABLE ROW LEVEL SECURITY`, no data statement, no `TRUNCATE`, `DROP TABLE`, `NOTIFY`, no change to any object outside the fixed list.
- *Rule shape:* every new read or all-commands rule on the log-type table and the two Hub tables is `TO authenticated` (never `public`, never `anon`) and its condition contains `(SELECT public.is_admin())`; the all-commands rules carry both a `USING` and a `WITH CHECK`.
- *Rule-mirror (no database needed):* a small JavaScript model of the policy set before and after (fixture rows copied from the before-image, mirrored by category) evaluates "which of anon / non-admin / admin / service can read, insert, update, delete" for each fixed table and asserts the expected truth table, so a wrong role list or a missing duplicate drop is caught without a database.
- *Telemetry helper:* invoker rights (not owner rights), `SET search_path = ''`, only overwrites for the logged-out and logged-in roles, `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated, service_role` present, trigger is `BEFORE INSERT ... FOR EACH ROW`, no statement changes the table's existing insert rule or size limits (unless R3-A was chosen, in which case the test asserts the replacement rule instead).
- *Self-check:* present after all changes and before `COMMIT`, contains `RAISE EXCEPTION`, covers checks (a) to (h) by keyword, reads catalogs only (never revokes or grants), compares the outside-the-list fingerprint with the value recorded at the start.
- *Neutral wording:* header comments of the migration, the rollback section and the audit script contain none of the forbidden-word list used in the earlier tests ("exploit", "vulnerab", "attack", "leak", "steal", "inject", "bypass", "abuse", "weakness", "malicious", "hijack", "spoof", "escalat", "harvest", "insecure").
- *Rollback section:* one transaction; drops the new rules, the trigger and the helper (trigger first); recreates the original rules exactly (compared by the local-only check below); recreates the dropped duplicate; changes no table right, row-security flag or other policy.
- *Audit script:* still one statement starting with `SELECT`/`WITH`, no write keyword outside string literals, no object name, header lists the new sections.
- *Local-only extra (runs only if `scratch/followups-b3-policies.json` exists):* the rollback's recreated rules equal the saved original definitions (normalized); no table name outside the fixed list appears in the migration, rollback section, audit script or test.
- Run: `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit unchanged.

**Rolled-back rehearsal matrix (Step 5; CLI; all role switches and claims are local and end in `ROLLBACK`).** Identities: logged-out; logged-in non-admin (an existing non-admin account's id as the claim, plus one random unknown id for read-only cases); admin (an existing admin account's id as the claim); service role. No account is created or signed in.
- *T1a:* logged-out and non-admin read **zero** rows (before: non-admin read all); admin and service read **all** rows (count equals the owner-role count). Hub-shaped reads as admin return the same shapes as before: the exact-count head queries (all and by status), the newest-first range list, the by-event-id detail read, the payload read by event id.
- *T3 (if Q3 = yes):* logged-out and non-admin read zero rows and **cannot** insert, update or delete (a row-security refusal is the expected pass); admin can read, insert, update, delete and upsert a setting by key (insert-or-update), and the Hub-shaped by-key read returns the stored value; service role unchanged.
- *T2a:* as logged-out, an insert that supplies someone's account id is accepted and stored with **no** account id; as logged-in non-admin, an insert supplying a different account id (the admin's) is accepted and stored with the **caller's** id; a multi-row insert behaves the same row by row; as service role an explicit id is stored unchanged; a row with no id supplied stays valid; the logged-out telemetry routine for anonymous payloads still works. (R3-A variant: the mismatching insert is refused by row security and the matching or empty one passes.)
- *T2b:* the public directory table still returns rows to logged-out callers; the dropped duplicate leaves exactly one read rule with the same condition.
- *T4:* not included in this batch (Q7 not confirmed); its checks are defined with the later batch.
- *Unchanged-proof:* the user-data table and (if T4 is not included) the crew table return the same counts per identity as in G0b; every other table in the batch's neighbourhood returns the same counts; a TRUNCATE attempt by the logged-in role is still refused for a missing right.
- *Realtime caveat:* these reads do not exercise the realtime server. The live Hub check below covers it.

**Live read-only checks by Claude (read-only MCP; before from G0 and after apply).**
1. Policy listing for the fixed tables: old rules gone, new rules present with the admin check; the policy count changed by the planned net amount; fingerprint of all other policies equals G0.
2. `scripts/db-rights-audit.sql` once after apply: section 0 count and fingerprint as expected; section 1 (rule-backed rights missing) = 0; sections 2 and 3 empty; section 4 lists the same functions as before (the new helper must **not** appear); section 6 same as before; new section 10 no longer lists the fixed tables; new section 11 equals the owner-confirmed register.
3. Table-right counts per role equal their Batch 2 values (no right moved).
4. The trigger exists and is enabled on the telemetry table; its helper's execute right is held by the owner role only (`has_function_privilege` for public, anon, authenticated, service_role).
5. Realtime publication list equals G0; row-security flags equal G0.
6. Telemetry sentinel: the newest telemetry row timestamp before and after; a delta only counts if the owner performs the app action below (recent traffic is sparse).
- No customer rows are read; counts, catalogs and timestamps only.

**Manual (owner; the final tagged guide is generated at task end):**
- **Live Hub check** [WRITES DB, small, mandatory]: log in to the Hub as an admin. Go to **NEXUZ → SALEZ → Webhooks Manager** and open the events log; confirm the totals and the list load (Loading → Success). Run one **Force Sync** of an already-synced order (it deduplicates, writes nothing new) or one **Manually Run Selected** (the replay button) (writes one audit row), and watch the live console and events list update **without a refresh** and the "Live" indicator stay green. Then open **💡 TIPZ**, confirm the list loads, add and delete one throwaway suggestion (Saving... → Saved!, list refreshes). Then change and revert one paper-profile or display preference. Expected: identical to before.
- **Second account, only if you have a non-admin account handy** [READ-ONLY]: log in to the Hub with it and confirm the Webhooks Manager totals and the TIPZ list are empty (Empty state, no crash). If you do not have one, say so; the rehearsal covers it.
- **Mobile app, logged in** [WRITES DB, small]: sign in, use the app for a minute (telemetry is sent on use), open the crew and profile screens. Claude then reads the newest telemetry row's account id (read-only) and compares with the signed-in account. Everything in the app must work as before.
- **Mobile app, logged out** [WRITES DB, small]: open the app logged out for a minute; Claude confirms the newest row has no account id.
- **Daemon** [only if running]: nothing in this batch changes what it writes; no check needed unless you want a heartbeat check.

## Production Changes (owner approval)
Your "proceed" for Batch 3 approves all of the following, once:
- **SQL, applied during /bucketlist after validation** with `npx supabase db query --linked -f supabase/migrations/<timestamp>_review_read_access.sql` (never `db push`, never pasted into the SQL Editor), project `qefmeivpjyaukbwadgaz`. In plain English, all inside one transaction that undoes itself if its own safety check fails:
  1. The inbound-order log table becomes readable by **admin accounts only** instead of every logged-in account (T1a).
  2. (Default yes, needs your Q3 "yes") The two Hub tables (suggestion board and shared Hub settings) become readable and writable by **admin accounts only** instead of every logged-in account (T3).
  3. A small helper is added so telemetry rows always store the **real caller's account (or none)** instead of whatever the app sends; it never rejects a row and does not touch server-side writers (T2a). The helper is closed to direct calls.
  4. One duplicate public-read rule on the public directory table is removed; reading stays exactly the same (T2b).
  5. (Not included: Q7 not confirmed) The crew read review (T4) waits for a later batch.
  6. A built-in safety check inside the transaction: if any other table's rules changed, an admin could no longer read, a table right moved, or the helper is open to the wrong roles, the whole change is cancelled.
  Additive in effect and safe for the old code; reversible with the Batch 3 section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (applied only on your say-so).
- **Read-only before/after snapshots** (queries only; before-image saved in `scratch/`).
- **Two rolled-back test transactions via the CLI** (`npx supabase db query --linked -f scratch/followups-b3-before.sql` and `... followups-b3-rehearsal.sql`): they read as each role and (in the rehearsal) try the changes and role-simulated writes against production, always ending in `ROLLBACK`, so no row, rule or right is stored. They use existing account ids only as local identity claims; nothing is signed in or created.
- **Edge-function deploys:** None.
- **Production data writes:** None by the migration (rules and one trigger only; the rehearsal is rolled back). During your manual test the Hub and the app write the usual small rows (one audit row if you press Replay; one throwaway suggestion that you delete).
- **Docs only:** the intended-public register, the read-access rules and the audit-script sections, plus the Master Reference update in the `chore(ledger)` commit.
- **Not run:** any change to the user-data table's rules (T1b), any change to a table right, any function-rights default, any view, extension or edge-function change, `NOTIFY pgrst, 'reload schema'`, `supabase db push`.
- **Rollback for Batch 3:** copy the Batch 3 section of the rollback file to a temporary file and run `npx supabase db query --linked -f` on it. No data to restore.

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit is required.

## Database Changes
**Live snapshot used for the decisions** (read-only, 2026-12-24; details in scratch): every table in this batch has row security on and no forced row security; the Batch 2 rights stand; the broad rules to be replaced are single permissive rules per table (so no looser duplicate hides behind them), except the public directory table which has two identical read rules; the telemetry table has one insert rule open to both API roles, an account-id foreign key to the sign-in table, and no read rule.

**Changes (one transaction; rules, one or two helper routines and one trigger; no table, column, right, row-security flag, view, sequence, extension or data change):**
- Replace one broad read rule with an admin-only read rule (T1a).
- Replace one all-commands broad rule on each of two tables with an admin-only all-commands rule (T3, subject to Q3).
- Add one invoker-rights trigger helper (empty fixed search path; execute closed) and one `BEFORE INSERT` trigger on the telemetry table (T2a, default R3-B).
- Drop one of two identical public-read rules (T2b).
- Optional T4 block as above.
- A self-check block that raises an exception (cancelling the transaction) on any deviation from the before-state outside the planned changes.
- **Unchanged on purpose:** the user-data table's rules (T1b), every table right, every other policy (fingerprint-checked), every view, function-rights defaults, extension placement, the realtime publication.

**Rollback (planned content of the "Batch 3 of 6" section of `docs/plans/chore-backend-security-followups_ROLLBACK.sql`; written from the G0 before-image before apply; names appear only in the file itself and only after apply is verified):**
1. Header (comment lines, neutral): purpose; plan path; migration name; "apply only on the owner's say-so" with the exact command; "one transaction; no data change"; trigger conditions (a Hub screen shows empty lists for an admin, the live listener stops updating, a mobile-app screen reports a refused read, or telemetry rows are missing); "no known inexactness" (the original rules are recreated with their exact text).
2. `BEGIN;`
3. Drop the new trigger, then its helper routine (and the optional T4 rule and helper).
4. Drop the new admin-only rules.
5. Recreate the original broad rules (and the dropped duplicate) with their exact original definitions.
6. `COMMIT;`
Written, and its test blocks pass, **before** the migration is applied. After running it: `scripts/db-rights-audit.sql` section 0 fingerprint must equal the pre-Batch-3 value.

**Master Reference sync (required, in the `chore(ledger)` commit, after apply):** in `## Database Schemas` add a "Read Access" subsection: (a) the fixed tables' new rules by name (now fixed, so by design); (b) the owner-confirmed **intended-public register** by category (public directory data, curated content, catalog, shared-by-user content, operational status, feature switches) and, once confirmed, by table; (c) the rule "a table that is readable by every logged-in account must say why in the register; new tables default to owner-or-admin"; (d) the telemetry attribution rule; (e) the audit script's sections 10 and 11 and how to use them; (f) category-level lines only for the items still open (profile data, crew table). New tables: none (no RLS enablement needed). The existing description of the inbound-order log table gets its read rule added.

## Out-of-scope findings
This is the plan's single leftovers list (every deferred item, Roadmap batch, accepted risk and nearby problem). Each line gets a ledger tag from the caller. Letters match `scratch/backend-followups-details.md`. Wording stays category-level.
- Read-access review of the user-data table (T1b), with a coordinated mobile-app change; details in scratch [Files: supabase/migrations/] → 📌 Tracked in chore/backend-security-followups
- Read-access review of the crew tables (T4), after the app facts are confirmed [Files: supabase/migrations/] → 📌 Tracked in chore/backend-security-followups
- Write-rules review for the public directory data, after the app's submit flow and the daemon's sign-in are confirmed [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Caller-identity review for tables that store a person identifier [Files: supabase/migrations/] → 📥 Logged to chore/business-table-access-review
- Confirm the intended sharing scope of user-created content tables and record it in the intended-public register [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Per-user data review for the intended-public register [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Extend the admin-only treatment to the remaining business tables (with the business-table access review), once Q3 confirms who uses the Hub [Files: supabase/migrations/] → 📌 Tracked in chore/business-table-access-review
- Hub screens for non-admin accounts: show an explicit refusal message instead of an empty list or a default when the database refuses a read or write [Files: assets/js/] → 📥 Logged to fix/app-shell-followups
- Role-list tidy on policies that name every role and check for a login inside, together with the Batch 4 policy consolidation [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Add the database's query-statistics extract (reader shapes per table) to the `/bucketlist` backend kit as the standard reader check before any read-access change [Files: .claude/commands/bucketlist.md] → 📥 Logged to chore/workflow-polish
- Roadmap Batches 4 to 6 of this task are unchanged from the master plan and stay tracked there [Files: supabase/migrations/, supabase/functions/, tools/local-engine.js] → 📌 Tracked in chore/backend-security-followups

## Follow-ups
Pointer only: the Out-of-scope findings list above is the single leftovers list for this batch (Roadmap included). Build and validation findings for this batch (2026-12-24):
- Telemetry rows sent with a valid token whose account was deleted are refused by the account link; decide a fallback that stores no account [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- A Hub login without a profile row sees empty lists on the admin-only tables → 📌 Tracked in fix/app-shell-followups (Hub refusal messages)
- Hub save paths for non-admin accounts: clearer messages [Files: assets/js/] → 🚫 No task: duplicate of fix/app-shell-followups
- Button names in this plan's test steps did not match the screen (replay button, live badge) → ✅ Fixed in this batch's code commit
- Close-button labels on the webhook log, force-sync and paper stock dialogs [Files: index.html] → 📌 Tracked in fix/nexuz-backup-and-webhook-ui
- Whether a force sync of an already-synced order raises a live event is not proven by code reading → 🚫 No task: by design
- Master Reference rule lines for the fixed tables → ✅ Fixed in this batch's ledger commit
- Error text interpolated into sanitised HTML in one Hub module → 📌 Tracked in chore/security-debt-b8
- Live rules that no migration file records → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- Confirm the crew session visibility rules match the app's join flow [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- One sign-in account without a profile row → 📌 Tracked in chore/backend-security-followups (sign-up trigger review)
- Caller-identity review for tables that store a person identifier → 📌 Tracked in chore/business-table-access-review
- The two advisory scanner hits outside this batch → 📌 Tracked in chore/security-debt-b8
- SQL files are not linted → 🚫 No task: by design (covered by the source-reading migration tests)
- Test-run warning noise → 📌 Tracked in chore/lint-and-test-hygiene

## Owner Questions (numbered; "defaults" accepts every recommended answer)
1. Approve the Batch 3 layout: SQL for T1a, T2a, the T2b duplicate and T3; no SQL for T1b; T4 only if you confirm Q7; documentation for the intended-public register? **Default: yes.**
2. T1a: make the inbound-order log table readable by admin accounts only (only the Hub reads it)? **Default: yes** (pattern A).
3. T3 and master question 7: is **every login that uses the Hub an admin account today and in the near future**? (The recent Hub sign-ins are all admin accounts; the other accounts look like mobile-app accounts.) If yes, the two Hub tables become admin-only. If you plan to give a non-admin staff member a Hub login, answer no: T3 is then left unchanged and logged for a role-aware design. **Default: yes.**
4. T2a: how should telemetry rows record the user? **Default: option B**, always store the caller's real account (or none) and never reject a row. Option A rejects a row whose supplied id is not the caller's (stricter, but a stale app build would lose rows). Also please confirm, for the mobile app: does it ever write telemetry **on behalf of a different account** than the one signed in? **Default: assume no; the before/after check proves a normal signed-in session still records its own id.**
5. T2b: do you confirm the **intended-public** categories for the Master Reference register (public directory data and session times, curated picks, catalog, shared-by-user content, the daemon's status row, feature switches)? **Default: yes**, all stay public by design; one duplicate rule is dropped; stricter changes are logged, not made.
6. T1b (master question 7, app part): app facts for the user-data read review. **Default: treat as unknown, so no change in this batch**; the questions are kept in scratch.
7. T4: app facts for the crew read review. **Default: not confirmed, no change in this batch** (T4 stays pending); the questions are kept in scratch.
8. Approve the two rolled-back test transactions against production (role-simulated "before" capture and the migration rehearsal), which use existing account ids only as local identity claims and store nothing? **Default: yes.**
9. After apply, will you run the live Hub check and the mobile-app minute described under Manual, and tell me whether a non-admin account is available? **Default: yes.**
10. Dispatch the implementer on the stronger `opus` tier (row-security rules on live tables)? **Default: yes.**
11. Approve this batch's out-of-scope list above (and Roadmap Batches 4 to 6 as later batches, each with its own plan and "proceed")? **Default: yes.**

## Confirm live before applying (checklist for the main session)
- Q3, Q4, Q6 and Q7 answers in hand; the default migration is built from those answers only.
- Reader statistics re-read at build time (G1b); no new reader shape against a table this batch narrows.
- The tables in the batch still have a single broad rule each (plus the one identical duplicate) and the policy fingerprint outside the list equals G0; completeness check (audit section 1) still 0.
- `is_admin()` still owner-rights with an empty search path, executable by the logged-in role and not by the logged-out role.
- The admin account ids used as rehearsal claims still have the admin role; the realtime publication still carries the two tables.
- Rehearsal matrix passed completely, including the multi-row telemetry insert and the Hub-shaped reads as admin.
- The owner has an admin Hub session ready for the live check.
- Rollback section exists, its test blocks pass, and nothing is staged yet (`git status`).

## Type
`[Type: security]` and `[Type: backend]`, as described under "Type" near the top: security kit (threat model, read-only reader investigation, rolled-back rehearsal, neutral wording, xss-audit unchanged) and backend kit (live schema first, options table, rollback written before apply, Master Reference sync).
