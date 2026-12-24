# Plan: NEXUZ Backup Export and Webhook Screen Fixes (6 items from the Follow-up Inbox)

**Task:** `fix/nexuz-backup-and-webhook-ui`  **Type:** ui, bug
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening-pass3.md` (where the broken export was found), `docs/plans/chore-lint-and-test-hygiene.md` (owns the "backup service called on every page load" item, see Out-of-scope findings).
**Written:** 2026-12-24 by the implementation planner. Source: 6 Follow-up Inbox bullets logged by `/wind-down` on 2026-12-24 (a 7th bullet, the page-load call to the local backup service, was dropped from this task at the coordinator's request because `chore/lint-and-test-hygiene` already tracks it).
**Live checks:** only read-only queries were run (SELECT on `pg_class`, `information_schema`, `pg_proc`, plus one row count and date range for each of the two tables). No INSERT/UPDATE/DELETE/DDL. No `.env` file was read.

## Goal / Architecture
Fix six small but visible problems on the NEXUZ screens so the owner can back up the database again and the Webhook Events Log follows the house UI rules.

| # | Problem | Fix in one line |
|---|---|---|
| 1 | NEXUZ → BRAINZ → EXPORT BACKUP (XLSX) refuses to run ("Unhandled active tables found: crash_telemetry, spot_sessions"). | Add both tables to the ignore list (decision below), keep the safety check, add a test that pins it. |
| 2 | A refused export shows only "Export Error" in a status bar that is in a different card, and the real reason is lost. | Show the reason in a message line directly under the export button; drop the blocking `alert()`. |
| 3 | The Backup & Restore button column is a fixed 220px wide. | Responsive width (`clamp()` with `%`), allowed to shrink. |
| 4 | The Webhook Events Log top close button reads "✕ CLOSE". | Plain word "Close", still red (`btn-red`), 48px tap zone. |
| 5 | Replaying a webhook uses a blocking `alert()` for success. | Show the result in a status line inside the Webhook Events Log (the main status bar is hidden behind that full-screen modal). |
| 6 | Sandbox mode points the app at `http://127.0.0.1:54321`, which the Content-Security-Policy blocks, so entering sandbox mode breaks the app. | **Owner question.** Default: allow that one local address in `connect-src` (and pin it in the test). Alternative: remove the sandbox feature (bigger, own task). |

### Item 1 decision, per table (live read-only check, 2026-12-24)
Both tables are the only two public tables on neither list (checked by comparing every live public table with the two lists in `system-tools-module.js`; nothing else is missing).
- **`crash_telemetry`**: crash reports sent by the mobile SK8Lytz app. 21 rows (2026-06-17 to 2026-07-01), 200 kB, RLS on, `user_id` and `resolved_by` point at `auth.users`. Columns include stack traces, breadcrumbs and device environment state. This is app telemetry, not Neogleamz business data, and it sits next to `telemetry_errors` and `telemetry_snapshots`, which are already ignored. It cannot be restored from the Hub either (the restore path writes only tables in `APP_TABLES`, and these rows point at user accounts). **Decision: ignore.** The "FULL SQL BACKUP" path already includes it (see sibling check).
- **`spot_sessions`**: opening-hours rows for skate spots (mobile app). 0 rows, 32 kB, RLS on, points at `skate_spots`, which is already ignored. **Decision: ignore** (same family as `skate_spots`; nothing to back up today).
- Plain English: "ignore" only means the XLSX export skips them. It does not delete or change any data. If the owner wants crash reports in the spreadsheet anyway, that needs a restore mapping too and is a separate request (Owner Question 2).

