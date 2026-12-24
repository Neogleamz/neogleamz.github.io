# Plan: Backend Security Hardening, Batch 2 of 5 (database functions that run with owner rights)

**Task:** `chore/backend-security-hardening`  **Type:** security, backend
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` (recovery stub) and `docs/plans/chore-backend-security-hardening-pass1.md` (Batch 1, shipped; its "Roadmap Batch 2" line is this batch).
**Written:** 2026-12-24 by the implementation planner. Updated the same day with the security scout's per-function defaults and the explore-mapper's findings.
**Live database checks:** only read-only queries were run (`pg_proc`, `pg_get_functiondef`, `has_function_privilege`, `proacl`, `pg_depend`, `pg_policies`, `pg_trigger`, `pg_default_acl`, `cron.job`, `information_schema.columns`, and aggregate counts/maximum sizes with no row content). No INSERT/UPDATE/DELETE/DDL was run. No `.env` file was read.

> **Public-repository wording rule.** These functions are not fixed yet and this repository is public. This plan therefore never names a function, describes a weakness or lists exploit steps. Functions are referred to by **category** (1 to 7). The function list, the per-function decision and the exact guard rules live in `scratch/backend-hardening-batch2-details.md` and `scratch/backend-hardening-pass2-mapping.md` (both gitignored; they stay out of the public repository until this batch has shipped).
> **Hold rule for the code files.** The migration, its rollback file and the new test necessarily name functions. They are written to the working tree but must **not** be `git add`-ed, committed or pushed until the migration has been applied and verified in production. Their header comments describe categories and intent only (the test enforces this). The dispatcher commits them together in the batch commit after apply. This plan file itself is neutral and may be committed at any time.

## Batch split (plain English)
| Batch | What it does | Status |
|---|---|---|
| 1 of 5 | Telemetry views, edge-function CORS, replay audit row, anonymous table policies. | Shipped |
| **2 of 5 (this plan)** | Review every database function that runs with its owner's rights and can be called without logging in; narrow who can run each one. SQL only. | Planned |
| 3 of 5 | CSP first step (additive directives, find what needs `'unsafe-eval'`). | Roadmap |
| 4 of 5 | Move the 6 inline `<script>` blocks of `index.html` to external files. | Roadmap |
| 5 of 5 | Remove `'unsafe-inline'` from `script-src`. | Roadmap |

## Goal / Architecture
Shrink what a logged-out caller (and, for one function, an ordinary logged-in caller) can do through database functions, one decision per function, without breaking sign-up, the admin screens, the SK8Lytz mobile app or the data-intake paths that must stay open to logged-out clients.

Facts verified live (read-only, 2026-12-24):
- **16 functions** in the `public` schema run with owner rights (`SECURITY DEFINER`) and are executable by the logged-out role: 13 are ours; 3 belong to the PostGIS extension and are owned by the platform admin role (we cannot and should not change them).
- Every one of the 13 holds execute for the special role `PUBLIC` (everyone) **and** most also hold an explicit grant to the logged-out role. **Revoking from the logged-out role alone changes nothing; every revoke in this batch must name `PUBLIC` and the logged-out role together** (the test enforces it).
- The platform's default privileges for new functions in `public` re-grant execute to the logged-out role, so any function created later is open again until revoked. Changing those defaults could affect the mobile app's future functions, so it is an owner question (default: do not change) and a follow-up.
- Dependency map (`pg_depend`, `pg_policies`, `pg_trigger`, function bodies, `cron.job`): no function calls another except the shared admin-check helper, which is referenced only by 7 policies and every one of them is scoped to the logged-in role (so a logged-out query never evaluates it); 3 functions are trigger or event-trigger helpers (their execute right is only checked when a trigger is created, never when it fires); no scheduled job calls any of them; no view, column default or constraint uses them.
- The whole repository has exactly **one** database-function call from JavaScript: `assets/js/system-tools-module.js:1632` (Hub backup export, logged-in admin screen; `tests/backup-schema.test.js` mocks it). The other callers (mobile app, edge functions) are outside this repository. The security scout reports that neither deployed edge function calls the category 3 functions (both use the service role directly); the plan keeps that as an assumption to re-confirm (Gate G1).
- Four of the functions exist only in the live database (no `CREATE` in the migration history), so the rollback must carry their exact live definitions, saved before apply.
- Batch 1's size limits already apply to inserts made through these functions (constraints are checked even for owner-rights functions).

Approach in one sentence: one transaction that (1) fixes the search path on every owner-rights function that lacks one, (2) rewrites the bodies of 8 functions with an added check or tighter condition (same signature, same owner, same `SECURITY DEFINER`), and (3) revokes execute from `PUBLIC` and the logged-out role where no logged-out caller exists.

### Decisions by category (16 logged-out-executable functions plus 1 logged-in-only function)
| Cat | Count | Decision | Reason (neutral) |
|---|---|---|---|
| **1. Logged-in only by purpose** | 2 | (a) Revoke execute from `PUBLIC` and the logged-out role; keep logged-in and service roles. Set a fixed search path. No body change. | One already refuses logged-out callers (so no logged-out call can succeed today); the other is a policy helper used only by policies for logged-in users. |
| **2. Trigger / event-trigger helpers** | 3 | (a) Revoke execute from `PUBLIC`, the logged-out role and the logged-in role. Keep service role. Search path already fixed. | Triggers fire regardless of execute rights; nobody should call these directly. Proven by a rolled-back sign-up simulation. |
| **3. Logged-in or admin purpose, currently open to everyone** | 4 | (b)+(a) Add a caller check inside the function (admin, or session leader for one) and revoke from `PUBLIC` and the logged-out role. Two of them stop trusting a caller-supplied id and use the real caller id; one also bounds its result size. Fixed search path. | No logged-out caller can have a legitimate use; the logged-in callers are admins or the session leader. |
| **4. Logged-out callers may be intended** | 3 | (b) Keep the logged-out grant; tighten what the body will do (counter functions only touch public items; the intake function rejects an oversized logged-out payload). | An external client may call these while logged out; a conservative body limit cannot break a normal call. |
| **5. Needed by logged-out clients; not fixable in SQL alone** | 1 | (c) Leave as is, with the reason recorded. Owner question and a follow-up for its own later batch (server-side replacement plus an app change). | Believed to power a logged-out flow of the external mobile app; revoking could break that flow. The web app does not use it (no call in this repository). |
| **6. Vendor-managed extension functions** | 3 | (c) Leave untouched. | Owned by the platform admin role as part of the PostGIS extension. |
| **7. Logged-in only function with a missing ownership check** | 1 | (b) Add a logged-in check and an ownership check before any write; fixed search path. Keep logged-in grants; no revoke needed (not logged-out-executable). | The body writes with owner rights and trusts the caller's ids. |

Counts check: 2 + 3 + 4 + 3 + 1 + 3 = 16 logged-out-executable; plus 1 in category 7 = 17 functions reviewed. Fixed search path is set on the **6** owner-rights functions that currently have none (all in categories 1, 3 and 7). The `admin_*` family (11 functions, logged-in only, each checks the admin role) and the one remaining logged-in-only function were reviewed and need no change.

## Type
`[Type: security]` kit: threat-model per function, read-only probes as `anon`, `authenticated` and `service_role` (role switched inside rolled-back transactions only), neutral ledger wording, `node scripts/xss-audit.js` (no JS/HTML sink change expected; expected output unchanged). `[Type: backend]` kit: live schema read first, additive reversible SQL, no deploys, Master Reference sync.

## Global Constraints
- Vanilla JS only; no `var`; no new npm package or CDN library. **No JavaScript, HTML or CSS is changed in this batch.** The one in-repo caller (`system-tools-module.js:1632`) is left unedited; if an implementer finds a reason to edit it, stop and replan.
- Web Bluetooth only: not touched. Flexbox, 48px tap zones, **Close** buttons, 4-state UX, `window.executeWithButtonAction`, zero-refresh and `window.safeHTML`/`textContent` rules: **not applicable** because no button, modal or screen is added or changed. Regression to watch instead: the existing Hub **EXPORT BACKUP (XLSX)** button (`btnExportBackup`, `index.html:3096`, handler `executeExport`) keeps its Loading, Error and Success states; after this batch its function call is admin-only, so a non-admin logged-in user sees the existing error path (`setMasterStatus` and `sysLog` messages), not a silent failure. Re-invoked render functions after a mutation: none (no UI mutation is added).
- XSS: no new sinks. Run `node scripts/xss-audit.js`; expected result unchanged.
- RLS is the only security boundary (public anon key). This batch does not change any policy. Function execute rights are the second boundary; every change is tested as `anon`, as an ordinary `authenticated` user and as `service_role`.
- Additive and reversible: one transaction; the rollback file is written and tested before apply; before-image of every changed function body and every execute grant saved to `scratch/` first. Never `supabase db push`, never `migration repair`, never the SQL Editor.
- `CREATE OR REPLACE FUNCTION` **keeps** the existing grants but **replaces** the whole definition: every rewritten function must repeat its `SECURITY DEFINER` and its `SET search_path` clause, keep the exact live parameter names, types and defaults, and keep its return type. The test checks all of this.
- No new tables, so no new RLS. No columns added, so no schema-cache reload is required (the migration does not run `NOTIFY pgrst`).
- Ledger and Master Reference edits go in a separate `chore(ledger)` commit, never mixed with code; ledger wording stays neutral.

## Files Touched (exact)
One implementer, one SQL file, so there is nothing to split between parallel agents.
- `supabase/migrations/<timestamp>_harden_definer_function_access.sql` (new; timestamp chosen at build time and later than `20261224120000`, the Batch 1 migration; **untracked until applied**)
- `docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql` (new; content planned in Database Changes; **untracked until applied**)
- `tests/function-access-migration.test.js` (new; source-reading test of the migration and the rollback; **untracked until applied**)

After apply and verification, in a separate `chore(ledger)` commit (not a parallel code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (`## Database Schemas`: new "Function execute rights and guards" subsection listing per function the execute roles, the guard rule and the search path, in neutral wording; note the default-privilege caveat for future functions)

