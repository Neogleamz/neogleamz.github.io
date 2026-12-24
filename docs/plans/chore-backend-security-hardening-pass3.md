# Plan: Backend Security Hardening, Batch 3 of 5 (CSP first step: additive directives, `'unsafe-eval'` decision, connect-src clean-up)

**Task:** `chore/backend-security-hardening`  **Type:** security
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` (recovery stub, item 6), `docs/plans/chore-backend-security-hardening-pass1.md` ("Item 6" notes and the Roadmap Batches 3-5) and `docs/plans/chore-backend-security-hardening-pass2.md` (style reference; Batch 2 is its own batch and is not touched here).
**Written:** 2026-12-24 by the implementation planner; revised the same day with the file mapper's and security scout's corrections. Wording is neutral (public repository): configuration category and fix only. The CSP text is already public in `index.html`, so quoting it adds no new exposure.
**Live checks:** none needed. This batch touches no database; no Supabase query was run for it. No `.env` file was read.

## Batch split (plain English)
| Batch | What it does | Status |
|---|---|---|
| 1 of 5 | Telemetry views, edge-function CORS, replay audit row, anonymous table policies. | Shipped |
| 2 of 5 | Database function execute rights. | Own plan |
| **3 of 5 (this plan)** | First CSP step: add three safe directives, test whether `'unsafe-eval'` can go, remove the unused connect-src entries. One line in `index.html` plus one test. | Planned |
| 4 of 5 | Move the 6 inline `<script>` blocks of `index.html` into external files. | Roadmap (tracked) |
| 5 of 5 | Remove `'unsafe-inline'` from `script-src`. | Roadmap (tracked) |
CSP (Content-Security-Policy) is the browser rule list that says which scripts, connections, frames and forms the page may use. Ours is a `<meta>` tag at `index.html:10`.

## Goal / Architecture
Make the page's browser rule list stricter where it costs nothing, and learn (with a real browser test, not a guess) whether the loosest script permission, `'unsafe-eval'` (allows turning text into running code), is needed by anything.

Scope, all in the `index.html:10` meta line:
- (a) Add `object-src 'none'; base-uri 'self'; form-action 'self'`. Proven safe by search: no `<object>`, `<embed>` or `<base>` anywhere; the only `<form>` (`index.html:3595`) has no `action` attribute.
- (b) Remove `'unsafe-eval'`, **only after the browser pass**. First-party code has 0 `eval`, `new Function` and string timers; supabase-js and DOMPurify are proven clean by grep; **SheetJS xlsx 0.20.1 is the least certain**, so XLSX import/export is tested first, then html5-qrcode (camera scan), fabric and bwip-js (LABELZ designer) and Chart.js. Console text to watch: "Refused to evaluate".
- (c) Remove the unused `connect-src` entries `https://cdn.jsdelivr.net`, `https://cdnjs.cloudflare.com`, `https://unpkg.com` and `https://unavatar.io` (`unavatar.io` is only used as an image source, which `img-src` already covers; scripts load under `script-src`). **Keep** `'self'`, `https://qefmeivpjyaukbwadgaz.supabase.co`, `https://*.supabase.co`, `wss://*.supabase.co`, `http://127.0.0.1:4000` and `https://corsproxy.io`.
- (d) Optional, low risk: drop `cdn.jsdelivr.net`/`cdnjs.cloudflare.com` from `style-src` and `cdnjs.cloudflare.com` from `font-src` (nothing is known to load from them). Default: **leave them in** unless the browser pass confirms no icon or font is lost (about 39 `fa-solid` icon classes have no visible stylesheet source).
- (e) Optional: move the meta tag above the `system-version.js` script (`index.html:4` in the current file; the mapper cites line 5) so the policy also covers that script. Default: leave and track.
- Do **not** add `upgrade-insecure-requests`: it would rewrite the `http://127.0.0.1:4000` calls to https and break the local engine.

