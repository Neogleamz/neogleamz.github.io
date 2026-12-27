---
model: sonnet
description: "End-of-session sync. Updates the Master Reference, docs, skills, workflows, CLAUDE.md and memory with what the session learned, grooms the ledger, triages follow-ups, scans for loose ends, saves work safely per branch and shuts down only this session's servers. (triggers: /wind-down, wind down, end session, wrap up, see you tomorrow)"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git show*), Bash(git branch --show-current*), Bash(git branch --no-merged*), Bash(git branch -vv*), Bash(git cherry*), Bash(git stash list*), Bash(git rev-parse*), Bash(git fetch origin*), Bash(git pull origin main*), Bash(git merge origin/main*), Bash(git add tools/*), Bash(git add docs/*), Bash(git add CHANGELOG.md*), Bash(git add .claude/*), Bash(git add CLAUDE.md), Bash(git add scripts/*), Bash(git add tests/*), Bash(git add assets/*), Bash(git add index.html), Bash(git commit*), Bash(git push origin main), Bash(git push -u origin HEAD), Bash(git checkout -b chore/wip-*), Bash(git checkout main), Bash(node scripts/followup-audit.js*), Bash(npx jest tests/claude-config.test.js*), PowerShell(Get-NetTCPConnection*), PowerShell(Get-Process*)
---

# The Midnight Oil Protocol (Wind Down Workflow)

Run when the owner invokes `/wind-down` or clearly ends the session. This is the last step of the owner's pipeline (CLAUDE.md § The owner's pipeline): it writes everything the session learned back into the docs, rules and ledger so the next session starts clean. Run the steps in order (steps 4 and 5 run in parallel; step 6 waits for both).

0. **Hydrate the ledger** per CLAUDE.md § Ledger hydration gate: on `main` → `git pull origin main`; on a branch → `git fetch origin main` + `git merge origin/main`. On conflict, HALT and list the conflicting files in plain English. Re-read [SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md) before editing it.

1. **Knowledge sync (Master Reference + docs)**:
   - Review the session (chat, commits, plans touched: `git log --since=<session start> --name-only -- docs/plans docs/architecture`).
   - Update [SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md) with new patterns, hardware discoveries, schema/RLS changes (CLAUDE.md § Database changes & deploys, Corporate brain sync bullet) and any UI moves (Mermaid blueprint, § Topological integrity).
   - New operating procedure (e.g. a new deploy step) → a runbook in `docs/` (the `engineering:documentation` runbook layout), linked from the Master Reference. Never a new root file and never a second source of truth for schemas.

2. **Rules & workflow learnings** — update skills, workflows, CLAUDE.md and memory with what this session taught:
   - Mistakes repeated, owner corrections and new owner rules → the command in `.claude/commands/` that owns that step (skills stay thin pointers), CLAUDE.md for project-wide rules, the auto-memory folder for owner preferences. Point to existing CLAUDE.md sections instead of restating them.
   - When editing a command/skill, use `superpowers:writing-skills` as guidance only (quoted "Use when …" descriptions with triggers, valid YAML) — not its pressure-test gate. Use `skill-creator` only for a genuinely new skill, with its workspace in `scratch/`; the new skill needs a matching command with the same `model:`.
   - After any `.claude/` or CLAUDE.md edit, run `npx jest tests/claude-config.test.js` and remind the owner to restart Claude Code.

3. **Bucket List grooming (zero-trust ledger sync)**:
   - **Close gate first** (CLAUDE.md § No orphaned findings rule 4): for each task finished this session, read its note and its plan's Out-of-scope / Roadmap / Follow-ups sections, tag every leftover, resolve its `{FU: …}` tokens, then `node scripts/followup-audit.js --closing <slug>` must pass. Only then mark it `[x]`. A task that fails stays open and the reason goes in the Traps section.
   - **Stray Task Sweep:** read every line above the `🗄️ Completed & Archived Epics` heading with the `Read` tool (NOT grep/bash — emoji regex is unreliable) and apply BOTH checks:
     - **Individual orphan check:** any `[x]` or `[🚀]` task not inside an active Epic block moves to the Archived section.
     - **Section completion check:** a named sub-section whose tasks are ALL `[🚀]` moves into the Archived section as a named Epic and is replaced with the clean-sweep message. Never leave a fully completed sub-section in the active area.
     - **Archive close gate (rule 4):** before moving anything, run `node scripts/followup-audit.js --closing <slug> [<slug>…]` for every task about to be archived, including each task in a fully-`[🚀]` sub-section. A task that reports HOLD or open tokens stays in the active area; tokenise or tag its leftovers (they become step 6 follow-ups) and list it in Traps.
     - The sweep is not clean until BOTH checks and the archive close gate pass. The ledger is immutable history: move text, never delete it.

4. **Loose ends & traps scan** — every item becomes a follow-up for step 6:
   - Unmerged local branches: `git branch --no-merged main`, then `git cherry main <branch>` for each (never call one "safe to delete" without this; check it for ledger/plan commits not on `main` per rule 6).
   - `git stash list`; unpushed commits on any branch (`git log --branches --not --remotes --oneline`).
   - `supabase/functions/**` changed on `main` since the last deploy: compare `git log -- supabase/functions` with the deployed versions (read-only Supabase MCP `list_edge_functions`). Not deployed → trap, `/ship-it` step owns the deploy.
   - Unreleased work: the `[Unreleased]` block in [CHANGELOG.md](CHANGELOG.md), `[x]` tasks and "— unreleased" notes in the ledger → suggest `/release` or `/release-silent`.
   - Open Inbox count; dirty code on `main` (it moves to a WIP branch in step 7).
   - Traps: orphaned one-shot scripts in `tools/` or the root, `test-*.js` in the root, plugin leftovers (`.playwright-mcp/`, `.superpowers/`, `*-workspace/` outside `scratch/`), root files not in the [.githooks/pre-commit](.githooks/pre-commit) whitelist, ESLint warnings, Mobile Safari rendering risks, half-finished refactors and new TODOs.

5. **Real test count:** dispatch `test-lint-runner` (Agent tool, `subagent_type: test-lint-runner`) in parallel with step 4 and report its real counts; its failures and ESLint warnings in touched files are follow-ups for step 6. If it cannot run, label the value "last run: <workflow>, <time>".

6. **Follow-ups & Inbox triage** (CLAUDE.md § No orphaned findings) — starts only after steps 4 and 5 have returned:
   - Collect every follow-up from the session: review findings, scanner hits, lint warnings and test failures from step 5, accepted failures, plan Out-of-scope / Roadmap items, "new task" proposals made in chat, bugs found while testing, and the loose ends and traps from step 4. Fix in-scope ones now if safe; route the rest per rule 3 before this step ends; give each one tag (`✅ Fixed` · `📌 Tracked in` · `📥 Logged to` · `🚫 No task:`).
   - **Inbox triage (rule 5):** required when any `## 📥 Follow-up Inbox` bullet is older than 7 days or there are more than 10; otherwise report the count. Fold each bullet into an open task, or close it (`below threshold` or `owner declined`). A new task comes only from the owner's click, within the 12-task cap (via `/idea-intake` batch mode). Then move it under `### 📥 Triaged Follow-ups` in the archive with its tag.
   - Last, once every item from steps 3–5 is tagged: run `node scripts/followup-audit.js` (structural check); it must exit 0 before step 7. When triage was required, `node scripts/followup-audit.js --strict-inbox` must also pass after triaging.

7. **Workspace sync (branch-aware)** — never `git add .` / `git add -A`. Build the staging list from `git status --porcelain` and stage explicit paths only. Never stage `.env*`, plugin leftovers or non-whitelisted root files (report them as traps instead). Ledger and Master Reference always go in their own `chore(ledger)` commit (CLAUDE.md § No orphaned findings rule 6; the pre-commit hook enforces it).
   - **On `main`:** stage only the ledger, Master Reference, [CHANGELOG.md](CHANGELOG.md) and `docs/**` → `git commit -m "chore(ledger): wind-down sync YYYY-MM-DD"` → `git push origin main`. Any other dirty file (code, `.claude/**`, CLAUDE.md, `scripts/`, `tests/`) never goes to `main`: `git checkout -b chore/wip-YYYY-MM-DD`, stage those paths, `git commit -m "chore(wip): end-of-session checkpoint"`, `git push -u origin HEAD`, `git checkout main`. That branch is a loose end (log it; it ships via `/ship-it`).
   - **On a feature branch:** ledger/Master Reference as `chore(ledger): wind-down sync YYYY-MM-DD`, the rest as `chore(wip): end-of-session checkpoint`, then `git push -u origin HEAD`. Never merge.
   - List the files saved, per commit.

8. **Hard Freeze** (CLAUDE.md § Processes & ports):
   - List listening ports (PowerShell `Get-NetTCPConnection -State Listen`) and look up each owner (`Get-Process -Id <pid>`) before stopping anything.
   - Never stop port 5500 (the owner's IDE Live Server) or any IDE process (e.g. `Antigravity IDE.exe`, `Code.exe`); report it as "IDE-hosted Live Server, left running". Stop only servers and background shells this session started. Report other listeners without stopping them.
   - The local engine (`node tools/local-engine.js`, port 4000): stop it only if this session started it (look up the process on port 4000 and confirm its command line first). Leave Docker Desktop and an engine the owner started running.
   - Close the Playwright browser (`browser_close`) and any brainstorming Visual Companion server this session started.

9. **Next priority:** ask *"What is the #1 priority for our next session?"* (output section 6) as a clickable question whose options are **runnable commands** relevant right then (owner, 2026-12-25), top candidate first with "(Recommended)": for example "Run /bucketlist — <next task, batch> (Recommended)", "Run /ship-it — <branch waiting to ship>", "Run /release — vX.Y.Z patch" (the level worked out first, as in [release.md](.claude/commands/release.md) step 1) or "Done for today — then type /clear" (everything is saved, so a fresh conversation loses nothing and saves tokens; `/clear` and `/compact` are built-in commands only the owner can type, so a click on this option just ends the session and nothing runs). Use 2-4 options in total, including "Done for today — then type /clear", picked from what fits the moment (open tasks, unshipped branches, unreleased work). When the owner answers: if the choice points at a task, first move that task to the top of **its own** priority section (change its P-level only with the owner's consent), state the resulting order in plain English, and commit and push it as `chore(ledger): set next-session priority` on `main` (skip this when the order is already right). Then the clicked command runs at once (its own gates still apply).

---

## 🛑 MANDATORY OUTPUT FORMAT

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Plain English per CLAUDE.md § The owner's pipeline. After the steps above, render all six sections below (the next-session question last). Do NOT output a plain-text summary and do NOT skip a section.

### 1. Session Gate Checklist

```
| Gate | Result | Detail |
|---|---|---|
| 🔄 Ledger Hydrated | ✅ | Ledger matches latest `main` (no conflicts) |
| 📚 Master Reference Sync | ✅ | Added Section N — [topic] |
| 🧠 Rules & Workflow Learnings | ✅ | N command/skill/CLAUDE.md/memory updates · config test N/N |
| 📋 Bucket List Grooming | ✅ | N task(s) closed (close gate passed), 0 orphans |
| 🧹 Stray Task Sweep | ✅ | 0 phantom `[x]`/`[🚀]` tasks remaining |
| 🧷 Follow-ups tracked | ✅ N/N | N found · N fixed · N logged · N no-task · audit exit 0 |
| 📥 Inbox | ✅ | N open (oldest N days) · N triaged this session |
| 🧵 Loose ends | ✅ | N branches · N stashes · N unpushed · N undeployed functions · N unreleased — all tagged |
| 🧪 Tests | ✅ | N/N passing · ESLint N (real run, or "last run: <workflow>, <time>") |
| 💾 Workspace Sync | ✅ | `chore(ledger)` abc1234 on main · `chore(wip)` def5678 on `chore/wip-…` |
| 🔌 Hard Freeze | ✅ | 5500 IDE Live Server left running · N session servers stopped · browser closed |
```

### 2. Achievements Table

```
| Epic / Task | Status | Files Touched |
|---|---|---|
| `feat/example-feature` | 🚀 Shipped | `module.js`, `index.html` |
| Boy Scout cleanup | ✅ | `delegator.js` |
```

### 3. 🪤 Traps & Landmines
Report every trap and loose end from steps 3–4 as a `> [!WARNING]` block. Do NOT skip this section. Each block ends with its follow-up tag line, e.g. `**Follow-up:** 📥 Logged to Inbox` or `📌 Tracked in <slug>` or `🚫 No task: <allowed reason>`. Only if step 6 found 0 follow-ups and the audit exited 0 may you instead render a single `> [!TIP]` block: "Clean session — 0 follow-ups."

### 4. 📡 Final State Card

```
| Field | Value |
|---|---|
| 🌿 Branch | `main` |
| 🏷️ Tag | `vX.Y.Z` (if released) |
| 🔖 Last Commit | `abc1234` — `commit message` |
| 🕰️ System Version | `v.YYYY.MM.DD.HHMM` |
| 🧪 Test Suite | N/N ✅ (real run, or "last run: <workflow>, <time>") |
| 📥 Inbox | N open |
| 🔒 Workspace | Clean / Dirty |
```

### 5. 🛹 Sign-Off
End with a thematic SK8Lytz sign-off line in *italics* (e.g. *"Skates docked. Lights dimmed. See you on the next session."*).

### 6. 🎯 Next Session Prompt
Render a `> [!IMPORTANT]` block asking the owner for their next-session priority. Suggest 2-4 options in total (including "Done for today — then type /clear") (P0 first, then the top of the active ledger, plus any branch waiting to ship or unreleased work), each with a one-line plain-English reason. Then ask it as a clickable question (`AskUserQuestion`) whose options are the runnable commands from step 9; ask it last, after the sign-off line (for example "Run /bucketlist — Hub Bug Fixes Batch 2 (Recommended)" / "Done for today — then type /clear"). When the owner keeps working in a long session instead of ending it, suggest `/compact` (rather than `/clear`) before the next big batch.
