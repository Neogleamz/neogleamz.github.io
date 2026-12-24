---
model: haiku
description: "A passive guardrail against scope creep and cross-branch history contamination while on any non-main branch (feat, fix, chore, refactor, debt or epic). Decides whether a newly noticed bug or idea is fixed now or logged. (triggers: active context lock, can you also, while you're at it, unrelated bug, [override], show-stopper)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git add*), Bash(git commit*), Bash(git checkout*), Bash(git pull*), Bash(git fetch*), Bash(git merge*), Read, Edit, Grep, Glob
---

# The Active Context Lock Protocol

Passive guardrail: keep git history clean and work single-threaded. It applies on any non-main branch (`feat/*`, `fix/*`, `chore/*`, `refactor/*`, `debt/*`, `epic/*`), where you are locked to the objective of that branch's Bucket List task. Evaluate every mid-task request ("can you also...", a nearby bug, a legacy-file refactor) against it.

1. **Is it in scope?** In scope = it touches the same files as the current task, or belongs to the same feature. If it is in scope and safe, **fix it now** inside the current task and mention it in the summary. Never refuse an in-scope fix.
2. **Out of scope: route it, do not drop it.** Do not do the work on this branch. Hand it to `/idea-intake` (it hydrates the ledger, files it under an open task or a new task, and commits as `chore(ledger)`). Ideas and sandbox items land under `### 🟢 P3 Backlog (Ideas & Sandbox)` unless the owner ranks them higher. Report the disposition tag per CLAUDE.md § No orphaned findings (`📌 Tracked in <slug>` / `📥 Logged to <slug | Inbox>` / `🚫 No task: <reason>`). Logging needs no extra approval.
3. **Commit & Detour override (blocking emergency):** if the owner says `[override]` or calls the new bug a show-stopper, run this detour:
   - **Pause:** commit the current WIP on the feature branch, staging explicit paths and excluding the ledger and Master Reference (those only go in `chore(ledger)` commits).
   - **Detour:** `git checkout main && git pull origin main`, then `git checkout -b fix/<blocking-issue-name>`. (For a fully mechanical pivot use `/intake`.)
   - **Fix & ship:** fix the bug, then run `/ship-it` into `main`.
   - **Resume:** `git checkout <original-feature-branch>`, `git fetch origin main`, then `git merge origin/main`. Never rebase: the branch may already be pushed, and CLAUDE.md § Core safety protocols (Trunk hydration) forbids rebasing shared work. Stop on conflict and list the conflicting files in plain English.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

When the lock fires, render:

> [!WARNING]
> 🔒 **Active Context Lock** — branch `<branch>` is locked to `<task slug>`.
> **Request:** one-line description of the new item
> **Verdict:** In scope (fixing now) | Out of scope (routed to `/idea-intake`) | Emergency detour
> **Follow-up tag:** `✅ Fixed (<sha>)` · `📌 Tracked in <slug>` · `📥 Logged to <slug | Inbox>` · `🚫 No task: <reason>`

> [!TIP]
> One-line next step (continue the current task, run `/idea-intake`, or `/ship-it` after the detour fix).
