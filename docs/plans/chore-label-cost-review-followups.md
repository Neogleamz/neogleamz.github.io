# Plan: Label-Cost Box Review Follow-ups

**Branch:** `chore/label-cost-review-followups`
**Logged by:** `/idea-intake` — 2026-12-23
**Context:** minor findings from the diff review of `feat/label-cost-source` Batch 3 (the hand-entry label box, shipped v1.6.4). None blocked the ship.

## Goal

Make the audit trail and the on-screen messages match what actually happened, and close two narrow edge cases in the protection rules.

## Items

1. **Audit trail for partial saves.** When a save clears sibling rows and then fails partway, the old costs and sources of the cleared rows are not logged, so they can only be rebuilt from a Billing CSV or Shopify. Fix: log the before-values (row id, old cost, old source) on both `saved` and `partial` outcomes in the commit path (`assets/js/neogleamz-engine.js` ~2316) and the save flow (`assets/js/profit-forensicz-module.js` ~1840).
2. **Wrong "refreshed" wording.** The stale and partial messages say "The numbers were refreshed", but the result of `refreshSalesLedger` is ignored (`profit-forensicz-module.js` ~1830). If the refresh is refused or fails, the wording is false. Fix: branch the message on the refresh result.
3. **Protection gap on zero-cost rows.** `isProtected` (`neogleamz-engine.js` ~2186) checks only rows with cost ≠ 0. A target row with cost 0 and source `billing_csv` or `etsy_statement` could be re-stamped `manual`. Unlikely, because the importers reject zero amounts, but the rule should cover it. Fix: also protect rows whose source is `billing_csv` or `etsy_statement`, whatever the cost.
4. **Leftover marker.** A zero-cost sibling marked `not_required` is not cleared when a cost is saved. Harmless (the journal ignores the marker when a cost exists). Fix: clear it in the sibling pass, so a saved cost leaves no stale marker.
5. **Old command names in design docs.** `docs/architecture/command-center-expansion-vision.md` (lines 35, 283), `docs/architecture/nomenclature-audit-engine.md` (53, 107), `docs/architecture/statz-profit-forensicz.md` (line 3) and the comment in `scripts/xss-audit.js` (line 5) still say `/idea_intake` or `/health_check`. None is read by an agent, but they mislead. Fix: update to the current names; leave historical plans and the ledger alone.

## Security Considerations

- Item 3 tightens a data-protection rule; add a test that a billing_csv or etsy_statement row is never overwritten, whatever its cost.
- Item 1 logs database values: log only row ids and numbers, never free text.

## Vanilla JS / UI Constraints

- Item 2 changes fixed message text only; text stays in `textContent`.
- No new buttons, delegator tokens or DOM ids.

## Verification

- Unit tests (`tests/order-postage-entry.test.js`): item 1 log content on partial and saved; item 2 wording on refresh failure; item 3 zero-cost protected rows; item 4 marker cleared.
- Docs: grep for `/idea_intake` and `/health_check` outside plans/ledger/archive returns no live instruction.
- `npm test`, `npx eslint .`, `node scripts/xss-audit.js --warn` clean.

## Files Touched

- assets/js/neogleamz-engine.js
- assets/js/profit-forensicz-module.js
- tests/order-postage-entry.test.js
- docs/architecture/command-center-expansion-vision.md
- docs/architecture/nomenclature-audit-engine.md
- docs/architecture/statz-profit-forensicz.md
- scripts/xss-audit.js
