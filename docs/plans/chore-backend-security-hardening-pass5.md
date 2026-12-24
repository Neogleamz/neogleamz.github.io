# Plan: Backend Security Hardening, Batch 5 of 5 (remove `'unsafe-inline'` from `script-src`)

**Task:** `chore/backend-security-hardening`  **Type:** security + ui
**Baselines (read-only, not edited):** `docs/plans/chore-backend-security-hardening.md` (recovery stub), `-pass1.md` (Roadmap Batches 3-5), `-pass3.md` (first CSP step), `-pass4.md` (style reference; Batch 4 moved every inline `<script>` block out of `index.html`).
**Written:** 2026-12-24 by the implementation planner. Wording is neutral (public repository): configuration category and fix only. The CSP text is already public in `index.html`. No `.env` file was read.
**Live checks:** only read-only queries were run (`information_schema.columns` and one aggregate `SELECT` on `label_templates`: 1 stored template, none of its values contains an angle bracket or an entity-like `&...` text). No INSERT/UPDATE/DELETE/DDL. This batch has no database change.

## Batch split (plain English)
| Batch | What it does | Status |
|---|---|---|
| 1 of 5 | Telemetry views, edge-function CORS, replay audit row, anonymous table policies. | Shipped |
| 2 of 5 | Database function execute rights. | Shipped |
| 3 of 5 | First CSP step: three new directives, `'unsafe-eval'` removed, unused connect-src hosts removed. | Shipped |
| 4 of 5 | Inline `<script>` blocks moved into external files; CSP tag moved above every script. | Done on this branch (`c631af6`), not yet shipped |
| **5 of 5 (this plan)** | Convert the last 13 inline event-handler lines in `index.html` (12 hover lines, 1 drag handle), then delete `'unsafe-inline'` from `script-src`. **After this batch the browser refuses every inline script and every `on...=` attribute.** | Planned |

Plain-English glossary:
- **CSP** (Content-Security-Policy): the browser rule list for what a page may run or connect to; ours is a `<meta>` tag at `index.html:9`.
- **`'unsafe-inline'` in `script-src`**: the one permission that lets JavaScript typed directly into the HTML run. It also covers `onclick=`-style attributes (`script-src-attr` falls back to `script-src`). Removing it means only files from our own site and the four pinned CDN hosts can run script. That is the main protection against an injected `<script>` or `onerror=` payload.
- **`style-src 'unsafe-inline'`** is a separate permission for inline styling. It **stays** (inline `style="..."` is everywhere); changing it is not part of this batch.
- **Delegator**: `assets/js/system-event-delegator.js`, the one place that listens for clicks, keys and mouse events and calls the right function from a `data-...` label on the element.
- **Positive control**: a harmless test that must be blocked, run on purpose to prove the violation listener and the new policy are really active.
- **Golden master**: a saved copy of today's exact output, used to prove a change leaves the output byte-identical.

## Goal / Architecture
Make the browser refuse inline script. Because a page that depends on inline handlers would silently lose features the moment the policy flips, this batch does it in a strict order, each step proven before the next:
1. Tests first: the policy pin flips to "no `'unsafe-inline'`", the inline-handler ratchet goes from 13 to 0, plus new tests for the converted elements and the new delegator token. Show red.
2. Convert the 13 lines **while the policy is still permissive**, and prove (browser, computed styles before and after) that hover looks and the snapshot divider drag behave exactly as today.
3. Only then change the one CSP token, and run a browser sweep with a `securitypolicyviolation` listener across every library and screen.

### The 13 inline handler lines (verified by reading `index.html` on this branch)
All are `onmouseover`/`onmouseout` hover styling except the last, which is a drag handle.

| Lines | Element | What the handlers do today | Conversion |
|---|---|---|---|
| 4642, 4648 | The two photo-source cards (`click_startSOPWebcamMode`, `click_startSOPRemoteMobileMode`) inside `#sopSnapshotModal` | Hover sets `borderColor` to `#f59e0b` / `#0ea5e9`; leave resets it to `var(--border-color)` (same as the inline base `border:2px solid var(--border-color)`). | One hover class each (see "Hover conversion"). |
| 4674, 4711 (`btn-red-muted`), 4712 (`btn-green`) | Back / Discard / Save buttons of the remote-photo view | Hover sets `background` and `borderColor` inline. **But** `.btn-red-muted` (`index.html:560`) and `.btn-green` (`:567`) set `background-color` and `border` with `!important`, and an inline style without `!important` always loses to an `!important` stylesheet rule. So these JS hovers **never changed anything the user could see**. The only hover a user sees on them comes from the classes themselves (`filter: brightness(1)` for the red-muted pair, `transform: scale(1.02)` for the green one), and that stays. | **Delete the two attributes only. No new CSS.** Proven in Step 0 with computed styles (see Question 4). |
| 5037, 5038, 5053, 5054 | The four audit `-`/`+` stepper buttons inside `#stockzAuditModal` | Hover: `background` `rgba(14,165,233,0.1)` and `borderColor` `#0ea5e9`; leave: `rgba(0,0,0,0.3)` and `rgba(14,165,233,0.3)` (both equal the inline base). | One shared hover class. |
| 5125 | Edit global default lead-time button | Hover background `rgba(20,184,166,0.15)` over base `0.05`. | One hover class. |
| 5167 | Clear logs button | Hover background `rgba(239,68,68,0.15)` over base `0.05`. | One hover class. |
| 5168 | Refresh log button | Hover background `rgba(14,165,233,0.1)` over base `rgba(0,0,0,0.3)`. | One hover class. |
| 5946 | `#snapshotDashboardResizer.h-resizer` `onmousedown="window.initSnapshotDashboardResize(event)"` | Starts the snapshot dashboard pane drag (`assets/js/inventory-module.js:843`; needs the real mouse event for `clientX`; saves the width to `localStorage` key `neoSnapshotLeftWidth` on release). | `data-mousedown="mousedown_initSnapshotDashboardResize_event"` plus one new case in the delegator's existing `mousedown` listener (`system-event-delegator.js:1745`, next to `mousedown_initNeoSidebarResizer_event` at `:1754`). |

