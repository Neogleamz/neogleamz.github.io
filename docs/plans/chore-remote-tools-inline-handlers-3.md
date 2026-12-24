# Execution Plan: chore/remote-tools-inline-handlers

**Branch:** `chore/remote-tools-inline-handlers`
**Plan file:** `docs/plans/chore-remote-tools-inline-handlers-3.md` (supersedes the intake plan `chore-remote-tools-inline-handlers.md`, which is left untouched)
**Written:** 2026-12-23 by the implementation-planner. No code is written here. HALT for owner approval before implementing.

## 0. Headline findings (these change the intake plan)

1. **The 13 `.pf-*` "unused" classes are NOT unused. Deleting them would break the shipped Profit Forensicz UI.** All 13 are applied at runtime by `assets/js/profit-forensicz-module.js` through the helper `el(tag, className, text)` (defined at `:660-665`, sets `e.className = className`). `scripts/nomenclature-audit.js` cannot see that: `collectCssUsageLine` (`:205-216`) only recognises `class="..."` in source text, `classList.add/remove/toggle/contains('x')` and `.className = '<literal>'`. A variable assignment (`e.className = className`) and a helper call are invisible to it. These are N6 **false positives**, and N6 is "advisory forever" (D6, `checkN6` `:446-461`). They are Phase 1 (already on `main`), not Phase 2 only, so the intake note "used only by the Phase 2 work" is wrong. Decision: **KEEP all 13, delete none** (evidence table in section 6; scanner-side options in section 6b).
2. **No baseline refresh is needed or wanted by default.** `scripts/nomenclature-baseline.json` (captured 2026-07-17, 358 findings, `N6_UNUSED_CSS: 90`) contains zero `pf-` fingerprints. The `.pf-*` findings are newer than the baseline. They are ADVISORY, and `newBlocking` filters out `severity === 'ADVISORY'` (`:636`), so they never block. Because the classes stay, the N6 count does not change. `--update-baseline` would also refuse to run, since adding those 13 is "growth" and needs `--force` (`:542-548`). Do not regenerate it unless the owner picks option (a) in section 6b.
3. **Neither tool page loads `system-event-delegator.js`.** Verified: `remote-capture.html` loads only supabase-js (`:13`) and has one inline `<script>` at `:481-1027` (it already uses a `DOMContentLoaded` bootstrap at `:1024`). `remote-scanner.html` loads supabase-js, html5-qrcode, DOMPurify (`:13-15`) and has one inline `<script>` at `:837-1695` (already uses `addEventListener` and a `DOMContentLoaded` bootstrap at `:1692`). So `data-click`/`data-change` tokens would have no delegator to route them. A page-local listener is required.
4. **All functions the handlers call are already global.** The scanner script is a classic `<script>` (not `type="module"`). `switchMobileTab` (`:1437`), `switchMobileAuditMode` (`:1458`), `decrementMobileCount` (`:1566`) and `updateMobileRopPreview` (`:1576`) are assigned to `window.*`. `syncMobileDeltaValuation` (`:1494`), `syncMobileReconciliationValuation` (`:1510`), `incrementMobileDelta` (`:1536`), `decrementMobileDelta` (`:1546`) and `incrementMobileCount` (`:1556`) are top-level function declarations, which are global in a classic script. The new listener lives inside the same script, so it calls them directly. No function needs moving or renaming. `window.close()` is a native call.
5. **Hover-hack gotcha:** the close button's inline `style="... background: rgba(255,255,255,0.05) ..."` has higher specificity than any stylesheet `:hover` rule. Replacing `onmouseover`/`onmouseout` with `:hover` only works if the inline `background` is moved into the stylesheet too (section 3.3).
6. **Attribute count:** the 15 flagged lines carry 19 inline attributes in total: 11 `onclick`, 4 `oninput`, and 4 `onmouseover`/`onmouseout` (2 per Close Portal button, at `remote-capture.html:475` and `remote-scanner.html:826`). All 19 are removed. The audit counts only the 15 lines, because its regex matches `onclick|onchange|onsubmit|oninput` and not the mouse events.
7. **Pre-existing dead code, NOT fixed here:** `updateMobileRopPreview` (`remote-scanner.html:1576-1593`) guards its `MOBILE_PLANNING_UPDATE` broadcast with `if (window.syncChannel)`. But `syncChannel` is declared `let syncChannel = null;` at `:842` (script-scope `let`, which does not create a `window` property), so `window.syncChannel` is always `undefined` and the broadcast never fires today. This task keeps that behavior byte-for-byte and does not silently fix it (fixing it would start sending messages the PC may not handle). Logged as a follow-up (section 12) and Q7.
8. **`window.close()` is unverified on the real device path.** Browsers only honor `window.close()` for windows opened by script. These pages are opened on phones via QR code or a typed URL (`inventory-module.js:2044`, `packerz-module.js:2932`), so Close Portal may already be a silent no-op today. This task preserves the call exactly. It does not claim to make Close work. The manual test records the actual `main` behavior first (section 9, Q8).