Scratch only (gitignored): `scratch/backend-hardening-batch2-details.md`, `scratch/backend-hardening-pass2-mapping.md` (function mapping), `scratch/pass2-before-image.sql` (live function definitions), `scratch/pass2-acl-before.json` (execute grants before), `scratch/pass2-anon-probe.sql` (rolled-back probe).

Not touched (listed so nobody edits them by mistake): `assets/js/system-tools-module.js`, `tests/backup-schema.test.js`, `index.html`, `supabase/config.toml`, `supabase/functions/*`, the baseline schema file `supabase/migrations/00000000000000_schema.sql`, both baseline plans.

## Review Focus (riskiest first)
1. **Revoking execute from something a policy or trigger still needs.** The shared admin-check helper is used by 7 policies; all are `TO authenticated` (verified in `pg_policies` and `pg_depend`), so logged-out queries never evaluate it. The 3 trigger helpers fire without an execute check. Prove it twice: (a) as `anon`, a count-only read of each table those policies protect must not fail with "permission denied for function"; (b) a rolled-back simulated sign-up must still create its profile row. If either fails, drop that revoke from the migration.
2. **A logged-out or non-admin caller that is legitimate and unknown.** Category 3 functions will refuse non-admin / non-leader callers; the mobile app is outside this repository. Mitigation: the scout's finding that the deployed edge functions do not call them, Owner Question 2, and a clear failure mode (a refused call, no data change). Re-confirm before apply (Gate G1). Note that the service role has no user id, so a category 3 admin check also refuses it: accepted, because the only known admin caller is the admin screen with a user session; add an explicit service-role allowance if a server job ever needs one.
3. **Body rewrites that quietly change behaviour or drop settings.** Dropping the `SET search_path` clause on `CREATE OR REPLACE`; changing a parameter default or name (the call would fail); the guard running **after** a write instead of before; the ownership check on the category 7 function rejecting a legitimate logged-in upsert (the app never reuses another user's id; Owner Question 6); the 16 KB cap rejecting a normal payload (live maximum is 167 bytes, about 100 times headroom); the Hub export now being admin-only (Owner Question 3). Rollback restores the exact saved live definitions.
4. **Grants that only look revoked.** `PUBLIC` still holds execute after a revoke from the logged-out role alone; logged-in and service roles must keep theirs; new functions are re-opened by the platform's default privileges. Verify with a full `has_function_privilege` matrix (3 roles x 17 functions) before and after, and re-run the "logged-out-executable owner-rights functions" listing: after apply it must contain exactly the **7** intended entries (categories 4, 5 and 6).
5. **Public-repository leakage and commit timing.** Migration header comments, test names and descriptions must be neutral; the test scans the migration and rollback headers for weakness words and fails on a hit; code files stay untracked until after apply; this plan and the ledger notes name no function. Also confirm the ledger/Master Reference wording is written after the fix ships and stays category-level.

## Approach (ordered implementation steps; verify commands included)
No deploys, no JavaScript. Test-first is not mandatory (none of these are `assets/js/*-engine.js` files); write the test before the SQL where practical and watch it fail first.

**Gate G0 (before-image, Claude, read-only).** Save to `scratch/pass2-before-image.sql` the `pg_get_functiondef` text of every function the migration changes (all 17 are listed in the mapping file), and to `scratch/pass2-acl-before.json` the `proacl` and `has_function_privilege` results for `anon`, `authenticated`, `service_role` on all 17. Verify: both files exist and are non-empty. These feed the rollback file.

**Gate G1 (caller re-check, Claude, read-only).** Re-confirm that no deployed edge function and no scheduled job calls a category 3 function: `cron.job` was already checked (no match); the deployed edge-function sources are checked either with the CLI's function download into `scratch/` (if the installed CLI supports it without Docker) or by trusting the scout's report if not. Rule fixed now so no second approval is needed: if any caller of a category 3 function with a logged-out or non-admin identity is found, that function's body check and revoke are **removed** from the migration (and its test constants), it is treated like category 5 ("leave as is" with an owner question), and the rest proceeds. If the check cannot be performed, the default is to proceed on the scout's report.

**Step 1: test first** `tests/function-access-migration.test.js` (see Test Plan). Verify (expected to fail until Step 3): `npx jest tests/function-access-migration.test.js`.

**Step 2: rollback file** `docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql`, built from the G0 before-image (see Database Changes). Verify: the test's rollback describe-blocks.

**Step 3: migration** `supabase/migrations/<timestamp>_harden_definer_function_access.sql`, inside one `BEGIN; ... COMMIT;`. Header comment: purpose by category, task slug, plan path, rollback path, date; no function names in prose, no weakness language. Statement order:
1. Fixed search path on the 6 functions that lack one (`ALTER FUNCTION ... SET search_path = ''`; every reference in their bodies is already schema-qualified, verified by reading).
2. Body rewrites (8 functions) with `CREATE OR REPLACE FUNCTION` using the exact live signature: 4 in category 3 (check first, then the existing logic; the two that record who acted use the real caller id and ignore the supplied one; one bounds its result size and requires the session leader; one requires admin), 3 in category 4 (counters only update public rows, using `is_public IS TRUE` because the column is nullable; the intake function raises for an oversized logged-out payload, authenticated branch unchanged), 1 in category 7 (refuses a logged-out caller and refuses a group id that already belongs to another user, before any delete or insert). Each keeps `SECURITY DEFINER` and states its `SET search_path` (the clause is replaced, not merged).
3. Revokes: `REVOKE EXECUTE ON FUNCTION <exact signature> FROM PUBLIC, anon;` for categories 1 and 3; `... FROM PUBLIC, anon, authenticated;` for category 2. No `GRANT` of any kind, no `ALTER DEFAULT PRIVILEGES`, nothing on categories 5 and 6.
Verify: `npx jest tests/function-access-migration.test.js` (all pass), `npx eslint .`, `node scripts/xss-audit.js` (unchanged), `git status` shows the three new files **untracked** and nothing else changed.

**Step 4: validation swarm** (dispatcher): xss-validator, test-lint-runner, test-guide-generator, per CLAUDE.md. Hold rule still applies: no commit yet.

**Step 5: apply and verify (dispatcher, after the validation swarm is clean)**:
`npx supabase db query --linked -f supabase/migrations/<timestamp>_harden_definer_function_access.sql`
then Claude runs the read-only checks in the Test Plan (grants matrix, search-path list, listing count, bodies contain their guards), then the rolled-back probe. Only then is the batch committed (migration, rollback, test, plan updates) and the Master Reference written in its own `chore(ledger)` commit.

## Test Plan
**Automated (CI via `npm test`; source-reading style like `tests/anon-policy-migration.test.js`):** `tests/function-access-migration.test.js` reads the migration and the rollback as text, strips `--` comments, splits statements (functions use `$$` bodies, so the splitter must respect dollar quoting) and asserts:
- Files: exactly one migration ends with `_harden_definer_function_access.sql`, its timestamp is later than `20261224120000` and every other migration; the rollback exists.
- Both files: exactly one `BEGIN` (first) and one `COMMIT` (last); no `DROP FUNCTION`, `DROP TABLE`, `TRUNCATE`, `DELETE FROM` or data `INSERT`/`UPDATE` at the top level (statements inside function bodies are allowed); no `ALTER DEFAULT PRIVILEGES`; no statement touches the category 5 or 6 functions.
- Revokes: every revoke of an execute right names `PUBLIC` **and** `anon` together; category 2 also names `authenticated`; no revoke names `service_role`; no `GRANT` in the migration; the set of revoked signatures equals the planned set (constants kept in the test, matching the mapping file).
- Bodies: every `CREATE OR REPLACE FUNCTION` uses `SECURITY DEFINER`, states `SET search_path`, keeps the exact live signature (parameter names and defaults compared to the before-image constants), and the planned guard appears **before** the first data statement in each body (position check); category 4 bodies contain no guard that would reject a logged-out caller; the counter bodies contain the public-row condition; the intake body contains the size cap constant 16384 inside its logged-out branch only; the two "who acted" bodies reference the real caller id and not the parameter in the written column.
- Search path: the 6 planned `ALTER FUNCTION ... SET search_path = ''` statements exist; none for the vendor functions.
- Neutral wording: the header comments of the migration and the rollback contain none of a forbidden-word list (for example "exploit", "vulnerab", "attack", "leak", "steal", "inject", "bypass", "abuse").
- Rollback: restores every changed body from the before-image (each changed function has a `CREATE OR REPLACE` in the rollback whose text equals the saved before-image constant, or the test compares to `scratch/pass2-before-image.sql` when present and otherwise to embedded constants); re-grants `PUBLIC` and the logged-out role (and `authenticated` for category 2); `RESET search_path` on the 6 functions; the rollback never changes policies, tables or the vendor functions.
- Run: `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit unchanged.

**Live read-only checks by Claude (read-only Supabase MCP, before and after apply):**
- Grants matrix: `has_function_privilege` for `anon`, `authenticated`, `service_role`, plus `PUBLIC` membership in `proacl`, for all 17 functions. Expected after: category 1 and 3 and 2 not executable by `anon`; category 2 also not by `authenticated`; category 4, 5 and 6 unchanged; `service_role` unchanged everywhere.
- Listing: `SECURITY DEFINER` functions in `public` executable by `anon` = exactly **7** (categories 4, 5, 6). `proconfig` is non-null for all 13 owned functions.
- Bodies: `pg_get_functiondef` of the 8 rewritten functions contains the planned guard, `SECURITY DEFINER` and the fixed path; policy count and policy text unchanged on all tables (compare `pg_policies` with the Batch 1 final state).
- No customer rows are read; row-returning functions are probed only with random or synthetic values.

**Rolled-back probe via the CLI** (the MCP is read-only; listed under Production Changes): `npx supabase db query --linked -f scratch/pass2-anon-probe.sql`. One transaction that **ends in `ROLLBACK`**, so nothing is stored. Each call that is expected to fail is wrapped in a block that catches the error and records pass/fail in a temporary table; the script ends with one `SELECT` of that table, then `ROLLBACK`. Matrix:
1. As `anon`: every category 1 and 3 function is refused with a permission error; category 4 functions still run (a counter on a random id changes nothing; the intake function accepts a small payload and refuses a payload over 16 KB; the one row it inserts is rolled back); category 5 still executes.
2. As `authenticated` with a **random synthetic user id** (not a real account): the category 1 helper returns false; category 3 functions are refused by their guard (not an admin / not the leader); the category 7 function is refused for a group id that belongs to another synthetic user and accepted for a fresh id.
3. As `service_role`: category 1 and 4 still execute; category 3 admin-guarded functions are refused (documented, accepted).
4. As `anon`, count-only reads of every table protected by the helper-using policies must not raise a function-permission error.
5. Simulated sign-up (a synthetic user inserted into the auth table as the platform auth role inside the transaction, with an unreachable example address): the profile row is created by the trigger and the role-assignment trigger runs; then roll back. If the guard trigger on profiles blocks a synthetic admin promotion, the admin-success path of category 3 is covered by the owner's manual test instead.
6. Public-row condition: inside the transaction, insert one private and one public synthetic row for the category 4 counters and call each counter as `anon` for both; only the public row changes.

**Manual (owner; the final tagged guide is generated at task end):**
- **Hub export** [READ-ONLY on data, runs one backup export]: NEXUZ/system tools area → **EXPORT BACKUP (XLSX)** (`btnExportBackup`) as an admin → busy label then exported; the file downloads. As a non-admin logged-in user (if one exists): the existing error path shows, nothing hangs.
- **Admin actions that use category 3 functions** [WRITES DB]: in each admin screen you use (external app or admin tool), run the action once as an admin; it still works. The exact screens come from `scratch/backend-hardening-pass2-mapping.md`.
- **Mobile app, logged out** [READ-ONLY]: use every flow you rely on while logged out (browsing, sending usage data, signing in); all still work.
- **Mobile app, logged in** [WRITES DB]: create and edit a device group; run the session-leader flow; everything still works.
- **New account sign-up** [WRITES DB]: only if the owner agrees to create a throwaway account; the profile row appears (the rolled-back simulation already covers this).

## Production Changes (owner approval)
Your "proceed" approves all of the following, once:
- **SQL, applied during /bucketlist after validation** with `npx supabase db query --linked -f supabase/migrations/<timestamp>_harden_definer_function_access.sql` (never `db push`, never pasted into the SQL Editor), project `qefmeivpjyaukbwadgaz`. In plain English: (1) closes 2 helper functions to logged-out callers and fixes their search path; (2) closes the 3 trigger helper functions to everyone but the platform's own roles; (3) adds a caller check inside 4 functions (admin, or session leader) and closes them to logged-out callers; (4) tightens what 3 functions that stay open to logged-out callers are allowed to do; (5) adds a logged-in and ownership check to 1 more function; (6) fixes the search path on 6 functions that had none. One function (category 5) and 3 vendor functions are deliberately left open. Everything is additive and safe for the current admin screens and sign-up; reversible with `docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql`.
- **Read-only before/after snapshots** (queries only; before-image saved in `scratch/`).
- **One rolled-back test transaction** via the CLI (`npx supabase db query --linked -f scratch/pass2-anon-probe.sql`): tries calls as the logged-out role, a synthetic logged-in user and the service role, simulates a sign-up, and ends with `ROLLBACK`, so no row is stored. Listed because it is a write attempt on production that is always undone.
- **Edge-function deploys:** None.
- **Production data writes:** None (the migration changes function definitions and execute rights only; the probe is rolled back).
- **Not run:** `NOTIFY pgrst, 'reload schema'` (no columns or signatures change), `ALTER DEFAULT PRIVILEGES`, any policy change.

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit is required. The only UI-adjacent effect is that the existing Hub **EXPORT BACKUP (XLSX)** action becomes admin-only on the database side (see Global Constraints).

## Database Changes
Live snapshot used for the decisions (read-only, 2026-12-24; names kept in scratch): 16 logged-out-executable owner-rights functions plus 1 logged-in-only function with a missing check; 6 owner-rights functions without a fixed search path; 4 functions with no `CREATE` in the migration history; 0 scheduled jobs calling any of them; 7 policies using the shared helper, all `TO authenticated`.

**Changes (all inside `BEGIN; ... COMMIT;`, no table, column, policy or RLS change):**
- Fixed search path on 6 functions (categories 1, 3, 7).
- 8 function bodies rewritten with the same signature, same owner and `SECURITY DEFINER` (categories 3, 4, 7), per the Decisions table.
- `REVOKE EXECUTE ... FROM PUBLIC, anon` on 6 functions (categories 1, 3) and `... FROM PUBLIC, anon, authenticated` on 3 functions (category 2).
- Unchanged: the grants of categories 4, 5 and 6; the logged-in and service-role execute rights of categories 1 and 3; the `admin_*` family.

**Rollback (planned content of `docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql`; function names appear only in the file itself, written from the G0 before-image before apply, one transaction):**
1. `CREATE OR REPLACE FUNCTION` with the exact saved live definition for each of the 8 rewritten functions (byte-for-byte from `pg_get_functiondef`, so the original search-path state is restored as well).
2. `ALTER FUNCTION ... RESET search_path` for the 6 functions whose path was fixed and that had none before (for the rewritten ones, step 1 already restores it; the reset is idempotent).
3. `GRANT EXECUTE ... TO PUBLIC, anon` on the categories 1 and 3 functions, and `... TO PUBLIC, authenticated` on the 3 trigger helpers, recreating the effective live privileges (the live trigger helpers had no explicit logged-out grant, only `PUBLIC`).
4. `COMMIT`.
Applied the same way (`npx supabase db query --linked -f docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql`) and only on the owner's say-so. If the before-image shows a live definition or grant differing from the mapping file, the implementer corrects the rollback before apply.

**Master Reference sync (required, in the `chore(ledger)` commit, after apply):** in `## Database Schemas`, add the "Function execute rights and guards" subsection (per function: who can execute, the guard in one line, fixed search path), the note that default privileges re-open new functions until revoked, and the note that four functions exist only in the live database. New tables: none (no RLS enablement needed).

## Out-of-scope findings
This is the plan's single leftovers list; it also serves as the follow-ups list (Roadmap batches included). Each line gets a ledger tag from the caller; the suggested tag follows each item. Severity in brackets. Wording stays neutral until the related item ships.
- Roadmap Batch 3 of this task (CSP first step: additive directives, find what needs `'unsafe-eval'`) [Files: index.html] — 📌 Tracked in chore/backend-security-hardening
- Roadmap Batch 4 (move the 6 inline `<script>` blocks of `index.html` to external files) [Files: index.html, assets/js/*] — 📌 Tracked in chore/backend-security-hardening
- Roadmap Batch 5 (remove `'unsafe-inline'` from `script-src`) [Files: index.html] — 📌 Tracked in chore/backend-security-hardening
- [High] One function stays as is this batch and moves to its own task (details kept outside the public repository) [Files: supabase/functions/<new>/index.ts, supabase/config.toml, supabase/migrations/<new>.sql] — 📥 Logged to chore/mobile-auth-path-review
- [Med] Decide the default execute rights for new functions in `public`, after confirming the mobile app needs [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Med] Add a further input check to the category 7 function after confirming what the app sends [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Med] Review one sign-up trigger and the related Auth settings [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Med] Review read access on one crew table after confirming which screens use it [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Low] Two group tables carry redundant `TO public` policies next to the owner-scoped ones; consolidate [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Low] A sign-up trigger has a robustness gap on unusual input; harden it [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Low] Review limits on the logged-out intake paths [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Low] Revisit whether the category 4 counters need a login once the app flow is confirmed (Owner Question 4) [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- [Low] The PostGIS extension is installed in the `public` schema; move it to the `extensions` schema in a planned window (needs care because spatial functions may be referenced unqualified) [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Live database differs from the migration history: one admin function's grants differ from the baseline file, 3 trigger helpers are executable by everyone live although the baseline grants only logged-in and service roles, and 4 functions exist only live (they have no `CREATE` in the history) [Files: supabase/migrations/00000000000000_schema.sql] — 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- The three vendor-managed PostGIS functions stay executable by logged-out callers; platform-owned, not changeable by us [Files: none] — 🚫 No task: by design
- The `admin_*` functions are executable by logged-in users but each checks the admin role first; advisor notices about them are expected [Files: none] — 🚫 No task: by design

## Follow-ups
The Out-of-scope list above is the single leftovers list, Roadmap batches included. Batch 2 build and validation findings (2026-12-24):
- Review the result scope of one crew function after confirming the app flow — 📌 Tracked in chore/backend-security-hardening
- One crew function returns an empty result for an edge case in member data (existing behaviour kept) — 📌 Tracked in chore/backend-security-hardening
- The Hub backup test mocks the table-list function, so the new admin-only rule is not covered by an automated test — 📌 Tracked in chore/lint-and-test-hygiene
- A refused Hub export shows only "Export Error" in the status bar with no message next to the button — 📥 Logged to Inbox
- The Backup & Restore button column uses a fixed 220px width (index.html about line 3095) — 📥 Logged to Inbox
- The Master Reference called the BRAINZ pane "A.I. Terminal" and placed the export button in the terminal — ✅ Fixed in the Master Reference (ledger commit)
- Admin-checked functions now refuse the service role (no user id); no server job calls them — 🚫 No task: by design
- Byte-exact rollback bodies can change line endings on checkout (core.autocrlf); the test compares normalized text — 🚫 No task: by design
- Mobile-app flows (sign-in, sign-up, telemetry, counters, crew invites, group save) can only be confirmed on a device — 🚫 No task: one-off owner action
- The account-delete and admin-helper functions have no web caller — 🚫 No task: false positive (used by policies and the mobile app)

## Owner Questions (defaults apply if you just say "defaults")
1. Approve the per-category decisions above (revoke and add checks for categories 1 to 3 and 7, tighten category 4, leave 5 and 6)? Default: yes.
2. Does the SK8Lytz mobile app call any category 3 function directly, and if so, is that only from a logged-in admin or session-leader screen (never while logged out)? Default: assume yes, logged-in only; the deployed edge functions are reported not to call them (re-checked in Gate G1; any contradiction removes that function from this batch).
3. Should the Hub backup export (the one repository caller) be admin-only? Default: yes (the Hub is your tool; a non-admin sees the existing error message).
4. Category 4: keep logged-out access for the two counters and the data-intake function, with the public-items-only rule and a 16 KB limit on a logged-out intake payload (live maximum 167 bytes)? Default: yes. Tell me if the app never lets logged-out visitors vote or download and I will close them in a later batch.
5. Category 5: leave it as is in this batch and handle it in its own later task? Default: yes.
6. Category 7: refuse an upsert when the group id already belongs to someone else (the app is assumed never to reuse ids), without yet limiting which device ids a user can attach? Default: yes.
7. Change the platform default so future functions in `public` are not executable by logged-out callers? Default: **no** (it could break future mobile-app functions); logged as a follow-up.
8. Approve the rolled-back sign-up simulation in the probe (it inserts a synthetic user into the auth table inside a transaction that is rolled back)? Default: yes; if you say no, the trigger revoke (category 2) is proven only by the `has_function_privilege` matrix and your manual new-account test.
9. Approve Roadmap Batches 3 to 5 (the three CSP steps) as later batches with their own plans? Default: yes.
