# Plan: chore/lint-and-test-hygiene

Ledger task: `chore/lint-and-test-hygiene` (new, from the Follow-up Inbox; row 12 of [bucket-list-regroom-2026-12.md](../architecture/bucket-list-regroom-2026-12.md)).
Written 2026-12-24 by the implementation planner. Only read-only checks were run while planning (file reads and searches; no database queries were needed). No code has been written.

## Goal / Architecture

Make the project's quality checks trustworthy. Five small clean-ups, none of which changes what the app does for a user:

1. **Lint the `scripts/` folder.** Today `eslint.config.mjs` line 10 ignores `**/scripts/**` entirely, so the new follow-up audit, commit guards and Claude hook guard are never checked. Verified: `scripts/followup-audit.js`, `scripts/precommit-guards.js`, `scripts/claude-hooks/pretool-guard.js`, `scripts/xss-audit.js` and about 60 other files sit in there. Fix: remove the blanket ignore and add a small "Node scripts" settings block (Node-style globals, CommonJS for `.js`, modules for `.mjs`).
2. **Decide about linting the Shopify webhook (`supabase/`).** Verified: `eslint.config.mjs` line 8 ignores `**/supabase/**`. The webhook (`supabase/functions/shopify-webhook/index.ts`) is Deno TypeScript (`Deno.env.get`, `import ... from "std/http/server.ts"`). Also corrected wording: `types/types.ts` is not on an ignore list; ESLint's flat config only looks at `.js/.mjs/.cjs` files unless told otherwise, so any `.ts` file is simply never matched. Linting TypeScript would need a new package (`typescript-eslint`), which CLAUDE.md § Hard constraints (Dependency gate) says needs a `/dependency_diet` proposal and the owner's yes first. **Default recommendation: do not lint the webhook with ESLint; write the reason in a comment in `eslint.config.mjs`** and point to Deno's own `deno lint` / `deno check` as the right tool, to be picked up by the webhook test-harness task (see Out-of-scope).
3. **Remove the dead `.eslintrc.json`.** Verified: the repo uses ESLint `^10.6.0` (`package.json`), which only reads `eslint.config.mjs`; `.eslintrc.json` is never read. Nothing in `.githooks/`, `.claude/`, or `tests/` references it. It is only listed in `ROOT_WHITELIST` in `scripts/precommit-guards.js` (line 20) and in an old historical plan (`docs/plans/chore/prettier-eslint-initialization.md`, left untouched). Remove the file and the stale whitelist entry.
4. **Stop the "Print Queue Error" noise in the passing test run.** Root cause (verified): in `tests/comment-sync.test.js`, the test `deletePrintJob calls Task Engine delete action` runs the real `deletePrintJob()` (`assets/js/print-module.js` line 852), which ends with a call to the module's own `refreshPrintQueue()` (line 884). That function asks the database stand-in for `.from('print_queue').select('*').order(...).order(...)` (line 30), but the stand-in's `select()` only offers `.eq().single()` (test file lines 49-53), so it throws `order is not a function`, and `sysLog` prints it (print-module line 72). The test's line 235 `window.refreshPrintQueue = jest.fn()` does nothing, because the module calls its own private copy, not the `window` one. Fix: complete the stand-in so `select().order().order()` resolves to `{ data: [], error: null }`, remove the misleading line 235, and remove the leftover debug `console.log` at line 233.
5. **The local backup-service calls from the public site.** Verified, and the corrected wording is only half right:
   - `window.pingLocalEngine` (`system-tools-module.js` line 2870, fetches `http://127.0.0.1:4000/ping`) runs on load only when `localStorage['neogleamz_sandbox_mode'] === 'true'` (lines 2939-2947). Other callers are button clicks (`click_pingLocalEngine`, `click_toggleSandboxMode` in `system-event-delegator.js` lines 836-843). **No guard needed there.**
   - **Found while verifying:** `window.fetchSqlBackups` (line 1499, fetches `http://127.0.0.1:4000/api/vault/sql-backups`) is started unconditionally 2 seconds after every page load (lines 1523-1525), for every visitor, with no flag check. The `catch` silently swallows the failure, so nothing visible breaks, but the browser still makes the request (and recent Chrome versions may show a local-network permission prompt on a public site). This is the call the live smoke check most likely saw. **This is the one that needs the guard.**
   - **Default recommendation (Decision D3):** wrap only the load-time call at line 1524 in the same sandbox-flag check the ping already uses (`localStorage.getItem('neogleamz_sandbox_mode') === 'true'`). Button-driven calls (lines 1535, 1593, 2901) and the refresh after a backup (lines 1524/1557 inside click flows) stay as they are. Trade-off the owner should know: outside sandbox mode the "SQL RESTORE" dropdown (`#sqlBackupSelect`, `index.html` line 3102) will no longer fill itself on load; it fills after a successful "FULL SQL BACKUP" click (line 1557 refresh) or in sandbox mode. If the owner wants the dropdown filled on load without sandbox mode, the alternative is to fill it when the owner opens the System Tools sub-pane instead; that is a small extra change and I would plan it as a separate task.

