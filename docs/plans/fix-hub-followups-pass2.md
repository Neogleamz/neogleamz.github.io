# Plan: Hub Follow-ups, Batch 2 of 2 (`fix/hub-followups`, base `main`)

Written 2026-12-26 by the implementation planner. It builds on the task's first plan, [fix-hub-followups.md](fix-hub-followups.md), which was not edited. Batch 1 (work-order live-update merge and the stricter stored-rich-text sanitizer) is already built.

While planning, only files were read and **only read-only database queries were run** (SELECT and catalog views). No `.env` file was read.

**Public-repository note.** This batch adds server-side authorization for the Hub's phone links. It is applied and tested; specifics of other hardening items stay in the gitignored private plan `scratch/hub-followups-b2-plan-private.md`, which the owner can read there.

## Goal
The Hub pairs a phone to a Hub screen with a one-time QR link (the PACKERZ camera and the STOCKPILEZ cycle count). This batch adds a server-side authorization check to the Hub's phone links:
- The Hub registers each link with the server before it shows the QR code, and removes it when the screen closes or the code is renewed.
- Hub and phone open the link with server-checked access. If the server refuses, the Hub shows an error and **never falls back** to an unchecked link.
- Two cheap, related message checks ride along (owner questions 5a and 5b below).

## Type
`[Type: security, backend]` with a small `ui` part (the error state text).
- **security kit:** security scout output (0 scanner violations in the target files; the blind-spot checklist found no new sink) is the input; builders that touch security files run on the opus tier; `xss-validator` plus the built-in `/security-review` validate; `node scripts/xss-audit.js` before and after (no new hit).
- **backend kit:** options weighed in the private plan (architecture options table); the chosen schema is one additive migration; rollback SQL drafted before the apply and saved after it; SQL applied during `/bucketlist` with `npx supabase db query --linked -f`; read-only verification.

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only.** One new small table, one small server-side check routine and two server access rules, all scoped to the Hub's own phone-link traffic.
- **SK8Lytz phone app: untouched.** No SK8Lytz phone-app table, row rule, routine, right, edge function, scheduled job or limit is read for change or changed, and no task is logged for any. One shared platform table receives the two new rules; they match only the website's two link name shapes, so they cannot change anything the SK8Lytz phone app does. This is inference from the live rules (the SK8Lytz phone app's own code is not in this repository), so **the owner confirms it first (question 1)**.
- **Shared sign-up path: not touched.** (Plainly: this change does not affect SK8Lytz phone-app sign-ups.)
- Not changed: the project-wide Realtime configuration, the admin check routine, any existing table, rule, trigger, publication or scheduled job.

## Global Constraints
- **Vanilla JS only**, `const` / `let`, no `var` in new code; no new package or CDN library (dependency gate not triggered); Web Bluetooth not touched.
- **Flexbox only**, no `position:absolute` hacks, no negative margins; **48px tap zones**. This batch adds no control and changes no layout.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns; never the ternary fallback; no new `innerHTML` sink. New status and error texts are constant strings set with `textContent`; no database text is rendered. No inline `on...=` handlers (the inline-handler pin in `tests/csp-policy.test.js` must not rise).
- **4-state UX:** see below.
- **UI mutex:** no new database-mutation **button** is added (the link row is written by the screen opening, not by a button), so no new `window.executeWithButtonAction` wrapper is needed; the existing Close, Save and Discard buttons keep their labels and wrappers.
- **Zero-refresh:** after link start or failure the existing status and QR renders re-run without a page reload: cycle count `ccSetPairingStatus`, `ccShowPairingCode`, `ccRenderPairingQr`, `ccShowPairingError`; camera `setCameraRemoteStatus`, `renderCameraPairingQr`; phone pages `updateStatus`.
- **Close buttons:** none added; existing ones say **Close**.
- **RLS implications:** the new table has row security enabled with admin-only rules (same pattern as the other website tables); the two new access rules on the shared platform table are scoped to the Hub's link traffic only and add no catch-all; the new check routine is callable by the logged-out and logged-in roles because the phone is logged out and the rules run as the phone's role. Details in the private plan.
- **Database (HYBRID):** one additive migration, applied during `/bucketlist` after validation; no edge-function deploy; no `supabase db push`; no SQL Editor paste.
- **Wording:** neutral in every tracked file for anything not fixed by this batch.