### Hover conversion (the design)
- **Why not just a stylesheet `:hover` rule:** an element's own `style="..."` beats any normal stylesheet rule. All the base looks here are inline. Two ways round it: (A) keep the base inline and write the hover rule with `!important` (an important stylesheet rule beats a normal inline value); (B) move the base properties into the class. **Default is A**: nothing about the resting look moves, so it cannot drift, and a dark/light theme rule can never accidentally out-rank a base that is no longer inline. The codebase already uses `!important` button classes (`index.html:557-572`).
- **New classes (6, semantic and scoped, no generic utilities, per CLAUDE.md UI standards):** `sop-source-webcam-card`, `sop-source-remote-card`, `stockz-audit-stepper-btn`, `stockz-audit-leadtime-btn`, `stockz-audit-clear-btn`, `stockz-audit-refresh-btn`. Checked: none of these names exists today (`.sop-*` rules start at `index.html:506`, there are no `.audit-` or `.stockz-audit` rules, and `.btn-clean` has no rules of its own).
- **Where the rules go:** the main `<style>` block of `index.html` (opens at line 26, closes at line 1726), appended just before `</style>` under its own comment header ("Hover states that used to be inline onmouseover/onmouseout; the base look stays inline so these need !important"). The builder must read lines 1700-1726 first and confirm the insert point is not inside an `@media` block.
- **The six rules (values copied from the current handlers):**
  - `.sop-source-webcam-card:hover { border-color:#f59e0b !important; }`
  - `.sop-source-remote-card:hover { border-color:#0ea5e9 !important; }`
  - `.stockz-audit-stepper-btn:hover { background:rgba(14,165,233,0.1) !important; border-color:#0ea5e9 !important; }`
  - `.stockz-audit-leadtime-btn:hover { background:rgba(20,184,166,0.15) !important; }`
  - `.stockz-audit-clear-btn:hover { background:rgba(239,68,68,0.15) !important; }`
  - `.stockz-audit-refresh-btn:hover { background:rgba(14,165,233,0.1) !important; }`
  No "leave" rules are needed: leaving simply returns to the inline base, which equals what the old `onmouseout` set. The inline `transition:all 0.2s` stays, so the fade is the same.
- **Why not delegator tokens for hover:** the delegator's `mouseover`/`mouseout` listeners (`system-event-delegator.js:2045`, `:2067`) write a telemetry log line on every hover (`window.sysLog(...)`), which the inline handlers never did, they would set inline styles from script, and hover is presentation. CSS is simpler and adds no log noise.
- **Known equal behaviour, not an improvement:** on touch screens a tap "sticks" the hover look until the next tap elsewhere, both today (emulated mouseover) and with `:hover`. Not wrapped in `@media (hover:hover)`, because the goal is that users see exactly what they see today.

### Other findings that shape this batch
- **Runtime scan (security scout, re-checked here):** zero `<script`, `createElement('script')`, `javascript:`, `setAttribute('on...')`, `new Function` or `eval(` hits in `assets/js/*.js`, and no `javascript:` or `srcdoc` hit in `index.html`. Three inline handlers remain inside run-time templates (`inventory-module.js:2673`, `system-app-core.js:1064`, `tipz-module.js:96`); the page's HTML cleaner (`window.safeHTML`) already strips them, so they never work today and Batch 5 changes nothing for them (already in the Inbox from Batch 4; not fixed here). The new test pins that the count never grows.
- **Print windows and iframes:** `window.open('')`, `about:blank` and `srcdoc` documents inherit the page's policy, and the app writes only sanitized markup with `<style>` into them. `<style>` is governed by `style-src` (unchanged), so printing keeps working. The one print document that is written without escaping is item A below.
- **Libraries:** jsPDF 4.2.1 is loaded but never called (removal tracked in `chore/cdn-library-tidy`); html5-qrcode 2.3.8 has a harmless `new Function("return this")` probe in a `try/catch` (already blocked since Batch 3 removed `'unsafe-eval'`, so no change). The camera scanner itself cannot be driven by Claude; the owner checks it (see Test Plan, owner-only).
- **Other pages:** `qa-dashboard.html`, `tools/remote-capture.html`, `tools/remote-scanner.html` have no CSP at all. Out of scope, logged below.

### Item A (optional, Question 1, default = include): an unescaped print-document write in one tool
The security scout found that one tool assembles a print document and writes it into a same-origin print frame without escaping the values it substitutes in (text values and numeric/keyword layout fields). `scripts/xss-audit.js` misses it. CLAUDE.md classes an unguarded write with dynamic data as Critical. Batch 5's strict policy already blocks script in that frame (a real mitigation), but the markup-injection sink remains, so the fix belongs with this batch.
- **Details are withheld on purpose.** To keep the public repository neutral until it is fixed, this plan does not name the file, function or flow. The dispatcher hands the builder the scout's private note (file, lines, field list) from `scratch/`, and the batch commit message and ledger text use the same neutral wording.
- **Fix (default):** escape at the point of insertion: text values through a small private helper; numeric layout fields through `Number(...)` with a safe fallback; keyword style fields (alignment, weight) through a short allow-list; leave app-generated barcode image data untouched (it is produced by the app, not typed by anyone). The helper gets a **distinct private name**, not `escHTML`: `chore/security-debt-b8` is planning `window.escHTML` in `neogleamz-engine.js`, and a collision would be a merge problem. Switching to the shared helper later is logged.
- **Not DOMPurify on the whole document:** `window.safeHTML` and DOMPurify sanitize but do not escape (CLAUDE.md DOM security), and rewriting the head could change the `@page` size or styles. The golden-master test below is the guard that the printed output stays pixel-identical.
- **Proof:** (1) before touching the code, a golden-master test captures today's exact written document for a fixed benign input; (2) new tests then show markup in a value is written as text, and an out-of-range numeric or keyword field cannot inject a style; (3) after the fix the golden master must be byte-identical. Read-only live check already done: the one stored template has no angle brackets or entities, so escaping changes nothing about stored data.
- If the owner picks "own task" it becomes a P1 ledger item in neutral wording, and Batch 5 simply does not touch that file.

