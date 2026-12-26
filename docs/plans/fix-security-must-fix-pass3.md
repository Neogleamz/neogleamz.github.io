# Plan: Security Must-Fix, Batch 3 of 3 (`fix/security-must-fix`, pass 3)

Written 2026-12-25 by the implementation planner. It builds on the baseline plan [fix-security-must-fix.md](fix-security-must-fix.md), the Batch 1 plan [fix-security-must-fix-pass1.md](fix-security-must-fix-pass1.md) (database migration pattern: before-record, self-check, rollback, test) and the Batch 2 plan [fix-security-must-fix-pass2.md](fix-security-must-fix-pass2.md) (what the phone capture page does now). None of them is edited. Only read-only database queries (SELECT on the rules catalog, the bucket list, the role and rights catalogs, and a few counts) were run while planning; nothing was written.

**Public-repo note:** this plan is committed together with the fix. It names only the one file-storage bucket and the rules this batch changes. Every other bucket, table, routine or setting is described only as "everything else", never by name or setting. Notes about anything else stay in the owner session's private notes (`scratch/`, gitignored).

## Goal
Today any signed-in account can add files to, and remove files from, the Hub's SOP media bucket (`sop-media`: SOP photos, PDFs and the pictures taken by the phone camera). After this batch only admin accounts (`public.is_admin()`) can. One migration, applied with the HYBRID rule (`npx supabase db query --linked -f ...` during `/bucketlist`, after a rolled-back rehearsal). No deploy, no data write, no change in `assets/js/` or `index.html`.

Reading a file through its public link is not changed (the bucket stays public; see Owner question 2).

## Type
`[Type: security, backend]` — security kit (RLS review, neutral wording, XSS scan of touched files: none touched) plus backend kit (live rules read first, rollback SQL, Master Reference update).

## Scope and ownership (CLAUDE.md § Scope)
- **Website object (changed):** the `sop-media` file-storage bucket's two access rules on the storage objects table. Evidence it is the website's: the only code that uses it is the Hub (`assets/js/packerz-module.js` media picker and phone-camera upload slots, `assets/js/production-module.js` SOP attachment upload, an unused constant in `assets/js/labelz-module.js`) and the phone capture page `tools/remote-capture.html` (a website page); the Master Reference documents it only under the Hub's SOP editor (`### Direct File Uploads`, `sops/{sop_type}/{product_id}/...` paths). No document in this repository ties it to the SK8Lytz phone app. The phone app's own code is a separate project and is not read here, so the owner's optional phone-app check (Test Plan, owner step 5) covers that gap.
- **Not touched:** every other bucket and every storage rule that is not one of the two below; the bucket settings themselves (public flag, size limit, allowed types); every table, routine, right, edge function, scheduled job and limit. The SK8Lytz phone app's objects are not changed and no task is logged for them. The migration proves this itself: a fingerprint of all the other storage rules, of all bucket settings and of every app-schema rule is recorded before and compared after (self-checks d, f, h).
- **Shared sign-up path (plain-words flag):** sign-up is shared with the SK8Lytz phone app. Accounts created through SK8Lytz phone-app sign-up have the ordinary (non-admin) role, so **after this batch they can no longer add files to, or remove files from, this Hub bucket**. This is intended: no document here shows a phone-app screen using it, and the sign-up path itself is not changed. (Same plain-English line as Batch 1; Owner question 1.)
- **Edge functions** (`shopify-webhook`, `shopify-force-sync`, website): do not use file storage; unaffected; no deploy.
- **Phone capture page:** after Batch 2 it holds no sign-in at all. It uploads through a one-file upload permission that the signed-in Hub issues (`createSignedUploadUrl`, then `uploadToSignedUrl`), so it should not depend on these rules after this batch. The owner's phone test is the proof (Test Plan, owner step 2).