## 1. Scope and non-goals

In scope:
- Remove the 15 flagged inline-handler lines (19 attributes): `remote-capture.html` x1 line, `remote-scanner.html` x14 lines. Lines: 617, 618, 619, 663, 664, 673, 675, 676, 703, 705, 706, 758, 766, 826 in the scanner, and 475 in capture.
- Resolve the `.pf-*` N6 question (decision: keep all 13; scanner-side silencing is an owner option, section 6b).

Out of scope (observed, not touched, logged in section 12):
- Duplicate `id="mobileWrapper_audit"` at `remote-scanner.html:658` and `:793`. `getElementById` returns the first, so behavior is unchanged. Fixing it changes DOM structure.
- `✕ Close` label on `#phoneDiscardBtn` (`remote-scanner.html:798`) breaks the CLAUDE.md "Close, never ✕" rule.
- Stepper buttons are 45px wide (under the 48px tap zone). The rule says "keep identical", so leave them.
- Tab `<div>`s are not keyboard-focusable.
- The dead `MOBILE_PLANNING_UPDATE` broadcast (section 0, item 7).
- Flipping `ADVISORY_ONLY_PREFIXES` in `scripts/xss-audit.js` to blocking (see Q3).

## 2. Wiring approach (decision)

**One delegated `click` listener and one delegated `input` listener per page, registered on `document`, declared at the end of each page's existing inline `<script>`.** No `addEventListener` per element.

- Registering on `document` works whether or not the DOM has finished parsing. The scripts sit at the end of `<body>` anyway, so the elements already exist when the script runs. This satisfies the "after DOM ready" requirement without a second `DOMContentLoaded` handler.
- Attribute vocabulary: the pages do not use the global delegator, so use **page-local** attributes `data-click` and `data-input` with `rt_`-prefixed tokens (`rt` = remote tool). This keeps CLAUDE.md's `data-click` vocabulary and the audit message ("use data-click / data-change tokens"). The prefix marks the tokens as page-local and cannot collide with delegator `click_*` tokens. See Q1 for the alternative.
- Dispatch is a fixed `switch` on the token string. **Never** `window[token]()` or `eval`-style dispatch. That keeps the attribute from becoming a gadget if markup is ever injected.
- Resolve the target with `e.target.closest('[data-click]')` so a tap on the emoji or text inside a tab `<div>` still resolves. Guard `e.target instanceof Element` and return early if `closest` is null.
- Parameters (tab name, audit mode) come from `data-tab` and `data-mode`, which are static literals in markup, validated by the existing functions (`switchMobileTab` builds `'mobileTab_' + tabName`). Add an allowlist check (`audit|planning|history`, `delta|reconciliation`) in the listener before calling, so a bad value is a silent no-op rather than a `getElementById(...)` null deref.
- Keep the existing `window.switchMobileTab` / `window.switchMobileAuditMode` / `window.updateMobileRopPreview` assignments. Other code could call them, and the Master Reference may name them. This is a no-API-change refactor.
- Close Portal: call `window.close()` synchronously inside the click handler. The user gesture is preserved, and behavior is identical to the inline attribute. Do not wrap it in a promise or timeout.
- `data-input` for the four `oninput` controls. `input` bubbles, so one delegated listener on `document` is correct. Slider drags fire `input` continuously, as before.

## 3. Per-handler replacement table

Every `id` stays unchanged. No element is added, removed or moved. The only new markup is `data-*` attributes and, on the two Close Portal buttons, a removed inline `background`.