Current shape (verified by reading):
- Today's directives: `default-src 'self'`; `script-src 'self' 'unsafe-inline' 'unsafe-eval'` plus four CDN hosts (`cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`, `cdn.sheetjs.com`); `style-src`, `font-src`, `connect-src`, `img-src 'self' data: https: blob:`, `child-src`, `frame-src 'self' blob: https:`, `worker-src`, `media-src`. **No** `object-src`, `base-uri` or `form-action`; these do not fall back to `default-src`, so today they are wide open. Comment lines 6-9 already record that `report-uri` is ignored in a meta tag.
- The page loads exactly **13 external scripts**, all with `integrity` + `crossorigin` (lines 15-21, 7564-7572), from exactly the four allowed hosts: supabase-js 2.110.0, SheetJS xlsx 0.20.1, chart.js 4.5.1, chartjs-plugin-datalabels 2.0.0, DOMPurify 3.0.5, html5-qrcode 2.3.8 (loaded twice, unpkg and jsdelivr), sortablejs 1.15.7, JsBarcode 3.11.6, qrcode 1.4.4, fabric 7.4.0, bwip-js 3.4.1, jsPDF 4.2.1. Every other script is same-origin. No script is created dynamically.
- Some bundles probe with `Function("return this")` inside a try/catch; those log a violation but still work, so the browser pass must separate "logged and harmless" from "something broke".
- One thing to prove in the browser: PDFs shown in `<iframe>`s (SOP media, `production-module.js:41` and `:1792`, and the `click_openPdf` button) must still render with `object-src 'none'`.
- The `connect-src` entries kept:
  - `http://127.0.0.1:4000` is **used**: the owner's local engine / vault backup panel (`system-tools-module.js`), reached from NEXUZ → BRAINZ ("CONNECT ENGINE", `btnEngineConnect`, `index.html:3175`). It is also called once on page load, which logs a connection-refused error when the engine is off (not a CSP block). It is not a "QA logger" (pass 1's wording was imprecise; `scripts/qa-logger.js` is a different server). Removing it would break a real feature.
  - `https://corsproxy.io` is **used** in one place: `socialz-module.js:749-750`, SOCIALZ → ROSTER → "Migrate Avatars". Running it writes data, so the read-only sweep cannot exercise it. It stays this batch; reviewing this third-party host dependency is a separate follow-up.
- Limits of a meta-tag CSP (tracked limitations, not tasks): `frame-ancestors`, `report-uri`/`report-to` and `sandbox` are ignored in a `<meta>` CSP, and GitHub Pages cannot set HTTP headers, so clickjacking protection and violation reporting are not available at this host. A meta CSP also only covers content **after** it: `assets/js/system-version.js` (same-origin) loads before the tag. Nonces are impossible on a static host, so the end state is external files plus hashes (Batches 4-5).

## Type
`[Type: security]` kit: threat-model each directive, `node scripts/xss-audit.js` (no HTML/JS sink changes expected, output unchanged), read-only browser verification, neutral ledger wording. No `[Type: backend]` work (no SQL, no edge function).

