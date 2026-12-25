# Plan: Security Must-Fix, Batch 1 of 2 (`fix/security-must-fix`, pass 1)

Written 2026-12-24 by the implementation planner. It builds on the linked baseline plan [fix-security-must-fix.md](fix-security-must-fix.md) (not edited) and the [ledger consolidation ADR](../architecture/ledger-consolidation-2026-12-25.md). Only read-only database queries (SELECT on the rules catalog, the row-security settings, the functions list and a few counts) were run while planning; nothing was written.

**Public-repo note:** this plan is committed. It names only the tables this batch fixes. Anything that stays open after this batch (including Batch 2) is described by category and fix only; exact locations are kept privately by the owner session (`scratch/`, gitignored). The plan is pushed only after the migration has been applied and checked, at `/ship-it`.

## Goal
Batch 1 is item S2 of the baseline plan: today any signed-in account can read and change the Hub's business tables. After this batch only admin accounts (`public.is_admin()`) can. One migration, applied with the HYBRID rule (`npx supabase db query --linked -f ...` during `/bucketlist`, after a rolled-back rehearsal). No deploys, no data writes, no code change in `assets/js/` or `index.html`.

## Type
`[Type: security, backend]` — security kit (RLS review, neutral wording, XSS scan of touched files: none touched) plus backend kit (live schema read first, rollback SQL, Master Reference update).

## Scope and ownership (CLAUDE.md § Scope)
- **Website tables (changed):** the 24 tables listed under Database Changes. Evidence for each is in that table: the Hub module that reads or writes it, the backup list in `assets/js/system-tools-module.js`, or the Master Reference "Task Engine" section.
- **Not touched:** every SK8Lytz phone-app table (Master Reference ownership note, 2026-12-25), any table the phone app also uses, every routine, every right, every setting, the two edge functions, scheduled jobs and limits. The migration proves this itself: a fingerprint of every rule outside the 24 tables is recorded before and compared after (self-check d).
- **Routine `public.is_admin()`:** shared helper used by existing rules; used read-only here, not changed (self-check e confirms its rights are unchanged).
- **Sign-up path: not changed.** Plain-words flag, because the sign-up path is shared: accounts created through SK8Lytz phone-app sign-up have the ordinary (non-admin) role, so after this batch they can no longer read or change these 24 Hub tables. No phone-app screen is documented as using them. The owner should know this (Owner question 1 and the optional phone-app check in the Test Plan).
- **Edge functions** (`shopify-webhook`, `shopify-force-sync`, website): use the service role, which ignores these rules; unaffected, no deploy.

## Global Constraints
All of CLAUDE.md applies. Those that bite here:
- Vanilla JS only, no `var` in new code; no new npm package or CDN library (dependency gate; none needed). The new test uses only `fs`/`path` and jest, as the existing migration tests do.
- Flexbox only, 48px tap zones, **Close** button wording: not applicable (no UI is created, changed or moved).
- XSS (CLAUDE.md § DOM security): no HTML or DOM code is touched, so no new `innerHTML`/`insertAdjacentHTML`/`document.write` and no ternary fallback. `node scripts/xss-audit.js` is still run as a no-regression check (expected: no change from the current result).
- 4-state UX, `executeWithButtonAction`, zero-refresh: see the three sections below (no change to code; behaviour confirmed).
- Database (HYBRID): one migration `supabase/migrations/<timestamp>_<name>.sql`; applied with `npx supabase db query --linked -f <file>` during `/bucketlist` after validation; never `supabase db push`, never the SQL Editor, never `migration repair`. Additive-safe for the old code **only if** every Hub user is an admin (Owner question 1). `NOTIFY pgrst, 'reload schema'` is **not** needed (no columns added).
- RLS: row-level security is the only boundary (the API key is public). New rules are `PERMISSIVE`, `TO authenticated`, admin check `(SELECT public.is_admin())` in both the row condition and the check. Row security stays on for every table; table rights are not changed. A new table would need RLS on before shipping: no new tables here.
- Wording: neutral, per the public-repo note above.