### 3.1 `tools/remote-scanner.html`

| Line | Element (id) | Current attribute | Replacement attribute(s) | Listener | Calls |
|---|---|---|---|---|---|
| 617 | `div#mobileTab_audit` | `onclick="switchMobileTab('audit')"` | `data-click="rt_switchTab" data-tab="audit"` | click | `switchMobileTab('audit')` |
| 618 | `div#mobileTab_planning` | `onclick="switchMobileTab('planning')"` | `data-click="rt_switchTab" data-tab="planning"` | click | `switchMobileTab('planning')` |
| 619 | `div#mobileTab_history` | `onclick="switchMobileTab('history')"` | `data-click="rt_switchTab" data-tab="history"` | click | `switchMobileTab('history')` |
| 663 | `button#mobileModeBtn_delta` | `onclick="switchMobileAuditMode('delta')"` | `data-click="rt_switchMode" data-mode="delta"` | click | `switchMobileAuditMode('delta')` |
| 664 | `button#mobileModeBtn_reconciliation` | `onclick="switchMobileAuditMode('reconciliation')"` | `data-click="rt_switchMode" data-mode="reconciliation"` | click | `switchMobileAuditMode('reconciliation')` |
| 673 | `input#ccMobileDeltaInput` | `oninput="syncMobileDeltaValuation()"` | `data-input="rt_syncDelta"` | input | `syncMobileDeltaValuation()` |
| 675 | stepper `-` (no id) | `onclick="decrementMobileDelta()"` | `data-click="rt_deltaDec"` | click | `decrementMobileDelta()` |
| 676 | stepper `+` (no id) | `onclick="incrementMobileDelta()"` | `data-click="rt_deltaInc"` | click | `incrementMobileDelta()` |
| 703 | `input#ccMobileCountInput` | `oninput="syncMobileReconciliationValuation()"` | `data-input="rt_syncCount"` | input | `syncMobileReconciliationValuation()` |
| 705 | stepper `-` (no id) | `onclick="decrementMobileCount()"` | `data-click="rt_countDec"` | click | `decrementMobileCount()` (clamps at 0) |
| 706 | stepper `+` (no id) | `onclick="incrementMobileCount()"` | `data-click="rt_countInc"` | click | `incrementMobileCount()` |
| 758 | `input#mobileMinSlider` | `oninput="updateMobileRopPreview()"` | `data-input="rt_ropPreview"` | input | `updateMobileRopPreview()` |
| 766 | `input#mobileLeadSlider` | `oninput="updateMobileRopPreview()"` | `data-input="rt_ropPreview"` | input | `updateMobileRopPreview()` |
| 826 | `button` in `#scannerSuccessOverlay` (no id) | `onclick="window.close()"` + `onmouseover` + `onmouseout` | `data-click="rt_closePortal"` (also drop inline `background`, see 3.3) | click | `window.close()` |

The four stepper buttons have no ids and do not need any: the tokens are unique per button, and the selector is the attribute. Do not add ids (a new id would need a Master Reference Mermaid review and an N1 ghost-id scan).

Behavior-parity details to preserve:
- `switchMobileTab` ends with `triggerHaptic(50)`. Steppers call `triggerHaptic(40)` or `triggerHaptic([40, 40])`. All stay inside the existing functions.
- `decrementMobileCount` clamps at 0 (`Math.max(0, ...)`). `decrementMobileDelta` does not clamp (negative offsets are valid). Do not "harmonize".
- `window.decrementMobileCount` calls `window.syncMobileReconciliationValuation()`, which resolves because it is a global declaration. Leave it alone.
- Slider live labels: `#mobileMinValPreview` and `#mobileLeadValPreview` update on every `input` event. `updateMobileRopPreview` also contains a `window.syncChannel` guarded broadcast that is dead code today (section 0, item 7). Leave that code exactly as is. A single delegated `input` listener fires once per event, so no duplicate invocations are introduced.

### 3.2 `tools/remote-capture.html`

| Line | Element | Current | Replacement | Listener | Calls |
|---|---|---|---|---|---|
| 475 | `button` in `#phoneSuccessOverlay` (no id) | `onclick="window.close()"` + `onmouseover` + `onmouseout` | `data-click="rt_closePortal"` (also drop inline `background`) | click | `window.close()` |