## Global Constraints
All of CLAUDE.md applies. Those that bite here:
- Vanilla JS only, no `var` in new code; no new npm package or CDN library (none needed; the new test uses only `fs`/`path` and jest, as the earlier migration tests do).
- Flexbox only, 48px tap zones, **Close** button wording: not applicable (no UI is created, changed or moved).
- XSS (CLAUDE.md § DOM security): no HTML or DOM code is touched, so no new `innerHTML`/`insertAdjacentHTML`/`document.write` and no ternary fallback. `node scripts/xss-audit.js` is run as a no-regression check (expected: unchanged).
- 4-state UX, `executeWithButtonAction`, zero-refresh: see the three sections below (no code change; behaviour confirmed).
- Database (HYBRID): one migration `supabase/migrations/<timestamp>_<name>.sql`; applied with `npx supabase db query --linked -f <file>` during `/bucketlist` after validation and a rolled-back rehearsal; never `supabase db push`, never the SQL Editor, never `migration repair`. Safe for the old code **only if** every Hub login is an admin (Owner question 1). `NOTIFY pgrst, 'reload schema'` is **not** needed (no columns added; file-storage rules are read by the storage service from the database on each request).
- RLS: row-level security is the only boundary (the API key is public). New rules are `PERMISSIVE`, `TO authenticated`, with the bucket condition kept and the admin check `(SELECT public.is_admin())` added to it. Row security stays on; table rights are not changed. No new table.
- Wording: neutral, per the public-repo note.

## Security (RLS)
- **Today (live, read 2026-12-25):** the bucket has exactly two rules on the storage objects table, both `PERMISSIVE`, `TO authenticated`, and both pass for any signed-in account: `auth_upload_sop_media` (INSERT, check `bucket_id = 'sop-media'`) and `auth_delete_sop_media` (DELETE, condition `bucket_id = 'sop-media'`). It has no read (SELECT) rule and no change (UPDATE) rule, and logged-out callers have no rule for it.
- **After:** four admin-only rules on this bucket (owner question 3), each with the bucket condition **and** the admin check:
  - `sop_media_admin_insert` — `FOR INSERT TO authenticated WITH CHECK ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()))`
  - `sop_media_admin_select` — `FOR SELECT TO authenticated USING ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()))`
  - `sop_media_admin_delete` — `FOR DELETE TO authenticated USING ((bucket_id = 'sop-media'::text) AND (SELECT public.is_admin()))`
  - `sop_media_admin_update` — `FOR UPDATE TO authenticated USING (bucket and admin) WITH CHECK (bucket and admin)`
- **Read and change rules for admins (owner question 3, probe 2026-12-25):** the bucket had no read or change rule, so listing and the lookups behind move and remove returned nothing even for admins. This batch adds admin-only read and change rules; non-admins still get nothing.
- **Scope of the change:** the migration drops exactly the two rules above and creates exactly the four new ones; a self-check proves no other storage rule changed.
- **Admin check:** `is_admin()` is `SECURITY DEFINER`, fixed `search_path = ''`, reads the caller's role, executable by the logged-in role and the service role only, returns NULL (denied) for a caller with no profile row. Wrapping it as `(SELECT public.is_admin())` makes the database evaluate it once per statement (same shape as the shipped Batch 1 rules).
- **Public reads unchanged:** the bucket is public, so a file's public link needs no rule and keeps working for everyone (the Hub embeds those links in SOP checklists, prints and the pairing flow). Only adding and removing files is restricted.
- **Service role** ignores row rules and is unaffected.
- **XSS:** none touched.

