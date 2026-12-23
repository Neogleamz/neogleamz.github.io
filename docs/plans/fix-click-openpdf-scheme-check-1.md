# Batch Plan 1: fix/click-openpdf-scheme-check - shared https-only URL guard

Branch: `fix/click-openpdf-scheme-check` (from `main`; ship via `/ship-it`)
Severity / priority: Security HIGH, P0
Status: PLAN ONLY. HALT for owner approval (decisions D1-D7, section 2) before any code is written.
Supersedes nothing: the intake plan `docs/plans/fix-click-openpdf-scheme-check.md` is left unchanged. This file is the execution-ready batch plan and wins where the two differ (differences are listed in section 1.2).

## 0. Result in one paragraph

Four small helpers are added to `assets/js/neogleamz-engine.js`. Every place that turns a DB-sourced `data-url` value into a navigation (`window.open`) or a media element (`openMediaModal`) is routed through them. Only absolute `https:` URLs without credentials pass. Everything else is refused with one static red toast. Missing helper means fail closed (nothing opens). No schema, RLS, UI-element, or Mermaid change.

## 1. Independent re-verification of the intake plan against live code (2026-12-23)

### 1.1 Line-number audit (post PROFIT FORENSICZ merge)

Every line reference in the intake plan was re-read in the live files. Result: no stale line numbers.

| Intake ref | Live location | Status |
|---|---|---|
| E1 `click_openPdf` | `assets/js/system-event-delegator.js:1272-1276` (`window.open` at 1275) | confirmed |
| E2 `click_openVideo` / `click_openImage` | `system-event-delegator.js:1277-1286` (calls at 1280, 1285; both gated only by `if(window.openMediaModal)`) | confirmed |
| E3 `openWindowBlank` | `assets/js/packerz-module.js:2309-2311` (`window.open` at 2311) | confirmed |
| E3b `openMediaContext` | `packerz-module.js:2305-2306` (bare global `openMediaModal`) | confirmed |
| E4 `openMediaModal` | `assets/js/production-module.js:30-36` (single-line `try`; `else` branch = iframe) | confirmed |
| E5 three `openMediaModal(url, ...)` callers | `production-module.js:1796-1807` (img 1798, vid 1802, iframe 1806) | confirmed |
| E5b thumbnail click | `packerz-module.js:3132`, inside `window.handleRemoteCaptureCompleteOnPC` (3057) | confirmed |
| E6 URL origins | `getPublicUrl` at `production-module.js:378`, `packerz-module.js:1639, 1696, 2987`; token regexes `production-module.js:2638-2644, 2657-2660`; packerz builders `687-695, 750-764` | confirmed |
| E7 `safeHTML` | `neogleamz-engine.js:52-64`; `data-url` in `ADD_ATTR` at line 56; the function ends at line 64 | confirmed |
| E8 load order | `index.html:22` delegator (head); `:6612` engine; `:6619` packerz; `:6620` production; all share `?v=v.2026.12.23.0503` | confirmed |
| E9 `showToast` / `sysLog` | `index.html:4785-4798` (`window.showToast`, sets `innerText`, id `neoToast`); `sysLog(msg, isError, payload, isTelemetry)` at `index.html:4693` | confirmed |
| E10 test precedent | `jest.config.js` (jsdom, `tests/**/*.test.js`, `tests/setup.js`, coverage on) | confirmed |
| Other `window.open` sites | blank print windows (`inventory-module.js:1059`, `kpi-reports-module.js:186`, `production-module.js:1054, 2422, 2619`, `packerz-module.js:1024`, `profit-forensicz-module.js:1682`) use DOMPurify; `system-tools-module.js:2309` is a hardcoded literal | confirmed out of scope |

Other `data-url` consumers: packerz markup at 1718 and 1740 also emits `data-click="click_openImage"`, which routes through the delegator path (covered by the delegator edit). No other module reads `data-url` and opens it.

### 1.2 Corrections and improvements over the intake plan

