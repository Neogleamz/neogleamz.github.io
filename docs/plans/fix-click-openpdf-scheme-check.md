# Plan: fix/click-openpdf-scheme-check — URL scheme validation for data-url openers

Branch: `fix/click-openpdf-scheme-check` (create from `main`; ship via `/ship-it`)
Severity / priority: Security HIGH, P0
Status: PLAN ONLY — halt for owner approval before any code is written.

## 1. Objective

Every code path that turns a `data-url` attribute value (or similar DB-sourced URL string) into a navigation or a media element must first validate the URL with a single shared guard. Required outcome:

- Only absolute `https:` URLs are opened. Same-origin relative paths are NOT allowed, because verified code never produces them (see Evidence E6).
- Anything else is refused with a visible in-app message. No `alert()`. Use the existing `window.showToast(msg, 'error')`.
- Parsing is done with `new URL()`. Raw string prefix checks are not enough.
- Opened windows are detached from the opener, and the `window.open` return handle is null-checked.
- Legitimate links keep working. These are Supabase storage public URLs (SOP PDFs, images, videos), Google Drive preview/thumbnail URLs, and SharePoint embed URLs.
- A jest test file, `tests/url-scheme-guard.test.js`, covers allowed cases, refused cases, and the packerz path.

## 2. Evidence (verified against live code, 2026-12-23)

| # | Location | Fact |
|---|----------|------|
| E1 | `assets/js/system-event-delegator.js:1272-1276` | `case 'click_openPdf'` calls `window.open(el.getAttribute('data-url'), '_blank')`. No validation, no null check, no noopener. |
| E2 | `assets/js/system-event-delegator.js:1277-1286` | `click_openVideo` and `click_openImage` pass `el.getAttribute('data-url')` to `window.openMediaModal(url, 'vid'/'img')` unvalidated. |
| E3 | `assets/js/packerz-module.js:2309-2311` | `action === 'openWindowBlank'` calls `window.open(btn.dataset.url, '_blank')` unvalidated. |
| E3b | `assets/js/packerz-module.js:2305-2306` | `action === 'openMediaContext'` calls `openMediaModal(btn.dataset.url, btn.dataset.type)` unvalidated. `data-type` can be `img`, `vid` or `iframe`. |
| E4 | `assets/js/production-module.js:30-36` | `openMediaModal(url, renderType)` interpolates `url` directly into `<img src>`, `<video src>`, or `<iframe src>` templates. These go through `window.safeHTML`, but the scheme is never checked. The `iframe` branch is the `else` for any `renderType` other than `img` or `vid`. |
| E5 | `assets/js/production-module.js:1797-1806` | `data-url` is read back with `getAttribute` and passed to `openMediaModal(url, 'img'/'vid'/'iframe')`. This is a third caller of the same sink. |
| E5b | `assets/js/packerz-module.js:3132` | `img.addEventListener('click', () => window.open(imageUrl, '_blank'))`. The URL comes from the upload flow (`getPublicUrl`, ~2987). Lower risk, but it is the same pattern. |
| E6 | Origins of `data-url` values | (a) `production-module.js:378` and `packerz-module.js:1639, 1696, 2987` use `supabaseClient.storage.from(<sop-media bucket>).getPublicUrl(path)`. These are absolute `https://qefmeivpjyaukbwadgaz.supabase.co/storage/v1/object/public/...` URLs. (b) Authoring tokens `[PDF:...]`, `[VID:...]`, `[IMG:...]` are matched by `https?:\/\/` regexes (`production-module.js:2638-2644, 2657-2660`; `packerz-module.js:748-765`), so they are always absolute. (c) SOP step `attachments` / `m1..m3` `.url` values come from DB JSON (`packerz-module.js:681-697`, `production-module.js:~1735-1752`). They are Supabase public URLs, Google Drive (`https://drive.google.com/file/d/<id>/preview` and `/thumbnail?id=`), or SharePoint links. The code never emits a relative path for these. Conclusion: https-only is sufficient, and no relative-path allowance is needed. |
| E7 | `assets/js/neogleamz-engine.js:52-64` | `window.safeHTML` sanitizes through DOMPurify, and its `ADD_ATTR` list explicitly keeps `data-url` (line 56). So the DB value survives sanitization and reaches the handlers above. |
| E8 | `index.html:22` vs `index.html:6612, 6619, 6620` | The delegator loads in `<head>` (line 22). `neogleamz-engine.js` loads at 6612, `packerz-module.js` at 6619, and `production-module.js` at 6620. All handlers run at click time, so a helper defined in the engine is available to all three consumers. The consumers must still feature-detect it and fail closed. |
| E9 | `index.html:4785-4798` | `window.showToast(msg, type)` exists. It sets `innerText` (safe) and needs no new DOM. Use it as the visible in-app refusal message. `kpi-reports-module.js:188` already uses the same pattern (`typeof window.showToast === 'function'`). |
| E10 | `tests/ledger-paging.test.js:8-11` | Precedent: jest loads the real engine with `require('../assets/js/neogleamz-engine.js')` under jsdom. `jest.config.js` matches `tests/**/*.test.js`, uses `setupFiles: tests/setup.js`, and has `collectCoverage` on. |
| E11 | `window.open` and noopener | `window.open(url, '_blank', 'noopener')` always returns `null`, so it cannot be combined with a null check for popup blocking. See Owner Decision D3. |