The capture page needs only the click listener (no `input` listener).

### 3.3 Hover replacement (both Close Portal buttons)

- Remove `onmouseover` and `onmouseout`.
- Remove only `background: rgba(255, 255, 255, 0.05);` from the inline `style` (all other properties stay inline, including `transition: all 0.2s`).
- Add to each page's existing `<style>` block (`remote-scanner.html` ends at `:578`, `remote-capture.html` at `:413`) a rule for `[data-click="rt_closePortal"]` giving `background: rgba(255, 255, 255, 0.05)` and a `:hover` rule giving `background: rgba(255, 255, 255, 0.15)`.
- Use an attribute selector, not a new class, to honor "no arbitrary new utility classes". This also avoids a new class that the N6 audit would flag.
- Before/after the swap, the bounding box is unchanged (same padding, border, radius, 30px pill). The 12px vertical padding plus 12px font gives a tap height of about 40px. This is **pre-existing and not changed** (see section 1).
- Touch devices: `:hover` is sticky after tap, as `onmouseover` was, so behavior matches. Do not add `@media (hover:hover)`.
- Optional (Q5): add `:focus-visible` on the same selector. Default no (behavior-identical).

## 4. Security review

- **XSS:** this change adds no `innerHTML`, `insertAdjacentHTML`, `document.write` or `outerHTML` and touches no dynamic data. No `window.safeHTML` or `DOMPurify.sanitize` call is needed. The FORBIDDEN ternary (`window.safeHTML ? ... : x`) must not appear anywhere. Do not write it, even for "defensive" reasons. The existing `safeHTML` use around `remote-scanner.html:1152` stays untouched.
- **No print windows** in these pages' touched code, so print-window DOMPurify is N/A.
- **Attribute-as-dispatch:** tokens resolve through a fixed `switch`. Parameters are allowlisted (section 2). Nothing is read from `location`, `postMessage` or the Supabase payload.
- **Comment hazard:** the xss-audit regex `<[^>]*(onclick|onchange|onsubmit|oninput)\s*=` scans every line, including HTML comments and JS strings. Do not write `onclick=` or `oninput=` inside any comment or template string added to these files, or the scan will report a false finding.
- **RLS / schema:** none. No Supabase table, column, policy or edge function is touched. The Master Reference `## Database Schemas` section needs no change. The existing `SUPABASE_ANON_KEY` in `remote-capture.html:484` is a publishable key and is unchanged.
- **CSP:** neither page has a CSP meta tag (verified by grep). Removing inline handlers is a prerequisite for a future strict CSP but does not enable one, because inline `<script>` blocks and `style=` attributes remain. State this in the commit message; do not claim CSP readiness.
- **Vanilla constraints:** no `var` (use `const`/`let`), no framework, native DOM only. This is not a BLE change.

## 5. 4-state UX, zero-refresh, UI mutex

- These are pure UI-control wiring changes with no new data component, so the 4-state rule is not triggered. The existing states (`#statusSubtext` "Waiting for ...", `#mobileHistoryContent` "Syncing history from PC...") are untouched.
- No DB mutation button is added or changed, so `window.executeWithButtonAction` is not applicable. Close Portal, the steppers and the tabs do no DB writes. The existing save path (`#phoneSaveBtn`) is not touched.
- Zero-refresh: there are no async mutations here. The existing handlers already re-sync via `syncMobileDeltaValuation()` or `syncMobileReconciliationValuation()` after each stepper change. Parity means the same functions run, in the same order.

## 6. `.pf-*` decision per class (KEEP all 13)

All 13 are rendered by `assets/js/profit-forensicz-module.js` through `el(tag, className, ...)`. Rules live in `index.html` inside the `PF:BEGIN` (`:3726`) to `PF:END` (`:4142`) block. (`.pf-hl-part` at `:698` is also applied via `el()`, but is not in the flagged 13.)