## Security (XSS, RLS)
- **RLS (the change):** each of the 24 tables currently has only rules that give every signed-in account the same commands (read, add, change, remove as listed below). The migration drops those and creates admin-only rules with the **same commands** (no new permission is invented: a table that had read+add+remove but no change keeps no change). Logged-out callers already have no rule on these tables and still have none.
- **Admin check:** `is_admin()` is `SECURITY DEFINER`, fixed `search_path = ''`, reads the caller's role from the profiles table, executable by the logged-in role and the service role only. Returns NULL (denied) when the caller has no profile row. Wrapping it as `(SELECT public.is_admin())` makes the database evaluate it once per statement, not once per row (same shape as the already-shipped admin-only rules).
- **Views and routines:** no view in the app schema reads these tables, and no database routine or trigger mentions them (read-only catalog check), so no owner-rights path bypasses the new rules.
- **XSS:** none touched. Scanner run is a regression check only.

## 4-state UX
No code change. Behaviour for the four states, confirmed (not changed):
- **Loading:** the boot screen already shows progress while the Hub tables load.
- **Error with fallback:** a refused write (non-admin) surfaces through `executeWithButtonAction`'s existing error label and the System Log; the boot sequence's existing "System Boot Fail" path handles a refused read that returns an error.
- **Empty:** for a non-admin the database returns an empty list (not an error) for a read, so Hub screens show their existing empty states.
- **Success:** admin accounts see exactly what they saw before.

## UI mutex
No button is added or changed. Existing mutation buttons already use `window.executeWithButtonAction` (Save → Saving... → Saved!). Not re-edited.

## Zero-refresh
No code change. The Hub's live listener (`assets/js/system-realtime-sync.js`) receives row changes through the same rules, so admin sessions keep live updates; a non-admin session stops receiving them. Render functions are not touched.

## Files Touched
Batch 1 files are database and test files only; they do not overlap with any other batch.

| File | Change | Commit |
|---|---|---|
| `supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql` | new migration (stamp is after the latest existing `20261225150000`) | batch commit |
| `docs/plans/fix-security-must-fix_ROLLBACK.sql` | new rollback (recreates the 30 old rules exactly) | batch commit |
| `tests/business-tables-admin-migration.test.js` | new source-reading test | batch commit |
| `tools/SK8Lytz_App_Master_Reference.md` | `## Database Schemas`: new "Business Table Access" section and corrected per-table notes | separate `chore(ledger)` commit |
| `scratch/` (gitignored, not committed) | rule snapshot fixture, rehearsal script | none |

Untouched on purpose: `assets/js/*`, `index.html`, `scripts/db-rights-audit.sql` (re-run, not edited), edge functions. Ledger line updates are done by the dispatcher.

## Database Changes (schema changes: exact table list and rule shapes)
Live rules read 2026-12-24 (rule count in the app schema: 118; it must still be 118 afterwards). Every old rule below is `PERMISSIVE`, `TO authenticated`, with row condition `true` (and check `true` where a check exists). Row security is on for all 24 tables; table rights unchanged.

**Pattern A: one rule for all commands.** Old: one `ALL` rule, condition `true`, check `true`. New: `<table>_admin_all`, `FOR ALL TO authenticated USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()))`.