### Sibling check (other backup paths, same gap?)
- **FULL SQL BACKUP / SQL RESTORE** (`executeSqlBackup`, `executeSqlRestore` → `tools/local-engine.js` lines 127-141): runs `supabase db dump` (and `--data-only`); it has **no table list at all**, so no gap. It already contains both tables.
- **XLSX restore** (`handleFileSelect`, `commitLiveRestore`, `system-tools-module.js:1691-1823`): uses `APP_TABLES` only. It has no completeness guard; a sheet whose name matches nothing is skipped silently (line 1800 `if (tableName)`). Not the same bug (it cannot refuse to run); logged below.
- `scripts/rewrite-arrays.js` keeps its own older copy of both lists and a regex that rewrites the two arrays if someone runs it. Logged below; not touched.
- `.agents/empirical_challenger/*` has frozen test copies of the lists (legacy archive, never edited).

## Type
`[Type: ui, bug]` kits: **ui** (Flexbox, 48px tap zones, Close wording, 4-state UX, button progress labels, zero-refresh, test guide naming exact Hub tab and button) and **bug** (root cause, a regression test that fails first, no unrelated changes; Boy Scout rule is off). No backend work: no SQL, no edge function.

## Global Constraints
Follow CLAUDE.md as written; the parts that matter here:
- **§ Hard constraints:** vanilla JS only, no `var` in new code (`const`/`let`), Web Bluetooth not touched, Flexbox with `vh`/`vw`/`%`/`calc`/`clamp` and no `position:absolute` or negative margins, no new package or CDN library (dependency gate: none needed).
- **§ DOM security:** every new message is set with `textContent` or the existing `setModuleStatus()` helper (it uses `innerText`). The export message contains table names that come from the database, so no `innerHTML` for it. Any HTML string uses the allowed direct `window.safeHTML(x)` form only (never the ternary). New markup in `index.html` is static (no `onclick`/`onchange`; the existing `data-click` tokens are untouched). Run `node scripts/xss-audit.js` before and after; output must be unchanged.
- **§ Coding preferences:**
  - **4-state UX** for the two new message lines: Loading (button label `⏳ EXPORTING...`; replay button `Executing...`), Error (red `mod-error` text with the reason), Empty (line hidden when idle), Success (green `mod-success` text, then cleared).
  - **UI mutex:** `btnExportBackup` and `btnManuallyRunWebhook` already run through `executeWithButtonAction`; both stay wrapped. The export button's labels today are `⏳ EXPORTING...` → `✅ EXPORTED!`; keep them (the helper shows `❌ ERROR: …` itself on failure, but resets the button after 1 second, which is why a separate message line is needed).
  - **Zero-refresh:** nothing new is written to the database by items 1-4. Item 5 keeps the existing re-invoke after a replay: `window.fetchWebhookLogs({ silent: true })` (which re-renders the log table) and `window.loadData(true)`. Re-invoked render functions for the rest: none.
- **§ UI design standards:** the word **Close** (red, `btn-red`), never "X"/"✕"/"&times;"; Save → Saving... → Saved! style progress on action buttons; clear bounding boxes on buttons; 48px minimum tap zones (`min-height:48px` on the Close button; other touched buttons keep their current size, listed under Out-of-scope).
- **RLS:** no policy change. The export still calls `get_active_schema_tables()`, which is admin-only (2026-12-24 hardening); a non-admin gets a clear "admin account needed" message instead of a bare "Export Error" (item 2). RLS stays the only data boundary.
- **Staging:** browser checks run on the owner's local Live Server `http://127.0.0.1:5500` on the task branch, not the live site. Claude never types credentials. Never stop port 5500.
- **Ledger/Master Reference edits** go in a separate `chore(ledger)` commit.

## Files Touched (exact)
Grouping for `/bucketlist`: three disjoint implementers, joined by two agreed element ids (`exportBackupMsg`, `webhookReplayMsg`). If the dispatcher prefers one implementer, that is also fine; the edits are small.

