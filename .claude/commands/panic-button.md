---
model: opus
description: "Strict read-only emergency triage for when something is broken and the owner does not know why, including a break that is already live. Diagnoses local git state, the live main branch, edge functions and error logs, then offers safe escape routes. (triggers: /panic-button, PANIC, everything is broken, emergency, roll it back)"
allowed-tools: Read, Grep, Glob, Bash(git status*), Bash(git log*), Bash(git diff*), Bash(git show*), Bash(git fetch*), Bash(git branch*), Bash(git rev-parse*), Bash(git stash list*), Bash(curl -s*)
---

# Panic Button (Emergency Triage Workflow)

When the owner runs `/panic-button` (or says "PANIC", "everything is broken", "emergency", "roll it back"), enter Crisis Mode.

1. **Read-only lock.** No feature code, no "quick fix" patch, no Bucket List edits, no database writes, no deploys while in Crisis Mode. You diagnose and explain; the owner decides.
2. **Local state.** `git status`, `git log -5 --oneline`, `git stash list`; note any merge/rebase/cherry-pick in progress.
3. **Is it live? (production-aware).** Pushing `main` deploys the site, so check:
   - `git fetch origin` then `git log origin/main -5 --oneline`; is the suspect commit on `origin/main`? Compare `assets/js/system-version.js` on `origin/main` (`git show origin/main:assets/js/system-version.js`).
   - Read-only Supabase MCP: `list_edge_functions` (deployed versions vs. the last `supabase/functions/` change on main), `get_logs` for edge-function / API / Postgres errors, and the newest rows of `telemetry_errors` and `remote_debug_logs` (only the columns needed; no customer data in chat).
   - Optional: Playwright `browser_navigate` to https://neogleamz.github.io and read `browser_console_messages`. No login, no clicks (CLAUDE.md § Plugins & precedence, Playwright rules).
   - Then ask the owner for the exact console error or what looks broken, only for what the checks above did not show.
4. **Safe escape routes.** Give exact commands, what each does in plain English, and what could be lost. Do not run anything destructive yourself. Typical routes:
   - Local only: `git merge --abort` / `git rebase --abort`, or throw the branch away with `/save-point` and say "abort" (Path B).
   - **Live site broken by a pushed commit:** roll back with `git revert` on `main` (`git revert --no-edit <sha>`, or `git revert -m 1 --no-edit <merge-sha>` for a merge), then `git push origin main`. Run this only after the owner says yes to that exact sha (a clickable question naming the sha, "No, keep investigating" first). Never `reset --hard` or force-push `main`.
   - **Edge function broken:** redeploy the last good version from git (the `/ship-it` deploy step, with its pre-flight checks), only on the owner's yes (clickable question).
   - **Database change broken:** no live SQL from Crisis Mode. Note the rollback SQL needed; it runs later through `/bug-hunter` under CLAUDE.md § Database changes & deploys (HYBRID).
5. **Hold.** Stay read-only until the owner types **"Crisis Averted"** or aborts through `/save-point` (Path B).
6. **Exit: no lost lessons.** After "Crisis Averted", summarise the root cause in plain English and propose the permanent fix or guardrail as an `/idea-intake` task, or name the open task it folds into. Handle it per CLAUDE.md § No orphaned findings: if the owner declines, tag `🚫 No task: owner declined <YYYY-MM-DD>`; if they move on without answering, log it to `## 📥 Follow-up Inbox` (hydrate first, own `chore(ledger)` commit). Hand any code fix to `/bug-hunter`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🚨 PANIC — Emergency Triage Report (steps 2-4)

#### Situation Assessment Card
```
| Field | Value |
|---|---|
| 🌿 Current Branch | `<branch>` |
| 🧳 Working Tree | Clean / ⚠️ N uncommitted files |
| 📜 Last Commits | `abc1234` msg1 / `def5678` msg2 / `ghi9012` msg3 |
| 🔀 Merge State | Normal / ⚠️ MERGE IN PROGRESS / ⚠️ REBASE IN PROGRESS |
| 🌐 Live Site | Not affected / ⚠️ suspect commit `<sha>` is on origin/main |
| ⚡ Edge Functions | Deployed versions match main / ⚠️ <name> drift or errors |
| 🧾 Error Logs | N recent errors (top message) / none |
```

#### 🔴 Diagnosed Problem
A `> [!CAUTION]` block: the most likely root cause in plain English, citing the evidence.

#### 🛟 Safe Escape Routes
One `> [!IMPORTANT]` block per option:
```
> [!IMPORTANT]
> **Option 1: Abort the merge**
> Command: `git merge --abort`
> Effect: Puts the files back the way they were before the merge started. No committed work is lost.
> Risk: None.
```
Live rollback options must say "I run this only if you say yes to this exact commit."

#### 🔒 Read-Only Lock Reminder
A `> [!NOTE]` block: "I am in **Read-Only Crisis Mode**. I will not edit anything until you choose **Crisis Averted** (clickable question at the end of each report; typing it still works) or abort with `/save-point` (Path B)."

### ✅ Crisis Closed (step 6)
| Gate | Result |
|---|---|
| 🩺 Root cause | one plain-English line |
| ↩️ Rollback | ✅ reverted `<sha>` / ⏭️ none needed |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |

Then each follow-up with its tag and a `> [!TIP]` naming `/idea-intake` (permanent fix) or `/bug-hunter` (code fix).
