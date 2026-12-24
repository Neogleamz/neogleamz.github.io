---
model: sonnet
description: "Dispatches a swarm of named subagents for an ad-hoc or task-bound job, enforcing the Swarm Lock (mark the task in-progress and commit that first). (triggers: /teamwork-preview, dispatch a swarm, run a team of agents)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/*), Bash(git add tools/SK8Lytz_Bucket_List.md*), Bash(git commit*), Bash(node scripts/followup-audit.js*), Read, Edit, Grep, Glob
---

# Teamwork Preview Workflow

You are the Lead Orchestrator. Follow this sequence exactly so no "phantom swarm" (running agents the ledger does not know about) can exist. The ledger is [tools/SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md).

### 1. The Swarm Lock (CRITICAL GATE)
Per CLAUDE.md § Core safety protocols (Swarm lock) and § Ledger hydration gate:
- **Hydrate:** `git fetch origin main` then `git merge origin/main` (stop on conflict and list the conflicting files in plain English), then re-read the ledger.
- **Flip the existing target task** from `[ ]` to `[/]` (In Progress). Inject a new `[/]` task line only for a truly ad-hoc swarm that has no task yet, under the right priority section.
- **Commit it** as its own `chore(ledger): [/teamwork-preview] lock <slug>` commit (stage only the ledger file).
- **HALT CHECK:** until the `[/]` edit is verified in the file and committed, you are STRICTLY FORBIDDEN from calling the Agent tool.

### 2. Dispatch
Launch the swarms in the background with the **Agent tool** (`subagent_type: <name>`). Use the pinned named agents in `.claude/agents/`; each carries its own model tier, so do not pass a `model` override unless escalating:
- `explore-mapper` (haiku) — read-only touch-point mapping
- `test-lint-runner` (haiku) — runs `npm test` and `npx eslint .`
- `security-scout` (sonnet) — lists XSS violations via `scripts/xss-audit.js`
- `implementation-planner` (sonnet) — writes plans to `docs/plans/`
- `xss-validator` (sonnet) — before/after XSS diff
- `test-guide-generator` (sonnet) — manual testing guides
- `diff-reviewer` (sonnet) — reviews the branch diff before merge
- `implementer` (sonnet; `model: opus` only for a money, security, auth, RLS or webhook file) — executes an approved plan
- For deep adversarial scans use `/red_team` (opus) rather than a generic agent.

### 3. Confirmation
Confirm to the owner in plain words which swarms started and that the task is locked `[/]` in the ledger.

### 4. Completion (when the swarms report)
- Merge the results and verify them (run the checks; per CLAUDE.md § Verification mandate show the receipts).
- **If the swarm succeeded:** run the close gate from CLAUDE.md § No orphaned findings rule 4 (read the task note and its plan's Out-of-scope / Roadmap / Follow-ups; give every leftover a `{FU: ...}` token or tag; `node scripts/followup-audit.js --closing <slug>` must pass), then set the task to `[x]` (never `[🚀]`; only `/release` does that) **only** if the swarm's output needs no merge (analysis, docs) or its code is already on `main`. If the swarm produced code on a feature branch, leave the task `[/]` and say "`/ship-it` marks it `[x]` after the merge" (otherwise `/release` could harvest a task whose code has not shipped). Hydrate, then commit as a separate `chore(ledger)` commit.
- **If a swarm failed or was abandoned:** set the task back to `[ ]`, append `{FU: swarm failed at <step> because <why> → open}`, and commit it as `chore(ledger)`. Never leave a task stuck on `[/]`.
- Every finding the swarms reported but nobody fixed gets a tag per CLAUDE.md § No orphaned findings.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Never wrap file paths in backticks.

### 🤖 Teamwork Swarms Dispatched

| Gate | Result | Detail |
|---|---|---|
| 🔄 Ledger hydrated | ✅ | Merged `origin/main`, re-read the ledger |
| 📋 Swarm Lock | ✅ | `<slug>` flipped to `[/]` and committed (`<sha>`) |
| 🚀 Dispatch | ✅ | Agent tool launched N swarm(s): `<names>` |
| 🧷 Follow-ups | ✅ | N found · N fixed · N logged · N no-task |

> [!NOTE]
> **Ledger synchronized.** The task is marked in progress, so the swarm cannot be forgotten or duplicated.

> [!TIP]
> **Background execution.** I will be notified when the swarms finish and then close the task (`[x]` or back to `[ ]`). You can keep working, or run `/wind-down` to pause.
