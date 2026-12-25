# Plan: Security Must-Fix (`fix/security-must-fix`)

Written 2026-12-24 by the implementation planner. Only read-only database queries were run while planning (SELECT on the rules catalog); nothing was written.

**Public-repo note:** this plan is committed while the items are still open, so it names categories and fixes only. Exact locations and details are kept privately by the owner session (`scratch/`, gitignored) and are handed to the implementers at `/bucketlist` time.

## Goal / Architecture
Close three real security risks found in the 2026-12-25 ledger consolidation. They are the first of three active tasks (see [the ADR](../architecture/ledger-consolidation-2026-12-25.md), sections 2 and 4). Security goes first because it carries the highest risk and touches the cycle-count tool before the bug-fix task does.

| # | Item (category) | Batch |
|---|---|---|
| S2 | Table-access fix: restrict the Hub's business data to admin accounts | Batch 1 |
| S1 | Session-handling fix in an internal Hub-to-phone tool | Batch 2 |
| S3 | Input-handling fix in the local service | Batch 2 |

Scope is the website and its own tables only (CLAUDE.md § Scope). The SK8Lytz phone app is out of scope; any table that app also reads keeps its read path unchanged.

## Type
`[Type: security, backend]` — security kit (XSS scan, RLS review, neutral wording) plus backend kit (live schema read first, rollback SQL, Master Reference update).

## Global Constraints
All of CLAUDE.md applies; the ones that bite here:
- § Hard constraints: vanilla JS only (no `var` in new code), no new npm package or CDN library (dependency gate), Flexbox only, 48px tap zones.
- § DOM security: only the allowed `window.safeHTML` patterns, never the ternary; database strings via `textContent`/DOM building.
- § Coding preferences: 4-state UX (Loading / Error with fallback / Empty / Success); `window.executeWithButtonAction` with Save -> Saving... -> Saved! on every database-mutating button; zero-refresh (re-invoke the affected render functions); **Close** buttons use the word "Close".
- § Database changes & deploys (HYBRID): one migration, applied with `npx supabase db query --linked -f <file>` during `/bucketlist`; never `supabase db push`, never the SQL Editor.
- § No orphaned findings: leftovers below threshold are counted, not listed; unfixed weaknesses stay neutral in every tracked file.
- RLS implication: row-level security is the only boundary (the API key is public). After Batch 1, a signed-in non-admin account can no longer read or change the Hub's business data. Every Hub user who needs the data must be an admin account (confirm with the owner, see Questions).

## Files Touched (generic)
- `supabase/migrations/` — one new migration (Batch 1).
- `docs/plans/fix-security-must-fix_ROLLBACK.sql` — rollback for Batch 1.
- `tests/` — one new source-reading test for the migration (Batch 1); extra tests for the pairing and local-service fixes where logic can be isolated (Batch 2).
- `assets/js/` — Hub modules that run the pairing (Batch 2; exact modules in the private specifics).
- `tools/` — the phone-side pairing pages and the local service script (Batch 2), plus the Master Reference (`tools/SK8Lytz_App_Master_Reference.md`) for the schema section.

Batches touch disjoint files: Batch 1 = `supabase/`, `docs/plans/`, `tests/`, Master Reference; Batch 2 = `assets/js/`, `tools/` scripts and pages, `tests/`.

## Approach

### Batch 1 — table-access fix (S2, database; website tables)
1. **Recheck first (read-only).** Re-query the live rules catalog and list every business table that still allows any signed-in account full access. Compare with the private list; the live result wins.
2. **Classify each table website vs phone app.** Use the Master Reference ownership notes (Database Schemas, ownership note 2026-12-25) and a code search of `assets/js/`. Website tables get admin-only rules. A table the phone app also reads keeps its read rule exactly as is; only its writes may become admin-only, and only after confirming the phone app never writes to it (owner question 1). Phone-app tables are not touched.
3. **Write the migration** following the shape of `supabase/migrations/20261225010000_review_read_access.sql`: one transaction, a before-record, drop the broad rule and create one admin-only rule per table (`(SELECT public.is_admin())` in the using and with-check parts), then a self-check that cancels the whole transaction if anything else moved (other rules, row-security settings, table rights, routine rights, rule count off by the planned amount).
4. **Rolled-back rehearsal.** Run the migration with the final `COMMIT` replaced by `ROLLBACK` against the live project, confirm the self-check passes, and confirm nothing persisted (read-only rules query unchanged). Then apply for real with `npx supabase db query --linked -f <file>`.
5. **Rollback SQL** recreates each old broad rule exactly (text captured from the live catalog in step 1) in `docs/plans/fix-security-must-fix_ROLLBACK.sql`.
6. **Source-reading test** in `tests/`, same style as `tests/read-access-migration.test.js`: reads the migration file and asserts one transaction, the admin check in every new rule, no broad literal-true rule created, the phone-app tables and the phone-app read path not mentioned as changed, and a self-check block present.
7. **Post-apply checks (read-only):** no broad rule remains on the listed website tables; each has its admin rule; the phone-app read path still passes. Then run the Hub as an admin in the browser (read-only) and spot-check each Hub tab that loads those tables (4-state UX unchanged).
8. **Master Reference:** update `## Database Schemas` (separate `chore(ledger)` commit).
9. `NOTIFY pgrst, 'reload schema'` is not needed (no columns added).

