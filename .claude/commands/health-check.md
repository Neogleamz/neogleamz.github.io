---
model: sonnet
description: "Scans the codebase, database and workflow files for vulnerabilities and technical debt, then logs every finding to the Bucket List. (triggers: /health-check, run health check, clean the house)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/main*), Bash(git ls-files*), Bash(git show origin/main:*), Bash(git add tools/SK8Lytz_Bucket_List.md), Bash(git commit*), Bash(npm outdated*), Bash(npm audit*), Bash(npm test*), Bash(npm run audit:nomenclature*), Bash(npx eslint*), Bash(npx jest tests/claude-config.test.js*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Read, Edit, Grep, Glob, mcp__supabase__get_advisors, mcp__supabase__list_edge_functions, mcp__supabase__get_edge_function
---

# Health Check Workflow

When the owner invokes `/health-check` (or says "run health check" / "clean the house"), run this sweep. It reads and reports first; the only file it edits is the Bucket List (step 4).

1. **Dependency audit.** `npm outdated` and `npm audit`. Rank production `dependencies` above `devDependencies`. Flag major bumps that could break the vanilla/browser setup. Any new package is subject to `/dependency_diet`.
2. **Security and quality hunt.**
   - **XSS (mandatory first):** `node scripts/xss-audit.js --warn` per CLAUDE.md § DOM security (XSS) and § Active scan mandate. Read every raw hit and classify it SAFE / GUARDED / UNGUARDED (hits under `tools/` are advisory-only). Only UNGUARDED dynamic hits are 🔴 Critical. Then check the listed blind spots by hand. Never use grep with negative-lookahead patterns.
   - **Regression re-check:** for each archived `[🚀]` security fix in the ledger, grep its cited `file:line` pattern against live code. A regression is a High finding.
   - **Nomenclature audit:** `npm run audit:nomenclature` (ghost DOM ids and orphan tokens; this also covers dead-code detection).
   - **Tests and lint:** `npm test` (record real pass/fail counts) and `npx eslint .` (aggregate by rule; list warnings in recently changed files).
   - **Marked debt and legacy:** Grep for `TODO:`, `FIXME:`, `HACK:`, and `var ` declarations.
   - **Hardcoded secrets:** Grep `.js` for `sk_live_`, `Bearer `, `password =`, hardcoded MAC addresses.
   - **Root hygiene:** list root paths with `git status --porcelain` plus `git ls-files` (keep only paths with no slash, so untracked dotfiles are included) and diff them against `ROOT_WHITELIST` in [scripts/precommit-guards.js](scripts/precommit-guards.js); anything extra is a finding.
   - **Database:** `mcp__supabase__get_advisors` for `security` and `performance`.
   - **Function drift:** `mcp__supabase__list_edge_functions` then run `mcp__supabase__get_edge_function` for every function and diff its deployed source with `git show origin/main:supabase/functions/<name>/index.ts` (`main` has no version number to compare). Any difference is a finding.
   - **Workflow files:** `npx jest tests/claude-config.test.js` (broken headers, model mismatches, dead `/command` or agent references, banned legacy strings). If the test file is ever missing, report the row as ❌ and log it as a finding; never report it as pass.
3. **Triage and order.** Classify every finding by severity. Order debt with the `engineering:tech-debt` score: Priority = (Impact + Risk) × (6 − Effort); ignore its framework or bundler advice (CLAUDE.md § Plugins & precedence).
4. **Log to the ledger** per CLAUDE.md § No orphaned findings and § Ledger hydration gate:
   - Hydrate first: `git fetch origin main` + `git merge origin/main` (stop on conflict), then re-read [tools/SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md).
   - Skip duplicates: search open tasks; if one covers the finding (same `[Files:]`), append `{FU: <finding in words> (from health-check) → open}` to that task instead of adding a new one.
   - New debt goes **under the existing `## 🧹 Technical Debt` heading** (above the archive), in the Target/Epic format: copy the exact lines the ledger uses (`### Target: \`main\`` and `**Epic: <name> (branch \`debt/<slug>\`)**`), then one task per line: `- [ ] \`debt/<slug>\` : **Name** - Description. [Type: security|backend|tooling|ui|numbers|bug] [Files: a, b]`. Group related items into one Epic.
   - Confirmed-exploitable security findings go in their own task under `### 🔴 P0 Critical (Blockers & Hotfixes)` with neutral wording (no payloads or exploit steps in the public ledger; details stay in `scratch/`).
   - Commit only that file: `git add tools/SK8Lytz_Bucket_List.md` then `chore(ledger): log health-check findings`.
5. **Report** with the mandatory output format below. Every finding ends with one tag: `✅ Fixed (<sha>)` · `📌 Tracked in <slug>` · `📥 Logged to <slug | Inbox>` · `🚫 No task: <reason>`. Total findings must equal tagged findings.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Render exactly this structure. Do not summarize findings as prose.

### 🏥 Health Check Report

#### 1. Dependency Audit
```
| Package | Current | Latest | Severity | Action |
|---|---|---|---|---|
| `package-name` | 2.1.0 | 3.0.0 | ⚠️ Major | Review breaking changes |
| `package-name` | 1.5.0 | 1.5.2 | ✅ Patch | Safe to update |
```
Each `npm audit` vulnerability gets a `> [!WARNING]` block with severity and affected package.

#### 2. Code Quality, Security and Infrastructure Findings
```
| Type | File | Line | Snippet / detail | Class | Severity | Follow-up |
|---|---|---|---|---|---|---|
| 🔒 Unguarded innerHTML | `module.js` | L123 | `.innerHTML = dynamicVar` | UNGUARDED | 🔴 Critical | 📥 Logged to <slug> |
| 🔑 Hardcoded Secret | `api.js` | L12 | `const key = 'sk_live_...'` | — | 🔴 Critical | 📥 Logged to <slug> |
| 🛡️ DB advisor | `table_name` | — | RLS policy always true | — | 🟠 Medium | 📌 Tracked in <slug> |
| ⚙️ Function drift | `shopify-webhook` | — | Deployed version differs from main | — | 🟠 Medium | 📥 Logged to Inbox |
| ⚠️ ESLint | `Global` | — | N `no-undef` warnings | — | 🟠 Medium | 📌 Tracked in <slug> |
| 🗑️ Root file | `scratch-x.js` | — | Not on the pre-commit whitelist | — | 🟠 Medium | 📥 Logged to Inbox |
| 📝 TODO / 🕰️ `var` | `utils.js` | L45 | `// TODO: refactor this` | — | 🟡 Low | 🚫 No task: duplicate of <slug> |
```

#### 3. Triage Summary
```
| Metric | Result |
|---|---|
| 🔴 Critical | N |
| 🟠 Moderate | N |
| 🟡 Low-priority debt | N |
| 🧪 Tests | N passed / N failed (`npm test`) |
| 🧭 Nomenclature audit | pass / N findings |
| ⚙️ Workflow config test | pass / fail (N/N) |
| 🔁 Archived security fixes re-checked | N checked · N regressed |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task (must equal total findings) |
```

#### 4. Recommendations
`> [!TIP]` blocks for each next action (e.g. "Run `/legacy-audit` on module X", "Run `/bucketlist` to start the top debt task"), each with a follow-up tag if it is not an immediate action.