1. jsdom loadability is confirmed, so the intake's "second owner flag / handler-extraction shim" is not needed. Precedents: packerz is `require`d in `tests/unified-parity.test.js:23`; production in `tests/production-engine.test.js:17` and `tests/comment-sync.test.js:81`; the real delegator in `tests/profit-journal.test.js:33-34` (with `DOMContentLoaded` dispatched manually). Fallback ladder is still stated in section 6.5.
2. `openMediaModal` is a plain top-level `function` declaration. In a browser classic script it becomes `window.openMediaModal`, which is why the delegator can call it. Under jest `require` (CommonJS) it stays module-local and is NOT on `window`. The test therefore loads production-module as a classic script via `window.eval(fs.readFileSync(...))`, exactly as `profit-journal.test.js:29` does for `sales-module.js`. No production source change is needed for testability.
3. The intake duplicated "parse, refuse, feature-detect, fail closed" in three places (delegator video/image, packerz media). This plan adds one fourth helper, `window.openSafeMedia(raw, renderType)`, so every consumer becomes a single guarded call with one fail-closed branch.
4. Intake section 3 says the normalized `href` neutralizes stray quote characters. That is only partly true. The URL parser percent-encodes double quote, `<`, `>` and whitespace in path and query, but an apostrophe in the path is left as is. All sinks here use double-quoted attributes (`openMediaModal` templates), so this is safe, but the tests assert only what is true (no `"`, `<`, `>`, whitespace in the result).
5. `openMediaModal` unknown `renderType` handling is promoted from "optional" to required (an unknown type must not fall into the iframe branch).
6. Un-gated render-time sinks are noted as follow-up debt (not click-gated, so not in this fix): `<iframe src="${mediaUrl}">` and `<img src>` in `packerz-module.js:687-695, 764`, `production-module.js:1744-1752, 2644, 2660`. `safeHTML` (DOMPurify) filters `src` values on its way in, which is a mitigating control that this plan does not rely on and did not re-verify. Log in Bucket List section Technical Debt after ship.

## 2. Owner decisions D1-D7 (recommended defaults)

| ID | Question | Recommended default | Reason |
|----|----------|---------------------|--------|
| D1 | Allow `http:`? | NO, refuse | Site is served over HTTPS, so mixed content is blocked by browsers anyway; a legacy `http://` row should be fixed in data, not tolerated in code. |
| D2 | Host allowlist on top of scheme check? | NO, scheme-only | Users paste arbitrary https links; an allowlist risks breaking SOP content for a P0 that is about schemes. Revisit later. |
| D3 | noopener vs popup-blocker detection | Two-step: `window.open(href, '_blank')` with NO feature string, null-check the handle, then `win.opener = null` in try/catch | The `'noopener'` feature string always returns `null`, which would make the null check meaningless. This keeps both properties. |
| D4 | `openMediaModal` self-guards? | YES | It is the single sink for img/vid/iframe and has three callers (delegator, packerz, three production listeners); one guard covers all, including future callers. |
| D5 | Include packerz thumbnail click (3132)? | YES | Same file, same raw-`window.open` pattern, one line; avoids a leftover unvalidated `window.open`. |
| D6 | Refusal wording | `Blocked: link is not a secure (https) URL.` (static, never echoes the URL) | Static text cannot reflect attacker-controlled content and tells the user what to fix. |
| D7 | Bump `?v=` cache-bust in `index.html` on this branch? | NO | Leave to `/release`; keeps this branch to 5 files. If the owner wants it live immediately, add `index.html` to Files Touched. |

If an answer differs from the default: D1=allow changes the `protocol` check to accept `http:` and flips test cases R9/O-cases; D2=yes adds a host check inside `parseSafeMediaUrl` only; D3 alternative (`'noopener,noreferrer'`, no null check) changes only `openSafeUrl` and drops test O3; D4/D5 remove the matching steps and tests.

## 3. Shared guard: exact API (all in `assets/js/neogleamz-engine.js`)