## Type
`[Type: security, ui]`
- **security kit:** security scout done (findings folded in above); the **builder runs on opus** (dispatcher passes `model: opus` to the implementer: the work edits the CSP policy and the whole page's handler wiring); security check by the xss-validator on the final diff (runs `node scripts/xss-audit.js` plus the blind-spot list); `/security-review` on the batch diff before the ledger commit.
- **ui kit:** Playwright walkthrough at **1280 px and 390 px** (Test Plan; every step tagged READ-ONLY or WRITES DB); `## UI Topology` below (result: none).
- No `[Type: backend]` work: no SQL, no edge function.

## Global Constraints
- **Vanilla JS only.** Anything newly written (the delegator case, the new tests, the optional helper, scratch scripts) uses `const`/`let`, no `var`, no framework. No new npm package or CDN library (dependency gate). Jest, jsdom (already used by `tests/force-sync-enter-key.test.js`) and Node built-ins only.
- **Web Bluetooth only:** not touched.
- **Flexbox, no `position:absolute` hacks, no negative margins:** nothing new is laid out. The 6 hover rules change colors only. (Existing `position:absolute` in untouched markup is not edited; if the optional print fix touches a line that already holds one, it is moved as is.)
- **48px tap zones / Close buttons:** no button or modal is created, resized or relabelled, so existing sizes stay. The converted buttons keep their labels. Some existing close labels are non-standard (upper-case "CLOSE"); logged in Batch 4, unchanged here.
- **4-state UX (Loading / Error with fallback / Empty / Success), `window.executeWithButtonAction` (Save, Saving..., Saved!), zero-refresh:** not applicable to the edits, because no data component is added and no database write is added or changed (the hover removal and the drag token are presentation only). Render functions to re-invoke: none new. The regression to watch is any screen whose script is now refused; the sweep covers that.
- **XSS (CLAUDE.md DOM security):** this batch removes sinks and adds none. The only new script is one delegator case that calls a named function with the event. Allowed patterns only: `window.safeHTML(...)` directly (never the ternary), `textContent`/DOM building for database strings. `node scripts/xss-audit.js` must print the same or better result before and after (0 violations; the 2 advisory `qa-dashboard.html` hits unchanged). Blind spots checked by hand (CLAUDE.md list): multi-line ternaries, `if (window.safeHTML) ... else innerHTML = x` fallbacks, `${}` in attributes, bare-variable assignments, unguarded `window.open`/`href`/`src`, and files the scanner does not scan (the scanner's inline-handler rules only match `onclick|onchange|onsubmit|oninput`; already in the Inbox).
- **Supply chain / CSP:** the final `script-src` is `'self'` plus the same four pinned CDN hosts, with no `'unsafe-inline'`, no `'unsafe-eval'`, no hashes (unless the owner picks the Question 2 hash option). `style-src` is **not** changed (it keeps `'unsafe-inline'`). `connect-src`, `object-src 'none'`, `base-uri`, `form-action` unchanged. Never add `upgrade-insecure-requests` (breaks the local engine).
- **RLS:** no policy or schema change; RLS stays the only data boundary. CSP is a browser-side second layer.
- **Staging before merge:** all browser verification runs on the owner's Live Server (`http://127.0.0.1:5500`) on this branch, never the live site. Claude never types credentials, never uses `browser_run_code_unsafe`, saves screenshots only under `scratch/`, and presses nothing that writes data. Port 5500 is never stopped. (The Live Server's own injected script is blocked by the new policy: see Question 2.)
- **Ledger and Master Reference edits** go in a separate `chore(ledger)` commit after validation (the pre-commit hook enforces it). Implementer subagents never commit; one batch commit after validation.
- **Line endings:** `index.html` and the other assets are CRLF in the working tree; edits must not introduce lone LF lines (check `git diff --stat` stays small and the diff has no whole-file churn).

## Review Focus (riskiest first)
1. **A feature that silently stops working under the stricter policy** (no Jest test can see it). Covered by the browser sweep with a `securitypolicyviolation` listener, two positive controls (an injected inline script and an injected `onclick` attribute must both be reported as blocked, proving the listener works), and exercising every library: Chart.js, JsBarcode, qrcode, bwip-js, fabric, Sortable, SheetJS read, DOMPurify, supabase realtime. Anything else reported as a violation fails the batch. The camera scanner is owner-only.
2. **Hover parity, especially the three buttons whose hover is suppressed by `!important`.** The right fix there is to delete the handlers and add nothing, but that must be proven by computed styles before the edit (Step 0), not assumed. A wrong "faithful" copy of the old inline colors would visibly change those buttons. For the other six, the new `!important` hover rules must give the same computed background and border as the old JS did, in both themes.
3. **The snapshot dashboard divider drag** now goes through the delegator. The event object must reach `initSnapshotDashboardResize` (needs `clientX`), the width must still persist in `neoSnapshotLeftWidth`, and the divider must stay hidden at the narrow breakpoint (`index.html:1000`).
4. **The Live Server's own injected script** is blocked on port 5500, so the sweep sees one expected violation there. Risk: that one known entry hides a real one. Mitigation: filter by its exact signature (inline, sample text mentions the reload WebSocket) and require 0 for everything else; production is unaffected.
5. **Item A (optional): the print-document fix must keep the printed result identical** while making markup in a value harmless. Golden-master test first; read-only check shows stored data has no markup; the owner verifies one real print (owner-only, WRITES DB only if they confirm the print dialog; they can press "No").

## Files Touched (exact; for batch grouping)
Two groups, run **in order** (group 1 tests first and shown red). Within a group the files are disjoint, so the two lanes of group 2 may run as parallel agents.

**Group 1: tests (written first, expected red; the four files are disjoint)**
- `tests/csp-policy.test.js` (edit: flip two pins, fix one fixture, add new rules and self-tests; Batch 3 and 4 blocks otherwise untouched)
- `tests/inline-handler-removal.test.js` (new, source-reading: converted elements and hover rules)
- `tests/snapshot-resizer-delegator.test.js` (new, jsdom: the new `mousedown` token; style of `tests/force-sync-enter-key.test.js`)
- `tests/print-document-escape.test.js` (new, jsdom; **only if Question 1 = include**; golden master plus injection cases)

**Group 2, lane A: handlers and policy (one opus builder, serial)**
- `index.html` (edit: 13 handler lines, 6 new CSS rules before `</style>` at line 1726, the CSP token at line 9)
- `assets/js/system-event-delegator.js` (edit: one new `case` in the existing `mousedown` switch; nothing else)

**Group 2, lane B: print fix (only if Question 1 = include; may run in parallel with lane A)**
- one print-tool source file under `assets/js/` (named privately in the dispatcher's hand-off; neutral wording until fixed)

**Not touched:** `supabase/*`, `package.json`, `scripts/xss-audit.js` (its inline-handler rule gap is already in the Inbox), `scripts/nomenclature-audit.js` (it already lists `mousedown`; run it to confirm the new token is paired with its function), `assets/js/inventory-module.js` (the drag function already exists; unchanged), `assets/js/neogleamz-engine.js`, the three dead-template files, the baseline plans, the other HTML pages.

After validation, in a separate `chore(ledger)` commit (dispatcher, not a code agent):
- `tools/SK8Lytz_App_Master_Reference.md`: (1) `:278` and `:417` currently tell developers to put an inline `onmousedown` on `.h-resizer`, which contradicts the token pattern and now cannot work; rewrite to `data-mousedown="mousedown_<fn>_event"`. (2) `:754-756` CSP bullets: policy has **no** `'unsafe-inline'` in `script-src`; no inline handlers remain in `index.html`; the pins and the 0 ratchet; add "Live Server auto-reload stops (its injected script is blocked); refresh by hand"; add the sweep tip about the two positive controls. (3) A short UI standard: hover styling goes in a stylesheet class, never `onmouseover`/`onmouseout`; resizers use `data-mousedown`. (4) While there, verify the `:753` sentence about the sanitizer "preserving `onclick`/`onchange`" against `assets/js/neogleamz-engine.js:52-58` (the mapper found no `on*` in its allow-list) and correct it if stale. (5) If Question 1 = include, the `:762` print-window pattern gets a sentence that numeric and keyword fields must also be coerced or allow-listed, not only text escaped.
- `tools/SK8Lytz_Bucket_List.md`: tags, notes and leftover tokens.

Scratch only (gitignored): `scratch/batch5/` (hover before/after tables, drag evidence, sweep log, golden master source), `scratch/xss-before.txt`, `scratch/xss-after.txt`, `scratch/nomen-before.txt`, `scratch/nomen-after.txt`, `scratch/batch5-walkthrough.md`.

## Implementation Steps
Only read-only database queries were run for this plan; nothing below touches the database.

### Step 0. Branch, baselines and "before" evidence
- `git branch --show-current` must print `chore/backend-security-hardening`; `git status` clean; HEAD contains `c631af6` (Batch 4).
- Record counts: `npm test` (note passed/total), `npx eslint . > scratch/eslint-before.txt`, `node scripts/xss-audit.js > scratch/xss-before.txt`, `node scripts/nomenclature-audit.js --warn > scratch/nomen-before.txt 2>&1`.
- **Before-state browser evidence (READ-ONLY; policy still permissive; the owner is logged in on 5500):** for each of the 13 rows in the table above, with real mouse hover (`browser_hover`; wait 600 ms for the 0.2 s and 0.3 s transitions) and a read-only evaluate of `getComputedStyle`, record in `scratch/batch5/hover-before.md`: `backgroundColor`, `borderTopColor`, `filter`, `transform`, at rest and hovered, in light and dark theme (set `localStorage.theme` via evaluate and reload; restore after; do not press the theme toggle, it writes the owner's saved preference).
  - `#sopSnapshotModal` and its two sub-views are hidden by default. Reveal them only by a page-only evaluate (`style.display`), which makes no network request; reload the page after. Never click the two photo-source cards (that would start the camera or a remote capture session).
  - `#stockzAuditModal`: open by the normal read-only route (STOCKPILEZ → STOCKZ → the audit button) or reveal the same way. Do not press the stepper buttons, Clear Logs or Refresh Log during this step except by hover.
  - **Decision gate:** the three suppressed buttons (`4674`, `4711`, `4712`) are expected to show identical `backgroundColor` and `borderTopColor` at rest and hovered (the class `!important` wins). If the table shows otherwise, stop and ask the owner (Question 4) before deleting those handlers.
- **Snapshot divider before-evidence:** at 1280 px open STOCKPILEZ → STOCKZ → 📋 Snapshots. Read `#snapshotLeftPane` width. Press the mouse on `#snapshotDashboardResizer`, drag 120 px right, release; record the new width and `localStorage.neoSnapshotLeftWidth`. Restore the original localStorage value by evaluate afterwards (the key is a local UI preference, no server write). At 390 px confirm the divider is hidden.
- Verify: the three `scratch/batch5/*-before.md` files exist; `scratch/xss-before.txt` says 0 violations.

### Step 1. Tests first (Group 1; expected red)
`tests/csp-policy.test.js` (edit):
1. `EXPECT_UNSAFE_INLINE = false`; replace the comment "Batch 5 removes this and flips the pin" with "Removed in Batch 5; re-adding it must fail this test".
2. `MAX_INLINE_HANDLER_LINES = 0`; update the comment; rename the test title from "do not grow (ratchet)" to "no inline on<event>= attribute lines remain in index.html".
3. Update the file header comment: add "Batch 5 removes `'unsafe-inline'` from script-src, pins zero inline handlers, and pins the absence of other inline-script routes. Plan: docs/plans/chore-backend-security-hardening-pass5.md".
4. **Fix the good-policy fixture** in the "rule self-tests" block (the `GOOD` string near line 501 still contains `'unsafe-inline'`; with the flipped pin it would go red for the wrong reason, so remove that one token from it). The map said this fixture could stay; it cannot.
5. Add a self-test row: `["'unsafe-inline' re-added", (p) => p.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"), "'unsafe-inline' should be absent"]`.
6. New rule `script-src keyword/hash sources`: apart from `'self'` and a constant `EXPECTED_SCRIPT_HASHES = []`, no `'sha...'`, `'nonce-...'`, `'strict-dynamic'` or `'unsafe-hashes'` entry (Question 2 changes the constant, not the rule). Self-test: a hash added is caught.
7. New `describe('no other inline-script routes (Batch 5)')`, source-reading: `index.html` has no `javascript:` URL; no file in `assets/js` contains `setAttribute('on`, `createElement('script')`, `new Function(`, `eval(`, a string argument to `setTimeout`/`setInterval`, or `<script` inside a template; inline `on<event>=` attribute lines in `assets/js` are at most 3 (the three known dead template handlers; constant with the comment "tracked in the Follow-up Inbox; the sanitizer strips them"). These pin today's clean state (green on creation, so not part of the red run); if one of them is red the builder reports it instead of loosening the rule. Self-tests: each rule bites on a bad fixture.

`tests/inline-handler-removal.test.js` (new, Node environment, reads `index.html` as text):
- No `onmouseover`, `onmouseout` or `onmousedown` attribute anywhere in `index.html`.
- Each of the six converted elements (found by its `data-click` token, or `id` for the divider) carries its new class, and the main stylesheet text contains the matching `.<class>:hover` rule with the exact declarations listed in "Hover conversion", each flagged `!important`.
- The three suppressed buttons (`click_backToSOPCameraSelection`, `click_discardRemoteMobileStagedPhotos`, `click_saveRemoteMobileStagedPhotos`) keep their classes (`btn-red-muted`, `btn-red-muted`, `btn-green`) and no new class (guards against someone "restoring" a hover by accident; changes only if Question 4 is answered otherwise).
- `#snapshotDashboardResizer` has `class="h-resizer"` and `data-mousedown="mousedown_initSnapshotDashboardResize_event"`.
- The new class names are each defined exactly once in the stylesheet.

`tests/snapshot-resizer-delegator.test.js` (new, jsdom, loads the real delegator): a `mousedown` on an element carrying the token calls a stubbed `window.initSnapshotDashboardResize` exactly once with the same event object (check `clientX`); the same event on an element without the token does nothing; with the function missing it does not throw; an error thrown by the stub is caught by the delegator (goes to `sysLog`) and does not escape.

`tests/print-document-escape.test.js` (new; only if Question 1 = include): described in Step 5; written in this step so it is seen failing.

- Verify (red): `npx jest tests/csp-policy.test.js tests/inline-handler-removal.test.js tests/snapshot-resizer-delegator.test.js` fails exactly on: the `'unsafe-inline'` pin, the 0 ratchet, the missing classes/rules/token, and the delegator token. The "no other inline-script routes" and old Batch 3 and 4 blocks must pass. If anything outside that list fails, stop and report.

### Step 2. Delegator token (`assets/js/system-event-delegator.js`)
Add one case to the existing `mousedown` switch, right after `mousedown_initFlyoutResizer_event` (line ~1769-1771), in the same style as its neighbours: `case 'mousedown_initSnapshotDashboardResize_event':` then `if (typeof window.initSnapshotDashboardResize === 'function') window.initSnapshotDashboardResize(event);` then `break;`. Nothing else changes; keep the file's line endings.
- Verify: `npx jest tests/snapshot-resizer-delegator.test.js` green; `npx jest tests/url-scheme-guard.test.js tests/force-sync-enter-key.test.js` still green (both load the delegator); `git diff --stat` for the file shows additions only; `node scripts/nomenclature-audit.js --warn` reports 0 NEW findings (the token and its function are paired).

### Step 3. Convert the 13 lines (`index.html`)
Use the `Edit` tool, one line per edit, anchored on each line's unique `data-click` token or `id` (the lines are long; `Read` each one first; do not blind-replace). Never script a whole-file rewrite.
- 4642 and 4648: remove `onmouseover="..."` and `onmouseout="..."`; add `class="sop-source-webcam-card"` / `class="sop-source-remote-card"` (these two `<div>`s have no class today). Leave every other attribute, including the inline `border:2px solid var(--border-color)` and `transition:all 0.2s`.
- 4674, 4711, 4712: remove the two attributes only. Leave the class and inline style unchanged (the dead inline colors that always lose to `!important` are logged, not cleaned: no behaviour change in this batch).
- 5037, 5038, 5053, 5054: remove the two attributes; change `class="btn-clean"` to `class="btn-clean stockz-audit-stepper-btn"`.
- 5125: `class="btn-clean stockz-audit-leadtime-btn"`. 5167: `class="btn-clean stockz-audit-clear-btn"`. 5168: `class="btn-clean stockz-audit-refresh-btn"`. Remove the attributes on each.
- 5946: replace `onmousedown="window.initSnapshotDashboardResize(event)"` with `data-mousedown="mousedown_initSnapshotDashboardResize_event"`.
- Append the six CSS rules and their comment header before the `</style>` at line 1726 (after confirming it is not inside a media query).
- Do **not** touch the CSP line in this step.
- Verify: `Grep` for `onmouse` in `index.html` finds nothing; `npx jest tests/inline-handler-removal.test.js tests/csp-policy.test.js` green except the single `'unsafe-inline'` pin (the policy still has it); `git diff -U0 index.html` shows only the lines listed here (13 edited lines plus the appended CSS block).

### Step 4. Prove nothing changed visually or behaviourally (still on the permissive policy)
Browser, READ-ONLY (same method as Step 0). Reload the page (the owner stays logged in or logs in again), repeat every measurement and write `scratch/batch5/hover-after.md` and `scratch/batch5/drag-after.md`.
- **Pass criteria:** for all 13 rows, in light and dark, the computed rest and hover values equal the Step 0 table (colours compared as computed `rgb()/rgba()` strings; the six converted rows must match the old JS-set values; the three suppressed rows must match exactly the same unchanged values). The drag moves the pane by the same width (within 1 px), writes the same `neoSnapshotLeftWidth` format, and the divider is still hidden at 390 px.
- Any mismatch is fixed in `index.html` (or reported if the cause is a theme rule) before moving on. If one of the six cannot be matched with approach A, switch that element to approach B (move its base properties into the class) and re-run.

### Step 5. Item A (only if Question 1 = include; lane B; can run in parallel with Steps 2-4)
1. **Golden master first.** In `tests/print-document-escape.test.js`, load the tool's real source file in jsdom as `tests/url-scheme-guard.test.js` loads the delegator, stub the objects it reaches for (barcode library, state, queue), call the print entry point with a fixed benign input, and capture the exact string written to the print frame's `document.write`. Save that string in the test as the expected output. Run it against the **unchanged** code: it must be green. This is the pixel-identical proof.
2. **Injection cases (red):** a product name, SKU and template text value containing markup are written as text (parse the captured document and assert there is no element or attribute built from them, and the visible text equals the original string); a numeric layout field holding a string such as `1in;background:url(...)` becomes a safe number; a keyword field outside the allow-list falls back to its default.
3. **Fix** per "Item A": private escape helper (distinct name, not `escHTML`), `Number()` coercion with fallback, keyword allow-list; barcode image data unchanged; no structural change to the document.
4. Verify: golden-master test still green and byte-identical; injection tests green; `node scripts/xss-audit.js` unchanged or better; `npx eslint <the file>` clean.

### Step 6. Flip the policy (the only edit to the CSP line, done last)
In `index.html:9`, change `script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net ...` to `script-src 'self' https://cdn.jsdelivr.net ...` (delete exactly ` 'unsafe-inline'` from the `script-src` directive; `style-src 'self' 'unsafe-inline' ...` must stay as is). If Question 2 chose the hash option, add the one `'sha256-...'` token at the same time.
- Verify: `npx jest tests/csp-policy.test.js` green including the flipped pin; `node -e` read of the tag shows exactly one `'unsafe-inline'` left (in `style-src`); `git diff -U0 index.html` for line 9 shows only the one token removed.

### Step 7. Browser violation sweep (READ-ONLY; procedure in Test Plan) and the preview-frame check
Run the sweep on the owner's Live Server with the new policy, 1280 px then 390 px, following the Test Plan. Also, read-only: open the internal tool's preview and evaluate whether the preview frame still has its `sandbox` attribute (`getAttribute('sandbox')`). Record the answer for Question 5. Write the sweep log to `scratch/batch5/sweep.md` and a one-page summary into the plan's Follow-ups section (the Batch 3 sweep records were only in gitignored `scratch/` and were lost).

### Step 8. Whole-suite checks and validation swarm
- `npm test` (all pass; count = Step 0 count plus the new tests), `npx eslint .` (0 problems), `node scripts/xss-audit.js > scratch/xss-after.txt` and diff against `scratch/xss-before.txt` (same or fewer findings; if Question 1 = include it must not get worse), `node scripts/nomenclature-audit.js --warn` (0 NEW).
- `git status` shows only the Files Touched list. The dispatcher then runs the xss-validator, test-lint-runner and test-guide-generator in parallel, makes one batch commit, runs `/security-review` on it, then a separate `chore(ledger)` commit (Master Reference and Bucket List edits listed above).

### Rollback plan (one line)
- **The whole batch is one policy token:** re-add ` 'unsafe-inline'` to `script-src` at `index.html:9` and the page behaves as before; the converted hover rules and the drag token work under either policy, so they need no revert. **Before merge:** `git restore index.html assets/js/system-event-delegator.js tests/` (and the print-tool file if included). **After ship:** a `fix/csp-script-inline-rollback` branch with that one-token revert, then `/ship-it`; browsers that cached `index.html` may take about 10 minutes to see it (hard reload skips that).

## Test Plan

### Automated
- New and changed Jest files: see Step 1. Run `npx jest tests/csp-policy.test.js tests/inline-handler-removal.test.js tests/snapshot-resizer-delegator.test.js` (plus the print test if included), then `npm test`, `npx eslint .`, `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`.
- **Mutation proof (scratch copies, not committed):** put `'unsafe-inline'` back into `script-src`; add one `onmouseover=` to a copy of `index.html`; delete the new `data-mousedown`; remove one of the six hover rules; add `eval(` to a copy of one script file. Each must fail the matching test.
- **Fail-first:** Step 1 red, Steps 2, 3 and 6 turn each group green (print test: golden green first, injection red, then green).

### Browser sweep and walkthrough (Claude drives Playwright; owner logs in; READ-ONLY unless marked)
Environment: the owner's Live Server on the task branch, `http://127.0.0.1:5500`. Claude does not start or stop it; if it is not running, Claude asks. Do each stop at **1280x800** and again at **390x844** (`browser_resize`). Hard reload first. Never use `browser_run_code_unsafe`. Screenshots only under `scratch/`.

**Setup:** after the owner logs in and says "ready", register a `securitypolicyviolation` listener by evaluate that appends `{directive, blockedURI, sample, source, line}` to `window.__cspLog`. Do not reload afterwards (the listener is lost on reload). Read the log after each group of steps.
**Timer rule:** Playwright's evaluate call allows eval while it runs (Master Reference sweep tip), so any CSP probe must be scheduled with `setTimeout` inside the page and read in a later evaluate. Real clicks, not synthetic scripted ones, for UI.

1. **Positive controls [READ-ONLY, page-only DOM]:** (a) schedule a timer that appends a `<script>` with inline text to `document.body`; expect one log entry with `script-src-elem` and `blockedURI: inline`, and the code must not have run (set a harmless marker in the text and check it is absent). (b) schedule a timer that builds a `<button onclick="...">` and calls `.click()`; expect one entry with `script-src-attr`. Remove the elements. If either control is not reported, the listener or the policy is not live: stop and investigate before trusting any "0 violations".
2. **Load, logged out [READ-ONLY]:** Network list: all 39 script requests succeed (13 CDN, 26 local); `window.NEOGLEAMZ_VERSION` set; no `Refused to execute inline script` console message other than the known Live Server one (next step).
3. **Known Live Server entry [READ-ONLY]:** on port 5500 expect exactly one violation from the IDE's injected reload script (inline, sample text mentions its WebSocket reload; recorded in the log with its signature). Its presence proves the policy is live on this server. Every other entry fails the batch. (See Question 2 for the alternatives.)
4. **Login by the owner [READ-ONLY for Claude]**; then the app UI shows, the live-updates label appears, supabase realtime reports a subscribed channel and the log has no `connect-src` entries.
5. **Every Hub tab [READ-ONLY]:** STOCKPILEZ, MAKERZ, FULFILLZ, REVENUEZ, SOCIALZ, NEXUZ in turn; tabs only. At 390 px the tab strip scrolls.
6. **Libraries [READ-ONLY]:**
   - Chart.js and the datalabels plugin: open a REVENUEZ/analytics view that draws a chart; check a chart canvas exists and the log is clean.
   - JsBarcode, qrcode, bwip-js: open BARCODZ and the LABELZ designer preview that draws codes (view only; do not print or save); check the canvases/SVG exist.
   - fabric: open the LABELZ designer canvas (view only; do not save a template).
   - Sortable: first read each list's `onEnd` handler. Drag only a list whose drop saves nothing; for a list that saves on drop, only confirm `Sortable.get(el)` returns an instance. Never drop on a saving list.
   - SheetJS: evaluate a purely in-memory round trip (`XLSX.utils.aoa_to_sheet`, `XLSX.write` to an array, `XLSX.read` it back); no file input, no database.
   - DOMPurify: evaluate `window.safeHTML('<img src=x onerror=alert(1)><b>ok</b>')` and confirm the output keeps `<b>ok</b>` and drops the handler.
   - jsPDF: confirm it is loaded and not called (nothing to exercise).
7. **Converted controls [READ-ONLY]** (hover evidence from Step 4 repeated under the final policy): hover each of the 13 once more (the three suppressed ones too) and read computed colours; they must equal the Step 0 table. The log stays clean.
8. **Snapshot divider drag [READ-ONLY server-side; writes one local browser setting, restored afterwards]:** 1280 px: STOCKPILEZ → STOCKZ → 📋 Snapshots, drag the divider 120 px, confirm the pane width changes by that amount and `neoSnapshotLeftWidth` updates; restore the old value; press **CLOSE DASHBOARD**. At 390 px confirm the divider is hidden. Do not press COMMIT SNAPSHOT or EXECUTE RESTORE.
9. **Existing split-pane dividers [READ-ONLY]:** drag one that already uses a token (e.g. the BOM sidebar divider) to confirm the delegator `mousedown` listener still works for the others.
10. **Print documents and previews [READ-ONLY]:** open (without printing) one other tool that builds a print document or a frame, and the internal tool preview; the log stays clean. If Question 1 = include, the automated golden-master test is the pixel proof; the real print is the owner-only step below.
11. **Final read of the log:** `window.__cspLog` contains only the two positive controls and the one Live Server entry. Console free of new errors compared with a baseline from `main` (the local engine connection-refused line is known noise).
- **Never press:** Save, Delete, Import, Backfill, Restore, Reset, Finalize, Commit, Replay, Migrate Avatars, SYNC NOW, any print confirm, any status-advance button, the theme toggle.
- **Output:** `scratch/batch5-walkthrough.md`, one row per step per width: result, log counts, verdict. The dispatcher summarises it for the owner; the test-guide-generator builds the final guide.

### Manual (owner; the final tagged guide is generated at task end)
- **Camera scanner [READ-ONLY, needs a camera]:** NEXUZ or STOCKPILEZ camera scan (any screen with "Start camera"): open the scanner, confirm the video appears and a test barcode decodes; Claude cannot drive the camera. Expect no change (its eval probe was already blocked in Batch 3).
- **Real print (only if Question 1 = include) [WRITES DB only if you confirm the print dialog]:** print one label from the designer and check it looks exactly as before (size, text, barcode); when asked "Did all labels print successfully?", you may press **No** to avoid writing a print-history row.
- After merge and live: open `https://neogleamz.github.io`, log in, switch the six tabs, hover one converted button, open Snapshots and drag the divider. If a screen is blank, hard-reload once, then tell Claude (rollback above).

## Production Changes (owner approval)
Your "proceed" approves all of the following, once:
- **No database changes, deploys or data writes.** No SQL file, no edge function, no migration, no production data write. The change is front-end only: one edited `index.html` (13 handler lines, 6 small CSS rules, one policy token), one delegator case, test files, and (if you pick Question 1 = include) one fix in the print tool. It reaches the public site through the normal `/ship-it` merge to `main`, which republishes the static GitHub Pages site.
- The browser walkthrough reads the owner's local copy and logs in as the owner; it writes nothing to the database (the two local-browser settings it touches are restored).
- Rollback: re-add one token to the policy line (see Rollback plan).

## UI Topology
None. No button, modal or element is created, deleted or moved: the 13 controls stay where they are with the same labels; only how their hover look and the divider's drag are wired changes (stylesheet rules and one `data-mousedown` token instead of inline attributes). The Mermaid blueprint in the Master Reference needs no edit. The six new CSS class names are styling hooks, not blueprint nodes.

## Database Changes
None. No table, column, policy, grant or view is added or changed; no rollback SQL (`docs/plans/chore-backend-security-hardening-pass5_ROLLBACK.sql` is not needed); no `## Database Schemas` update is required by this batch. (Only read-only queries were run while planning; see the header.)

## Questions (defaults apply if you just say "defaults")
1. **The unescaped print-document write in one tool:** fix it in this batch (default), or log it as its own P1 task? Reason for the default: it is the last markup-injection sink the scanner misses, the strict policy blocks script there but not injected markup, and the golden-master test keeps the printed output identical. If "own task", Batch 5 does not touch that file.
2. **The IDE Live Server (port 5500) injects its own inline script, which the new policy blocks, so auto-reload stops there (production unaffected):**
   - **A. Accept manual refresh (default, recommended).** After each edit you press refresh. No production policy change.
   - B. Add that script's version-specific hash (`sha256-vvt4KWwuNr51XfE5m+hzeNEGhiOfZzG97ccfqGsPwvE=` for Live Server 5.7.10) to the production policy. Not recommended: it puts a dev-tool hash in the live policy, breaks again on any extension update, and the reload WebSocket may also need a `connect-src` entry (unverified), widening production further.
   - C. Test on a separate throwaway local server on another port (started and stopped by Claude, plain Node, no new package), keeping 5500 untouched. Clean zero-violation proof, but a different origin (separate login, localStorage) and the edge-function CORS allow-list may not include it.
3. **Hover styling:** stylesheet classes with the base look kept inline and `!important` hover rules (default), or move the base look into the classes (cleaner CSS, bigger diff, a theme rule could out-rank it), or delegator tokens (extra telemetry log line on every hover, styles set from script)?
4. **The three buttons whose hover is already suppressed by `!important`:** just delete their dead handlers so users see exactly what they see today (default), or "restore" the hover the handlers were written to produce (would visibly change those buttons)? Step 0 proves which case applies before anything is edited.
5. **A preview frame in one internal tool may lose its sandbox attribute** (the sanitizer may strip it; the policy now blocks script in that frame anyway): check it read-only now and log a separate small item for the fix (default), or also fix it in this batch if the check confirms it?

## Out-of-scope findings
This is the plan's single leftovers list (Roadmap and follow-ups included). The dispatcher gives each line a ledger tag; suggested tags follow the arrow. Line numbers are as of before Batch 5.
- An unescaped print-document write in one tool (category: markup written into a print frame without escaping; fix: escape text, coerce numbers, allow-list keywords; the scanner also misses it because of a variable name). Fixed in this batch if Question 1 is "include" [Files: one print-tool source file under assets/js, named privately until fixed] → pending (suggested: ✅ Fixed (<sha>) if included; otherwise 📥 its own P1 ledger task in neutral wording)
- If the print fix is included: swap its private escape helper for the shared `window.escHTML` once `chore/security-debt-b8` adds it [Files: the same print-tool file] → pending (suggested: 📌 Tracked in chore/security-debt-b8)
- A preview frame may lose its sandbox attribute (to be confirmed read-only in Step 7; fix is to set it after insertion) [Files: one internal-tool source file under assets/js] → pending (suggested: 📥 Logged to Inbox, or ✅ Fixed if Question 5 says fix now)
- `style-src` still allows inline styles; removing `'unsafe-inline'` there is a separate, larger decision because inline `style="..."` is used throughout [Files: index.html] → pending (suggested: 📥 Logged to Inbox as the next CSP step)
- The IDE Live Server's injected reload script is blocked on port 5500, so auto-reload stops there; documented in the Master Reference (Question 2) [Files: tools/SK8Lytz_App_Master_Reference.md] → pending (suggested: 🚫 No task: by design, if Question 2 = accept; otherwise ✅ Fixed)
- Three inline handlers inside run-time templates are stripped by the HTML cleaner and never work (alias barcode Enter, tip editor blur and focus, one inventory hover); now pinned so the count cannot grow [Files: assets/js/inventory-module.js, assets/js/system-app-core.js, assets/js/tipz-module.js] → pending (suggested: 📌 Tracked (already in the Follow-up Inbox from Batch 4))
- `scripts/xss-audit.js` inline-handler rules only match `onclick|onchange|onsubmit|oninput`, and its sink rules miss writes through a variable named `doc` [Files: scripts/xss-audit.js] → pending (suggested: 📌 Tracked (the handler part is already in the Inbox from Batch 4); log the `doc`-variable gap in the same item)
- The three converted buttons carry inline `background`/`border` colors that the `!important` class rules always override (dead style text) [Files: index.html] → pending (suggested: 📥 Logged to Inbox)
- `qa-dashboard.html`, `tools/remote-capture.html` and `tools/remote-scanner.html` have no CSP at all [Files: qa-dashboard.html, tools/remote-capture.html, tools/remote-scanner.html] → pending (suggested: 📥 Logged to Inbox)
- A dev-only script under `scripts/` (`scripts/test-render.js:44`) contains an inline hover attribute in a test string; it is never loaded by a page [Files: scripts/test-render.js] → pending (suggested: 🚫 No task: false positive (not loaded by any page))
- jsPDF 4.2.1 is loaded but never called, and can create a script in a popup [Files: index.html] → pending (suggested: 📌 Tracked in chore/cdn-library-tidy)
- DOMPurify is 3.0.5 on the CDN but `^3.4.5` in `package.json` (production and tests differ) [Files: index.html, package.json] → pending (suggested: 📌 Tracked in chore/cdn-library-tidy)
- Meta-tag CSP cannot carry `frame-ancestors`, `report-uri` or `sandbox`, and GitHub Pages cannot set headers [Files: index.html] → pending (suggested: 🚫 No task: by design (documented limitation))
- The camera scanner cannot be driven by Claude; the owner checks it by hand [Files: none] → pending (suggested: 🚫 No task: one-off owner action)
- Sweep records from Batch 3 existed only in gitignored `scratch/` and were lost; this batch keeps a one-page summary in this plan's Follow-ups [Files: docs/plans/chore-backend-security-hardening-pass5.md] → pending (suggested: ✅ Fixed (this batch's ledger commit))
- Master Reference drift: `:278` and `:417` prescribe an inline `onmousedown` on `.h-resizer`; `:754-756` describe `'unsafe-inline'` as still present; `:753` may overstate what the sanitizer preserves [Files: tools/SK8Lytz_App_Master_Reference.md] → pending (suggested: ✅ Fixed (this batch's ledger commit))
- `CLAUDE.md` still says `index.html` is "very large, inline `<script>`/`<style>`"; after Batch 4 it has inline styles only [Files: CLAUDE.md] → pending (suggested: 📌 Tracked (Batch 4 disposition already named this wording fix; confirm it landed, else 📥 Logged to Inbox))

## Follow-ups
Build and validation findings (including the one-page browser sweep summary) are appended here by the dispatcher after the batch runs; this planning stage has none. Leftovers and Roadmap items are in the Out-of-scope list above, which is the single leftovers list.

### Browser sweep summary (2026-12-24, owner logged in, http://127.0.0.1:5500, strict script-src live)
- Step 0 (before any edit): computed styles under dispatched hover confirmed the three class-forced buttons never changed visibly; the nine others changed exactly as mapped. Evidence kept privately.
- Page load: exactly one violation, the Live Server's own injected reload script (`script-src-elem`); the local backup service "connection refused" line is the known unrelated noise. 0 inline handlers in the DOM.
- Positive controls: an injected inline script and an injected `onclick` attribute were both blocked and reported (`script-src-elem`, `script-src-attr`); neither ran.
- Libraries with 0 violations: Chart.js (3 charts on REVENUEZ → STATZ), label designer canvases (FULFILLZ → LABELZ → EDIT LABEL), BARCODZ pane, all 13 pinned CDN globals loaded (JsBarcode, QRCode, bwip-js, fabric, Sortable, SheetJS, html5-qrcode, DOMPurify, supabase-js).
- Snapshot divider: a real mouse press reaches the resize routine through the delegator with `clientX`; the pane width changed and was stored. (The automation tool's mouse release landed on CLOSE DASHBOARD; the owner's stored width was reset afterwards.)
- Hover: under a real hover the audit stepper shows exactly the Step 0 colours (verified with the 0.2 s fade disabled for the reading; the automated browser did not advance the fade).
- 390 px: no sideways scroll. Camera scanner, real print and the webcam/phone SOP capture are owner-only.

### Dispositions after Batch 5 (owner "proceed", all defaults, 2026-12-24)
- Print-document write without escaping → ✅ Fixed (this batch's code commit)
- Swap the private print escape helper for the shared one → 📥 Logged to chore/security-debt-b8
- Preview frame loses its sandbox attribute when inserted (confirmed read-only: the page's sanitizer drops it) → 📥 Logged to chore/security-debt-b8
- Other markup in one tool built from stored values through the sanitizer without escaping (several render paths) → 📥 Logged to chore/security-debt-b8
- `style-src 'unsafe-inline'` as the next policy step → 📥 Logged to Inbox
- Live Server reload script blocked on port 5500 → 🚫 No task: by design (owner chose manual refresh 2026-12-24)
- Three dead handlers in run-time templates → 📌 Tracked in Inbox (Batch 4 bullets)
- XSS scanner misses writes through a variable named `doc` → 📥 Logged to Inbox (inline-handler coverage part is 📌 Tracked in the Batch 4 Inbox bullet)
- Dead inline colour text on the three class-forced buttons → 📥 Logged to Inbox
- Three internal tool pages have no CSP → 📥 Logged to Inbox
- Inline hover attribute in a test-only script string → 🚫 No task: false positive
- Unused PDF library and the sanitizer version gap → 📌 Tracked in chore/cdn-library-tidy
- Meta-tag CSP cannot carry frame-ancestors / report-uri / sandbox → 🚫 No task: by design
- Camera scanner and real print cannot be driven by Claude → 🚫 No task: one-off owner action
- Batch 3 sweep records lost in scratch → ✅ Fixed (sweep summary above is tracked in this plan)
- Master Reference drift (inline onmousedown pattern, CSP bullets) → ✅ Fixed (this batch's ledger commit)
- CLAUDE.md "inline script" wording → ✅ Fixed (c631af6)
- `index.html` resizer comment still described an inline onmousedown → ✅ Fixed (this batch's code commit)
- Template placeholder replacement expands `$&`-style patterns in names → 📥 Logged to Inbox
- Label quantity drives the print loop without coercion → 📥 Logged to Inbox
- Print output differs only for unusual stored data (`&` written as an entity, missing font size defaults to 10pt) → 🚫 No task: by design (printed result identical; owner informed)
- "CLOSE ..." capitalised button labels → 📌 Tracked in Inbox (Batch 4 bullet)
- Drag tool left the divider in drag mode; fade not advanced in automation → 🚫 No task: false positive (test-tool artefacts)
