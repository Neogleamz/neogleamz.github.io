# Plan: CDN Library Tidy (one duplicate script, one unused script, one version mismatch)

**Task:** `chore/cdn-library-tidy`  **Type:** tooling
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening-pass3.md` (style reference, the CSP test and the browser-sweep method). The three items come from the Follow-up Inbox, logged by /wind-down on 2026-12-24 (they were first noticed in pass 3's Out-of-scope list).
**Written:** 2026-12-24 by the implementation planner. Wording is neutral (public repository): no weakness is described, only library housekeeping.
**Live checks:** none needed. This task touches no database; no Supabase query was run for it. No `.env` file was read. Everything below was verified by reading files in the working tree (`index.html`, `assets/js/*.js`, `tests/`, `scripts/`, `package.json`, `node_modules/dompurify/package.json`).

## Goal / Architecture
Make the page load exactly the libraries it uses, each once, and make the browser's HTML sanitizer (DOMPurify) the same version that the tests and `package.json` use. CDN means a public file host the page downloads libraries from; SRI (Subresource Integrity) is the fingerprint the browser checks so a tampered file is refused.

What changes (all verified by reading):
1. **html5-qrcode 2.3.8 is loaded twice** (`index.html:20` from unpkg.com, `index.html:7568` from cdn.jsdelivr.net, same bytes and same SRI hash). Keep **one**: the jsdelivr copy at line 7568 (next to the other barcode libraries; it is the host the page already needs). Delete line 20. Load order does not matter for this library: it is used only inside click handlers, never while the page loads. The only first-party users are `assets/js/packerz-module.js:2253-2263` (`openCameraScanner`, PACKERZ SCAN) and `assets/js/inventory-module.js:2339-2345` (`startStockzAuditWebcam`, STOCKZ cycle counts, which even checks `typeof Html5Qrcode === 'undefined'` at click time). No inline script in `index.html` references `Html5Qrcode`.
2. **jsPDF 4.2.1 is unused** (`index.html:7572`, unpkg.com). Proof: a search of the whole repo (excluding docs/ledger/node_modules) finds `jspdf`/`jsPDF` only in that tag, in `scripts/generate-sri-hashes.js`, in `CHANGELOG.md`, and in `tests/labelz-export.test.js:116-121`, which asserts `labelz-module.js` no longer uses it (LABELZ prints with `window.print()` now). No `window.jspdf` user exists in `assets/js/*.js` or any inline block; fabric and bwip-js do not need it. Remove the tag.
3. **DOMPurify: browser 3.0.5 vs tests 3.4.11.** `index.html:19` loads 3.0.5 from cdnjs; `package.json` says `^3.4.5` and `node_modules/dompurify` is 3.4.11 (lockfile resolves to 3.4.11). Pin the browser to **3.4.11** (the exact version already installed), loaded from **cdn.jsdelivr.net** (`https://cdn.jsdelivr.net/npm/dompurify@3.4.11/dist/purify.min.js`), with a new SRI hash and `crossorigin="anonymous"` from `scripts/generate-sri-hashes.js`. Why jsdelivr: its `/npm/` URLs serve the npm package file byte for byte, so the browser runs the very file `node_modules/dompurify/dist/purify.min.js` that the new test loads. jsdelivr is already an allowed host, so no host is added. (If `/dependency_diet` finds a newer version the owner prefers, `package.json` and the lockfile move to the same version in this change; default is 3.4.11.)

**Two facts the owner should know (found while planning):**
- `window.safeHTML` (`assets/js/neogleamz-engine.js:52-64`) calls `DOMPurify.sanitize(html, {ADD_TAGS, ADD_ATTR})` with a long allow-list (iframe, video, source, `data-click` style tokens, `class`, `style`, ...). Six print/preview paths call `DOMPurify.sanitize(html)` directly with the **default** config (`production-module.js:1097,2462,2660`, `packerz-module.js:1025`, `inventory-module.js:1059`, `kpi-reports-module.js:191`, plus `profit-forensicz-module.js:2924`). Both shapes must behave the same after the upgrade, so both are tested.
- Today `tests/setup.js:65-68` replaces `window.DOMPurify` with an identity stub (`sanitize: (html) => html`) for almost every Jest suite; only `tests/profit-journal.test.js` loads the real package. So "tests use a different build" is really "most tests use no sanitizer at all". This task adds one real-DOMPurify test so the production file is genuinely exercised; changing the global stub is logged as a follow-up (below), not done here.

**Mandatory coupling with the CSP (browser rule list).** `tests/csp-policy.test.js` requires the hosts in `script-src` (in the `<meta>` tag at `index.html:10`) to equal the hosts the page loads scripts from, in both directions. After this change the external scripts come from exactly three hosts: `cdn.jsdelivr.net`, `cdnjs.cloudflare.com` (bwip-js 3.4.1 still lives there), `cdn.sheetjs.com`. `https://unpkg.com` becomes unused, so it is removed from `script-src` in the same change. The test derives the loaded hosts from the tags, so it will go red the moment the tags change until line 10 is edited; the new constants below pin the final set so it can never silently grow.

After: **11 external scripts** (was 13), 11 distinct libraries, 3 hosts (was 4).

## Type
`[Type: tooling]`, as the owner requested. The `/bucketlist` tooling kit (writing-skills guidance; `npx jest tests/claude-config.test.js`) does not fit a CDN change well, so the plan adds the checks that do: Jest source-reading tests, `node scripts/xss-audit.js` (HTML sanitizer change), and the read-only Playwright browser sweep from the pass 3 method. No `[Type: security]` or `[Type: backend]` work: no policy loosening, no SQL, no edge function. Because a sanitizer is a safety library, the Review Focus below is written as a security review.

## Global Constraints
- **Dependency gate (CLAUDE.md § Hard constraints):** the DOMPurify upgrade is a changed CDN library, so a `/dependency_diet` proposal and the owner's yes come first (listed under Deploys & Owner Approvals). Exact version pin, SRI `integrity` + `crossorigin="anonymous"` on the tag, hash generated by `scripts/generate-sri-hashes.js` (never typed by hand). No new npm package and no new host; removing a library needs no gate but is shown in the same proposal.
- **Vanilla only:** no framework; new test files are CommonJS Jest with `const`/`let`, no `var`. Web Bluetooth: not touched.
- **DOM security (CLAUDE.md § DOM security):** no new HTML sink and no edit to any `assets/js/*.js` file. `window.safeHTML` stays unconditional (the banned ternary is not introduced). The change must not weaken sanitizing: the golden-output comparison below is the proof. `node scripts/xss-audit.js` output must be identical before and after (the scanner does not see library versions; it proves no sink changed). Blind spots checked by hand: the print-window `document.write(DOMPurify.sanitize(...))` sites listed above.
- **CSP:** never add a host; `script-src` may only lose `https://unpkg.com`. No `upgrade-insecure-requests`, no `'unsafe-eval'` (pass 3 removed it; the pin stays).
- Flexbox / 48px tap zones / **Close** buttons / 4-state UX / `window.executeWithButtonAction` / zero-refresh render re-invocation: **not applicable**: no button, modal or screen is added or changed and nothing mutates the database. Render functions to re-invoke: none. The regression to watch is any screen that stops working because a library global is missing, and the sweep covers that.
- RLS: no policy change; RLS stays the only data boundary.
- Staging before merge: all verification runs against the owner's local Live Server (`http://127.0.0.1:5500`) on the feature branch, never the live site. Claude never types credentials, never uses `browser_run_code_unsafe`, saves screenshots only under `scratch/`, presses nothing that writes data, and never stops port 5500.
- Ledger and Master Reference edits go in a separate `chore(ledger)` commit; implementers never commit (the dispatcher makes one batch commit after validation).

## Files Touched (exact)
One implementer, ordered steps (the CSP test and `index.html` are coupled, so splitting them across parallel agents buys nothing).
- `index.html` (edit: line 10 CSP meta, remove `https://unpkg.com` from `script-src` only; line 19 DOMPurify tag; line 20 delete; line 7572 delete; line 7568 kept unchanged)
- `tests/csp-policy.test.js` (edit: new constants and rules, new self-tests; details in Test Plan)
- `tests/safehtml-parity.test.js` (new: real DOMPurify 3.4.11 loaded from `node_modules/dompurify/dist/purify.min.js`, real `neogleamz-engine.js`; version and hash parity with `index.html`)
- `scripts/generate-sri-hashes.js` (edit: the `CDN_SCRIPTS` list: dompurify entry to 3.4.11 on jsdelivr; delete the `html5-qrcode@2.3.8-head` and `jspdf@4.2.1` entries; rename `-bottom` to `html5-qrcode@2.3.8`)

After validation, in a separate `chore(ledger)` commit (not a code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (CDN SRI section C near lines 765-770: "13" becomes "11", pinned list gets `dompurify@3.4.11` and drops `jspdf@4.2.1`, regeneration utility count; CSP bullets near lines 752-756 note the three script hosts)

Optional only if the owner picks a version other than 3.4.11: `package.json`, `package-lock.json` (move the dependency to the same exact version).

Scratch only (gitignored): `scratch/cdn-tidy/` (downloaded library files, golden outputs, sweep notes), `scratch/xss-before.txt`, `scratch/xss-after.txt`.
Not touched: every `assets/js/*.js` file, `supabase/*`, `.claude/*`, `scripts/bump-system-version.js`, `tools/*.html`.

## Approach (ordered steps; verify commands included)

### Step 0. Branch, baseline and the gate
- Confirm `git branch --show-current` is `chore/cdn-library-tidy`. Run `npm test` and note the pass count. `node scripts/xss-audit.js > scratch/xss-before.txt`.
- `/dependency_diet` proposal (see Deploys & Owner Approvals). **Do not edit anything until the owner's yes.** Verify: `npm view dompurify version` and `npm audit --omit=dev` output shown in the proposal.
- Download-based checks (steps 3 and 6) use fresh empty directories under `scratch/cdn-tidy/`; downloaded files are untrusted data and are never executed.

### Step 1. Baseline browser capture on the unchanged page (READ-ONLY, before any edit)
On the Live Server with the current working tree: the owner logs in; Claude records, with read-only evaluate calls only:
- `DOMPurify.version` (expect 3.0.5), `typeof` of the 11 library globals, count of `<script>` tags per host, and any `securitypolicyviolation` events.
- The **golden outputs**: `window.safeHTML(x)` and `DOMPurify.sanitize(x)` for the shared fixture list (see Test Plan) saved to `scratch/cdn-tidy/golden-3.0.5.json`.
Verify: file exists and has one entry per fixture.

### Step 2. Write the tests first (red)
- Extend `tests/csp-policy.test.js` and create `tests/safehtml-parity.test.js` (Test Plan). Verify the right failures: `npx jest tests/csp-policy.test.js tests/safehtml-parity.test.js` → failures on the duplicate html5-qrcode URL, the jsPDF tag, the `unpkg.com` host pin and the DOMPurify version/hash parity. The golden-output cases pass already or show only documented differences.

### Step 3. Generate the new hash
- Edit the `CDN_SCRIPTS` list in `scripts/generate-sri-hashes.js` (3 entries change, 2 removed). Run `node scripts/generate-sri-hashes.js`; copy the printed `integrity` for DOMPurify. Cross-check with an independent computation of the local file: `openssl dgst -sha384 -binary node_modules/dompurify/dist/purify.min.js | openssl base64 -A` (must match: same bytes). Also confirm the other 10 hashes printed still equal the ones in `index.html` (proves nothing else drifted). Verify: 11 entries printed, no HTTP error.

### Step 4. Edit `index.html` (single-purpose `Edit` calls, bottom to top so line numbers stay valid)
1. Delete the jsPDF line (`index.html:7572`).
2. Delete the unpkg html5-qrcode line (`index.html:20`); leave the jsdelivr one at `:7568` and its comment untouched.
3. Replace line 19 with the jsdelivr DOMPurify 3.4.11 tag + new `integrity` + `crossorigin="anonymous"`. Keep it in the same position (head, before every inline script): `window.safeHTML` and the direct `DOMPurify.sanitize` callers run at runtime, but keep the order anyway. No `?v=` cache-buster (it would break SRI).
4. Line 10: remove ` https://unpkg.com` from `script-src` and change nothing else on that line (byte for byte).
- Verify: `git diff --stat` shows `index.html` only, with 2 deletions, 1 replaced line and 1 changed line; `grep -c "unpkg.com" index.html` → 0; `npx jest tests/csp-policy.test.js tests/safehtml-parity.test.js` green.

### Step 5. Whole-suite checks
- `npm test` (all pass, 2 suites extended/added), `npx eslint .` (no new warnings in the touched files), `node scripts/xss-audit.js > scratch/xss-after.txt` and compare with the before file (identical).
- Dispatcher runs the validation swarm (xss-validator, test-lint-runner, test-guide-generator) before the one batch commit, then the separate `chore(ledger)` commit for the Master Reference.

### Step 6. Browser sweep on the exact final text (READ-ONLY; Test Plan)
Run the sweep; compare to the baseline from step 1; write `scratch/cdn-tidy/sweep-after.md`. Show the owner a summary.

### Rollback plan (one line each)
- **Before merge:** `git restore index.html scripts/generate-sri-hashes.js tests/csp-policy.test.js` and delete the new test file.
- **After merge/ship:** one commit; `git revert <batch commit>` on a `fix/cdn-tidy-revert` branch, then `/ship-it` (only `chore(ledger)`/`chore(release)` commits may go straight to `main`). GitHub Pages republishes in a minute or two; cached `index.html` can linger about 10 minutes (hard reload skips it).
- **Partial emergency:** a wrong DOMPurify hash makes the browser refuse that one script (see Review Focus 1); put the previous tag (3.0.5, cdnjs, its old hash) back; the CSP already allows cdnjs, so no CSP edit is needed for that revert. If the scanner breaks, re-add only the jsdelivr html5-qrcode line (it is the one kept, so this only happens if it was mistakenly removed).

## Test Plan

### Automated (in `npm test`)
**A. `tests/csp-policy.test.js` (edit; Node source-reading test from pass 3, which already enforces the two-way host check):**
1. New constant `EXPECTED_SCRIPT_ORIGINS = ['https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com', 'https://cdn.sheetjs.com']`: the set of origins of the external script tags equals it, and so does the set of hosts in `script-src` (so a host cannot come back or be added without editing this constant on purpose; the comment says "adding a host needs a /dependency_diet yes").
2. New constant `REMOVED_SCRIPT_HOSTS = ['https://unpkg.com']`: absent from `script-src`. (The existing `REMOVED_CONNECT_HOSTS` list keeps its `unpkg.com` entry: it is still correctly absent from `connect-src`.)
3. New rule `checkNoDuplicateLibraries(tags)`: the library name derived from each external script URL (jsdelivr `/npm/<pkg>@ver/`, unpkg `/<pkg>@ver/`, cdnjs `/ajax/libs/<pkg>/ver/`, sheetjs `xlsx-ver`) is unique. Fails today on html5-qrcode.
4. New rule `checkPinnedVersions(tags)`: every versioned URL carries an exact `x.y.z` version (no `@latest`, `@2`), as the Master Reference already demands.
5. New guard "no jsPDF script": no external script URL contains `jspdf`; comment: "re-adding it needs a caller and a /dependency_diet yes".
6. Self-tests (the file's existing pattern: each rule must bite on a known-bad fixture): duplicate library URL, floating version, a stale `unpkg` host left in `script-src`, an extra unused host.
The existing integrity/crossorigin rule, the object-src/base-uri/form-action pins and the `'unsafe-eval'`-absent pin stay untouched and keep passing.

**B. `tests/safehtml-parity.test.js` (new; `@jest-environment jsdom`; no mocks):**
1. **Version parity:** the version in the `index.html` DOMPurify tag URL equals `node_modules/dompurify/package.json` version (the "tests and browser run the same build" proof, and the alarm if `npm update` ever drifts them apart).
2. **Byte parity:** `sha384` of `node_modules/dompurify/dist/purify.min.js` (computed with Node `crypto`) equals the `integrity` value on that tag (proves the hash is right without the network, and that the CDN file equals the npm file).
3. **Behaviour:** load that exact `purify.min.js` file into the jsdom `window` as `window.DOMPurify`, load the real `assets/js/neogleamz-engine.js`, then check `window.safeHTML` and default-config `DOMPurify.sanitize` against the shared fixtures. Expected values come from the step 1 in-browser capture on 3.0.5; a difference is allowed only where the new output is stricter and the reason is written in the test next to the case. Fixtures (each asserts the key property, not just a snapshot):
   - hostile, must be stripped: `<script>`, `<img onerror>`, `<svg onload>`, `onclick` on a button, `javascript:` in `href` and in iframe `src`, a mutation-XSS (`<math><mtext><table><mglyph><style><img>`) sample, a `title="</style><img src=x onerror=...>"` attribute;
   - functional, must survive `safeHTML`: `data-click`, `data-change`, `data-index`, `data-sku` tokens, `class`, `style`, `value`, `checked`, `selected`, `contenteditable`, `tabindex`, `<a target="_blank" href="https://...">`, an `<iframe>` with `src`/`allow`/`allowfullscreen`/`loading`/`style` (the SOP PDF shape from `tests/test-dompurify.js`), a `<video muted playsinline preload autoplay loop><source src type></video>`;
   - default config (print windows): a full `<html><head><style>…</style></head><body><table>…</table></body></html>` string keeps its table and styles and drops scripts.
4. **Fallback path:** with `window.DOMPurify` deleted, `window.safeHTML('<b>x</b>')` returns escaped text, never raw markup (existing behaviour, now pinned).
- Run: `npx jest tests/csp-policy.test.js tests/safehtml-parity.test.js`, then `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit unchanged.
- Fail-first: step 2 shows red; step 4 turns it green. Mutation proof in scratch: put a wrong hash on the tag (test B2 fails), put the 3.0.5 URL back (B1 fails), re-add unpkg to `script-src` (A1/A2 fail), re-add a second html5-qrcode (A3 fails).

### Browser sweep (Claude drives Playwright; READ-ONLY; owner logs in; method from pass 3, Test Plan "Browser violation sweep")
Environment: the owner's Live Server `http://127.0.0.1:5500` serving the branch working tree; hard reload; Claude does not start or stop it. The owner logs in themselves and says "ready"; Claude never types a password. Violations are read from the console ("Refused to load the script ... Subresource Integrity" and "Refused to ..." CSP messages) plus a `securitypolicyviolation` listener registered after login; do not reload between stops.
1. **Load check (first, logged out then logged in):** all 11 library globals defined: `supabase`, `XLSX`, `Chart`, `ChartDataLabels`, `DOMPurify`, `Html5Qrcode`, `Sortable`, `JsBarcode`, `QRCode`, `fabric`, `bwipjs`; `window.jspdf` and `window.jsPDF` undefined; `DOMPurify.version === '3.4.11'`; exactly one `html5-qrcode` script element; zero script elements from `unpkg.com`; 0 CSP violations and 0 SRI failures.
2. **Sanitizer golden diff:** repeat the step 1 fixture run on the new page and diff against `golden-3.0.5.json`; every difference is listed with a verdict (identical / stricter and expected / loses a functional attribute = stop).
3. **Camera scanner (the item 1 regression):** FULFILLZ → PACKERZ, open an SOP with a scan step and use the camera button (`openCameraScanner`, modal `sopCameraModal`): the modal opens, the reader mounts, then **Close**; no "Html5Qrcode is not defined" error. STOCKPILEZ → STOCKZ → CYCLE COUNTS: press the start-webcam button (`stockzAuditStartWebcamBtn`), confirm the device list call runs or fails only with a camera-permission message (not "engine is not loaded"), then stop. Both are read-only (no database write). A real barcode decode needs a camera and a label: that is the owner's manual step, below.
4. **Sanitizer-heavy screens (render + Close):** STOCKPILEZ → STOCKZ, EDITZ; MAKERZ → RECIPEZ MANAGER and BATCHEZ (open a batch with SOP media: PDF in its iframe, image, video; open Print SOP/Print List previews and close without printing); REVENUEZ → ORDERZ, STATZ (charts draw, PROFIT FORENSICZ opens; Print P&L preview only); SOCIALZ → ROSTER (avatars load); NEXUZ → IMPORTZ, BRAINZ. Compare icons, table interactivity (data-click tokens), media against the baseline notes.
5. **LABELZ (fabric + bwip-js, which share the script block with the removed jsPDF):** FULFILLZ → LABELZ designer: draw, add a barcode element, preview; do not save or print the batch.
- **Never press:** Save, Delete, Import, Backfill, Restore, Reset, Finalize, Commit, Force Sync, Replay, Migrate Avatars, Clear Archive, any status-advance button.
- Output: one row per stop (stop, console/CSP messages with count and text, visible result, verdict ok / harmless / broken) in `scratch/cdn-tidy/sweep-after.md`.

### Manual (owner; the tagged guide is generated at task end)
- **[READ-ONLY, needs a camera]** FULFILLZ → PACKERZ → an SOP scan step → camera button: point at a bin-label QR/Code128 and confirm it decodes; **Close**. STOCKPILEZ → STOCKZ → CYCLE COUNTS → start webcam → scan one barcode → stop.
- **[READ-ONLY]** after merge and live: open `https://neogleamz.github.io`, log in, confirm Hub tabs render with their icons and one SOP PDF attachment shows. If the page looks like plain text or markup, hard-reload once, then tell Claude (rollback above).

## Deploys & Owner Approvals
Your "proceed" approves all of the following, once:
- **Library proposal (the `/dependency_diet` gate, shown at the `/bucketlist` stop):**

| Library | Today | After | Why | Risk and undo |
|---|---|---|---|---|
| html5-qrcode | 2.3.8 loaded twice (unpkg + jsdelivr) | 2.3.8 once (jsdelivr) | same bytes twice wastes a download and keeps a whole extra host in the browser rule list | camera scanner is the only user; revert the commit |
| jsPDF | 4.2.1 (unpkg) | removed | no code calls it (search proof above) | nothing to break; revert the commit |
| DOMPurify | 3.0.5 (cdnjs, 2023) | 3.4.11 (jsdelivr), exact pin, new SRI hash | browser and tests run the same version; 3.0.5 misses later upstream fixes | sanitizer output compared fixture by fixture; revert the commit |
- **Browser rule list (CSP):** `https://unpkg.com` removed from `script-src` in the same change (no host added).
- **No database changes, no SQL file, no edge function, no production data write.** The change reaches the public site through the normal `/ship-it` merge to `main` (GitHub Pages republishes; not a separate deploy step).
- The browser sweep reads the owner's local copy only and writes nothing to any database; the owner performs the camera scan.
- Optional (only if the owner prefers a different DOMPurify version than 3.4.11): `package.json` and `package-lock.json` move to the same exact version.

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit. (The camera buttons and modal are only exercised, not changed.)

## Database Changes
None. No table, column, policy, grant or view is added or changed; no rollback SQL; no `## Database Schemas` update. (The Master Reference CDN section is updated in the ledger commit, listed under Files Touched.)

## Review Focus (riskiest first)
1. **A wrong or mismatched DOMPurify file blanking the app.** If the hash does not match the file the browser receives, the browser refuses the script, `DOMPurify` is undefined, `window.safeHTML` falls back to an escaper (screens show markup as text) and the direct `DOMPurify.sanitize` print/preview calls throw. Mitigation: hash from the generator script plus an independent local `openssl`/Node check against the npm file, test B2, and the sweep's first stop.
2. **The sanitizer getting weaker or breaking a screen.** 3.0.5 to 3.4.11 spans many releases (stricter XML-safe handling, attribute and namespace fixes). Danger directions: a hostile fixture surviving (security) or a functional attribute (`data-click` tokens, iframe `allow`, video attributes, `style`) being dropped (broken screens, since the allow-list in `neogleamz-engine.js:56` is long). Mitigation: golden diff against the real 3.0.5 output in the browser, the Jest fixture suite on the exact `purify.min.js`, and the rule that any lost functional attribute stops the task. Also note `safeHTML` sanitizes but does not escape (CLAUDE.md § DOM security): nothing here changes that.
3. **Camera scanner after dropping the head copy.** The head copy loaded earlier than the bottom one; code only calls it on click, and no inline block touches it at load, but a late-defined global is exactly the kind of thing that fails only on a real device. Mitigation: global check at stop 1, modal and device-list checks at stop 3, owner scan on a real camera.
4. **CSP/test coupling and silent re-growth.** `unpkg.com` must leave `script-src` in the same commit or the page test goes red; conversely leaving it in would keep an unused host trusted. The host-set pin (A1) and duplicate-library rule (A3) must actually bite: check the mutation proofs, and that the `meta` line 10 differs from the old line by exactly one removed token.
5. **"Unused" is an absence proof.** jsPDF is declared unused from searches of `assets/js`, the inline blocks and tests. A string built at runtime (`window['js'+'PDF']`) would evade grep. Mitigation: the sweep's LABELZ and print paths (the only places a PDF export lived) plus the owner's yes; revert is one commit. Also verify `tools/remote-scanner.html` and `tools/remote-capture.html` do not rely on a global from `index.html` (they are separate pages, so they should not).

## Out-of-scope findings
This is the plan's single leftovers list (Roadmap phases and follow-ups included). Each line gets a ledger tag from the caller; suggested tags follow the arrow.
- `tests/setup.js` replaces DOMPurify with an identity stub for almost every Jest suite, so most tests never sanitize; consider loading the real package there and fixing the suites that assumed raw output [Files: tests/setup.js:65-68] → pending (suggested: 📥 Logged to Inbox, Med)
- The Master Reference says the sanitizer registers `DOMPurify.addHook('uponSanitizeAttribute')`, but no first-party code adds any hook; correct the sentence [Files: tools/SK8Lytz_App_Master_Reference.md:751] → pending (suggested: 📌 Tracked in chore/docs-and-audit-baseline-hygiene)
- `scripts/bump-system-version.js` still lists `unpkg.com` among the CDN hosts it skips; drop it once nothing loads from there [Files: scripts/bump-system-version.js:23] → pending (suggested: 📥 Logged to Inbox, Low)
- The `/dependency_diet` command text names `unpkg.com` among the current script hosts; update the list [Files: .claude/commands/dependency_diet.md:18] → pending (suggested: 📌 handled by /wind-down doc sweep, or 📥 Logged to Inbox, Low)
- `scripts/test-html5-qrcode.js` is a stray helper that loads html5-qrcode from unpkg; delete it or repoint it [Files: scripts/test-html5-qrcode.js] → pending (suggested: 📥 Logged to Inbox, Low)
- Stray non-Jest scripts with a stale allow-list copy: `tests/test-dompurify.js` and `scripts/test.js` are not run by `npm test`; delete or turn into real tests [Files: tests/test-dompurify.js, scripts/test.js] → pending (suggested: 📌 Tracked in chore/lint-and-test-hygiene)
- `package.json` uses `^3.4.5` for dompurify, so `npm update` can drift away from the pinned browser version (the new parity test would turn red); pin the dependency exactly [Files: package.json, package-lock.json] → pending (suggested: 📥 Logged to Inbox, Low)
- `scripts/generate-sri-hashes.js` keeps its own hard-coded URL list that already drifted from `index.html` once; make it read the tags from `index.html` [Files: scripts/generate-sri-hashes.js] → pending (suggested: 📥 Logged to Inbox, Low)
- Review which libraries and hosts the two `tools/*.html` pages load (they match CDN hosts but sit outside the `index.html` CSP and SRI inventory) [Files: tools/remote-capture.html, tools/remote-scanner.html] → pending (suggested: 📥 Logged to Inbox, Low; not verified in this plan)
- Other pinned libraries were not reviewed for age or fixes (supabase-js, SheetJS, Chart.js, fabric, bwip-js, qrcode 1.4.4, JsBarcode, SortableJS); a periodic version review could be a ledger task [Files: index.html:15-18,21,7564-7571] → pending (suggested: 📥 Logged to Inbox, Low)

**Ledger routing (/wind-down 2026-12-24):**
- Test setup stand-in sanitizer, stray non-Jest scripts (including the html5-qrcode helper) → 📥 Logged to chore/lint-and-test-hygiene
- Master Reference sanitizer-hook sentence → 📥 Logged to chore/docs-and-audit-baseline-hygiene
- Version-bump skip list and dependency-diet host list, exact package.json pin, SRI generator reading index.html, review of the other pinned libraries → 📥 Logged to chore/cdn-library-tidy (tokens on this task)
- tools/*.html pages outside the CSP and SRI inventory → 📌 Tracked in fix/remote-tools-followups

## Owner Questions (defaults apply if you just say "defaults")
1. **DOMPurify version:** pin 3.4.11 (the version already installed and tested; default) or a newer one if `npm view dompurify version` shows one (then `package.json` moves too)?
2. **Which html5-qrcode copy to keep:** the jsdelivr one at the bottom of the page (default) or the unpkg one in the head (then `unpkg.com` stays and jsdelivr loses one tag; no host leaves the CSP)?
3. **DOMPurify host:** jsdelivr (default; serves the exact npm file, no new host) or stay on cdnjs?
4. **Browser sweep logistics:** is the Live Server running at `http://127.0.0.1:5500`, and can you log in once in the Playwright window and test the camera scan yourself on a real device? (Default: yes.)