Insert directly after the closing `};` of `window.safeHTML` (currently line 64), under a new comment banner `// URL SCHEME GUARD (https-only link/media openers)`. Names kept from the intake plan plus one new helper; all attached to `window` to match the file's existing style.

### 3.1 Signatures and contracts

```
window.parseSafeMediaUrl = function (raw)            // returns string | null
window.refuseUnsafeUrl   = function ()               // returns undefined
window.openSafeUrl       = function (raw)            // returns boolean
window.openSafeMedia     = function (raw, renderType) // returns boolean
```

`parseSafeMediaUrl(raw)`
- Pure, no side effects, never throws.
- Non-string input returns `null`. Trim the string; empty result returns `null`.
- Parse with `new URL(trimmed)` and NO base argument inside try/catch. A throw returns `null` (this refuses relative, protocol-relative and bare-host inputs).
- Accept only when `parsed.protocol === 'https:'` (parsed property, never a string prefix test).
- Refuse when `parsed.username !== ''` or `parsed.password !== ''` or `parsed.hostname === ''`.
- Return `parsed.href` (normalized, scheme lowercased, unsafe characters percent-encoded). Downstream code uses only this value.
- No host allowlist (D2) and no length cap in this batch.

`refuseUnsafeUrl()`
- Message constant (literal inside the function, not exported): `Blocked: link is not a secure (https) URL.`
- If `typeof window.showToast === 'function'`: `window.showToast(<message>, 'error')`.
- Else if `typeof window.sysLog === 'function'`: `window.sysLog(<message>, true)`.
- Else `console.warn(<message>)` as the last resort (no `alert()` anywhere).
- Additionally, when `sysLog` exists, log a static audit line `[URL Guard] Refused unsafe link` with `isError = true` (never log the URL or any part of it).
- Never throws; never touches the DOM itself (the toast helper owns the DOM).

`openSafeUrl(raw)`
- `const href = window.parseSafeMediaUrl(raw)`; on `null` call `window.refuseUnsafeUrl()` and return `false`.
- Otherwise, inside a try/catch: `const win = window.open(href, '_blank')` (exactly two arguments; no feature string).
  - `!win`: show toast `Pop-up blocked. Allow pop-ups for this site, then try again.` (type `'error'`, same fallbacks as above, same wording as `kpi-reports-module.js:188`) and return `false`.
  - `win` set: `try { win.opener = null; } catch (_e) { /* benign: handle may be restricted */ }`, return `true`. A throw from the setter must still yield `true`.
- A throw from `window.open` itself is caught, logged via `sysLog` (static text), shows the same pop-up toast, returns `false`.
- Must be called synchronously inside the click handler so the browser treats it as a user gesture.

`openSafeMedia(raw, renderType)`
- `const href = window.parseSafeMediaUrl(raw)`; on `null` call `refuseUnsafeUrl()` and return `false`.
- `renderType` must be one of `'img'`, `'vid'`, `'iframe'`; otherwise `sysLog('[URL Guard] Unsupported media type', true)` (developer error, no user toast) and return `false`.
- If `typeof window.openMediaModal !== 'function'`: `sysLog('[URL Guard] openMediaModal unavailable', true)` and return `false`.
- Otherwise `window.openMediaModal(href, renderType)` and return `true`.

Constraints for all four: `const`/`let` only (no `var`), native `URL`/DOM only, no new dependencies, no new global lexical bindings (everything hangs off `window`), JSDoc comments in the same style as neighbouring functions.

### 3.2 Final noopener approach per call site

| Call site | Final approach |
|---|---|
| Delegator `click_openPdf` (1275) | `window.openSafeUrl(...)`: plain `window.open(href,'_blank')`, null check, `win.opener = null` |
| Packerz `openWindowBlank` (2311) | same, via `window.openSafeUrl(btn.dataset.url)` |
| Packerz thumbnail click (3132) | same, via `window.openSafeUrl(imageUrl)` |
| Delegator video/image, packerz `openMediaContext`, production img/vid/iframe listeners | no `window.open`; modal render only, so opener handling does not apply |