## Security (XSS and RLS, neutral)
- Scanner baseline: 0 violations in the target files; 2 advisory hits exist outside this task's files and are unchanged.
- Blind-spot checklist on the target files: no new sink is introduced; existing guarded renders are untouched.
- Server side: rule scope is exactly the Hub's two link name shapes; everything else is untouched (proved by a before/after comparison inside the migration, see Database Changes).
- Fail closed: no code path opens an unchecked link after a registration failure or a refused join (pinned by a test).
- Adds server-checked access to the Hub's phone links, with a hard expiry and removal on close. Other items are tracked in the private notes.

## 4-state UX
- **Loading:** the existing "Generating one-time QR code..." status shows while the link is registered; the QR code is drawn only after the server accepted the link.
- **Error (with fallback):** if the server refuses to register the link, or refuses the Hub's or the phone's join, the Hub shows **"Could not start a secure link. Reload the Hub and try again."**; the phone page shows its own secure-link message and asks the user to scan the new QR code. The Close button stays usable. There is deliberately **no fallback to an unchecked link**; the user's fallback is Close, reload, retry.
- **Empty:** no link yet (modal closed) shows the existing placeholder.
- **Success:** the QR code appears, the phone links, and counts and photos flow as before.

## Review Focus (riskiest first)
1. **Fail closed.** No path opens an unchecked link after any failure (registration refused, join refused, engine missing, modal closed during the wait).
2. **The migration's blast radius.** The two new server rules match only the Hub's link names; nothing else changes (before/after comparison inside the migration; dry run first; the SK8Lytz phone app is unaffected).
3. **Live proof that a phone with only the public key can open a registered link, and cannot open an unregistered one,** and that the legacy link form is no longer served. This is checked live before the code ships.
4. **Async start ordering.** Opening the cycle-count modal or camera remote mode, closing it quickly, renewing, and double-clicking never leaves a registered link behind or opens a link for a closed screen.
5. **Message checks on both ends together** (camera phone page and Hub camera messages; save-count bounds): old and new halves must not strand a user without a clear message.

## Implementation approach (summary; specifics in the private plan)
One approach was chosen after weighing three (details and the table in the private plan): **server-checked access using a small website table, one check routine and two access rules; no edge function, no secret, no phone login.** The alternatives were a token-minting edge function (more moving parts, a deploy and a secret) and doing nothing (leaves the hardening item unfinished).

## Files Touched
All website files. `/bucketlist` batch grouping (disjoint file sets per parallel builder; two waves because the engine API is needed by wave 2):

**Wave 1 (parallel)**
| Builder | Files |
|---|---|
| **A** (shared pairing helpers) | `assets/js/pairing-engine.js`, `tests/pairing-engine.test.js` |
| **D1** (database) | `supabase/migrations/<timestamp>_hub_link_authorization.sql`, `tests/phone-link-migration.test.js` (new); scratch-only: the dry-run copy, the rolled-back proof script and the live proof script |

**Wave 2 (parallel)**
| Builder | Files |
|---|---|
| **C1** (cycle-count link) | `assets/js/inventory-module.js`, `tools/remote-scanner.html`, `tests/pairing-cyclecount-wiring.test.js`, `tests/remote-scanner-bridge.test.js` |
| **C2** (camera link) | `assets/js/packerz-module.js`, `tools/remote-capture.html`, `tests/pairing-hub-wiring.test.js`, `tests/remote-capture-messages.test.js` (new) |
| **D2** (source pins) | `tests/pairing-link-authorization.test.js` (new, reads files only) |

**Dispatcher (not a builder)**
- After the real apply: `docs/plans/fix-hub-followups_ROLLBACK.sql` (saved only after a successful apply).
- Separate `chore(ledger)` commit: `tools/SK8Lytz_App_Master_Reference.md` (Database Schemas and the pairing contract; neutral wording until shipped).
- Not committed: `scratch/*` evidence.

Not touched: `assets/js/system-realtime-sync.js` (the app-wide live-update feed stays as is), `index.html` (no new script, no script-order change), `package.json`, `scripts/*`, `.agents/*`, `tools/local-engine.js`, any edge function, the three earlier plans.

