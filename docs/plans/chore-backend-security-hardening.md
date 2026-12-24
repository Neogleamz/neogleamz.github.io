# Plan: Backend Security Hardening (edge functions, anon RLS, bridge channel, CSP)

**Task:** `chore/backend-security-hardening`
**Type:** security, backend
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** Security notes that never reached the ledger: `supabase/migrations/20260617120000_harden_anon_rls.sql:82-96` ("DEFERRED"), edge function review notes, and the archived `fix/remote-scanner-history-xss` plan (`docs/plans/fix-remote-scanner-history-xss-1.md:109-114`, "recommend a separate follow-up ledger item"). Wording is intentionally neutral (public repository): weakness category and fix only.

## Goal
Reduce the unauthenticated and weakly authenticated surface of the backend, one decision per item, without breaking the Shopify webhook, the force-sync button, the remote scanner or the daemon.

## Items
1. **Webhook "replay" branch skips the HMAC signature step.** `supabase/functions/shopify-webhook/index.ts:222` selects the replay path from a field in the request body before any signature check. It is gated by an admin JWT plus `user_profiles.role = 'admin'` (lines 222-249) and replaces the payload with the stored log row (260-262). Review: confirm the gate cannot be bypassed, consider moving replay to a separate admin-only function (so the public ingest endpoint has a single signature-verified path), and add rate limiting / audit logging for replays.
2. **Signature comparison.** `verifyShopifyWebhook` (`shopify-webhook/index.ts:36-49`) uses `crypto.subtle.verify('HMAC', ...)`, which is the platform's constant-time verification primitive, not a string comparison. Verify against the Deno runtime docs and, if confirmed, record "no change needed" and add a test that guards against a regression to `===`. (Not confirmed as a weakness at current HEAD.)
3. **Force-sync CORS and auth.** `supabase/functions/shopify-force-sync/index.ts:6-9` allows any origin (`Access-Control-Allow-Origin: *`; the webhook has the same at line 18). Auth is an admin JWT + admin role check (lines 47-74), so the wildcard is not a bypass, but restrict to the production origin (and local dev origins from an env allowlist) and return `Vary: Origin`. Note that the function still needs `--no-verify-jwt` decisions documented: confirm whether platform JWT verification can be re-enabled for force-sync.
4. **Anonymous table policies (decide per table).** In `supabase/migrations/00000000000000_schema.sql`: `daemon_status` anon SELECT (line 3228; anon INSERT/UPDATE already limited to one fixed UUID, 3204/3208); `feature_flags` public SELECT (3252); INSERT `WITH CHECK (true)` on `discovered_devices_telemetry` (3220), `remote_debug_logs` (3236), `telemetry_errors` (3405). For each: confirm which clients really write as anon (daemon, login screen, remote tools use `auth.setSession`), then either restrict to `authenticated`, or keep anon insert with a size/rate guard (CHECK constraint on payload length, rate-limit trigger). Do not drop a policy before confirming the client path in code and logs.
5. **Phone-to-PC scanner bridge channel has no server-side authorization.** Channel `neogleamz-cc-sync-${ccSessionId}` (`assets/js/inventory-module.js:1342`); the session id is `userId + '-cc-' + 4 base-36 characters` (line 1337), passed in the QR URL (`?session=`, e.g. line 1881) and subscribed in `tools/remote-scanner.html:943`. Evaluate Supabase Realtime private channels with Realtime Authorization (RLS on `realtime.messages`) or a longer random session token (e.g. 128-bit from `crypto.getRandomValues`) stored server-side with expiry. Receive-side sanitization stays regardless.
6. **Content-Security-Policy still needs `'unsafe-inline'` and `'unsafe-eval'`** (CSP meta tag at `index.html:10`). Long-term: move the inline script to an external file with a hash/nonce-friendly layout, remove `unsafe-eval` (identify the eval/`new Function` users first), keep `unsafe-inline` for styles only if unavoidable. Likely a multi-batch epic; this task produces the audit and the first step.

## Security Considerations
- Every RLS change must preserve in-app behavior for logged-in users and be additive/reversible; test as `anon` and `authenticated` roles using read-only Supabase MCP queries.
- Edge function changes are verified locally with `supabase functions serve` and unit tests that read the source (pattern in `tests/webhook-label-tags.test.js`) before any deploy.
- Client code stays vanilla JS and uses only allowed DOM sinks (`window.safeHTML(x)` direct call, `textContent`); never the ternary fallback.
- Update `tools/SK8Lytz_App_Master_Reference.md` `## Database Schemas` and the Edge Functions section in the same task as any policy or function change (corporate-brain rule).

## Database Changes
Possible new migration `supabase/migrations/<timestamp>_harden_remaining_anon_policies.sql` (additive; `DROP POLICY IF EXISTS` + `CREATE POLICY ... TO authenticated` or tightened `WITH CHECK`), and, if private channels are chosen, a policy on `realtime.messages`. Exact SQL decided after item 4 client-path confirmation. After applying: `NOTIFY pgrst, 'reload schema'`.

## Deploys & Owner Approvals
Production Changes (owner approval required before each):
- Deploy `shopify-webhook` (`npx supabase functions deploy shopify-webhook --no-verify-jwt`) if items 1-2 change code.
- Deploy `shopify-force-sync` if item 3 changes code.
- Apply the RLS SQL above to project `qefmeivpjyaukbwadgaz` with `npx supabase db query --linked -f <file>` (never `db push`).
- Any change to the live Shopify webhook configuration or secrets: owner only; no secrets in the repo.

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.
- Read-only queries: policies per table before/after (`pg_policies`), anon insert attempt rejected where restricted, daemon and remote-scanner flows still work end to end.
- Manual: ORDERZ Force Sync button (admin), webhook replay from the Webhooks Manager, STOCKPILEZ remote scanner session.

## Files Touched
- supabase/functions/shopify-webhook/index.ts
- supabase/functions/shopify-force-sync/index.ts
- supabase/migrations/<new>.sql
- assets/js/inventory-module.js
- index.html
- tools/remote-scanner.html
- tools/SK8Lytz_App_Master_Reference.md (schema/RLS sync at wind-down)

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.

## Regroom update (2026-12-24)

- Scanner bridge channel authorization (old item 5) moved to `fix/remote-tools-followups` as its final batch on 2026-12-24. Item 5 is kept above for history; nothing removed.