There is exactly one `window.open` for external URLs after this change (inside `openSafeUrl`), so opener handling lives in one place.

### 3.3 Fail-closed rule (applies to every consumer)

A consumer never contains a raw `window.open(<attribute value>)` or a raw `openMediaModal(<attribute value>)` fallback. If the helper it needs is not a function, it logs `[URL Guard] <helper> unavailable; link blocked` via `window.sysLog` (only if that is a function) and does nothing else. This is the same philosophy as the FORBIDDEN_TERNARY ban.

## 4. Ordered implementation steps

Micro-commit after each step (semantic `fix:` prefix). Steps 1 is additive and harmless on its own; each later step can be reverted independently.

### Step 1 - `assets/js/neogleamz-engine.js`
Add the four helpers from section 3. Nothing else in the file changes. Commit: `fix(security): add https-only URL guard helpers to engine`.

### Step 2 - `tests/url-scheme-guard.test.js` (part A: engine helpers)
Create the file with the loader/fixtures from section 6.1 and the `parseSafeMediaUrl`, `refuseUnsafeUrl`, `openSafeUrl`, `openSafeMedia` suites (cases P*, R*, F*, O*, M*). These pass as soon as Step 1 exists. Commit: `test(security): URL guard unit tests`.

### Step 3 - `assets/js/system-event-delegator.js` (lines 1272-1286)
Keep each case's existing `event.preventDefault()` and `event.stopPropagation()`.
- `click_openPdf`: replace the raw `window.open` with `window.openSafeUrl(el.getAttribute('data-url'))`, guarded by `typeof window.openSafeUrl === 'function'`; otherwise the fail-closed branch from 3.3.
- `click_openVideo`: replace the `if(window.openMediaModal)` call with `window.openSafeMedia(el.getAttribute('data-url'), 'vid')`, guarded by `typeof window.openSafeMedia === 'function'` plus the fail-closed branch.
- `click_openImage`: same with `'img'`.
- No inline handlers, no new `data-click` tokens, no new DOM. Add delegator cases (D*) to the test file. Commit: `fix(security): route delegator url openers through guard`.

### Step 4 - `assets/js/packerz-module.js`
1. `openMediaContext` (line 2305-2306): replace the bare `openMediaModal(btn.dataset.url, btn.dataset.type)` with `window.openSafeMedia(btn.dataset.url, btn.dataset.type)`, guarded by `typeof window.openSafeMedia === 'function'` plus the fail-closed branch. The type whitelist now lives in `openSafeMedia`, so no duplicate logic here.
2. `openWindowBlank` (line 2309-2311): keep `e.preventDefault(); e.stopPropagation();`; replace `window.open(btn.dataset.url, '_blank')` with `window.openSafeUrl(btn.dataset.url)` guarded and fail-closed.
3. Thumbnail click (line 3132, D5): `img.addEventListener('click', () => window.openSafeUrl(imageUrl))` with the same guard; note the arrow body stays one expression.
4. Do not touch the markup builders at 684-764, the `✕` delete button at 3135 (separate UI-standard debt, not this task), or the `data-url` selector at 3154.
Add packerz cases (K*) to the test file. Commit: `fix(security): route packerz url openers through guard`.

### Step 5 - `assets/js/production-module.js` (`openMediaModal`, line 30)
1. Add the guard as the first statement inside the existing `try`, before `getElementById('mediaContainer')` is used: require `typeof window.parseSafeMediaUrl === 'function'` (else sysLog fail-closed message and `return`), then `const safeUrl = window.parseSafeMediaUrl(url)`; if `null` call `window.refuseUnsafeUrl()` (guarded by typeof) and `return` without touching the container or modal (no half-open modal, no stale content).
2. Require `renderType` in `['img','vid','iframe']`; otherwise `sysLog` and `return`.
3. Use `safeUrl` (not `url`) in all three templates. Keep `window.safeHTML(...)` as the only wrapper, called directly and unconditionally. Do NOT introduce `window.safeHTML ? ... : ...`.
4. Keep the existing `catch(e) { sysLog(e.message, true); }`. The `closeMediaModal` function (line 37) is untouched.
5. The three listeners at 1796-1807 need no edit; they call `openMediaModal`, which now self-guards (D4). A refused URL there produces the same toast.
Add production cases (P-M*) to the test file. Commit: `fix(security): self-guard openMediaModal`.

