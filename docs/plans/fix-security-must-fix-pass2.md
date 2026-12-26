# Plan: Security Must-Fix, Batch 2 of 2 (`fix/security-must-fix`, pass 2)

Written 2026-12-24 by the implementation planner. It builds on the baseline plan [fix-security-must-fix.md](fix-security-must-fix.md) and the Batch 1 plan [fix-security-must-fix-pass1.md](fix-security-must-fix-pass1.md) (neither is edited), and on the [ledger consolidation ADR](../architecture/ledger-consolidation-2026-12-25.md). While planning, only read-only work was done: files were read and a few read-only database queries (SELECT only) were run. Nothing was written to the database or to any file other than this plan.

**Public-repo note:** this plan is committed. It describes the two items of this batch (S1 and S3) by category and fix only: "session handling in the Hub-to-phone pairing tools" and "input handling in the local service". Exact locations, what was exposed and how stay in the owner session's private notes (`scratch/`, gitignored). Names of files this batch changes appear in `## Files Touched`. The plan is pushed only together with the fix, at `/ship-it`.

## Goal
Finish the Security Must-Fix task with its two code items. No database change.
- **S1 (session handling in the Hub-to-phone pairing tools).** Both pairing tools (the packing-camera pairing in PACKERZ and the cycle-count pairing in STOCKPILEZ) and both phone pages get the same fix, per Option A of the baseline plan: every pairing creates a fresh random 128-bit, single-claim, short-lived pairing id. It is shown only inside the QR code, is never derived from account data and never leaves the browser (the QR is drawn locally). Each phone page is given only what it strictly needs. A pairing channel exists only while its pairing screen is open.
- **S3 (input handling in the local service).** The local backup service (`tools/local-engine.js`) is hardened: exact-match origin and host allowlists, a strict filename allowlist, request validation before anything runs, command arguments passed as separate values. The caller search found live callers for every request the service offers (see Approach), so "remove" is not possible and the plan hardens.

## Type
`[Type: security, backend, ui-light]` — security kit (XSS scan, neutral wording, no new dependency), backend kit (read-only live check, Master Reference update) and a light UI kit (pairing screens: copy, status texts and the 4-state behaviour; no button or modal is added, removed or moved).

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only.** The Hub files, the two pairing pages under `tools/` (website pages, not the SK8Lytz phone app), and the local service script.
- **SK8Lytz phone app:** not touched. No table, row rule, routine, right, edge function, scheduled job or limit is changed; this batch has no database change at all.
- **Sign-up path:** not touched. Nothing here changes how any account is created or signs in.
- **Edge functions:** none touched, none deployed.

## Global Constraints
All of CLAUDE.md applies. The ones that bite here:
- **Vanilla JS only**, no `var` in new code, no new npm package or CDN library (dependency gate). QR codes use the QR library already loaded in `index.html` (exact version, integrity hash). The pairing pages' library tags are pinned to the same exact versions and integrity hashes the Hub already uses (no new library).
- **Web Bluetooth:** not applicable (no Bluetooth code touched).
- **Flexbox only**, no `position:absolute` structural hacks, no negative margins, 48px minimum tap zones: only text and status changes on existing elements; no layout change.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns; never the ternary fallback. Status texts and anything that comes from a phone message or the local service are written with `textContent` or built with `createElement`. `node scripts/xss-audit.js` is run before and after (expected: no new hit). The pairing pages are advisory-scanned; the plan adds no `innerHTML` with dynamic data there.
- **4-state UX, UI mutex, zero-refresh:** see the three sections below.
- **Close buttons:** keep the word "Close" on every existing Close button (Hub: "CLOSE Discard & Back"; capture page: "Close Portal" and the thumbnail "CLOSE"). No "X" glyph is added.
- **RLS implications:** none for the database (no change). The one new moving part (one-file upload permissions for the capture page) is issued by the signed-in Hub for a single Hub-named file.
- **Database (HYBRID):** no migration, no `NOTIFY pgrst`, no deploy.
- **Wording:** neutral, per the public-repo note.