## 3. Scope

IN scope
- A shared guard, `window.parseSafeMediaUrl(raw)`, plus a sibling `window.openSafeUrl(raw)`. Both go in `neogleamz-engine.js` so they are jest-testable and already loaded before any click can occur.
- `click_openPdf` (E1), `click_openVideo` and `click_openImage` (E2) in the delegator.
- `openWindowBlank` and `openMediaContext` (E3, E3b) in packerz.
- `openMediaModal` internal guard, as defense in depth (E4). It covers the three callers E2, E3b and E5 with one change.
- Packerz thumbnail `window.open(imageUrl)` (E5b), subject to Owner Decision D5.
- New jest test file.

OUT of scope (log in Bucket List §Technical Debt after ship; do not fix here)
- Authoring-side validation (`[PDF:...]` token entry, DB write-time checks, `sop-media` bucket policy).
- Host allowlisting (see D2).
- A CSP header or meta tag change.
- The no-op `.replace(/"/g, '"')` at `packerz-module.js:684`, and the `\'` pseudo-escaping in `parseImgs` / `parseInlineMedia` (`production-module.js:2638-2644`, `packerz-module.js:748-765`). These are separate attribute-escaping debt. Note that the guard returns the `URL`-normalized `href`, which neutralizes stray quote characters for the openers.
- Other `window.open` calls. `inventory-module.js:1059`, `production-module.js:1054, 2422, 2619`, `packerz-module.js:1024`, `kpi-reports-module.js:186`, and `profit-forensicz-module.js:1682` open blank print windows and use DOMPurify. `system-tools-module.js:2309` opens a hardcoded literal URL. None opens a DB-sourced URL.
- `tools/remote-capture.html` `data-url` use. It is a standalone tool page, not part of these paths.
- Schema and RLS changes: none.

## 4. Owner decisions needed (with defaults)

| ID | Question | Default if no answer |
|----|----------|----------------------|
| D1 | Allow `http:` URLs? The authoring regexes accept `https?://`, so legacy tokens could hold `http://` links. | NO. Refuse with a toast. The live site is HTTPS, so mixed-content blocking would break `http:` media anyway. After ship, grep the DB for `http://` SOP attachment URLs as a separate cleanup. |
| D2 | Add a host allowlist (supabase.co, drive.google.com, sharepoint.com, ...) on top of the scheme check? | NO. Scheme-only for this P0. Users legitimately paste arbitrary https links, and an allowlist risks breaking SOP content. Revisit as a follow-up. |
| D3 | Popup-blocker handling vs noopener. A `'noopener'` feature string makes `window.open` return `null` always, so the null check could not detect a blocked popup. | Call `window.open(href, '_blank')` with no feature string. If the handle is null, show the toast "Pop-up blocked. Allow pop-ups for this site, then try again." Otherwise set `win.opener = null` inside try/catch, immediately after the call. This satisfies both the null check and noopener intent. The alternative is `'noopener,noreferrer'` with no null check. |
| D4 | Should `openMediaModal` also self-guard (defense in depth), or only the click handlers? | YES, guard inside `openMediaModal` as well. It is the single sink for `img`, `vid` and `iframe`, and it touches `production-module.js`. |
| D5 | Include the packerz thumbnail click at `packerz-module.js:3132` (E5b)? The value is from `getPublicUrl`, so risk is low. | YES, one line through the same helper. It is the same file and the same pattern, and consistency avoids a leftover raw `window.open`. |
| D6 | Refusal message wording. | "Blocked: link is not a secure (https) URL." Static string. Never echo the URL into the message. |
| D7 | Bump `?v=` cache-bust query strings in `index.html`? | NO in this branch. Leave to the normal release flow (`/release`). If the owner wants the fix live immediately, `index.html` is added to Files Touched. |

