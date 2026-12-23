# Execution Plan: Scope the Pre-Commit Version Bump (v2)

**Branch:** `chore/precommit-version-bump-scope`
**Supersedes (does not replace):** `docs/plans/chore-precommit-version-bump-scope.md` (intake plan, left untouched)
**Planner date:** 2026-12-23
**Type:** hook/tooling change. No UI, no Supabase schema, no RLS, no runtime JS change.

---

## 1. Problem (verified against the files)

`.githooks/pre-commit` step 3 (lines 42-44) runs `npm run version:bump` and then `git add assets/js/system-version.js index.html` on **every** commit.
`scripts/bump-system-version.js` rewrites `window.NEOGLEAMZ_VERSION` in `assets/js/system-version.js` and every local-asset `?v=v.YYYY.MM.DD.HHMM` in `index.html` (CDN lines are skipped to preserve SRI). Because `main` auto-deploys to GitHub Pages, a ledger/docs-only commit therefore changes the bytes of `index.html` and `system-version.js` for every client, and forces a full re-download of ~40 cached modules.

It also makes every parallel branch collide on the same two files (merge-conflict generator).

Steps 1 (root whitelist, lines 11-28), 2 (XSS audit, blocking, line 33) and 2b (nomenclature audit, advisory, line 40) are **out of scope and must remain byte-for-byte unchanged**.

Verified facts that shape the design:
- The bump script only ever touches two files: `assets/js/system-version.js` and `index.html`. It does NOT touch `tools/*.html`, `qa-dashboard.html` or images.
- `tools/remote-scanner.html` and `tools/remote-capture.html` are opened directly (URLs built in `assets/js/inventory-module.js` and `assets/js/packerz-module.js`). They load only CDN scripts, no `?v=`, no `system-version.js`. So bumping for them does not change what their clients download. They are still "browser-served"; including them is a conservative choice (see Q2).
- `qa-dashboard.html` has no `?v=` or `<script src>` matches; it is a root-level served page.
- `index.html` does not reference any `tools/*.js|html|json` file; `assets/js` has no `fetch('...tools|data|docs/')`. (Implementer must re-grep more broadly - `import(`, `XMLHttpRequest`, `new URL(` - before finalizing the exclude list.)
- `jest.config.js`: `testMatch: ['<rootDir>/tests/**/*.test.js']`, env `jsdom`, `setupFiles: tests/setup.js`, `collectCoverageFrom: assets/js/**/*.js` (so a new `scripts/` file does not affect coverage numbers). ESLint ignores `**/scripts/**`.
- `scripts/nomenclature-audit.js` already uses a `module.exports` pattern, so a CommonJS helper in `scripts/` matches house style.
- The Master Reference (lines 308 and 441) says: "When altering core logic, `system-version.js` MUST be bumped manually to purge live `.com` clients." The new rule still bumps for `assets/js/**` and `index.html`, so that rule remains satisfied. CLAUDE.md does not mention the bump.

---

## 2. Chosen approach

**Extract a pure decision function; keep the hook thin.**

1. New module `scripts/precommit-version-scope.js` (CommonJS, no side effects on require, no I/O, no `child_process`). Exports:
   - `normalizePath(p)` - backslash to `/`, strip leading `./`, trim.
   - `parseNameList(stdout)` - splits NUL-delimited `git diff -z` output, drops empties, normalizes.
   - `isBrowserServedPath(p)` - true if the normalized path belongs to a runtime class (section 3).
   - `shouldBumpVersion(paths)` - `paths.some(isBrowserServedPath)`; empty or non-array input returns `false`.
   - A frozen constant holding the path classes (single place to edit when a new served root appears).
2. `.githooks/pre-commit` step 3 only is edited. Inside the existing top-level `try`, **after** step 2b:
   - `require('../scripts/precommit-version-scope')` (resolved relative to the hook file, independent of cwd). Required *inside* the try, after steps 1-2b, so those steps run exactly as today even if the helper were missing; a missing helper then fails closed via the existing catch (exit 1).
   - Read staged paths with a **separate** call: `git diff --cached --name-only --no-renames -z`. Do not touch the `stagedFiles` variable or the call used by step 1.
   - If `shouldBumpVersion(...)` is true: run `npm run version:bump` then `git add assets/js/system-version.js index.html` (identical to today).
   - Else: print one informational line (e.g. `Version bump skipped: no browser-served files staged.`) and do neither the bump nor the `git add`.
