# Plan: Remove Inline Handlers from the Remote Tools and Clear Unused Phase 2 Styles

**Branch:** `chore/remote-tools-inline-handlers`
**Logged by:** `/idea_intake` — 2026-12-23

## Goal

1. Remove the 15 inline event handlers in the two standalone tools (`tools/remote-capture.html` 1 line, `tools/remote-scanner.html` 14 lines). The XSS audit reports them as advisory only, but CLAUDE.md forbids inline handlers in static markup.
2. Decide the status of about 13 `.pf-*` style classes that the Nomenclature Audit reports as unused in `index.html`. Either use them in Phase 2, or delete them.

## Current State

- `tools/remote-capture.html:475` — `Close Portal` button uses `onclick="window.close()"` and inline `onmouseover`/`onmouseout` style hacks.
- `tools/remote-scanner.html` — 14 lines with `onclick`/`oninput` (mobile tabs, mode buttons, delta and count steppers, sliders).
- The Nomenclature Audit (`N6_UNUSED_CSS`) lists `.pf-hl-lead`, `.pf-hl-kept`, `.pf-crumb`, `.pf-crumb-x`, `.pf-term`, `.pf-static`, `.pf-result`, `.pf-op`, `.pf-chip`, `.pf-empty`, `.pf-mini-row`, `.pf-xl-empty`, `.pf-xflag`. These were added with PROFIT FORENSICZ and are used only by the Phase 2 work.

## Proposed Approach

1. **Inline handlers:** replace each with a `data-click` / `data-change` / `data-input` token, and add a matching `case` in the page's event handling. `remote-capture.html` and `remote-scanner.html` are standalone pages, so decide first whether they load `system-event-delegator.js`. If not, attach listeners with `addEventListener` after DOM load (static markup, so no dynamic injection concern). Hover styling moves into the stylesheet as `:hover`.
2. **`.pf-*` classes:** check against the Phase 2 plan. If Phase 2 uses them, leave them and add a note to the baseline. If not, delete them from the `<style>` block.

## Security Considerations

- Inline handlers are not XSS vectors by themselves, but removing them is required for the CLAUDE.md rule and for a strict future CSP.
- The `window.close()` button must keep working when the page was opened in a pop-up. Verify on the remote-capture page.
- Do not change the DOM IDs without updating the Master Reference Mermaid blueprint (topological integrity rule).

## Vanilla JS / UI Constraints

- No layout change. The button bounding boxes and 48px tap zones must stay the same.
- Use the Master Reference UI standards; no new utility classes.

## Verification

- `node scripts/xss-audit.js --warn` reports 0 `INLINE_EVENT_HANDLER_IN_HTML` findings for `tools/remote-*.html`.
- `node scripts/nomenclature-audit.js --warn` shows `N6_UNUSED_CSS` reduced by the number of `.pf-*` classes removed.
- Manual: open `tools/remote-scanner.html` on a phone-sized viewport, switch tabs, use the mode buttons and steppers, and confirm the values update. Open `tools/remote-capture.html` and click **Close Portal**.

## Files Touched

- tools/remote-capture.html
- tools/remote-scanner.html
- index.html