Architecture touched: build tooling only (ESLint flat config, one guard file, one test file, one front-end guard). No database, no UI layout.

## Type: tooling

Tags: `[Type: tooling]`. Kit: `npx jest tests/claude-config.test.js` runs in the post-task validation in addition to `npm test` and `npx eslint .`. The `assets/js/system-tools-module.js` guard is a DOM/front-end change, not an `*-engine.js` file, so test-first (TDD) is not required (CLAUDE.md § Plugins & precedence, TDD).

## Global Constraints

The rules in CLAUDE.md § Hard constraints and § Verification mandate apply and are summarised here as they relate to this task.

- Vanilla JS only; no new packages or CDN libraries (a TypeScript linter would be a new package, so it is excluded by default; see Decision D2). `const`/`let` only in any new code. Web Bluetooth rules and the Flexbox/48px rules do not apply because no UI is added.
- XSS: no new HTML is produced. The guard edit adds only a condition, no `innerHTML`. (Existing `innerHTML +=` lines near the ping code are noted in Out-of-scope; they are not changed here.) Never use the banned ternary pattern.
- 4-state UX, button progress labels, zero-refresh, Close buttons: no new buttons, no database writes, so not applicable. The existing buttons are untouched.
- RLS: no database change, so no RLS change.
- Verification mandate: no "it's fixed" without receipts. Every step below has an exact command; the builder pastes the before/after counts into the validation report. Throwaway measurement scripts go in `scratch/`.
- Root whitelist: no new root files. The only root file touched is a deletion (`.eslintrc.json`).
- Ledger and Master Reference edits are not made by this task (they go in a separate `chore(ledger)` commit).

## Files Touched

This list becomes the task's `[Files:]` tag:

`eslint.config.mjs, .eslintrc.json, scripts/, tests/comment-sync.test.js, assets/js/system-tools-module.js`

Detail, for /bucketlist batch grouping (all five are disjoint from each other, so they can be built in one batch by one builder or two in parallel; keep `eslint.config.mjs` and `scripts/` with the same builder because the scripts fixes depend on the config):

| File | Change |
|---|---|
| `eslint.config.mjs` | Remove `**/scripts/**` from the ignore list; keep `**/supabase/**` and add an explaining comment (D2); add a "Node scripts" block. |
| `.eslintrc.json` | Delete. |
| `scripts/` | Only the minimal fixes needed so `npx eslint .` has zero errors (see Approach step 3); includes removing the `.eslintrc.json` entry from `ROOT_WHITELIST` in `scripts/precommit-guards.js`. Any one-off throwaway script that cannot be fixed cheaply is listed in the config ignore with a reason, not silently skipped. |
| `tests/comment-sync.test.js` | Complete the database stand-in; remove the dead `window.refreshPrintQueue` line and the debug `console.log`. |
| `assets/js/system-tools-module.js` | One sandbox-flag guard around the load-time `fetchSqlBackups` call (line 1524). |