### Step 6 - verification (post-task swarm, before the final commit/ship)
- `node scripts/xss-audit.js --warn`: expected delta 0 (no `innerHTML`/`insertAdjacentHTML` added; the existing `window.safeHTML(...)` calls in `openMediaModal` remain direct).
- `npm test` (new file green, no regressions), `npx eslint .` (no new warnings).
- Greps (receipts): no `\bvar\s` introduced in changed files; no remaining `window.open(el.getAttribute`, `window.open(btn.dataset.url`, `window.open(imageUrl` in `assets/js`; no `window.safeHTML ?` ternary.
- Manual guide in section 7.

## 5. Security checklist (requirement level)

- XSS: no new HTML sinks. Only the allowed `window.safeHTML(x)` direct-call pattern is kept. FORBIDDEN_TERNARY not used. Refusal toast is static text via `showToast` (`innerText`). Print windows untouched (already `DOMPurify.sanitize`).
- URL policy: parsed-protocol check, `https:` only, no credentials, no empty host, normalized `href` used downstream, never the raw attribute.
- Refused classes: `javascript:`, `data:`, `vbscript:`, `blob:`, `file:`, `http:` (D1), `ftp:`/`ws:`/`about:`, protocol-relative, relative, URLs with credentials, non-strings, empty/whitespace.
- Fail closed everywhere (section 3.3). No `alert()`.
- RLS: no change; client-side hardening only. `sop-media` bucket policy and write-time validation are out of scope (log as debt).
- Vanilla JS: no `var`, no framework, native `URL`/DOM. Web Bluetooth not involved.
- Schema: none. Master Reference `## Database Schemas`: no update. The pre-existing uncommitted edit to `tools/SK8Lytz_App_Master_Reference.md` is left alone.
- Mermaid Architectural Blueprint: CONFIRMED no change. No button, modal, or UI element is created, moved, or removed (the refusal toast reuses the existing `showToast`).
- UI mutex (`executeWithButtonAction`): not applicable (read-only navigation, no DB mutation). Zero-refresh: not applicable (no data mutation, no render function to re-invoke).
- 4-state UX: Loading n/a (synchronous). Error: refusal toast and pop-up-blocked toast, plus fail-closed log. Empty: missing/empty `data-url` is treated as refused (toast). Success: PDF opens in a new tab, or the media modal opens.

## 6. Tests: `tests/url-scheme-guard.test.js`

### 6.1 Loader and fixtures
- Header `@jest-environment jsdom` (also the default).
- `beforeAll`: set `document.body.innerHTML` to contain `#mediaContainer`, `#mediaModal`, and `#sopSnapshotStagedThumbnails`; set `window.sysLog = jest.fn()` and `window.showToast = jest.fn()`; `tests/setup.js` already provides a pass-through `window.DOMPurify`.
- `require('../assets/js/neogleamz-engine.js')`.
- Load production-module as a classic script: `window.eval(fs.readFileSync(<repo>/assets/js/production-module.js, 'utf8'))` (precedent `profit-journal.test.js:29`), so `window.openMediaModal` is the REAL function.
- `require('../assets/js/system-event-delegator.js')` then `document.dispatchEvent(new window.Event('DOMContentLoaded'))` (precedent `profit-journal.test.js:33-34`).
- Before requiring packerz, ensure `window.isPackerzListenerBound` is falsy and set the minimal globals used by `unified-parity.test.js:8-20`; then `require('../assets/js/packerz-module.js')`.
- `beforeEach`: `jest.clearAllMocks()`, reset `window.open = jest.fn()`, `window.alert = jest.fn()`, clear `#mediaContainer`, set `#mediaModal.style.display = ''`. `afterEach`: restore any deleted helper (save originals of `openSafeUrl`, `openSafeMedia`, `parseSafeMediaUrl` once, re-assign after each test).
- Use `test.each` tables for P and R. Test host names use `example.test`; never real hosts.