## Implementation Steps
Step 0 (dispatcher): `git branch --show-current` is `fix/hub-followups`; `git fetch origin main` and `git merge origin/main` if behind; `npm test` (Batch 1 result: 53 suites / 2352 tests); `npx eslint .`; `node scripts/xss-audit.js > scratch/xss-before-b2.txt`. Implementers never commit; one batch commit after validation. The step-by-step specifics (exact lines, SQL, code changes) are in `scratch/hub-followups-b2-plan-private.md`.

**Builder A, `assets/js/pairing-engine.js` (test-first, `tests/pairing-engine.test.js` exists)**
1. Tests first (red): link name builder and validator; the fixed "open with server-checked access" option; link registration and removal helpers with an injected client (never throw, report ok / not ok); bounded input helpers for the save-count message.
2. Implement the helpers and add them to the frozen export.
3. Verify: `npx jest tests/pairing-engine.test.js --coverage=false`; `npx eslint assets/js/pairing-engine.js`.

**Builder D1, migration (test-first by pinning the SQL text)**
1. `tests/phone-link-migration.test.js` first (red): the file has one transaction; row security on for the new table with an admin-only rule; the check routine runs with a locked-down search path and takes no argument; exact execute rights; exactly two new access rules, each scoped to the link name shapes and calling the check; no catch-all; the file never alters the project-wide setting, publications, schedules or the admin check routine.
2. Write the migration (before-record, objects, self-check; neutral file name above).
3. Verify: `npx jest tests/phone-link-migration.test.js --coverage=false`.
4. **Dispatcher gate between waves:** dry run (a scratch copy of the same file with the final COMMIT replaced by ROLLBACK) via `npx supabase db query --linked -f <scratch copy>`; nothing persists. If the dry run fails on a rights error, **stop and ask the owner** (no workaround).

**Builder C1, cycle count (`inventory-module.js`, `remote-scanner.html`)**
1. Tests first (update the two existing wiring tests): the Hub registers the link before opening it; the channel call carries the server-checked option; a refused registration opens nothing and shows the secure-link error; a refused join before the first success stops the pairing and shows the error; Close, renewal and the phone's Discard remove the link; an in-flight start is cancelled by Close; the phone page opens the link with the option and shows its secure-link message when refused; the save-count message ignores out-of-range quantities and over-long notes; an unknown item selection is ignored.
2. Implement: start becomes asynchronous (returns a Promise of success; callers that ignore the result stay unchanged); stop revokes; subscribe handlers get the refused-join branch; the two input checks.
3. Verify: `npx jest tests/pairing-cyclecount-wiring.test.js tests/remote-scanner-bridge.test.js tests/pairing-engine.test.js --coverage=false`; `npx eslint assets/js/inventory-module.js`.

**Builder C2, camera (`packerz-module.js`, `remote-capture.html`)**
1. Tests first: the same set for the camera Hub and phone page; the Hub adds the device code to every camera message it sends; the phone page ignores Hub control messages that lack its device code.
2. Implement as for C1 (`beginCameraPairing` becomes asynchronous; its three callers chain on the result; `endCameraPairing` revokes; the three direct control sends go through the common sender).
3. Verify: `npx jest tests/pairing-hub-wiring.test.js tests/remote-capture-messages.test.js tests/pairing-engine.test.js --coverage=false`; `npx eslint assets/js/packerz-module.js`.

**Builder D2, `tests/pairing-link-authorization.test.js`**
1. Source pins (neutral names, e.g. "pins server-checked link access", "pins fail-closed link start", "pins link removal on every exit", "leaves the app-wide data feed unchanged").
2. Verify: `npx jest tests/pairing-link-authorization.test.js --coverage=false`.