| Table (all website) | Old rule name (to drop and to recreate in rollback) | Who uses it in the Hub (evidence) |
|---|---|---|
| `cyclez` | `authenticated_full_access` | Task Engine (`task-engine.js`) |
| `full_landed_costs` | `authenticated_full_access` | `system-app-core.js`, `bom-module.js`, NEXUZ import tools |
| `inventory_adjustments_log` | `Allow authenticated read and insert` (an `ALL` rule despite its name) | `inventory-module.js` |
| `inventory_consumption` | `authenticated_full_access` | `inventory-module.js`, `production-module.js`, `sales-module.js`, `packerz-module.js`, `print-module.js`, `barcodz-module.js` |
| `label_designs` | `labelz_authenticated_only` (an `ALL` rule) | `labelz-module.js`, `bom-module.js` |
| `pack_ship_sops` | `authenticated_full_access` | `packerz-module.js`, `production-module.js` |
| `print_queue` | `authenticated_full_access` | `print-module.js`, `production-module.js` |
| `product_recipes` | `authenticated_full_access` | `bom-module.js`, `labelz-module.js` |
| `production_sops` | `authenticated_full_access` | `production-module.js`, `packerz-module.js` |
| `projectz` | `authenticated_full_access` | Task Engine |
| `raw_orders`, `raw_parcel_items`, `raw_parcel_summary` | `authenticated_full_access` (each) | `system-tools-module.js` (NEXUZ import tools) |
| `sales_ledger` | `authenticated_full_access` | `sales-module.js`, `packerz-module.js`, `analytics-module.js`, `neogleamz-engine.js` |
| `storefront_aliases` | `authenticated_full_access` | `system-app-core.js`, `sales-module.js` |
| `tagz`, `task_activity`, `task_comments`, `taskz`, `teams` | `authenticated_full_access` (each) | Task Engine |
| `work_orders` | `authenticated_full_access` | `production-module.js`, `print-module.js` |

That is 21 tables with 21 old rules and 21 new `_admin_all` rules.

**Pattern B: one rule per command (command shapes preserved).**

| Table (website) | Old rules (name, command) | New rules (all `TO authenticated`) |
|---|---|---|
| `inventory_snapshots` | `Enable read access for all users` SELECT; `Enable insert for all users` INSERT; `Enable delete for all users` DELETE | `inventory_snapshots_admin_select` (USING admin), `inventory_snapshots_admin_insert` (WITH CHECK admin), `inventory_snapshots_admin_delete` (USING admin) |
| `label_templates` | `Enable read access for all users` SELECT; `Enable insert for all users` INSERT; `Enable update for all users` UPDATE (condition and check `true`); `Enable delete for all users` DELETE | `label_templates_admin_select`, `_admin_insert` (WITH CHECK), `_admin_update` (USING and WITH CHECK), `_admin_delete` |
| `sop_archives` | `auth_select_sop_archives` SELECT; `auth_insert_sop_archives` INSERT | `sop_archives_admin_select`, `sop_archives_admin_insert` (WITH CHECK admin) |

Total: **24 tables, 30 rules dropped, 30 rules created, net rule count change 0.** No table, column, view, index, trigger, routine, table right or row-security setting is added, removed or changed. Every table has no other rule today (checked), so after the migration each carries exactly its new rule(s).

**Migration shape** (follows `supabase/migrations/20261225010000_review_read_access.sql`; no `EXECUTE`, no dynamic SQL, no `GRANT`/`ALTER`):
1. `BEGIN;`
2. Before-record DO block: stores in transaction-local settings the total rule count, a fingerprint (count plus md5) of every rule **outside** the 24 tables, a row-security fingerprint, table-rights fingerprints, and routine-rights fingerprint.
3. Per table: `DROP POLICY IF EXISTS <old> ON public.<table>;` for every old rule, then `CREATE POLICY ...` for the new rule(s). Neutral header comments (categories, not table names).
4. Self-check DO block (any failure raises and cancels the whole transaction):
   (a) no old rule name and no permissive literal-true rule for the logged-in or every-role group remains on the 24 tables;
   (b) each of the 30 new rules exists with the planned command, `PERMISSIVE`, `{authenticated}`, admin check in the row condition and, where the command has a check, in the check; each of the 24 tables carries exactly its planned number of rules; the logged-in role still holds the table rights the new rules rely on;
   (c) row-security fingerprint unchanged and row security on for all 24;
   (d) the fingerprint of every rule outside the 24 tables is unchanged (this is what proves no phone-app or shared table moved);
   (e) `is_admin()` still executable by the logged-in role and by neither the logged-out role nor everyone; rights on every other routine unchanged;
   (g) table-rights fingerprints unchanged;
   (h) total rule count equals the recorded count (net change 0).