### 6.2 `parseSafeMediaUrl` (engine)

ALLOWED (non-null, result starts with `https://`):

| ID | Input | Expected |
|---|---|---|
| P1 | `https://qefmeivpjyaukbwadgaz.supabase.co/storage/v1/object/public/sop-media/sops/batches/x/1_file.pdf` | returns identical string |
| P2 | `https://drive.google.com/file/d/AbC123_-xyz/preview` | identical |
| P3 | `https://drive.google.com/thumbnail?id=AbC123_-xyz&sz=w1000` | identical (query kept) |
| P4 | `https://contoso.sharepoint.com/:b:/s/site/EAbc123?e=xyz&action=embedview` | identical |
| P5 | `"  \n https://example.test/a.pdf \t "` | `https://example.test/a.pdf` (trimmed) |
| P6 | `HTTPS://Example.TEST/a` | `https://example.test/a` |
| P7 | `https://example.test/a b.pdf?x="y"<z>` | result has no space, `"`, `<`, `>` (percent-encoded) |

REFUSED (returns `null`):

| ID | Input |
|---|---|
| R1 | `javascript:alert(1)` |
| R2 | `JaVaScRiPt:alert(1)` |
| R3 | `"  \n javascript:alert(1)"` (whitespace padded) |
| R4 | `"java\tscript:alert(1)"` (control character inside scheme) |
| R5 | `data:text/html,<b>x</b>` |
| R6 | `vbscript:msgbox(1)` |
| R7 | `blob:https://example.test/00000000-0000-0000-0000-000000000000` |
| R8 | `file:///etc/hosts` |
| R9 | `http://example.test/a.pdf` (D1) |
| R10 | `//example.test/a.pdf` (protocol-relative) |
| R11 | `/relative/path.pdf` |
| R12 | `relative.pdf` |
| R13 | `https://user:pass@example.test/x` |
| R14 | `https://user@example.test/x` (username only) |
| R15 | `https://:pass@example.test/x` (password only) |
| R16 | `ftp://example.test/x`, `ws://example.test/x`, `about:blank` |
| R17 | `https://` (no host) |
| R18 | `''`, `'   '`, `null`, `undefined`, `42`, `true`, `{}`, `[]`, `new String('https://example.test/')` |

Also assert: `parseSafeMediaUrl` never throws for any of the above.

### 6.3 `refuseUnsafeUrl`, `openSafeUrl`, `openSafeMedia` (engine)

| ID | Setup | Expected |
|---|---|---|
| F1 | `showToast` present | called once with exactly `Blocked: link is not a secure (https) URL.` and `'error'` |
| F2 | `showToast` deleted, `sysLog` present | `sysLog` called with the same message and `true`; no throw |
| F3 | both deleted, `console.warn` spied | `console.warn` called; no throw; `alert` never called |
| F4 | refuse with a URL containing a unique marker string | no argument to `showToast`/`sysLog` contains the marker |
| O1 | allowed URL, `window.open` returns `{ opener: 'x' }` | `window.open` called once with exactly `(href, '_blank')` (two args); handle `.opener === null`; returns `true`; no toast |
| O2 | refused URL (each of R1, R5, R9, R13, `null`) | `window.open` not called; `showToast` once with message and `'error'`; returns `false`; `alert` not called |
| O3 | allowed URL, `window.open` returns `null` | `showToast` once with `Pop-up blocked. Allow pop-ups for this site, then try again.` and `'error'`; returns `false` |
| O4 | allowed URL, handle whose `opener` setter throws | no throw; returns `true` |
| O5 | allowed URL, `window.open` throws | no throw; returns `false`; pop-up toast shown |
| O6 | `showToast` absent | `sysLog` used instead; no throw |
| M1 | allowed URL, `'img'`/`'vid'`/`'iframe'` | `window.openMediaModal` invoked (spy via `jest.spyOn(window,'openMediaModal')` or assert DOM); receives the normalized href and type; returns `true` |
| M2 | refused URL | `openMediaModal` not invoked; refusal toast; returns `false` |
| M3 | allowed URL with `renderType` `'bogus'`, `undefined`, `'IMG'` | not invoked; `sysLog` error; no user toast; returns `false` |
| M4 | `window.openMediaModal` temporarily deleted | returns `false`; `sysLog` error; no throw |