3. Do not edit `scripts/bump-system-version.js` (no change needed).

Why a separate `git diff` call and flags:
- `--no-renames`: by default git collapses a rename into only the new path. `assets/js/a.js -> docs/a.js` would then look docs-only while removing a served file. `--no-renames` lists both the deleted old path and the added new path, so the runtime path is seen.
- No `--diff-filter`: deletions of served files (e.g. dropping a module) must bump. Including A/M/D/T/U all count.
- `-z`: NUL-separated, never quoted/escaped, so non-ASCII or odd filenames are not mangled by `core.quotepath`. (Step 1's non-`-z` call is left alone per the "unchanged" requirement.)
- Paths from git are always `/` separated, even on Windows. `normalizePath` converts `\` defensively (mirrors step 1's `includes('\\')` check) so the pure function behaves identically when fed Windows-style paths in tests or tools.
- Comparison is case-sensitive on purpose: GitHub Pages is a case-sensitive Linux host, so `Assets/JS/x.js` is not the served path.

**Avoiding the self-trigger loop.** The staged list is read once, before any bump/re-stage, and the decision is made from that snapshot. The hook's own `git add system-version.js index.html` happens after the decision and is never fed back in. Consequences:
- Only `index.html` staged: `index.html` is a runtime path, so it bumps (correct - it is a served file). The bump re-stages it once. Finite, no recursion, since `git commit` runs pre-commit once.
- Only `assets/js/system-version.js` staged (manual bump per Master Reference): triggers a bump that overwrites it with a fresh stamp. Same as today's behavior; acceptable (Q5 default).
- Docs-only commit: nothing re-staged, so `system-version.js`/`index.html` never enter the commit. This is the primary fix.

---

## 3. Path classes (owner must confirm - see section 9)

Paths are repo-relative, forward-slash, case-sensitive.

**BUMP (browser-served runtime) - any one staged path in these classes triggers the bump:**
| Class | Pattern | Rationale |
|---|---|---|
| App shell | exact `index.html` | the SPA; carries the `?v=` busters |
| QA page | exact `qa-dashboard.html` | root-level served page |
| App code and assets | `assets/**` (js, images, any future css) | everything under `assets/` is served; `assets/js/**` is the core |
| Standalone tool pages | `tools/*.html` (top level of `tools/` only: `remote-capture.html`, `remote-scanner.html`) | opened directly by phones/browsers |

**SKIP (not browser-served, or not runtime):**
- `docs/**`, `**/*.md` (incl. `tools/*.md`, `CHANGELOG.md`, `README.md`, `CLAUDE.md`), `tools/*.txt`, `tools/*.json`
- `tools/*.js` (`Math_Validator.js`, `inject-sandbox.js`, `local-engine.js`: dev tooling, not referenced by `index.html`)
- `tests/**`, `scripts/**`, `.githooks/**`, `.claude/**`, `.agents/**`, `.vscode/**`
- `supabase/**` including `supabase/functions/**` (Deno edge functions deploy via the Supabase CLI to Supabase, not to GitHub Pages clients; the intake plan listed them as runtime - proposed to drop, see Q3)
- `data/**`, `scratch/**`, `diagnostics/**`
- Root config files: `package.json`, `package-lock.json`, `jest.config.js`, `eslint.config.mjs`, `.gitignore`, `.env.example`, `.prettier*`, `.hint*`, `START_NEO_ENGINE.bat`

Design choice: **allowlist** (bump only on the BUMP classes). Trade-off: a future new served root (e.g. a `css/` dir) would silently not bump until added to the constant. Mitigations: the constant lives in one file with a comment saying so, and a repo-drift test (section 5) asserts that every local `src=`/`href=` asset in `index.html` classifies as BUMP. The fail-safe alternative (denylist: skip only for known-non-runtime, bump on anything unrecognized) is offered as Q4.

Note the interplay with step 1: any *new root-level* file is rejected by the whitelist anyway, so "unknown new root file" is not a bump gap; only new directories are.

---

## 4. Failure behavior

- **Bump script fails** (`npm run version:bump` exits 1, e.g. `NEOGLEAMZ_VERSION` line missing, or file read error): `execSync` throws, the existing `catch` runs `process.exit(1)`, so the commit is aborted. `git add` never runs. `bump-system-version.js` throws before writing in the missing-line case, so no partial write. This is unchanged and intentionally fail-closed (a runtime commit must not ship without a cache purge).
- **`git diff --cached` fails or helper cannot be required**: throws into the same `catch`, aborts the commit (fail closed). The catch prints "Automatic version bump failed. Commit aborted." plus the error message; acceptable, no change to the catch block.
- **Docs-only commit with the helper broken** is also aborted. This is an acceptable cost of failing closed; the rollback in section 8 is one revert.
- **Skip path never swallows errors**: step 1/2 failures exit before step 3 exactly as today.
- Partial-staging caveat (pre-existing, not fixed here): when a bump does run, `git add index.html` stages the entire working-tree file including unstaged hunks. Not touched; note in the PR only.

### Why `--no-verify` is not an acceptable workaround
- It skips **all** of step 1 (root whitelist) and step 2 (blocking XSS audit), not just the bump. The XSS gate is the repo's primary DOM-security control (CLAUDE.md "DOM security"); public Pages deploy means a skipped gate ships straight to production.
- It would also skip the bump on commits that genuinely need it (core logic), leaving live clients on stale cached modules.
- The task's whole point is to make the correct behavior automatic so nobody is tempted to bypass. The plan and PR must state that no commit in this task, including throwaway verification commits, uses `--no-verify`.

---

## 5. Unit-test strategy (never runs the real hook against the repo)

**New file:** `tests/precommit-version-scope.test.js` - matches `testMatch` (`tests/**/*.test.js`). Use the `/** @jest-environment node */` docblock (pure logic, no DOM needed; overrides the jsdom default). `require('../scripts/precommit-version-scope')`. No `child_process`, no git, no network.

Root-whitelist check: the new files live in `scripts/` and `tests/`, never in the repo root, so step 1 is not violated. Do not create anything at the root (including scratch artifacts; use `scratch/` which is gitignored).

Cases (table-driven `it.each`):
1. Empty array, `undefined`, `null`, non-array: `false`.
2. Docs-only: `['tools/SK8Lytz_Bucket_List.md']`, `['docs/plans/x.md']`, `['CHANGELOG.md']`, `['README.md']`, `['CLAUDE.md']`: `false`.
3. Tests/scripts/hook/config only: `tests/a.test.js`, `scripts/x.js`, `.githooks/pre-commit`, `package.json`, `jest.config.js`, `supabase/functions/shopify-webhook/index.ts`, `.claude/commands/x.md`: `false`.
4. Runtime: `index.html`, `qa-dashboard.html`, `assets/js/inventory-module.js`, `assets/js/system-version.js`, `assets/images/neo_logo_white.png`, `tools/remote-scanner.html`: `true`.
5. Near-miss negatives that must NOT match: `tools/remote-scanner.html.md`, `docs/index.html` (nested html), `docs/assets/js/x.js`, `tests/assets/js/x.js`, `myindex.html`, `index.html.bak`, `assets` (no trailing path), `tools/sub/x.html` (only top-level `tools/*.html` counts), `Assets/JS/x.js` (case-sensitive).
6. Windows separators: `assets\\js\\inventory-module.js` is `true`; `docs\\plans\\x.md` is `false`; `.\\index.html` is `true` (`./` stripping).
7. Mixed set: docs + one runtime file is `true`; order-independent (runtime first or last).
8. Rename/deletion semantics: `['assets/js/a.js', 'docs/a.js']` (what `--no-renames` emits) is `true`; deletion-only `['assets/js/old-module.js']` is `true`.
9. `parseNameList`: `'a.md\0assets/js/b.js\0'` gives `['a.md','assets/js/b.js']`; empty string gives `[]`; trailing NUL, double NUL and whitespace-only segments ignored; non-ASCII name preserved; CRLF not mis-split (NUL only).
10. Repo-drift guard (reads real files like `tests/url-scheme-guard.test.js` does): parse `index.html` for local `src="assets/..."` / `href="assets/..."` (strip `?v=...`), assert each classifies as BUMP, and assert `assets/js/system-version.js` is BUMP. Catches a future served path outside the allowlist.
11. Loop-safety invariant (documentation test): assert `shouldBumpVersion(['index.html'])` is `true` and that the function is pure (calling twice with the same input yields the same result; input array is not mutated, e.g. `Object.freeze` the input).

Run only this test during development: `npx jest tests/precommit-version-scope.test.js --coverage=false`. Full `npm test` and `npx eslint .` are run by the post-task validation swarm.

The hook wiring (the ~10 changed lines) is intentionally not unit-tested; it is covered by the manual matrix in section 6. Keep the wiring free of logic so there is nothing untested to get wrong.

---

## 6. Manual verification (owner go-ahead required)

All throwaway commits alter branch history, so **ask the owner before starting**. Do them on a disposable branch cut from the finished task branch, never on `main` and never pushed:

`git checkout -b scratch/hook-verify` (from the task branch), run the matrix, then `git checkout chore/precommit-version-bump-scope` and `git branch -D scratch/hook-verify` (owner approval for the delete). The task branch's history is never altered. Never use `--no-verify`. Never run these on a tree with unrelated uncommitted work (the bump mutates `index.html`/`system-version.js`); start from a clean `git status`.

**Zero-history precheck (no commit needed, do this first):** stage one file, run the hook directly, inspect, unstage.
- `git add tools/SK8Lytz_Bucket_List.md` (trivial edit), then `node .githooks/pre-commit`. Expect: root whitelist ok, XSS audit output, nomenclature output, the skip line; `git status` shows only the ledger staged and `assets/js/system-version.js`/`index.html` unmodified. Then `git restore --staged tools/SK8Lytz_Bucket_List.md` and discard the trivial edit.
- Do NOT use this direct-run precheck for runtime cases (it mutates and stages the two files); use the throwaway branch for those.

**Matrix on the throwaway branch** (inspect each with `git show --stat HEAD` and `git diff HEAD~1 -- assets/js/system-version.js index.html`):

| # | Staged change | Expected |
|---|---|---|
| 1 | `tools/SK8Lytz_Bucket_List.md` only | hook prints XSS + nomenclature output and the skip line; commit stat lists only the ledger; no diff on `system-version.js` or `index.html` |
| 2 | `docs/plans/<x>.md` + `tests/<x>.test.js` | same as 1 |
| 3 | one-line comment in `assets/js/inventory-module.js` | bump runs; stat shows 3 files (module, `system-version.js`, `index.html`); version stamp and `?v=` strings updated, CDN lines untouched |
| 4 | trivial whitespace edit to `index.html` only | bump runs once; stat shows `index.html` + `system-version.js`; no repeated bump, no hang (loop check) |
| 5 | docs + one `assets/js` file together | bump runs (mixed) |
| 6 | `git mv assets/js/<scratch copy>.js docs/<copy>.md` (rename out of runtime) | bump runs (proves `--no-renames`) |
| 7 | `git rm` of a throwaway file under `assets/` | bump runs |
| 8 | `tools/remote-scanner.html` trivial edit | bump runs (per default Q2) |
| 9 | `git commit --allow-empty -m "test"` | no bump, commit succeeds |
| 10 | Bump failure: stage an `assets/js` change; in the working tree (unstaged) temporarily delete the `window.NEOGLEAMZ_VERSION = "..."` line from `system-version.js` | hook exits 1 with `Unable to find NEOGLEAMZ_VERSION line`; **no commit created**; then `git checkout -- assets/js/system-version.js` |
| 11 | Step 1 still enforced: stage a loose root file (e.g. `tmp.txt`) | `COMMIT REJECTED: Loose root-level file` |
| 12 | Step 2 still runs on a docs-only commit | `xss-audit` output visible in the docs-only run (case 1) |

Also confirm Windows behavior if the owner works from both PowerShell and Git Bash: run case 1 and case 3 from each shell, since the hook is executed by Git for Windows via the `#!/usr/bin/env node` shebang.

Cleanup: `git checkout chore/precommit-version-bump-scope`, then `git branch -D scratch/hook-verify` (with approval), confirm `git status` clean and `git diff main -- assets/js/system-version.js index.html` empty on the task branch.

The task's own commit is a built-in test: it stages only `scripts/`, `tests/` and `.githooks/` paths (all SKIP), and runs under the new hook already on disk, so it must produce **no** `system-version.js`/`index.html` change. Make the helper, test and hook edit **one atomic commit**. Splitting (helper first, hook second) would make the first commit run under the old hook and create a spurious bump commit; the reverse order would break the hook (missing helper). Use a semantic message such as `chore: scope pre-commit version bump to browser-served paths`.

---

## 7. Security, constraints and UX checklist (applies to this tooling task)

- **XSS / DOM:** no `innerHTML`, `insertAdjacentHTML`, `document.write` or print window is added. Nothing renders data. `node scripts/xss-audit.js` must stay at 0 violations and step 2 must still run on every commit. Neither `window.safeHTML` nor DOMPurify is touched.
- **RLS / Supabase:** none. No schema, table, column or policy change. Corporate-brain `## Database Schemas` sync not required.
- **Vanilla JS:** Node CommonJS built-ins only (`child_process` in the hook, none in the helper); `const`/`let` only, no `var`; no new dependencies; no Web Bluetooth involvement.
- **Input handling:** `execSync` is called with fixed literal command strings only; staged filenames are never interpolated into a shell command (they are parsed and string-compared in-process). This avoids command injection through crafted filenames.
- **4-state UX / UI mutex / zero-refresh:** not applicable (no UI, no DB mutation, no buttons). Console output only; the skip line is the "empty" state and the bump script's own output is the "success/error" state.
- **Hook rules:** `.git/hooks/` is not read or modified. Only the tracked `.githooks/pre-commit` changes.
- **No DB or runtime code touched**, so the Master Reference Mermaid blueprint needs no update (no button/modal/UI element changed).

---

## 8. Rollback

- Pre-merge: `git revert <commit>` or delete the branch; old behavior returns because the hook is a single tracked file.
- Post-merge: `git revert` the merge/commit on a `fix/` or `chore/` branch via `/ship-it`. The helper and test can stay or go; the hook then no longer requires them.
- Emergency (hook itself blocks all commits, e.g. helper syntax error): fix forward by restoring the previous `.githooks/pre-commit` content from `git show main:.githooks/pre-commit` (read via git, not by touching `.git/hooks/`). `--no-verify` is not the emergency path (section 4).
- Cleanup of the verification branch: `git branch -D scratch/hook-verify` (owner approved).

---

## 9. Owner questions (path classes must be confirmed) with proposed defaults

1. **Core class set.** Bump on `index.html`, `qa-dashboard.html`, `assets/**`, `tools/*.html`; skip everything else. *Default: yes, as in section 3.*
2. **`tools/*.html` and `qa-dashboard.html` bump.** The bump script only edits `index.html` and `system-version.js`; those pages do not load either, so a bump does not change what their clients download. Include them anyway? *Default: include (conservative: any served-file change counts as "deploy touching clients"). Alternative: exclude, so only `index.html` + `assets/**` bump.*
3. **`supabase/functions/**`.** The intake plan listed it as runtime. Edge functions deploy to Supabase, not to Pages clients. *Default: skip.*
4. **Allowlist vs fail-safe denylist.** Allowlist (bump only on known classes, may miss a future new served directory) vs denylist (skip only for known non-runtime, bump on anything unrecognized, closer to today's behavior). *Default: allowlist plus the drift-guard test.*
5. **Commit staging only `assets/js/system-version.js` (manual bump).** Re-bump (overwrite with a new stamp) or exempt it? *Default: treat as runtime and bump (same as today).*
6. **`assets/**` vs `assets/js/**` only.** Do images under `assets/images/` warrant a bump? (They are not `?v=` cache-busted.) *Default: `assets/**` (anything served).*
7. **Verification commits.** Owner approval to create and delete a throwaway `scratch/hook-verify` branch with ~12 local commits, never pushed. *Default: needed; will not proceed without it. The no-history precheck in section 6 can be done regardless.*
8. **Stale installer.** `scripts/install-git-hooks.js` still writes an obsolete 4-line hook (bumps and `git add system-version.js` at the repo root, no whitelist or XSS gate) to `.githooks/pre-commit`. Running it would silently clobber the new logic and the XSS gate. Out of scope here (Boy Scout rule is disabled for `chore/` fixes of this kind unless the owner says otherwise). *Default: do not touch; log as Technical Debt in the ledger during /wind-down.*

---

## 10. Cross-contributor and session risk

- The hook is tracked and activated per clone via `core.hooksPath .githooks`. It takes effect for another session/worktree only after it merges `main` (`git merge main`). Until then parallel sessions keep the old always-bump behavior; mixed behavior is harmless.
- The change is behavior-reducing (fewer file rewrites), so it should *lower* conflicts on `index.html`/`system-version.js` between parallel branches. A branch that already carries bump commits may still conflict once on first merge; resolve by keeping the newest stamp.
- Anyone running `node scripts/install-git-hooks.js` after this lands overwrites the hook (item 8). Warn in the PR description.
- Expectation change to communicate: a docs/ledger commit no longer produces a new version stamp, so the live "version" shown in the app will not advance on docs-only pushes. Deploy is still triggered by any push to `main`, but client-visible bytes only change for runtime commits. A runtime commit followed later by a docs-only push to `main` keeps the prior stamp, which is correct.
- Clones without `core.hooksPath` set run no hook (pre-existing; unaffected).
- The helper uses only basic Node (CommonJS, `String.prototype.split`); no minimum-Node concern beyond what the hook already requires.

---

## 11. Documentation updates (mention only; do not edit now)

- `tools/SK8Lytz_App_Master_Reference.md` (deferred to `/wind-down`, excluded from the task micro-commit per the ledger exemption): at lines ~308 and ~441, amend the "Version Bumping" bullet to state the pre-commit hook now bumps automatically only when a browser-served path is staged (`index.html`, `qa-dashboard.html`, `assets/**`, `tools/*.html`), and not for docs/ledger/tests/scripts-only commits; note the helper location `scripts/precommit-version-scope.js`. Also note `scripts/install-git-hooks.js` is stale. No schema, Mermaid or UI-label change.
- `CLAUDE.md`: no required change (it does not describe the bump). Optional one-line mention under "Core safety protocols" only if the owner wants it; do not add without confirmation.
- Ledger: close the task and add the stale-installer debt item during `/wind-down` (pull `main` first per the ledger hydration gate).

---

## 12. Execution steps for the implementer

1. Branch `chore/precommit-version-bump-scope` (already the task branch). Confirm owner answers to section 9 Q1-Q6 first.
2. Re-grep for other served references (`tools/`, `data/`, `docs/` from `index.html`/`assets/js`) to finalize the class lists.
3. Create `scripts/precommit-version-scope.js` (pure, exported constants and functions).
4. Create `tests/precommit-version-scope.test.js`; run `npx jest tests/precommit-version-scope.test.js --coverage=false` until green.
5. Edit `.githooks/pre-commit` step 3 only (Read first, surgical Edit; `git diff` must show zero changes in lines 1-40).
6. Run `node scripts/xss-audit.js` (expect 0 violations) and the no-history precheck from section 6.
7. Single commit: `chore: scope pre-commit version bump to browser-served paths` (helper + test + hook). Confirm it produced no `system-version.js`/`index.html` change.
8. With owner approval, run the throwaway-branch matrix, then delete it.
9. Post-task validation swarm (xss-validator, test-lint-runner, test-guide-generator), then `/ship-it`.

---

## Files Touched

| File | Change |
|---|---|
| `.githooks/pre-commit` | edit step 3 only: scoped bump using the helper (steps 1, 2, 2b unchanged) |
| `scripts/precommit-version-scope.js` | NEW: pure path-class and decision logic |
| `tests/precommit-version-scope.test.js` | NEW: jest unit tests (matched by `tests/**/*.test.js`) |
| `docs/plans/chore-precommit-version-bump-scope-2.md` | this plan |

Read-only references (not modified): `scripts/bump-system-version.js`, `package.json`, `jest.config.js`, `index.html`, `scripts/install-git-hooks.js` (stale; flagged, not fixed).
Deferred to `/wind-down` (not in the task commit): `tools/SK8Lytz_App_Master_Reference.md`, `tools/SK8Lytz_Bucket_List.md`.
