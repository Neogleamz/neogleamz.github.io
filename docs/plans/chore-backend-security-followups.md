# Plan: Backend Security Follow-ups, Batch 1 of 6 (webhook and force-sync request handling, error replies, rollback-file header)

**Task:** `chore/backend-security-followups`  **Type:** security, backend
**Linked plan:** none (this is the master plan for the task). **Baseline (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` and its `-pass1` to `-pass5` plans, which shipped the first round (CORS allowlist, replay audit row, telemetry policy and size limits, owner-rights function review, CSP steps).
**Written:** 2026-12-24 by the implementation planner.
**Live database checks:** only read-only queries were run (`pg_policies`, `pg_proc`, `pg_trigger`, `pg_class` flags and ACLs, `pg_default_acl`, `pg_extension`, `information_schema.columns`, `cron.job`, and aggregate counts with no row content). No INSERT/UPDATE/DELETE/DDL. No `.env` file was read. The Supabase advisor tool was not available to the planner; the advisor check is a Batch 2 step for the main session.

> **Public-repository wording rule.** The review items behind this task are not fixed yet and this repository is public. This plan therefore names no table, policy, function, trigger or header that is exposed, and describes no attacker behaviour. Items are referred to by letter and category. All object names and live findings are in `scratch/backend-followups-details.md` (gitignored). Later batches may name objects only after they are applied. Test descriptions below are by category for the same reason. The two edge functions are named because the ledger task already names them and Batch 1 edits them.

## Batch split (plain English)
Nineteen review items were left over from the backend hardening task. They fall into six areas. Each later batch gets its own `-pass<N>` plan and its own approval, and its data-dependent items start with a read-only investigation so nothing is guessed.

| Batch | Area | Items (letters match the Out-of-scope list) | Needs owner or app facts first? | Database change? |
|---|---|---|---|---|
| **1 of 6 (this plan)** | Request handling and error replies of the two Shopify functions; rollback-file header | E1, E2, E3 | No | None |
| 2 of 6 | System-level database settings: row security review on one system table, default table rights, default execute rights for new functions, extension placement | D1, D2, D3 | Partly (does the mobile app or daemon use those rights directly) | Yes (one SQL file) |
| 3 of 6 | Who may read what: read-access reviews on several tables, publicly readable tables, how telemetry rows record the user | T1 to T4 | Yes: which screens (Hub and mobile app) need each read | Yes |
| 4 of 6 | Mobile-app database routines and policies: device-group save checks, redundant group policies, crew routine scope and edge case, logged-out intake limits and counters, sign-up trigger review and hardening | T5, F1 to F4 | Yes: what the mobile app sends and relies on | Yes |
| 5 of 6 | Edge-function source control for the two deployed functions that have none, and the replay design | E4, E5 | Yes (design choice; secrets stay out of the repo) | Maybe (rate-limit table) |
| 6 of 6 | Review of the local backup service and its restore request | E6 | No | None (repo files) |

M = 6. Batch 1 is first because it needs no owner facts, touches no database and its items are fully knowable from this repository. The order of 2 to 6 can change after your answers.

## Goal / Architecture
Make the two Shopify-facing edge functions (`shopify-webhook`, `shopify-force-sync`) stricter about what they accept and quieter about what they reveal, without changing what a legitimate Shopify delivery, the NEXUZ → SALEZ Force Sync button, or the Webhooks Manager Replay button does.

Verified shape today (read from source, not assumed):
- `shopify-webhook` has two request kinds on one URL: a signed Shopify delivery (the "native" path) and an admin-triggered replay chosen by a field inside the request body (`supabase/functions/shopify-webhook/index.ts` around lines 244-262 and 321-326). The body is read and parsed before either kind has been checked, and the order of the checks differs between the two kinds.
- Several failure replies return internal error text to the caller (webhook around lines 929, 942 and 977; force-sync around lines 245, 278 and 289). Force-sync's 404 and 500 replies carry no JSON content type. Force-sync calls a text method on the order number before converting it to text, so a numeric value is a server fault instead of a clean 400.
- The audit-failure log line in the replay branch (webhook around line 301) records the admin and event but not the database error code, which makes a failed audit write hard to diagnose.
- Which request data the webhook relies on beyond the signed body is not documented or format-checked in the code.
- The rollback file for the first hardening batch (`docs/plans/chore-backend-security-hardening_ROLLBACK.sql`) has no header saying how and when to apply it; the second batch's rollback file already has one (lines 1-7), which is the model.
- Callers verified: the browser calls `shopify-force-sync` (`assets/js/sales-module.js` lines 2027 and 2118) and `shopify-webhook` replay (line 3067) with a bearer token and shows `json.error` from the reply (lines 2042, 3082), so a generic message flows through the existing error states with no client edit. `scripts/trigger-sync-srv.js` calls force-sync with a service key as the bearer token, which the admin check already refuses, so it is unaffected. Shopify and force-sync's own proxy call send the signature on every call. External and not inspectable from here: Shopify itself.

## Type
`[Type: security]` kit: threat-model each item, source-reading and behavioural tests, `node scripts/xss-audit.js`, neutral wording. `[Type: backend]` kit: live schema read first, architecture options table for schema choices (below), rollback prepared in advance, edge-function deploy discipline, Master Reference sync. The security scout runs alongside. Because `shopify-webhook` is the revenue-ingest path, the dispatcher should escalate its implementer to `opus` (CLAUDE.md § Model & Effort Tiering).

## Global Constraints
- **Vanilla only.** The edge functions are existing Deno TypeScript; no new imports, npm packages or CDN libraries (dependency gate). No `var` in anything new. No JavaScript, HTML or CSS in `assets/`, `index.html` or `tools/` is changed in Batch 1 (`sales-module.js` stays unedited; if an implementer thinks it must change, stop and replan).
- **Web Bluetooth only:** not touched. **Flexbox, 48px tap zones, Close buttons, 4-state UX, `window.executeWithButtonAction` (Save → Saving... → Saved!), zero-refresh and the `window.safeHTML`/`textContent` rules: not applicable in Batch 1**, because no button, modal or screen is added or changed. Regression to watch instead: the two existing buttons (Force Sync and Replay) keep their Loading, Error and Success states; the Error state now shows a generic sentence plus a short reference code for server faults, still through the same status line and alert. Render functions to re-invoke after a mutation: none added (the existing handlers already call `loadData(true)` and `fetchWebhookLogs`).
- **XSS:** no new sinks; edge responses stay JSON; error text is a fixed sentence, never database text. If a client string is ever touched in a later batch, only the allowed patterns in CLAUDE.md § DOM security apply (direct `window.safeHTML(x)` or `textContent`, never the ternary). `node scripts/xss-audit.js` output must be unchanged.
- **RLS is the only security boundary** (public anon key). Batch 1 changes no policy, grant or table. Every later SQL batch (2-4) is additive and reversible, tested as `anon`, ordinary `authenticated` and admin, and each tightening must drop every looser duplicate policy for the same table and command in the same transaction (duplicate permissive policies are OR'd).
- **Database changes follow HYBRID:** `supabase/migrations/<timestamp>_<name>.sql` applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`; never `supabase db push`, never `migration repair`, never the SQL Editor; `NOTIFY pgrst, 'reload schema'` if columns are added; edge functions deploy automatically at the end of `/ship-it` from `main` after pre-flight checks; the MCP stays read-only.
- **No secrets in the repo;** no change to Shopify webhook settings or function secrets.
- **Public-repo timing:** the Batch 1 code diff is visible once pushed, and the edge functions deploy only after the merge to `main`. Accepted: the Batch 1 items are low severity, the commit messages and test names stay neutral ("harden request handling and error replies"), and no migration or live-state detail is written anywhere tracked. For SQL batches (2-4) the migration, rollback and test stay untracked until applied (hold rule used in the first round).
- Ledger and Master Reference edits go in a separate `chore(ledger)` commit, never mixed with code.

## Review Focus (riskiest first, Batch 1)
1. **Revenue ingest regression.** Every real Shopify delivery must still be accepted after the checks are reordered. The new rule "a request that carries the Shopify signature header is always handled as a signed delivery" must not change what a valid delivery does, including the product-update topic path, the duplicate-delivery short-cut and the label-postage logic (which must stay byte-identical). Verify with a behavioural test plus one end-to-end Force Sync after deploy (force-sync signs and posts to the webhook, so it exercises the real signed path).
2. **Replay button still works.** The browser replay sends no signature header. After the change it must still reach the admin check, the event-id check, the audit row (still fail-closed) and the log read, in that order, now *before* the body is parsed.
3. **Generic error text hiding something the UI needs.** Keep the specific, user-actionable replies (order not found, missing order number, admin required, bad event id). Replace only internal text. The client shows `json.error`, so check both screens read sensibly.
4. **Test strength.** The tests must fail if the signature check moves after parsing or the replay path starts parsing before authentication, if a catch block returns `err.message`, or if a response is built without a JSON content type; word-grep alone is not enough (use sentinel-block evaluation and ordering assertions, the pattern already used in `tests/edge-function-security.test.js`).
5. **Public-repo wording and the deploy window.** Commit message, test names and Master Reference text stay category-level; confirm no live-state detail leaks.

## Files Touched (exact)
Batch 1 (3 code files + 1 docs file; one implementer for the three code files because the shared CORS block and the tests must stay consistent; the docs file is disjoint):
- `supabase/functions/shopify-webhook/index.ts` (edit)
- `supabase/functions/shopify-force-sync/index.ts` (edit)
- `tests/edge-function-security.test.js` (edit: update the ordering and replay assertions that this change intentionally moves, add the new checks)
- `docs/plans/chore-backend-security-hardening_ROLLBACK.sql` (edit: add a header comment only; no statement changes)
- `docs/plans/chore-backend-security-followups_ROLLBACK.sql` (new at ship time: Batch 1 redeploy note; no SQL)

After validation, in a separate `chore(ledger)` commit (not a parallel code agent): `tools/SK8Lytz_App_Master_Reference.md` (Edge Functions section: routing rule for signed vs admin requests, generic-error rule, request-data format rule).

Not touched in Batch 1 (listed so nobody edits them by mistake): `supabase/config.toml` (the test only reads it), `assets/js/sales-module.js`, `index.html`, `supabase/migrations/*`, `tools/local-engine.js`, the baseline plans.
Scratch only (gitignored): `scratch/backend-followups-details.md` (already written), `scratch/followups-b1-before/` (before-image of the two function sources).

Later batches (indicative; each re-planned at its own stop, each at most about 4 files, SQL batches one migration file):
- Batch 2: `supabase/migrations/<ts>_tighten_default_rights.sql`, `docs/plans/chore-backend-security-followups_ROLLBACK.sql`, `tests/default-rights-migration.test.js`.
- Batch 3: `supabase/migrations/<ts>_review_read_access.sql`, a rollback section in the shared rollback file, `tests/read-access-migration.test.js`; possibly `assets/js/sales-module.js` only if a Hub screen needs a narrower query.
- Batch 4: `supabase/migrations/<ts>_mobile_routines_and_group_policies.sql`, a rollback section, `tests/mobile-routines-migration.test.js`.
- Batch 5: `supabase/functions/activate-scheduled-crews/index.ts`, `supabase/functions/notify-crew-session/index.ts` (new, downloaded), `supabase/config.toml`, plus the replay-design files.
- Batch 6: `tools/local-engine.js`, `assets/js/system-tools-module.js`, `tests/local-engine-requests.test.js`.

## Implementation Steps (Batch 1)
Test-first is not mandatory (none of these are `assets/js/*-engine.js` files), but write each test change before its code change where practical and watch it fail first.

**Step 0: before-image (Claude, read-only).** Copy the current two function sources to `scratch/followups-b1-before/` for the rollback and the diff review. Verify: both files exist.

**Step 1: tests, `tests/edge-function-security.test.js`.** Keep every existing guard that still applies (signature primitive behaviour, CORS block identical in both files and evaluated, deploy-flag guard, audit row before the log read and fail-closed, no wildcard). Adjust the assertions that encode the old order (signature check after body parse; replay chosen by a body field exactly once). Add, by category:
- *Routing:* the new self-contained sentinel block `REQUEST ROUTING` (pure functions only: classify a request as signed or admin-replay from its headers; check a header value's format and length; build an error reference) is evaluated in Node. A request carrying a signature header is always classified signed, whatever its body says; a request without one is admin-replay; empty and whitespace signature values count as absent.
- *Ordering in the real handler source:* on the signed path the signature check comes before the first body parse and before the first log insert; on the admin path the bearer check, user lookup and role check come before the first body parse, before the event-id check, before the audit insert and before the log read; the unsigned path has a small body-size cap checked before parsing.
- *Request-data format:* a value that is too long, empty after trimming, or contains control characters is rejected with a generic 400 (evaluated through the sentinel block).
- *Error replies:* no `err.message`, `error.message` or database error `.message` is returned in any response body in either file (static scan of every `new Response(JSON.stringify({ error: ...` site); every response in both files carries a JSON content type; the generic reply includes the reference code and the same reference is logged server-side.
- *Force-sync input:* the order number is converted to text before any string method is called; length and character shape are checked before any outbound request; the admin gate still precedes the first outbound request.
- *Audit-failure log line:* includes the database error code (static check).
Verify (expected to fail until Steps 2-3): `npx jest tests/edge-function-security.test.js`.

**Step 2: `supabase/functions/shopify-webhook/index.ts`.** In order, keeping every line of the postage, ledger, topic-router and dedupe logic unchanged:
1. Add the `REQUEST ROUTING` sentinel block (self-contained, only `: string` / `: any` annotations, same style as the CORS block).
2. Restructure the top of the handler: after CORS and the method check, read the raw bytes once. If the signature header is present: verify the signature on the raw bytes first (401 on failure, as today, with a fixed message), and only then parse JSON (a malformed body gets a fixed 400 message, never the parser's text). If the signature header is absent: this is the admin path. Require the bearer token, resolve the user, require the admin role (same 401/401/403 replies as today), enforce a small body cap (413), then parse, then require the replay action and the event-id check (same 400), then the audit insert (still fail-closed), then the log read. The replay branch no longer depends on a body field to be *chosen*; the body field remains only as a required confirmation inside the admin path. The replayed payload still comes only from the stored log row.
3. Format check for the two metadata values the signed path uses (topic and event id): type, length at most 200, no control characters, else generic 400. A missing event id is replaced by a deterministic id derived from a SHA-256 of the raw signed bytes (so the duplicate-delivery check works for it too), instead of a time-based value; Shopify and force-sync always send the header, so their behaviour is unchanged. The admin path's event id gets the same format check plus a safe-character check (Question 3).
4. Every failure reply that returned internal text (insert error, update error, the catch block) returns a fixed sentence plus a short reference code; the full error is logged with the same code. Status codes: malformed or invalid input stays 400; server faults become 500 (Shopify retries on either).
5. Audit-failure log line adds the database error code.
6. Add a comment block stating which request data is trusted and why (the body is signed; the two metadata values are not, so they are format-checked only).
Verify: `npx jest tests/edge-function-security.test.js tests/webhook-label-tags.test.js` (the label tests must be untouched and pass), then `git diff --stat` shows only the planned files.

**Step 3: `supabase/functions/shopify-force-sync/index.ts`.** (a) Every response, including the 404 and the 500, carries the JSON content type and the per-request CORS headers. (b) Server faults (missing credentials, Shopify failure, rejected proxy call, anything caught) return a fixed sentence plus the reference code; the detail, including the proxied reply text, is logged only. Keep the specific replies: 401/403 admin messages, 404 "Order #… not found in Shopify", and a clean 400 for a missing or malformed order number. (c) Convert the order number to text first, trim, check length (at most 40) and character shape before any outbound call. (d) The CORS block stays byte-identical to the webhook's (the test compares them). (e) Order of checks: method, bearer, user, admin role, then body parse (a malformed or non-object body is a clean 400), then configuration checks, then the work. (f) Every outbound Shopify reply is checked for success before it is read, with a generic error on failure. (g) The catalog-sync flag must be exactly `true` (the browser already sends a real boolean, `assets/js/sales-module.js` line 2127). (h) Follow-on page links are only fetched when they point at the configured shop's admin API host. (i) The success reply no longer echoes the proxied webhook text. Verify: `npx jest tests/edge-function-security.test.js`.

**Step 4: `docs/plans/chore-backend-security-hardening_ROLLBACK.sql`.** Insert a comment-only header above the first statement, modelled on the second rollback file: purpose (rolls back the first hardening batch), plan path, migration name, "apply only on the owner's say-so" with the exact `npx supabase db query --linked -f ...` command, "one transaction; no data change". Verify: `npx jest tests/anon-policy-migration.test.js` still passes (it strips comments before asserting) and `git diff` shows only added comment lines.

**Step 5: validation swarm (dispatcher):** xss-validator, test-lint-runner, test-guide-generator per CLAUDE.md. Run: `npm test`, `npx eslint .`, `node scripts/xss-audit.js` (unchanged). Optional if the Deno toolchain is present: type-check both files; two existing type errors on unchanged lines are already tracked in `chore/webhook-math-test-harness`, so only new errors count.

**Step 6: security scout (runs alongside planning and again at validation):** `node scripts/xss-audit.js --warn` on the touched files plus the blind-spot checklist; expected: no change (no HTML sinks in these files).

## Test Plan
Automated (CI via `npm test`): as in Step 1. Run `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.

Live read-only checks by Claude after deploy: function versions and the `verify_jwt` flags (webhook off, force-sync on) via the CLI listing; the newest `shopify_webhook_logs` rows show status processed or deduplicated for the test deliveries below (status column only, no payloads read).

Manual (owner; the final tagged guide is generated at task end):
- **Force Sync** [WRITES DB, idempotent]: Hub tab NEXUZ → SALEZ → Webhooks Manager card → the Force Sync order field → an order number that is already synced → Force Sync. Expect the busy label, then the existing success line (or the "deduplicated" success), ledger refresh without reload. Then enter a number that does not exist → expect the readable "not found" line. Then enter nonsense such as spaces → expect a clean error line, not a server fault. This exercises the real signed path end to end (force-sync signs and posts to the webhook).
- **Webhook Replay** [WRITES DB]: Webhooks Manager → open the events log → pick one processed event → the manual run button → "Replay Success!" and the list refreshes. Claude then reads one new `admin_audit_logs` row with action `webhook_replay` (read-only query).
- **Real Shopify delivery** [READ-ONLY]: the next real order or a Shopify test notification lands in the logs as processed (Claude reads status only).
- **Error replies** [READ-ONLY]: Claude sends one unsigned request without a login and one with a bad login (it holds no credentials; the owner can run a browser console snippet Claude provides at the stop) and confirms short generic replies with a reference code and no internal text.
- A second non-admin account is needed to check the 403 reply: one-off owner action (already known from the first round).

## Production Changes (owner approval)
Your "proceed" for Batch 1 approves all of the following, once:
- **SQL:** None in Batch 1. (No migration, no policy or grant change, no schema-cache reload.)
- **Edge-function deploys, automatic at the end of `/ship-it` from `main` after the pre-flight checks** (diff against the deployed version, every written column exists, schema cache current):
  - `shopify-webhook`: stricter order of input checks, fixed-sentence error replies with a reference code, request-data format checks, audit-failure log line with the database error code. Deployed with `--no-verify-jwt` as before (Shopify sends a signature, not a login token).
  - `shopify-force-sync`: JSON content type on every reply, fixed-sentence error replies, order-number checks. Deployed as before with platform login-token checking left on.
  - Then the live versions and `verify_jwt` flags are checked.
- **Production data writes:** none by the deploy itself. During testing, the Replay button writes one `admin_audit_logs` row per press (existing behaviour), and an already-synced Force Sync normally deduplicates and writes nothing new.
- **Docs only:** a comment header is added to the first hardening batch's rollback SQL file (not run, not applied).
- **Not changed:** Shopify webhook settings, any secret, `supabase/config.toml`.
- **Rollback for Batch 1:** redeploy the previous `main` version of each function (`git checkout <previous-sha> -- supabase/functions/<name>/index.ts`, then the same deploy command). There is no database change to undo.

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit is required. Later batches: none expected; Batch 6 changes no layout (the SQL RESTORE control keeps its place).

## Database Changes
**Batch 1: None** (no table, column, policy, grant, function or extension change; no Master Reference `## Database Schemas` edit needed).

**Later batches (planned; exact SQL decided at each batch's own plan after the read-only investigation):**
- Rollback SQL: `docs/plans/chore-backend-security-followups_ROLLBACK.sql`. It was created at the Batch 1 ship with a redeploy note (Batch 1 has no SQL); the Batch 2 implementer adds its section **before** applying anything, and Batches 3 and 4 extend it (one clearly labelled section per batch, newest first). Its header must say how and when to apply it (owner only, `npx supabase db query --linked -f ...`, one transaction), and its comment lines must stay in neutral category wording until the matching batch has been applied.
- New tables: none planned. If Batch 5 adds a rate-limit table it must ship with RLS enabled and a deny-all policy for the logged-out and logged-in roles.
- Master Reference `## Database Schemas` is updated in the `chore(ledger)` commit of each SQL batch, after apply.

**Architecture options (decision points; defaults in the Owner Questions).** Wording is neutral on purpose.

| # | Decision | Option A | Option B | Option C | Default |
|---|---|---|---|---|---|
| Q1 | How the webhook tells a signed delivery from an admin replay (Batch 1) | Keep choosing by a field inside the body (today) | Choose by the presence of the signature header: signed deliveries are always verified first, anything else must be an admin | Move replay to its own function (Batch 5) | **B now**; C stays in Batch 5 |
| Q2 | Default rights for new database functions (Batch 2) | Leave as is; add a written rule "close open access in the same migration unless a logged-out caller needs it" plus a read-only listing check | Change the platform default so new functions are closed to logged-out callers until granted | Leave as is and do nothing | **A** (B could silently break a future mobile-app function; revisit after the app is confirmed) |
| Q3 | Default rights on tables (Batch 2) | Remove the rights the data API never uses for the logged-out and logged-in roles on all app tables, and for new tables by default | Only fix the one system table | Leave as is | **A** (row security still gates normal reads and writes; the data API does not use these rights) |
| Q4 | The PostGIS extension in the `public` schema (Batch 2) | Leave in place and document | Plan a maintenance window to recreate it in the `extensions` schema | Leave and silence the advisor | **A** |
| Q5 | Pattern for narrowing reads (Batch 3) | Replace the broad read rule with "owner or admin" in the policy | Keep the table readable but expose a narrow view or routine with only the needed columns | Leave as is | **A where only admins use the table; B where other users' names are needed** |

## Out-of-scope findings
This is the plan's single leftovers list (every deferred item, Roadmap batch, accepted risk and nearby problem). Each line gets a ledger tag from the caller. Letters match `scratch/backend-followups-details.md`. Each line now carries its final ledger tag (set after Batch 1 validation, 2026-12-24).
- R2 (Roadmap Batch 2): system-level database settings: row security on one system table, review of default table rights for the logged-out and logged-in roles, decide default execute rights for new functions, decide extension placement [Files: supabase/migrations/, docs/plans/chore-backend-security-followups_ROLLBACK.sql] → 📌 Tracked in chore/backend-security-followups
- R3 (Roadmap Batch 3): access review of table group A (the earlier "two tables" and "two further tables" items), one crew table, which app tables are meant to be publicly readable, and how telemetry rows record the user, after confirming which screens use each [Files: supabase/migrations/, assets/js/sales-module.js] → 📌 Tracked in chore/backend-security-followups
- R4 (Roadmap Batch 4): mobile-app routines and policies: a further input check on the device-group save, consolidate redundant broad policies on two group tables, result scope and an edge case of one crew routine, limits on the logged-out intake paths and whether the scene counters need a login, review and harden the sign-up trigger, and the Auth settings review (owner-only dashboard step) [Files: supabase/migrations/] → 📌 Tracked in chore/backend-security-followups
- R5 (Roadmap Batch 5): bring the two deployed edge functions that have no source in the repository under version control and review their configuration; decide the replay design [Files: supabase/functions/, supabase/config.toml] → 📌 Tracked in chore/backend-security-followups
- R6 (Roadmap Batch 6): review the local backup service together with the restore request that calls it [Files: tools/local-engine.js, assets/js/system-tools-module.js] → 📌 Tracked in chore/backend-security-followups
- Further request checks for the webhook, decided with the store's settings [Files: supabase/functions/shopify-webhook/index.ts] → 📥 Logged to chore/backend-security-followups
- Request limits for the webhook, designed with the replay design in Batch 5 [Files: supabase/functions/shopify-webhook/index.ts] → 📌 Tracked in chore/backend-security-followups
- Access review of table group B (a larger set of business tables): confirm the intended access rules; no open ledger task covers it, and the earlier plans pointed at `chore/security-debt-b8`, which is about HTML escaping, not table access. Details in scratch only [Files: supabase/migrations/] → 📥 Logged to chore/business-table-access-review
- Review execute rights on several invoker-rights routines (row security still applies) [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Maintenance scripts that call force-sync send a key the admin check already refuses, so they no longer work [Files: scripts/trigger-sync-srv.js, scripts/test-catalog-sync.js] → 📥 Logged to chore/lint-and-test-hygiene
- The admin check and CORS block are copy-pasted in both functions (shared module not yet possible) [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts] → 📌 Tracked in chore/webhook-math-test-harness
- The two functions' existing Deno type-check errors on unchanged lines [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts] → 📌 Tracked in chore/webhook-math-test-harness
- Replay still ends in a blocking `alert()` and the Webhook Events Log close button uses the ✕ symbol instead of the word Close [Files: assets/js/sales-module.js, index.html] → 📌 Tracked in fix/nexuz-backup-and-webhook-ui

## Follow-ups
The Roadmap phases (R2 to R6) and the planner's leftovers are in the Out-of-scope findings list above, each with its tag. Batch 1 build and validation findings (2026-12-24):
- Error-handling robustness in both edge functions [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts] → 📥 Logged to chore/backend-security-followups
- Trim the server-side log lines in both functions to a fixed label, an error code and the reference code [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts] → 📥 Logged to chore/backend-security-followups
- Request limits for the webhook (second source of the same item) [Files: supabase/functions/shopify-webhook/index.ts] → 📌 Tracked in chore/backend-security-followups
- Catalog sync stops paging and reports the partial counts when a follow-on page link points elsewhere (a warning is logged) → 🚫 No task: by design
- deno-lint flags the new block-style `any` annotations in force-sync [Files: supabase/functions/shopify-force-sync/index.ts] → 📌 Tracked in chore/webhook-math-test-harness
- The new ordering tests use table names as code anchors, as the existing tests already did → 🚫 No task: by design
- Move one status-line render in the sales module to DOM text building [Files: assets/js/sales-module.js] → 📥 Logged to fix/nexuz-backup-and-webhook-ui
- Force Sync ignores a spaces-only entry silently, and its success line ignores the already-synced flag [Files: assets/js/sales-module.js] → 📥 Logged to fix/nexuz-backup-and-webhook-ui
- The two advisory scanner hits in the QA dashboard → 📌 Tracked in chore/security-debt-b8
- ESLint skips the edge functions → 📌 Tracked in chore/lint-and-test-hygiene
- Master Reference line reference for the Webhooks Manager card is stale [Files: tools/SK8Lytz_App_Master_Reference.md] → ✅ Fixed in this batch's ledger commit
- Include one more sales-module render path in the escaping review [Files: assets/js/sales-module.js] → 📥 Logged to chore/security-debt-b8
- Data-retention review for one logging table [Files: supabase/functions/shopify-webhook/index.ts, supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Write-rights review for one logging table [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Widen the Batch 2 extension placement review to every extension [Files: supabase/migrations/] → 📥 Logged to chore/backend-security-followups
- Confirm which tables the hourly log-purge job clears before any telemetry retention decision → 📥 Logged to Inbox
- Force-sync imports its database client by floating major version and has no lock file [Files: supabase/functions/shopify-force-sync/index.ts] → 📥 Logged to Inbox
- The local Supabase config's sign-up settings differ from the live project → 🚫 No task: one-off owner action
- One account-lookup routine (from the map) → 📌 Tracked in chore/mobile-auth-path-review
- The live-only profile role guard has no migration → 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- Master Reference database section: document the mobile-app tables, correct the function execute-rights summary, and list every deployed edge function and its settings [Files: tools/SK8Lytz_App_Master_Reference.md] → 📥 Logged to chore/docs-and-audit-baseline-hygiene

## Owner Questions (numbered; "defaults" accepts every recommended answer)
1. Approve the six-batch layout above (Batch 1 now, later batches each with their own plan and approval)? **Default: yes.**
2. Batch 1: replace internal error text with a fixed sentence plus a short reference code (full detail stays in the function logs), keeping the specific replies the screens rely on (order not found, missing or bad order number, admin required, bad event id)? **Default: yes.**
3. Batch 1: how should the webhook tell a signed delivery from an admin replay (option Q1)? And for the two metadata values, check format and length? **Default: signature-header routing (Q1 option B) plus format and length checks.**
4. Batch 1: because this is the live order path, is it acceptable that after the deploy Claude asks you to run one Force Sync of an already-synced order and one Replay, as the end-to-end proof? **Default: yes.**
5. Batch 1: dispatch the webhook implementer on the stronger `opus` tier (money path)? **Default: yes.**
6. Batch 2 (before it is planned): does the SK8Lytz mobile app or the background daemon ever connect to the database directly (a database connection string rather than the normal data API with the public key)? If neither does, the unused table rights can be removed everywhere. **Default: assume neither does, and verify by a before/after check that daemon heartbeats and app telemetry still land.**
7. Batch 3 (before it is planned): is every login that uses the Hub an admin account, and do any Hub screens show other accounts' details? Does the mobile app show other users' names or avatars (crew lists, leaderboards)? If you can, paste a search of the mobile-app repository for the table names Claude lists at that stop. **Default: Claude does the read-only investigation first and changes nothing whose reader is unknown.**
8. Batch 4 (before it is planned): what does the mobile app send to the device-group save (group types, device id format, how many devices), and is a login required to vote on or download shared scenes? **Default: investigate first; conservative limits well above anything seen live; counters unchanged if the app flow is unknown.** For the sign-up trigger you already confirmed email confirmation is on; please also check in the Auth dashboard (owner-only) that no sign-in method that skips email confirmation is enabled, that leaked-password protection is on, and what the password minimum is. **Default: one-off owner action; nothing in the repository.**
9. The rollback file for this task's SQL: create it when Batch 2 starts (**default**, because Batch 1 has no SQL), or add a header-only placeholder now?
10. Approve Roadmap Batches 2 to 6 as later batches, each with its own plan and "proceed"? **Default: yes.**