### 6.4 Consumer behaviour (end-to-end through the real handlers)

Delegator (D*): body contains `<button data-click="click_openPdf" data-url="...">`, plus `click_openVideo` and `click_openImage` buttons; dispatch `.click()` (bubbles).

| ID | Action | Expected |
|---|---|---|
| D1 | pdf button, allowed URL | `window.open` called once with `(normalized href, '_blank')` |
| D2 | pdf button, URLs R1/R5/R9/R10/R13 and missing `data-url` | `window.open` not called; one error toast each |
| D3 | video/image button, allowed URL | `#mediaModal` display `flex`; `#mediaContainer` holds a `video`/`img` whose `src` equals the normalized href |
| D4 | video/image button, refused URL | `#mediaModal` display stays empty; `#mediaContainer` empty; error toast |
| D5 | `delete window.openSafeUrl`, click pdf (allowed URL) | `window.open` not called; no throw; `sysLog` called with an error containing `[URL Guard]` |
| D6 | `delete window.openSafeMedia`, click image (allowed URL) | modal stays closed; no throw; `sysLog` error |

Packerz (K*): body contains `<button data-app-click="openWindowBlank" data-url="...">` and `<button data-app-click="openMediaContext" data-type="img|vid|iframe" data-url="...">`.

| ID | Action | Expected |
|---|---|---|
| K1 | openWindowBlank, allowed URL | `window.open` once with `(href, '_blank')` |
| K2 | openWindowBlank, refused URL (R1, R9, R13) | not called; error toast |
| K3 | openMediaContext `img`/`vid`/`iframe`, allowed URL | modal open with matching element and normalized `src` |
| K4 | openMediaContext, refused URL | modal closed; container empty; toast |
| K5 | openMediaContext, `data-type="bogus"` or missing | modal closed; no toast; `sysLog` error |
| K6 | `window.handleRemoteCaptureCompleteOnPC('https://example.test/p.jpg')`, then click the created thumbnail `img` | `window.open` once with the normalized href |
| K7 | same call with `http://example.test/p.jpg`, click thumbnail | `window.open` not called; error toast |
| K8 | `delete window.openSafeUrl`, click openWindowBlank | not called; no throw; `sysLog` error |

Production (PM*): call `window.openMediaModal(url, type)` directly.

| ID | Action | Expected |
|---|---|---|
| PM1 | allowed URL, `'img'` / `'vid'` / `'iframe'` | modal `flex`; one child element of the right tag; `src` equals the normalized href |
| PM2 | refused URL (R1, R5, R9, R13, `null`) | container unchanged (pre-seed with a marker and assert it is NOT replaced); modal not displayed; error toast |
| PM3 | `renderType` `'bogus'`, `undefined` | container unchanged; modal not displayed; `sysLog` error |
| PM4 | `delete window.parseSafeMediaUrl` | container unchanged; modal not displayed; no throw; `sysLog` error |
| PM5 | `window.closeMediaModal()` after a successful open | modal hidden; container empty (regression) |

