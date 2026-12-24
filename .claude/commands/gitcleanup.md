---
model: haiku
description: "Safely prunes local Git branches that are already merged, and offers to delete merged remote branches one at a time. (triggers: /gitcleanup, clean up the repository, clean up repo)"
allowed-tools: Read, Grep, Bash(git push origin --delete*)
---

# Repository Cleanup Workflow

When the owner invokes `/gitcleanup` (or asks to "clean up the repository"), immediately dispatch the whole task to the **`git-cleanup-agent`** subagent (Agent tool, `subagent_type: git-cleanup-agent`, haiku). The workflow is deterministic and needs no conversation context. Do not prune branches yourself in the main conversation.

Relay the agent's report verbatim. Do not summarize, shorten or reformat it.

If the report offers merged **remote** branches for deletion, ask the owner about each one separately as clickable yes/no questions (one question per branch, up to 4 per call); delete a remote branch only after an explicit yes for that branch (never force, never a wildcard). Unmerged branches are never deleted here.

## Follow-ups (nothing is left orphaned)
After relaying the report, handle every `NEEDS TAG` unmerged leftover and every item in the agent's "Out-of-scope findings" section per CLAUDE.md § No orphaned findings rule 3. The logging itself happens in `/idea-intake` (it hydrates the ledger and commits as `chore(ledger)`; logging needs no extra approval), or as an Inbox bullet through it, so this command stays read-only. Show one tag per item (`📌 Tracked in <slug>` / `📥 Logged to <slug | Inbox>` / `🚫 No task: <reason>`; a leftover the agent proposed as `🚫 No task: duplicate of merged work` keeps that tag). End with one line: `🧷 Follow-ups: N found · N fixed · N logged · N no-task`. `/wind-down`'s loose-ends scan remains the backstop.
