# Plan: fix/label-print-input-quirks

**Logged:** 2026-12-24 by `/idea-intake` (Inbox batch mode, from `/wind-down` triage). Source: backend-hardening Batch 5 builder notes.

## Goal / Architecture
Two small correctness fixes in the label designer's template handling (`assets/js/label-designer.js`), both found while adding print-document escaping in backend-hardening Batch 5:
1. Placeholder replacement (`{{PRODUCT_NAME}}`, `{{SKU}}`, `{{BARCODE}}`) uses `String.replace` with a replacement *string*, so a product name or SKU containing `$&`, `$'` or `` $` `` is expanded instead of inserted literally. Use a replacer function (`() => value`) in both the print routine and the designer preview.
2. The print loop runs `item.qty` times without coercing it; coerce to a whole number with a sane cap (for example `Math.min(Math.max(parseInt(qty, 10) || 0, 0), 500)`), and say in the UI when a value was capped.

## Type
bug

## Global Constraints
CLAUDE.md § Hard constraints (vanilla JS, `const`/`let`), § DOM security (XSS) — keep the Batch 5 escape helpers in the print path, § Coding preferences (4-state UX, UI mutex, zero-refresh), § UI design standards.

## Files Touched
- `assets/js/label-designer.js`
- `tests/print-document-escape.test.js` (extend: dollar patterns print literally; quantity coercion)

## Approach
- Replace each `.replace(/\{\{X\}\}/g, value)` with `.replace(/\{\{X\}\}/g, () => value)` in the print routine (~line 640) and the preview (~line 390).
- Coerce the loop count in the print routine; keep the golden-master output byte-identical for normal quantities.

## Test Plan
- Extend `tests/print-document-escape.test.js`: a name containing `$&` and `$'` appears literally in the print document; quantity `"3"` prints 3 labels, `-1`/`"abc"` print 0, a huge value is capped. Golden master must still pass.
- Manual: FULFILLZ → LABELZ → ✏️ TEMPLATES → PRINT BATCH (TEMPLATE) preview looks unchanged.

## Database Changes
None.

## Deploys & Owner Approvals
None.

## UI Topology
None.

## Review Focus
1. Golden-master output unchanged for normal data.
2. Preview and print use the same replacement behaviour.
3. Quantity cap does not block real batch sizes the owner uses (confirm the cap at the plan stop).
4. Escape helpers still applied after the replacement.
5. No new raw-HTML sink.

## Out-of-scope findings
None.
