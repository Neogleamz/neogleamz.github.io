---
model: sonnet
description: "Audits an old file against current project standards, then refactors it on its own branch after the owner approves the plan. (triggers: /legacy-audit, clean up legacy, refactor old code)"
argument-hint: "<file or directory to audit>"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git checkout main), Bash(git pull origin main), Bash(git checkout -b refactor/*), Bash(git commit*), Bash(npm test*), Bash(npm run audit:nomenclature*), Bash(npx eslint*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Read, Edit, Grep, Glob, Agent
---

# Legacy Audit & Refactor Protocol

When the owner invokes `/legacy-audit [filename/directory]` (or says "clean up legacy" / "refactor old code"), act as a Principal Code Auditor.

1. **Scan.**
   - Run `node scripts/xss-audit.js --warn` and `npm run audit:nomenclature` (both scan the whole repo; keep only hits in the target path) first (CLAUDE.md § Active scan mandate). Read every raw hit and classify it SAFE / GUARDED / UNGUARDED. Then check the CLAUDE.md § DOM security blind-spot list by hand in the target: multi-line ternaries, `if (window.safeHTML) … else` fallbacks, `${}` in attributes, bare-variable assignments, unguarded `window.open`/`href`/`src`.
   - `Read` the target (in chunks if over 30,000 characters) and check it against CLAUDE.md: § Hard constraints (vanilla only, no `var`, Web Bluetooth, responsive Flexbox), § DOM security (XSS), § Coding preferences (4-state UX, UI mutex, zero-refresh), § UI design standards (Close buttons, bounding boxes) and the Surgical edits protocol.
2. **Audit report (halt and report).** Render the output format below. Highlight React/Node remnants, hardcoded pixel values, missing `try/catch`, inline HTML events, and monolithic functions.
3. **Safe isolation.** Run `git status`. If the tree is dirty, **HALT** and ask the owner to commit or stash. Then branch from fresh main: `git checkout main`, `git pull origin main`, `git checkout -b refactor/audit-<target-name>`. If the current branch is not `main` and carries unrelated commits, warn and ask before switching.
4. **Refactor plan and review gate.** Draft a plan that brings the file up to standard **without** changing business logic or existing DOM event contracts. **HALT:** *"Review the audit report and plan above. Proceed with the cleanup?"*, as a clickable question (typed "proceed" still works). Touch no code until then.
5. **Execute (Boy Scout protocol).** Apply the refactor with surgical `Edit`s on specific blocks; never rewrite the whole file from memory. Strip dead code, rename vague variables, split massive functions. Do not change behaviour.
6. **Validate, commit, hand off.**
   - Run the post-task validation swarm per CLAUDE.md § Subagent mandates (xss-validator, test-lint-runner, test-guide-generator in parallel via the Agent tool). Do not commit until all three return clean or the owner accepts the result.
   - Stage only the target files (`git add -- <target path>`; the command asks permission each time) and commit: `refactor(<target-name>): bring <target> up to current SK8Lytz vanilla standards`.
   - Output the Manual Testing Guide (CLAUDE.md format).
   - If any button, modal or UI element was moved, created or deleted, the Mermaid Architectural Blueprint in the Master Reference must be updated in a separate `chore(ledger)` commit (CLAUDE.md § Topological integrity).
   - Tell the owner the branch is ready and to run `/ship-it` to merge it.
7. **Follow-ups.** Re-list the Violation Matrix with a disposition per row, per CLAUDE.md § No orphaned findings: `✅ Fixed (<sha>)`, `📌 Tracked in <slug>`, `📥 Logged to <slug | Inbox>`, `🚫 No task: <reason>`. This includes rows left unfixed because fixing them would change business logic, and the entire report if the owner never types "proceed". Offer `/idea-intake` for the untracked rows.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

When presenting the Audit Report (step 2), render exactly this structure. Do not output a plain bullet list.

### 🔍 Legacy Audit Report — `<filename>`

#### File Metadata
```
| Field | Value |
|---|---|
| 📁 File | `path/to/file.js` |
| 📏 Total Lines | N |
| 📦 Total Bytes | N |
| 🏗️ Architecture | Monolithic / Modular / Mixed |
```

#### Violation Matrix
```
| # | Category | Line(s) | Violation | Severity | Rule (CLAUDE.md section) | Follow-up |
|---|---|---|---|---|---|---|
| 1 | 🔒 Security | L45 | Unguarded `innerHTML` | 🔴 Critical | DOM security (XSS) | ✅ Fixed after approval |
| 2 | 🏗️ Architecture | L100-250 | Monolithic function (150 lines) | 🟠 Medium | Coding preferences | 📥 Logged to Inbox |
| 3 | 🎨 UI/CSS | L30 | `position: absolute` on structural element | 🟡 Low | Hard constraints | ✅ Fixed after approval |
| 4 | ⚡ Performance | L78 | Missing `removeEventListener` on re-render | 🟠 Medium | Coding preferences | 📌 Tracked in <slug> |
```
(The follow-up column starts as "planned" and is finalised after execution, step 7.)

#### Scanner Results
```
| Check | Result |
|---|---|
| `node scripts/xss-audit.js --warn` | N hits (N UNGUARDED) |
| `npm run audit:nomenclature` | pass / N findings |
```

#### Summary Stats
```
| Severity | Count |
|---|---|
| 🔴 Critical | N |
| 🟠 Medium | N |
| 🟡 Low | N |
| **Total Violations** | **N** |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |
```

#### 🎯 Refactoring Plan Preview
A `> [!NOTE]` block with a 2-3 sentence summary of the strategy, then a `> [!IMPORTANT]` block: "Proceed with the cleanup?" Then ask it as a clickable question (`AskUserQuestion`; typed replies still work).