## 4-state UX
No code change. Behaviour, confirmed (not changed):
- **Loading / Success:** admin accounts see exactly what they saw before: upload status line "Uploading…" then "Uploaded", delete "Deleting…" then "Deleted successfully", phone-camera slot request then upload.
- **Error with fallback:** a refused add or remove (a non-admin account, or a logged-out caller) comes back from the storage service as an error; the existing status lines already show it (`Upload failed: …`, `Delete failed: …`, and for the phone camera the Hub's "could not issue an upload permission" reply with the phone's Retry button).
- **Empty:** unchanged (the media picker's own "No files yet" state).

## UI mutex
No button is added or changed. The upload and delete controls already lock while they run (existing status-line pattern; the phone shutter blocks during upload). Not re-edited.

## Zero-refresh
No code change. After an add or remove the existing code re-invokes `refreshSOPMediaGrid()` (picker) and the existing staged-photo renders (phone camera); nothing new to wire.

## Approach
1. **Re-read the live rules** (read-only) and save them to `scratch/must-fix-b3-policies.json` (private fixture, same idea as the Batch 1 fixture). If the two old rules differ from the text above, stop and report (the live result wins).
2. **One migration** `supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql` (stamp is after the latest existing `20261225160000`). Shape follows Batch 1; no `EXECUTE`, no dynamic SQL, no `GRANT`/`ALTER`:
   1. `BEGIN;`
   2. Before-record DO block (`$b3_before$`): stores in transaction-local settings (`neogleamz_b3.*`): the storage-rule total; the count and md5 of every storage rule except the six named (two old, four new); the app-schema rule count and md5 of all app-schema rules; row-security fingerprints for the storage and app schemas; table-rights fingerprints for the storage and app schemas; the routine-rights fingerprint; the stored-object row count.
   3. `DROP POLICY IF EXISTS auth_upload_sop_media ON storage.objects;` and `DROP POLICY IF EXISTS auth_delete_sop_media ON storage.objects;`, then the four `CREATE POLICY` statements above (drops first, nothing between).
   4. Self-check DO block (`$b3_check$`; any failure raises and cancels the whole transaction):
      - (a) neither old rule remains, and **no rule other than the four new ones mentions the bucket** (so no leftover "any signed-in account" rule can survive under another name);
      - (b) all four new rules exist with the planned command, `PERMISSIVE`, `{authenticated}`, no condition on INSERT / no check on DELETE, and the bucket condition plus the admin check (the catalog prints the admin call with or without the schema name; both forms are accepted, as in Batch 1); the logged-in role still holds the table rights the two rules rely on;
      - (c) row-security settings unchanged for the storage schema, and row security on for the storage objects table;
      - (d) the fingerprint (count and md5) of **every other storage rule** is unchanged — this is the proof that no other storage rule changed;
      - (e) `is_admin()` still executable by the logged-in role and by neither the logged-out role nor everyone; rights on every other routine unchanged;
      - (f) the app-schema rule count and md5 are unchanged;
      - (g) table-rights fingerprints on the storage objects table unchanged;
      - (h) total storage-rule count equals the before-record plus 2 (two dropped, four created).
      - Bucket settings (public flag, limits, types) and the stored-object count are not part of the migration's self-check; the migration does not touch them, and the rolled-back rehearsal and the read-only check after apply confirmed both unchanged.
   5. `COMMIT;`
3. **SELECT and UPDATE rules: added for admins only** (owner question 3; the 2026-12-25 probe showed an admin could see none of the bucket's files, so listing and the lookups behind move, copy and remove returned nothing for every account). Non-admins and logged-out callers still get no read or change access; picture links stay public.
4. **What each Hub operation needs (live rules vs code):**

   | Operation (code) | Storage call | Rule it needs | Admin after this batch |
   |---|---|---|---|
   | Phone-camera slot issued by the Hub (`packerz-module.js`) | `createSignedUploadUrl` | INSERT (the service test-inserts the file name as the caller, then rolls it back) | allowed |
   | Hub upload (PACKERZ SOP picker, PC webcam mode, SOP attachment in `production-module.js`) | `upload` | INSERT | allowed |
   | Hub delete (picker, discard of staged phone photos) | `remove` | DELETE | allowed |
   | Media picker list, move/copy, folder create (`upsert: true`) | `list`, `move`, `copy`, `upload` with replace | SELECT / UPDATE (admin-only rules added) | works for admins (was broken for everyone) |
   | Showing a picture or PDF (`getPublicUrl`) | none | none (public bucket) | unchanged for everyone |
   | Phone page upload | `uploadToSignedUrl` | the one-file permission the Hub issued, not these rules | unchanged (owner's phone test) |

5. **Can the CLI role manage storage rules?** The platform might have refused rule changes on this table, so a tiny rolled-back trial ran first; it allowed the change (see the probe result under Owner Questions).
6. **Rollback:** `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql`. One transaction: drops the four `sop_media_admin_*` rules, recreates `auth_upload_sop_media` and `auth_delete_sop_media` exactly (name, `AS PERMISSIVE`, command, `TO authenticated`, `WITH CHECK ((bucket_id = 'sop-media'))` / `USING ((bucket_id = 'sop-media'))`, copied from the saved fixture). Header: owner only, how to run (`npx supabase db query --linked -f scratch/<copy>.sql`), trigger ("an admin Hub session cannot upload or delete SOP media after this batch"), "no known inexactness". After it, the storage-rule list must equal the saved fixture.

## Files Touched
Database and test files only; no overlap with any other task.

| File | Change | Commit |
|---|---|---|
| `supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql` | new migration | batch commit |
| `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql` | new rollback (Batch 3 only; the Batch 1 rollback file is not edited) | batch commit |
| `tests/sop-media-admin-migration.test.js` | new source-reading test | batch commit |
| `tools/SK8Lytz_App_Master_Reference.md` | `## Database Schemas`: new "SOP Media Bucket Access" section (website-owned bucket, the four rules, who can do what) | separate `chore(ledger)` commit |
| `scratch/` (gitignored, not committed) | rule snapshot fixture, probe and rehearsal scripts | none |

Untouched on purpose: `assets/js/*`, `index.html`, `tools/remote-capture.html`, `scripts/db-rights-audit.sql` (it covers the app schema; the migration's own self-check and the post-apply queries below cover the storage rules), edge functions, the baseline and earlier batch plans. Ledger line updates are done by the dispatcher.

## Database Changes
- **Tables / columns / views / routines / rights:** none. **Rules on the website-owned bucket (storage objects table, rules only):** 2 dropped, 4 created (net +2). All four new rules are website objects.
- **RLS:** stays on. No new table.
- **Rollback SQL:** `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql` (above).
- **Master Reference `## Database Schemas` update (required, separate `chore(ledger)` commit):** add "SOP Media Bucket Access (migration `20261225170000_restrict_sop_media_to_admin.sql`)": the bucket is website-owned and public-read; reading the file list, adding, changing and removing files are admin-only (`sop_media_admin_select`, `_insert`, `_update`, `_delete`); accounts created through SK8Lytz phone-app sign-up cannot add or remove files; the phone capture page uses a one-file permission issued by the Hub. Describe only what is fixed; no statement about any other bucket.

## Review Focus (riskiest first)
1. The platform refuses rule changes on the storage objects table for the CLI role (cannot be known by reading; the first rehearsal step answers it before anything else is built).
2. A Hub login that is not an admin can no longer add or remove SOP files (Owner question 1; counts read at rehearsal time).
3. The phone capture upload (one-file permission) stops working after apply (it should not depend on these rules; the owner's phone test is the proof; rollback is ready).
4. The self-check really cancels on any unplanned change, in particular any other storage rule, any bucket setting, or any app-schema rule, and the rollback restores the two old rules exactly.
5. Hub media picker behaviour for admins is identical before and after (the probe's before/after comparison), including the case where listing or removing is already limited today.

## Implementation Steps
All steps are for the batch implementer, in this order. Implementers never commit; the batch gets one commit after validation.

**0. Baseline (read-only).** `git branch --show-current` (must be `fix/security-must-fix`); `git fetch origin main`, merge if behind; `npm test` (record the passing count), `npx eslint .` (record warnings), `node scripts/xss-audit.js > scratch/xss-before-b3.txt`.

**1. Re-read the live rules (read-only).** Query the rules catalog for the storage schema and save the exact result to `scratch/must-fix-b3-policies.json` (`{ originals: [...two bucket rules...], otherStorageRules: [...], bucketIds: [...] }`; private fixture). Compare with the Security section. Verify: the file exists; `originals` holds 2 rules. If anything differs, stop and report.

**2. Ownership probe (live, rolled back, nothing persists).** `scratch/s3-probe.sql` = `BEGIN;` create a throwaway rule on the storage objects table, drop it, `ROLLBACK;`. Run `npx supabase db query --linked -f scratch/s3-probe.sql`. Pass = no error. If it fails with an ownership message: **stop and ask Owner question 4**; do not write the migration yet. Afterwards re-run the rules query and confirm the rule list equals the fixture.

**3. `tests/sop-media-admin-migration.test.js` (write first; it fails until steps 4 and 5 exist).** Copy the structure of `tests/business-tables-admin-migration.test.js` (tokenizer, `parseCreatePolicy`, `parseDropPolicy`, rule mirror; wording word list read from the existing wording source, not copied). Constants: expected rows (old name, new name, command) for the two rules, `ADMIN_EXPR = '(SELECT public.is_admin())'`, bucket literal `sop-media`, `SUFFIX = '_restrict_sop_media_to_admin.sql'`, `PREVIOUS_STAMP = '20261225160000'`, `SETTING_PREFIX = 'neogleamz_b3'`. Assertions:
   - exactly one migration with the suffix, stamp newer than `PREVIOUS_STAMP`, unique among all files; the rollback file exists;
   - migration and rollback: one `BEGIN` first and one `COMMIT` last; no `GRANT`, `ALTER`, `ROW LEVEL SECURITY`, `EXECUTE`, `CREATE FUNCTION/TRIGGER/TABLE/VIEW`, data statement, `NOTIFY`; the only table named in a drop or create is the storage objects table;
   - statement allow-list and counts: 2 DO blocks, 2 drops, 4 creates; before-record first; self-check last before `COMMIT`; both drops come before all four creates;
   - drops exactly the two old names; creates exactly the four new names; each `PERMISSIVE`, roles `['authenticated']`; the INSERT has no `USING` and a `WITH CHECK` equal to `(bucket_id = 'sop-media'::text) AND ADMIN_EXPR`; the DELETE has a `USING` equal to the same and no `WITH CHECK`; the four new commands are exactly SELECT, INSERT, UPDATE and DELETE; the UPDATE has equal USING and WITH CHECK; the SELECT has a USING equal to the same text and no WITH CHECK; no literal `true`; no other bucket literal anywhere (the only quoted bucket name in the file is `sop-media`);
   - self-check covers (a) to (h), reads catalogs only, compares with the recorded values (every setting key written by the before-record is read by the check), string literals limited to roles, rights, the bucket, rule names, setting keys and messages;
   - neutral wording: none of the forbidden words from the shared list; header comments name only the one bucket and no other object;
   - rollback: header says owner only, the command, one transaction, the migration file name, "Trigger:" and "no known inexactness"; it drops exactly the four new rules and recreates exactly the two old ones with their original shapes; no DO block, no `REVOKE`/`GRANT`;
   - rule mirror (no database): the before-image gives any signed-in account INSERT and DELETE on the bucket, logged-out nothing; after the migration an admin gets exactly `S`, `I`, `U` and `D`, a non-admin and a logged-out caller get nothing, the service role keeps everything; a rule on any other bucket (a generic stand-in rule in the mirror) is unchanged; migration then rollback returns the before-image exactly;
   - local only (runs when the scratch fixture exists): the rollback recreates the saved original definitions exactly; every saved original is dropped by the migration; no bucket id from the saved list other than `sop-media` appears in the migration, the rollback or this test file.
   Verify: `npx jest tests/sop-media-admin-migration.test.js --coverage=false` (red first, green after steps 4 and 5).

**4. `supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql`.** Write it exactly as Approach item 2. Header comment: purpose in category words (one file-storage bucket's add/remove rules limited to admin accounts), plan path `docs/plans/fix-security-must-fix-pass3.md`, rollback path, date, apply command. Verify: the new test passes; `npx eslint .` and `npm test` stay clean.

**5. `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql`.** Written from the step 1 fixture, not from memory. Verify: the new test passes including the local-only fixture check.

**6. Rolled-back rehearsal with behaviour probe (live project, nothing persists).** `scratch/s3-rehearsal.sql` = `BEGIN;` + a **probe block** + the migration body (without its own `BEGIN`/`COMMIT`) + the same probe block again + a result `SELECT` + `ROLLBACK;`. The probe block (not part of the migration) looks up, inside the block and never printed, one admin account and one non-admin account, then for each of three identities (admin, non-admin, logged-out) and with a unique test row name (created and removed inside the transaction): tries an INSERT of one test row, whether that row is visible to a read, whether an UPDATE of it changes a row, and whether a DELETE of that exact row removes it (the delete uses the storage service's own transaction-local "allow delete" setting, only for that exact name). It stores the yes/no results in transaction-local settings. After the second probe it raises if: the admin results differ between before and after (parity), or any non-admin or logged-out result is "yes" after. A last check confirms the bucket's object row count equals the owner-role count taken at the start. The final `SELECT` prints only the two result strings (no names, no ids). Run `npx supabase db query --linked -f scratch/s3-rehearsal.sql`. Pass = no error. Then re-run the rules query: it must still equal the fixture (nothing persisted). Record the before/after result strings and the non-admin account count for the report. If the admin "before" result shows that read, change or delete is already refused for admins today, say so in the report (Out-of-scope finding 1; Owner question 3). Never apply a migration that did not pass its rehearsal.

**7. Apply.** `npx supabase db query --linked -f supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql` (covered by the owner's "proceed"). Run the post-apply read-only queries (Test Plan) and `npx supabase db query --linked -f scripts/db-rights-audit.sql` (must still pass: section 1 count `0`, sections 2 and 3 empty).

**8. Validation swarm** (run by the dispatcher): `npm test`, `npx eslint .`, `node scripts/xss-audit.js` (compare with step 0), the browser checks below.

**9. Master Reference update** in its own `chore(ledger)` commit (never mixed with code; the pre-commit hook enforces this).

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **One SQL step:** `supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql`, applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`. In plain words: replace the "any signed-in account may add or remove SOP media files" rules on the Hub's SOP media bucket with "admin accounts only" rules; adds admin-only read and change rules as well; nothing else changes, and picture links keep working for everyone.
- **Two rolled-back trial runs first (nothing persists):** (1) a tiny probe that only checks the platform lets us manage this bucket's rules; (2) the full migration run once with its final commit replaced by a cancel, plus a behaviour check that an admin identity can still add and remove a test file and that a non-admin and a logged-out caller cannot. The real run happens only if both pass.
- **Safe for the old code:** yes, if every Hub login is an admin account (Owner question 1). Admin sessions behave exactly as before.
- **Rollback available:** `docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql` (owner only, copy to `scratch/` and run).
- **No** edge-function deploys, **no** production data writes by Claude (the trial runs create and remove their test row inside a transaction that is cancelled), **no** column or table changes, no `NOTIFY pgrst, 'reload schema'`.
- **Test-time write (owner-run only):** the owner's photo-upload test adds test photos to the bucket; the Hub's discard removes them.
- Read-only database queries only for verification (never `supabase db push`, never the SQL Editor).

## UI Topology
None. No button, modal or element is added, removed or moved; the Mermaid Architectural Blueprint is not edited.

## Test Plan
**Automated**
- `npx jest tests/sop-media-admin-migration.test.js --coverage=false` (new; red first, then green).
- `npm test` and `npx eslint .` clean (counts compared with the Step 0 baseline).
- `node scripts/xss-audit.js` (no change expected; no file with HTML code is touched).

**Rehearsal (live, rolled back):** Implementation Steps 2 and 6. Includes: an admin identity can add one test file (the same permission check the storage service uses when the Hub asks for a one-file upload permission); a non-admin and a logged-out caller are refused; the admin's before and after results are identical; the rules query afterwards equals the fixture.

**Post-apply read-only queries** (Supabase MCP or `npx supabase db query --linked`; SELECT only)
1. Old rules gone: the two old names on the storage objects table → expect 0 rows; and no rule that mentions the bucket lacks the admin check → expect 0.
2. New rules present: exactly 4 rules mention the bucket: `sop_media_admin_select`, `_insert`, `_update` and `_delete` (each with bucket and admin; INSERT has a check and no condition, DELETE has a condition and no check, UPDATE has both); all `PERMISSIVE`, `{authenticated}`.
3. Nothing else moved: the fingerprint of every other storage rule equals the fixture's; total storage-rule count equals the fixture's; app-schema rule count and fingerprint equal the before-record; bucket settings fingerprint equals the fixture's; `scripts/db-rights-audit.sql` section 1 is `0`, sections 2 and 3 empty.
4. Row security on for the storage objects table; `is_admin()` execute rights unchanged.

**Claude, browser, read-only ([READ-ONLY]; Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials):**
1. [READ-ONLY] Before apply: open FULFILLZ → PACKERZ → 📝 PACKERZ SOP EDITOR → the media picker and note whether the file grid lists files (this settles whether listing works today; compare with the probe). After apply: same view, same result.
2. [READ-ONLY] In the page console, as the signed-in admin, ask the storage service for a one-file upload permission for a throwaway path in the bucket (`createSignedUploadUrl` only signs; it uploads nothing): after apply it still returns a token. With a fresh logged-out client built from the page's own public settings, the same call returns a permission error.
3. [READ-ONLY] Open a SOP image in PACKERZ or the picker: the picture still loads from its public link.
4. Console shows no new CSP or script error.

**Owner steps ([WRITES DB]: test photos are added to the bucket)**
1. [WRITES DB] FULFILLZ → PACKERZ → 📝 PACKERZ SOP EDITOR → 📸 Photo → PC webcam mode: take one photo and save it; it appears as a thumbnail. Then use the delete control on it: it is removed.
2. [WRITES DB] Same screen → REMOTE MOBILE: scan the QR with the phone's normal camera or browser (not the SK8Lytz phone app), take two photos: both appear on the PC; delete one on the phone and one on the PC; **CLOSE Discard & Back** removes the rest. Claude then checks with a read-only query that no test photo remains in the bucket.
3. [WRITES DB] MAKERZ → BATCHEZ or LAYERZ → a SOP → attach a small image: it uploads and shows.
4. Optional, [READ-ONLY]: if the owner has the non-admin account, sign in with it and try step 1: the upload is refused with an error line (expected, by design).
5. Optional, [READ-ONLY]: open the SK8Lytz phone app signed in once and use its main screens: nothing should report a refused file upload or removal. This is a check of the shared project only; no phone-app object is changed.

**Regression checks:** SOP viewing in MAKERZ and FULFILLZ (images, PDFs and videos load from public links); the cycle-count phone pairing (no storage involved) still works; PACKERZ SOP picker open/close still behaves as before.

## Owner Questions (defaults in bold)
**Owner answer 2026-12-25: all defaults accepted, proceed.** Question 3 default as presented to the owner: add admin-only read and change rules if the probe shows they are missing.

**Probe result 2026-12-25 (rolled back, nothing persisted):** the platform allowed the rule change in a rolled-back trial (question 4 not needed). An admin identity saw 0 of the bucket's 28 files, so listing (and the lookups behind move and remove) do not work for anyone today. **Design update (supersedes the two-rule design below):** the migration drops the two old rules and creates FOUR admin-only rules on this bucket: `sop_media_admin_select` (SELECT, USING bucket and admin), `sop_media_admin_insert` (INSERT, WITH CHECK bucket and admin), `sop_media_admin_update` (UPDATE, USING and WITH CHECK bucket and admin) and `sop_media_admin_delete` (DELETE, USING bucket and admin), all PERMISSIVE TO authenticated with `(SELECT public.is_admin())`. Net rule change: +2 (two dropped, four created). Every other storage rule is unchanged (fingerprint self-check).

1. **Non-admin Hub logins.** After this batch an account that is not an admin cannot add or remove files in this bucket. Claude reads the account counts only at rehearsal time and tells you in chat how many non-admin accounts exist. Is every account that signs in to the Hub an admin? **Default: yes (your answer on 2026-12-24 for Batch 1); the batch proceeds. If no: promote that account to admin first, or the batch waits.** This also affects accounts created through SK8Lytz phone-app sign-up (they lose add/remove access to this bucket: intended).
2. **Public reads of the bucket.** Should picture and PDF links stay readable by anyone with the link? **Default: yes, unchanged** (the Hub's SOP checklists, prints and the pairing flow use those links; making the bucket private would break them and is a separate, larger change).
3. **Read and change rules for admins.** The bucket has had no read or change rule. If the rehearsal probe shows that listing, moving or removing files is already refused for admins today, do you want this batch to add admin-only read (and change) rules so those Hub functions work? **Answered 2026-12-25: yes, add admin-only read and change rules** (the probe confirmed listing was broken for everyone). (If the probe shows everything already works for admins, this question is moot.)
4. **Only if the trial run says the platform refuses rule changes on this bucket (cannot be known by reading):** the options are (a) stop and leave the rules as they are for now; (b) you add the admin-only rules through the Supabase dashboard's Storage policies page (an owner action; Claude gives exact text) and Claude verifies with read-only queries. **Default: (a) stop, then ask.** If it works as expected, this question is not asked.

## Out-of-scope findings
This section is also the plan's follow-ups list. Each item is website scope; below-threshold items are only counted.
- The SOP media picker's file listing, move/copy and folder creation lacked a read or change rule → ✅ Fixed (this batch's code commit; admin-only read and change rules)
- Public reads of the bucket stay open by design (Owner question 2) → 🚫 No task: by design
- 2 minor documentation and cleanup items below threshold. → 🚫 No task: below threshold

## Follow-ups
Single leftovers list is the section above. Dispositions are recorded after the owner's "proceed" and the batch (format: `<item> → ✅ Fixed (<sha>) | 📌 Tracked in <slug> | 📥 Logged to <slug | Inbox> | 🚫 No task: <reason>`). Nothing is logged by this plan; subagents never create tasks.

### Dispositions after Batch 3 (owner "proceed", all defaults, 2026-12-25)
- The plan text kept a lost placeholder and the old two-rule wording → ✅ Fixed (this batch's code commit)
- A Hub navigation gap related to this bucket's library → 📥 Logged to fix/hub-bug-fixes
- Master Reference has no section for this bucket's rules → ✅ Fixed (this batch's ledger commit)
- Items outside the website scope, reported in chat → 🚫 No task: below threshold
- Eight minor Hub tidy-up items → 🚫 No task: below threshold

## Batch 3 evidence
- Rolled-back ownership probe: the platform allowed the rule change; an admin identity saw 0 of the bucket's 28 files before the change.
- Rolled-back rehearsal passed: admin read, add, change and remove worked; non-admin and logged-out callers were refused; nothing persisted.
- Applied 2026-12-25 with npx supabase db query --linked -f. Read-only check afterwards: exactly the four admin-only rules name this bucket, the old two are gone, net +2 storage rules, app-schema rules unchanged, row security on, bucket still public, 28 files untouched.
- Browser (owner logged in, read-only): the SOP Media Library now lists the existing folders and files (before: empty for everyone).