## Security (XSS, RLS)
- **Pairing id:** 16 random bytes from the browser's secure random source, shown as 32 lowercase hex characters. If no secure random source exists, pairing refuses to start with a visible error (never a weaker fallback). The id lives only in memory on the Hub and in the phone page's session storage for that tab; it travels in the QR link's fragment (the part after `#`), which browsers do not send to any web server.
- **Lifetime:** unclaimed ids expire after 10 minutes (a fresh id and QR are generated automatically while the screen stays open). The first phone to complete the handshake claims the pairing; a second device is refused. A claimed pairing ends when the pairing screen is closed, or after a hard cap of 4 hours. All limits are constants in the new engine file and covered by tests.
- **Phone-originated messages:** the Hub ignores every phone message until the pairing is claimed and unexpired. Requests that name a file are accepted only for files the Hub itself issued during this pairing.
- **What each phone page is given:** only what it strictly needs (checked by reading both pages). The scanner page needs nothing beyond the channel. The capture page needs only to place a photo in a Hub-chosen spot, so the Hub asks the storage service for a permission to upload one named file (the Hub chooses folder and file name; the phone cannot choose a path) and hands that over. Permissions are issued only to a claimed pairing, capped at 50 per pairing. The two library calls involved exist in the installed storage library, which is the same exact version the Hub loads; Step 0 re-checks them in the browser build. If that check fails, see Owner question 2.
- **XSS:** new status texts use `textContent`. The existing item-list and history rendering on the scanner page is not changed in this batch. `window.safeHTML` stays on every existing `innerHTML` assignment touched.
- **Local service:** every request must carry an exact-match allowed origin and an allowed host name before any work starts; requests that take input are validated (content type, size, filename pattern, file must exist inside the backups folder, target must be one of two values) before any command is run. See Approach for S3.
- **RLS:** unchanged. Row-level security remains the only boundary for the Hub's tables; this batch does not touch it.

## 4-state UX
Pairing screens (both Hub tools and both phone pages):
- **Loading:** Hub: "Generating one-time QR code..." until the QR image is drawn. Phone: "Connecting..." then "Securing handshake..." (existing texts kept where they fit).
- **Error with fallback:** Hub: if secure random or the QR library is missing: "Could not create a secure pairing code. Reload the Hub and try again." (no weak fallback; the Back/Close button stays usable). If an upload permission cannot be issued, the Hub tells the phone and the phone shows the existing "Sync Failed" state with its Retry button. Phone: "Pairing code already used or expired. Scan the new QR code on your PC." (shown when the Hub refuses), plus the existing handshake-timeout text.
- **Empty:** Hub: "Waiting for phone to scan..." with the QR visible. Phone: existing "Waiting for PC..." texts.
- **Success:** Hub: existing "Phone Linked" lines. Phone: existing "Bridge Connected" lines.

Local engine panel (NEXUZ → BRAINZ, backup list):
- **Loading:** list shows "Loading backups..." while the request runs.
- **Error with fallback:** engine not running or request refused: list shows one disabled line "Local engine offline. Start START_NEO_ENGINE.bat, then click CONNECT ENGINE."
- **Empty:** "No backups yet. Click FULL SQL BACKUP."
- **Success:** the list of backup files, as today.