### Batch 2 — pairing session fix (S1) and local-service fix (S3)
**S1 — options (owner picks; recommendation first):**
- **A (Recommended): random one-time pairing id.** The Hub creates a fresh random 128-bit id per pairing; it appears only in the QR code and nowhere derived from account data. The Hub hands over only what the phone tool strictly needs, short-lived, and never the long-lived credential. The id expires after one use or a short time. No dashboard change. Smallest change, vanilla JS.
- **B: authorized private Realtime channels** with an access rule on the Realtime messages table. Stronger server-side proof, but it needs a database rule (extra migration and rehearsal) and the Realtime private-channel setting.
- **C: A now, B later** as a hardening step (only if the owner wants it; would need a ledger task).
- **Owner dashboard check (any option):** open the Realtime settings and confirm the "allow public access" switch is off unless a phone tool needs it. Claude cannot read this setting; the owner reports back.
- Both pairing tools (the packing-camera pairing and the cycle-count pairing) and both phone pages get the same fix. Close buttons keep the word "Close". If the pairing screen changes, update the Blueprint (see UI Topology).

**S3 — local service:** either (a) restrict the input handling: strict filename allowlist (fixed pattern, no path separators), no shell (argument arrays only), allow only the known Hub origins, no wildcard cross-origin header; or (b) remove the unused endpoints entirely. Step 1 of this item: search the repo and docs to see whether anything calls them; if nothing does, recommend (b) (owner question 2). Optionally the Hub's load-time call to the service moves to when the relevant tab opens (only if trivial).

**Batch 2 order:** tests first for any isolated pure logic (filename check, id generation) in `tests/`; then the code; then `node scripts/xss-audit.js` on touched files.

## Test Plan
- `npm test` and `npx eslint .` clean (counts recorded).
- Batch 1: new source-reading test; rolled-back rehearsal output; read-only rules query before and after; admin browser spot-check of the Hub tabs using the affected tables; confirm the phone-app read path unchanged.
- Batch 2: unit tests for the allowlist and id logic; a manual pairing run end to end (owner with phone) showing the old shortcut no longer works; local service: send a bad filename and a foreign origin and confirm refusal.
- `node scripts/xss-audit.js` on touched files plus the blind-spot checklist.
- Manual testing guide at task end names the exact Hub tab, sub-pane and button, tagging each step [READ-ONLY] or [WRITES DB].

## Database Changes
- One migration: **table-access fix restricting the Hub's website-owned business tables to admin accounts** (replace broad any-signed-in-user rules with admin-only rules). No new tables, columns, views or table rights; row-level security stays on. Website tables only; phone-app tables untouched, and any shared table keeps its phone-app read rule.
- Rollback: `docs/plans/fix-security-must-fix_ROLLBACK.sql` (recreates the old rules).
- Master Reference `## Database Schemas` updated to the new rule shapes.
- Batch 2 adds no database change under Option A or the S3 fix. Option B would add one (and would be rehearsed the same way).

## Deploys & Owner Approvals
Your "proceed" approves all of these:
- Apply one table-access migration with `npx supabase db query --linked` during `/bucketlist`, after a rolled-back rehearsal (additive-safe for old code only if every Hub user is an admin; see questions).
- No edge-function deploys expected.
- No production data writes.
- Owner action: check the Realtime public-access setting in the dashboard (Batch 2).

Owner questions (defaults in bold):
1. Do any non-admin accounts use the Hub, and does the phone app write to the shared product table? **Default: all Hub users are admins; keep the phone app's read path as is; make its writes admin-only only if the check finds no phone-app writes, otherwise leave writes untouched.**
2. Local service: remove the unused endpoints or harden them? **Default: remove if nothing calls them, otherwise harden.**
3. Pairing fix option? **Default: A.**

## UI Topology
None, unless the pairing screen gains or loses a button or modal in Batch 2; then the Mermaid Blueprint in the Master Reference is updated in the same task.

## Review Focus (riskiest first)
1. Admin-only rules locking a legitimate Hub user or tab out (every Hub tab that loads a changed table must still load for an admin).
2. The phone app's read path on any shared table staying exactly as before.
3. The migration self-check really cancels on any unplanned change, and the rollback SQL really restores the old rules.
4. The pairing handoff: no long-lived credential leaves the Hub, the pairing id is random, single-use and short-lived, on both tools and both phone pages.
5. Local service: no shell, allowlisted filenames, no wildcard origin, and nothing in the Hub still calling a removed endpoint.

## Out-of-scope findings
N minor items below threshold. Nothing else qualifies.
Owner-dropped items (cleanup of lower-risk code, policy tightening elsewhere, log reviews) are already closed in the ADR and are not re-opened here.