**Dispatcher after wave 2**
1. Apply the migration for real (see Production Changes), reload the API schema cache, run the read-only verification and the rolled-back and live proofs (private plan, V1 to V5). Save the rollback file.
2. `npm test`, `npx eslint .`, `node scripts/xss-audit.js > scratch/xss-after-b2.txt` (no new hit; manual read of every changed line).
3. Validation swarm in parallel: `xss-validator`, `test-lint-runner`, `test-guide-generator`; the built-in `/security-review`; Claude's read-only browser steps.
4. One code commit (code, tests, migration, rollback), then one `chore(ledger)` commit for the Master Reference.

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **One additive database migration** `supabase/migrations/<timestamp>_hub_link_authorization.sql`: adds a small website table with admin-only row rules, one small server-side check routine, and two server access rules scoped only to the Hub's phone-link traffic. It changes nothing else: not the project-wide Realtime configuration, not the admin check routine, not any existing table, rule, trigger, publication or schedule. It does not affect the SK8Lytz phone app or its sign-ups (you confirm this first, question 1). It is safe for the old code (old Hub tabs keep using the old link form until reloaded). Now applied.
- **How it is applied:** during `/bucketlist`, after validation, with `npx supabase db query --linked -f <file>`; first as a dry run of the same file that is rolled back (nothing persists), then for real; then the API schema cache is reloaded (`NOTIFY pgrst, 'reload schema'`) because a table is added; then read-only verification. Never `supabase db push`, never the SQL Editor.
- **Rollback:** a rollback file is drafted before the apply and saved at `docs/plans/fix-hub-followups_ROLLBACK.sql` once the apply succeeds.
- **Edge-function deploys: none.**
- **Production data writes:** (1) the two proofs: a rolled-back test (nothing persists) and one temporary test link row that is created and then deleted within the same check; (2) in normal use, the Hub writes and removes link rows in the new table (that is the feature).
- **Static push at `/ship-it`:** the website code goes live with the normal push to `main`; the pre-commit hook bumps the version stamp. After shipping, **reload every open Hub tab** (and scan the new QR code on the phone) once: old tabs and new phone pages cannot see each other by design.

## UI Topology
**None.** No button, modal or element is added, removed or moved; only existing status lines show a new error text. No Mermaid blueprint change is needed.

## Database Changes
- **Website objects only:** one new small table (row security enabled, admin-only rules; the new-table rule from CLAUDE.md is met), one small check routine, two access rules on the shared platform table that match only the Hub's link name shapes. SK8Lytz phone-app objects: none touched (confirmed first by the owner, question 1).
- **No** change to the project-wide Realtime configuration, the admin check routine, any existing rule, publication or scheduled job. The migration compares these before and after and cancels itself on any difference.
- **Migration:** `supabase/migrations/<timestamp>_hub_link_authorization.sql` (one transaction, before-record, self-check).
- **Rollback:** `docs/plans/fix-hub-followups_ROLLBACK.sql` (draft in the private plan, saved after the apply).
- **Master Reference:** the `## Database Schemas` section and the pairing contract are updated in a separate `chore(ledger)` commit after the apply (required by CLAUDE.md § Database changes & deploys).
- **Plain-English rights note:** the check routine must be callable by the logged-out role because the phone has only the public key and the server evaluates the rule as the phone's role; the routine takes no input, so it cannot be used as a lookup.

## Test Plan
**Automated (new or updated files red first, then green)**
- `npx jest tests/pairing-engine.test.js tests/phone-link-migration.test.js tests/pairing-cyclecount-wiring.test.js tests/pairing-hub-wiring.test.js tests/remote-scanner-bridge.test.js tests/remote-capture-messages.test.js tests/pairing-link-authorization.test.js tests/realtime-sync.test.js tests/csp-policy.test.js --coverage=false`
- `npm test` and `npx eslint .` clean (compare with Step 0); XSS scanner no new hit.

**Claude, read-only (Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials or mutates)**
1. [READ-ONLY] Database after apply: the new table exists with row security on and the expected rules; exactly the two new access rules exist; counts of publications, scheduled jobs and the admin check routine's rights unchanged.
2. [READ-ONLY] Console on the Hub: the pairing helper exposes the new helpers; no script error on load.

## Manual Testing Guide (skeleton; the test-guide generator fills the final version)
**Cycle count link [WRITES DB: link rows]**
1. Open **STOCKPILEZ -> Cycle Counts** (the audit modal). Expect "Generating one-time QR code...", then the QR code and "Waiting for phone to scan...".
2. Scan with the phone. Expect the phone to reach "Bridge Connected" and the Hub to show the phone linked. Select an item, enter a count, save: the Hub records it as before.
3. Click **Close** on the modal, reopen: a new QR code is shown; the old phone page shows a disconnected or ended state.
**Camera link [WRITES DB: link rows, photos]**
1. Open **PACKERZ**, the SOP photo camera, and click **REMOTE MOBILE**. Expect the QR code. Scan, take a photo: it stages on the Hub. Use Save and Close, then Close, and repeat once.
**Error and edge cases**
1. Open a Hub tab from before the update next to a new phone page: they do not see each other (expected). Reload the Hub tab and rescan: works.
2. Open the modal, close it immediately, reopen: exactly one working QR code, no error.
3. Scan an old, already-closed QR code on the phone: the phone shows its secure-link message and does not connect.
**Regression checks:** the app-wide live updates (the green/red sync indicator), cycle-count history, PACKERZ photo upload and the SOP media picker.