5. `COMMIT;`

**Rollback:** `docs/plans/fix-security-must-fix_ROLLBACK.sql`. One transaction: drops the 30 new rules, recreates the 30 old rules exactly (name, `AS PERMISSIVE`, command, `TO authenticated`, `USING (true)` / `WITH CHECK (true)` as captured above). Header: owner only, how to run (`npx supabase db query --linked -f scratch/<copy>.sql`), the trigger for using it ("an admin Hub session shows empty lists or refused saves after this batch"), "no known inexactness". After it, `scripts/db-rights-audit.sql` section 0 must show the same count and fingerprint as before the batch.

**Master Reference (`## Database Schemas`, separate `chore(ledger)` commit):** add "Business Table Access (migration `20261225160000_restrict_business_tables_to_admin.sql`)" listing the 24 tables, the two patterns and the new rule names; correct the per-table notes that quote the old rule (for example the `sales_ledger` line "RLS unchanged (`authenticated_full_access`)"); update the Read Access note "Every Hub login is an admin account" to cover these tables; keep the audit-script "Check" lines. Describe only what is fixed; no statement about any other table.

## Review Focus (riskiest first)
1. A legitimate Hub login that is not an admin gets empty screens and refused saves (the migration cannot tell; Owner question 1 plus the account check at rehearsal time).
2. A table's command shape accidentally widened or narrowed (the per-command tables: snapshots, templates, archives) — the test compares each new rule's command with the old one.
3. The self-check really cancels on any unplanned change, in particular any rule outside the 24 tables, and the rollback really restores the old rules byte-for-byte in meaning.
4. A phone-app screen that reads one of the 24 tables (none is documented) — optional phone-app check after apply.
5. Admin Hub spot-check: every tab in the Test Plan table loads, saves and live-updates as before.

## Implementation Steps
All steps are for the batch implementer, in this order. Implementers never commit; the batch gets one commit after validation.

