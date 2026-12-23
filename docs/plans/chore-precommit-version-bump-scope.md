# Plan: Scope the Pre-Commit Version Bump

**Branch:** `chore/precommit-version-bump-scope`
**Logged by:** `/idea_intake` — 2026-12-23

## Goal

Stop `.githooks/pre-commit` from bumping `assets/js/system-version.js` and re-staging `index.html` on commits that change only documentation or the task ledger. Today every commit rewrites the live version stamp and the `?v=` cache-busters, and pushing `main` deploys, so a ledger-only sync changes what every client downloads.

## Current Behavior

`.githooks/pre-commit` step 3 runs `npm run version:bump` unconditionally, then `git add assets/js/system-version.js index.html`. Observed on `097fea9`, `fe478b5`, `f5c6040` and `ffa181e`.

## Proposed Approach

1. Read `git diff --cached --name-only` (already used in step 1).
2. Run the bump only if a staged path is runtime code: `index.html`, `assets/js/**`, `supabase/functions/**`, or `tools/*.html` that ships to the browser.
3. Skip the bump, and skip re-staging, for commits that touch only `docs/**`, `tools/*.md`, `CHANGELOG.md`, `tests/**` or `*.md`.
4. Keep the XSS and nomenclature gates unchanged. They run on every commit.

## Security Considerations

- This changes a hook that gates the whole repo. Do not weaken the XSS gate or the root-file whitelist (steps 1 and 2).
- Do not touch `.git/hooks/`. Only `.githooks/pre-commit` changes.
- Bypassing the hook with `--no-verify` is not an option for any commit.

## Owner Decision Needed

Confirm the path classes above before implementation. Some teams want every deploy-triggering commit to bump the version; this plan assumes only browser-served paths should.

## Verification

- Commit a change to `tools/SK8Lytz_Bucket_List.md` only: `assets/js/system-version.js` and `index.html` are unchanged in that commit.
- Commit a change to `assets/js/inventory-module.js`: the version bumps and both files are staged.
- `node scripts/xss-audit.js` and `node scripts/nomenclature-audit.js --warn --changed-only` still run on both.

## Files Touched

- .githooks/pre-commit