## 5. Ordered implementation steps

Do not write code until the owner approves. Describe-level steps only.

### Step 1 — `assets/js/neogleamz-engine.js` (add the guard, directly after `window.safeHTML`, ~line 64)

1. Add `window.parseSafeMediaUrl(raw)`.
   - It returns the normalized `href` string for an allowed URL, otherwise `null`.
   - Reject non-strings, empty strings, and strings that are whitespace-only after `trim()`.
   - Parse with `new URL(trimmed)` and NO base argument, so relative or protocol-relative inputs throw and are refused. Wrap it in try/catch and return `null` on a throw.
   - Allow only when `parsed.protocol === 'https:'`. Compare the parsed protocol, never a string prefix.
   - Reject URLs with embedded credentials (`parsed.username` or `parsed.password` non-empty). Reject an empty hostname.
   - Return `parsed.href`, not the raw input. The normalized href is what gets used downstream.
2. Add `window.refuseUnsafeUrl()`.
   - It shows the static refusal toast (D6) via `window.showToast(msg, 'error')` when `showToast` is a function.
   - Otherwise it only calls `window.sysLog(msg, true)` when `sysLog` is a function. No `alert()` and no `console`-only silence.
   - It also logs through `sysLog` (not the URL contents, only that a refusal occurred) for audit.
3. Add `window.openSafeUrl(raw)`.
   - It calls `parseSafeMediaUrl`. On `null` it calls `refuseUnsafeUrl()` and returns `false`.
   - Otherwise it follows D3: `const win = window.open(href, '_blank')`.
   - If `!win`, show the popup-blocked toast and return `false`.
   - If `win` is set, run `try { win.opener = null; } catch (_e) { /* cross-origin race: benign */ }` and return `true`.
   - Wrap the whole thing in try/catch so a thrown error can never leave the click handler in a half state.
4. Vanilla constraints: `const`/`let` only (no `var`), native DOM and `URL` only, no new dependencies.

### Step 2 — `assets/js/system-event-delegator.js` (lines ~1272-1286)

1. `click_openPdf`: keep `preventDefault()` and `stopPropagation()`. Replace the raw `window.open` with `window.openSafeUrl(el.getAttribute('data-url'))`.
2. Fail closed: if `typeof window.openSafeUrl !== 'function'`, do nothing visible-unsafe (log via `sysLog` only). Never fall back to a raw `window.open`. This is the same philosophy as the banned ternary in CLAUDE.md.
3. `click_openVideo` and `click_openImage`: before calling `openMediaModal`, run `const safeUrl = window.parseSafeMediaUrl(el.getAttribute('data-url'))`. If `null`, call `window.refuseUnsafeUrl()` and `break`. Otherwise pass `safeUrl`.
4. No inline handlers, no new `data-click` tokens, and no new UI elements.

### Step 3 — `assets/js/packerz-module.js`

1. Line ~2305-2306 (`openMediaContext`): guard `btn.dataset.url` with `parseSafeMediaUrl` and refuse with a toast on `null`. Also whitelist `btn.dataset.type` to `img`, `vid` or `iframe`, and default to refusing an unknown type. Pass the normalized href to `openMediaModal`.
2. Line ~2309-2311 (`openWindowBlank`): keep `preventDefault` and `stopPropagation`. Replace `window.open(btn.dataset.url, '_blank')` with `window.openSafeUrl(btn.dataset.url)`. Feature-detect and fail closed as in Step 2.
3. Line ~3132 (D5): change the thumbnail click to `window.openSafeUrl(imageUrl)`.
4. Do not touch the markup builders at lines ~684-764 (out of scope, see §3).

### Step 4 — `assets/js/production-module.js` (`openMediaModal`, line 30)

1. At the top of the existing `try`, compute `const safeUrl = window.parseSafeMediaUrl(url)`. If `null`, call `window.refuseUnsafeUrl()` and return before touching `mediaContainer` or the modal. No half-open modal and no stale container content.
2. Use `safeUrl` (not `url`) in all three templates (`img`, `vid`, `iframe`).
3. Keep `window.safeHTML(...)` as the only wrapper, direct and unconditional. Do NOT introduce the `window.safeHTML ? ... : ...` ternary.
4. Keep the existing `catch` and `sysLog`. Optionally whitelist `renderType` to the three known values so an unknown type cannot silently fall into the iframe branch (this is a behavior-preserving tightening: all current callers pass `img`, `vid` or `iframe`).