## Global Constraints
- Vanilla JS only; no `var` in new code (the one new file is a CommonJS Jest test using `const`/`let`); **no new npm package or CDN library** (dependency gate; Jest and Node built-ins only; no build step).
- Web Bluetooth only: not touched.
- Flexbox / 48px tap zones / **Close** buttons / 4-state UX / `window.executeWithButtonAction` (Save → Saving... → Saved!) / zero-refresh render re-invocation: **not applicable**, because no button, modal or screen is added or changed and nothing mutates the database. Re-invoked render functions: none. The regression to watch instead is any existing screen that silently stops working under the stricter CSP; the sweep covers that.
- XSS: no new HTML sinks and no edit to any `.js` file. If that ever changes, only the allowed patterns apply (direct `window.safeHTML(x)`, `textContent`; never the ternary). Run `node scripts/xss-audit.js`; expected output unchanged. Known blind spot: inline `on*` event-handler attributes exist at `index.html:5815`, `7448`, `8244` and `8309` (the pass 1 plan's "zero inline handlers" was wrong); they only matter for Batch 5 because `'unsafe-inline'` stays now.
- RLS: no policy change; RLS stays the only data boundary. CSP is a browser-side second layer.
- Staging before merge: all verification runs against the owner's local Live Server (`http://127.0.0.1:5500`) on the feature branch, never the live site. Claude never types credentials, never uses `browser_run_code_unsafe`, saves screenshots only under `scratch/`, and presses nothing that writes data. Never stop port 5500.
- Ledger/Master Reference edits go in a separate `chore(ledger)` commit (the pre-commit hook enforces it).

## Files Touched (exact)
One implementer; no parallel groups (two files, disjoint by nature).
- `index.html` (edit: **line 10 only**, the content of the existing CSP meta tag. Only if the owner opts into item (e): additionally move that one tag above the `system-version.js` script; nothing else in the file)
- `tests/csp-policy.test.js` (new)

After validation, in a separate `chore(ledger)` commit (not a parallel code agent):
- `tools/SK8Lytz_App_Master_Reference.md` (CSP bullets near lines 752-755: new directives, the `'unsafe-eval'` result with library/version if kept, the connect-src decisions, the meta-tag limitations)

Scratch only (gitignored): `scratch/csp-libs/`, `scratch/csp-sweep-baseline.md`, `scratch/csp-sweep-trial.md`, `scratch/xss-before.txt`, `scratch/xss-after.txt`.
Not touched: every `assets/js/*.js` file, `index.html` outside line 10 (inline scripts are Batches 4-5), `supabase/*`, `package.json`, the baseline plans.

## Approach (ordered steps; verify commands included)

### Step 0. Branch and baseline
- Confirm `git branch --show-current` is the task branch. Run `npm test` once and note the pass count.
- Verify: `node scripts/xss-audit.js > scratch/xss-before.txt`.

### Step 1. Write the test first (red)
Create `tests/csp-policy.test.js` (source-reading, Node environment; style of `tests/edge-function-security.test.js`). Details in Test Plan. Verify it fails for the right reasons: `npx jest tests/csp-policy.test.js` → failures on `object-src`, `base-uri`, `form-action`, the `'unsafe-eval'`-absent pin and the removed-hosts-absent pin (the last two written to the default decision, so they fail until step 4).

### Step 2. Static screen of the libraries for `'unsafe-eval'` hints (local, read-only)
Evidence before the browser run, not a substitute for it.
- Put each pinned library file in its own new empty directory under `scratch/csp-libs/` (downloads are untrusted data: never execute them; no interpreter run from inside those directories). Check each file's bytes against the `integrity` hash already in `index.html` (`openssl dgst -sha384 -binary <file> | openssl base64 -A`).
- Search each for `new Function`, `eval(`, `Function(`, `WebAssembly`, string-argument `setTimeout`. Write one line per library and version into `scratch/csp-sweep-baseline.md`: "none", or the hit and whether it is a harmless `Function("return this")`-style probe. Start with xlsx 0.20.1.
- If any library uses `WebAssembly`, the narrower `'wasm-unsafe-eval'` would replace `'unsafe-eval'`.
- Verify: 13 rows (12 distinct libraries; html5-qrcode appears twice with the same hash).

### Step 3. Browser violation sweep, baseline then trial (READ-ONLY; procedure in Test Plan)
- **Baseline pass** with the current CSP records pre-existing noise (anything the IDE Live Server injects; connection-refused messages for the local engine, which are not CSP blocks).
- **Trial pass** with the proposed CSP edited into the working-tree meta tag (step 4).
- Decision rule for `'unsafe-eval'`:
  - **Remove** if the trial shows **no functional break** on any listed screen. A violation that is logged but caught harmlessly (the probe case) does not block removal; list each one (library, version, message) in the commit message.
  - **Keep** if any screen breaks or a feature throws a CSP `EvalError`. Bisect by re-adding only `'unsafe-eval'`, repeat the failing screen, name the library and version, keep the token, and record the pair in a comment above the test pin and in the Master Reference. No replacement-library hunt here (dependency gate; leftover).
  - If the break is WebAssembly only, use `'wasm-unsafe-eval'`.

### Step 4. The one-line edit in `index.html:10`
Default result (if the sweep is clean; adjust `'unsafe-eval'` per the rule and optional items per the owner's answers):
- **Add** at the end of the policy: `object-src 'none'; base-uri 'self'; form-action 'self';`
- **Remove** `'unsafe-eval'` from `script-src`.
- **Remove** from `connect-src`: `https://cdn.jsdelivr.net`, `https://cdnjs.cloudflare.com`, `https://unpkg.com`, `https://unavatar.io`.
- **Keep** in `connect-src`: `'self'`, the pinned project host, `https://*.supabase.co`, `wss://*.supabase.co`, `http://127.0.0.1:4000`, `https://corsproxy.io`.
- **Optional (d)**, owner says yes and no icon/font lost in the sweep: drop `https://cdn.jsdelivr.net` and `https://cdnjs.cloudflare.com` from `style-src` and `https://cdnjs.cloudflare.com` from `font-src`. Default: leave them.
- **Optional (e)**, owner says yes: move the meta tag above the `system-version.js` script. Check first how the version-stamp tooling edits that script line (the `?v=` stamp). It makes the diff more than one line. Default: leave and track.
- Leave every other directive byte-for-byte unchanged; do not touch the HTML comment above the tag; keep exactly one meta CSP tag in `<head>`.
- Single targeted `Edit` on that line. Verify: `git diff --stat` shows `index.html | 2 +-` (one line) and nothing else; `npx jest tests/csp-policy.test.js` is green.

### Step 5. Re-run the sweep on the exact final text, then the validation swarm
- Trial pass = final pass if nothing changed after step 3; save to `scratch/csp-sweep-trial.md`.
- Before committing, the dispatcher runs the xss-validator, test-lint-runner and test-guide-generator in parallel.

### Step 6. Whole-suite checks
- `npm test` (all pass; one new suite), `npx eslint .` (no new warnings), `node scripts/xss-audit.js > scratch/xss-after.txt` and compare with `scratch/xss-before.txt` (identical).
- Implementers never commit; the dispatcher makes one batch commit after validation, then a separate `chore(ledger)` commit for the Master Reference.

### Rollback plan (one line)
- **Before merge:** `git restore index.html` on the branch.
- **After merge/ship:** the change is one meta line, so revert it: `git revert <batch commit>` on a `fix/csp-revert` branch, then `/ship-it` (only `chore(ledger)`/`chore(release)` commits may go straight to `main`). GitHub Pages republishes within a minute or two; browsers that cached `index.html` may keep the old page for about 10 minutes (a hard reload skips the cache).
- Partial emergency (one directive misbehaves): put only that token back (for example re-add `'unsafe-eval'` or one connect-src host) rather than reverting everything; the test pins state the intended policy.

## Test Plan

### Automated: `tests/csp-policy.test.js` (in `npm test`; Node environment; reads `index.html` and `assets/js/*.js` as text)
A tiny parser (split on `;`, trim, first token is the directive name) plus pure rule functions, so each rule can be fed a known-bad policy string to prove it bites.
1. **One policy, in the head:** exactly one `<meta http-equiv="Content-Security-Policy"` tag, matched on the tag itself (the HTML comment at lines 6-9 mentions `report-uri` and must not be parsed); before `</head>`.
2. **No duplicate directive names** (browsers use only the first).
3. **Exact pins:** `default-src` is `'self'`; `object-src` is `'none'`; `base-uri` is `'self'`; `form-action` is `'self'`.
4. **`'unsafe-eval'` absent** from `script-src` (pinned by a constant `EXPECT_UNSAFE_EVAL = false`; if the sweep keeps it, the constant flips to true with a comment naming the library and version that needs it). `'unsafe-inline'` in `script-src` is pinned present with the comment "Batch 5 removes this and flips the pin".
5. **Script sources are tight:** no `*`, no scheme-only source (`https:`, `http:`, `data:`, `blob:`), no wildcard subdomain, no `'unsafe-hashes'`; every host is a full `https://host` origin.
6. **Bidirectional host check (so later batches can tighten safely):** the set of origins in `script-src` equals the set of origins of the external `<script src="https://...">` tags in `index.html`, each side contained in the other.
7. **connect-src:** no bare `*`, no scheme-only source; **removed hosts absent** (`https://cdn.jsdelivr.net`, `https://cdnjs.cloudflare.com`, `https://unpkg.com`, `https://unavatar.io`); **required hosts present** (`'self'`, `https://qefmeivpjyaukbwadgaz.supabase.co`, `https://*.supabase.co`, `wss://*.supabase.co`, `http://127.0.0.1:4000`, `https://corsproxy.io`; the last two via constants `EXPECT_LOCAL_ENGINE` and `EXPECT_CORS_PROXY` that follow the owner's answers); `upgrade-insecure-requests` absent (it would break the http local-engine calls); every literal absolute URL passed to `fetch(` in `assets/js/*.js` and `index.html` has its origin allowed by `connect-src` (exact match or the Supabase wildcard).
8. **Directive justification guards:** no `<base`, `<object`, `<embed` or `<applet` in `index.html` or `assets/js/*.js`; every `<form` in `index.html` has no `action=` attribute.
9. **Supply-chain guard (existing property, now pinned):** every external `<script src=` has `integrity="sha384-` and `crossorigin`.
10. **Meta-limitation guard:** the policy must not contain `frame-ancestors`, `report-uri`, `report-to` or `sandbox` (ignored in a meta tag; adding them only gives false confidence).
- Fail-first: step 1 shows red; step 4 turns it green. Mutation proof: in scratch, break each pin (add `*` to `script-src`, add an unused host, delete `form-action`, re-add a removed host) and confirm the matching test fails; the bad-policy self-test cases inside the file keep this permanent.
- Run: `npx jest tests/csp-policy.test.js`, `npm test`, `npx eslint .`, `node scripts/xss-audit.js`. Expected: all pass; xss-audit output unchanged.

### Browser violation sweep (Claude drives Playwright; READ-ONLY; owner logs in)
Environment: the owner's Live Server, `http://127.0.0.1:5500`, serving the task branch's working tree with the edited meta line. Claude does not start or stop it; if it is not running, Claude asks the owner. Not the live site. Hard reload to avoid cached files.
Setup:
1. Open the page; **the owner logs in themselves** in that window and says "ready". Claude never types a password.
2. Violations come from two places: (a) browser console messages since navigation (Chrome writes "Refused to ... because it violates the following Content Security Policy directive" for every block, including load-time ones; "Refused to evaluate" for eval); (b) a `securitypolicyviolation` listener that Claude registers with a read-only evaluate call after login, storing `{violatedDirective, blockedURI, sourceFile, lineNumber}` in a page variable read after each tab. Do not reload between stops (the listener would be lost).
3. At each stop, read both records and note any visible broken state (blank chart, missing icon, endless spinner, error toast). Distinguish a CSP block from an ordinary network failure (connection refused to port 4000 is not a CSP block).

Stops (Hub tabs from the Master Reference; open/inspect only):
- **First, the libraries flagged least certain:** (1) **XLSX export**: SOCIALZ → ROSTER → Export (local download, no write); (2) **XLSX read**: NEXUZ → BRAINZ → INSPECT TEST FILE, and, only after Claude has read the handler and confirmed the "INGEST TEST FILE" sandbox buttons in IMPORTZ/SALEZ only parse and never write, one small test file there (otherwise the owner runs it); (3) **html5-qrcode**: FULFILLZ → BARCODZ camera scan modal (open, allow camera if asked, Close); (4) **fabric and bwip-js**: FULFILLZ → LABELZ designer (draw, add a barcode element, preview; no save); (5) **Chart.js**: STOCKPILEZ → DATAZ and REVENUEZ → STATZ. Watch for "Refused to evaluate" in each.
- **Icon/font check** (only if optional item d is on): compare icons and fonts on every tab against the baseline pass; any missing icon means keep those style/font entries.
- **Login screen and first load** (logged out, then after login): supabase-js, realtime websocket, all 13 scripts, fonts, icons.
- **STOCKPILEZ** → STOCKZ, DATAZ, EDITZ; open (then Close) SNAPSHOTS, CYCLE COUNTS, VELOCITYZ; open LOW STOCKZ REPORT.
- **MAKERZ** → RECIPEZ (open MANAGER, then Close), BATCHEZ (open a batch with SOP media: a **PDF attachment must render in its iframe**, an image and a video open in the media modal; open Print SOP and Print List previews, close without printing), LAYERZ (list only).
- **FULFILLZ** → PACKERZ (📄 View PDF, 🎥 Play Video), BARCODZ (barcode/QR preview), LABELZ (see above; do **not** save or print batch).
- **REVENUEZ** → ORDERZ (open ACTUAL NET and SANDBOX NET, then Close), STATZ (charts with data labels; open PROFIT FORENSICZ; Export CSV download and Print P&L preview are client-side only), SIMULATORZ (open CEO terminal and LTV modals, then Close).
- **SOCIALZ** → ROSTER (avatars load as images; Grid/Row toggles; Analytics modal). Open Migrate Avatars only to see it render; **do not start it** (it calls the third-party proxy and writes data).
- **NEXUZ** → IMPORTZ, SALEZ (view only), BRAINZ (open LAUNCH SCRAPER then Close; CONNECT ENGINE ping to port 4000 is read-only: record connected or refused and that **no CSP block** appears for `127.0.0.1:4000`; EXPORT BACKUP only if the owner agrees: it reads many tables and downloads a file but writes nothing).
- **Never press:** Save, Delete, Import, Backfill, Restore, Reset, Finalize, Commit, Force Sync, Replay, Migrate Avatars start, Clear Archive, any status-advance button.
- Output: `scratch/csp-sweep-baseline.md` and `scratch/csp-sweep-trial.md`, one row per stop (stop, CSP messages with count and text, visible result, verdict ok / harmless caught probe / broken). The dispatcher shows the owner a summary.

### Manual (owner; the final tagged guide is generated at task end)
- After merge and live: **[READ-ONLY]** open `https://neogleamz.github.io`, log in, confirm the Hub tabs load and one chart and one SOP PDF attachment render. If blank, hard-reload once, then tell Claude (rollback above).
- **[READ-ONLY]** NEXUZ → BRAINZ → CONNECT ENGINE with the local engine running: still "ENGINE CONNECTED".
- **[WRITES DB]** (owner only, optional) SOCIALZ → ROSTER → Migrate Avatars on one skater: still reaches the proxy.

## Production Changes (owner approval)
Your "proceed" approves all of the following, once:
- **No database changes, deploys or data writes.** No SQL file, no edge function, no migration, no production data write. The only change is one line in `index.html` (plus a test file); it reaches the public site through the normal `/ship-it` merge to `main`, which republishes the static GitHub Pages site (the usual code merge, not a separate deploy step).
- The browser sweep reads the owner's local copy only and writes nothing to any database.
- Rollback: revert the single meta line (see Rollback plan).

## Database Changes
None. No table, column, policy, grant or view is added or changed; no rollback SQL; no `## Database Schemas` update. (The Master Reference CSP bullets near lines 752-755 are updated in the ledger commit, listed under Files Touched.)

## UI Topology
None. No button, modal or element is added, removed or moved; no Mermaid blueprint edit.

## Review Focus (riskiest first)
1. **Removing `'unsafe-eval'` breaking a screen the sweep did not reach.** xlsx 0.20.1 is the least certain library (import and export first), then html5-qrcode, fabric, bwip-js, Chart.js; a rare path (export, print, barcode type) could use runtime code generation. Mitigation: static screen, the sweep order above, the "harmless caught probe vs real break" rule, and a one-token rollback. Be strict about what counts as clean.
2. **`object-src 'none'` against PDF/media iframes and print windows** (SOP media PDF iframe, `click_openPdf`, `about:blank` print windows that inherit the page policy). Confirm a PDF renders in the iframe on the Live Server.
3. **connect-src clean-up breaking something the sweep cannot safely run.** The four removed entries have no caller (searched); the kept two (local engine, proxy) serve features the sweep cannot run (backup/restore need the owner's engine; Migrate Avatars writes data). The test's "every literal `fetch(` origin is allowed" rule carries the weight there, and `upgrade-insecure-requests` must stay out.
4. **The test must bite and parse the right text.** Read the meta tag, not the comment; catch an unused extra script host and an unlisted loaded host; fail on `*`, scheme-only sources, `frame-ancestors`/`report-uri` (no effect in a meta tag), duplicate directives; ratchet pins for `'unsafe-eval'` and `'unsafe-inline'` fail on silent re-adds.
5. **False sense of security and staging gaps.** A meta CSP gives no clickjacking protection or reports; one same-origin script loads before the meta tag; the Live Server may inject its own script/socket (record it in the baseline pass so it is not mistaken for a block); a bad CSP can blank the whole app, so a Live Server run on the exact final line is mandatory before merge, and browser caching can delay a rollback by minutes.

## Out-of-scope findings
This is the plan's single leftovers list (Roadmap phases and follow-ups included). Each line gets a ledger tag from the caller; suggested tags follow the arrow.
- Roadmap Batch 4 (CSP): move the 6 inline `<script>` blocks of `index.html` into external files with the same load order [Files: index.html, assets/js/*] → pending (suggested: 📌 Tracked in chore/backend-security-hardening)
- Roadmap Batch 5 (CSP): remove `'unsafe-inline'` from `script-src`; hash anything that must stay; note the IDE Live Server's injected inline script will need handling when testing that batch [Files: index.html] → pending (suggested: 📌 Tracked in chore/backend-security-hardening)
- Inline `on*` event-handler attributes at `index.html:5815`, `7448`, `8244`, `8309` will block removing `'unsafe-inline'`; convert them to the delegator tokens as Batch 5 preparation [Files: index.html:5815,7448,8244,8309, assets/js/system-event-delegator.js] → pending (suggested: 📌 Tracked in chore/backend-security-hardening)
- `frame-ancestors` and violation reporting cannot be set in a meta-tag CSP and GitHub Pages cannot send headers; tracked limitation, only resolvable by moving to a host with header control [Files: index.html:6-10] → pending (suggested: 🚫 No task: by design, already recorded in the code comment and Master Reference)
- One script (`assets/js/system-version.js`) loads before the CSP meta tag, so the policy does not cover it; move the meta tag first in `<head>` after checking the version-stamp tooling (skipped here unless the owner opts into item e) [Files: index.html:4-10, scripts/] → pending (suggested: 📥 Logged to Inbox, or append to Batch 4)
- Optional style/font host clean-up (item d) if not done in this batch: drop `cdn.jsdelivr.net`/`cdnjs.cloudflare.com` from `style-src` and `cdnjs.cloudflare.com` from `font-src` once the icon source of the ~39 `fa-solid` classes is understood [Files: index.html:10] → pending (suggested: 📥 Logged to Inbox)
- `img-src` allows any `https:` host and `frame-src` allows any `https:` page; tighten to the hosts actually used once an inventory exists [Files: index.html:10] → pending (suggested: 📥 Logged to Inbox)
- Review the third-party host dependency in connect-src, or retire the one admin tool that uses it if finished (depends on Owner Question 3) [Files: index.html:10] → pending (suggested: 📥 Logged to Inbox)
- html5-qrcode 2.3.8 is loaded twice (`index.html:20` from unpkg and `:7568` from jsdelivr); keep one [Files: index.html:20,7568] → pending (suggested: 📥 Logged to Inbox)
- jsPDF (`index.html:7572`) is loaded but unused; remove it or find its caller (dependency diet) [Files: index.html:7572] → pending (suggested: 📥 Logged to Inbox)
- The browser loads DOMPurify 3.0.5 while `package.json` has 3.4.x; align the versions, with a new SRI hash (dependency gate applies) [Files: index.html:19, package.json] → pending (suggested: 📥 Logged to Inbox)
- Sandbox mode points at a local address on port 54321 that the CSP does not allow; decide whether sandbox mode is still used and add or drop it [Files: assets/js/system-tools-module.js, index.html:10] → pending (suggested: 📥 Logged to Inbox)
- The main plan wrongly claims "zero inline handlers" (four exist, see above); stale ledger notes about SRI and dev URLs need correcting [Files: docs/plans/chore-backend-security-hardening-pass1.md, tools/SK8Lytz_Bucket_List.md] → pending (suggested: 📌 Tracked in chore/docs-and-audit-baseline-hygiene)
- Local developer tool: add a request-origin allowlist and input validation [Files: local developer tooling] → pending (suggested: 📥 Logged to Inbox; neutral wording on purpose, details stay out of the public repository)
- If `'unsafe-eval'` has to stay: name the library and version that needs it and evaluate a pinned replacement or different build (dependency gate applies) [Files: index.html:15-21,7564-7572] → pending (only created if the sweep keeps the token; suggested: 📥 Logged to Inbox)
- Wide `https://*.supabase.co` / `wss://*.supabase.co` wildcard sits next to the exact project host; kept on purpose now (the owner's call); revisit after Batch 5 [Files: index.html:10] → pending (suggested: 🚫 No task: by design for now, owner decision 2026-12-24)

## Follow-ups
Build and validation findings are appended here by the dispatcher after the batch runs (this planning stage has none). Leftovers and Roadmap items are in the Out-of-scope list above, which is the single leftovers list.

**Result (2026-12-24):** the browser sweep on the Live Server confirmed `'unsafe-eval'` can go. All 13 pinned library files were downloaded and matched their SRI hashes; 12 contain no eval-style code and html5-qrcode has one `Function("return this")` fallback that modern browsers never reach. In the page, all 12 libraries ran their real draw/encode paths under the new policy (XLSX write and read-back, JsBarcode, bwip-js, qrcode, fabric, Chart.js with datalabels, SortableJS, html5-qrcode setup, DOMPurify, jsPDF) with 0 policy violations; the STATZ charts drew; a PDF in an iframe still renders with `object-src 'none'`; a probe confirmed eval and `new Function` are now blocked. Note for future sweeps: Playwright's evaluate call allows eval while it runs, so probes must run on a timer, and clicks must be real clicks.

**Tags for the Out-of-scope list above:**
- Batch 4 and Batch 5 → 📌 Tracked in chore/backend-security-hardening
- Inline event-handler attributes → 📥 Logged to chore/backend-security-hardening
- Meta-tag limits (frame-ancestors, reporting) → 🚫 No task: by design
- Version script loads before the policy tag → 📥 Logged to chore/backend-security-hardening (Batch 4, commit 61c88cc)
- Style/font host clean-up → 📥 Logged to chore/backend-security-hardening
- Broad img-src / frame-src → 📥 Logged to chore/backend-security-hardening
- Third-party host review → 📥 Logged to chore/backend-security-hardening
- html5-qrcode loaded twice → 📥 Logged to Inbox
- jsPDF loaded but unused → 📥 Logged to Inbox
- DOMPurify version mismatch → 📥 Logged to Inbox
- Sandbox-mode local address → 📥 Logged to Inbox
- Stale plan and ledger notes → 📌 Tracked in chore/docs-and-audit-baseline-hygiene
- Local developer tool → 🚫 No task: duplicate of chore/backend-security-hardening (existing local backup service token)
- If unsafe-eval had to stay → 🚫 No task: false positive (the sweep removed the token)
- Wide Supabase wildcard → 🚫 No task: by design

**Build and validation findings:**
- Hub backup export stops before writing because two database tables are missing from its known-table lists → 📥 Logged to Inbox
- The Hub calls the local backup service on every page load (console error when it is off) → 📥 Logged to Inbox
- `media-src` may block SOP videos served from storage; compare with a baseline run → 📥 Logged to Inbox
- Unused chart helper in socialz-module.js references an undefined variable → 📥 Logged to Inbox
- Plan and Master Reference labels: SOCIALZ export is CSV (not SheetJS); DATAZ and VELOCITYZ draw no charts → 📌 Tracked in chore/docs-and-audit-baseline-hygiene (token added)
- A Jest worker does not exit cleanly; index.html has no lint coverage → 📌 Tracked in chore/lint-and-test-hygiene (token added)
- DOMPurify-fallback test noise and the stale legacy ESLint config → 📌 Tracked in chore/lint-and-test-hygiene
- qa-dashboard.html banned ternaries (lines 120, 125) → 📌 Tracked in chore/security-debt-b8

## Owner Questions (defaults apply if you just say "defaults")
1. **`'unsafe-eval'`:** remove it if the browser sweep shows nothing needs it (default: yes). If a library needs it, keep it and record which one and its version (default: keep only the proven need; no replacement library in this batch). Is a "logged but harmless" probe from a library acceptable (default: yes)?
2. **Local backup/engine address (`http://127.0.0.1:4000`):** keep (default: yes; NEXUZ → BRAINZ uses it for the SQL vault backups and sandbox start), or remove (those buttons would stop working)?
3. **Third-party proxy (`https://corsproxy.io`):** keep for now (default: yes; it powers SOCIALZ → ROSTER → Migrate Avatars). Is that tool still in use? If it is finished, say so and the proxy entry (and later the tool) goes.
4. **Unused connect-src entries** (three CDN hosts and `unavatar.io`; no code calls them): remove (default: yes).
5. **Optional extras (d) and (e):** (d) also drop the unused CDN hosts from `style-src`/`font-src` if no icon or font is lost? (default: no, leave them); (e) move the CSP tag above the version script at the top of the page so it covers that script too? (default: no, track it).
6. **Browser sweep logistics:** is the Live Server running at `http://127.0.0.1:5500`, and can you log in once in the Playwright window when asked? Include NEXUZ → BRAINZ EXPORT BACKUP (read-only, downloads a file) and a test file in the ingest sandbox (only if Claude confirms it writes nothing)? (Default: yes to all.)
7. Approve Roadmap Batches 4-5 (move inline scripts out, then remove `'unsafe-inline'`) as later batches, each with its own plan and approval? (Default: yes; already tracked.)
