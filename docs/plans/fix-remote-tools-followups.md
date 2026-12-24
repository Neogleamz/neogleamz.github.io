# Plan: Remote Tools Follow-ups (scanner page a11y, dead broadcast, audit rules)

**Task:** `fix/remote-tools-followups`
**Type:** ui, security
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** Archived `chore/remote-tools-inline-handlers` (`tools/SK8Lytz_Bucket_List.md:78`, "Follow-ups (not fixed, behavior preserved)").

## Goal
Close the leftovers from the inline-handler removal on the phone scanner page: duplicate ids, the "Close" label rule, tap-zone and focus accessibility, a broadcast that never fires, and the two audit-tool gaps.

## Items
1. **Duplicate `id="mobileWrapper_audit"`** in `tools/remote-scanner.html` (lines 665 and 800). `document.getElementById('mobileWrapper_audit')` (lines 1449, 1456) only ever reaches the first. Rename one (and the matching show/hide code) or merge the wrappers.
2. **Close label.** `#phoneDiscardBtn` (line 804-806) reads `✕ Close`. CLAUDE.md requires the explicit word "Close" with no "X"/"✕", styled red (`btn-red`). Remove the glyph; restyle with a visible bounding box.
3. **Tap zones and focus.** Steppers at lines 682, 683, 712, 713 use `width:45px` (minimum is 48px; use `clamp()`/`min-width:48px`, `min-height:48px`). Tab "buttons" at lines 624-626 are `div.audit-tab` with `data-click="rt_switchTab"`; they cannot take keyboard focus. Convert to `<button type="button">` (or add `role="tab"`, `tabindex`, key handling) while keeping `data-tab` values allowlisted in the handler (line ~1710).
4. **Dead `MOBILE_PLANNING_UPDATE` broadcast.** The phone sends via `window.syncChannel` (`remote-scanner.html:1590-1593`), but the page only declares a local `let syncChannel` (line 849) and never assigns `window.syncChannel`, so the send is skipped and the PC listener (`assets/js/inventory-module.js:1490`) never fires. Fix by using the page-local `syncChannel` (guarded by `isDesktopActive` like the other sends, e.g. line 1378) rather than the window global. Add a 4-state check on the PC sliders (`stockzAuditMinSlider`, `stockzAuditLeadSlider`).
5. **`window.close()`** (`rt_closePortal`, line 1723) is likely a no-op for a tab opened from a QR code. Record the real behavior on iOS Safari and Android Chrome, and add a visible fallback (e.g. replace the view with a "You can close this tab" panel) if it does nothing.
6. **Nomenclature N6 `el()` pattern.** `scripts/nomenclature-audit.js` `checkN6` (line ~447) does not recognise class names passed as `el(tag, className)` in `assets/js/profit-forensicz-module.js`, producing false-positive unused-CSS findings (the 13 `.pf-*` classes). Teach the usage collector the helper call pattern and add a test fixture.
7. **Flip `tools/` XSS findings to blocking.** `scripts/xss-audit.js:30` `ADVISORY_ONLY_PREFIXES = ['tools' + path.sep]`. The inline-handler backlog is reported at 0 (ledger line 78); confirm with `node scripts/xss-audit.js`, then remove the prefix entry (keep `qa-dashboard.html` advisory in `ADVISORY_ONLY_FILES`, line 34).

## Security Considerations
- Item 7 is the security item: makes any future inline handler or unguarded `innerHTML` in `tools/*.html` block the commit. Run the scanner first to prove 0 findings before flipping, or the pre-commit hook will block unrelated work.
- Item 4: the scanner bridge broadcast channel has no server-side authorization (tracked in `chore/backend-security-hardening`). The PC listener must treat the slider payload as untrusted: coerce with `Number()` and clamp to the slider's `min`/`max` before assigning.
- Page remains vanilla JS; no `var`; no inline `onclick`; only `data-click` tokens already used. Any new dynamic HTML via `window.safeHTML(x)` only (never the ternary form).

## Database Changes
None.

## Deploys & Owner Approvals
None (static page and scripts via `/ship-it`).

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test`, `npx eslint .`, `node scripts/xss-audit.js` (exit 0 with `tools/` blocking), `node scripts/nomenclature-audit.js` (N6 count drops).
- Manual (Chrome 120+ plus a real phone): STOCKPILEZ -> Cycle Counts / Audit modal -> scan QR; confirm tabs reachable by keyboard, steppers at least 48px, Close button text, planning sliders on the phone move the PC sliders, and Close Portal behavior.

## Files Touched
- tools/remote-scanner.html
- assets/js/inventory-module.js
- scripts/nomenclature-audit.js
- scripts/xss-audit.js

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.

## Regroom update (2026-12-24)

- New final batch = scanner bridge channel authorization (moved from `chore/backend-security-hardening` item 5). It needs the owner's approval at its plan stop for any SQL or Realtime policy change.
- It must follow the broadcast fix (`window.syncChannel` vs `window.ccSyncChannel`) in the same task, because the lock-down can only be tested on a working channel.