### Step 5 — `tests/url-scheme-guard.test.js` (new; see §7)

### Step 6 — Verification before commit (post-task swarm)

`node scripts/xss-audit.js --warn` (no new hits; none expected because no `innerHTML` is added), `npm test`, `npx eslint .`, then the manual guide (§7).

## 6. Security requirements checklist

- URL validation uses `new URL()` with no base. Allow only `protocol === 'https:'`. Reject userinfo and an empty host.
- Refused schemes include at minimum `javascript:`, `data:`, `vbscript:`, `blob:`, `file:`, `http:` (D1 default), protocol-relative `//host/x`, bare relative paths, and non-string/empty input. The tests prove each.
- Mixed-case and whitespace-padded or control-character-padded inputs are handled by the URL parser and `trim()`. The tests prove this.
- Use the normalized `href` downstream, never the raw attribute string.
- Visible refusal: `showToast(..., 'error')`, not `alert()`. The toast text is static and never includes the offending URL, and `showToast` already uses `innerText`.
- `window.open` handling follows D3: null-check, then `opener = null` in try/catch. The alternative `noopener` feature string is documented but not the default.
- No new `innerHTML` or `insertAdjacentHTML` assignments. The existing `window.safeHTML(x)` direct-call pattern in `openMediaModal` is preserved. The FORBIDDEN_TERNARY is not used anywhere. Fail-closed on a missing helper means "do nothing", never "raw `window.open`".
- Print windows: untouched (they already use `DOMPurify.sanitize`).
- RLS: no change. This is client-side hardening only. Note for the record that the Supabase `sop-media` bucket is public-read and DB rows carrying URLs are editable by authorized users, which is exactly why client-side validation at the sink matters.
- Vanilla JS: no `var`, no framework, native DOM and `URL` only. Web Bluetooth is not involved.
- 8-point grid, tap zones, and the "Close" button rules: not affected (no new UI).
- The 4-state UX for this change:
  - Loading: not applicable, because the action is synchronous.
  - Error: toast on refusal, and a toast on popup-blocked.
  - Empty: a missing or empty `data-url` is treated as refused with the same toast.
  - Success: the link or modal opens.
- UI mutex (`executeWithButtonAction`): not applicable. These are read-only navigations with no DB mutation.
- Zero-refresh: no data mutation, so no render functions need re-invoking.
- Schema: none. The Master Reference needs no update for this change, and CLAUDE.md's topology rule is not triggered because no button, modal, or element is created, moved, or removed.
- Per the ledger-exemption rule, do not commit the Bucket List or Master Reference with this fix.

## 7. Tests and acceptance criteria

New file `tests/url-scheme-guard.test.js`. Use `@jest-environment jsdom` (the default per `jest.config.js`). Follow the `ledger-paging.test.js` pattern: `require('../assets/js/neogleamz-engine.js')` in `beforeAll`. Mock `window.showToast = jest.fn()`, `window.sysLog = jest.fn()` and `window.open = jest.fn()`.

`parseSafeMediaUrl` cases
- ALLOWED (returns a non-null https href):
  - a Supabase storage public URL, `https://qefmeivpjyaukbwadgaz.supabase.co/storage/v1/object/public/sop-media/sops/batches/x/1_file.pdf`
  - a Google Drive preview URL
  - a Drive thumbnail URL with a query string
  - a SharePoint URL with `?action=embedview`
  - a URL with leading and trailing whitespace (trimmed)
  - an uppercase scheme (`HTTPS://...`), which normalizes to lowercase
- REFUSED (returns `null`):
  - `javascript:` (plain, mixed-case, whitespace/newline-padded)
  - `data:text/html,...`
  - `vbscript:`
  - `blob:https://...`
  - `file:///...`
  - `http://...` (D1 default)
  - `//evil.example/x` (protocol-relative)
  - `/relative/path.pdf` and `relative.pdf`
  - `https://user:pass@host/x` (credentials)
  - `''`, `'   '`, `null`, `undefined`, a number, an object