| Class | CSS def (`index.html`) | Live use (`profit-forensicz-module.js`) | Decision |
|---|---|---|---|
| `.pf-hl-lead` | `:3761` | `:694` | KEEP |
| `.pf-hl-kept` | `:3762-3763` | `:698` (also asserted by `tests/profit-journal.test.js:515`) | KEEP |
| `.pf-crumb` | `:3781-3782` | `:707` | KEEP |
| `.pf-crumb-x` | `:3783` | `:714` | KEEP |
| `.pf-term` | `:3798-3802` | `:746`, `:748`, `:776`, `:786`, `:792`, `:798`, `:805` | KEEP |
| `.pf-static` | `:3803` | `:746` (`'pf-term pf-static'`) | KEEP |
| `.pf-result` | `:3804` | `:776`, `:786`, `:792`, `:798`, `:805` | KEEP |
| `.pf-op` | `:3805` | `:770` | KEEP |
| `.pf-chip` | `:3892-3895` | `:921` | KEEP |
| `.pf-empty` | `:3896-3898` | `:946` (Empty state of the 4-state UX) | KEEP |
| `.pf-mini-row` | `:3914-3916` | `:1087` | KEEP |
| `.pf-xl-empty` | `:3927` | `:1096` (Empty state of the line-items list) | KEEP |
| `.pf-xflag` | `:3929-3930` | `:1139` | KEEP |

Why not delete: removing any of these strips styling from the shipped Phase 1 Profit Forensicz modal (headline, breadcrumb chips, equation strip, flag chips, empty states, drill-in lines). The 48px `min-height` tap zones on `.pf-crumb`, `.pf-term` and `.pf-empty button` would also be lost. The existing test suite would not necessarily catch visual regressions.

Documentation of the decision (no `index.html` edit by default, see Q2):
- Record in the ledger entry for this task, and in the commit message: "13 `.pf-*` N6 findings are false positives, classes are applied via `el()` in `profit-forensicz-module.js`."
- Optional (only if the owner answers yes to Q2): add a single CSS comment at the top of the PF style block in `index.html` naming the helper. **The comment must not contain a `.class {` or `.class:` pattern**, because `collectCssDefs` (`:225`) regex `\.([a-zA-Z_-][a-zA-Z0-9_-]*)\s*[,\s]*[{:]` would register it as a new CSS def and could create a new N6 finding. Phase 2 (`feat/profit-forensicz-phase-2`) edits the same PF block, so a comment edit risks a merge conflict. That is the reason the default is no edit.

## 6b. Options for silencing the N6 false positives (owner approval required; none is in the default scope)

The CSS stays in every option. These only affect how the scanner reports. Each option changes a scanner or baseline file, so that file would be added to Files Touched and is raised as Q4.

- **Option (a): allowlist or baseline entry with a comment.** Add the 13 `.pf-*` classes to an allowlist (the scanner currently has none; it would need a new constant or JSON, plus a comment naming `el()` in `profit-forensicz-module.js`) or capture them in `scripts/nomenclature-baseline.json` via `--update-baseline --force`. Touches `scripts/nomenclature-audit.js` and/or `scripts/nomenclature-baseline.json`. Regenerating a committed baseline is itself a change to flag to the owner: it rewrites a ratchet file, needs `--force`, and also absorbs any other drift that appeared since 2026-07-17. Because N6 is ADVISORY, baselining gives no blocking benefit, so this is mostly cosmetic.
- **Option (b): teach N6 the `el(..., 'className', ...)` pattern.** Extend `collectCssUsageLine` (`scripts/nomenclature-audit.js:205-216`) with a regex for the helper call (the second string argument of `el('tag', '...')`, split on whitespace like the other patterns). Touches `scripts/nomenclature-audit.js` only. It fixes the root cause and removes the 13 findings without baseline changes (the baseline has no `pf-` entries). Risks: it is heuristic ("best-effort" per D6), it could mask genuinely unused classes elsewhere if other helpers share the name `el`, and it must be re-verified with both audits and `npm test`.
- **Default (neither):** leave the 13 advisory false positives, record them in the ledger and commit message, and log a Technical Debt entry. This keeps the branch a pure tools-page refactor.

If the owner picks (a) or (b): add the file to Files Touched, run the nomenclature audit before and after. Expected: with (b), N6 drops by 13; with (a) via baseline, the count is unchanged but the 13 are no longer reported as new.

## 7. Nomenclature and baseline outcome (default scope)