Coordination note: the open task `chore/webhook-math-test-harness` lists `supabase/functions/shopify-webhook/index.ts` and `tests/` in its `[Files:]`. This task does not edit the webhook and edits only the existing `tests/comment-sync.test.js`, so there is no real conflict, but the two should not be built in the same batch if both touch `tests/`.

## Approach

Decisions the owner can override (each has a default; "defaults" or "proceed" accepts all):

- **D1 (scripts lint):** lint everything in `scripts/` with a light Node block; unfixable one-off throwaway scripts are named in the ignore list with a reason. Alternative: lint only a short list of maintained scripts (follow-up audit, precommit guards, hook guard, xss-audit, install-git-hooks, bump-system-version). Default: the first, because the folder is mostly old fix/restore/check one-offs and a "maintained list" would silently leave new scripts unlinted.
- **D2 (webhook):** do not lint `supabase/` with ESLint; document why. Alternative: approve a `/dependency_diet` for `typescript-eslint`. Default: document only.
- **D3 (backup-service call):** guard the load-time `fetchSqlBackups` with the sandbox flag. Alternative: fill the dropdown when the System Tools pane is opened. Default: sandbox-flag guard.

Steps (in order):

1. **Baseline (measure first).** Run `npm test` and `npx eslint .` and save the full output to `scratch/lint-baseline.txt` and `scratch/test-baseline.txt`. Record: tests passed/failed/total, number of ESLint errors and warnings, and whether the text `Print Queue Error` appears in the test output (`npm test 2>&1 | grep -c "Print Queue Error"`; expected 1 or more).
2. **`eslint.config.mjs`.** Read the file first. Remove `"**/scripts/**"` from `ignores`. Keep `"**/supabase/**"` and add a short comment above it: why (Deno TypeScript; ESLint here has no TypeScript parser; adding one is a new dependency needing owner approval; use `deno lint` / `deno check` for the webhook). Add a block `files: ["scripts/**/*.js", "scripts/**/*.cjs"]` with `sourceType: "commonjs"`, and `files: ["scripts/**/*.mjs"]` with `sourceType: "module"`, both with a hand-written Node globals list (`require`, `module`, `exports`, `process`, `__dirname`, `__filename`, `Buffer`, `console`, `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `URL`, `fetch`, `TextDecoder`, `TextEncoder`, `AbortController`; most are already global in the shared list, but they are listed again so the scripts block stands alone). Do not add the `globals` npm package. Keep `no-console` off and `no-unused-vars` at warn with the same `_` ignore patterns as the main block. Also add `"**/scripts/archive/**"` to ignores (that folder holds only `.py` files, so this is a no-op safeguard).
3. **Fix what the new lint run finds in `scripts/`.** Run `npx eslint scripts`. Zero errors is required (errors block `/ship-it`, per `.claude/commands/ship-it.md` line 17). Fix real errors by the smallest edit (for example an empty `catch` block gets a comment, a needless escape gets removed). Warnings in scripts are not fixed in bulk; they are counted and reported. If a script produces many errors and is an obvious one-off (for example `scripts/rewrite-arrays.js`, `scripts/fix-*.js`), add that exact file to the ignore list with a one-line comment rather than editing it, and list it in the validation report. Do not change what any script does.
4. **Delete `.eslintrc.json`** (it is a tracked file; use `git rm`). In `scripts/precommit-guards.js` line 20 remove `'.eslintrc.json'` from `ROOT_WHITELIST`; run `npx jest tests/precommit-guards.test.js` (it does not mention `.eslintrc`, verified) to confirm nothing depended on it. Do not edit `docs/plans/chore/prettier-eslint-initialization.md` (history).
5. **Fix the test stand-in** in `tests/comment-sync.test.js`: extend the `select` return of `mockSupabaseQuery` (lines 49-53) so it also has `order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) })` next to the existing `eq`. Remove line 235 (`window.refreshPrintQueue = jest.fn();`) and line 233 (`console.log("DOM HTML before select:" ...)`). Leave the `sysLog` mock (line 15) alone, because other tests may read it. Note `jest.clearAllMocks()` in `beforeEach` (line 87) only clears call history, not these return values, so the stand-in survives between tests. Check: `npm test 2>&1 | grep -c "Print Queue Error"` must now print 0, and the `deletePrintJob` assertion must still pass.
6. **Guard the load-time backup-service call** in `assets/js/system-tools-module.js` (read lines 1499-1526 and 2938-2949 first). At line 1524 change the load handler so it calls `window.fetchSqlBackups` only when `localStorage.getItem('neogleamz_sandbox_mode') === 'true'`. Do not touch `fetchSqlBackups` itself, `executeSqlBackup`, `executeSqlRestore`, `pingLocalEngine`, or the sandbox toggle. Use `const`/`let`, no `var`.
7. **Browser check (read-only, Claude runs it).** Local server at `http://127.0.0.1:5500` (the owner's Live Server; do not stop it). With the flag absent: open the page, wait 5 seconds, confirm via the browser network log that no request goes to `127.0.0.1:4000`. Then, in the same Playwright window, set the flag to `'true'` and reload: confirm both `/ping` (after about 1 second) and `/api/vault/sql-backups` (after about 2 seconds) are attempted. Clear the flag afterwards. No login by Claude, no database writes, screenshots only under `scratch/`.
8. **Final measurement** (see Test Plan) and a `git diff --stat` check that only the Files Touched changed.

