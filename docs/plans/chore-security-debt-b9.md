# Plan: Security Debt B9 (deferred items from B8)

**Task:** `chore/security-debt-b9`
**Type:** security
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `docs/plans/chore-security-debt-b8.md` section 3 "OUT (log as new ledger items, owner to prioritise)" (lines 95-102) and owner decisions D3, D4, D5 (lines 114-116). These items were never logged in the ledger. `qa-dashboard.html` ternaries (b8 D4) are excluded: they are being folded into b8.

## Goal
Finish the XSS/escaping and robustness work that B8 deliberately deferred, using the same helpers B8 introduces (`window.escHTML`, `window.neoOpenPrintWindow`, `window.neoSafeOpenUrl` in `assets/js/neogleamz-engine.js`). This task depends on B8 being merged.

## Items
Exactly the B8 out-of-scope list, with line numbers re-verified at HEAD (B8 numbers have shifted):
1. **`socialz-module.js` card and table renderers.** Grid cards `grid.innerHTML = window.safeHTML(filtered.map(...))` at `assets/js/socialz-module.js:411` and table `grid.innerHTML = window.safeHTML(tableHtml)` at 542; many raw `socialz_audience` fields, including attribute positions: avatar `data-src`, `data-ig`, `data-tt`, `data-yt`, `data-fb`, `data-provider` at lines 436 and 523. Escape every raw value with `escHTML` inside double-quoted attributes.
2. **Full SOP viewer and rich-text rendering (B8 D3).** `parseProductionTelemetryLine` (`assets/js/production-module.js:2672`) free-text remainder and `globalRichTextHTML` (`production-module.js:2503, 2567, 2632`, injected raw into a template at 2632). B8 D3 default only escaped attribute-position values and token payloads; this item decides the policy for author markup (strict plain text vs. allowlisted rich text via a dedicated DOMPurify config) and applies it to the editor preview, viewer, and print paths.
3. **Repo-wide manual taint review** of `labelz`, `ceo`, `bom`, `task-engine` modules (and any module not named in B8): follow B8 section 7 checklist (list every `innerHTML` / `insertAdjacentHTML` / `outerHTML` / `safeHTML` sink, trace each variable to its builders, grep for attribute-position `${`, concatenation, selector templates, `window.open`, `document.write`). Record SAFE / ESC / DOM / UNSAFE per sink in the PR notes; fix UNSAFE ones.
4. **`click_openAliasModal` SKU bug.** `assets/js/system-event-delegator.js:812-813` calls `openAliasModal('')` and ignores the `data-sku` the "Map SKU" buttons carry. Pass the (decoded) `data-sku` so the modal pre-fills. Functional bug, not security; log as its own commit.
5. **`displayName` implicit global.** `assets/js/inventory-module.js:1011, 1017` (and 1238, 1262-1263) assign `displayName` without a declaration inside `printReorderReport`-area code; declare with `let`.
6. **4-state UX gaps** in the `sales-module.js` and `analytics-module.js` render catch blocks: they only call `sysLog`, with no on-screen Error state. Add a fixed-text Error state with a fallback (keep the last good table) for both.
7. **`scripts/xss-audit.js` rules (B8 D5).** Add a multi-line `window.safeHTML ? ... : x` ternary rule (the current `FORBIDDEN_TERNARY` needs `.innerHTML` and the ternary on one line, `scripts/xss-audit.js:99`), and a bare-variable rule (`innerHTML = window.safeHTML(h)` where `h` was built elsewhere with unescaped `${}`; a heuristic or advisory tier). Add unit tests with fixtures.

## Security Considerations
- Allowed sinks only: direct `window.safeHTML(escaped)`, `textContent`, or `DOMPurify.sanitize(fragment)` for print windows. The ternary `window.safeHTML ? ... : x` is forbidden. `safeHTML` sanitizes but does not escape, so attribute breakout (`" data-click="..."`) must be stopped by `escHTML` at the interpolation point. `data-click` tokens survive DOMPurify, so this is the real escalation path.
- Selectors are never built from DB strings (use an index). URLs opened only via `neoSafeOpenUrl`.
- RLS: no change. `socialz_audience` and ledger tables are readable by any authenticated account, so stored XSS runs in every operator's session.
- New scanner rules (item 7) may fail the pre-commit hook for unrelated files; land them last, after items 1-3 bring findings to 0, or ship as advisory first.

## Database Changes
None.

## Deploys & Owner Approvals
None.

## Out-of-scope findings
- (none logged yet)

## Verification
- `node scripts/xss-audit.js` exit 0, `npm test` (new fixtures: hostile `a"><img src=x onerror=1>` and `x" data-click="..."` payloads rendered in SOCIALZ grid, table and SOP viewer), `npx eslint .`.
- Manual: SOCIALZ grid and table views with a seeded hostile audience row (test data only); MAKERZ SOP viewer and print; ORDERZ "Map SKU" button pre-fills the SKU.

## Files Touched
- assets/js/socialz-module.js
- assets/js/production-module.js
- assets/js/packerz-module.js
- assets/js/labelz-module.js
- assets/js/ceo-module.js
- assets/js/bom-module.js
- assets/js/task-engine.js
- assets/js/system-event-delegator.js
- assets/js/inventory-module.js
- assets/js/sales-module.js
- assets/js/analytics-module.js
- scripts/xss-audit.js
- tests/ (new fixture suites per module)

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