## Out-of-scope findings
Single leftovers list for this plan (every item passes the threshold or is listed as below threshold). Format: `<item> [Files: ...] -> <tag>`.
- Hardening item A (details in private notes) -> 📌 Tracked in fix/hub-followups-2
- Hardening item B (details in private notes) -> 📌 Tracked in fix/hub-followups-2
- Hardening item C (details in private notes) -> 📌 Tracked in fix/hub-followups-2
- Several minor items below threshold (details in private notes) -> 🚫 No task: below threshold

## Follow-ups
- The Hub could not open a link in the browser walkthrough because the channel option object was shared and locked; each channel call now gets a fresh copy, with tests that mimic the client library -> ✅ Fixed (85f888d)
- Hardening items A and B above -> 📌 Tracked in fix/hub-followups-2
- Hardening item C above -> 📌 Tracked in fix/hub-followups-2
- Several minor items below threshold from the scout, builders and test-guide writer (details in private notes) -> 🚫 No task: below threshold
- A Hub tab closed without Close leaves its link until the next registration clears links older than 24 hours (the link already stops working after 4 h 10 min) -> 🚫 No task: by design
- A first connect that times out on a slow phone network shows the secure-link message; the user rescans -> 🚫 No task: by design
- One-off owner action (details given in session) -> 🚫 No task: one-off owner action

## Walkthrough evidence
- Live link checks after the apply: 25 of 25 database cases and 6 of 6 connection cases passed (registered link joins and exchanges messages; unregistered, expired and unrelated links are refused; old-style and new-style links do not see each other).
- Browser walkthrough (127.0.0.1:5500, 1280 and 390 px): the cycle-count and camera QR codes draw only after the link is registered, the checked link reports SUBSCRIBED, Close and Discard remove the link, all database requests returned 2xx, and the only console error is the expected local reload script.

## Owner questions (numbered, default first)
1. **SK8Lytz phone app check.** Please confirm the SK8Lytz phone app does not use the Hub's two phone-link name shapes and does not use checked (private) links. I cannot see its code from this repository. A read-only check of the shared table's current rules showed nothing that conflicts with the two new scoped rules, but that is inference. **Default: you (or the phone-app project) confirm "no" before the migration is applied.**
2. **If the database refuses to create the shared-table rules** (a rights limit on that platform table): **default: stop and ask; no workaround.** The alternative design (a token-issuing edge function) would be a new plan.
3. **Server-side link lifetime.** **Default: one expiry (about 4 hours 10 minutes after creation, set by the server); the Hub removes the link on Close, renewal and stop.** Alternative: short until the phone connects, then extended.
4. **Old leftover links.** **Default: the Hub deletes links older than 24 hours when it creates a new one (no scheduled job).** Alternative: leave them (they are inert).
5. **Extra checks riding along.** (a) The camera phone page ignores Hub control messages without its device code, and the Hub adds the code to all its camera messages: **default include.** (b) Bounds on the cycle-count save message and refusal of unknown items: **default include.** (c) Other hardening items are handled separately (private notes): **default not in this batch.**
6. **Rollout.** **Default: after `/ship-it` you reload every open Hub tab and rescan the QR code once.**
7. **If the live proof showed the phone pages needed a different public token:** **default: switch and re-run the proof.** (The live proof passed; not needed.)
8. **Announcement.** "Batch 2 of 2". **Default: yes.**

## Roadmap
- **Batch 2 of 2 (this plan):** the link-pairing hardening item. -> ✅ Fixed (85f888d)
- After the batch: `/ship-it`, then `/release`; the Master Reference gets the schema and pairing-contract notes in a `chore(ledger)` commit. -> 🚫 No task: by design
- Out-of-scope items above moved as follow-up tokens to the new task -> 📌 Tracked in fix/hub-followups-2

## Type (kits)
`[Type: security]` (security kit), `[Type: backend]` (backend kit), with a small `[Type: ui]` part (error-state text only).