Source tripwire (S1): read the four changed source files from disk and assert that none of `window.open(el.getAttribute`, `window.open(btn.dataset.url`, `window.open(imageUrl` appears, and that no `window.safeHTML ?` ternary appears in `production-module.js` (cheap guard against regression).

### 6.5 Loadability fallback ladder (only if a load fails in this file)
1. Stub the missing browser globals in `beforeAll` (as other tests do), retry.
2. If `packerz-module.js` still cannot load alongside the others, load it in its own `jest.isolateModules` block or move the K* cases to a second small file in `tests/` (add that path to Files Touched).
3. Last resort: replace K1-K8 with source-structure assertions via `fs.readFileSync` (the packerz branches call `window.openSafeUrl` / `window.openSafeMedia`, and no raw `window.open(btn.dataset.url`), and report this to the owner. Do NOT refactor production code into a test shim.
4. If `window.eval` of `production-module.js` fails, add the single line `window.openMediaModal = openMediaModal;` after the function (idempotent in browsers) and report it.

### 6.6 Acceptance criteria
1. New test file green; full `npm test` shows no regressions.
2. `npx eslint .` shows no new warnings in changed files (note: `no-var` is not enabled in `eslint.config.mjs`, so the no-`var` check is the manual grep in step 6).
3. `node scripts/xss-audit.js --warn`: delta of zero.
4. Greps in step 6 are clean.
5. Manual guide (section 7) passes.

## 7. Manual testing guide (to output at task end in the CLAUDE.md format)

**Browser:** Chrome 120+. **Environment:** `http://127.0.0.1:5500` or `https://neogleamz.github.io`. **Prerequisites:** logged in; an SOP with a PDF, a video and an image attachment (Supabase `sop-media`, plus one Google Drive item if available).

Happy path
1. **MAKERZ** tab, SOP/production telemetry viewer: click **View PDF** (new tab opens), **Play Video** (media modal plays), an image thumbnail (media modal shows image). A Drive `/preview` thumbnail opens in the modal iframe.
2. **FULFILLZ** tab, **PACKERZ**, live SOP panel: the same three actions. Staged camera thumbnail (SOP snapshot staging) opens in a new tab.

Error and edge cases
1. In a TEST SOP only (never real data), set an attachment or `[PDF:...]` URL so it is not https (for example an `http://` link) and click it. Expected: red toast `Blocked: link is not a secure (https) URL.`; nothing opens. Restore the data.
2. Block pop-ups in Chrome for the site and click **View PDF**. Expected: red toast `Pop-up blocked. Allow pop-ups for this site, then try again.`

Regression
- SOP media picker and upload to `sop-media` still work.
- Print SOP windows (blank print window) still open.
- Close button on the media modal still closes it and empties the container.

Database verification: not applicable (no DB writes).

## 8. Rollback
Client-side only. Revert the offending commit (per file, steps 3-5 are independent; step 1 helpers can stay). Watch for over-refusal of legacy `http://` SOP links (D1): fix the data or, with owner approval, allow `http:`; never relax to a prefix check. If a stale cached engine is served next to new consumers, consumers fail closed (nothing opens); resolve with the normal `?v=` bump at release (D7).

## 9. Out of scope (log in Bucket List section Technical Debt after ship)
Host allowlisting (D2); authoring-side/DB write-time URL validation and `sop-media` bucket policy; CSP; render-time `src` attributes of inline thumbnails (see 1.2 item 6); `packerz-module.js:684` no-op `.replace(/"/g, '"')` and `\'` pseudo-escaping in `parseImgs`/`parseInlineMedia`; the `✕` delete-thumbnail glyph at `packerz-module.js:3135` (violates the "Close" wording rule, unrelated); DB cleanup of any `http://` attachment URLs; `tools/remote-capture.html`.

## Files Touched

- assets/js/neogleamz-engine.js
- assets/js/system-event-delegator.js
- assets/js/packerz-module.js
- assets/js/production-module.js
- tests/url-scheme-guard.test.js

(Conditional, only if D7 is answered "yes": index.html. Not included by default.)