## UI mutex
No button is added. FULL SQL BACKUP already uses `window.executeWithButtonAction` (labels `⏳ BACKING UP...` then `✅ SAVED!`); not changed. The restore buttons already ask for confirmation and have no code change in this batch (the service's refusal text appears in the existing terminal output). The capture page's shutter already blocks while an upload runs (`Uploading Snapshot...`); the new upload-permission request happens inside that same blocked state, with a 10-second timeout that ends in the existing Retry state.

## Zero-refresh
- Pairing screens: when a pairing expires unclaimed, the QR is redrawn without the user reloading (the module's QR render helper is re-invoked). Staged photo thumbnails and counts keep updating through the existing `handleRemoteCaptureCompleteOnPC` / `deleteRemoteStagedPhoto` renders. Cycle count keeps refreshing its panels through the existing `selectStockzAuditItem` / `updateCcMngrStock` / `refreshStockzAuditHistory` calls.
- Local engine panel: after FULL SQL BACKUP finishes, the existing `window.fetchSqlBackups()` re-fills the list (kept). When the BRAINZ pane opens, the same function is called once.

## Approach per item

### S1: session handling in the Hub-to-phone pairing tools (Option A, recommended)
- Option B (a heavier alternative design from the baseline plan) is not recommended and is not planned.

Design (same for both tools):
1. **New file `assets/js/pairing-engine.js`** (classic script, also usable from tests and from both pairing pages). Pure functions, written test-first, with the browser's secure random source passed in by the caller (tests inject Node's):
   - `generatePairingId(cryptoLike)`, `isValidPairingId(s)` (exactly 32 lowercase hex), `generateDeviceNonce(cryptoLike)`, `isValidDeviceNonce(s)`.
   - `createPairing(id, nowMs)`, `pairingState(pairing, nowMs)` (`waiting` / `claimed` / `expired`), `claimPairing(pairing, deviceNonce, nowMs)` (first valid claim wins; the same device may re-claim after a reconnect; a different device is refused; expired is refused), constants `UNCLAIMED_TTL_MS`, `CLAIMED_MAX_MS`, `MAX_UPLOAD_PERMISSIONS`.
   - `buildPairingUrl({ base, page, id, params })` (the id goes in the fragment only, never in the query; params are encoded; a trailing slash on base is handled) and `parsePairingIdFromHash(hash)`.
   - `sanitizeMediaFolder(folder)` (only letters, numbers, `_`, `-`, joined by `/`; anything else is rejected), `buildCaptureFileName(nowMs, randomHex)`, `buildCapturePath(folder, fileName)`, `isIssuedMediaUrl(url, issuedPaths, publicPrefix)` (the Hub accepts a "photo done" message only for a path it issued during this pairing).
   - One browser-only helper `renderQrToImage(imgEl, text, size)` using the QR library already loaded in the Hub (`toDataURL`), tested with a stub.
2. **Hub, packing-camera pairing (`assets/js/packerz-module.js`).** Starting remote mode creates a fresh pairing (ending any previous one), subscribes a channel named from the new id only, draws the QR locally, and starts a 10-minute timer that, if nothing has claimed the pairing, replaces it with a new one and redraws the QR. The handshake reply is a plain "paired" acknowledgement (or a refusal message when the pairing is claimed by another device, expired or invalid). All phone-originated handlers sit behind one guard: ignored unless the pairing is claimed and not expired. A new request/response pair serves one-file upload permissions (the Hub chooses folder and file name with the engine functions, caps at 50, replies with an error field on failure). "Photo done" messages are accepted only for issued paths; delete requests only for URLs uploaded during this pairing. Close / Back / Save & Close remove the channel, clear timers and drop the pairing. "Update" on the IP override redraws the QR for the same pairing (no new id).
3. **Hub, cycle-count pairing (`assets/js/inventory-module.js`).** Same pairing and guard. The code shown on screen becomes "Pairing code ends …xxxx" (last 4 characters only). The channel is removed on every way out of the cycle-count modal (the phone's Discard and the modal's Close). A new pairing starts each time the modal opens.
4. **Boot sequence (`assets/js/system-app-core.js`, one line):** a pairing channel is opened only by a pairing screen, so the one boot-sequence call is removed.
5. **Pairing pages (`tools/remote-scanner.html`, `tools/remote-capture.html`).** Both read the pairing id from the address fragment, validate it with the engine, create a per-tab device nonce (kept in session storage so a reload reconnects as the same device), and do the handshake. The capture page asks the Hub for a one-file upload permission before each upload, uploads with it, and reports the result; the Hub chooses the folder and name, so the page no longer takes a folder from the address; the Hub performs any storage delete. Library tags on both pages are pinned to the Hub's exact versions with integrity hashes.
6. **Hub QR copy.** The capture modal's helper text (index.html, text only) says the code works once and expires.
7. **Behaviour change the owner should know:** automatic wake-up of a second signed-in Hub window on a phone is dropped; the phone scans the QR instead (Owner question 4).

### S3: input handling in the local service (harden; remove is not possible)
Caller search (whole repo, excluding `node_modules`, `.git`, `scratch`): every request the service answers has a live caller in the Hub's NEXUZ → BRAINZ panel (`assets/js/system-tools-module.js`; buttons CONNECT ENGINE, FULL SQL BACKUP, the backup list, the two restore buttons, DUMP & START SANDBOX). No other caller of the service exists in the Hub. The requests are documented in the Master Reference (§15) and the CSP allows the service address, so removal would break features. Decision: harden; remove nothing.

Fix (all in `tools/local-engine.js`):
1. **Origin and host allowlists, exact match.** Allowed origins are the same three the edge functions already allow: `https://neogleamz.github.io`, `http://127.0.0.1:5500`, `http://localhost:5500` (Owner question 6 confirms nothing else is needed). Allowed hosts: the service's own address on port 4000 (`127.0.0.1` and `localhost`). Every request needs an allowed origin and host; otherwise 403 with no cross-origin headers, before any work. Allowed requests get the exact origin echoed back plus `Vary: Origin`; the preflight cache time is shortened to 10 minutes.
2. **Validate before running.** Requests that carry input must be JSON, small (2 KB cap), parse cleanly, use a filename that matches the exact backup-name pattern the service itself writes (`schema_` or `data_`, a UTC time stamp with dashes, `.sql`), exist in the backups folder listing, resolve inside that folder, and name a target that is one of the two known values. Refusals are plain-text `ERROR: ...` lines (the Hub's terminal already colours those red). The backup list uses the same pattern, so it never offers a name the service would refuse.
3. **Command arguments as separate values.** The file name is passed as its own argument, never joined into one command line. The remaining fixed commands (backup, sandbox start) take only literal arguments written in the source, never anything from a request; their runner is limited to literal arrays and a test fails if any call passes a variable built from request data.
4. **Testable shape.** The script exports its pure helpers and a server factory, and starts listening only when run directly (`node tools/local-engine.js`, as `START_NEO_ENGINE.bat` does; the `.bat` is unchanged). The backups-folder creation moves from load time into start-up.
5. **Hub side (small: `assets/js/system-tools-module.js` plus one line in `assets/js/system-app-core.js`).** The load-time call that fills the backup list is removed; the list is filled when the BRAINZ pane opens (one line next to the other pane-open lines in `showNexlPane`) and after a backup, as today. `fetchSqlBackups` gets the offline / empty states above. Nothing else in that module changes.

## Files Touched
Disjoint file sets per agent so `/bucketlist` can run agents B to E in parallel after Agent A (they need A's function names, which are fixed in this plan).

| Agent | File | Change | Shared with `fix/hub-bug-fixes`? |
|---|---|---|---|
| A (core, first) | `assets/js/pairing-engine.js` | new: pure pairing helpers | no |
| A | `tests/pairing-engine.test.js` | new: tests written first | no |
| B (Hub camera) | `assets/js/packerz-module.js` | S1 packing-camera pairing | no (that task does not touch it) |
| B | `assets/js/system-app-core.js` | remove one boot-sequence line and add one pane-open line in `showNexlPane` | **yes**: its Batch 1 (agent D) edits other handlers in this file. Keep these two edits to one line each |
| B | `index.html` | one new script tag after `neogleamz-engine.js`, plus the capture modal helper text | **yes**: its Batch 1 (agent A) adds a message line near the backup card. Different lines |
| B | `tests/csp-policy.test.js` | script count 39 to 40 (local 26 to 27) and the pinned local order gains `pairing-engine` | **yes**: its Batch 1 (agent D) edits a different constant in this file |
| C (Hub cycle count + scanner page) | `assets/js/inventory-module.js` | S1 cycle-count pairing, channel closed on every exit | **yes**: its Batch 2 (agent E, runs after this task ships) edits the phone-planning update in this file. Merge `main` first |
| C | `tools/remote-scanner.html` | S1 scanner page | **yes**: same Batch 2 edits (Close Portal and planning). Sequenced after this task; keep edits to the pairing block and the library tags |
| D (capture page) | `tools/remote-capture.html` | S1 capture page | no |
| E (local service) | `tools/local-engine.js` | S3 hardening and testable exports | no (that task lists it as not touched) |
| E | `tests/local-engine-security.test.js` | new: tests written first (pure helpers plus a server started inside the test with the command runner mocked) | no |
| E | `assets/js/system-tools-module.js` | remove the load-time call; offline / empty states in `fetchSqlBackups` | **yes**: its Batch 1 (agent A) edits the export function and the table list; this batch edits only the backup-list block and its load listener. Disjoint lines |
| Separate `chore(ledger)` commit | `tools/SK8Lytz_App_Master_Reference.md` | §15 (local engine) and the pairing paragraph in §7 ("Secure Mobile..."); Mermaid unchanged | no |
| not committed | `scratch/` | private notes, probe scripts | none |

Untouched on purpose: `supabase/*`, `START_NEO_ENGINE.bat`, every other `assets/js/*`, the baseline and Batch 1 plans. Ledger line updates are done by the dispatcher.

## Implementation Steps
Implementers never commit; the batch gets one commit after validation; the Master Reference goes in its own `chore(ledger)` commit.

**0. Baseline and browser checks (read-only).** `git branch --show-current` (must be `fix/security-must-fix`); `git fetch origin main` and `git merge origin/main` if behind; `npm test` (record the passing count), `npx eslint .` (record warnings), `node scripts/xss-audit.js > scratch/xss-before-b2.txt`. With the Hub open in Chrome (the owner logs in; Claude runs read-only checks): confirm in the page console that `QRCode.toDataURL` is a function and that the storage client exposes the two one-file-upload functions (`createSignedUploadUrl` and `uploadToSignedUrl`); if any is missing, stop and ask Owner question 2.

**1. Agent A: `tests/pairing-engine.test.js` first, then `assets/js/pairing-engine.js`.** Cases to write first (all pure):
   - id generator: 32 lowercase hex; 2000 generated ids are unique; fails closed (throws) when the random source is missing or returns too few bytes; never calls `Math.random` (spy); `isValidPairingId` rejects uppercase, 31 or 33 characters, non-hex, path pieces, whitespace and non-strings.
   - lifecycle: waiting until the 10-minute limit (boundary: 599,999 ms is waiting, 600,000 is expired); first valid claim wins; the same device nonce can re-claim; a different nonce is refused with a reason; a claim after expiry is refused; a claimed pairing expires at the 4-hour cap; an invalid nonce is refused.
   - upload permissions: the cap of 50 is enforced by a counter helper; `sanitizeMediaFolder` accepts `''`, `a`, `a/b_c-1` and rejects `..`, `a/../b`, leading or trailing `/`, backslash, spaces, `%2e`, control characters, very long input; `buildCaptureFileName` is `remote-<ms>-<8 hex>.jpg` and never contains caller text; `buildCapturePath` joins correctly; `isIssuedMediaUrl` accepts only a URL whose path equals an issued path under the exact public prefix and rejects look-alike hosts, query strings that change the path, and encoded dots.
   - URL builder/parser: the id appears only after `#`; `base` with and without a trailing slash; params encoded; `parsePairingIdFromHash('#<id>')` returns the id, anything else returns `null`.
   - QR helper: with a stub `QRCode.toDataURL` the image source becomes the returned data URL; a missing library or a rejected promise calls the error callback and leaves no stale image.
   Then implement. Verify: `npx jest tests/pairing-engine.test.js --coverage=false` (red first, then green); `npx eslint assets/js/pairing-engine.js`.

**2. Agent E: `tests/local-engine-security.test.js` first (file header `@jest-environment node`, because the default test environment here is jsdom), then `tools/local-engine.js`.** Cases to write first:
   - pure: the origin check accepts the three allowed origins and rejects look-alikes (`...github.io.evil.example`, `evilneogleamz.github.io`, trailing slash, the `http://` version of the live origin, `null`, empty, port variants, upper-case host); the host check accepts only the service's own two addresses; the filename check accepts the exact pattern the service writes and rejects `../x.sql`, `a/b.sql`, `..\x.sql`, absolute paths, drive letters, names with quotes, spaces, `;`, `&`, `|`, `$()`, back-ticks, newline, null byte, a wrong extension, a wrong prefix, over-long names and non-strings; the request parser rejects bad JSON, a wrong content type, an oversize body, a missing or unknown target, and a non-string file.
   - server started inside the test on an ephemeral port with the command runner mocked: a foreign origin, a missing origin and a bad host header each get 403, no cross-origin headers, and the command runner is never called; a preflight from an allowed origin gets 204 with the exact origin echoed and `Vary: Origin`, and no response ever carries a wildcard origin; a valid-looking name that is not in the folder gets 404 and the runner is not called; a valid request calls the runner once with the program name and an argument array (the file name is its own array element, no quote characters, no interpreter option); the fixed-command runner is called only with literal arrays (source check: no call passes a request-derived value); the server listens only on `127.0.0.1`; requiring the module neither starts a server nor creates a folder.
   Then refactor and harden the script per Approach S3. Verify: `npx jest tests/local-engine-security.test.js --coverage=false` (red first, then green); `npx eslint tools/local-engine.js`.

**3. Agents B, C, D, E (after Step 1 is green; the four file sets are disjoint).**
   - **B** edits `assets/js/packerz-module.js`, `assets/js/system-app-core.js`, `index.html`, `tests/csp-policy.test.js` as in Approach S1 items 2, 4, 6 and S3 item 5 (pane-open line). Verify: `npx jest tests/csp-policy.test.js tests/url-scheme-guard.test.js --coverage=false`; `npx eslint assets/js/packerz-module.js`.
   - **C** edits `assets/js/inventory-module.js` and `tools/remote-scanner.html` (S1 items 3 and 5). Verify: `npx jest tests/inventory-engine.test.js --coverage=false`; `npx eslint assets/js/inventory-module.js`.
   - **D** edits `tools/remote-capture.html` (S1 item 5, capture page). Verify: `node scripts/xss-audit.js` shows no new hit for the file.
   - **E** edits `assets/js/system-tools-module.js` (S3 item 5). Verify: `npx jest tests/backup-schema.test.js --coverage=false`; `npx eslint assets/js/system-tools-module.js`.
   Message contract between B/C and D (fixed here so the agents can work in parallel): the phone's handshake ping carries the device nonce; the Hub replies with a plain acknowledgement (`PAIRING_ACK`) or a refusal with a reason (`PAIRING_REFUSED`); the capture page asks for an upload permission with `UPLOAD_PERMISSION_REQUEST` (a random request id) and the Hub answers `UPLOAD_PERMISSION` (same request id; the permitted path and permission, or an `error` field). All other existing event names are unchanged.

**4. Validation swarm (run by the dispatcher):** `npm test`, `npx eslint .`, `node scripts/xss-audit.js > scratch/xss-after-b2.txt` and compare with Step 0, XSS validator on the touched files (including the two pairing pages), then the Test Plan browser steps.

**5. Master Reference** in its own `chore(ledger)` commit: §15 (what the local service answers and how it validates), the pairing paragraph in §7, and the new `pairing-engine.js` in any file list. Mermaid Blueprint unchanged.

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **No database changes, deploys or data writes.** No migration, no `NOTIFY pgrst`, no edge-function deploy, no `supabase db push`, no SQL Editor use.
- **Normal static deploy at `/ship-it`:** the Hub files and the two pairing pages go live with the push to `main`, as for any code batch (GitHub Pages).
- **Owner actions after the merge:** (a) close and restart the local service window (`START_NEO_ENGINE.bat`) so it runs the fixed script; (b) refresh the Hub tab and scan a fresh QR on each pairing page (old QR codes stop working by design).
- **Test-time write (owner-run only):** the owner-with-phone photo test uploads test photos to a Hub-chosen folder and "CLOSE Discard & Back" removes them. Claude's own browser checks are read-only.

## UI Topology
None. No button, modal or element is added, removed or moved, so the Mermaid Architectural Blueprint is not edited. Blueprint nodes whose screens change text only: `InventoryAuditConsoleModal` (Btn: 📦 CYCLE COUNTS: the QR text and the pairing code line) and the packing-camera modal (`sopCameraModal` in the Master Reference modal list; DOM id `sopSnapshotModal`: helper text and status lines). The BRAINZ pane (`NX_Brainz`) only gains the offline / empty list lines.

## Database Changes
None. No table, column, view, rule, routine, right or setting is created, changed or removed; no rollback SQL is needed and `docs/plans/fix-security-must-fix_ROLLBACK.sql` is not changed. The Master Reference `## Database Schemas` section is not edited in this batch. Only read-only database queries were run while planning.

## Review Focus (riskiest first)
1. **Pairing works end to end on a real phone, both pages** (including the new one-file upload permission step, the one new moving part) and fails closed with a clear message when anything is missing or refused.
2. **The pairing id never derives from account data and never leaves the browser** (fragment only, QR drawn locally), and each pairing channel exists only while its screen is open, on every exit path.
3. **Phone-originated messages are ignored before claim, after expiry and for anything the Hub did not issue**; a second device and an old QR are refused.
4. **The local service refuses a foreign origin or host and any bad input before running anything, yet the owner's real Hub origins still work** (live site and the two local addresses), including the browser's preflight.
5. **Overlap with `fix/hub-bug-fixes`:** five files are shared (`system-tools-module.js`, `system-app-core.js`, `index.html`, `tests/csp-policy.test.js`, and later `inventory-module.js` / `remote-scanner.html`). Edits here are small and on different lines; merge `main` before each batch and re-run the tests.

## Test Plan
**Automated**
- `npx jest tests/pairing-engine.test.js tests/local-engine-security.test.js --coverage=false` (new; red first, then green).
- `npx jest tests/csp-policy.test.js --coverage=false` (script count and order updated).
- `npm test` and `npx eslint .` clean (counts compared with the Step 0 baseline).
- `node scripts/xss-audit.js` before and after; manual read of every new DOM write in the touched files, including the advisory-scanned pairing pages (blind spots: multi-line ternaries, `${}` in attributes, bare-variable assignments).
- Source-reading checks inside `tests/pairing-engine.test.js` (no pairing identifier is derived from account data; no pairing channel is opened before a pairing screen is started; no `Math.random` in the engine) and inside `tests/local-engine-security.test.js` (no wildcard cross-origin value anywhere in the script).

**Browser, Claude, read-only ([READ-ONLY]; Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials)**
1. [READ-ONLY] After login, open the page console and list the Hub's active Realtime channels: none is pairing-related before a pairing screen is opened.
2. [READ-ONLY] STOCKPILEZ → open **📦 CYCLE COUNTS**: the QR image source is a local data URL; the Hub log line shows a 32-hex id; the on-screen text shows only the last 4 characters; the link in the QR keeps the id after `#`.
3. [READ-ONLY] Click **Close** on the cycle-count modal: the active channel list is empty again.
4. [READ-ONLY] MAKERZ → PACKERZ → SOP editor → camera button → remote mode: same checks as 2; the helper text says the code works once and expires; **CLOSE Discard & Back** removes the channel.
5. [READ-ONLY] Open the capture page in a second tab from the QR link on the same machine (no camera needed): the handshake completes ("Bridge Connected"); open the link in a third tab: that tab shows "Pairing code already used or expired".
6. [READ-ONLY] Negative probe: a throwaway listener tries to join without the QR link and receives nothing (exact steps are in the private scratch notes, not in this plan).
7. [READ-ONLY] NEXUZ → BRAINZ: the backup list is not requested at login; it fills when the pane opens; with the service stopped it shows the "Local engine offline" line; **CONNECT ENGINE** reports connected when the service is running.
8. [READ-ONLY] Local service (only if port 4000 is free; Claude starts and later stops only its own `node tools/local-engine.js`, never port 5500): a script in `scratch/` sends requests with a foreign origin, with no origin and with a wrong host header: all 403 with no cross-origin headers; requests with bad file names, a wrong content type and an oversize body are refused before any command runs (the service's own log shows no "Executing" line).

**Owner with phone ([WRITES DB] marks test uploads; local-service items write local files only)**
1. Cycle count: STOCKPILEZ → **📦 CYCLE COUNTS**, scan the QR with the phone: the scanner opens and scans; a saved count appears in the audit list without reloading; **Close** on the PC modal ends the phone session; the old QR no longer works.
2. [WRITES DB] Packing camera: FULFILLZ → PACKERZ → 📝 PACKERZ SOP EDITOR → 📸 Photo → REMOTE MOBILE, scan the QR, take two photos: both appear as thumbnails; delete one on the phone and one on the PC; **CLOSE Discard & Back** removes the rest (Claude then checks with a read-only query that no test photo remains).
3. A second phone, or a rescan of the same QR: refused with the message above.
4. Local service, only if Docker is running: NEXUZ → BRAINZ → FULL SQL BACKUP writes a new pair of backup files (local files; reads the live database; no database write); choose the new data file and **🔥 TO SANDBOX**: the terminal streams as before. Do not press **⚠️ TO LIVE** (it is blocked by design).

**Regression checks (nearby features)**
- PACKERZ SOP image picker, upload and delete (the normal, non-remote path) still work.
- Cycle count: manual count entry and the PC webcam route still work; history and planning panels still render.
- NEXUZ → BRAINZ: EXPORT BACKUP (XLSX) and the other panes load as before; the page has 40 script tags and the console shows no CSP violation.

## Owner Questions (defaults in bold)
**Owner answer 2026-12-24: all defaults accepted (questions 1 to 8), proceed.**

1. **S1 option?** A: random one-time pairing ids, nothing long-lived to the phone, channel only while the screen is open (no database change); B: a heavier alternative (more moving parts); C: A now, B later. **Default: A.**
2. **What does the capture page get?** **Default: a permission to upload one Hub-named file at a time.** If the Step 0 browser check says the needed library calls are missing, the work stops and brings you a new decision (the alternatives are weaker).
3. **Local service: remove or harden?** The caller search found live callers for every request (the BRAINZ panel buttons), so removal would break features. **Default: harden (nothing removed).**
4. **Wake-up of a second signed-in Hub window on a phone.** It cannot work with a per-pairing id; the phone scans the QR instead. Do you use that wake-up? **Default: no, accept the change.**
5. **One owner-side check** (details given in chat; nothing is changed). **Default: report only, no change.**
6. **Local service allowed origins:** the live site, `http://127.0.0.1:5500` and `http://localhost:5500` (the same three the edge functions already allow). Do you open the Hub from any other address? **Default: no.**
7. **Move the backup-list call from page load to when the BRAINZ pane opens?** It is a two-line change (one line removed, one added). **Default: yes.**
8. **Pairing limits:** unclaimed codes expire after 10 minutes; a claimed pairing ends at Close or after 4 hours. **Default: those values.**

## Out-of-scope findings
This section is also the plan's follow-ups list.
- 6 minor items below threshold (cosmetic, naming, copy tidy-ups in the touched pairing pages). Nothing else qualifies. → 🚫 No task: below threshold

## Follow-ups
### Dispositions after Batch 2 (owner "proceed", all defaults, 2026-12-24)
- CONNECT ENGINE success did not refill the backup list → ✅ Fixed (this batch's code commit)
- Cycle-count placeholder still read "Session Token" → ✅ Fixed (this batch's code commit)
- Master Reference §7 pairing paragraph and §15 local service out of date → ✅ Fixed (this batch's ledger commit)
- One security follow-up in the website scope, worded neutrally in the ledger (owner chose to keep it on this task as Batch 3) → 📌 Tracked in fix/security-must-fix
- Phone scanner valuation preview shows no cost for non-recipe items (pre-existing) → 📥 Logged to fix/hub-bug-fixes
- Phone planning update and Close Portal wording on the scanner page → 📌 Tracked in fix/hub-bug-fixes
- One owner-side check outside the code (details in chat) → 🚫 No task: one-off owner action
- A phone save that closes the count also ends the pairing → 🚫 No task: by design
- Ten minor items (unreachable phone-overlay path, button glyphs and sizes, render tidy-ups, local-service housekeeping, test fixture names, scanner baseline) → 🚫 No task: below threshold

## Batch 2 evidence
- Browser walkthrough on 127.0.0.1:5500 (owner logged in, read-only): no pairing channel at login; Cycle Counts → SCAN PORTAL → Smartphone Link and PACKERZ SOP EDITOR → Photo → REMOTE MOBILE each open one channel named from a random 32-hex code (no account id), draw the QR locally (data URL), show only the last 4 characters (cycle count) and the one-time expiry text (camera); CLOSE and CLOSE Discard & Back remove the channel. BRAINZ asks the local service only when the pane opens and shows the offline line. Console: only the expected Live Server reload-script block and the intended refused call with the service stopped.