**Agent A (index.html and the CSP test)**
- `index.html`
  - ~3095: the Backup & Restore left column width (item 3).
  - ~3096-3097: new `<div id="exportBackupMsg">` under the two backup buttons (item 2).
  - ~7587: top Close button text and tap zone (item 4).
  - ~7610-7611: new `<div id="webhookReplayMsg">` in the modal footer next to **Manually Run Selected** (item 5).
  - ~10 (CSP meta line) **only if Owner Question 1 = "sandbox still used"** (item 6, default): add two loopback sources. Nothing else on that line changes.
- `tests/csp-policy.test.js` (only with the same condition: pin the two new sources; see item 6)

**Agent B (export logic)**
- `assets/js/system-tools-module.js` (the ignore list near 1495-1497; `executeExport` near 1628-1676. The load-time backup-service call at 1523-1525 is **not** touched: it belongs to `chore/lint-and-test-hygiene`)
- `tests/backup-schema.test.js`

**Agent C (webhook replay)**
- `assets/js/sales-module.js` (`click_manuallyRunWebhook`, ~3047-3111)
- `tests/nexuz-ui-guards.test.js` (new; reads `index.html`, `system-tools-module.js` and `sales-module.js` as text; run after A, B and C are all in)

**After validation, in a separate `chore(ledger)` commit (not a code agent)**
- `tools/SK8Lytz_App_Master_Reference.md` (Mermaid blueprint around lines 188-194 plus a new Webhook Events Log node; line ~637 Backup & Restore card note; line ~755 CSP bullet if item 6 default)

Scratch only (gitignored): `scratch/xss-before.txt`, `scratch/xss-after.txt`.
Not touched: `supabase/*`, `package.json`, `tools/local-engine.js`, `scripts/rewrite-arrays.js`, `.agents/*`, the baseline plans.
Merge note: `chore/lint-and-test-hygiene` also edits `system-tools-module.js` (lines 1523-1525) and a different test. The hunks do not overlap; whichever branch ships second does a normal `git merge origin/main` first.

## Approach (ordered steps; verify commands included)
Test-first is **not required** here (no `*-engine.js` file is touched), but write the tests of items 1, 2 and 5 before the code anyway because they are cheap and each one proves its fix.

### Step 0. Branch and baseline
- `git branch --show-current` must be the task branch; `npm test` once and note the pass count; `node scripts/xss-audit.js > scratch/xss-before.txt`.

### Item 1. Make the export run again (Agent B, `system-tools-module.js`)
- **B1 (test first)** in `tests/backup-schema.test.js`: add a case where the table-list function returns `crash_telemetry`, `spot_sessions` and two real app tables; expect `XLSX.writeFile` called, no `alert`, no `FATAL` log, and `supabaseClient.from` **not** called for either new table. Verify red: `npx jest tests/backup-schema.test.js` fails on the new case.
- **B2** add `'crash_telemetry'` and `'spot_sessions'` to `IGNORED_TABLES` (line 1496), next to the other app-telemetry entries. Do **not** change the guard logic: the guard stays strict so a future unknown table still stops the export (that is its job).
- **B3** add a pin test in the same file (reads the module source): no table name appears in both `APP_TABLES` and `IGNORED_TABLES`; both new names are in `IGNORED_TABLES`. The existing test's comment that calls `label_designs` "in IGNORED_TABLES" is wrong (it is in `APP_TABLES`); fix the comment only.
- Verify: `npx jest tests/backup-schema.test.js` green.