**0. Re-read the live rules (read-only).** Query `pg_policies` (public schema) for the 24 tables and save the exact result to `scratch/must-fix-s2-policies.json` (fixture used by the local-only test checks: `{ originals: [...], allTables: [...all table names in the app schema...] }`, same shape as `scratch/followups-b3-policies.json`). Compare with the Database Changes list above. If any table or rule differs, stop and report (the live result wins, but a new or missing table needs the owner's look first). Verify: the file exists and holds 30 originals.

**1. `tests/business-tables-admin-migration.test.js` (write first; it fails until step 2 exists).** Copy the structure of `tests/read-access-migration.test.js` (tokenizer, `parseCreatePolicy`, `parseDropPolicy`, rule mirror). Constants: the 30-row expected table (table, old name, new name, command), `ADMIN_EXPR = '(SELECT public.is_admin())'`, `SUFFIX = '_restrict_business_tables_to_admin.sql'`, `PREVIOUS_STAMP = '20261225150000'`. Assertions:
   - exactly one migration with the suffix, stamp newer than `PREVIOUS_STAMP`, unique among all files; the rollback file exists;
   - migration and rollback: exactly one `BEGIN` first and one `COMMIT` last; no `GRANT`, `ALTER`, `ROW LEVEL SECURITY`, `EXECUTE`, `CREATE FUNCTION/TRIGGER/TABLE/VIEW`, data statement, `NOTIFY`; the only tables named are the 24;
   - statement allow-list and counts: 2 DO blocks, 30 drops, 30 creates; before-record first, self-check last before `COMMIT`; all of a table's drops come before its creates, with nothing else between them;
   - drops exactly the 30 old names; creates exactly the 30 new names; each is `PERMISSIVE`, roles `['authenticated']`, condition equal to `ADMIN_EXPR` where the command has a condition, check equal to `ADMIN_EXPR` where it has a check, and the new command equals the old command (no widening); no literal `true` anywhere in the creates;
   - self-check covers (a), (b), (c), (d), (e), (g), (h), reads catalogs only, compares with the recorded values (every setting key written by the before-record is read by the check), string literals limited to roles, rights, the 24 table names, rule names, setting keys and messages;
   - neutral wording: none of the forbidden words list used by the template test; header comments name no table and no rule;
   - rollback: header says owner only, the command, one transaction, the migration file name, "Trigger:" and "no known inexactness"; it drops exactly the 30 new rules and recreates exactly the 30 old ones with their original shapes; no DO block, no `REVOKE`/`GRANT`;
   - rule mirror (no database): build the before-image from the expected table; after the migration a non-admin and a logged-out caller get `----` on all 24 tables, an admin gets exactly the letters the old rules gave a signed-in account (so the pattern-B tables keep their shape, for example snapshots `RI-D`, templates `RIUD`, archives `RI--`), the service role keeps `RIUD`; migration then rollback returns the before-image exactly;
   - local only (runs when the scratch fixture exists): the rollback recreates the saved original definitions exactly (name, roles, command, condition, check); every saved original on the 24 tables is dropped by the migration; no table name from the saved all-tables list other than the 24 appears in the migration, the rollback or this test file.
   Verify: `npx jest tests/business-tables-admin-migration.test.js --coverage=false` (red before step 2 and 3, green after).

**2. `supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql`.** Write it exactly as the migration shape above. Header comment: purpose in category words, plan path `docs/plans/fix-security-must-fix-pass1.md`, rollback path, date, apply command, audit script. Verify: the new test passes; `npx eslint .` and `npm test` stay clean.

**3. `docs/plans/fix-security-must-fix_ROLLBACK.sql`.** Write from the fixture of step 0 (not from memory). Verify: the new test passes, including the local-only fixture check.

**4. Rolled-back rehearsal (live project, nothing persists).** Create `scratch/s2-rehearsal.sql` = the migration with its final `COMMIT;` replaced by `ROLLBACK;`, followed (before the `ROLLBACK;`) by one extra check block that is **not** part of the migration: look up (inside the block, never printed) one admin account and one non-admin account, then for each of the 24 tables count rows as the table owner, as the logged-in role with the admin account's identity (must equal the owner's count), as the logged-in role with the non-admin identity (must be 0), and as the logged-out role (must be 0); raise on any mismatch. Run `npx supabase db query --linked -f scratch/s2-rehearsal.sql`. Pass = no error (the migration self-check and the extra block both passed). Then re-run the read-only rules query (Test Plan, query 1) and confirm it still shows the 30 old rules and count 118 (nothing persisted). Capture counts and the pass line for the report. If it fails, fix the migration and repeat; never apply a migration that did not pass its rehearsal.