## Test Plan

Before (step 1) and after (step 8), identical commands, outputs saved under `scratch/`:

| Check | Command | Expected after |
|---|---|---|
| Whole unit-test suite | `npm test` | Same pass count as before, 0 failures, and `Print Queue Error` no longer printed |
| Lint, whole repo | `npx eslint .` | 0 errors. Warnings: app-code count unchanged vs. baseline; `scripts/` warnings reported as a new separate number, not hidden |
| Lint, scripts only | `npx eslint scripts` | 0 errors (was: files ignored, so 0 files checked) |
| Pre-commit guard tests | `npx jest tests/precommit-guards.test.js` | Pass (whitelist edit) |
| Tooling kit | `npx jest tests/claude-config.test.js` | Pass |
| Scripts still start | `node scripts/followup-audit.js` and `node scripts/xss-audit.js --warn` | Run as before (spot check that no script was damaged) |
| Banned-pattern scan | `node scripts/xss-audit.js` | Same result as baseline (the guard edit adds no HTML) |
| Browser check | Step 7 above | No port-4000 request on load without the flag; both requests with the flag |
| Dead-config proof | `git ls-files .eslintrc.json` | Empty after deletion |

The webhook decision needs no test: nothing in `supabase/` changes.

## Database Changes

None. No tables, columns, policies or migrations. Only read-only file inspection was done while planning; no write queries were run. No Master Reference `## Database Schemas` update is needed, and no `docs/plans/chore-lint-and-test-hygiene_ROLLBACK.sql` is needed.

## Deploys & Owner Approvals

None. No SQL, no edge-function deploy (the webhook is not edited or redeployed), no production data write. Your "proceed" approves only: the file edits listed under Files Touched, deleting `.eslintrc.json`, and the three decisions D1-D3 at their defaults (or your overrides).

## UI Topology