### Item 2. Show the reason next to the button (Agent A markup, Agent B logic)
- **A**: directly under `btnExportBackup` (`index.html` ~3096) add one static line: `<div id="exportBackupMsg" class="mod-status" style="display:none; text-align:left; margin-top:0; width:100%; box-sizing:border-box;" role="status"></div>`. It lives in the same column as the button, so it is seen where the click happened (the existing `statusMaster` bar is in the Force Recalculation card, a different card).
- **B** in `executeExport`:
  - At the start clear and hide the line (Empty state); on success show "Backup downloaded." (`mod-success`) and clear it after 4 seconds (matches the current 3-second reset of the status bar).
  - Replace the blocking `alert(msg)` at line 1642 with the message line. Keep the technical text for `sysLog` and keep the thrown error so `executeWithButtonAction` still sets its error label.
  - Reason text in plain English: for unknown tables, "Export stopped: the database has tables the backup does not know about (a, b). Add them to the backup list or ignore list, then try again." For the admin-only function being refused (error code `42501` or message containing `admin role required`): "Export needs an admin account." For any other failure: "Export failed: " plus `e.message`.
  - Show it with the existing `setModuleStatus('exportBackupMsg', text, 'mod-error')` helper (line 10, uses `innerText`, so database table names are never parsed as HTML). Keep the existing `setMasterStatus("Export Error", "mod-error")` call so the status bar behaves as before.
- **B tests** (in `tests/backup-schema.test.js`): the existing first case currently expects `alert` to have been called; change it to expect `alert` **not** called and the message element's text to contain `dummy_unknown_table` with class `mod-error`. Add: admin-refused error → "admin account" text; success → "Backup downloaded." The test creates the `exportBackupMsg` element in jsdom.
- Verify: `npx jest tests/backup-schema.test.js` green; `node scripts/xss-audit.js` unchanged.

### Item 3. Responsive column (Agent A, `index.html` ~3095)
- Change only `flex:0 0 220px` on the Backup & Restore left column to `flex:0 1 clamp(200px, 30%, 300px); min-width:0;` and add `flex-wrap:wrap` to its parent row (the `display:flex; gap:15px; flex-grow:1;` div at ~3094) so on a narrow screen the vault trace terminal drops below the buttons instead of squeezing them. Keep the right pane `flex:1` with a `min-width` of `min(100%, 240px)`.
- Do not touch the sibling columns (Force Recalculation 220px at ~3148, Local Engine 250px at ~3174): logged below.
- Verify: `tests/nexuz-ui-guards.test.js` (C) asserts the Backup & Restore card block no longer contains `flex:0 0 220px`; browser check at 1440px, 1024px and 390px wide (read-only).

### Item 4. Close button wording (Agent A, `index.html` ~7587)
- Change the text `✕ CLOSE` to `Close`, keep `class="btn-red"` and `data-click="click_closeWebhooksModal"`, and add `min-height:48px` to its inline style. Do not remove the second Close button in the modal footer (~7625); both stay.
- Verify: the C test asserts the whole `webhooksModal` block has no `✕`, `×` or `&times;` and that both close buttons read exactly `Close` and carry `btn-red`.

### Item 5. Replay result inside the modal (Agent A markup, Agent C logic)
- **A**: in the `webhooksModal` footer (~7610) next to the **Manually Run Selected** button add `<div id="webhookReplayMsg" class="mod-status" style="display:none; text-align:left; margin-top:0;" role="status"></div>`. Reason for a new line instead of the main status bar: the modal is full-screen (`z-index:10010`), so the `statusMaster` bar behind it cannot be seen.
- **C** in `click_manuallyRunWebhook` (`sales-module.js`):
  - Replace the success `alert("Webhook replayed successfully!")` (line 3086) with a green line in `webhookReplayMsg` ("Replayed event <id>."), cleared after 4 seconds. Keep `setMasterStatus("Replay Success!")` and `sysLog`.
  - Do the same for the two other `alert()` calls in this function (the "select an event" prompt at 3052 and the failure at 3095): the same screen and the same feature, and leaving one blocking dialog next to two fixed ones would be inconsistent (Owner Question 3). The failure line is red and keeps the existing `throw err` and the `finally` reset.
  - Keep the in-flight lock (`manualWebhookInFlight`), the `executeWithButtonAction` wrapper (`Executing...` → `✅ Replayed`), and the zero-refresh calls `window.fetchWebhookLogs({ silent: true })` and `window.loadData(true)`.
  - Set text only with `textContent` (the event id comes from the database).
