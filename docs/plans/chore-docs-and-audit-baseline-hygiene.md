# Plan: Docs and Audit Baseline Hygiene

**Task:** `chore/docs-and-audit-baseline-hygiene`
**Type:** tooling
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `docs/plans/feat-statz-profit-forensicz-1.md:105` ("Documentation debt: duplicated Reference sections, two wrong Reference sections, a contradictory close-button standard"), its findings N8/N9 (lines 86-87), section 13.2 (lines 665-677), and archived `debt/nomenclature-remediation` Batch 4 (`tools/SK8Lytz_Bucket_List.md:177`, "flag a future consolidated `chore(audit): refresh nomenclature baseline`").

## Goal
Remove the duplicated blocks and remaining stale statements from `tools/SK8Lytz_App_Master_Reference.md`, and refresh the nomenclature baseline so it reflects reality instead of the original capture.

## Items
1. **Duplicated sections** in `tools/SK8Lytz_App_Master_Reference.md` (verified at HEAD): the whole of "2. UI & Front-End Architecture Standards" appears twice (lines 248 and 387, subsections A-L repeated); within section 1 and the second copy: "Dynamic Event Delegation" (217 and 347), "Sitewide Real-Time Synchronization (Zero-Cache Protocol)" (222 and 352; the "Live-sync hardening" bullet is at 232 and again at 362), "DOM Security & Injection" (234 and 364), "Local State Caching Matrix" (241 and 375); "Version Bumping" bullet at 320 and 459; "Modal Close Button Standard" 322 and 461. Keep one copy (the more complete one; the second copy also has M-Q and the QA Dashboard section), merge any text unique to the first, delete the rest. Do not remove the Mermaid blueprint (lines 33-205) or change any UI-element mapping.
2. **Wrong sections.** The PF plan named section 10.B (gateway fees) and 10.C (COGS) as incorrect (plan lines 667-668). At HEAD they already carry the corrected text (`Reference:766` and `:771`). Re-verify they match section 13.2 and the engine, then check the remaining 13.2 edits: section 10.D "Known deviation (D20/D21)" paragraph (not yet found at HEAD; `grep` for "Known deviation" returns no 10.D hit, only count 2 shared with `forensicz_v1`), the STATZ pane description (~line 614), the Z-index note for `<dialog>.showModal()` (both copies), `sk8lytz_forensicz_v1` in the caching matrix (found at lines 245 and 379 - will collapse to one), `neogleamz:processed-sales` / `neogleamz:sandbox-closed` events, section 7.C webhook `net_profit` excludes tax. Apply whatever is missing.
3. **Close-button standard.** Section 2.G (lines 322-326 / 461-465) and 2.J (292 / 431) were already corrected to "Close, never X" per owner decision Q-N, matching `CLAUDE.md`. After de-duplication, confirm exactly one copy remains and no other section (for example "Global Action Button Matrix" 260/399) still prescribes `✕ CLOSE`.
4. **Refresh `scripts/nomenclature-baseline.json`.** Still the original capture (stale `example_line` values, e.g. `inlineSopQA_` at 2902 vs live 2932; a `packerzAdminRecipeSelect` entry for `packerz-module.js:1484` whose lookup no longer exists). Run `node scripts/nomenclature-audit.js` read-only first, review the diff, then regenerate with the script's baseline-refresh option (growth needs `--force`; shrink never blocks). Never hand-edit to hide a new finding. Coordinate with `fix/packerz-sop-upload-product-id` (it also edits this file).
5. **CRLF false positive (N7).** Known recurring issue from Batch 5: `checkN7` compares bytes and `core.autocrlf` rewrites `docs/nomenclature_dictionary.md`. Normalize `\r\n` on both sides if trivial; otherwise leave logged.

## Security Considerations
- Docs-only plus an audit baseline. Risk is losing a security rule while de-duplicating: keep the FORBIDDEN_TERNARY, DOM Security, SRI and Security Patterns text intact (diff before and after, and confirm each security bullet survives in one place).
- Never refresh the baseline to absorb new XSS or nomenclature regressions.
- Master Reference Mermaid blueprint and DB schemas stay unchanged (no UI or schema change).

## Database Changes
None.

## Deploys & Owner Approvals
None. Per CLAUDE.md the Reference and Bucket List are not part of per-task micro-commits; they sync at `/wind-down`, so the owner decides how to land the Reference edit.

## Out-of-scope findings
- (none logged yet)

## Verification
- `node scripts/nomenclature-audit.js` (N7 clean, counts do not grow), `node scripts/xss-audit.js`, `npm test`.
- Heading check: each `###`/`##` heading title appears exactly once in the Reference (`Grep` for headings and compare).

## Files Touched
- tools/SK8Lytz_App_Master_Reference.md
- scripts/nomenclature-baseline.json
- docs/nomenclature_dictionary.md (only if regenerated)

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.

## Regroom update (2026-12-24)

- Second batch = Migration History Repair, folded from `chore/migration-history-repair` (plan: [chore-migration-history-repair.md](chore-migration-history-repair.md)). Its `migration repair` step still needs the owner's explicit yes.
- Add `supabase/migrations/` to the scope.
- Batch 1 must also fix the Master Reference having two sections numbered "8." (Automated Testing about line 739, Supplementary about line 925).
