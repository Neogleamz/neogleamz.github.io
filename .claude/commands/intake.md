---
model: haiku
description: "EMERGENCY pivot (Zero-Bypass Protocol): drop the current work and jump to a hotfix or urgent feature mid-session. Saves your work in progress, logs the emergency task, and starts a fresh branch off main. (triggers: /intake, pivot to this, fix this bug right now, emergency hotfix)"
allowed-tools: Read, Grep, Glob, Bash(git status*), Bash(git log*), Bash(git branch --show-current*)
---

# The Zero-Bypass Protocol (Emergency Pivot & Defibrillator)

When the owner wants to drop everything and fix a new bug or build an urgent feature, run this sequence (step numbers match CLAUDE.md § Subagent-shell commands):

1. **The Intercept:** say *"Emergency pivot initiated. Saving your work in progress and starting a clean hotfix branch off main..."*

2. **Mechanical prep (delegated):** make a short slug (e.g. `fix/auth-crash`), a short title and a one-line description from the owner's request. Dispatch the **`emergency-pivot-agent`** (Agent tool, `subagent_type: emergency-pivot-agent`, haiku) with: the slug, the title, the one-line description, `[Type:]` / `[Files:]` if known, and the slug of the task currently in progress (so the agent can mark the interrupted branch for resuming). It saves the WIP as a `chore(wip)` commit on the original branch, adds the P0 ledger entry and creates a fresh branch off `main` by itself; this part is mechanical and needs no conversation context. Do not do the git or ledger steps yourself. Relay its Gate Results Table and warning block verbatim, and tell the owner in plain words which branch the frozen work sits on and its commit sha (nothing is lost; `git checkout <original>` brings it back). Route the agent's "Out-of-scope findings" section per CLAUDE.md § No orphaned findings and show a tag for each.

3. **Implementation planning (stays in this conversation, NOT delegated):** after the agent returns, present a detailed implementation plan for the fix or feature using the full context of the owner's request, then wait for their "proceed", asked as a clickable approval question. A cold subagent lacks this context, so this step never runs in a subagent. Any out-of-scope finding you notice while planning gets a follow-up tag per CLAUDE.md § No orphaned findings.

When the fix is done: `/ship-it` merges it to `main`. To return to the interrupted branch: `git checkout <branch>`, `git fetch origin main`, then `git merge origin/main` (never rebase).

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Relay the agent's Gate Results Table (✅/❌/⏭️ per gate) and warning block as returned (plus a `🧷 Follow-ups: N found · N fixed · N logged · N no-task` row for the agent's out-of-scope findings, each with its tag), then render the plan from step 3 under a `### 🚨 Emergency Plan — <slug>` heading and end with a `> [!TIP]` naming the next step (approve the plan, then fix, then `/ship-it`).