- `node scripts/nomenclature-audit.js --warn`: `N6_UNUSED_CSS` count **unchanged** (the `.pf-*` findings persist as advisory false positives). Capture the before count in step 0 and assert equality after.
- Baseline JSON: **do not regenerate** in the default scope. Nothing in this task adds or removes a baselined finding, `tools/*.html` is not scanned by the nomenclature audit (it scans `index.html`, `qa-dashboard.html`, `assets/js/*.js`), and the 13 `.pf-*` entries are not in the baseline. If anyone runs `--update-baseline`, that is itself a gate change to flag to the owner: it rewrites a committed ratchet file and would need `--force` to absorb the 13 new advisories.
- Master Reference Mermaid blueprint: no change. The blueprint does not name these buttons (grep for `mobileTab_`, `Close Portal`, `phoneSuccessOverlay` found nothing). No element is created, deleted or moved, and ids are stable.
- Master Reference `:701` currently says tools findings are a "pre-existing 15-finding inline-handler backlog". After this task that sentence is stale. Update it during `/wind-down` (ledger-exemption rule: Master Reference is not part of per-task micro-commits). The same count lives in the `scripts/xss-audit.js:24-28` header comment (stale: it says 15 in scanner + 1 in capture, while the actual is 14 + 1). Correct it only if Q3 is yes.

## 8. Tests

Capture a baseline before editing (step 0), then verify after.

1. `node scripts/xss-audit.js --warn` before: record total, and the 15 `INLINE_EVENT_HANDLER_IN_HTML` hits under `tools/`. After: **0 `INLINE_EVENT_HANDLER_IN_HTML` in `tools/remote-capture.html` and `tools/remote-scanner.html`**, with no new findings of any rule in any file. Read every raw hit (do not filter).
2. `node scripts/nomenclature-audit.js --warn`: `N6_UNUSED_CSS` count identical to before (default scope); no new N1/N2/N5 findings; `scripts/nomenclature-baseline.json` unchanged (`git status` clean for that file).
3. `npm test` and `npx eslint .`: counts equal to the pre-change run. No test references these pages (grep of `tests/` found none), so no test edits are required.
4. Scratch verification (write to `scratch/`, gitignored, not committed). A throwaway Node script that reads both HTML files and asserts:
   - no `\son(click|input|change|mouseover|mouseout|submit)\s*=` outside `<script>` blocks;
   - every `data-click="rt_*"` token and every `data-input="rt_*"` token in the markup has a matching `case` in that page's listener, and no `case` is orphaned;
   - every id in the pre-change file still exists (set equality over `id="..."`);
   - `data-tab` values are in `{audit, planning, history}` and `data-mode` values are in `{delta, reconciliation}`.
5. Optional jsdom smoke test if `jsdom` is already a devDependency (do not add one for this): load each page's markup, dispatch click and input events, and assert `window.close` is called, tab classes flip and the stepper value changes. If jsdom is absent, rely on the manual steps.

## 9. Manual verification (Chrome 120+, DevTools device toolbar at 390 x 844)

Use `http://127.0.0.1:5500/tools/remote-scanner.html?session=<id>` (or the live site). The cockpit and overlays are hidden until a PC session drives them, so either launch from the Hub or reveal them from the console.

Launch from the Hub: **STOCKPILEZ** inventory audit (builds the `remote-scanner.html` URL at `assets/js/inventory-module.js:2044`) for the scanner, and **PACKERZ** photo capture (`assets/js/packerz-module.js:2932`) for the capture page. Confirm the exact sub-pane and button labels against the Master Reference at test time.

Console fallback (no PC needed), scanner:
- Reveal cockpit: set `#mobileCockpitCard` `style.display = 'flex'`.
- Reveal overlay: set `#scannerSuccessOverlay` `style.display = 'flex'`.

Console fallback, capture: set `#phoneSuccessOverlay` `style.display = 'flex'`.