- Verify: C test asserts the body of `click_manuallyRunWebhook` contains no `alert(` and references `webhookReplayMsg`; `node scripts/xss-audit.js` unchanged.

### Item 6. Sandbox address vs the browser rule list (Agent A, owner decision first)
Facts: `index.html:4759-4761` points the app at `http://127.0.0.1:54321` when the local flag `neogleamz_sandbox_mode` is on (set by NEXUZ → BRAINZ → ENTER SANDBOX MODE). The policy on line 10 does not list that address (a CHANGELOG entry records that the local sandbox addresses were deliberately stripped from the production policy at some earlier point) and the CSP test has no entry for them, so in sandbox mode every database call is blocked. Realtime would also need the `ws://` form.
- **Default (A): keep sandbox mode.** Add exactly `http://127.0.0.1:54321` and `ws://127.0.0.1:54321` to `connect-src` (loopback only: it can reach only the visitor's own machine, so nothing external is allowed). In `tests/csp-policy.test.js` add `EXPECT_LOCAL_SANDBOX = true` with the same comment style as `EXPECT_LOCAL_ENGINE`, two named constants, and a pin that both are present and that `connect-src` is otherwise unchanged. Update the rule self-test "good" policy string so it includes them. No other directive changes; still no `upgrade-insecure-requests`.
- **Alternative (B): remove the sandbox feature.** Remove the `neogleamz_sandbox_mode` branch at `index.html:4759-4773`, the toggle (`toggleSandboxMode`, its delegator token, `btnToggleSandboxMode`), the flag checks in `system-tools-module.js` (~2938-2958), Chaos Monkey (`btnChaosMonkey`), "TO SANDBOX" restore and "DUMP & START SANDBOX". That removes buttons (Mermaid and Master Reference edits) and a QA tool; it is large, so it would be its own task and is **not** in this plan unless the owner picks it.
- Verify (A): `npx jest tests/csp-policy.test.js` green (it also proves every literal `fetch()` origin is allowed); browser check on the Live Server: ENTER SANDBOX MODE then reload shows **no** "Refused to connect" policy message for `127.0.0.1:54321` (a connection-refused error is expected if no local database is running, and is not a policy block); then EXIT SANDBOX MODE. Read-only: nothing is written.

### Step Z. Whole-suite checks
- `npm test` (all pass; one new suite), `npx eslint .` (no new warnings in touched files), `node scripts/xss-audit.js > scratch/xss-after.txt` and compare with `scratch/xss-before.txt` (identical).
- Implementers never commit; the dispatcher makes one batch commit after the validation swarm, then a separate `chore(ledger)` commit for the Master Reference.

### Rollback (one line)
Code only: `git restore` the files on the branch, or after shipping `git revert <batch commit>` on a `fix/` branch and `/ship-it`. There is no database or deploy step to undo.

## Test Plan
**Automated (in `npm test`)**
- `tests/backup-schema.test.js` (changed + new cases): both new tables are skipped by the export and no sheet is requested for them (item 1); an unknown table still aborts the export and still writes no file (guard intact); the reason appears in `#exportBackupMsg` as red text and no `alert` is shown (item 2); admin-refused wording; success wording; no table in both lists.
- `tests/nexuz-ui-guards.test.js` (new): no fixed 220px column in the Backup & Restore card (item 3); both Webhook Events Log close buttons read `Close` with `btn-red` and no `✕`/`×`/`&times;` (item 4); the replay function has no `alert(` and uses `webhookReplayMsg` (item 5).
- `tests/csp-policy.test.js` (item 6 default): the two loopback sources are present, nothing else widened, literal `fetch()` origins still allowed.
- Run: `npx jest tests/backup-schema.test.js tests/nexuz-ui-guards.test.js tests/csp-policy.test.js`, then `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.

**Browser, run by Claude on `http://127.0.0.1:5500` (READ-ONLY; owner logs in first; Claude never types the password)**
1. NEXUZ → BRAINZ → ☁️ Backup & Restore: resize to 1440, 1024 and 390 wide; the button column shrinks and wraps, nothing overflows (item 3).
2. Click **⬇️ EXPORT BACKUP (XLSX)** (reads tables, downloads a file, writes nothing): the file downloads, the line under the button says "Backup downloaded." and then clears (items 1 and 2). If the owner is not an admin the line reads "Export needs an admin account."
3. NEXUZ → BRAINZ → Webhooks Manager card → **OPEN MANAGER**: the top-right button reads **Close** (red, at least 48px tall); both Close buttons close the modal (item 4).
4. In the same modal press **Manually Run Selected** with nothing selected: the message appears in the modal footer, no pop-up (item 5, read-only path).
5. Item 6 default only: ENTER SANDBOX MODE, reload, read the console for a policy block on `127.0.0.1:54321`, then EXIT SANDBOX MODE.

**Owner only [WRITES DB]**
- **Manually Run Selected** on one processed event (it re-runs the order ingest for that event): green "Replayed" line in the modal, no pop-up, the log table refreshes by itself (item 5). Owner decides if and when.

## Database Changes
None. No table, column, policy, grant, function or view is added or changed; no rollback SQL; no `## Database Schemas` update. The two table decisions in item 1 are code-only (the XLSX export skips them); no data is written or deleted.

## Deploys & Owner Approvals
Your "proceed" approves all of the following, once:
- **No SQL, no edge function deploy, no production data write.** The changes are front-end files only; they reach the public site through the normal `/ship-it` merge to `main`.
- Browser checks use the owner's local copy; the export check downloads a file and writes nothing; the replay check is owner-run and optional.
- Decisions that default if you say "defaults": both new tables are ignored by the XLSX export; sandbox mode is kept and its local address allowed in the browser rule list (Owner Questions below).

## UI Topology
Mermaid blueprint edits in `tools/SK8Lytz_App_Master_Reference.md` (separate `chore(ledger)` commit, same task):
- Node `BrainzExport[Export DB Vault Backup<br>Btn: EXPORT BACKUP]` (~line 189): add the new message element, e.g. `BrainzExportMsg[Export message line<br>DOM: exportBackupMsg]`, linked from it. No button added, removed or moved.
- Add the Webhook Events Log, which the blueprint does not list yet: `NX_Brainz --> WebhooksModal[Webhook Events Log Modal<br>DOM: webhooksModal<br>Btn: OPEN MANAGER]`, with children `Btn: Close` (top, relabelled from "✕ CLOSE"), `Btn: Close` (bottom), `Btn: Manually Run Selected` and the new `DOM: webhookReplayMsg` status line.
- Item 3 and the wording/behaviour changes need no node. Item 6 default needs none; Alternative B would remove the sandbox buttons (not in this plan).
- Also update the prose in the Master Reference: line ~637 (a refused export now shows the reason under the button) and, for item 6 default, the CSP bullet at ~755 (two loopback sandbox sources).

## Review Focus (riskiest first)
1. **Weakening the table guard by accident.** The fix must only add two names to the ignore list. Check that the guard still aborts on an unknown table and still writes no file, and that nobody makes the check "warn and continue".
2. **Showing database text safely.** The export message contains table names and the replay message an event id, both from the database. Check they go through `setModuleStatus`/`textContent`, never `innerHTML`, and that `node scripts/xss-audit.js` output is unchanged.
3. **Replay flow still locked and refreshing.** Replacing the three `alert()` calls must not drop the in-flight lock, the `executeWithButtonAction` wrapper, the `throw err` or the table refresh (`fetchWebhookLogs`, `loadData`). The message must be visible inside the full-screen modal.
4. **Item 6 loosens the browser rule list for a dev feature.** It re-adds addresses that were stripped from the production policy before, so check it adds only the two loopback sources, the test pins them, and no external host or wildcard sneaks in. If the owner says sandbox is dead, switch to the alternative instead of adding the sources.
5. **Layout and tap zones.** The responsive column must not squeeze the SQL RESTORE and IMPORT blocks at narrow widths or push the terminal off screen; the Close button must be at least 48px tall and still red.

## Out-of-scope findings
This is the plan's single leftovers list. Suggested tags follow the arrow (the caller applies them).
- `assets/js/system-tools-module.js:1523-1525` · the Hub calls the local backup service on every page load, logging a connection-refused error when the engine is off (dropped from this task at the coordinator's request) [Files: assets/js/system-tools-module.js] → pending (suggested: 📌 Tracked in chore/lint-and-test-hygiene, already logged there as the load-time backup-service call guard)
- `index.html:3148` and `index.html:3174` · the Force Recalculation column (220px) and the Local Engine column (250px) also use fixed widths; same pattern as item 3 · Low [Files: index.html] → pending (suggested: 📥 Logged to Inbox)
- `assets/js/system-tools-module.js:1788-1800` · the XLSX restore silently skips any sheet whose name matches no known table, with no warning to the user · Low [Files: assets/js/system-tools-module.js] → pending (suggested: 📥 Logged to Inbox)
- `scripts/rewrite-arrays.js:44-50` · the old generator keeps its own copy of both table lists and would overwrite the live arrays with stale ones if it is ever run again; retire it or make it read the live lists · Low [Files: scripts/rewrite-arrays.js] → pending (suggested: 📥 Logged to Inbox)
- `assets/js/system-tools-module.js:1570,1575,1578,1582,1751` · the SQL restore and XLSX restore paths still use blocking `alert()`/`confirm()` dialogs (the confirms guard destructive actions, so replace them with an in-page confirm modal that has a Close button, not just a message line) · Low [Files: assets/js/system-tools-module.js] → pending (suggested: 📥 Logged to Inbox)
- the Hub backup test mocks the table-list function, so the admin-only rule has no coverage; this task adds a client-side test for the refused case only (the database-side rule is covered by `tests/function-access-migration.test.js`) · Low [Files: tests/backup-schema.test.js] → pending (suggested: 📌 Tracked in chore/lint-and-test-hygiene, already carries this token; mention the partial coverage)
- If the owner chooses sandbox Alternative B, removing sandbox mode, Chaos Monkey, "TO SANDBOX" restore and "DUMP & START SANDBOX" is its own task [Files: index.html, assets/js/system-tools-module.js, assets/js/system-event-delegator.js, tools/inject-sandbox.js] → pending (only created if the owner picks B; suggested: 📥 Logged to Inbox)

**Ledger routing (/wind-down 2026-12-24):**
- Page-load call to the local backup service → 📌 Tracked in chore/lint-and-test-hygiene
- Other fixed-width columns, restore skipping unknown sheets, stale generator script, restore alert/confirm dialogs, sandbox removal if unused → 📥 Logged to fix/nexuz-backup-and-webhook-ui (tokens on this task)
- Admin-only rule of the table-list function has no automated coverage → 📌 Tracked in chore/lint-and-test-hygiene

## Owner Questions (defaults apply if you just say "defaults")
1. **Is sandbox mode (NEXUZ → BRAINZ → ENTER SANDBOX MODE, the local test database on port 54321) still used?** Default: yes, keep it and allow that local address in the browser rule list. If no, say so: the removal becomes its own task and item 6 is dropped from this one.
2. **Back up `crash_telemetry` and `spot_sessions` in the spreadsheet, or skip them?** Default: skip both (mobile app data, already covered by FULL SQL BACKUP, and the spreadsheet cannot restore them). If you want crash reports in the spreadsheet, that is a separate request.
3. **Replay messages:** show errors and the "nothing selected" prompt in the modal line too (default: yes), or keep pop-ups for those two?
