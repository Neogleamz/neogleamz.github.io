# Plan: Backend Security Hardening, Batch 1 of 5 (server side: telemetry views, edge functions, anonymous table policies)

**Task:** `chore/backend-security-hardening`  **Type:** security, backend
**Baseline (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` (recovery stub; items 1, 2, 3, 4 and 6 are in scope; item 5, the scanner bridge channel, moved to `fix/remote-tools-followups` and is excluded).
**Written:** 2026-12-24 by the implementation planner (revised the same day after the security scout's scope update). Wording is neutral on purpose (public repository): weakness category and fix only.
**Live database checks:** only read-only queries were run (`pg_policies`, `information_schema.columns`, `pg_constraint`, `pg_class` flags and options, `pg_get_viewdef`, `has_table_privilege`, and aggregate counts / maximum sizes with no row content). No INSERT/UPDATE/DELETE/DDL. No `.env` file was read.

## Batch split (plain English)
| Batch | What it does | Why separate |
|---|---|---|
| **1 of 5 (this plan)** | Server side only: close two telemetry summary views that bypass the admin-only row rules; CORS allowlist on both edge functions; regression tests for the webhook signature check and the admin-only replay gate; an audit record per replay; per-table decisions for the anonymous policies. | No browser/UI changes, so no screen can break; one agent group for functions, one for SQL. |
| 2 of 5 (Roadmap) | Review database function permissions (details kept outside the public repository). | Separate SQL review; may need client-path checks. |
| 3 of 5 (Roadmap) | CSP, first step: additive-only directives (`object-src 'none'; base-uri 'self'; form-action 'self'`) plus the browser test that finds which CDN library (if any) still needs `'unsafe-eval'`; remove it only if none does. | Needs a browser test of every Hub tab. |
| 4 of 5 (Roadmap) | Move the 6 inline `<script>` blocks in `index.html` into external files. | Very large mechanical edit of the biggest file; must run alone. |
| 5 of 5 (Roadmap) | Remove `'unsafe-inline'` from `script-src` (hash anything left). | Only possible after Batch 4. |
The count "5" may change after the Batch 3 audit; each later batch gets its own `-pass<N>` plan.

## Goal / Architecture
Shrink what an unauthenticated or weakly authenticated caller can reach, one decision per item, without breaking the Shopify webhook, the ORDERZ Force Sync button, the Webhooks Manager replay button, or the app/daemon telemetry writers.

Current shape (verified by reading the code and the live database, not assumed):
- `shopify-webhook` (`supabase/functions/shopify-webhook/index.ts`): deployed without platform JWT check (`supabase/config.toml:398-400` `verify_jwt = false`) because Shopify sends a signature, not a login token. Two paths: (a) native ingest, signature verified at lines 264-268 via `crypto.subtle.verify` (the platform's constant-time check) **before** the log insert; (b) replay (line 222), chosen by a body field, which requires a bearer token (226), a user confirmed server-side by `auth.getUser` (232), and `user_profiles.role = 'admin'` (244) before any database read, then replaces the payload with the stored log row (260-262). Path (b) fails closed: a request that claims replay without admin rights gets 401/403 and never reaches ingest. The gate is sound; no restructuring is planned.
- `shopify-force-sync`: admin JWT + admin role check (lines 47-74), then fetches the order from Shopify, **re-signs** it with the webhook secret and proxies it to `shopify-webhook`, so the webhook keeps one signature-verified ingest path. It is already deployed with platform JWT verification on (`config.toml:409-411` `verify_jwt = true`, confirmed live by the security scout). **Stub item 3's "can platform verification be re-enabled" question is therefore answered: it is already on; record it and pin it with a test. No deploy-flag change is needed.**
- Browser callers (verified): `assets/js/sales-module.js:2027` and `:2118` (force-sync) and `:3067` (replay) send `Authorization: Bearer <session token>` from `https://neogleamz.github.io` (or the owner's local Live Server `http://127.0.0.1:5500` / `http://localhost:5500`). Server-side callers (`scripts/trigger-sync-srv.js`, `scripts/test-catalog-sync.js`, Shopify, and force-sync's proxy call) send no `Origin` header, so CORS does not apply to them. `tools/remote-*.html` call neither function.
- Both functions currently answer every origin (`Access-Control-Allow-Origin: *`: webhook line 18, force-sync line 7). Not an auth bypass (admin token still required) but wider than needed. Force-sync also has no method guard.
- **Two telemetry summary views run with their owner's rights and are readable and fully granted to anonymous visitors** (see Database Changes, decision V). They expose aggregate crash/error information that the underlying tables restrict to admins.
- Live anonymous policies (read-only snapshot 2026-12-24) are in Database Changes. **No code in this repository reads or writes the five anonymous-policy tables or the two views** (the remote tools call `auth.setSession`, i.e. authenticated; `assets/js/system-tools-module.js:1496` only lists table names; a repository search for the view names finds nothing outside plans/docs). The writers/readers are external: the background daemon and the SK8Lytz mobile app. So every default below keeps those clients working and **nothing is restricted to "logged-in only"** except the two views and the admin policy on `feature_flags`, where the only legitimate caller is an admin session.

## Type
`[Type: security]` kit: threat-model each item, read-only probes as `anon`/`authenticated`, `node scripts/xss-audit.js` (no JS/HTML sink changes expected), neutral ledger wording. `[Type: backend]` kit: live schema read first, additive reversible SQL, edge-function deploy discipline, Master Reference sync.

## Global Constraints
- Vanilla JS only; no `var` in new JS; no new npm package or CDN library (dependency gate). The edge functions are existing Deno TypeScript; no new imports are added.
- Web Bluetooth only: not touched. Flexbox/48px tap zones/Close buttons/4-state UX/`executeWithButtonAction`/zero-refresh: **not applicable**, because Batch 1 changes no button, modal or screen. The existing Force Sync and Replay buttons keep working with their code unedited (`sales-module.js` is not touched; if an implementer finds a reason to edit it, stop and replan).
- XSS: no new HTML sinks. Edge responses stay JSON. If any client string is ever touched, only the allowed patterns in CLAUDE.md § DOM security apply (direct `window.safeHTML(x)` or `textContent`; never the ternary). Run `node scripts/xss-audit.js` at the end; expected result unchanged.
- RLS: RLS is the only security boundary (public anon key). Every new/changed policy and grant is tested as `anon` and `authenticated` (and admin where relevant). All tables involved already have RLS enabled (verified). Duplicate permissive policies are OR'd together, so a tightening is real only when **every** looser duplicate for that table and command is dropped in the same transaction.
- Additive and reversible: one transaction; rollback file written before apply; no `supabase db push`, no `migration repair`, no SQL Editor paste.
- No secrets in the repo; no change to Shopify webhook settings or edge-function secrets.
- Ledger/Master Reference edits go in a separate `chore(ledger)` commit, never mixed with code.

## Review Focus (riskiest first)
1. **The two telemetry views (decision V)**: confirm, before applying, who reads them (not this repo; very likely an admin telemetry screen in the mobile app). After the fix an **admin session must still see the aggregates** and non-admin or anonymous callers must see nothing. If the reader is an anonymous or non-admin client, the owner must be told before apply.
2. **Old-client breakage from the size/range caps and the policy consolidation** on the logging tables. The writers are outside this repo. Mitigation: caps are 100x+ above the largest value seen live (table below); a rolled-back anonymous insert probe; an owner check that daemon heartbeat and app telemetry still land.
3. **Duplicate-policy consolidation** (`telemetry_errors`, `telemetry_snapshots`, `crash_telemetry`): leaving a looser duplicate makes the tightening fake; dropping the only policy that covers logged-in non-admin users would stop their error logs. Verify the final `pg_policies` per table equals the expected set.
4. **CORS change locking out the real Force Sync / Replay buttons** (wrong origin string, missing `Vary: Origin`, error responses or preflight missing the header). Test the real buttons from both `https://neogleamz.github.io` and `http://127.0.0.1:5500` after deploy.
5. **Tests must really bite**: the signature test must fail if the check becomes a plain string compare or moves after the log insert; a word-grep alone would not. The plan uses a behavioural test (real HMAC computed in Node) plus ordering assertions. Also: the replay audit insert is **fail-closed** (if the audit row cannot be written the replay is refused with 500): confirm this default is acceptable.

## Files Touched (exact)
Group A (edge functions and their tests; one implementer, because the CORS block must be identical in both files):
- `supabase/functions/shopify-webhook/index.ts` (edit)
- `supabase/functions/shopify-force-sync/index.ts` (edit)
- `tests/edge-function-security.test.js` (new)

Group B (database; one implementer; disjoint from Group A):
- `supabase/migrations/<timestamp>_harden_remaining_anon_policies.sql` (new; timestamp chosen at build time, later than `20261223071428`)
- `docs/plans/chore-backend-security-hardening_ROLLBACK.sql` (new; content planned inline below)
- `tests/anon-policy-migration.test.js` (new)

After validation, separate `chore(ledger)` commit (not a parallel code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (`## Database Schemas`: policy/grant/limit rows for the 7 tables and 2 views; Edge Functions section A/B and the authentication note near line 889: CORS allowlist, JWT flag decisions, replay review and audit row)

Not touched in Batch 1 (listed so nobody edits them by mistake): `supabase/config.toml` (already correct; the test only reads it), `assets/js/sales-module.js`, `index.html`, `tools/remote-scanner.html`, `assets/js/inventory-module.js`, the stub plan.
Scratch only (gitignored): `scratch/policies-before.json`, `scratch/anon-policy-verify.sql`.

## Approach (ordered steps per file)

### Item 1: replay path (review result, audit row, regression test)
Review findings: the gate is correct and fails closed (see Architecture). The replayed payload comes from `shopify_webhook_logs`, which is written only by the service role after a verified signature; the live policies show **no** insert/update policy for any app role on that table (only an authenticated SELECT), so a user cannot plant a row for an admin to replay. Remaining gaps: no record of who replayed what; `shopify_event_id` is not type/length checked; no automated test pins the order "auth before read".
Decision (default): keep replay in `shopify-webhook` (moving it needs a second function plus re-signing and a status reset to get past the duplicate-event shortcut; Roadmap/leftovers). In `shopify-webhook/index.ts`, replay branch, after the admin check passes and before the log read:
1. Require `shopify_event_id` to be a string of at most 200 characters, else 400 with a generic message.
2. Insert one row into `admin_audit_logs` using the service-role client (which bypasses RLS): `admin_id` = the admin's user id, `target_user_id` = the same id (the column is NOT NULL with a foreign key to `auth.users` and replay has no target user), `action` = `webhook_replay`, `reason` = the event id. Live columns checked: `id`, `admin_id`, `target_user_id`, `action`, `reason` (nullable), `created_at`; the only constraints are the two foreign keys and the primary key (no CHECK on `action`). Fail-closed: if the insert errors, return 500 and do not replay. Also write one `[WebhookReplay]` console line (admin id and event id only; no payload or customer data).
3. Not done in Batch 1: moving the body parse after the signature check for the native path (it needs a design for telling replay from native without parsing the body); no rate limiter (admin-only, low volume). Both are listed as leftovers.

### Item 2: signature comparison (record "no change needed" and guard it)
- `shopify-webhook/index.ts`: **comment-only change**: wrap `base64ToUint8Array` and `verifyShopifyWebhook` (lines 23-49) in `// --- SIGNATURE VERIFY (BEGIN) ---` / `(END)` sentinels, self-contained (no imports, no outer variables) so the test can evaluate the real code, exactly like `LABEL TAG PARSER` in `tests/webhook-label-tags.test.js`. Result recorded: `crypto.subtle.verify('HMAC', ...)` is the platform's built-in HMAC verification, not a hand-written string comparison; no code change needed. Re-confirm against the Deno/Web Crypto documentation while building and cite the page in the commit message.
- Annotations inside the block must stay strippable by the test's helper (`: string`, `: ArrayBuffer`, `: Uint8Array | null`).
- Stale notes elsewhere claim the comparison is a plain string compare (`docs/architecture/command-center-expansion-vision.md:89`, `docs/architecture/sales-ledger-order-duplication-race.md:84`); they are historical and are **not edited** here (leftovers).

### Item 3: CORS allowlist, method guard, JWT flags
- Both functions: delete the module-level `corsHeaders` object (webhook lines 17-21; force-sync lines 6-9) and add an identical sentinel block `// --- CORS ALLOWLIST (BEGIN) ---` ... `(END)` containing the allowlist constant (`https://neogleamz.github.io`, `http://127.0.0.1:5500`, `http://localhost:5500`) and one function that takes the request `Origin` header value and returns the header set.
- Contract (the test asserts it): allowed origin -> `Access-Control-Allow-Origin` equals that exact origin; any other or missing origin -> **no** allow-origin header at all, **never a wildcard fallback**; always `Vary: Origin`; always `Access-Control-Allow-Headers: authorization, x-client-info, apikey, content-type`; always `Access-Control-Allow-Methods: POST, OPTIONS` (force-sync had no methods header).
- In each handler the first statement builds the per-request headers into a local constant named `corsHeaders`, so every existing reference (about 15 in the webhook, all error and success responses included) keeps working with a minimal diff: the matching origin is echoed on **every** response including errors and `OPTIONS`. `OPTIONS` from a disallowed origin returns 403 with no allow-origin header; `OPTIONS` from an allowed origin returns 204.
- `shopify-force-sync/index.ts`: add a 405 response (with the CORS headers) for any method other than POST or OPTIONS, placed before the body is read. (The webhook already has one at line 203.)
- Server-to-server callers send no `Origin` and are unaffected.
- JWT flag decision (document in the Master Reference): `shopify-webhook` stays at `verify_jwt = false` permanently (Shopify authenticates with a signature; the replay branch checks the admin token itself); its deploy command keeps `--no-verify-jwt`. `shopify-force-sync` is **already** deployed with platform verification on (live and in `config.toml:411`); its deploy command has no `--no-verify-jwt` flag; the function still re-checks the admin role (defense in depth). Before deploying, re-read the live `verify_jwt` flags (read-only edge-function listing, if available); after deploying, confirm webhook off and force-sync on.
- `scripts/qa-logger.js:16` (local QA logger, wildcard) is a different server; leftovers, not touched.

### Item 4 and the views: SQL file (one transaction)
Content is in Database Changes. Order inside the file: before-image comment block; view fix; policy changes per table; `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...) NOT VALID`; `VALIDATE CONSTRAINT`; `COMMIT`. A `VALIDATE` failure (an existing row over a limit) aborts the whole transaction and nothing is applied. No columns are added, so no schema-cache reload is needed; the Master Reference sync is mandatory.

### Tests (details in Test Plan)
`tests/edge-function-security.test.js` and `tests/anon-policy-migration.test.js`, written together with the code; "test first" is not mandatory (none of these are `assets/js/*-engine.js` files), but write each test before its implementation where practical and watch it fail first.

### Item 6: CSP (Batch 1 = audit notes only, no code)
Findings from reading (to be confirmed in Batch 3): `index.html:10` is a meta-tag CSP with `script-src 'self' 'unsafe-inline' 'unsafe-eval'` plus four CDN hosts; `index.html` has 6 inline `<script>` blocks (lines 24, 4751, 6752, 7352, 8116, 8322) and **zero** inline event-handler attributes; a count search found no `eval(` or `new Function(` in `index.html` or `assets/js/*.js`, so `'unsafe-eval'` may only be needed by a CDN library, which only a browser test can show; the meta form cannot do `frame-ancestors` or reporting and a static host cannot issue nonces, so the end state is external files plus hashes. The first CSP change is additive only (`object-src 'none'; base-uri 'self'; form-action 'self'`). Roadmap phases are in the leftovers section.

## Test Plan
Automated (CI via `npm test`; source-reading style from `tests/webhook-label-tags.test.js`):
- `tests/edge-function-security.test.js` reads both `index.ts` files and `supabase/config.toml` as text.
  - **Signature primitive guard (webhook):** extracts the `SIGNATURE VERIFY` block and evaluates it with Node's built-in Web Crypto. Behaviour: a correct signature over a body returns true; one flipped byte in body or signature returns false; a non-base64, empty or missing header returns false; an empty secret returns false. Static guards: the block contains `crypto.subtle.verify('HMAC'` and imports the key with usage `['verify']`; no `crypto.subtle.sign`; no `===`/`==`/`!==`/`!=` comparison involving the header or a digest; no hand-rolled comparison loop.
  - **Ordering guards:** the native-ingest branch calls the verify function before the first `shopify_webhook_logs').insert`; the replay branch has the bearer-token check, `auth.getUser` and `role !== 'admin'` **before** the first `shopify_webhook_logs').select`; the replay branch writes the `admin_audit_logs` row (action `webhook_replay`) before the log read and returns 500 if it fails; it assigns `payload = structuredClone(logEntry.payload)` (replaced, never merged); `action === 'replay'` appears exactly once; the event-id length check exists.
  - **CORS guards:** both files contain the `CORS ALLOWLIST` block and the two blocks are byte-identical; neither file contains an allow-origin value of `*`; evaluating the block: the three allowed origins are echoed exactly with `Vary: Origin`; `https://evil.example`, `null`, `https://neogleamz.github.io.evil.example`, a prefix/suffix variant and a missing origin get no allow-origin header; every case carries `Vary: Origin`; methods include `OPTIONS`; no response in either file is built without the per-request `corsHeaders` (no leftover module-level object).
  - **Deploy-flag guard:** `config.toml` has `verify_jwt = false` under `[functions.shopify-webhook]` and `verify_jwt = true` under `[functions.shopify-force-sync]`.
  - **Force-sync guards:** a 405 branch for non-POST/OPTIONS exists; the admin gate (`getUser`, `role !== 'admin'`) occurs before the first Shopify `fetch`; the proxy still sends `x-shopify-hmac-sha256`.
- `tests/anon-policy-migration.test.js`: finds the migration by name suffix and the rollback file; asserts one `BEGIN`/`COMMIT`; no `DROP TABLE`, `TRUNCATE` statement, `DELETE FROM`; every `CREATE POLICY` is preceded by `DROP POLICY IF EXISTS` of the same name; every `ADD CONSTRAINT` is followed by a `VALIDATE CONSTRAINT`; no new policy uses `TO public`; both views get `security_invoker = true` and a revoke from `anon`; every dropped policy, added constraint and changed grant/view option in the migration has its inverse in the rollback file.
- Run: `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit output unchanged.

Live read-only checks by Claude (before apply, then after):
- Before-image of `pg_policies`, view options and per-privilege grants for the affected objects saved to `scratch/policies-before.json`; list rows that would violate a planned limit (expected 0; measured maxima in the table below).
- Read as `anon`, as an ordinary `authenticated` user and (via the owner, below) as admin, with the role switched for one read-only transaction only: both views return nothing / permission denied for `anon`, nothing for an ordinary user, aggregates for an admin; `daemon_status` unchanged; `feature_flags` per owner answer. Final `pg_policies` per table equals the expected set in Database Changes.
- Rolled-back write probe (needs the CLI because the MCP is read-only; listed under Production Changes): in one transaction, as `anon`, insert a normal-size row and an over-limit row into each logging table; normal succeeds, over-limit is rejected; then `ROLLBACK`. Nothing is stored.

Manual (owner; the final tagged guide is generated at task end):
- **ORDERZ Force Sync** [WRITES DB]: Hub tab ORDERZ (sales ledger) -> the Force Sync control in the order tools -> one recent order number -> busy label then success; the ledger refreshes without reload. Once from `https://neogleamz.github.io`, once from `http://127.0.0.1:5500`.
- **Webhooks Manager Replay** [WRITES DB]: open the Webhooks Manager, pick a processed event, press the manual run button (`btnManuallyRunWebhook`) -> "Replay Success!" and the list refreshes. Claude then reads one new `admin_audit_logs` row (`webhook_replay`) with a read-only query.
- **Shopify live delivery** [READ-ONLY]: after deploy, the next real order (or a Shopify test notification) appears in `shopify_webhook_logs` as processed (Claude reads status only).
- **Admin telemetry screen** [READ-ONLY]: if the mobile app has an admin crash/error summary screen, open it as an admin and confirm it still lists aggregates.
- **Daemon / mobile app** [READ-ONLY]: `daemon_status.last_heartbeat` still advances (if the daemon runs); a new `telemetry_snapshots` row appears after logged-out app use.

## Production Changes (owner approval)
Your "proceed" approves all of the following, once:
- **SQL, applied during /bucketlist after validation** with `npx supabase db query --linked -f supabase/migrations/<timestamp>_harden_remaining_anon_policies.sql` (never `db push`, never pasted into the SQL Editor), project `qefmeivpjyaukbwadgaz`: (1) makes the two telemetry summary views respect the caller's own permissions and removes anonymous access to them; (2) replaces the open "anyone may insert" policies on the logging tables with one policy per table and drops three redundant looser duplicates; (3) adds size/range limits on those logging tables; (4) limits the `feature_flags` admin policy to logged-in users. All current legitimate traffic keeps working; reversible with `docs/plans/chore-backend-security-hardening_ROLLBACK.sql`. No columns are added, so no schema-cache reload. Verified afterwards with read-only queries.
- **Read-only before/after snapshots** (queries only).
- **One rolled-back test transaction** via the CLI (`npx supabase db query --linked -f scratch/anon-policy-verify.sql`): tries test inserts as the anonymous role and ends with `ROLLBACK`, so no row is stored. Listed because it is a write attempt on production that is always undone.
- **Edge-function deploys, automatic at the end of /ship-it from `main` after the pre-flight checks** (diff against the deployed version, every written column exists, schema cache current): `shopify-webhook` (CORS allowlist, replay input check and audit row, signature-block markers) with `--no-verify-jwt` as before; `shopify-force-sync` (CORS allowlist, 405 guard) with platform JWT verification left on. Then the live version and `verify_jwt` flags are checked.
- **Production data writes:** one new `admin_audit_logs` row per admin replay (written by the deployed webhook function when you press Replay; no row is written by the migration or the deploy). No data is inserted, updated or deleted by the migration.
- **Not changed:** Shopify webhook settings, any secret, `config.toml`.

## Database Changes
Live snapshot used for the decisions (read-only, 2026-12-24; counts and sizes only):

| Table / view | Live policies or grants of interest | Live activity | Largest values seen |
|---|---|---|---|
| `view_crash_aggregates`, `view_telemetry_errors_aggregates` | plain views (no `security_invoker` option, so they run with the owner's rights and skip the table row rules); **anon and authenticated hold every privilege** | n/a | n/a |
| `daemon_status` | anon INSERT/UPDATE only for the fixed id `00000000-0000-0000-0000-000000000000`; SELECT to `public` `true` | 1 row, last heartbeat 2026-04-19 | n/a |
| `feature_flags` | SELECT to `public` `true`; admin ALL policy granted to `public` | 0 rows | n/a |
| `discovered_devices_telemetry` | INSERT to `public` `true`; SELECT admin/moderator | 633 rows, newest 2026-07-11 | MAC 17 chars; product type 7; manufacturer data 40; rssi -98..127 |
| `remote_debug_logs` | INSERT to `public` `true`; no SELECT policy | 4 rows, newest 2026-04-09 | message 40; session 19; event type 19; device info 93 bytes |
| `telemetry_errors` | INSERT anon `true` **and** INSERT public `true` (duplicates); admin ALL | 21 rows, newest 2026-07-01 | message 96; session 23; event type 20; raw context 285 bytes |
| `crash_telemetry` (found live; not in stub) | anon INSERT `true`, anon INSERT `user_id IS NULL`, authenticated INSERT own-or-null, admin ALL | 21 rows, newest 2026-07-01 | signature 96; breadcrumbs 14,225 bytes; environment 312 bytes |
| `telemetry_snapshots` (found live; not in stub) | three overlapping INSERT policies (anon; authenticated; anon+authenticated), all `true` | 10,098 rows, **86 in the last 30 days** (actively written) | metadata 1,302 bytes; session 23; device 10; event type 26 |
No table has existing size limits (`crash_telemetry` already has two value-list checks, on severity and status, which stay untouched; corrected by the Group B builder). Anon/authenticated privilege lists on the views come from `has_table_privilege` (the `information_schema` grants view is hidden from the read-only role).

**Decisions (each with the client path to confirm first, the default, and rollback).** The clients are outside this repository, so "confirm first" means the owner answers Owner Question 4 and Claude compares live activity before and after; the defaults never remove anonymous insert from a table whose writer is unconfirmed.

V. **Two telemetry summary views (highest priority, added by the scout).** Weakness: a view without the `security_invoker` option runs with its owner's rights, so anonymous visitors can read aggregates built from admin-only tables. Client path to confirm first: nobody in this repository reads these views (repository search); the likely reader is an admin telemetry screen in the mobile app, which uses an admin session. Default: set `security_invoker = true` on both views (the underlying table policies then apply to the caller: admins see aggregates, everyone else sees nothing), `REVOKE ALL` from `anon`, and revoke every privilege except SELECT from `authenticated` (the views are read-only summaries). After apply, confirm an admin session can still read them. Rollback: reset the view option and grant all privileges back to `anon` and `authenticated`.
1. `daemon_status`. **By design; left as is** (anon read is how the fixed-id daemon row works; its writes are already limited to one id). Owner question 4 can override.
2. `feature_flags`. Default: change the admin ALL policy from role `public` to `TO authenticated` (same admin check; an anonymous caller never passes it anyway). The anonymous read-all policy is **left unchanged** pending Owner Question 5 (the table is empty; options if the owner wants it narrower: global flags only, or logged-in only). Rollback: recreate the admin policy `TO public`.
3. `discovered_devices_telemetry`, `remote_debug_logs`. Default: keep anonymous insert (one policy each, `TO anon, authenticated`, replacing the `public` one) and add size/range caps. Rollback: recreate the original `public` insert policies, drop the constraints.
4. `telemetry_errors`. Default: drop the duplicate `public` insert policy **and** the anon one and create a single policy `TO anon, authenticated`. (Simply keeping only the anon policy, as the scout suggested, would stop error logs from logged-in non-admin users, because the `public` policy is what covers them today; the single combined policy keeps the anon policy's behaviour and that coverage.) Add caps. Rollback: recreate both originals, drop the constraint.
5. `crash_telemetry` (extra). Default: drop only the unconditional anon insert policy; the anon policy requiring `user_id IS NULL` and the authenticated own-or-null policy remain, so an anonymous caller can no longer attribute a crash to someone else's id. Add caps. Rollback: recreate the dropped policy, drop the constraint.
6. `telemetry_snapshots` (extra). Default: drop the two redundant policies (anon-only and authenticated-only) and keep the anon+authenticated one; add caps. Binding `user_id` to the caller is a leftover (needs client confirmation). Rollback: recreate the two dropped policies, drop the constraint.

**Migration content (written by the Group B implementer, all inside `BEGIN; ... COMMIT;`):**
- Views: `ALTER VIEW public.view_crash_aggregates SET (security_invoker = true)` and the same for `view_telemetry_errors_aggregates`; `REVOKE ALL ON` both `FROM anon`; `REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON` both `FROM authenticated`.
- New policies: `feature_flags_admin_manage` (ALL, `TO authenticated`, the same admin expression as today); `discovered_devices_telemetry_insert_clients`, `remote_debug_logs_insert_clients`, `telemetry_errors_insert_clients` (INSERT, `TO anon, authenticated`, `WITH CHECK (true)`; the limits live in the constraints). Each preceded by `DROP POLICY IF EXISTS` for the old and new names.
- Dropped: `Admins can manage feature flags`; `Allow public inserts to telemetry`; `Anyone can insert logs`; `Enable anon insert for telemetry_errors`; `allow_all_insert_telemetry_errors`; `Allow anonymous telemetry inserts` (crash_telemetry); `Enable anon insert for telemetry_snapshots`; `Enable insert for authenticated users` (telemetry_snapshots). `daemon_status` policies and the `feature_flags` anonymous read policy are untouched.
- Constraints (added `NOT VALID`, then `VALIDATE`), JSON sizes measured as `octet_length(<col>::text)`, null-safe:
  - `telemetry_errors.ck_telemetry_errors_size`: `error_message` <= 8000 chars, `stack_trace` <= 32000, `session_id` <= 200, `event_type` <= 100, `raw_context` <= 65536 bytes.
  - `remote_debug_logs.ck_remote_debug_logs_size`: `message` <= 8000, `session_id` <= 200, `event_type` <= 100, `data` <= 65536 bytes, `device_info` <= 16384 bytes.
  - `discovered_devices_telemetry.ck_discovered_devices_telemetry_size`: `device_mac` <= 64, `product_type` <= 100, `manufacturer_data` <= 1024, `rssi` between -128 and 127 (the live maximum is 127).
  - `crash_telemetry.ck_crash_telemetry_size`: `error_signature` <= 1000, `stack_trace` <= 32000, `app_version` <= 64, `severity` <= 32, `breadcrumbs` <= 131072 bytes (live max 14,225), `environment_state` <= 65536 bytes.
  - `telemetry_snapshots.ck_telemetry_snapshots_size`: `session_id` <= 200, `device_id` <= 200, `event_type` <= 100, `metadata` <= 65536 bytes (live max 1,302).

**Rollback SQL, planned content of `docs/plans/chore-backend-security-hardening_ROLLBACK.sql` (restores the exact live state listed above; written to disk by the implementer before apply):**
```sql
BEGIN;
-- constraints
ALTER TABLE public.telemetry_errors DROP CONSTRAINT IF EXISTS ck_telemetry_errors_size;
ALTER TABLE public.remote_debug_logs DROP CONSTRAINT IF EXISTS ck_remote_debug_logs_size;
ALTER TABLE public.discovered_devices_telemetry DROP CONSTRAINT IF EXISTS ck_discovered_devices_telemetry_size;
ALTER TABLE public.crash_telemetry DROP CONSTRAINT IF EXISTS ck_crash_telemetry_size;
ALTER TABLE public.telemetry_snapshots DROP CONSTRAINT IF EXISTS ck_telemetry_snapshots_size;
-- views: back to owner-rights behaviour and the original full grants
ALTER VIEW public.view_crash_aggregates RESET (security_invoker);
ALTER VIEW public.view_telemetry_errors_aggregates RESET (security_invoker);
GRANT ALL ON public.view_crash_aggregates TO anon, authenticated;
GRANT ALL ON public.view_telemetry_errors_aggregates TO anon, authenticated;
-- feature_flags admin policy back to role public (same expression)
DROP POLICY IF EXISTS "feature_flags_admin_manage" ON public.feature_flags;
DROP POLICY IF EXISTS "Admins can manage feature flags" ON public.feature_flags;
CREATE POLICY "Admins can manage feature flags" ON public.feature_flags FOR ALL TO public
  USING ((( SELECT user_profiles.role FROM user_profiles WHERE (user_profiles.user_id = auth.uid())) = 'admin'::user_role));
-- discovered_devices_telemetry
DROP POLICY IF EXISTS "discovered_devices_telemetry_insert_clients" ON public.discovered_devices_telemetry;
DROP POLICY IF EXISTS "Allow public inserts to telemetry" ON public.discovered_devices_telemetry;
CREATE POLICY "Allow public inserts to telemetry" ON public.discovered_devices_telemetry FOR INSERT TO public WITH CHECK (true);
-- remote_debug_logs
DROP POLICY IF EXISTS "remote_debug_logs_insert_clients" ON public.remote_debug_logs;
DROP POLICY IF EXISTS "Anyone can insert logs" ON public.remote_debug_logs;
CREATE POLICY "Anyone can insert logs" ON public.remote_debug_logs FOR INSERT TO public WITH CHECK (true);
-- telemetry_errors
DROP POLICY IF EXISTS "telemetry_errors_insert_clients" ON public.telemetry_errors;
DROP POLICY IF EXISTS "Enable anon insert for telemetry_errors" ON public.telemetry_errors;
DROP POLICY IF EXISTS "allow_all_insert_telemetry_errors" ON public.telemetry_errors;
CREATE POLICY "Enable anon insert for telemetry_errors" ON public.telemetry_errors FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "allow_all_insert_telemetry_errors" ON public.telemetry_errors FOR INSERT TO public WITH CHECK (true);
-- crash_telemetry
DROP POLICY IF EXISTS "Allow anonymous telemetry inserts" ON public.crash_telemetry;
CREATE POLICY "Allow anonymous telemetry inserts" ON public.crash_telemetry FOR INSERT TO anon WITH CHECK (true);
-- telemetry_snapshots
DROP POLICY IF EXISTS "Enable anon insert for telemetry_snapshots" ON public.telemetry_snapshots;
DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.telemetry_snapshots;
CREATE POLICY "Enable anon insert for telemetry_snapshots" ON public.telemetry_snapshots FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Enable insert for authenticated users" ON public.telemetry_snapshots FOR INSERT TO authenticated WITH CHECK (true);
COMMIT;
```
Applied the same way (`npx supabase db query --linked -f docs/plans/chore-backend-security-hardening_ROLLBACK.sql`) and only on the owner's say-so; edge functions roll back by redeploying the previous commit's version. If the before-image shows the live view grants differ from "all privileges", the implementer edits the `GRANT` lines to match before apply.

**Master Reference sync (required, in the `chore(ledger)` commit):** update `## Database Schemas` with the new policy set, view options/grants and size limits for the 7 tables and 2 views, and the Edge Functions section with the CORS allowlist, the JWT-flag decisions, the replay review result and the audit row. New tables: none (no RLS enablement needed).

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit is required.

## Out-of-scope findings
This is the plan's single leftovers list: it also serves as the **Follow-ups** list the task needs (every Roadmap phase appears here; there is no separate Follow-ups heading, per the planner rules). Each line gets a ledger tag from the caller.
- Roadmap Batch 2 of this task: audit the database functions that run with owner rights and can be called without logging in; revoke that access where no logged-out caller exists, add caller checks where one does (function list kept outside the public repository until fixed) [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Roadmap Batch 3 (CSP first step): add `object-src 'none'; base-uri 'self'; form-action 'self'`; then a browser test of every Hub tab to find which CDN library (if any) needs `'unsafe-eval'`, remove it only if none does [Files: index.html] — 📌 Tracked in chore/backend-security-hardening
- Roadmap Batch 4 (CSP): move the 6 inline `<script>` blocks of `index.html` (lines 24, 4751, 6752, 7352, 8116, 8322) to external files in `assets/js/` with the same load order [Files: index.html, assets/js/*] — 📌 Tracked in chore/backend-security-hardening
- Roadmap Batch 5 (CSP): remove `'unsafe-inline'` from `script-src` (hash anything that must stay inline; keep it for styles only if unavoidable), then re-test every tab [Files: index.html] — 📌 Tracked in chore/backend-security-hardening
- CSP allows a local QA logger address (`http://127.0.0.1:4000`) and a third-party proxy host (`https://corsproxy.io`) in production `connect-src`; decide whether each is still needed [Files: index.html:10] — 📌 Tracked in chore/backend-security-hardening
- Bring the two deployed edge functions that have no source in the repository under version control and review their configuration (details kept outside the public repository) [Files: supabase/functions/] — 📌 Tracked in chore/backend-security-hardening
- Live-only security objects are missing from the migration history (the profile-privileged-columns guard trigger, the `crash_telemetry` table and its policies, the extra telemetry policies); fold into `chore/docs-and-audit-baseline-hygiene` batch 2 (migration history) [Files: supabase/migrations/00000000000000_schema.sql] — 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- The tools pages need a pinned client library with integrity hashes and a CSP (dependency gate applies) [Files: tools/remote-scanner.html, tools/remote-capture.html] — 📌 Tracked in fix/remote-tools-followups
- One Auth dashboard setting to review; one-off owner action, no repository change [Files: none] — 🚫 No task: one-off owner action
- Review row security on one PostGIS system table [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Review default table privileges for the database roles [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Review read access on the webhook log table, after confirming who uses the Webhooks Manager [Files: supabase/migrations/<new>.sql, assets/js/sales-module.js] — 📌 Tracked in chore/backend-security-hardening
- Review read access on the profiles table, after confirming which screens list other users [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Replay: optional separate replay function that re-signs and proxies (like force-sync) so the public ingest endpoint has a single path, plus replay rate limiting [Files: supabase/functions/shopify-webhook/index.ts, supabase/config.toml] — 📌 Tracked in chore/backend-security-hardening
- Reorder the webhook input checks and use generic error text (needs a way to tell replay from native first) [Files: supabase/functions/shopify-webhook/index.ts:217,919] — 📌 Tracked in chore/backend-security-hardening
- Review how telemetry rows record the user, after confirming what the app sends [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening
- Stale architecture notes still say the webhook signature is compared with plain `===` (it is not) [Files: docs/architecture/command-center-expansion-vision.md:89, docs/architecture/sales-ledger-order-duplication-race.md:84] — 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- `scripts/qa-logger.js:16` answers every origin on a local development logger; restrict to the local origins [Files: scripts/qa-logger.js] — 📌 Tracked in chore/lint-and-test-hygiene
- The admin check is copy-pasted in both functions; move it (and the CORS block) to a shared module under `supabase/functions/_shared/` once the import map allows it [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts] — 📌 Tracked in chore/webhook-math-test-harness
- Confirm which app tables are meant to be publicly readable (the business tables are already tracked in `security-debt-b8`) [Files: supabase/migrations/<new>.sql] — 📌 Tracked in chore/backend-security-hardening

## Owner Questions (defaults apply if you just say "defaults")
Already answered, recorded only: force-sync platform login-token checking is on live and in `config.toml`; no change.
1. Keep admin replay inside `shopify-webhook` and add the input check plus one `admin_audit_logs` row per replay (default; the audit write is fail-closed, so a replay is refused if the audit row cannot be saved), or build a separate replay function now?
2. Allow the local Live Server origins (`http://127.0.0.1:5500`, `http://localhost:5500`) in the deployed functions along with `https://neogleamz.github.io`? Default: yes.
3. Close the two telemetry summary views to anonymous and non-admin users (default), confirming the mobile app's admin screen (if any) reads them with an admin login?
4. Please confirm the external writers/readers of `daemon_status`, `feature_flags`, `discovered_devices_telemetry`, `remote_debug_logs`, `telemetry_errors` (background daemon and SK8Lytz mobile app: do they use the anon key while logged out?). Default: assume yes; keep anonymous insert on the logging tables with size caps, leave `daemon_status` as is, and restrict nothing to logged-in only.
5. `feature_flags` anonymous read: leave open (default; table is empty), narrow to global flags only, or logged-in only?
6. Also tighten `crash_telemetry` and `telemetry_snapshots`, which the stub missed but the live database shows with the same weakness? Default: yes.
7. Are the size caps (8,000 characters per message, 32,000 per stack trace, 64 KB per JSON blob) acceptable? Default: yes.
8. Approve the Roadmap Batches 2-5 (owner-rights database functions, then the three CSP steps) as later batches, each with its own plan and approval? Default: yes.

## Follow-ups
Batch 1 build and validation findings (2026-12-24); the Out-of-scope list above remains the Roadmap/leftover list.
- Both functions have an existing Deno type-check error (TS2345) on unchanged lines (signature verify call; force-sync base64 encode) — 📌 Tracked in chore/webhook-math-test-harness
- force-sync error replies: consistent JSON content type and generic text; include the database error code in the replay audit-failure log line — 📌 Tracked in chore/backend-security-hardening
- Review which request headers the webhook trusts — 📌 Tracked in chore/backend-security-hardening
- Replay design improvements (keep the log status history, guard against re-applying an old payload) — 📌 Tracked in chore/backend-security-hardening
- The Force Sync input uses an inline key handler (index.html about line 8309), which a stricter CSP will block — 📌 Tracked in chore/backend-security-hardening
- The Webhook Events Log close button uses the ✕ symbol instead of the word Close (index.html about line 7587) — 📥 Logged to Inbox
- Replay success uses a blocking alert() (sales-module.js about line 3086) — 📥 Logged to Inbox
- Test runs print DOMPurify-fallback warnings from profit-journal tests — 📌 Tracked in chore/lint-and-test-hygiene
- Stale docs: webhook version v54 in plans (live v55) and old line numbers in docs/ARCHITECTURE.md — 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- The plan called the Force Sync location ORDERZ; it is NEXUZ → SALEZ (Webhooks Manager card) — ✅ Fixed in the Master Reference (ledger commit)
- The fail-closed audit 500 path cannot be triggered from the UI; it is covered by the static ordering test — 🚫 No task: by design
- Non-admin 401/403 checks need a second, non-admin account — 🚫 No task: one-off owner action