Happy path, `remote-scanner.html`:
1. Tap **Planning** then **History** then **Physical Audit**. Expected: tab highlight (`.audit-tab.active`) and the matching `#mobileWrapper_*` panel swap, same as before; a haptic fires on devices that support it.
2. Tap **MODE 2: RECONCILIATION** then **MODE 1: QUICK DELTA**. Expected: the correct panel shows and the active button styling flips.
3. In Mode 1, type `5` into `#ccMobileDeltaInput`. Expected: `#calcMobileDelta`, `#calcMobileNewStock`, `#calcMobileValuation` update on every keystroke. Tap `+` and `-`: value moves by 1, with no clamp at 0 (can go negative).
4. In Mode 2, type a count, then tap `-` repeatedly. Expected: stops at 0. `+` increments. `#calcMobileReconExpected`, `...Delta` and `...Valuation` update.
5. Planning tab: drag both sliders. Expected: `#mobileMinValPreview` and `#mobileLeadValPreview` ("N days") update live. Do NOT expect a `MOBILE_PLANNING_UPDATE` on the PC: that broadcast is dead code today (section 0, item 7), so "no broadcast" is the correct, unchanged result.
6. Overlay: hover (desktop) or tap **Close Portal**. Expected: background lightens on hover, same as before. The button calls `window.close()`.

`remote-capture.html`: reveal the overlay and verify the same hover and **Close Portal** behavior.

`window.close()` caveat (unchanged from today, and unverified on the real phone path): browsers only close windows opened by script. A tab opened by scanning a QR code or typing a URL typically refuses silently. Step 0 of testing: on `main` (before the change), tap Close Portal in a directly opened tab and in a script-opened window (`window.open(url)` from the console) and record both results. After the change the two results must be identical. If Close is a no-op on a real phone today, log it as a UX follow-up (Q8); do not change it in this branch.

Error and edge cases:
- Empty and non-numeric input in the number fields: values show `0`/`0.00` as before, no console errors.
- Tapping a tab's emoji (child text) switches the tab (confirms `closest`).
- Console should show no errors on load and no uncaught exceptions on rapid tab/mode taps.

Regression checks:
- `#phoneDiscardBtn` (**Close**) and `#phoneSaveBtn` (**RECORD AUDIT**) still work (their per-element listeners are untouched).
- `#manualDrawerHeader`, `#manualSubmitBtn` and `routePhone`/`routePC`/`routeBoth` still respond.
- Camera and barcode scanning and the PC bridge sync still run.
- Profit Forensicz modal (REVENUEZ/STATZ) renders identically (headline, breadcrumb chips, equation strip, flag chips, empty states). This is a no-change check since `index.html` is not edited by default.

Database verification: none (no DB write). State this in the testing guide.

## 10. Execution steps (ordered, micro-commit after each)

0. Branch is `chore/remote-tools-inline-handlers` (never on `main`). Record baselines: xss-audit, nomenclature-audit (N6 count), `npm test`, `npx eslint .`, and the `window.close()` behavior on `main` (section 9).
1. `Read` each target region before `Edit`. Surgical edits only.
2. `tools/remote-capture.html`: swap the `:475` button attributes, add the CSS rule pair (section 3.3), add the delegated click listener at the end of the inline script (before `</script>` at `:1027`). Commit `chore: remove inline handlers from remote-capture`.
3. `tools/remote-scanner.html`: swap the 14 attributes (section 3.1), add the CSS pair, add the delegated click and input listeners at the end of the inline script (before `</script>` at `:1695`), after the function definitions. Commit `chore: remove inline handlers from remote-scanner`.
4. Run the section 8 checks. Run the post-task validation swarm (`xss-validator`, `test-lint-runner`, `test-guide-generator`) before the final commit/ship.
5. No `index.html` edit and no scanner or baseline edit unless the owner opts in (Q2, Q3, Q4). Ledger and Master Reference updates happen in `/wind-down`.
6. Output the Manual Testing Guide (mandatory format) at the end.

## 11. Rollback

- All default-scope changes are confined to two static HTML files, so `git revert <commit>` per commit (or `git checkout main -- tools/remote-capture.html tools/remote-scanner.html` before merge) restores the inline handlers with no data or schema impact. The deploy is GitHub Pages, so a revert on `main` redeploys within minutes.
- If a regression is found in only one page, revert that page's commit alone (the two commits are independent by design).
- `scripts/nomenclature-baseline.json` is not modified in the default scope, so there is nothing to restore there. If Q4 option (a) is chosen, restore it with `git checkout main -- scripts/nomenclature-baseline.json`.

## 12. Follow-ups to log (not in this branch)