None. No button, modal or element is added, removed or moved. (The `ENTER SANDBOX MODE` and `CONNECT ENGINE` buttons and the `SQL RESTORE` dropdown keep their places; only when the dropdown's list auto-fills on load changes, see D3.) No Mermaid blueprint edit is required.

## Review Focus

1. **The backup-service guard (D3):** confirm the page makes no request to `127.0.0.1:4000` on load without the flag, that sandbox mode still auto-connects, and that FULL SQL BACKUP / SQL RESTORE still work when clicked. This is the only change that touches runtime behavior.
2. **Lint scope fallout:** `npx eslint .` must end with 0 errors. Review that any file added to the ignore list is a real throwaway with a written reason, and that no script's behavior was changed to satisfy the linter (especially `precommit-guards.js`, `followup-audit.js` and `claude-hooks/pretool-guard.js`, which the pre-commit hook and Claude's own guard depend on).
3. **Whitelist edit in `scripts/precommit-guards.js`:** removing `.eslintrc.json` from `ROOT_WHITELIST` must not block any legitimate commit; confirm `tests/precommit-guards.test.js` passes and that `eslint.config.mjs` is still allowed in the root.
4. **Test fix is real, not silencing:** the console error must disappear because the stand-in now answers `select().order().order()`, not because errors are hidden; the `deletePrintJob` test must still assert the Task Engine delete call, and no other test in `comment-sync.test.js` may change result.
5. **Webhook decision wording:** the comment in `eslint.config.mjs` must state plainly that `supabase/` is skipped on purpose (Deno TypeScript, no TS parser, new dependency needs owner approval) so it is not mistaken for an oversight again.

## Out-of-scope findings

- `assets/js/system-tools-module.js:2874,2889,2916,2923` · the engine terminal appends text with `innerHTML +=` and no `window.safeHTML`; the values are mostly static plus a time string, and daemon output is angle-bracket-escaped, so low risk, but it is the pattern CLAUDE.md § DOM security forbids · Low [Files: assets/js/system-tools-module.js] — 📌 Tracked in chore/security-debt-b8
- `assets/js/system-tools-module.js` · review how the restore request to the local backup service is handled, together with the local service · Low [Files: assets/js/system-tools-module.js] — 📌 Tracked in chore/backend-security-hardening
- Deno lint/type-check for the Shopify webhook (`deno lint`, `deno check` or a CI step) as the replacement for ESLint on `supabase/functions/` · Low [Files: supabase/functions/shopify-webhook/index.ts] — 📌 Tracked in chore/webhook-math-test-harness
- A TypeScript lint setup (`typescript-eslint`) for `types/types.ts` and `supabase/functions/**` if the owner prefers one linter; needs a `/dependency_diet` proposal and the owner's yes first · Low [Files: eslint.config.mjs, package.json, types/types.ts] — 📌 Tracked in chore/lint-and-test-hygiene
- `eslint.config.mjs:61-311` · about 250 app function names are hand-listed as "writable" globals to quiet `no-undef`; this hides real undefined-name bugs and drifts as functions are added; replace with a generated list or per-file globals · Med [Files: eslint.config.mjs] — 📌 Tracked in chore/lint-and-test-hygiene
- `eslint.config.mjs:315-321` · `no-redeclare` is switched off and `no-undef` is only a warning, so duplicate or undefined names do not fail the lint run · Low [Files: eslint.config.mjs] — 📌 Tracked in chore/lint-and-test-hygiene
- `.prettierignore` also lists `scripts/` and `supabase/`, so formatting is skipped for those even after they are linted; align the two lists or note why they differ · Low [Files: .prettierignore] — 📌 Tracked in chore/lint-and-test-hygiene
- `tests/comment-sync.test.js:15` · the `sysLog` mock forwards every message to `console.log`, so the passing run is still noisy with `sysLog:` lines that bury real problems; route it to a silent `jest.fn()` and assert on it where needed · Low [Files: tests/comment-sync.test.js] — 📌 Tracked in chore/lint-and-test-hygiene
- The regroom doc (row 12) says this task may also absorb "PF Phase 2's flaky 20,000-order timing test" if PF2 has not fixed it; the test exists (tests/profit-journal.test.js about line 1152) and PF2 already carries this follow-up · Low [Files: tests/] — 📌 Tracked in feat/profit-forensicz-phase-2
- `jest.config.js:5` · `collectCoverage: true` with coverage over every `assets/js` file makes each test run slower and the output longer; consider coverage only on request (`npm run test:coverage`) · Low [Files: jest.config.js, package.json] — 📌 Tracked in chore/lint-and-test-hygiene