`openSafeUrl` cases
- Allowed URL, `window.open` mock returns a handle object: `window.open` is called once with the normalized href and `'_blank'`, the handle's `opener` becomes `null`, and the function returns `true`.
- Allowed URL, `window.open` returns `null` (popup blocked): `showToast` is called once with `'error'` and the function returns `false`.
- Refused URL: `window.open` is NOT called, `showToast` is called once with `'error'`, `alert` is never called (spy on `window.alert`), and the function returns `false`.
- `showToast` absent: no throw, and `sysLog` is called instead.

Delegator path (`click_openPdf`, `click_openVideo`, `click_openImage`)
- Set up the DOM with `<button data-click="click_openPdf" data-url="...">`.
- Load the delegator with `require('../assets/js/system-event-delegator.js')`, then dispatch `DOMContentLoaded` on `document` (the module registers inside that listener).
- Click with a refused URL: `window.open` and `openMediaModal` are not called, and a toast is shown.
- Click with an allowed URL: `window.open` is called once.
- If `window.openSafeUrl` is deleted: nothing opens and there is no throw (fail closed).

Packerz path
- Set `window.isPackerzListenerBound` to `false`/undefined and `require('../assets/js/packerz-module.js')`. If the module's top level cannot load under jsdom without heavy globals, stub the minimum globals. If that proves impractical, fall back to extracting the handler into a testable `window.packerzHandleOpenAction` shim. In that case this is a second owner flag, and the fallback must be reported before implementation proceeds.
- `[data-app-click="openWindowBlank"]` with a refused URL: no `window.open`, and a toast is shown.
- `[data-app-click="openWindowBlank"]` with an allowed URL: `window.open` is called once.
- `[data-app-click="openMediaContext"]` with `data-type="img"` and a refused URL: `openMediaModal` is not called with that URL, and a toast is shown.

`openMediaModal` guard
- `require('../assets/js/production-module.js')` if loadable. Otherwise cover this through the engine helper plus a source-structure assertion.
- With a refused URL, `#mediaContainer` stays empty and `#mediaModal` is not displayed.
- With an allowed URL, the modal opens and the container holds an element whose `src` equals the normalized href.

Acceptance criteria
1. `npm test` passes: the new file is green and the pre-existing suites show no regressions.
2. `npx eslint .` shows no new errors.
3. `node scripts/xss-audit.js --warn` reports no new violations (expected delta: zero).
4. A repo grep shows no remaining unvalidated `window.open(<attribute-derived value>)` in the delegator or packerz (the allowed remaining `window.open('', ...)` blank print windows and the hardcoded regex101 literal are unchanged).
5. Manual: a legitimate SOP PDF, video and image still open (see testing guide below).

Manual testing guide (to be output at task end, in the CLAUDE.md format)
- Browser: Chrome 120+. Environment: `http://127.0.0.1:5500` or the live site.
- Hub tab MAKERZ → SOP viewer (production telemetry lines): click a "View PDF" button (opens in a new tab), a "Play Video" button (media modal), and an image thumbnail (media modal).
- Hub tab FULFILLZ → PACKERZ → live SOP panel: click "View PDF", "Play Video", and an image thumbnail with a legitimate SOP. All still work.
- Refusal: in a test SOP only (never on production data), set one attachment URL to a non-https value and confirm that clicking it shows the red toast and opens nothing. Restore the data afterward.
- DB verification: not applicable, because there are no writes.
- Regression: the SOP media picker and upload flow (`sop-media` bucket), and the Drive-based embeds (`/preview` iframes).

## 8. Rollback

- Every change is client-side and has no schema or data impact. Rollback is `git revert` of the fix commit(s), or revert the merge commit on `main` via the normal `/ship-it` flow.
- The step order is additive: the Step 1 helper can ship alone harmlessly. If a regression is found in one consumer file (say packerz), revert only that file's commit. The helpers stay, and the other consumers stay guarded.
- Failure mode to watch: over-refusal of legitimate links (for example a legacy `http://` SOP attachment, D1). The mitigation is to fix the data or, with owner approval, flip D1 to allow `http:`. Do not relax to a prefix check.
- If the CDN or GitHub Pages cache serves a stale engine alongside new delegator code, consumers fail closed (nothing opens, no raw fallback). Resolve by bumping `?v=` (D7).

## Files Touched

- assets/js/neogleamz-engine.js
- assets/js/system-event-delegator.js
- assets/js/packerz-module.js
- assets/js/production-module.js
- tests/url-scheme-guard.test.js
- docs/plans/fix-click-openpdf-scheme-check.md