- Duplicate `id="mobileWrapper_audit"` at `remote-scanner.html:658` and `:793`. → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- `✕ Close` label at `remote-scanner.html:798` violates the "Close" button rule. → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- 45px stepper widths and non-focusable tab `div`s (a11y, tap zone). → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- N6 false positives: either (a) add the 13 classes to a scanner allowlist with a comment, or (b) teach `collectCssUsageLine` the `el('tag', 'cls ...')` pattern. Both change a scanner or baseline file (section 6b, Q4). Default is to log as tech debt and not do it in this branch. → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- Dead `MOBILE_PLANNING_UPDATE` broadcast: `window.syncChannel` is never set because `syncChannel` is a script-scope `let` (`remote-scanner.html:842`). Decide whether the PC (`inventory-module.js`) listens for it before wiring it up. → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- Close Portal on phones opened via QR or URL may be a no-op (Q8). → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)
- Flip `ADVISORY_ONLY_PREFIXES` once `tools/` is at 0 findings (Q3). → 📌 Tracked in `fix/remote-tools-followups` (2026-12-24)

## Files Touched

- `tools/remote-capture.html` (1 line / 3 attributes, hover CSS, delegated click listener)
- `tools/remote-scanner.html` (14 lines, hover CSS, delegated click and input listeners)

Conditional (only if the owner opts in; each must be added to the `/bucketlist` batch if chosen):
- `index.html` (CSS comment in the PF block only, if Q2 is yes; the `.pf-*` rules themselves are NEVER deleted)
- `scripts/nomenclature-audit.js` (option b, or an allowlist for option a, if Q4 is yes)
- `scripts/nomenclature-baseline.json` (option a with baseline recapture, if Q4 is yes; flag to owner as a ratchet-file rewrite)
- `scripts/xss-audit.js` (flip `ADVISORY_ONLY_PREFIXES` and fix the stale header count, if Q3 is yes)

Not touched: `assets/js/profit-forensicz-module.js`.

Doc syncs deferred to `/wind-down` (ledger-exempt, not in micro-commits): `tools/SK8Lytz_App_Master_Reference.md` (stale "15-finding backlog" sentence at `:701`), `tools/SK8Lytz_Bucket_List.md`.

## Owner questions (proposed default in bold)

1. **Attribute naming for the page-local wiring:** `data-click` / `data-input` with `rt_` tokens, or a neutral name like `data-action` so no one expects the global delegator? Default: **`data-click` / `data-input` with `rt_` prefix** (matches CLAUDE.md vocabulary and the audit message).
2. **Add a one-line CSS comment in the PF block of `index.html`** explaining that the `.pf-*` classes are applied via `el()`? Default: **No** (avoids a merge conflict with the in-flight Phase 2 branch and the risk of creating a new N6 def from comment text; document in the ledger and commit message instead).
3. **Flip `ADVISORY_ONLY_PREFIXES` in `scripts/xss-audit.js` to make `tools/*.html` findings blocking** once the audit shows 0 there? Default: **No, separate follow-up task** (it changes a pre-commit gate, and `tools/` may hold other pre-existing finding types that this plan has not enumerated; the step-0 audit run will show them).
4. **Silence the 13 `.pf-*` N6 false positives?** (a) allowlist/baseline entry with a comment, (b) teach N6 the `el(tag, 'className', ...)` pattern, or neither. Either of (a)/(b) edits a scanner or baseline file and adds it to Files Touched (section 6b). Default: **Neither; keep the CSS and log it as tech debt** (N6 is advisory forever per D6; if the owner wants it fixed, prefer (b), which needs no baseline rewrite).
5. **Add `:focus-visible` styling** to the Close Portal button while moving the hover rule? Default: **No** (keep behavior identical).
6. **Stepper tap zones (45px wide) and the `✕ Close` label:** fix here or log? Default: **Log as follow-ups**; this task is a no-visual-change refactor.
7. **Dead `MOBILE_PLANNING_UPDATE` broadcast** (`window.syncChannel` is undefined because `syncChannel` is a script-scope `let`): leave as is, or fix? Default: **Leave unchanged and log a follow-up**; fixing it changes cross-device behavior and needs a check that the PC side handles the event.
8. **Close Portal on QR/URL-opened phones** may not close the tab. Default: **Preserve `window.close()` exactly, record the real behavior during testing, and log a UX follow-up if it is a no-op** (for example, a "You can close this tab" fallback message would be a separate task).
