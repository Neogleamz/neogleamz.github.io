# Plan: PACKERZ SOP Upload Product ID (and dormant inline SOP QA feature)

**Task:** `fix/packerz-sop-upload-product-id`
**Type:** bug, ui
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** Archived `debt/nomenclature-remediation` Batch 6 (`tools/SK8Lytz_Bucket_List.md:179`, "DISCOVERED FUNCTIONAL BUG (not fixed — needs its own fix/* task)"); Batch 4 allowlisting note at `tools/SK8Lytz_Bucket_List.md:177`.

## Goal
Make PACKERZ SOP media uploads land in the correct recipe folder instead of `sops/packerz/unknown/`, and resolve the half-shipped inline SOP QA feature (finish or remove) so the nomenclature baseline can shrink.

## Items
1. **Missing `data-prodid` on the upload button.** `window.buildUnifiedSopLayoutHTML` (`assets/js/system-tools-module.js:2652`) builds `uploadBtn` at line 2730 with `data-soptype` and `data-target-textarea` but no `data-prodid`, although the function already has `prodId` (line 2655) and uses it on the add-step button (line 2745). Add `data-prodid="${prodId}"` to the upload button. (The per-row upload button at `production-module.js:103` already sets it.)
2. **Broken fallback in `triggerSopDirectUpload`.** `assets/js/production-module.js:355-367`: with no `data-prodid` it reads `#sopMasterProductSelect` for `batches`, and `document.getElementById('packerzAdminRecipeSelect')` for `packerz` (line 363). That element has no producer (the dead Packerz Admin Dashboard was deleted in Batch 6), so the id falls through to `'unknown'` at line 367. Remove the ghost lookup. Also note the editor is first rendered with `prodId: 'unknown'` before an item is chosen (`production-module.js:241`); decide whether the upload button must be disabled (with a visible "Select an item first" hint) until a real id exists, rather than uploading to `unknown`.
3. **Dormant `inlineSopQA_*` / `inlineSopQAPreview_*` feature.** Readers still exist: `assets/js/production-module.js:2932-2935` (`inlineRenderTelemetryPreview`) and `assets/js/packerz-module.js:1816-1817`; the only producer markup is in `scripts/archive/patch_production_module.py` and `scripts/archive/compact_batchez_buttons.py`. Owner decision needed: (a) finish it (re-add the producer inside `buildUnifiedSopLayoutHTML`) or (b) remove both readers and the registry allowlist entries. Default recommendation: remove (the live editor uses `productionAdminQA`/`productionAdminQAPreview`).
4. **Baseline and registry cleanup.** `scripts/nomenclature-baseline.json`: remove the two `N1_GHOST_ID_PREFIX` entries (`PREFIX:inlineSopQA_` at line ~463, `PREFIX:inlineSopQAPreview_` at ~471) if option (b), and both `packerzAdminRecipeSelect` entries (`production-module.js` ~407, and the stale `packerz-module.js` ~343 whose lookup no longer exists). If the feature is removed, also drop the `inlineSopQA_*` / `inlineSopQAPreview_*` entries in `tools/nomenclature-registry.json` and regenerate `docs/nomenclature_dictionary.md` (scanner check N7).
5. **Test.** Add a Jest case that renders the edit layout with `sopType: 'packerz'` and a real `prodId`, and asserts the upload button carries that `data-prodid`; and a case that `triggerSopDirectUpload` never builds a path containing `unknown` when a product is selected.

## Security Considerations
- `prodId` is interpolated into an HTML attribute of a template string: it comes from a recipe/product id, so wrap it with the escape helper if `chore/security-debt-b8` has landed (`window.escHTML`), otherwise confirm it is a UUID before use. Output goes through the existing direct `window.safeHTML(x)` sink only.
- The upload path becomes `sops/packerz/<id>/...`; validate the id against a UUID/slug pattern before building the storage path (no path separators). Storage bucket policies are unchanged.
- No inline handlers; keep the `data-mousedown="mousedown_sopDirectUpload"` token.

## Database Changes
None. (Existing files already stored under `sops/packerz/unknown/` stay where they are; moving them is a separate owner decision.)

## Deploys & Owner Approvals
None for code. Owner decision needed on item 3 (finish vs remove) and on whether to relocate existing `unknown` files.

## Out-of-scope findings
- (none logged yet)

## Verification
- `npm test`, `npx eslint .`, `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js` (baseline shrinks, never grows).
- Manual: MAKERZ -> PACKERZ SOP EDITOR, pick a recipe, click Upload, choose a file; confirm the Supabase storage object path is `sops/packerz/<recipe id>/`. Repeat for BATCHEZ/LAYERZ editors (regression).

## Files Touched
- assets/js/production-module.js
- assets/js/packerz-module.js
- assets/js/system-tools-module.js
- scripts/nomenclature-baseline.json
- tools/nomenclature-registry.json
- docs/nomenclature_dictionary.md

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.

## Regroom update (2026-12-24)

- Add `assets/js/system-tools-module.js` to scope. The Packerz upload button is built about line 2730 with no `data-prodid`.
- Refresh `scripts/nomenclature-baseline.json` for the removed `packerzAdminRecipeSelect` dropdown (two entries, about lines 343-346 and 407-410).