**5. Apply.** `npx supabase db query --linked -f supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql` (covered by the owner's "proceed"). Run the post-apply queries (Test Plan, queries 2 to 4) and `npx supabase db query --linked -f scripts/db-rights-audit.sql`.

**6. Validation swarm** (run by the dispatcher): `npm test`, `npx eslint .`, `node scripts/xss-audit.js` (regression check), the browser spot-check below.

**7. Master Reference update** in its own `chore(ledger)` commit (never mixed with code; the pre-commit hook enforces this).

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **One SQL step:** `supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql`, applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`. In plain words: replace the "any signed-in account" rules on 24 Hub business tables with "admin accounts only" rules; same commands, nothing else changes.
- **Rolled-back rehearsal first:** the same file is run once against the live project with its final commit replaced by a cancel, plus a check that an admin account still sees every table and a non-admin sees none. Nothing persists. The real run happens only if the rehearsal passes.
- **Safe for the old code:** yes, if every Hub login is an admin account (Owner question 1). Admin sessions behave exactly as before.
- **Rollback available:** `docs/plans/fix-security-must-fix_ROLLBACK.sql` (owner only, copy to `scratch/` and run).
- **No** edge-function deploys, **no** production data writes, **no** column or table changes, no `NOTIFY pgrst, 'reload schema'`.
- Read-only database queries only for verification (never `supabase db push`, never the SQL Editor).

## UI Topology
None. No button, modal or element is added, removed or moved; the Mermaid Architectural Blueprint is not edited.

## Test Plan
**Automated**
- `npx jest tests/business-tables-admin-migration.test.js --coverage=false` (new; red first, then green).
- `npm test` and `npx eslint .` clean (counts recorded in the report; baseline counts taken before the first edit).
- `node scripts/xss-audit.js` (no change expected; no file with HTML code is touched).

**Rehearsal (live, rolled back)** as in Implementation Step 4: migration self-check passes; admin identity sees the same row counts as the owner role on all 24 tables; non-admin and logged-out identities see 0; query 1 afterwards unchanged.

**Post-apply read-only queries** (Supabase MCP or `npx supabase db query --linked`; SELECT only)
1. Old rules gone: rules on the 24 tables whose name is one of the 30 old names, or that are permissive literal-true for the logged-in or every-role group → expect 0 rows.
2. New rules present: the 30 expected `(table, name, command)` rows exist, each `PERMISSIVE`, `{authenticated}`, with `is_admin()` in the condition (and in the check where the command has one) → expect 30 of 30, and exactly that many rules on those 24 tables.
3. Nothing else moved: total rule count in the app schema is 118 (same as before); run `scripts/db-rights-audit.sql`; section 1 count is `0` and sections 2 and 3 are empty.
4. Row security on for all 24 tables; `is_admin()` execute rights unchanged.

**Admin browser spot-check** (Chrome 120+, owner logs in; Claude runs the [READ-ONLY] steps with Playwright and never types credentials; steps marked [WRITES DB] are for the owner). Expected for every row: the screen loads with data, no "System Boot Fail", no refused-save message.

| Tabs and panes | Tables exercised | Check |
|---|---|---|
| Boot (login) | `full_landed_costs`, `product_recipes`, `inventory_consumption`, `work_orders`, `production_sops`, `sales_ledger`, `storefront_aliases`, `label_designs` | [READ-ONLY] logs in to a populated Hub, progress bar completes |
| STOCKPILEZ → DATAZ, EDITZ, STOCKZ | `inventory_consumption`, `full_landed_costs` | [READ-ONLY] lists load; [WRITES DB] one reversible stock edit saves ("Saved!") and the list refreshes without reload |
| STOCKPILEZ → STOCKZ → audit console (cycle count) | `inventory_adjustments_log` | [READ-ONLY] the audit history loads; [WRITES DB] only if the owner chooses to log a test adjustment |
| STOCKPILEZ snapshots (create / list / delete a recovery point) | `inventory_snapshots` | [READ-ONLY] list loads; [WRITES DB] create then delete a test snapshot |
| MAKERZ → RECIPEZ | `product_recipes`, `full_landed_costs`, `label_designs` | [READ-ONLY] recipe list and costs load |
| MAKERZ → BATCHEZ, LAYERZ | `work_orders`, `print_queue`, `production_sops` | [READ-ONLY] work-order list and queue load; SOP opens |
| FULFILLZ → PACKERZ | `sales_ledger`, `pack_ship_sops`, `sop_archives`, `inventory_consumption` | [READ-ONLY] order list and SOP rows load; archives list loads |
| FULFILLZ → LABELZ and the label designer | `label_designs`, `label_templates`, `product_recipes` | [READ-ONLY] designs and templates list; [WRITES DB] save then delete a test template |
| REVENUEZ → ORDERZ, STATZ, PROFIT FORENSICZ | `sales_ledger` | [READ-ONLY] KPIs and charts paint (compare the Gross Revenue figure with a value noted before apply) |
| NEXUZ → SALEZ (Ledger), SKU Alias Manager | `sales_ledger`, `storefront_aliases` | [READ-ONLY] ledger and aliases load |
| NEXUZ → IMPORTZ (Data Sync) | `raw_orders`, `raw_parcel_items`, `raw_parcel_summary`, `full_landed_costs` | [READ-ONLY] import cards load (do not import) |
| NEXUZ → BRAINZ → EXPORT BACKUP (XLSX) | every backed-up table | [READ-ONLY] export completes; the file has a sheet for each table |
| TASKZ (header modal) | `taskz`, `cyclez`, `projectz`, `teams`, `tagz`, `task_comments`, `task_activity` | [READ-ONLY] board loads; [WRITES DB] create then archive a test task and see it appear and update live without reload |
| Two admin sessions at once | the table above | [READ-ONLY] a change in one session shows in the other (live listener still works) |

**Non-admin and phone-app checks (owner, optional, [READ-ONLY])**
- If the owner has the non-admin Hub account at hand: login shows empty screens, no data (expected, by design).
- Open the SK8Lytz phone app signed in once and use its main screens: nothing should report a refused read. This is a check of the shared project only; no phone-app object is changed.

## Owner Questions (defaults in bold)
1. **Non-admin Hub logins.** After this batch any Hub login that is not an admin sees empty screens and its saves are refused. Claude reads the account list (counts only) at rehearsal time and tells you in chat how many non-admin accounts exist. Is every account that signs in to the Hub an admin? **Default: yes (same answer as 2026-12-24); the batch proceeds. If no: promote that account to admin first, or the batch waits.** **Owner answer 2026-12-24: yes, every Hub login is an admin.**
2. **Tables shared with the SK8Lytz phone app** are outside this batch by the scope rule; any discussion happens in chat, not in this file. **Owner answer 2026-12-24: leave it, no task.**
3. **Scope:** only the 24 tables listed above. **Owner answer 2026-12-24: confirmed.**

## Batch 2 preview (separate plan, `fix-security-must-fix-pass2.md`)
Batch 2 is a separate plan (`fix-security-must-fix-pass2.md`) with its own approval. Nothing about it is decided or written in this pass.

## Out-of-scope findings
This section is also the plan's follow-ups list.
- None for this batch beyond the list under Follow-ups below. Shared tables are out of scope by rule.

## Follow-ups
### Dispositions after Batch 1 (owner "proceed", 2026-12-24)
- A QA sign-off path in PACKERZ for production work orders reads and writes a table that no longer exists, so that sign-off fails → 📥 Logged to fix/hub-bug-fixes
- TIPZ save-on-click-away never fires → 📌 Tracked in fix/hub-bug-fixes
- Master Reference column names out of date for four of the fixed tables → ✅ Fixed (this batch's ledger commit)
- Items outside this batch's scope, discussed in chat (owner's choices 2026-12-24) → 🚫 No task: owner declined 2026-12-24
- Signed-in accounts without the admin role (owner confirmed none is a Hub login) → 🚫 No task: by design
- One project-settings check in the Supabase dashboard → 🚫 No task: one-off owner action
- Ten minor items (error handling on refused writes, render tidy-ups, scanner baseline, a helper's volatility, migration-history record) → 🚫 No task: below threshold

## Batch 1 evidence
- Rolled-back rehearsal passed on the live project: an admin identity saw the owner-role row count on all 24 tables; a non-admin and a logged-out caller saw 0; rule count 118 inside the transaction; nothing persisted afterwards.
- Applied 2026-12-24 with `npx supabase db query --linked -f`. Read-only check afterwards: 118 rules in total, 30 of 30 admin rules on the 24 tables, no literal-true rule left on them, row security on for 24 of 24, admin-check rights unchanged.
